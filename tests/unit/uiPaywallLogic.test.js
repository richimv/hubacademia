/**
 * Unit tests for UIManager Paywall, Freemium Status Bar & Welcome Modal
 * Executes the real UIManager class from src/presentation/public/js/ui/uiManager.js
 */

const { UIManager } = require('../../src/presentation/public/js/ui/uiManager');

function createClassList() {
    const set = new Set();
    return {
        add: jest.fn((...cls) => cls.forEach(c => set.add(c))),
        remove: jest.fn((...cls) => cls.forEach(c => set.delete(c))),
        contains: jest.fn((c) => set.has(c)),
        toggle: jest.fn((c, force) => {
            if (force === undefined) {
                if (set.has(c)) { set.delete(c); return false; }
                set.add(c); return true;
            }
            if (force) set.add(c);
            else set.delete(c);
            return force;
        })
    };
}

function createDomEl(id = '') {
    return {
        id,
        hidden: false,
        className: '',
        textContent: '',
        innerText: '',
        innerHTML: '',
        href: '',
        title: '',
        onclick: null,
        style: { display: '' },
        classList: createClassList(),
        setAttribute: jest.fn(),
        addEventListener: jest.fn(),
        appendChild: jest.fn(),
        append: jest.fn(),
        focus: jest.fn(),
        remove: jest.fn(),
        querySelector: jest.fn(() => createDomEl()),
        closest: jest.fn(() => null)
    };
}

function createDomEnvironment(pathname = '/repaso') {
    const byId = new Map();
    const localStore = new Map();

    // Pre-register status-pill & freemium bar sub-elements cleanly when injected
    const makeBarEl = () => {
        const bar = createDomEl('freemium-status-bar');
        const upgradeBtn = createDomEl();
        const labelSpan = createDomEl();
        bar.querySelector = jest.fn((sel) => {
            if (sel === '.upgrade-btn-small') return upgradeBtn;
            if (sel === '.usage-label-text') return labelSpan;
            return null;
        });
        bar._upgradeBtn = upgradeBtn;
        bar._labelSpan = labelSpan;
        return bar;
    };

    const registerHtmlIds = (html) => {
        if (html.includes('id="freemium-status-bar"') && !byId.has('freemium-status-bar')) {
            byId.set('freemium-status-bar', makeBarEl());
            const pill = createDomEl('usage-pill');
            const countSpan = createDomEl('free-usage-count');
            countSpan.closest = jest.fn((sel) => (sel === '.usage-pill' ? pill : null));
            countSpan._pill = pill;
            byId.set('free-usage-count', countSpan);
            byId.set('free-sim-usage-count', createDomEl('free-sim-usage-count'));
        }
        if (html.includes('id="paywall-modal"') && !byId.has('paywall-modal')) {
            const modal = createDomEl('paywall-modal');
            modal.innerHTML = html;
            byId.set('paywall-modal', modal);
            for (const suffix of ['title', 'text', 'badge-text', 'badge-icon', 'btn', 'btn-text', 'btn-icon', 'secondary-btn', 'features']) {
                const subId = `paywall-modal-${suffix}`;
                if (!byId.has(subId)) byId.set(subId, createDomEl(subId));
            }
        }
        for (const knownId of ['status-pill-container', 'status-pill', 'status-text', 'auth-prompt-modal', 'auth-prompt-eyebrow', 'auth-prompt-title', 'auth-prompt-desc', 'video-player-modal', 'media-viewer-modal']) {
            if (html.includes(`id="${knownId}"`) && !byId.has(knownId)) {
                byId.set(knownId, createDomEl(knownId));
            }
        }
    };

    const body = createDomEl('body');
    body.insertAdjacentHTML = jest.fn((_pos, html) => registerHtmlIds(html));
    body.appendChild = jest.fn((node) => {
        if (node && node.id) byId.set(node.id, node);
        if (node && node.innerHTML) registerHtmlIds(node.innerHTML);
        return node;
    });
    body.append = jest.fn((node) => {
        if (node && node.id) byId.set(node.id, node);
        if (node && node.innerHTML) registerHtmlIds(node.innerHTML);
    });

    const head = createDomEl('head');
    const docListeners = new Map();

    global.document = {
        readyState: 'complete',
        head,
        body,
        querySelector: jest.fn(() => null),
        addEventListener: jest.fn((evt, cb) => {
            if (!docListeners.has(evt)) docListeners.set(evt, new Set());
            docListeners.get(evt).add(cb);
        }),
        removeEventListener: jest.fn((evt, cb) => {
            docListeners.get(evt)?.delete(cb);
        }),
        dispatchKeydown(key) {
            for (const cb of [...(docListeners.get('keydown') || [])]) cb({ key });
        },
        getElementById: jest.fn((id) => byId.get(id) || null),
        createElement: jest.fn(() => {
            const el = createDomEl();
            const origRemove = el.remove;
            el.remove = jest.fn(() => {
                if (el.id) byId.delete(el.id);
                origRemove();
            });
            return el;
        })
    };

    global.navigator = { onLine: true };
    global.requestAnimationFrame = jest.fn((cb) => cb());
    global.localStorage = {
        getItem: jest.fn((k) => (localStore.has(k) ? localStore.get(k) : null)),
        setItem: jest.fn((k, v) => localStore.set(k, String(v))),
        removeItem: jest.fn((k) => localStore.delete(k)),
        _store: localStore
    };
    global.window = {
        location: { pathname, search: '', href: `https://www.hubacademia.com${pathname}` },
        history: { state: null, pushState: jest.fn(), replaceState: jest.fn() },
        addEventListener: jest.fn(),
        sessionManager: { getUser: jest.fn(() => null) }
    };

    return { byId, body, localStore };
}

