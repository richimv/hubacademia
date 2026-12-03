const db = require('../../src/infrastructure/database/db');
const adminRepository = require('../../src/domain/repositories/adminRepository');
const docenteRepository = require('../../src/domain/repositories/docenteRepository');
const medicoRepository = require('../../src/domain/repositories/medicoRepository');
const flashcardRepository = require('../../src/domain/repositories/flashcardRepository');
const UserRepository = require('../../src/domain/repositories/userRepository');
const BookRepository = require('../../src/domain/repositories/bookRepository');
const tutorAiService = require('../../src/domain/services/tutorAiService');
const ragService = require('../../src/domain/services/ragService');
const quizPackingUtils = require('../../src/domain/utils/quizPackingUtils');

jest.mock('../../src/infrastructure/database/db', () => ({
    query: jest.fn(),
    pool: jest.fn()
}));

describe('Domain Layer Performance, Memory & N+1 Query Optimizations', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        BookRepository.clearCache();
        ragService.clearCache();
    });

    describe('1. DocenteRepository & MedicoRepository: Atomic Batch History Upsert', () => {
        it('saveQuizHistory performs a single atomic batch UPSERT on user_question_history instead of N+1 queries', async () => {
            db.query
                .mockResolvedValueOnce({ rows: [{ id: 'attempt-1', inserted: true }] })
                .mockResolvedValueOnce({ rowCount: 3, rows: [] });

            const quizData = {
                topic: 'Salud Pública',
                score: 2,
                totalQuestions: 10,
                mode: 'study',
                questions: [
                    { id: '11111111-1111-4111-8111-111111111111', isCorrect: true },
                    { id: '22222222-2222-4222-8222-222222222222', isCorrect: false },
                    { id: '33333333-3333-4333-8333-333333333333', isCorrect: true }
                ]
            };

            await medicoRepository.saveQuizHistory('user-med-1', quizData);

            expect(db.query).toHaveBeenCalledTimes(2);
            expect(db.query.mock.calls[1][0]).toContain('ON CONFLICT (user_id, question_id)');
            expect(db.query.mock.calls[1][1]).toEqual([
                'user-med-1',
                '11111111-1111-4111-8111-111111111111',
                '22222222-2222-4222-8222-222222222222',
                '33333333-3333-4333-8333-333333333333'
            ]);
        });

        it('removes dead saveQuestionBankBatch and getLeaderboard methods from docenteRepository and medicoRepository', () => {
            expect(docenteRepository.saveQuestionBankBatch).toBeUndefined();
            expect(medicoRepository.saveQuestionBankBatch).toBeUndefined();
            expect(docenteRepository.getLeaderboard).toBeUndefined();
            expect(medicoRepository.getLeaderboard).toBeUndefined();
        });
    });

    describe('2. AdminRepository: Late Row Lookup Pagination', () => {
        it('getAllQuestions uses FilteredIds CTE for late row lookup and subquery for case search', async () => {
            db.query.mockResolvedValueOnce({ rows: [] });

            await adminRepository.getAllQuestions('education', 'comprensión', 2, 50, 'linked');

            const [sql, params] = db.query.mock.calls[0];
            expect(sql).toContain('WITH FilteredIds AS');
            expect(sql).toContain('SELECT cs_sub.id FROM case_scenarios cs_sub');
            expect(sql).toContain('qb.case_id IS NOT NULL');
            expect(params).toEqual(['education', '%comprensión%', 50, 50]);
        });
    });

    describe('3. UserRepository & FlashcardRepository: Transaction Safety & Batch Tree Deletion', () => {
        it('UserRepository.delete only touches surviving core tables inside transaction (zero legacy tables)', async () => {
            const mockClient = {
                query: jest.fn().mockResolvedValue({ rowCount: 1 }),
                release: jest.fn()
            };
            db.pool.mockReturnValue({
                connect: jest.fn().mockResolvedValue(mockClient)
            });

            const userRepo = new UserRepository();
            await userRepo.delete('user-tx-safe');

            const executedSqls = mockClient.query.mock.calls.map(c => c[0]);
            const droppedTables = [
                'feedback',
                'user_book_library',
                'user_course_library',
                'search_history',
                'page_views',
                'web_traffic'
            ];
            for (const legacyTable of droppedTables) {
                expect(executedSqls.some(sql => new RegExp(`\\b${legacyTable}\\b`, 'i').test(sql))).toBe(false);
            }
            expect(executedSqls).toContain('DELETE FROM user_notes WHERE user_id = $1');
            expect(executedSqls).toContain('DELETE FROM payment_events WHERE user_id = $1');
            expect(executedSqls).toContain('DELETE FROM users WHERE id = $1');
        });

        it('FlashcardRepository.deleteDeck deletes all deck tree IDs in a single ANY($1::uuid[]) query', async () => {
            db.query
                .mockResolvedValueOnce({ rows: [{ id: 'd-child-2' }, { id: 'd-child-1' }, { id: 'd-root' }] })
                .mockResolvedValueOnce({ rowCount: 3 });

            await flashcardRepository.deleteDeck('user-1', 'd-root');

            expect(db.query).toHaveBeenCalledTimes(2);
            expect(db.query.mock.calls[1][0]).toContain('DELETE FROM decks WHERE id = ANY($1::uuid[]) AND user_id = $2');
            expect(db.query.mock.calls[1][1]).toEqual([['d-child-2', 'd-child-1', 'd-root'], 'user-1']);
        });
    });

    describe('4. TutorAiService & BookRepository: Bounded Cache, RAG Gating & Bulletin-Only Repository', () => {
        it('TutorAiService._setCachedTopics bounds cache size to prevent memory leaks and respects TTL', () => {
            tutorAiService._topicCache.clear();
            for (let i = 0; i < 205; i++) {
                tutorAiService._setCachedTopics(`conv-${i}`, [`tema-${i}`]);
            }

            expect(tutorAiService._topicCache.size).toBeLessThanOrEqual(200);
            expect(tutorAiService._getCachedTopics('conv-0')).toBeNull();
            expect(tutorAiService._getCachedTopics('conv-204')).toEqual(['tema-204']);
        });

        it('TutorAiService.handleChat skips RagService.extractSmartTerms() when useRag is false and removes legacy _searchVisualResources', async () => {
            expect(tutorAiService._searchVisualResources).toBeUndefined();

            const extractSpy = jest.spyOn(ragService, 'extractSmartTerms').mockResolvedValue(['shock']);
            const searchSpy = jest.spyOn(ragService, 'searchContextSmart').mockResolvedValue({ contextText: '', sources: [] });
            const modelSpy = jest.spyOn(tutorAiService, '_callModelResilientWithMetadata').mockResolvedValue({
                text: JSON.stringify({ intencion: 'consulta_medicine', respuesta: 'Explicación clínica', citas: [], sugerencias: [] }),
                thoughtSignature: null
            });

            const res = await tutorAiService.handleChat('¿Cuál es el manejo del shock?', [], {
                specialization: 'medicine',
                target: 'SERUMS',
                useRag: false
            });

            expect(extractSpy).not.toHaveBeenCalled();
            expect(searchSpy).not.toHaveBeenCalled();
            expect(res.contextUsed).toBe(false);
            expect(res.citas).toEqual([]);

            extractSpy.mockRestore();
            searchSpy.mockRestore();
            modelSpy.mockRestore();
        });

        it('BookRepository is strictly bulletin-only (noticia/paper) without legacy course/topic joins and caches public reads', async () => {
            const repo = new BookRepository();
            const sampleRows = [
                { id: 10, title: 'Avance en IA Clínica', resource_type: 'paper', publish_in_bulletin: true, visible: true }
            ];
            db.query.mockResolvedValueOnce({ rows: sampleRows });

            const first = await repo.findAll({ type: 'paper', includeHidden: false });
            const second = await repo.findAll({ type: 'paper', includeHidden: false });

            expect(first).toEqual(sampleRows);
            expect(second).toBe(first);
            expect(db.query).toHaveBeenCalledTimes(1);
            const [sql, params] = db.query.mock.calls[0];
            expect(sql).toContain("r.publish_in_bulletin = true");
            expect(sql).toContain("r.resource_type IN ('noticia', 'paper')");
            expect(sql).not.toContain('course_books');
            expect(sql).not.toContain('topic_resources');
            expect(params).toEqual(['paper']);
        });

        it('quizPackingUtils sanitizes UUID lists accurately', () => {
            const validUuid = '11111111-1111-4111-8111-111111111111';
            const cleaned = quizPackingUtils.sanitizeUuidList([validUuid, validUuid, 'not-a-uuid', null, '']);
            expect(cleaned).toEqual([validUuid]);
        });
    });
});
