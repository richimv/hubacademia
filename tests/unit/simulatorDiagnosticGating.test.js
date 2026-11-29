/**
 * Unit tests for SimulatorDash AI Diagnostic (Guest Registration Gate & Authenticated Flow)
 */

function createClassList() {
    const set = new Set();
    return {
        add: jest.fn((...cls) => cls.forEach(c => set.add(c))),
        remove: jest.fn((...cls) => cls.forEach(c => set.delete(c))),
        toggle: jest.fn((c, force) => {
            if (force === undefined) {
                if (set.has(c)) { set.delete(c); return false; }
                set.add(c); return true;
            }
            if (force) set.add(c);
            else set.delete(c);
            return force;
        }),
        contains: jest.fn((c) => set.has(c))
    };
}

function createEl(id) {
    return {
        id,
        textContent: '',
        innerHTML: '',
        dataset: {},
        style: { display: '' },
        classList: createClassList(),
        addEventListener: jest.fn(),
        setAttribute: jest.fn()
    };
}

function setupSimulatorDom({ token = null, user = null, search = '?context=EDUCACION' } = {}) {
    const ids = [
        'ai-initial-state', 'ai-loading-state', 'ai-results-state',
        'ai-initial-heading', 'ai-initial-desc', 'btn-analyze-ai', 'btn-analyze-again',
        'ai-strengths', 'ai-weaknesses', 'ai-strategy-text',
        'ai-readiness-number', 'ai-readiness-level', 'ai-readiness-title', 'ai-readiness-desc',
        'ai-tier-text', 'ai-tier-indicator', 'ai-strategy-badge',
        'ai-highyield-box', 'ai-highyield-text', 'ai-sprint-grid',
        'stat-score', 'stat-accuracy', 'stat-mastery'
    ];
    const byId = new Map(ids.map(id => [id, createEl(id)]));
    byId.get('stat-score').textContent = '15.0';
    byId.get('stat-accuracy').textContent = '75%';
    byId.get('stat-mastery').textContent = '3';

    const localStore = new Map();
    if (token) localStore.set('authToken', token);

    const stateCallbacks = [];

    global.localStorage = {
        getItem: jest.fn((k) => (localStore.has(k) ? localStore.get(k) : null)),
        setItem: jest.fn((k, v) => localStore.set(k, String(v))),
        removeItem: jest.fn((k) => localStore.delete(k))
    };

    global.document = {
        documentElement: {
            setAttribute: jest.fn(),
            getAttribute: jest.fn(() => 'dark')
        },
        body: { dataset: {} },
        title: '',
        getElementById: jest.fn((id) => byId.get(id) || null),
        querySelector: jest.fn(() => null),
        querySelectorAll: jest.fn(() => []),
        addEventListener: jest.fn()
    };

    global.window = {
        innerWidth: 1280,
        location: { search, href: `https://www.hubacademia.com/simulator-dashboard${search}` },
        addEventListener: jest.fn(),
        uiManager: {
            showAuthPromptModal: jest.fn(),
            showPaywallModal: jest.fn(),
            validateFreemiumAction: jest.fn(() => true)
        },
        sessionManager: {
            getUser: jest.fn(() => user),
            isLoggedIn: jest.fn(() => Boolean(user)),
            refreshUser: jest.fn(() => Promise.resolve(user)),
            onStateChange: jest.fn((cb) => stateCallbacks.push(cb))
        },
        AnalyticsApiService: {
            getAIDiagnostic: jest.fn()
        },
        confirmationModal: {
            showAlert: jest.fn()
        }
    };

    let SimulatorDash;
    jest.isolateModules(() => {
        ({ SimulatorDash } = require('../../src/presentation/public/js/simulator-dash'));
    });

    return { SimulatorDash, byId, localStore };
}

