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
    const listeners = {};
    const el = {
        id,
        textContent: '',
        innerHTML: '',
        hidden: false,
        href: '#',
        dataset: {},
        style: { display: '' },
        classList: createClassList(),
        childrenBySelector: {},
        addEventListener: jest.fn((ev, fn) => {
            listeners[ev] = listeners[ev] || [];
            listeners[ev].push(fn);
        }),
        dispatchEvent: jest.fn((evObj) => {
            const list = listeners[evObj.type] || [];
            list.forEach(fn => fn(evObj));
        }),
        querySelector: jest.fn((sel) => el.childrenBySelector[sel] || null),
        setAttribute: jest.fn(),
        click: jest.fn()
    };
    return el;
}

function setupSimulatorDom({ token = null, user = null, search = '?context=EDUCACION' } = {}) {
    const ids = [
        'ai-initial-state', 'ai-loading-state', 'ai-results-state',
        'ai-initial-heading', 'ai-initial-desc', 'btn-analyze-ai', 'btn-analyze-again',
        'ai-strengths', 'ai-weaknesses', 'ai-strategy-text',
        'ai-readiness-number', 'ai-readiness-level', 'ai-readiness-title', 'ai-readiness-desc',
        'ai-tier-text', 'ai-tier-indicator', 'ai-strategy-badge',
        'ai-highyield-box', 'ai-highyield-text', 'ai-sprint-grid',
        'stat-score', 'stat-accuracy', 'stat-mastery',
        'btn-mode-arcade', 'btn-mode-study', 'btn-mode-real', 'arcade-free-quota-pill',
        'free-history-locked-panel', 'analytics-kpi-filters', 'stats-overview-grid',
        'visual-analytics-header', 'evolution-doughnut-row', 'mastery-bars-row',
        'btn-start-config', 'loading', 'dashboard-content'
    ];
    const byId = new Map(ids.map(id => [id, createEl(id)]));
    byId.get('stat-score').textContent = '15.0';
    byId.get('stat-accuracy').textContent = '75%';
    byId.get('stat-mastery').textContent = '3';
    ['btn-mode-arcade', 'btn-mode-study', 'btn-mode-real'].forEach(id => {
        byId.get(id).childrenBySelector['.mode-cta'] = createEl(`${id}-cta`);
    });
    const unlockCtaEl = createEl('btn-unlock-history-cta');
    byId.get('free-history-locked-panel').childrenBySelector['#btn-unlock-history-cta'] = unlockCtaEl;
    byId.set('btn-unlock-history-cta', unlockCtaEl);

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
        createElement: jest.fn((tag) => createEl(tag)),
        head: { appendChild: jest.fn() },
        addEventListener: jest.fn()
    };

    global.window = {
        innerWidth: 1280,
        AppConfig: { API_URL: '' },
        NetworkService: { fetch: jest.fn() },
        location: { search, href: `https://www.hubacademia.com/simulator-dashboard${search}` },
        addEventListener: jest.fn(),
        uiManager: {
            showAuthPromptModal: jest.fn(),
            showPaywallModal: jest.fn(),
            showToast: jest.fn(),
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

    return { SimulatorDash, byId, localStore, stateCallbacks };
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

    it('locks Diagnóstico IA for authenticated Free users and opens diagnostic_locked paywall without calling API', async () => {
        const freeUser = { id: 'u-free', subscriptionTier: 'free', subscriptionStatus: 'pending', role: 'student', usageCount: 2 };
        const { SimulatorDash, byId } = setupSimulatorDom({ token: 'jwt-free', user: freeUser });

        SimulatorDash.syncAIDiagnosticInitialState();
        expect(byId.get('ai-initial-heading').textContent).toBe('Diagnóstico IA con pase activo');
        expect(byId.get('btn-analyze-ai').innerHTML).toContain('Disponible con un pase');
        expect(byId.get('btn-analyze-ai').classList.contains('btn-ai-action--locked')).toBe(true);

        await SimulatorDash.runAIDiagnosis();

        expect(global.window.uiManager.showPaywallModal).toHaveBeenCalledWith(null, 'diagnostic_locked');
        expect(global.window.AnalyticsApiService.getAIDiagnostic).not.toHaveBeenCalled();
        expect(byId.get('ai-initial-state').style.display).toBe('flex');
    });

    it('routes 401 diagnostic errors to auth modal and 403 errors to centralized paywall modal for active pass users', async () => {
        const paidUser = { id: 'u-2', subscriptionTier: 'basic', subscriptionStatus: 'active', role: 'student' };
        const { SimulatorDash, byId } = setupSimulatorDom({ token: 'jwt-old', user: paidUser });

        const unauthErr = new Error('No autorizado');
        unauthErr.status = 401;
        global.window.AnalyticsApiService.getAIDiagnostic.mockRejectedValueOnce(unauthErr);

        await SimulatorDash.runAIDiagnosis();
        expect(global.window.uiManager.showAuthPromptModal).toHaveBeenCalledWith({ context: 'diagnostic' });
        expect(byId.get('ai-initial-state').style.display).toBe('flex');

        const lockedErr = new Error('Requiere pase con historial');
        lockedErr.status = 403;
        lockedErr.code = 'PREMIUM_ONLY_FEATURE';
        lockedErr.paywall = true;
        global.window.AnalyticsApiService.getAIDiagnostic.mockRejectedValueOnce(lockedErr);

        await SimulatorDash.runAIDiagnosis();
        expect(global.window.uiManager.showPaywallModal).toHaveBeenCalledWith('Requiere pase con historial', 'diagnostic_locked');

        const paywallErr = new Error('Cuota diaria alcanzada');
        paywallErr.status = 403;
        paywallErr.paywall = true;
        global.window.AnalyticsApiService.getAIDiagnostic.mockRejectedValueOnce(paywallErr);

        await SimulatorDash.runAIDiagnosis();
        expect(global.window.uiManager.showPaywallModal).toHaveBeenCalledWith('Cuota diaria alcanzada', 'diagnostic');
    });

    it('allows Free users with 0 monthly AI credits (usage_count >= 10) to start Quick Simulator when daily_simulator_usage < 5, and blocks Study/Real with simulator_mode', async () => {
        const freeUser = {
            id: 'u-free-quick',
            subscriptionTier: 'free',
            subscriptionStatus: 'pending',
            usage_count: 10,
            max_free_limit: 10,
            daily_simulator_usage: 2
        };
        const { SimulatorDash, byId, localStore } = setupSimulatorDom({
            token: 'jwt-free',
            user: freeUser,
            search: '?context=EDUCACION'
        });
        localStore.set('simActiveConfig_EDUCACION', JSON.stringify({ target: 'ASCENSO', career: 'EBR - Primaria', configType: 'default' }));

        global.window.NetworkService.fetch.mockImplementation((url) => {
            if (url.includes('/preferences')) {
                return Promise.resolve({ json: async () => ({ data: { target: 'ASCENSO', career: 'EBR - Primaria', configType: 'default' } }) });
            }
            return Promise.resolve({ json: async () => ({ historyLocked: true, isPremium: false }) });
        });

        await SimulatorDash.init();

        const quotaPill = byId.get('arcade-free-quota-pill');
        expect(quotaPill.hidden).toBe(false);
        expect(quotaPill.textContent).toBe('Gratis · 2/5 hoy');

        // Quick simulator (10q) must NOT be blocked even with usage_count === 10
        const arcadeEv = { type: 'click', preventDefault: jest.fn(), stopPropagation: jest.fn() };
        byId.get('btn-mode-arcade').dispatchEvent(arcadeEv);
        expect(arcadeEv.preventDefault).not.toHaveBeenCalled();
        expect(global.window.uiManager.showPaywallModal).not.toHaveBeenCalled();

        // Study (20q) must open simulator_mode paywall
        const studyEv = { type: 'click', preventDefault: jest.fn(), stopPropagation: jest.fn() };
        byId.get('btn-mode-study').dispatchEvent(studyEv);
        expect(studyEv.preventDefault).toHaveBeenCalled();
        expect(global.window.uiManager.showPaywallModal).toHaveBeenCalledWith(null, 'simulator_mode');

        // Real mock must open simulator_mode paywall
        global.window.uiManager.showPaywallModal.mockClear();
        const realEv = { type: 'click', preventDefault: jest.fn(), stopPropagation: jest.fn() };
        byId.get('btn-mode-real').dispatchEvent(realEv);
        expect(realEv.preventDefault).toHaveBeenCalled();
        expect(global.window.uiManager.showPaywallModal).toHaveBeenCalledWith(null, 'simulator_mode');
    });

    it('blocks Quick Simulator for Free users at 5/5 daily cap with simulator_daily paywall', async () => {
        const cappedFreeUser = {
            id: 'u-free-capped',
            subscriptionTier: 'free',
            subscriptionStatus: 'pending',
            usage_count: 0,
            daily_simulator_usage: 5
        };
        const { SimulatorDash, byId, localStore } = setupSimulatorDom({
            token: 'jwt-free',
            user: cappedFreeUser,
            search: '?context=MEDICINA'
        });
        localStore.set('simActiveConfig_MEDICINA', JSON.stringify({ target: 'SERUMS', career: 'Medicina Humana', configType: 'default' }));

        global.window.NetworkService.fetch.mockResolvedValue({
            json: async () => ({ historyLocked: true, isPremium: false })
        });

        await SimulatorDash.init();

        const quotaPill = byId.get('arcade-free-quota-pill');
        expect(quotaPill.textContent).toBe('Gratis · 5/5 hoy');
        expect(quotaPill.classList.contains('mode-quota-pill--limit')).toBe(true);

        const arcadeEv = { type: 'click', preventDefault: jest.fn(), stopPropagation: jest.fn() };
        byId.get('btn-mode-arcade').dispatchEvent(arcadeEv);
        expect(arcadeEv.preventDefault).toHaveBeenCalled();
        expect(global.window.uiManager.showPaywallModal).toHaveBeenCalledWith(null, 'simulator_daily');
    });

    it('renders ONE compact executive historyLocked state with local last session summary and history_locked CTA, and caps hub_free_seen_<domain> at 120', async () => {
        const freeUser = { id: 'u-free-hist', subscriptionTier: 'free', subscriptionStatus: 'pending', daily_simulator_usage: 1 };
        const { SimulatorDash, byId, localStore } = setupSimulatorDom({
            token: 'jwt-free',
            user: freeUser,
            search: '?context=EDUCACION'
        });

        localStore.set('hub_last_free_sim_educacion', JSON.stringify({
            score: 8,
            total: 10,
            accuracy: 80,
            date: '2026-12-15T14:30:00.000Z'
        }));

        global.window.NetworkService.fetch.mockResolvedValue({
            json: async () => ({ historyLocked: true, isPremium: false, avg_score: '0.0', accuracy: 0 })
        });

        await SimulatorDash.loadStats();

        expect(byId.get('analytics-kpi-filters').style.display).toBe('none');
        expect(byId.get('stats-overview-grid').style.display).toBe('none');
        expect(byId.get('evolution-doughnut-row').style.display).toBe('none');
        expect(byId.get('mastery-bars-row').style.display).toBe('none');

        const panel = byId.get('free-history-locked-panel');
        expect(panel.hidden).toBe(false);
        expect(panel.innerHTML).toContain('8/10');
        expect(panel.innerHTML).toContain('80%');
        expect(panel.innerHTML).toContain('Historial y evolución disponibles con un pase');

        // Clicking inline CTA opens centralized history_locked paywall
        const unlockBtn = byId.get('btn-unlock-history-cta');
        unlockBtn.onclick({ preventDefault: jest.fn() });
        expect(global.window.uiManager.showPaywallModal).toHaveBeenCalledWith(null, 'history_locked');

        // Verify hub_free_seen_<domain> cap at 120 IDs
        const ids140 = Array.from({ length: 140 }, (_, i) => `q-${i + 1}`);
        const saved = SimulatorDash.saveFreeSeenIds(ids140, 'EDUCACION');
        expect(saved).toHaveLength(120);
        expect(saved[0]).toBe('q-21');
        expect(saved[119]).toBe('q-140');
        expect(JSON.parse(localStore.get('hub_free_seen_educacion'))).toHaveLength(120);
    });
});
