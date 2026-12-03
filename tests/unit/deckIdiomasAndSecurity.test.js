const deckController = require('../../src/application/controllers/deckController');
const DeckService = require('../../src/domain/services/deckService');
const trainingRepository = require('../../src/domain/repositories/flashcardRepository');
const db = require('../../src/infrastructure/database/db');

jest.mock('../../src/domain/repositories/flashcardRepository');
jest.mock('../../src/infrastructure/database/db');

describe('Deck Categories, Security & IDOR Protection', () => {
    let mockReq;
    let mockRes;

    beforeEach(() => {
        jest.clearAllMocks();
        mockReq = {
            user: { id: 'user-alice', subscriptionTier: 'advanced' },
            params: { deckId: 'deck-100', cardId: 'card-200' },
            body: {},
            query: {}
        };
        mockRes = {
            status: jest.fn().mockReturnThis(),
            json: jest.fn().mockReturnThis()
        };
    });

    describe('Category Normalization & Community Filtering (No Idiomas)', () => {
        it('should preserve active categories (General, Medicina, Educación) and fallback retired Idiomas/unknown to General', () => {
            expect(deckController._normalizeCategory('General')).toBe('General');
            expect(deckController._normalizeCategory('Medicina')).toBe('Medicina');
            expect(deckController._normalizeCategory('Educación')).toBe('Educación');
            expect(deckController._normalizeCategory('Idiomas')).toBe('General');
            expect(deckController._normalizeCategory('InvalidCategory<script>')).toBe('General');
        });

        it('should allow fetching public decks filtered by an active category', async () => {
            mockReq.query = { page: '1', limit: '20', category: 'Medicina' };
            const mockDecks = [
                { id: 'deck-med-1', name: 'Cardiología SERUMS', category: 'Medicina', is_public: true }
            ];
            trainingRepository.getPublicDecks.mockResolvedValue(mockDecks);

            await deckController.getPublicDecks(mockReq, mockRes);

            expect(trainingRepository.getPublicDecks).toHaveBeenCalledWith(1, 20, 'Medicina', 'user-alice');
            expect(mockRes.json).toHaveBeenCalledWith({ success: true, decks: mockDecks });
        });
    });

    describe('Public Deck Privacy & Anonymization in Community', () => {
        it('flashcardRepository.getPublicDecks should not query author_name or join users table', async () => {
            const actualRepo = jest.requireActual('../../src/domain/repositories/flashcardRepository');
            const mockDb = require('../../src/infrastructure/database/db');
            mockDb.query.mockResolvedValueOnce({ rows: [{ id: 'deck-1', name: 'Mazo Anon' }] });

            const results = await actualRepo.getPublicDecks(1, 20, 'Medicina');

            expect(mockDb.query).toHaveBeenCalled();
            const sqlQuery = mockDb.query.mock.calls[0][0];
            expect(sqlQuery).not.toContain('author_name');
            expect(sqlQuery).not.toContain('JOIN users');
            expect(results).toEqual([{ id: 'deck-1', name: 'Mazo Anon' }]);
        });

        it('flashcardRepository.getPublicDecks fallback should also not query author_name or join users table', async () => {
            const actualRepo = jest.requireActual('../../src/domain/repositories/flashcardRepository');
            const mockDb = require('../../src/infrastructure/database/db');
            const err42703 = new Error('Undefined column');
            err42703.code = '42703';
            mockDb.query
                .mockRejectedValueOnce(err42703)
                .mockResolvedValueOnce({ rows: [{ id: 'deck-2', name: 'Mazo Fallback' }] });

            const results = await actualRepo.getPublicDecks(1, 20, 'ALL');

            expect(mockDb.query).toHaveBeenCalledTimes(2);
            const fallbackSql = mockDb.query.mock.calls[1][0];
            expect(fallbackSql).not.toContain('author_name');
            expect(fallbackSql).not.toContain('JOIN users');
            expect(results).toEqual([{ id: 'deck-2', name: 'Mazo Fallback' }]);
        });

        it('repaso.js frontend community deck template should not expose user or author names', () => {
            const fs = require('fs');
            const path = require('path');
            const repasoJs = fs.readFileSync(path.resolve(__dirname, '../../src/presentation/public/js/repaso.js'), 'utf8');

            expect(repasoJs).not.toMatch(/&gt;\s*Por:/);
            expect(repasoJs).not.toContain('deck.author_name');
        });
    });

    describe('IDOR Protection on Deck Mutation & Card Creation', () => {
        it('DeckService.addCard should throw error when deck does not belong to the user', async () => {
            trainingRepository.getDeckById.mockResolvedValue(null);

            await expect(
                DeckService.addCard('user-alice', 'deck-bob', 'Front', 'Back')
            ).rejects.toThrow('Mazo no encontrado o acceso denegado');
        });

        it('DeckService.addBulkCards should throw error when deck does not belong to the user', async () => {
            trainingRepository.getDeckById.mockResolvedValue(null);

            await expect(
                DeckService.addBulkCards('user-alice', 'deck-bob', [{ front: 'F', back: 'B' }])
            ).rejects.toThrow('Mazo no encontrado o acceso denegado');
        });

        it('deckController.addCard should respond with 403 when deck does not belong to user', async () => {
            mockReq.body = { front: 'Anverso seguro', back: 'Reverso seguro' };
            trainingRepository.getDeckById.mockResolvedValue(null);

            await deckController.addCard(mockReq, mockRes);

            expect(mockRes.status).toHaveBeenCalledWith(403);
            expect(mockRes.json).toHaveBeenCalledWith({ error: 'Mazo no encontrado o acceso denegado' });
        });
    });

    describe('Clone Deck Category Preservation & Media Cleanup', () => {
        it('DeckService.cloneDeck should preserve the original deck category using flashcardRepository', async () => {
            trainingRepository.runInTransaction.mockImplementation(async (work) => work(null));
            trainingRepository.lockUserForClone.mockResolvedValue({
                id: 'user-alice',
                role: 'student',
                subscription_tier: 'advanced',
                subscription_status: 'active',
                usage_count: 0,
                max_free_limit: 10,
                daily_clone_usage: 2,
                last_usage_reset: new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Lima' })
            });
            trainingRepository.recordCloneQuotaUsage.mockResolvedValue({
                updated: true,
                row: { usage_count: 0, max_free_limit: 10, daily_clone_usage: 3 }
            });
            trainingRepository.getPublicDeckForClone.mockResolvedValue({
                id: 'public-deck-1',
                name: 'Cardiología Esencial',
                icon: 'fas fa-heartbeat',
                color: '#0d9488',
                category: 'Medicina'
            });
            trainingRepository.hasUserClonedDeck.mockResolvedValue(false);
            trainingRepository.createDeck.mockResolvedValue({
                id: 'cloned-deck-id',
                name: 'Cardiología Esencial (Clon)',
                category: 'Medicina',
                is_public: false,
                cloned_from_id: 'public-deck-1'
            });
            trainingRepository.getDeckCards.mockResolvedValue([]);
            trainingRepository.incrementDeckSaves.mockResolvedValue();

            const result = await DeckService.cloneDeck('user-alice', 'public-deck-1');

            expect(db.query).not.toHaveBeenCalled();
            expect(trainingRepository.createDeck).toHaveBeenCalledWith(
                'user-alice',
                'Cardiología Esencial (Clon)',
                'USER',
                'MANUAL',
                'fas fa-heartbeat',
                null,
                '#0d9488',
                'Medicina',
                { isPublic: false, clonedFromId: 'public-deck-1', client: null }
            );
            expect(result.deck.category).toBe('Medicina');
            expect(result.dailyClonesUsed).toBe(3);
            expect(result.dailyCloneLimit).toBe(5);
        });

        it('DeckService.isMediaInUse should delegate to flashcardRepository without direct db queries', async () => {
            trainingRepository.isMediaInUse.mockResolvedValue(true);

            const inUse = await DeckService.isMediaInUse('flashcards/sample.webp');

            expect(inUse).toBe(true);
            expect(trainingRepository.isMediaInUse).toHaveBeenCalledWith('flashcards/sample.webp');
            expect(db.query).not.toHaveBeenCalled();
        });

        it('deckController.js should clean orphan media images safely via _cleanOrphanMedia', async () => {
            const mediaController = require('../../src/application/controllers/mediaController');

            const isMediaInUseSpy = jest.spyOn(DeckService, 'isMediaInUse').mockImplementation(async (url) => {
                return url === 'flashcards/shared.webp';
            });
            const deleteFileSpy = jest.spyOn(mediaController, 'deleteFile').mockResolvedValue(true);

            await deckController._cleanOrphanMedia(['flashcards/shared.webp', 'flashcards/orphan.webp', 'flashcards/orphan.webp', null, '']);

            expect(isMediaInUseSpy).toHaveBeenCalledWith('flashcards/shared.webp');
            expect(isMediaInUseSpy).toHaveBeenCalledWith('flashcards/orphan.webp');
            expect(deleteFileSpy).toHaveBeenCalledTimes(1);
            expect(deleteFileSpy).toHaveBeenCalledWith('flashcards/orphan.webp');

            isMediaInUseSpy.mockRestore();
            deleteFileSpy.mockRestore();
        });
    });
});
