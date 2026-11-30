const fs = require('fs');
const path = require('path');

jest.mock('../../src/infrastructure/database/db', () => ({
    query: jest.fn(),
    pool: jest.fn()
}));

const db = require('../../src/infrastructure/database/db');
const flashcardRepository = require('../../src/domain/repositories/flashcardRepository');
const { DeckService } = require('../../src/domain/services/deckService');
const deckController = require('../../src/application/controllers/deckController');
const DeckServiceSingleton = require('../../src/domain/services/deckService');
const AnalyticsController = require('../../src/application/controllers/analyticsController');
const AnalyticsService = require('../../src/domain/services/analyticsService');
const AnalyticsRepository = require('../../src/domain/repositories/analyticsRepository');
const { LIMITS, CLONE_CONFIG } = require('../../src/infrastructure/config/limits');

function createMockRes() {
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

describe('Repaso Backend Hardening: Dead-Route Removal, Admin-Only Publish & Atomic Cloning', () => {
    const rootDir = path.resolve(__dirname, '../..');

    beforeEach(() => {
        jest.clearAllMocks();
        db.pool.mockReset();
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    describe('1. Complete Removal of Deck Guide & Deck Stats (Simulator & Global Analytics Intact)', () => {
        it('removes GET /decks/:deckId/guide and GET /analytics/heatmap across routes, controllers, services and repositories', () => {
            const apiRoutesSrc = fs.readFileSync(path.join(rootDir, 'src/infrastructure/routes/apiRoutes.js'), 'utf8');
            const analyticsRoutesSrc = fs.readFileSync(path.join(rootDir, 'src/infrastructure/routes/analyticsRoutes.js'), 'utf8');

            // Removed deck guide & deck stats routes
            expect(apiRoutesSrc).not.toContain('/guide');
            expect(apiRoutesSrc).not.toContain('getDeckGuide');
            expect(analyticsRoutesSrc).not.toContain('/heatmap');
            expect(analyticsRoutesSrc).not.toContain('getHeatmap');

            // Simulator & global analytics routes preserved intact
            expect(apiRoutesSrc).toContain("router.get('/medico/stats'");
            expect(apiRoutesSrc).toContain("router.get('/medico/evolution'");
            expect(apiRoutesSrc).toContain("router.get('/docente/stats'");
            expect(apiRoutesSrc).toContain("router.get('/docente/evolution'");
            expect(analyticsRoutesSrc).toContain("router.post('/diagnostic'");
            expect(analyticsRoutesSrc).toContain("router.get('/real-time'");
            expect(analyticsRoutesSrc).toContain("router.get('/trends'");
            expect(analyticsRoutesSrc).toContain("router.post('/pulse'");

            // Removed controller / service / repository methods
            expect(deckController.getDeckGuide).toBeUndefined();
            expect(deckController._extractImageUrls).toBeUndefined();
            expect(DeckServiceSingleton.getDeckGuide).toBeUndefined();
            expect(flashcardRepository.getDeckGuide).toBeUndefined();
            expect(AnalyticsController.prototype.getHeatmap).toBeUndefined();
            expect(AnalyticsService.prototype.getHeatmapData).toBeUndefined();
            expect(AnalyticsRepository.prototype.getHeatmapDataRaw).toBeUndefined();
        });

        it('protects PUT /decks/:deckId/visibility with auth + adminOnly at route layer', () => {
            const apiRoutesSrc = fs.readFileSync(path.join(rootDir, 'src/infrastructure/routes/apiRoutes.js'), 'utf8');
            expect(apiRoutesSrc).toMatch(
                /router\.put\(['"]\/decks\/:deckId\/visibility['"],\s*auth,\s*adminOnly,\s*DeckController\.toggleVisibility\)/
            );
        });

        it('flashcardRepository.isMediaInUse and getDeckTreeImages no longer query decks.description', async () => {
            db.query.mockResolvedValueOnce({ rows: [{ count: '0' }] });
            const inUse = await flashcardRepository.isMediaInUse('flashcards/sample.webp');
            expect(inUse).toBe(false);
            expect(db.query).toHaveBeenCalledTimes(1);
            expect(db.query.mock.calls[0][0]).not.toContain('description');

            db.query.mockClear();
            db.query.mockResolvedValueOnce({ rows: [] });
            await flashcardRepository.getDeckTreeImages('user-1', 'deck-1');
            expect(db.query.mock.calls[0][0]).not.toContain('description');
        });
    });

    describe('2. Strict Admin-Only Deck Publishing (role === "admin") Across Every Write Path', () => {
        it('rejects non-admin users (free, basic, advanced, teacher, spoofed subscriptionTier) on toggleVisibility with 403', async () => {
            const nonAdminUsers = [
                { id: 'u1', role: 'student', subscriptionTier: 'free' },
                { id: 'u2', role: 'student', subscriptionTier: 'basic' },
                { id: 'u3', role: 'student', subscriptionTier: 'advanced' },
                { id: 'u4', role: 'teacher', subscriptionTier: 'advanced' },
                { id: 'u5', role: 'student', subscriptionTier: 'admin' } // spoofed tier without admin role
            ];

            const spy = jest.spyOn(DeckServiceSingleton, 'updateDeckVisibility');

            for (const user of nonAdminUsers) {
                const req = { user, params: { deckId: 'deck-1' }, body: { is_public: true, category: 'Medicina' } };
                const res = createMockRes();
                await deckController.toggleVisibility(req, res);

                expect(res.statusCode).toBe(403);
                expect(res.body).toEqual(expect.objectContaining({ code: 'ADMIN_ONLY_PUBLISH' }));
            }

            expect(spy).not.toHaveBeenCalled();
        });

        it('rejects non-admin attempting to set is_public or isPublic on POST /api/decks (createDeck) with 403', async () => {
            const createSpy = jest.spyOn(DeckServiceSingleton, 'createDeck');

            for (const body of [
                { name: 'Intento 1', is_public: true },
                { name: 'Intento 2', isPublic: true },
                { name: 'Intento 3', is_public: 'true' }
            ]) {
                const req = {
                    user: { id: 'student-1', role: 'student', subscriptionTier: 'advanced' },
                    body
                };
                const res = createMockRes();
                await deckController.createDeck(req, res);

                expect(res.statusCode).toBe(403);
                expect(res.body).toEqual(expect.objectContaining({ code: 'ADMIN_ONLY_PUBLISH' }));
            }

            expect(createSpy).not.toHaveBeenCalled();
        });

        it('rejects non-admin attempting to set or toggle is_public/isPublic on PUT /api/decks/:deckId (updateDeck) with 403', async () => {
            const updateSpy = jest.spyOn(DeckServiceSingleton, 'updateDeck');

            for (const body of [
                { name: 'Editado', is_public: true },
                { name: 'Editado', isPublic: true },
                { name: 'Editado', is_public: false }
            ]) {
                const req = {
                    user: { id: 'student-1', role: 'student', subscriptionTier: 'advanced' },
                    params: { deckId: 'deck-1' },
                    body
                };
                const res = createMockRes();
                await deckController.updateDeck(req, res);

                expect(res.statusCode).toBe(403);
                expect(res.body).toEqual(expect.objectContaining({ code: 'ADMIN_ONLY_PUBLISH' }));
            }

            expect(updateSpy).not.toHaveBeenCalled();
        });

        it('allows regular users to create and update private decks without description/guide logic', async () => {
            const createSpy = jest.spyOn(DeckServiceSingleton, 'createDeck').mockResolvedValue({
                id: 'deck-new',
                name: 'Cardiología',
                is_public: false
            });
            const syncSpy = jest.spyOn(deckController, '_syncUsage').mockResolvedValue();

            const reqCreate = {
                user: { id: 'student-1', role: 'student', subscriptionTier: 'free' },
                body: { name: 'Cardiología', category: 'Medicina', description: '<img src="https://storage.googleapis.com/a.png"><img src="https://storage.googleapis.com/b.png"><img src="https://storage.googleapis.com/c.png">' }
            };
            const resCreate = createMockRes();
            await deckController.createDeck(reqCreate, resCreate);

            expect(resCreate.statusCode).toBe(200);
            expect(createSpy).toHaveBeenCalledWith(
                'student-1',
                'Cardiología',
                'fas fa-layer-group',
                null,
                null,
                'Medicina',
                { isPublic: false, userRole: 'student' }
            );
            expect(syncSpy).toHaveBeenCalled();

            const getSpy = jest.spyOn(DeckServiceSingleton, 'getDeckById').mockResolvedValue({ id: 'deck-new', name: 'Cardiología' });
            const updateSpy = jest.spyOn(DeckServiceSingleton, 'updateDeck').mockResolvedValue({ id: 'deck-new', name: 'Cardiología II' });
            const reqUpdate = {
                user: { id: 'student-1', role: 'student', subscriptionTier: 'free' },
                params: { deckId: 'deck-new' },
                body: { name: 'Cardiología II', icon: 'fas fa-heart', category: 'Medicina' }
            };
            const resUpdate = createMockRes();
            await deckController.updateDeck(reqUpdate, resUpdate);

            expect(getSpy).toHaveBeenCalledWith('student-1', 'deck-new');
            expect(updateSpy).toHaveBeenCalledWith(
                'student-1',
                'deck-new',
                'Cardiología II',
                'fas fa-heart',
                null,
                'Medicina',
                { userRole: 'student' }
            );
            expect(resUpdate.statusCode).toBe(200);
        });

        it('enforces admin-only publishing at domain service level too (defense in depth)', async () => {
            const service = new DeckService({
                updateDeckVisibility: jest.fn(),
                createDeck: jest.fn(),
                updateDeck: jest.fn()
            });

            await expect(
                service.updateDeckVisibility('u1', 'd1', true, 'Medicina', 'student')
            ).rejects.toMatchObject({ statusCode: 403, code: 'ADMIN_ONLY_PUBLISH' });

            await expect(
                service.createDeck('u1', 'Deck', 'fas fa-book', null, null, 'General', { isPublic: true, userRole: 'student' })
            ).rejects.toMatchObject({ statusCode: 403, code: 'ADMIN_ONLY_PUBLISH' });

            await expect(
                service.updateDeck('u1', 'd1', 'Deck', 'fas fa-book', null, 'General', { isPublic: true, userRole: 'teacher' })
            ).rejects.toMatchObject({ statusCode: 403, code: 'ADMIN_ONLY_PUBLISH' });
        });
    });

    describe('3. Hardened Cloning: Duplicate Block (409), 5/Day Cap (429), Free Credits (403/1-credit) & Atomicity', () => {
        const todayLima = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Lima' });

        function buildMockRepo(overrides = {}) {
            return {
                runInTransaction: jest.fn(async (work) => work({ __tx: true })),
                lockUserForClone: jest.fn().mockResolvedValue({
                    id: 'user-1',
                    role: 'student',
                    subscription_tier: 'basic',
                    subscription_status: 'active',
                    usage_count: 0,
                    max_free_limit: 10,
                    daily_clone_usage: 0,
                    last_usage_reset: todayLima
                }),
                getPublicDeckForClone: jest.fn().mockResolvedValue({
                    id: 'src-deck-uuid',
                    user_id: 'admin-owner',
                    name: 'Farmacología Clínica',
                    icon: 'fas fa-pills',
                    color: null,
                    category: 'Medicina',
                    is_public: true
                }),
                hasUserClonedDeck: jest.fn().mockResolvedValue(false),
                countDailyClones: jest.fn().mockResolvedValue(0),
                recordCloneQuotaUsage: jest.fn().mockResolvedValue({
                    updated: true,
                    row: { usage_count: 1, max_free_limit: 10, daily_clone_usage: 1 }
                }),
                createDeck: jest.fn().mockResolvedValue({
                    id: 'new-clone-uuid',
                    name: 'Farmacología Clínica (Clon)',
                    category: 'Medicina',
                    is_public: false,
                    cloned_from_id: 'src-deck-uuid'
                }),
                getDeckCards: jest.fn().mockResolvedValue([
                    { front_content: '¿Mecanismo de IECA?', back_content: 'Inhibe ECA', image_url: null, explanation_image_url: null, sort_order: 0 }
                ]),
                createFlashcardsManualBatch: jest.fn().mockResolvedValue({ inserted: 1 }),
                incrementDeckSaves: jest.fn().mockResolvedValue(),
                ...overrides
            };
        }

        it('exports CLONE_CONFIG.DAILY_LIMIT = 5 and daily_clones = 5 for free, basic, and advanced in limits.js', () => {
            expect(CLONE_CONFIG.DAILY_LIMIT).toBe(5);
            expect(LIMITS.free.daily_clones).toBe(5);
            expect(LIMITS.basic.daily_clones).toBe(5);
            expect(LIMITS.advanced.daily_clones).toBe(5);
        });

        it('blocks cloning the SAME source deck twice with 409 ALREADY_CLONED (and consumes 0 credits)', async () => {
            const repo = buildMockRepo({ hasUserClonedDeck: jest.fn().mockResolvedValue(true) });
            const service = new DeckService(repo);

            await expect(service.cloneDeck('user-1', 'src-deck-uuid', { userRole: 'student', consumeFreeCredit: true }))
                .rejects.toMatchObject({
                    statusCode: 409,
                    code: 'ALREADY_CLONED'
                });

            expect(repo.recordCloneQuotaUsage).not.toHaveBeenCalled();
            expect(repo.createDeck).not.toHaveBeenCalled();
            expect(repo.incrementDeckSaves).not.toHaveBeenCalled();
        });

        it('blocks duplicate clone even for admin users (409 ALREADY_CLONED)', async () => {
            const repo = buildMockRepo({
                lockUserForClone: jest.fn().mockResolvedValue({
                    id: 'admin-1',
                    role: 'admin',
                    subscription_tier: 'free',
                    subscription_status: 'pending',
                    usage_count: 0,
                    max_free_limit: 10,
                    daily_clone_usage: 20,
                    last_usage_reset: todayLima
                }),
                hasUserClonedDeck: jest.fn().mockResolvedValue(true)
            });
            const service = new DeckService(repo);

            await expect(service.cloneDeck('admin-1', 'src-deck-uuid', { userRole: 'admin' }))
                .rejects.toMatchObject({ statusCode: 409, code: 'ALREADY_CLONED' });
        });

        it('maps PostgreSQL 23505 unique constraint violation on concurrent duplicate clone to 409 ALREADY_CLONED', async () => {
            const pgUniqueErr = Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' });
            const repo = buildMockRepo({
                createDeck: jest.fn().mockRejectedValue(pgUniqueErr)
            });
            const service = new DeckService(repo);

            await expect(service.cloneDeck('user-1', 'src-deck-uuid'))
                .rejects.toMatchObject({ statusCode: 409, code: 'ALREADY_CLONED' });
        });

        it('blocks non-admin users (Free, Basic, and Advanced) after 5 clones/day with 429 DAILY_CLONE_LIMIT_REACHED', async () => {
            for (const plan of [
                { subscription_tier: 'free', subscription_status: 'pending' },
                { subscription_tier: 'basic', subscription_status: 'active' },
                { subscription_tier: 'advanced', subscription_status: 'active' }
            ]) {
                const repo = buildMockRepo({
                    lockUserForClone: jest.fn().mockResolvedValue({
                        id: 'user-cap',
                        role: 'student',
                        ...plan,
                        usage_count: 1,
                        max_free_limit: 10,
                        daily_clone_usage: 5,
                        last_usage_reset: todayLima
                    })
                });
                const service = new DeckService(repo);

                await expect(service.cloneDeck('user-cap', 'src-deck-uuid'))
                    .rejects.toMatchObject({
                        statusCode: 429,
                        code: 'DAILY_CLONE_LIMIT_REACHED',
                        limit: 5,
                        dailyClonesUsed: 5
                    });

                expect(repo.recordCloneQuotaUsage).not.toHaveBeenCalled();
                expect(repo.createDeck).not.toHaveBeenCalled();
            }
        });

        it('resets daily_clone_usage automatically on a new America/Lima calendar day', async () => {
            const repo = buildMockRepo({
                lockUserForClone: jest.fn().mockResolvedValue({
                    id: 'user-basic',
                    role: 'student',
                    subscription_tier: 'basic',
                    subscription_status: 'active',
                    usage_count: 0,
                    max_free_limit: 10,
                    daily_clone_usage: 5,
                    last_usage_reset: '2026-01-01' // previous day
                }),
                recordCloneQuotaUsage: jest.fn().mockResolvedValue({
                    updated: true,
                    row: { usage_count: 0, max_free_limit: 10, daily_clone_usage: 1 }
                })
            });
            const service = new DeckService(repo);

            const res = await service.cloneDeck('user-basic', 'src-deck-uuid');

            expect(res.dailyClonesUsed).toBe(1);
            expect(res.dailyCloneLimit).toBe(5);
            expect(res.creditConsumed).toBe(false);
            expect(repo.recordCloneQuotaUsage).toHaveBeenCalledWith(
                'user-basic',
                expect.objectContaining({
                    incrementDailyClone: true,
                    incrementFreeUsage: false,
                    resetDailyCounters: true,
                    todayDate: todayLima
                }),
                expect.anything()
            );
        });

        it('exempts role === admin from the 5/day clone cap and from Free credit consumption', async () => {
            const repo = buildMockRepo({
                lockUserForClone: jest.fn().mockResolvedValue({
                    id: 'admin-1',
                    role: 'admin',
                    subscription_tier: 'free',
                    subscription_status: 'pending',
                    usage_count: 10,
                    max_free_limit: 10,
                    daily_clone_usage: 25,
                    last_usage_reset: todayLima
                })
            });
            const service = new DeckService(repo);

            const res = await service.cloneDeck('admin-1', 'src-deck-uuid', { userRole: 'admin' });

            expect(res.deck.id).toBe('new-clone-uuid');
            expect(res.dailyCloneLimit).toBeNull();
            expect(res.creditConsumed).toBe(false);
            expect(repo.recordCloneQuotaUsage).not.toHaveBeenCalled();
        });

        it('atomically deducts 1 credit for Free users on clone and returns 403 paywall when credits are exhausted', async () => {
            // Case A: Free user with 1 credit remaining (9/10) -> succeeds and deducts 1 credit atomically
            const repoOk = buildMockRepo({
                lockUserForClone: jest.fn().mockResolvedValue({
                    id: 'free-user',
                    role: 'student',
                    subscription_tier: 'free',
                    subscription_status: 'pending',
                    usage_count: 9,
                    max_free_limit: 10,
                    daily_clone_usage: 1,
                    last_usage_reset: todayLima
                }),
                recordCloneQuotaUsage: jest.fn().mockResolvedValue({
                    updated: true,
                    row: { usage_count: 10, max_free_limit: 10, daily_clone_usage: 2 }
                })
            });
            const serviceOk = new DeckService(repoOk);
            const result = await serviceOk.cloneDeck('free-user', 'src-deck-uuid', { consumeFreeCredit: true });

            expect(result.creditConsumed).toBe(true);
            expect(result.creditConsumedInTx).toBe(true);
            expect(result.dailyClonesUsed).toBe(2);
            expect(repoOk.recordCloneQuotaUsage).toHaveBeenCalledWith(
                'free-user',
                expect.objectContaining({ incrementDailyClone: true, incrementFreeUsage: true }),
                expect.anything()
            );

            // Case B: Free user with 0 credits remaining (10/10) -> 403 paywall
            const repoExhausted = buildMockRepo({
                lockUserForClone: jest.fn().mockResolvedValue({
                    id: 'free-user',
                    role: 'student',
                    subscription_tier: 'free',
                    subscription_status: 'pending',
                    usage_count: 10,
                    max_free_limit: 10,
                    daily_clone_usage: 0,
                    last_usage_reset: todayLima
                })
            });
            const serviceExhausted = new DeckService(repoExhausted);
            await expect(serviceExhausted.cloneDeck('free-user', 'src-deck-uuid', { consumeFreeCredit: true }))
                .rejects.toMatchObject({
                    statusCode: 403,
                    code: 'FREE_LIVES_EXHAUSTED',
                    reason: 'FREE_LIVES_EXHAUSTED',
                    paywall: true
                });
            expect(repoExhausted.createDeck).not.toHaveBeenCalled();

            // Case C: Concurrent race where atomic UPDATE returns updated:false -> 403 paywall
            const repoRace = buildMockRepo({
                lockUserForClone: jest.fn().mockResolvedValue({
                    id: 'free-user',
                    role: 'student',
                    subscription_tier: 'free',
                    subscription_status: 'pending',
                    usage_count: 9,
                    max_free_limit: 10,
                    daily_clone_usage: 0,
                    last_usage_reset: todayLima
                }),
                recordCloneQuotaUsage: jest.fn().mockResolvedValue({ updated: false, row: null })
            });
            const serviceRace = new DeckService(repoRace);
            await expect(serviceRace.cloneDeck('free-user', 'src-deck-uuid', { consumeFreeCredit: true }))
                .rejects.toMatchObject({
                    statusCode: 403,
                    code: 'FREE_LIVES_EXHAUSTED',
                    paywall: true
                });
            expect(repoRace.createDeck).not.toHaveBeenCalled();
        });

        it('DeckController.cloneDeck maps 409, 429, 403 paywall, 404 cleanly and avoids double-charging credits', async () => {
            const syncSpy = jest.spyOn(deckController, '_syncUsage').mockResolvedValue();

            // Success with creditConsumedInTx: true -> _syncUsage MUST NOT run again
            jest.spyOn(DeckServiceSingleton, 'cloneDeck').mockResolvedValueOnce({
                deck: { id: 'clone-1', name: 'Mazo (Clon)', is_public: false, cloned_from_id: 'src-1' },
                dailyClonesUsed: 1,
                dailyCloneLimit: 5,
                creditConsumed: true,
                creditConsumedInTx: true
            });
            const reqOk = { user: { id: 'free-1', role: 'student', subscriptionTier: 'free' }, params: { deckId: 'src-1' }, usageType: 'usage_count' };
            const resOk = createMockRes();
            await deckController.cloneDeck(reqOk, resOk);

            expect(resOk.statusCode).toBe(200);
            expect(resOk.body).toEqual(expect.objectContaining({
                success: true,
                dailyClonesUsed: 1,
                dailyCloneLimit: 5,
                creditConsumed: true
            }));
            expect(syncSpy).not.toHaveBeenCalled();

            // 409 ALREADY_CLONED
            jest.spyOn(DeckServiceSingleton, 'cloneDeck').mockRejectedValueOnce(
                Object.assign(new Error('Ya has clonado este mazo en tu biblioteca.'), { statusCode: 409, code: 'ALREADY_CLONED' })
            );
            const res409 = createMockRes();
            await deckController.cloneDeck(reqOk, res409);
            expect(res409.statusCode).toBe(409);
            expect(res409.body).toEqual({
                error: 'Ya has clonado este mazo en tu biblioteca.',
                code: 'ALREADY_CLONED'
            });

            // 429 DAILY_CLONE_LIMIT_REACHED
            jest.spyOn(DeckServiceSingleton, 'cloneDeck').mockRejectedValueOnce(
                Object.assign(new Error('Has alcanzado el límite diario de 5 clonaciones de mazos. Vuelve mañana.'), {
                    statusCode: 429,
                    code: 'DAILY_CLONE_LIMIT_REACHED',
                    limit: 5,
                    dailyClonesUsed: 5
                })
            );
            const res429 = createMockRes();
            await deckController.cloneDeck(reqOk, res429);
            expect(res429.statusCode).toBe(429);
            expect(res429.body).toEqual({
                error: 'Has alcanzado el límite diario de 5 clonaciones de mazos. Vuelve mañana.',
                code: 'DAILY_CLONE_LIMIT_REACHED',
                limit: 5,
                dailyClonesUsed: 5
            });

            // 403 FREE_LIVES_EXHAUSTED paywall
            jest.spyOn(DeckServiceSingleton, 'cloneDeck').mockRejectedValueOnce(
                Object.assign(new Error('Se han agotado tus vidas de prueba.'), {
                    statusCode: 403,
                    code: 'FREE_LIVES_EXHAUSTED',
                    reason: 'FREE_LIVES_EXHAUSTED',
                    paywall: true
                })
            );
            const res403 = createMockRes();
            await deckController.cloneDeck(reqOk, res403);
            expect(res403.statusCode).toBe(403);
            expect(res403.body).toEqual(expect.objectContaining({
                code: 'FREE_LIVES_EXHAUSTED',
                reason: 'FREE_LIVES_EXHAUSTED',
                paywall: true
            }));

            // Unexpected DB error -> generic 500 without leaking raw message
            const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
            jest.spyOn(DeckServiceSingleton, 'cloneDeck').mockRejectedValueOnce(new Error('SECRET_SQL_INTERNAL_DETAILS'));
            const res500 = createMockRes();
            await deckController.cloneDeck(reqOk, res500);
            expect(res500.statusCode).toBe(500);
            expect(res500.body.error).toBe('Error al clonar el mazo');
            expect(res500.body.error).not.toContain('SECRET_SQL');
            errSpy.mockRestore();
        });
    });

    describe('4. FlashcardRepository Transaction Safety, SAVEPOINT Pre-Migration Fallback & SQL Migration Integrity', () => {
        it('executes BEGIN/COMMIT and releases client on runInTransaction success, and ROLLBACK on error', async () => {
            const mockClient = {
                query: jest.fn().mockResolvedValue({ rows: [] }),
                release: jest.fn()
            };
            db.pool.mockReturnValue({ connect: jest.fn().mockResolvedValue(mockClient) });

            const out = await flashcardRepository.runInTransaction(async (client) => {
                await client.query('SELECT 1');
                return 'ok';
            });
            expect(out).toBe('ok');
            expect(mockClient.query.mock.calls.map(c => c[0])).toEqual(['BEGIN', 'SELECT 1', 'COMMIT']);
            expect(mockClient.release).toHaveBeenCalledTimes(1);

            mockClient.query.mockClear();
            mockClient.release.mockClear();
            await expect(
                flashcardRepository.runInTransaction(async () => {
                    throw new Error('boom');
                })
            ).rejects.toThrow('boom');
            expect(mockClient.query.mock.calls.map(c => c[0])).toEqual(['BEGIN', 'ROLLBACK']);
            expect(mockClient.release).toHaveBeenCalledTimes(1);
        });

        it('uses SAVEPOINT when falling back inside a transaction on legacy schema (42703 / 22P02)', async () => {
            const err22P02 = Object.assign(new Error('invalid input syntax for type integer'), { code: '22P02' });
            const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
            const mockClient = {
                query: jest.fn()
                    .mockResolvedValueOnce({ rows: [] }) // SAVEPOINT
                    .mockRejectedValueOnce(err22P02)     // Primary INSERT with UUID into legacy INT column
                    .mockResolvedValueOnce({ rows: [] }) // ROLLBACK TO SAVEPOINT
                    .mockResolvedValueOnce({ rows: [] }) // RELEASE SAVEPOINT
                    .mockResolvedValueOnce({ rows: [{ id: 'fallback-deck', name: 'Mazo (Clon)', is_public: false }] })
            };

            const created = await flashcardRepository.createDeck(
                'user-1',
                'Mazo (Clon)',
                'USER',
                'MANUAL',
                'fas fa-book',
                null,
                null,
                'Medicina',
                { isPublic: false, clonedFromId: '11111111-1111-4111-8111-111111111111', client: mockClient }
            );

            expect(created.id).toBe('fallback-deck');
            expect(mockClient.query.mock.calls[0][0]).toMatch(/^SAVEPOINT sp_/);
            expect(mockClient.query.mock.calls[2][0]).toMatch(/^ROLLBACK TO SAVEPOINT sp_/);
            warnSpy.mockRestore();
        });

        it('verifies idempotent SQL migration script and synced database_schema.sql', () => {
            const migrationSql = fs.readFileSync(
                path.join(rootDir, 'src/infrastructure/database/20261129_deck_clone_hardening.sql'),
                'utf8'
            );
            const schemaSql = fs.readFileSync(
                path.join(rootDir, 'src/infrastructure/database/database_schema.sql'),
                'utf8'
            );

            expect(migrationSql).toContain('ALTER COLUMN cloned_from_id TYPE UUID');
            expect(migrationSql).toContain('decks_cloned_from_id_fkey');
            expect(migrationSql).toContain('CREATE UNIQUE INDEX IF NOT EXISTS idx_decks_user_cloned_from_unique');
            expect(migrationSql).toContain('ADD COLUMN IF NOT EXISTS daily_clone_usage INTEGER NOT NULL DEFAULT 0');
            expect(migrationSql).toContain("AT TIME ZONE 'America/Lima'");
            expect(migrationSql).toContain('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.decks');

            expect(schemaSql).toContain('cloned_from_id UUID');
            expect(schemaSql).not.toContain('cloned_from_id INTEGER');
            expect(schemaSql).toContain('daily_clone_usage INTEGER NOT NULL DEFAULT 0');
            expect(schemaSql).toContain('idx_decks_user_cloned_from_unique');
        });
    });
});