describe('SimulatorDash AI Diagnostic (Option 1: Guest Modal Gate & Modular Flow)', () => {
    afterEach(() => {
        jest.restoreAllMocks();
        delete global.window;
        delete global.document;
        delete global.localStorage;
    });

    it('updates initial card copy for guest visitors and opens diagnostic auth modal on click without calling API or simulating fake data', async () => {
        const { SimulatorDash, byId } = setupSimulatorDom({ token: null, user: null });

        SimulatorDash.syncAIDiagnosticInitialState();
        expect(byId.get('ai-initial-heading').textContent).toBe('Diagnóstico Inteligente con tu Cuenta');
        expect(byId.get('btn-analyze-ai').innerHTML).toContain('Regístrate gratis para analizar');

        await SimulatorDash.runAIDiagnosis();

        expect(global.window.uiManager.showAuthPromptModal).toHaveBeenCalledWith({ context: 'diagnostic' });
        expect(global.window.AnalyticsApiService.getAIDiagnostic).not.toHaveBeenCalled();
        expect(byId.get('ai-initial-state').style.display).toBe('flex');
        expect(byId.get('ai-results-state').style.display).toBe('none');
    });

    it('falls back to /login?mode=register if uiManager is unavailable for guests', async () => {
        const { SimulatorDash } = setupSimulatorDom({ token: null, user: null });
        global.window.uiManager = null;

        await SimulatorDash.runAIDiagnosis();

        expect(global.window.location.href).toBe('/login?mode=register');
    });

    it('runs authenticated diagnostic flow, renders results, and uses expected readiness copy for EDUCACION', async () => {
        const authUser = { id: 'u-1', subscriptionTier: 'advanced', subscriptionStatus: 'active', role: 'student' };
        const { SimulatorDash, byId } = setupSimulatorDom({
            token: 'jwt-valid',
            user: authUser,
            search: '?context=EDUCACION'
        });

        SimulatorDash.syncAIDiagnosticInitialState();
        expect(byId.get('ai-initial-heading').textContent).toBe('Análisis Inteligente Disponible');
        expect(byId.get('btn-analyze-ai').innerHTML).toContain('Extraer Insights IA');

        global.window.AnalyticsApiService.getAIDiagnostic.mockResolvedValue({
            success: true,
            source: 'ai',
            readinessIndex: 78,
            readinessLevel: 'Nivel Competente',
            strengths: '<p>Buen dominio global.</p>',
            weaknesses: '<p>Reforzar casuística.</p>',
            strategy: 'Practica 20 preguntas diarias.',
            highYieldTip: 'Revisa criterios CNEB.',
            sprint: [{ step: 1, title: 'Paso Clave', desc: 'Repasa rúbricas.' }]
        });

        await SimulatorDash.runAIDiagnosis();

        expect(global.window.uiManager.validateFreemiumAction).toHaveBeenCalledWith(null, 'diagnostic');
        expect(global.window.AnalyticsApiService.getAIDiagnostic).toHaveBeenCalledWith(
            expect.objectContaining({
                avg_score: '15.0',
                accuracy: 75,
                mastered_cards: 3,
                targetScale: 2,
                target: 'ASCENSO'
            }),
            'EDUCACION'
        );
        expect(byId.get('ai-results-state').style.display).toBe('block');
        expect(byId.get('ai-loading-state').style.display).toBe('none');
        expect(byId.get('ai-readiness-title').textContent).toBe('Precisión global de la práctica');
        expect(byId.get('ai-readiness-number').textContent).toBe('78%');
        expect(byId.get('ai-tier-text').textContent).toBe('👑 Diagnóstico con IA');
        expect(byId.get('ai-highyield-box').style.display).toBe('block');
    });

    it('routes 401 diagnostic errors to auth modal and 403 errors to paywall modal', async () => {
        const authUser = { id: 'u-2', subscriptionTier: 'free', subscriptionStatus: 'pending', role: 'student' };
        const { SimulatorDash, byId } = setupSimulatorDom({ token: 'jwt-old', user: authUser });

        const unauthErr = new Error('No autorizado');
        unauthErr.status = 401;
        global.window.AnalyticsApiService.getAIDiagnostic.mockRejectedValueOnce(unauthErr);

        await SimulatorDash.runAIDiagnosis();
        expect(global.window.uiManager.showAuthPromptModal).toHaveBeenCalledWith({ context: 'diagnostic' });
        expect(byId.get('ai-initial-state').style.display).toBe('flex');

        const paywallErr = new Error('Límite de vidas alcanzado');
        paywallErr.status = 403;
        paywallErr.paywall = true;
        global.window.AnalyticsApiService.getAIDiagnostic.mockRejectedValueOnce(paywallErr);

        await SimulatorDash.runAIDiagnosis();
        expect(global.window.uiManager.showPaywallModal).toHaveBeenCalledWith('Límite de vidas alcanzado', 'diagnostic');
    });
});
