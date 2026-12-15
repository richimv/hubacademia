const mockUsageService = {
    findLimitsProfileById: jest.fn(),
    renewFreeLivesIfNeeded: jest.fn(),
    expireSubscription: jest.fn(),
    resetDailyUsage: jest.fn(),
    resetMonthlyFlashcards: jest.fn()
};

jest.mock('../../src/domain/services/usageService', () => {
    return jest.fn().mockImplementation(() => mockUsageService);
});

const checkAILimits = require('../../src/application/middlewares/checkLimitsMiddleware');

describe('Check Limits Middleware', () => {
    let mockReq;
    let mockRes;
    let mockNext;
    let dbUser;

    beforeEach(() => {
        jest.clearAllMocks();
        mockReq = {
            user: { id: 1 },
            body: {},
            path: '',
            originalUrl: ''
        };
        mockRes = {
            status: jest.fn().mockReturnThis(),
            json: jest.fn().mockReturnThis()
        };
        mockNext = jest.fn();

        const todayPer = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Lima' });

        // Default mock user
        dbUser = {
            subscription_tier: 'free',
            subscription_status: 'pending',
            usage_count: 5,
            max_free_limit: 10,
            daily_ai_usage: 0,
            last_usage_reset: todayPer,
            last_free_renewal: new Date().toISOString() // Avoid weekly reset block in middleware
        };

        mockUsageService.findLimitsProfileById.mockImplementation(async () => ({ ...dbUser }));
        mockUsageService.renewFreeLivesIfNeeded.mockResolvedValue(false);
        mockUsageService.expireSubscription.mockResolvedValue(true);
        mockUsageService.resetDailyUsage.mockResolvedValue(true);
        mockUsageService.resetMonthlyFlashcards.mockResolvedValue({ reset: true });
    });

    it('should set req.usageType to null and req.cost to 0 for chat_standard (General Chat zero consumption)', async () => {
        dbUser.subscription_tier = 'free';
        dbUser.usage_count = 10; // Exhausted lives

        const middleware = checkAILimits('chat_standard');
        await middleware(mockReq, mockRes, mockNext);

        expect(mockReq.usageType).toBeNull();
        expect(mockReq.cost).toBe(0);
        expect(mockNext).toHaveBeenCalled();
    });

    it('should set req.usageType to null for active basic user in chat_standard', async () => {
        dbUser.subscription_tier = 'basic';
        dbUser.subscription_status = 'active';
        dbUser.daily_ai_usage = 50; // Max usage

        const middleware = checkAILimits('chat_standard');
        await middleware(mockReq, mockRes, mockNext);

        expect(mockReq.usageType).toBeNull();
        expect(mockNext).toHaveBeenCalled();
    });

    it('should set req.usageType to null for active advanced user in chat_standard', async () => {
        dbUser.subscription_tier = 'advanced';
        dbUser.subscription_status = 'active';
        dbUser.daily_ai_usage = 100;

        const middleware = checkAILimits('chat_standard');
        await middleware(mockReq, mockRes, mockNext);

        expect(mockReq.usageType).toBeNull();
        expect(mockNext).toHaveBeenCalled();
    });

    it('should enforce limits for monthly_flashcards for free user with lives exhausted', async () => {
        mockReq.method = 'POST';
        mockReq.path = '/decks/1/cards';
        dbUser.subscription_tier = 'free';
        dbUser.usage_count = 10;

        const middleware = checkAILimits('monthly_flashcards');
        await middleware(mockReq, mockRes, mockNext);

        expect(mockRes.status).toHaveBeenCalledWith(403);
        expect(mockNext).not.toHaveBeenCalled();
    });

    it('should charge 1 life for free user with remaining lives in monthly_flashcards (including deck clone)', async () => {
        mockReq.method = 'POST';
        mockReq.path = '/decks/123/clone';
        dbUser.subscription_tier = 'free';
        dbUser.usage_count = 5;

        const middleware = checkAILimits('monthly_flashcards');
        await middleware(mockReq, mockRes, mockNext);

        expect(mockReq.usageType).toBe('usage_count');
        expect(mockNext).toHaveBeenCalled();
    });

    it('should return 403 with paywall:true and code FREE_LIVES_EXHAUSTED when free user has 0 credits on deck clone', async () => {
        mockReq.method = 'POST';
        mockReq.path = '/decks/123/clone';
        dbUser.subscription_tier = 'free';
        dbUser.usage_count = 10;
        dbUser.max_free_limit = 10;

        const middleware = checkAILimits('monthly_flashcards');
        await middleware(mockReq, mockRes, mockNext);

        expect(mockRes.status).toHaveBeenCalledWith(403);
        expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({
            code: 'FREE_LIVES_EXHAUSTED',
            reason: 'FREE_LIVES_EXHAUSTED',
            paywall: true
        }));
        expect(mockNext).not.toHaveBeenCalled();
    });

    it('should allow Basic active user in Quiz/Repaso tutor without RAG and consume daily_ai_usage', async () => {
        mockReq.body = { context: { type: 'quiz_tutor' } };
        dbUser.subscription_tier = 'basic';
        dbUser.subscription_status = 'active';
        dbUser.daily_ai_usage = 10;

        const middleware = checkAILimits('chat_standard');
        await middleware(mockReq, mockRes, mockNext);

        expect(mockReq.usageType).toBe('daily_ai_usage');
        expect(mockReq.useRag).toBe(false);
        expect(mockNext).toHaveBeenCalled();
    });

    it('should block Basic active user in Quiz/Repaso tutor when daily_ai_usage reaches 50', async () => {
        mockReq.body = { context: { type: 'flashcard_tutor' } };
        dbUser.subscription_tier = 'basic';
        dbUser.subscription_status = 'active';
        dbUser.daily_ai_usage = 50;

        const middleware = checkAILimits('chat_standard');
        await middleware(mockReq, mockRes, mockNext);

        expect(mockRes.status).toHaveBeenCalledWith(403);
        expect(mockNext).not.toHaveBeenCalled();
    });

    it('should allow Advanced active user in Quiz tutor with RAG when under 25 daily_rag_usage', async () => {
        mockReq.body = { context: { type: 'quiz_tutor' } };
        dbUser.subscription_tier = 'advanced';
        dbUser.subscription_status = 'active';
        dbUser.daily_ai_usage = 10;
        dbUser.daily_rag_usage = 5;

        const middleware = checkAILimits('chat_standard');
        await middleware(mockReq, mockRes, mockNext);

        expect(mockReq.usageType).toBe('daily_ai_usage');
        expect(mockReq.useRag).toBe(true);
        expect(mockReq.incrementRag).toBe(true);
        expect(mockNext).toHaveBeenCalled();
    });

    it('should allow Advanced user in Flashcard tutor without consuming daily_rag_usage', async () => {
        mockReq.body = { context: { type: 'flashcard_tutor' } };
        dbUser.subscription_tier = 'advanced';
        dbUser.subscription_status = 'active';
        dbUser.daily_ai_usage = 10;
        dbUser.daily_rag_usage = 5;

        const middleware = checkAILimits('chat_standard');
        await middleware(mockReq, mockRes, mockNext);

        expect(mockReq.usageType).toBe('daily_ai_usage');
        expect(mockReq.useRag).toBe(false);
        expect(mockReq.incrementRag).toBe(false);
        expect(mockNext).toHaveBeenCalled();
    });

    it('should fallback Advanced user to non-RAG in Quiz tutor when daily_rag_usage reaches 25', async () => {
        mockReq.body = { context: { type: 'quiz_tutor' } };
        dbUser.subscription_tier = 'advanced';
        dbUser.subscription_status = 'active';
        dbUser.daily_ai_usage = 30;
        dbUser.daily_rag_usage = 25;

        const middleware = checkAILimits('chat_standard');
        await middleware(mockReq, mockRes, mockNext);

        expect(mockReq.usageType).toBe('daily_ai_usage');
        expect(mockReq.useRag).toBe(false);
        expect(mockReq.incrementRag).toBe(false);
        expect(mockNext).toHaveBeenCalled();
    });

    it('should block Free Pending user in Quiz/Repaso tutor when lives are exhausted with accurate Tutor IA & Flashcards copy', async () => {
        mockReq.body = { context: { type: 'quiz_tutor' } };
        dbUser.subscription_tier = 'free';
        dbUser.subscription_status = 'pending';
        dbUser.usage_count = 10;

        const middleware = checkAILimits('chat_standard');
        await middleware(mockReq, mockRes, mockNext);

        expect(mockRes.status).toHaveBeenCalledWith(403);
        expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({
            reason: 'FREE_LIVES_EXHAUSTED',
            paywall: true,
            error: expect.stringContaining('Tutor IA')
        }));
        expect(mockRes.json.mock.calls[0][0].error).not.toMatch(/simuladores/i);
        expect(mockNext).not.toHaveBeenCalled();
    });

    describe('AI Diagnostic Routing & Quotas (/api/analytics/diagnostic)', () => {
        it('should block Free users requesting diagnostic with 403 PREMIUM_ONLY_FEATURE without consuming usage_count', async () => {
            mockReq.path = '/api/analytics/diagnostic';
            dbUser.subscription_tier = 'free';
            dbUser.subscription_status = 'pending';
            dbUser.usage_count = 5;

            const middleware = checkAILimits('chat_standard');
            await middleware(mockReq, mockRes, mockNext);

            expect(mockRes.status).toHaveBeenCalledWith(403);
            expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({
                error: 'El diagnóstico cognitivo requiere un pase activo con historial guardado.',
                reason: 'PREMIUM_ONLY_FEATURE',
                code: 'PREMIUM_ONLY_FEATURE',
                paywall: true
            }));
            expect(mockReq.usageType).toBeUndefined();
            expect(mockNext).not.toHaveBeenCalled();
        });

        it('should also block Free users with exhausted lives requesting diagnostic with 403 PREMIUM_ONLY_FEATURE', async () => {
            mockReq.path = '/api/analytics/diagnostic';
            dbUser.subscription_tier = 'free';
            dbUser.subscription_status = 'pending';
            dbUser.usage_count = 10;

            const middleware = checkAILimits('chat_standard');
            await middleware(mockReq, mockRes, mockNext);

            expect(mockRes.status).toHaveBeenCalledWith(403);
            expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({
                reason: 'PREMIUM_ONLY_FEATURE',
                code: 'PREMIUM_ONLY_FEATURE',
                paywall: true
            }));
            expect(mockNext).not.toHaveBeenCalled();
        });

        it('should NOT charge tokens for Basic active users requesting diagnostic (heuristic static fallback)', async () => {
            mockReq.path = '/api/analytics/diagnostic';
            dbUser.subscription_tier = 'basic';
            dbUser.subscription_status = 'active';
            dbUser.daily_ai_usage = 10;

            const middleware = checkAILimits('chat_standard');
            await middleware(mockReq, mockRes, mockNext);

            expect(mockReq.usageType).toBeNull();
            expect(mockReq.cost).toBe(0);
            expect(mockReq.fallbackToStatic).toBe(true);
            expect(mockNext).toHaveBeenCalled();
        });

        it('should charge 1 daily_ai_usage for Advanced active users requesting diagnostic with Gemini', async () => {
            mockReq.path = '/api/analytics/diagnostic';
            dbUser.subscription_tier = 'advanced';
            dbUser.subscription_status = 'active';
            dbUser.daily_ai_usage = 10;

            const middleware = checkAILimits('chat_standard');
            await middleware(mockReq, mockRes, mockNext);

            expect(mockReq.usageType).toBe('daily_ai_usage');
            expect(mockReq.cost).toBe(1);
            expect(mockReq.fallbackToStatic).toBeUndefined();
            expect(mockNext).toHaveBeenCalled();
        });

        it('should fallback to static heuristic without error for Advanced users when daily_ai_usage is exhausted (100)', async () => {
            mockReq.path = '/api/analytics/diagnostic';
            dbUser.subscription_tier = 'advanced';
            dbUser.subscription_status = 'active';
            dbUser.daily_ai_usage = 100;

            const middleware = checkAILimits('chat_standard');
            await middleware(mockReq, mockRes, mockNext);

            expect(mockReq.usageType).toBeNull();
            expect(mockReq.cost).toBe(0);
            expect(mockReq.fallbackToStatic).toBe(true);
            expect(mockNext).toHaveBeenCalled();
        });
    });

    describe('Simulator Daily Quota Gating (Free 5/day vs Paid 15/50)', () => {
        it('should allow registered Free user under 5 daily quick simulators even with 0 monthly trial credits left and NEVER consume usage_count', async () => {
            mockReq.path = '/docente/start';
            dbUser.subscription_tier = 'free';
            dbUser.subscription_status = 'pending';
            dbUser.usage_count = 10; // All monthly AI/Flashcard credits exhausted
            dbUser.max_free_limit = 10;
            dbUser.daily_simulator_usage = 4;

            const middleware = checkAILimits('simulator');
            await middleware(mockReq, mockRes, mockNext);

            expect(mockReq.usageType).toBe('daily_simulator_usage');
            expect(mockReq.cost).toBe(1);
            expect(mockReq.user.dailySimulatorUsage).toBe(4);
            expect(mockNext).toHaveBeenCalled();
            expect(mockRes.status).not.toHaveBeenCalledWith(403);
        });

        it('should block registered Free user when daily_simulator_usage reaches 5 with DAILY_SIMULATOR_LIMIT_REACHED', async () => {
            mockReq.path = '/medico/start';
            dbUser.subscription_tier = 'free';
            dbUser.subscription_status = 'pending';
            dbUser.usage_count = 0; // Still has 10 monthly credits, but hit 5/day simulator cap
            dbUser.daily_simulator_usage = 5;

            const middleware = checkAILimits('simulator');
            await middleware(mockReq, mockRes, mockNext);

            expect(mockRes.status).toHaveBeenCalledWith(403);
            expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({
                error: 'Has alcanzado el límite de 5 simulacros rápidos por hoy. Vuelve mañana o activa un pase para practicar más y guardar tu historial.',
                reason: 'DAILY_SIMULATOR_LIMIT_REACHED',
                code: 'DAILY_SIMULATOR_LIMIT_REACHED',
                limit: 5,
                paywall: true
            }));
            expect(mockNext).not.toHaveBeenCalled();
        });

        it('should enforce Basic (15/day) and Advanced (50/day) simulator daily caps', async () => {
            dbUser.subscription_tier = 'basic';
            dbUser.subscription_status = 'active';
            dbUser.daily_simulator_usage = 15;

            const middleware = checkAILimits('simulator');
            await middleware(mockReq, mockRes, mockNext);

            expect(mockRes.status).toHaveBeenCalledWith(403);
            expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({
                reason: 'DAILY_LIMIT_EXHAUSTED'
            }));
            expect(mockNext).not.toHaveBeenCalled();

            jest.clearAllMocks();
            dbUser.subscription_tier = 'advanced';
            dbUser.subscription_status = 'active';
            dbUser.daily_simulator_usage = 49;

            await middleware(mockReq, mockRes, mockNext);
            expect(mockReq.usageType).toBe('daily_simulator_usage');
            expect(mockReq.cost).toBe(1);
            expect(mockNext).toHaveBeenCalled();
        });
    });

    describe('Admin Privileges and RAG Access', () => {
        it('should activate RAG for Admin even if subscription_tier is free or status is pending in Quiz Tutor', async () => {
            mockReq.body = { context: { type: 'quiz_tutor' } };
            dbUser.role = 'admin';
            dbUser.subscription_tier = 'free';
            dbUser.subscription_status = 'pending';
            dbUser.daily_ai_usage = 0;
            dbUser.daily_rag_usage = 0;

            const middleware = checkAILimits('chat_standard');
            await middleware(mockReq, mockRes, mockNext);

            expect(mockReq.userTier).toBe('admin');
            expect(mockReq.useRag).toBe(true);
            expect(mockReq.incrementRag).toBe(false);
            expect(mockNext).toHaveBeenCalled();
        });

        it('should NOT block Admin when daily_ai_usage exceeds standard limit and keep RAG active', async () => {
            mockReq.body = { context: { type: 'quiz_tutor' } };
            dbUser.role = 'admin';
            dbUser.subscription_tier = 'admin';
            dbUser.subscription_status = 'active';
            dbUser.daily_ai_usage = 500; // Well above standard 100
            dbUser.daily_rag_usage = 100;

            const middleware = checkAILimits('chat_standard');
            await middleware(mockReq, mockRes, mockNext);

            expect(mockReq.userTier).toBe('admin');
            expect(mockReq.useRag).toBe(true);
            expect(mockNext).toHaveBeenCalled();
            expect(mockRes.status).not.toHaveBeenCalledWith(403);
        });

        it('should keep Flashcard Tutor without RAG for Admin (0% Pinecone pollution)', async () => {
            mockReq.body = { context: { type: 'flashcard_tutor' } };
            dbUser.role = 'admin';
            dbUser.subscription_tier = 'admin';
            dbUser.subscription_status = 'active';

            const middleware = checkAILimits('chat_standard');
            await middleware(mockReq, mockRes, mockNext);

            expect(mockReq.userTier).toBe('admin');
            expect(mockReq.useRag).toBe(false);
            expect(mockNext).toHaveBeenCalled();
        });
    });

    describe('Email Verification Gating (Fase 2)', () => {
        beforeEach(() => {
            mockReq.user = { id: 1, emailVerified: false };
            dbUser.subscription_tier = 'free';
            dbUser.subscription_status = 'pending';
            dbUser.usage_count = 0; // Has 10 theoretical lives, but unverified!
            dbUser.max_free_limit = 10;
        });

        it('should block unverified user requesting AI diagnostic with 403 EMAIL_VERIFICATION_REQUIRED', async () => {
            mockReq.path = '/diagnostic';
            const middleware = checkAILimits('chat_standard');
            await middleware(mockReq, mockRes, mockNext);

            expect(mockRes.status).toHaveBeenCalledWith(403);
            expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({
                reason: 'EMAIL_VERIFICATION_REQUIRED',
                emailVerified: false
            }));
            expect(mockNext).not.toHaveBeenCalled();
        });

        it('should block unverified user interacting with Quiz Tutor with 403 EMAIL_VERIFICATION_REQUIRED', async () => {
            mockReq.body = { context: { type: 'quiz_tutor' } };
            const middleware = checkAILimits('chat_standard');
            await middleware(mockReq, mockRes, mockNext);

            expect(mockRes.status).toHaveBeenCalledWith(403);
            expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({
                reason: 'EMAIL_VERIFICATION_REQUIRED',
                emailVerified: false
            }));
            expect(mockNext).not.toHaveBeenCalled();
        });

        it('should allow unverified user to use General Guide Chat with zero cost and no RAG', async () => {
            mockReq.body = { message: 'Hola, ¿cómo confirmo mi cuenta?' };
            const middleware = checkAILimits('chat_standard');
            await middleware(mockReq, mockRes, mockNext);

            expect(mockReq.cost).toBe(0);
            expect(mockReq.useRag).toBe(false);
            expect(mockReq.usageType).toBeNull();
            expect(mockNext).toHaveBeenCalled();
            expect(mockRes.status).not.toHaveBeenCalledWith(403);
        });

        it('should block unverified user on monthly_flashcards with 403 EMAIL_VERIFICATION_REQUIRED', async () => {
            mockReq.path = '/decks/1/cards';
            const middleware = checkAILimits('monthly_flashcards');
            await middleware(mockReq, mockRes, mockNext);

            expect(mockRes.status).toHaveBeenCalledWith(403);
            expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({
                reason: 'EMAIL_VERIFICATION_REQUIRED',
                emailVerified: false
            }));
            expect(mockNext).not.toHaveBeenCalled();
        });

        it('should block unverified user on simulator (Medicina/Docente start) with 403 EMAIL_VERIFICATION_REQUIRED', async () => {
            mockReq.path = '/medico/start';
            const middleware = checkAILimits('simulator');
            await middleware(mockReq, mockRes, mockNext);

            expect(mockRes.status).toHaveBeenCalledWith(403);
            expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({
                reason: 'EMAIL_VERIFICATION_REQUIRED',
                emailVerified: false
            }));
            expect(mockNext).not.toHaveBeenCalled();
        });

        it('should exempt Admin even if req.user.emailVerified is false', async () => {
            mockReq.user = { id: 1, emailVerified: false, role: 'admin' };
            dbUser.role = 'admin';
            dbUser.subscription_tier = 'admin';
            dbUser.subscription_status = 'active';

            mockReq.path = '/medico/start';
            const middleware = checkAILimits('simulator');
            await middleware(mockReq, mockRes, mockNext);

            expect(mockNext).toHaveBeenCalled();
            expect(mockRes.status).not.toHaveBeenCalledWith(403);
        });

        it('should downgrade local tier variable to free and reset lives when paid subscription has expired', async () => {
            mockReq.user = { id: 1, emailVerified: true, role: 'student' };
            dbUser.subscription_tier = 'advanced';
            dbUser.subscription_status = 'active';
            dbUser.subscription_expires_at = new Date(Date.now() - 86400000).toISOString(); // Expired yesterday
            dbUser.usage_count = 9;

            mockReq.body = { context: { type: 'quiz_tutor' } };
            const middleware = checkAILimits('chat_standard');
            await middleware(mockReq, mockRes, mockNext);

            expect(mockReq.userTier).toBe('free');
            expect(mockReq.usageType).toBe('usage_count');
            expect(mockReq.useRag).toBe(false);
            expect(mockUsageService.expireSubscription).toHaveBeenCalledWith(1);
            expect(mockNext).toHaveBeenCalled();
        });

        it('should return 404 when findLimitsProfileById returns null', async () => {
            mockUsageService.findLimitsProfileById.mockResolvedValueOnce(null);

            const middleware = checkAILimits('chat_standard');
            await middleware(mockReq, mockRes, mockNext);

            expect(mockRes.status).toHaveBeenCalledWith(404);
            expect(mockNext).not.toHaveBeenCalled();
        });

        it('should reload profile after renewFreeLivesIfNeeded returns true and reset daily/monthly counters via UsageService', async () => {
            mockReq.user = { id: 42, emailVerified: true };
            mockReq.body = { context: { type: 'quiz_tutor' } };
            dbUser.subscription_tier = 'free';
            dbUser.subscription_status = 'pending';
            dbUser.usage_count = 10;
            dbUser.last_usage_reset = '2020-01-01';

            mockUsageService.findLimitsProfileById
                .mockResolvedValueOnce({ ...dbUser })
                .mockResolvedValueOnce({ ...dbUser, usage_count: 0, max_free_limit: 10 });
            mockUsageService.renewFreeLivesIfNeeded.mockResolvedValueOnce(true);

            const middleware = checkAILimits('chat_standard');
            await middleware(mockReq, mockRes, mockNext);

            expect(mockUsageService.renewFreeLivesIfNeeded).toHaveBeenCalledWith(42);
            expect(mockUsageService.findLimitsProfileById).toHaveBeenCalledTimes(2);
            expect(mockUsageService.resetDailyUsage).toHaveBeenCalledWith(42, expect.objectContaining({
                todayDate: expect.any(String),
                includeMonthlyFlashcards: true
            }));
            expect(mockReq.usageType).toBe('usage_count');
            expect(mockNext).toHaveBeenCalled();
        });
    });
});