describe('UIManager Paywall, Freemium Status & Welcome Modal (Real Class)', () => {
    let uiManager;
    let domEnv;

    beforeEach(() => {
        jest.useFakeTimers();
        domEnv = createDomEnvironment('/repaso');
        uiManager = new UIManager();
    });

    afterEach(() => {
        jest.runOnlyPendingTimers();
        jest.useRealTimers();
    });

    describe('validateFreemiumAction & showPaywallModal', () => {
        test('allows FREE user to run quick simulator up to 5/day even when monthly credits (usageCount) are exhausted', () => {
            global.window.sessionManager.getUser.mockReturnValue({
                subscriptionTier: 'free',
                subscriptionStatus: 'pending',
                usageCount: 10,
                maxFreeLimit: 10,
                dailySimulatorUsage: 4
            });

            expect(uiManager.validateFreemiumAction(null, 'simulator')).toBe(true);
            expect(uiManager.validateFreemiumAction('simulator')).toBe(true);
            expect(uiManager.openModals.has('paywall-modal')).toBe(false);
        });

        test('blocks FREE user at 5/day quick simulator cap with simulator_daily modal', () => {
            global.window.sessionManager.getUser.mockReturnValue({
                subscriptionTier: 'free',
                subscriptionStatus: 'pending',
                usageCount: 0,
                maxFreeLimit: 10,
                dailySimulatorUsage: 5
            });
            const event = { preventDefault: jest.fn(), stopPropagation: jest.fn() };

            expect(uiManager.validateFreemiumAction(event, 'simulator')).toBe(false);
            expect(event.preventDefault).toHaveBeenCalled();
            expect(uiManager.openModals.has('paywall-modal')).toBe(true);

            const modalHtml = domEnv.byId.get('paywall-modal').innerHTML;
            expect(modalHtml).toContain('Límite de 5 simulacros hoy');
            expect(modalHtml).toContain('5 simulacros rápidos gratuitos de hoy');
            expect(modalHtml).toContain('Ver pases de estudio');
        });

        test('blocks FREE user on diagnostic with diagnostic_locked modal regardless of monthly credits', () => {
            global.window.sessionManager.getUser.mockReturnValue({
                subscriptionTier: 'free',
                subscriptionStatus: 'pending',
                usageCount: 0,
                maxFreeLimit: 10
            });
            const event = { preventDefault: jest.fn(), stopPropagation: jest.fn() };

            const allowed = uiManager.validateFreemiumAction(event, 'diagnostic');

            expect(allowed).toBe(false);
            expect(event.preventDefault).toHaveBeenCalled();
            expect(uiManager.openModals.has('paywall-modal')).toBe(true);
            const modalHtml = domEnv.byId.get('paywall-modal').innerHTML;
            expect(modalHtml).toContain('Diagnóstico cognitivo con pase activo');
            expect(modalHtml).toContain('pase activo con historial guardado');
            expect(modalHtml).toContain('Ver pases de estudio');
        });

        test('allows FREE user with remaining monthly credits (4/10 and last credit 9/10, including numeric strings) for chat/flashcards/clone', () => {
            for (const user of [
                { subscriptionTier: 'free', usageCount: 4, maxFreeLimit: 10 },
                { subscriptionTier: 'free', usageCount: 9, maxFreeLimit: 10 },
                { subscriptionTier: 'free', usageCount: '9', maxFreeLimit: '10' }
            ]) {
                global.window.sessionManager.getUser.mockReturnValue(user);
                expect(uiManager.validateFreemiumAction(null, 'flashcards')).toBe(true);
                expect(uiManager.validateFreemiumAction(null, 'chat_standard')).toBe(true);
                expect(uiManager.validateFreemiumAction(null, 'clone')).toBe(true);
                expect(uiManager.openModals.has('paywall-modal')).toBe(false);
            }
        });

        test('treats PENDING/EXPIRED users as FREE: allows 9/10 and blocks 10/10 with free_lives copy (not Basic copy)', () => {
            global.window.sessionManager.getUser.mockReturnValue({
                subscriptionTier: 'basic',
                subscriptionStatus: 'pending',
                usageCount: 9,
                maxFreeLimit: 10
            });
            expect(uiManager.validateFreemiumAction(null, 'flashcards')).toBe(true);

            global.window.sessionManager.getUser.mockReturnValue({
                subscriptionTier: 'basic',
                subscriptionStatus: 'expired',
                usageCount: 10,
                maxFreeLimit: 10
            });
            expect(uiManager.validateFreemiumAction(null, 'flashcards')).toBe(false);
            expect(uiManager.openModals.has('paywall-modal')).toBe(true);
            const modalHtml = domEnv.byId.get('paywall-modal').innerHTML;
            expect(modalHtml).toContain('Créditos de prueba agotados');
            expect(modalHtml).toContain('Ver pases de estudio');
        });

        test('blocks BASIC and ADVANCED users at daily AI limit on Quiz Tutor with crisp tier-specific modal copy', () => {
            global.window.sessionManager.getUser.mockReturnValue({
                subscriptionTier: 'basic',
                subscriptionStatus: 'active',
                dailyAiUsage: 50
            });
            expect(uiManager.validateFreemiumAction(null, 'quiz_tutor')).toBe(false);
            let modalHtml = domEnv.byId.get('paywall-modal').innerHTML;
            expect(modalHtml).toContain('Límite diario del Tutor IA');
            expect(modalHtml).toContain('Mejorar a Avanzado');

            domEnv = createDomEnvironment('/repaso');
            uiManager = new UIManager();
            global.window.sessionManager.getUser.mockReturnValue({
                subscriptionTier: 'advanced',
                subscriptionStatus: 'active',
                dailyAiUsage: 100
            });
            expect(uiManager.validateFreemiumAction(null, 'quiz_tutor')).toBe(false);
            modalHtml = domEnv.byId.get('paywall-modal').innerHTML;
            expect(modalHtml).toContain('Cuota diaria del Tutor IA completada');
            expect(modalHtml).toContain('Entendido');
        });

        test('blocks FREE user with 0 monthly credits on Quiz Tutor', () => {
            global.window.sessionManager.getUser.mockReturnValue({
                subscriptionTier: 'free',
                usageCount: 10,
                maxFreeLimit: 10
            });

            expect(uiManager.validateFreemiumAction(null, 'quiz_tutor')).toBe(false);
            const modalHtml = domEnv.byId.get('paywall-modal').innerHTML;
            expect(modalHtml).toContain('Créditos de prueba agotados');
            expect(modalHtml).toContain('10 créditos mensuales para Tutor IA y Flashcards');
        });

        test('centralizes crisp copy and /pricing CTA across all required reason keys', () => {
            const reasonsForFree = [
                ['simulator_daily', 'Límite de 5 simulacros hoy'],
                ['simulator_mode', 'Modos Estudio y Simulacro Real'],
                ['history_locked', 'Guarda tu historial y evolución'],
                ['diagnostic_locked', 'Diagnóstico cognitivo con pase activo'],
                ['free_lives', 'Créditos de prueba agotados'],
                ['credits', 'Créditos de prueba agotados'],
                ['chat_standard', 'Créditos de prueba agotados'],
                ['chat_rag', 'Consultas RAG en Pase Avanzado'],
                ['flashcards_image', 'Imágenes en flashcards'],
                ['batch_import', 'Importación masiva desde Excel'],
                ['daily_limit', 'Límite diario alcanzado']
            ];

            for (const [reason, expectedTitle] of reasonsForFree) {
                const cfg = uiManager._resolvePaywallConfig(reason, 'free', null);
                expect(cfg.title).toBe(expectedTitle);
                expect(cfg.btnUrl).toBe('/pricing');
                expect(cfg.message.length).toBeGreaterThan(20);
            }

            // Basic upgrades to Advanced; Advanced daily caps dismiss cleanly
            expect(uiManager._resolvePaywallConfig('simulator_daily', 'basic').btnText).toBe('Mejorar a Avanzado');
            expect(uiManager._resolvePaywallConfig('chat_rag', 'basic').btnText).toBe('Mejorar a Avanzado');
            expect(uiManager._resolvePaywallConfig('batch_import', 'basic').btnText).toBe('Mejorar a Avanzado');
            expect(uiManager._resolvePaywallConfig('daily_limit', 'advanced').btnUrl).toBeNull();
            expect(uiManager._resolvePaywallConfig('simulator_daily', 'advanced').btnUrl).toBeNull();
            expect(uiManager._resolvePaywallConfig('chat_rag', 'admin').btnUrl).toBeNull();
        });
    });

    describe('isResourceLocked', () => {
        test('respects free lives remaining (including string coercion), active paid plans, and visitor state', () => {
            expect(uiManager.isResourceLocked(false)).toBe(false);

            global.window.sessionManager.getUser.mockReturnValue({ subscriptionTier: 'free', usageCount: 9, maxFreeLimit: 10 });
            expect(uiManager.isResourceLocked(true)).toBe(false);

            global.window.sessionManager.getUser.mockReturnValue({ subscriptionTier: 'free', usageCount: '9', maxFreeLimit: '10' });
            expect(uiManager.isResourceLocked(true)).toBe(false);

            global.window.sessionManager.getUser.mockReturnValue({ subscriptionTier: 'free', usageCount: 10, maxFreeLimit: 10 });
            expect(uiManager.isResourceLocked(true)).toBe(true);

            global.window.sessionManager.getUser.mockReturnValue({ subscriptionTier: 'basic', subscriptionStatus: 'active', usageCount: 50, maxFreeLimit: 10 });
            expect(uiManager.isResourceLocked(true)).toBe(false);
        });
    });

    describe('showLifeDecrementToast', () => {
        test('does NOT trigger showPaywallModal when remaining reaches 0 and shows contextual warnings', () => {
            const paywallSpy = jest.spyOn(uiManager, 'showPaywallModal');
            const toastSpy = jest.spyOn(uiManager, 'showToast');

            uiManager.showLifeDecrementToast(0, 10);
            expect(paywallSpy).not.toHaveBeenCalled();
            expect(toastSpy).toHaveBeenCalledWith(
                expect.stringContaining('último crédito mensual de IA y Flashcards'),
                'warning',
                4000
            );

            uiManager.showLifeDecrementToast(1, 10);
            expect(paywallSpy).not.toHaveBeenCalled();
            expect(toastSpy).toHaveBeenCalledWith(
                expect.stringContaining('1/10 créditos mensuales de IA y Flashcards'),
                'warning',
                3500
            );
        });
    });

    describe('updateFreemiumStatus & checkAndShowWelcomeModal', () => {
        test('updateFreemiumStatus hides bar for optimistic, active paid users, and excluded pages; shows for verified FREE users', () => {
            uiManager.updateFreemiumStatus({
                id: 'sb-123',
                subscriptionTier: 'unknown',
                subscriptionStatus: 'pending',
                _isOptimistic: true
            });
            const bar = domEnv.byId.get('freemium-status-bar');
            expect(bar.hidden).toBe(true);
            expect(domEnv.body.classList.remove).toHaveBeenCalledWith('has-trial-mode');

            uiManager.updateFreemiumStatus({
                id: 'usr_basic',
                subscriptionTier: 'basic',
                subscriptionStatus: 'active',
                _isOptimistic: false
            });
            expect(bar.hidden).toBe(true);

            uiManager.updateFreemiumStatus({
                id: 'usr_free',
                subscriptionTier: 'free',
                subscriptionStatus: 'pending',
                _isOptimistic: false,
                usageCount: 2,
                maxFreeLimit: 10,
                dailySimulatorUsage: 3
            });
            expect(bar.hidden).toBe(false);
            expect(bar.classList.add).toHaveBeenCalledWith('visible');
            expect(domEnv.body.classList.add).toHaveBeenCalledWith('has-trial-mode');
            expect(domEnv.byId.get('free-usage-count').textContent).toBe('8/10');
            expect(domEnv.byId.get('free-sim-usage-count').textContent).toBe('3/5');
            expect(bar._labelSpan.textContent).toBe('IA y Flashcards');
        });

        test('checkAndShowWelcomeModal blocks paid users, study pages, optimistic users, and first-time registration; shows on real monthly renewal', () => {
            // Paid user -> never shown
            uiManager.checkAndShowWelcomeModal({
                id: 'usr_paid',
                subscriptionTier: 'advanced',
                subscriptionStatus: 'active',
                lastFreeRenewal: '2026-09-05T00:00:00.000Z',
                usageCount: 0,
                _isOptimistic: false
            });
            expect(domEnv.byId.get('welcome-freemium-modal')).toBeUndefined();

            // Excluded pages -> never shown
            for (const path of ['/quiz.html', '/simulator-dashboard.html', '/flashcards.html']) {
                global.window.location.pathname = path;
                uiManager.checkAndShowWelcomeModal({
                    id: 'usr_free',
                    subscriptionTier: 'free',
                    subscriptionStatus: 'pending',
                    lastFreeRenewal: '2026-09-05T00:00:00.000Z',
                    createdAt: '2026-08-01T00:00:00.000Z',
                    usageCount: 0,
                    _isOptimistic: false
                });
                expect(domEnv.byId.get('welcome-freemium-modal')).toBeUndefined();
            }

            global.window.location.pathname = '/repaso';

            // Optimistic user -> never shown
            uiManager.checkAndShowWelcomeModal({
                id: 'usr_opt',
                subscriptionTier: 'free',
                subscriptionStatus: 'pending',
                lastFreeRenewal: '2026-09-05T00:00:00.000Z',
                usageCount: 0,
                _isOptimistic: true
            });
            expect(domEnv.byId.get('welcome-freemium-modal')).toBeUndefined();

            // First-time sign-in (!lastSeen) -> silently records date, does not show modal
            uiManager.checkAndShowWelcomeModal({
                id: 'usr_new',
                subscriptionTier: 'free',
                subscriptionStatus: 'pending',
                lastFreeRenewal: '2026-09-05T00:00:00.000Z',
                createdAt: '2026-09-05T00:00:00.000Z',
                usageCount: 0,
                _isOptimistic: false
            });
            expect(domEnv.byId.get('welcome-freemium-modal')).toBeUndefined();
            expect(global.localStorage.setItem).toHaveBeenCalledWith('lastSeenFreeRenewal_usr_new', '2026-09-05');

            // Returning confirmed FREE user with older lastSeen -> shows welcome modal
            domEnv.localStore.set('lastSeenFreeRenewal_usr_free', '2026-08-28');
            uiManager.checkAndShowWelcomeModal({
                id: 'usr_free',
                subscriptionTier: 'free',
                subscriptionStatus: 'pending',
                lastFreeRenewal: '2026-09-05T00:00:00.000Z',
                createdAt: '2026-08-01T00:00:00.000Z',
                usageCount: 0,
                _isOptimistic: false
            });
            expect(domEnv.byId.get('welcome-freemium-modal')).toBeDefined();
            expect(uiManager.openModals.has('welcome-freemium-modal')).toBe(true);

            // Closing removes .active (preventing modal.css display:flex !important trap), removes DOM node, cleans Esc listener, and persists date
            const welcomeModal = domEnv.byId.get('welcome-freemium-modal');
            expect(welcomeModal.innerHTML).toContain('class="modal-close-btn"');
            uiManager.closeWelcomeModal('welcome-freemium-modal', '2026-09-05', 'usr_free');
            expect(welcomeModal.classList.remove).toHaveBeenCalledWith('active', 'visible', 'open');
            expect(welcomeModal.style.display).toBe('none');
            expect(welcomeModal.remove).toHaveBeenCalledTimes(1);
            expect(domEnv.byId.get('welcome-freemium-modal')).toBeUndefined();
            expect(uiManager.openModals.has('welcome-freemium-modal')).toBe(false);
            expect(domEnv.body.classList.remove).toHaveBeenCalledWith('modal-open');
            expect(domEnv.localStore.get('lastSeenFreeRenewal_usr_free')).toBe('2026-09-05');

            // Subsequent check with same renewal date does NOT reopen
            uiManager.checkAndShowWelcomeModal({
                id: 'usr_free',
                subscriptionTier: 'free',
                subscriptionStatus: 'pending',
                lastFreeRenewal: '2026-09-05T00:00:00.000Z',
                createdAt: '2026-08-01T00:00:00.000Z',
                usageCount: 0,
                _isOptimistic: false
            });
            expect(domEnv.byId.get('welcome-freemium-modal')).toBeUndefined();
        });

        test('closes welcome renewal modal via Escape key and backdrop click, and strips .active on paywall/auth close', () => {
            domEnv.localStore.set('lastSeenFreeRenewal_usr_esc', '2026-08-01');
            uiManager.checkAndShowWelcomeModal({
                id: 'usr_esc',
                subscriptionTier: 'free',
                subscriptionStatus: 'pending',
                lastFreeRenewal: '2026-09-05T00:00:00.000Z',
                createdAt: '2026-07-01T00:00:00.000Z',
                usageCount: 0,
                _isOptimistic: false
            });
            const modalEsc = domEnv.byId.get('welcome-freemium-modal');
            expect(modalEsc).toBeDefined();
            global.document.dispatchKeydown('Escape');
            expect(modalEsc.remove).toHaveBeenCalledTimes(1);
            expect(global.document.removeEventListener).toHaveBeenCalledWith('keydown', expect.any(Function));
            expect(domEnv.byId.get('welcome-freemium-modal')).toBeUndefined();

            // Backdrop click dismissal
            domEnv.localStore.set('lastSeenFreeRenewal_usr_bg', '2026-08-01');
            uiManager.checkAndShowWelcomeModal({
                id: 'usr_bg',
                subscriptionTier: 'free',
                subscriptionStatus: 'pending',
                lastFreeRenewal: '2026-09-05T00:00:00.000Z',
                createdAt: '2026-07-01T00:00:00.000Z',
                usageCount: 0,
                _isOptimistic: false
            });
            const modalBg = domEnv.byId.get('welcome-freemium-modal');
            const backdropClickCall = modalBg.addEventListener.mock.calls.find(([evt]) => evt === 'click');
            expect(backdropClickCall).toBeDefined();
            backdropClickCall[1]({ target: modalBg });
            expect(modalBg.remove).toHaveBeenCalledTimes(1);
            expect(domEnv.byId.get('welcome-freemium-modal')).toBeUndefined();

            // Paywall and Auth Prompt close defensively strip .active/.visible/.open and respond to Escape
            uiManager.showPaywallModal(null, 'simulator_daily');
            const paywallModal = domEnv.byId.get('paywall-modal');
            global.document.dispatchKeydown('Escape');
            expect(paywallModal.classList.remove).toHaveBeenCalledWith('active', 'visible', 'open');
            expect(paywallModal.style.display).toBe('none');

            uiManager.showAuthPromptModal();
            const authModal = domEnv.byId.get('auth-prompt-modal');
            global.document.dispatchKeydown('Escape');
            expect(authModal.classList.remove).toHaveBeenCalledWith('active', 'visible', 'open');
            expect(authModal.style.display).toBe('none');
        });
    });

    describe('showAuthPromptModal contextual copy', () => {
        test('applies diagnostic copy when context is "diagnostic" and resets to default on plain calls', () => {
            global.window.location.pathname = '/simulator-dashboard';

            uiManager.showAuthPromptModal({ context: 'diagnostic' });
            expect(domEnv.byId.get('auth-prompt-modal').style.display).toBe('flex');
            expect(domEnv.byId.get('auth-prompt-eyebrow').textContent).toBe('Diagnóstico Inteligente por IA');
            expect(domEnv.byId.get('auth-prompt-title').textContent).toBe('Descubre qué temas frenan tu puntaje.');
            expect(domEnv.byId.get('auth-prompt-desc').textContent).toContain('analizar tus patrones de error');

            uiManager.showAuthPromptModal();
            expect(domEnv.byId.get('auth-prompt-eyebrow').textContent).toBe('Tu cuenta en Hub Academia');
            expect(domEnv.byId.get('auth-prompt-title').textContent).toBe('Tu estudio, en un solo lugar.');
        });
    });

    describe('legacy catalog/Drive removal', () => {
        test('UIManager no longer exposes Drive helpers or legacy course/resource unlock methods', () => {
            expect(uiManager.isDriveLink).toBeUndefined();
            expect(uiManager.isDriveFolder).toBeUndefined();
            expect(uiManager.extractDriveFileId).toBeUndefined();
            expect(uiManager.unlockResource).toBeUndefined();
            expect(uiManager.unlockAndNavigate).toBeUndefined();
            expect(uiManager.openMaterial).toBeUndefined();
        });
    });
});
