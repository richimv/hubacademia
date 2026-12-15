jest.mock('../../src/domain/services/docenteService', () => ({
    generateQuiz: jest.fn(),
    submitQuizResult: jest.fn(),
    incrementUserSimulatorUsage: jest.fn(),
    getUserQuizStats: jest.fn()
}));

jest.mock('../../src/domain/services/medicoService', () => ({
    generateQuiz: jest.fn(),
    submitQuizResult: jest.fn(),
    incrementUserSimulatorUsage: jest.fn(),
    getUserQuizStats: jest.fn()
}));

jest.mock('../../src/domain/repositories/docenteRepository', () => ({
    getQuizEvolution: jest.fn()
}));

jest.mock('../../src/domain/repositories/medicoRepository', () => ({
    getQuizEvolution: jest.fn()
}));

jest.mock('../../src/domain/services/quizSessionService', () => ({
    createSession: jest.fn(),
    gradeForSubmission: jest.fn(),
    markSubmitted: jest.fn()
}));

const { LIMITS, FREE_PLAN_CONFIG } = require('../../src/infrastructure/config/limits');
const support = require('../../src/application/controllers/quizSessionControllerSupport');
const docenteController = require('../../src/application/controllers/docenteController');
const medicoController = require('../../src/application/controllers/medicoController');
const docenteService = require('../../src/domain/services/docenteService');
const medicoService = require('../../src/domain/services/medicoService');
const docenteRepository = require('../../src/domain/repositories/docenteRepository');
const medicoRepository = require('../../src/domain/repositories/medicoRepository');
const quizSessionService = require('../../src/domain/services/quizSessionService');

function createRes() {
    const res = {
        statusCode: 200,
        body: null,
        status: jest.fn((code) => {
            res.statusCode = code;
            return res;
        }),
        json: jest.fn((payload) => {
            res.body = payload;
            return res;
        })
    };
    return res;
}

describe('Freemium Simulator Policy, Controller Gating & Zero DB Persistence for Free', () => {
    const originalSecureFlag = process.env.SECURE_QUIZ_SESSIONS_ENABLED;

    beforeEach(() => {
        jest.clearAllMocks();
        delete process.env.SECURE_QUIZ_SESSIONS_ENABLED;
    });

    afterAll(() => {
        if (originalSecureFlag === undefined) {
            delete process.env.SECURE_QUIZ_SESSIONS_ENABLED;
        } else {
            process.env.SECURE_QUIZ_SESSIONS_ENABLED = originalSecureFlag;
        }
    });

    describe('1. Centralized limits.js configuration', () => {
        it('defines FREE_PLAN_CONFIG quick simulator caps and sets LIMITS.free.simulator to 5', () => {
            expect(FREE_PLAN_CONFIG.RENEWAL_INTERVAL_DAYS).toBe(30);
            expect(FREE_PLAN_CONFIG.MAX_LIVES).toBe(10);
            expect(FREE_PLAN_CONFIG.DAILY_QUICK_SIMULATORS).toBe(5);
            expect(FREE_PLAN_CONFIG.MAX_QUICK_QUESTIONS).toBe(10);
            expect(LIMITS.free.simulator).toBe(5);
        });
    });

    describe('2. Shared quizSessionControllerSupport helpers', () => {
        it('resolves Free, Expired, Basic, Advanced, and Admin access accurately', () => {
            expect(support.resolveUserPlanAccess({ role: 'student', subscriptionTier: 'free', subscriptionStatus: 'pending' })).toMatchObject({
                isPremium: false,
                isActivePaid: false,
                isAdmin: false
            });
            expect(support.resolveUserPlanAccess({ role: 'student', subscriptionTier: 'basic', subscriptionStatus: 'expired' })).toMatchObject({
                isPremium: false,
                isActivePaid: false
            });
            expect(support.resolveUserPlanAccess({ role: 'student', subscriptionTier: 'basic', subscriptionStatus: 'active' })).toMatchObject({
                isPremium: true,
                isActivePaid: true,
                tier: 'basic'
            });
            expect(support.resolveUserPlanAccess({ role: 'admin', subscriptionTier: 'free', subscriptionStatus: 'pending' })).toMatchObject({
                isPremium: true,
                isAdmin: true,
                tier: 'admin'
            });
        });

        it('blocks Free users from study, real, >10 questions, and round > 2 with PREMIUM_ONLY_MODE', () => {
            const freeUser = { id: 'u-free', role: 'student', subscriptionTier: 'free', subscriptionStatus: 'pending', dailySimulatorUsage: 0 };

            for (const params of [
                { mode: 'study', limit: 20, round: 1 },
                { mode: 'real', limit: 60, round: 1 },
                { mode: 'arcade', limit: 11, round: 1 },
                { mode: 'arcade', limit: 10, round: 3 }
            ]) {
                const check = support.validateSimulatorStartAccess({ user: freeUser, ...params });
                expect(check.allowed).toBe(false);
                expect(check.status).toBe(403);
                expect(check.payload).toMatchObject({
                    reason: 'PREMIUM_ONLY_MODE',
                    code: 'PREMIUM_ONLY_MODE',
                    premiumLock: true,
                    paywall: true
                });
            }
        });

        it('removes dead Sniper-RAG error branches from handleStartQuizError', () => {
            const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
            try {
                for (const legacyMsg of ['AI_REPLENISHMENT_FAILED', 'AI_GENERATION_EMPTY', 'BANK_EXHAUSTED_AND_IA_FAILED']) {
                    const res = createRes();
                    support.handleStartQuizError(res, new Error(legacyMsg), 'Test');
                    expect(res.statusCode).toBe(500);
                    expect(res.body).toEqual({ success: false, error: 'Error interno al iniciar el simulador.' });
                }
            } finally {
                consoleSpy.mockRestore();
            }
        });
    });

    describe('3. startQuiz gating & daily_simulator_usage (Docente & Medico)', () => {
        const freeUser = {
            id: 'free-1',
            name: 'Usuario Free',
            role: 'student',
            subscriptionTier: 'free',
            subscriptionStatus: 'pending',
            dailySimulatorUsage: 2
        };

        it('allows Free quick 10q round 1, forwards seenIds, increments daily_simulator_usage, and returns ephemeral metadata', async () => {
            docenteService.generateQuiz.mockResolvedValueOnce({
                topic: 'General',
                areas: [],
                questions: [{ id: 'q1', options: ['A', 'B'], correct_option_index: 0 }],
                source: 'BANK'
            });
            medicoService.generateQuiz.mockResolvedValueOnce({
                topic: 'Salud Pública',
                areas: ['Salud Pública'],
                questions: [{ id: 'qm1', options: ['A', 'B'], correct_option_index: 1 }],
                source: 'BANK'
            });

            const resDoc = createRes();
            await docenteController.startQuiz({
                user: freeUser,
                body: { target: 'ASCENSO', limit: 10, mode: 'arcade', round: 1, seenIds: ['seen-doc-1'] }
            }, resDoc);

            expect(resDoc.statusCode).toBe(200);
            expect(docenteService.generateQuiz).toHaveBeenCalledWith(
                expect.objectContaining({ target: 'ASCENSO', mode: 'arcade' }),
                'free-1',
                10,
                'free',
                ['seen-doc-1']
            );
            expect(docenteService.incrementUserSimulatorUsage).toHaveBeenCalledWith('free-1');
            expect(resDoc.body).toMatchObject({
                success: true,
                isPremium: false,
                ephemeral: true,
                dailySimulatorLimit: 5
            });

            const resMed = createRes();
            await medicoController.startQuiz({
                user: freeUser,
                body: { target: 'SERUMS', areas: ['Salud Pública'], limit: 10, mode: 'arcade', round: 1, seenIds: ['seen-med-1'] }
            }, resMed);

            expect(resMed.statusCode).toBe(200);
            expect(medicoService.generateQuiz).toHaveBeenCalledWith(
                expect.objectContaining({ target: 'SERUMS', mode: 'arcade' }),
                'free-1',
                10,
                'free',
                ['seen-med-1']
            );
            expect(medicoService.incrementUserSimulatorUsage).toHaveBeenCalledWith('free-1');
            expect(resMed.body).toMatchObject({
                success: true,
                isPremium: false,
                ephemeral: true,
                dailySimulatorLimit: 5
            });
        });

        it('allows Free round 2 (limit <= 10) without incrementing daily_simulator_usage again', async () => {
            docenteService.generateQuiz.mockResolvedValueOnce({
                topic: 'General',
                areas: [],
                questions: [{ id: 'q2', options: ['A', 'B'], correct_option_index: 0 }],
                source: 'BANK'
            });

            const resDoc = createRes();
            await docenteController.startQuiz({
                user: { ...freeUser, dailySimulatorUsage: 5 },
                body: { target: 'ASCENSO', limit: 10, mode: 'arcade', round: 2 }
            }, resDoc);

            expect(resDoc.statusCode).toBe(200);
            expect(docenteService.incrementUserSimulatorUsage).not.toHaveBeenCalled();
        });

        it('blocks Free round 1 when daily_simulator_usage >= 5 with 403 DAILY_SIMULATOR_LIMIT_REACHED', async () => {
            const cappedFree = { ...freeUser, dailySimulatorUsage: 5 };

            const resDoc = createRes();
            await docenteController.startQuiz({
                user: cappedFree,
                body: { target: 'ASCENSO', limit: 10, mode: 'arcade', round: 1 }
            }, resDoc);

            expect(resDoc.statusCode).toBe(403);
            expect(resDoc.body).toMatchObject({
                reason: 'DAILY_SIMULATOR_LIMIT_REACHED',
                code: 'DAILY_SIMULATOR_LIMIT_REACHED',
                limit: 5,
                paywall: true
            });
            expect(docenteService.generateQuiz).not.toHaveBeenCalled();
            expect(docenteService.incrementUserSimulatorUsage).not.toHaveBeenCalled();

            const resMed = createRes();
            await medicoController.startQuiz({
                user: cappedFree,
                body: { target: 'SERUMS', areas: ['Salud Pública'], limit: 10, mode: 'arcade', round: 1 }
            }, resMed);

            expect(resMed.statusCode).toBe(403);
            expect(resMed.body).toMatchObject({
                reason: 'DAILY_SIMULATOR_LIMIT_REACHED',
                code: 'DAILY_SIMULATOR_LIMIT_REACHED',
                limit: 5,
                paywall: true
            });
            expect(medicoService.generateQuiz).not.toHaveBeenCalled();
        });

        it('blocks Free study/real modes on both Docente and Medico with 403 PREMIUM_ONLY_MODE', async () => {
            const resDoc = createRes();
            await docenteController.startQuiz({
                user: freeUser,
                body: { target: 'ASCENSO', limit: 20, mode: 'study', round: 1 }
            }, resDoc);
            expect(resDoc.statusCode).toBe(403);
            expect(resDoc.body).toMatchObject({
                reason: 'PREMIUM_ONLY_MODE',
                code: 'PREMIUM_ONLY_MODE',
                premiumLock: true,
                paywall: true
            });

            const resMed = createRes();
            await medicoController.startQuiz({
                user: freeUser,
                body: { target: 'SERUMS', areas: ['Salud Pública'], limit: 100, mode: 'real', round: 1 }
            }, resMed);
            expect(resMed.statusCode).toBe(403);
            expect(resMed.body).toMatchObject({
                reason: 'PREMIUM_ONLY_MODE',
                code: 'PREMIUM_ONLY_MODE',
                premiumLock: true,
                paywall: true
            });
        });

        it('blocks Free users calling getNextBatch directly on Docente and Medico with 403 PREMIUM_ONLY_MODE', async () => {
            const resDoc = createRes();
            await docenteController.getNextBatch({
                user: freeUser,
                body: { target: 'ASCENSO', limit: 60, mode: 'real', seenIds: [] }
            }, resDoc);

            expect(resDoc.statusCode).toBe(403);
            expect(resDoc.body).toMatchObject({
                error: 'Modo Estudio (20 preguntas) y Simulacro Real están disponibles con un pase activo.',
                reason: 'PREMIUM_ONLY_MODE',
                code: 'PREMIUM_ONLY_MODE',
                premiumLock: true,
                paywall: true
            });
            expect(docenteService.generateQuiz).not.toHaveBeenCalled();

            const resMed = createRes();
            await medicoController.getNextBatch({
                user: freeUser,
                body: { target: 'SERUMS', areas: ['Salud Pública'], limit: 20, mode: 'study', seenIds: [] }
            }, resMed);

            expect(resMed.statusCode).toBe(403);
            expect(resMed.body).toMatchObject({
                error: 'Modo Estudio (20 preguntas) y Simulacro Real están disponibles con un pase activo.',
                reason: 'PREMIUM_ONLY_MODE',
                code: 'PREMIUM_ONLY_MODE',
                premiumLock: true,
                paywall: true
            });
            expect(medicoService.generateQuiz).not.toHaveBeenCalled();
        });
    });

    describe('4. submitScore zero DB persistence for Free vs full persistence for Premium', () => {
        it('grades Free submission without writing to quiz_history or user_question_history and closes secure session when enabled', async () => {
            process.env.SECURE_QUIZ_SESSIONS_ENABLED = 'true';
            quizSessionService.gradeForSubmission.mockResolvedValue({
                sessionId: '11111111-1111-4111-8111-111111111111',
                score: 7,
                totalQuestions: 10,
                questions: Array.from({ length: 10 }, (_, idx) => ({ id: `q-${idx}`, isCorrect: idx < 7 }))
            });

            const freeUser = { id: 'free-1', role: 'student', subscriptionTier: 'free', subscriptionStatus: 'pending' };

            const resDoc = createRes();
            await docenteController.submitScore({
                user: freeUser,
                body: {
                    quizSessionId: '11111111-1111-4111-8111-111111111111',
                    topic: 'General',
                    questions: []
                }
            }, resDoc);

            expect(resDoc.statusCode).toBe(200);
            expect(docenteService.submitQuizResult).not.toHaveBeenCalled();
            expect(docenteService.incrementUserSimulatorUsage).not.toHaveBeenCalled();
            expect(quizSessionService.markSubmitted).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111', null);
            expect(resDoc.body).toEqual({
                success: true,
                persisted: false,
                historyLocked: true,
                message: 'Resultado calculado para esta sesión.',
                attemptId: null,
                flashcardsCreated: 0,
                score: 7,
                totalQuestions: 10
            });

            const resMed = createRes();
            await medicoController.submitScore({
                user: freeUser,
                body: {
                    quizSessionId: '11111111-1111-4111-8111-111111111111',
                    topic: 'Salud Pública',
                    questions: []
                }
            }, resMed);

            expect(resMed.statusCode).toBe(200);
            expect(medicoService.submitQuizResult).not.toHaveBeenCalled();
            expect(medicoService.incrementUserSimulatorUsage).not.toHaveBeenCalled();
            expect(resMed.body).toEqual({
                success: true,
                persisted: false,
                historyLocked: true,
                message: 'Resultado calculado para esta sesión.',
                attemptId: null,
                flashcardsCreated: 0,
                score: 7,
                totalQuestions: 10
            });
        });

        it('persists Premium submission, marks persisted:true, and increments daily_simulator_usage on completion', async () => {
            docenteService.submitQuizResult.mockResolvedValueOnce({ attemptId: 'att-doc-1', flashcardsCreated: 0, wasCreated: true });
            medicoService.submitQuizResult.mockResolvedValueOnce({ attemptId: 'att-med-1', flashcardsCreated: 0, wasCreated: true });

            const paidUser = { id: 'paid-1', email: 'paid@hubacademia.com', role: 'student', subscriptionTier: 'basic', subscriptionStatus: 'active' };

            const resDoc = createRes();
            await docenteController.submitScore({
                user: paidUser,
                body: { topic: 'General', score: 16, total_questions: 20, questions: [] }
            }, resDoc);

            expect(docenteService.submitQuizResult).toHaveBeenCalledTimes(1);
            expect(docenteService.incrementUserSimulatorUsage).toHaveBeenCalledWith('paid-1');
            expect(resDoc.body).toMatchObject({
                success: true,
                persisted: true,
                attemptId: 'att-doc-1',
                score: 16,
                totalQuestions: 20
            });

            const resMed = createRes();
            await medicoController.submitScore({
                user: paidUser,
                body: { topic: 'Salud Pública', score: 18, total_questions: 20, questions: [] }
            }, resMed);

            expect(medicoService.submitQuizResult).toHaveBeenCalledTimes(1);
            expect(medicoService.incrementUserSimulatorUsage).toHaveBeenCalledWith('paid-1');
            expect(resMed.body).toMatchObject({
                success: true,
                persisted: true,
                attemptId: 'att-med-1',
                score: 18,
                totalQuestions: 20
            });
        });
    });

    describe('5. getStats & getEvolution locked payload for Free vs intact Guest preview', () => {
        const freeUser = { id: 'free-1', role: 'student', subscriptionTier: 'free', subscriptionStatus: 'pending' };

        it('skips DB queries and returns locked 200 payload with mineduEvaluation:null for Free in Docente', async () => {
            const resStats = createRes();
            await docenteController.getStats({ user: freeUser, query: { targetScale: '4' } }, resStats);

            expect(docenteService.getUserQuizStats).not.toHaveBeenCalled();
            expect(resStats.statusCode).toBe(200);
            expect(resStats.body).toMatchObject({
                success: true,
                historyLocked: true,
                isPremium: false,
                kpis: {
                    historyLocked: true,
                    isPremium: false,
                    avg_score: '0.0',
                    accuracy: 0,
                    total_correct: 0,
                    total_incorrect: 0,
                    total_questions: 0,
                    mastered_cards: 0,
                    radar_data: [],
                    mineduEvaluation: null
                }
            });

            const resEvo = createRes();
            await docenteController.getEvolution({ user: freeUser, query: { targetScale: '4' } }, resEvo);

            expect(docenteRepository.getQuizEvolution).not.toHaveBeenCalled();
            expect(resEvo.statusCode).toBe(200);
            expect(resEvo.body).toMatchObject({
                success: true,
                historyLocked: true,
                isPremium: false,
                chart: {
                    historyLocked: true,
                    isPremium: false,
                    labels: [],
                    scores: [],
                    scores10: [],
                    scores20: [],
                    scoresReal: [],
                    mineduEvaluation: null
                }
            });
        });

        it('skips DB queries and returns locked 200 payload for Free in Medico', async () => {
            const resStats = createRes();
            await medicoController.getStats({ user: freeUser, query: {} }, resStats);

            expect(medicoService.getUserQuizStats).not.toHaveBeenCalled();
            expect(resStats.statusCode).toBe(200);
            expect(resStats.body).toMatchObject({
                success: true,
                historyLocked: true,
                isPremium: false,
                kpis: {
                    historyLocked: true,
                    isPremium: false,
                    avg_score: '0.0',
                    accuracy: 0,
                    total_correct: 0,
                    total_incorrect: 0,
                    total_questions: 0,
                    mastered_cards: 0,
                    radar_data: []
                }
            });

            const resEvo = createRes();
            await medicoController.getEvolution({ user: freeUser, query: {} }, resEvo);

            expect(medicoRepository.getQuizEvolution).not.toHaveBeenCalled();
            expect(resEvo.statusCode).toBe(200);
            expect(resEvo.body).toMatchObject({
                success: true,
                historyLocked: true,
                isPremium: false,
                chart: {
                    historyLocked: true,
                    isPremium: false,
                    labels: [],
                    scores: [],
                    scores10: [],
                    scores20: [],
                    scoresReal: []
                }
            });
        });

        it('keeps unauthenticated Guest preview intact in both Docente and Medico', async () => {
            const resDocStats = createRes();
            await docenteController.getStats({ user: null, query: {} }, resDocStats);
            expect(resDocStats.body.kpis.isGuest).toBe(true);
            expect(resDocStats.body.kpis.avg_score).toBe('14.5');

            const resDocEvo = createRes();
            await docenteController.getEvolution({ user: null, query: {} }, resDocEvo);
            expect(resDocEvo.body.chart.labels).toHaveLength(3);

            const resMedStats = createRes();
            await medicoController.getStats({ user: null, query: {} }, resMedStats);
            expect(resMedStats.body.kpis.isGuest).toBe(true);
            expect(resMedStats.body.kpis.radar_data.length).toBeGreaterThan(0);

            const resMedEvo = createRes();
            await medicoController.getEvolution({ user: null, query: {} }, resMedEvo);
            expect(resMedEvo.body.chart.labels).toHaveLength(5);
        });
    });
});
