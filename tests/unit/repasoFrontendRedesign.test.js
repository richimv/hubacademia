const fs = require('fs');
const path = require('path');
const { RepasoManager } = require('../../src/presentation/public/js/repaso');
const { DeckExplorer } = require('../../src/presentation/public/js/deck-explorer');

function createMockElement(tag = 'div') {
    const attrs = {};
    const classSet = new Set();
    const listeners = {};
    const children = [];

    const el = {
        tagName: tag.toUpperCase(),
        id: '',
        dataset: {},
        style: {
            setProperty(k, v) { this[k] = v; }
        },
        hidden: false,
        disabled: false,
        draggable: false,
        innerHTML: '',
        textContent: '',
        value: '',
        children,
        get className() { return [...classSet].join(' '); },
        set className(val) {
            classSet.clear();
            String(val || '').split(/\s+/).filter(Boolean).forEach(c => classSet.add(c));
        },
        classList: {
            add: (...cls) => cls.forEach(c => classSet.add(c)),
            remove: (...cls) => cls.forEach(c => classSet.delete(c)),
            toggle: (c, force) => {
                if (force === undefined) {
                    if (classSet.has(c)) { classSet.delete(c); return false; }
                    classSet.add(c); return true;
                }
                if (force) classSet.add(c); else classSet.delete(c);
                return force;
            },
            contains: (c) => classSet.has(c)
        },
        setAttribute: (k, v) => { attrs[k] = String(v); },
        getAttribute: (k) => (k in attrs ? attrs[k] : null),
        addEventListener: (ev, fn) => {
            listeners[ev] = listeners[ev] || [];
            listeners[ev].push(fn);
        },
        appendChild: (child) => {
            if (child && child._isFragment) {
                children.push(...child.children);
            } else if (child) {
                children.push(child);
            }
            return child;
        },
        append: (...nodes) => nodes.forEach(n => el.appendChild(n)),
        querySelector: jest.fn(() => null),
        querySelectorAll: jest.fn(() => []),
        scrollTop: 0
    };
    return el;
}

describe('Repaso Frontend Redesign, Security Gating & Dead-Code Cleanup', () => {
    const rootDir = path.join(__dirname, '../..');
    const publicDir = path.join(rootDir, 'src/presentation/public');

    beforeEach(() => {
        jest.clearAllMocks();
        const store = new Map();
        global.localStorage = {
            getItem: jest.fn(k => (store.has(k) ? store.get(k) : null)),
            setItem: jest.fn((k, v) => store.set(k, String(v))),
            removeItem: jest.fn(k => store.delete(k)),
            _store: store
        };
        global.window = {
            AppConfig: { API_URL: '' },
            addEventListener: jest.fn(),
            sessionManager: {
                getUser: jest.fn(() => null),
                refreshUser: jest.fn().mockResolvedValue(undefined)
            },
            uiManager: {
                showToast: jest.fn(),
                showPaywallModal: jest.fn(),
                showAuthPromptModal: jest.fn(),
                pushModalState: jest.fn(),
                popModalState: jest.fn()
            },
            NetworkService: {
                fetch: jest.fn()
            },
            DeckExplorer,
            escapeHtml: (s) => String(s ?? '')
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
        };
        global.document = {
            getElementById: jest.fn(() => null),
            querySelector: jest.fn(() => null),
            querySelectorAll: jest.fn(() => []),
            createElement: jest.fn(tag => createMockElement(tag)),
            createDocumentFragment: jest.fn(() => ({ _isFragment: true, children: [], appendChild(c) { this.children.push(c); return c; } })),
            dispatchEvent: jest.fn(),
            body: { insertAdjacentHTML: jest.fn() }
        };
        global.RepasoManager = RepasoManager;
    });

    describe('1. Obsolete Files & HTML/CSS/Tour Cleanup', () => {
        test('deletes obsolete heatmap.js, repaso-page.css and deck-editor.html while keeping repasoNotesUI.js', () => {
            expect(fs.existsSync(path.join(publicDir, 'js/heatmap.js'))).toBe(false);
            expect(fs.existsSync(path.join(publicDir, 'css/repaso-page.css'))).toBe(false);
            expect(fs.existsSync(path.join(publicDir, 'deck-editor.html'))).toBe(false);
            expect(fs.existsSync(path.join(publicDir, 'js/ui/repasoNotesUI.js'))).toBe(true);
        });

        test('repaso.html removes TinyMCE, Chart.js, heatmap, guide/stats modals, Idiomas, dashboard.css, components.js and defines 2-tab deck content', () => {
            const html = fs.readFileSync(path.join(publicDir, 'repaso.html'), 'utf8');
            const repasoJs = fs.readFileSync(path.join(publicDir, 'js/repaso.js'), 'utf8');
            const explorerJs = fs.readFileSync(path.join(publicDir, 'js/deck-explorer.js'), 'utf8');

            expect(html).not.toContain('tinymce');
            expect(html).not.toContain('chart.js');
            expect(html).not.toContain('heatmap.js');
            expect(html).not.toContain('repaso-page.css');
            expect(html).not.toContain('dashboard.css');
            expect(html).not.toContain('components.js');
            expect(html).not.toContain('analyticsApiService.js');
            expect(html).not.toContain('deck-guide-modal');
            expect(html).not.toContain('stats-modal');
            expect(html).not.toContain('new-deck-description');
            expect(html).not.toContain('Idiomas');
            expect(repasoJs).not.toContain('Idiomas');
            expect(explorerJs).not.toContain('Idiomas');

            expect(html).toContain('id="deck-content-tabs"');
            expect(html).toContain('id="tab-deck-cards"');
            expect(html).toContain('id="tab-deck-subdecks"');
            expect(html).toContain('id="cards-container"');
            expect(html).toContain('id="subdecks-container"');
        });

        test('repaso.css and workspace-repaso.css eradicate orange stripes/glows and loud blue explorer highlight', () => {
            const repasoCss = fs.readFileSync(path.join(publicDir, 'css/repaso.css'), 'utf8');
            const wsRepasoCss = fs.readFileSync(path.join(publicDir, 'css/workspace-repaso.css'), 'utf8');

            expect(repasoCss).not.toContain('.deck-header-info::before');
            expect(repasoCss).not.toContain('.is-due-glow');
            expect(repasoCss).not.toContain('.badge-mastered');
            expect(repasoCss).not.toContain('#stats-modal');
            expect(repasoCss).not.toContain('#f97316');
            expect(repasoCss).not.toContain('#ea580c');

            expect(repasoCss).toContain('.deck-card:not(.add-deck-card)::before');
            expect(repasoCss).toContain('.cards-grid-list');
            expect(repasoCss).toContain('grid-template-columns: minmax(0, 1fr) !important;');
            expect(repasoCss).toContain('color-scheme: dark;');
            expect(wsRepasoCss).toContain('.tree-content.active');
            expect(wsRepasoCss).toContain('grid-template-columns: minmax(0, 1fr) !important;');
            expect(wsRepasoCss).not.toContain('var(--primary-glow)');
        });

        test('tooltipManager.js repaso deck tour no longer targets removed guide/stats/visibility buttons', () => {
            const tooltipJs = fs.readFileSync(path.join(publicDir, 'js/ui/tooltipManager.js'), 'utf8');
            expect(tooltipJs).not.toContain('.btn-fh-guide');
            expect(tooltipJs).not.toContain('.btn-fh-stats');
            expect(tooltipJs).not.toContain('.btn-fh-visibility');
            expect(tooltipJs).toContain('.btn-fh-add-subdeck');
            expect(tooltipJs).toContain('#deck-content-tabs');
        });
    });

    describe('2. Guest View & Explorer Tree Cleanup', () => {
        test('renderGuestMisMazosBanner renders clean left-aligned container without orange stripe or folder glow', () => {
            const grid = createMockElement('div');
            global.document.getElementById = jest.fn(id => (id === 'root-decks-grid' ? grid : null));

            const mgr = Object.create(RepasoManager.prototype);
            mgr.renderGuestMisMazosBanner();

            expect(grid.innerHTML).toContain('class="repaso-guest-card"');
            expect(grid.innerHTML).toContain('Iniciar sesión');
            expect(grid.innerHTML).toContain('Explorar Comunidad');
            expect(grid.innerHTML).not.toContain('#f97316');
            expect(grid.innerHTML).not.toContain('#ea580c');
            expect(grid.innerHTML).not.toContain('fa-folder-plus');
        });

        test('DeckExplorer removes guide methods and NEVER renders "Sin sub-mazos"', () => {
            expect(DeckExplorer.openGuideModal).toBeUndefined();
            expect(DeckExplorer.saveGuide).toBeUndefined();
            expect(DeckExplorer.editGuideMode).toBeUndefined();
            expect(DeckExplorer.sessionImages).toBeUndefined();

            const treeEl = createMockElement('div');
            global.document.getElementById = jest.fn(id => (id === 'deck-tree' ? treeEl : null));

            const explorer = new DeckExplorer({ loadDashboard: jest.fn(), loadCommunity: jest.fn(), loadFolder: jest.fn() });
            explorer.flatTree = [
                { id: 'deck-leaf', name: 'British Basics', parent_id: null, icon: 'fas fa-book', cloned_from_id: 'pub-1' }
            ];
            // Even if localStorage previously had the leaf expanded, it must not render "Sin sub-mazos"
            explorer.expandedNodes.add('deck-leaf');

            explorer.renderTree();

            const serialized = JSON.stringify(treeEl);
            expect(serialized).not.toContain('Sin sub-mazos');
            expect(explorer.getClonedSourceIds().has('pub-1')).toBe(true);
        });
    });

    describe('3. Deck Header, Admin-only Publish & Removed Controls', () => {
        function setupHeaderManager(user, token = 'tok-123') {
            global.localStorage._store.set('authToken', token);
            global.window.sessionManager.getUser.mockReturnValue(user);

            const headerEl = createMockElement('div');
            global.document.getElementById = jest.fn(id => (id === 'folder-header' ? headerEl : null));

            const mgr = Object.create(RepasoManager.prototype);
            return { mgr, headerEl };
        }

        const sampleDeck = { id: 'd-1', name: 'Biología Celular', type: 'USER', is_public: false, due_cards: 5, category: 'General' };
        const sampleCards = [{ id: 'c-1', front_content: 'Q1', back_content: 'A1', interval_days: 30 }];

        test('renders Estudiar Ahora, Añadir Tarjeta, Añadir Submazo — removes Estadísticas and Guía del mazo', () => {
            const { mgr, headerEl } = setupHeaderManager({ role: 'student', subscriptionTier: 'advanced' });
            mgr.renderDeckHeader(sampleDeck, sampleCards);

            expect(headerEl.innerHTML).toContain('Estudiar Ahora');
            expect(headerEl.innerHTML).toContain('Añadir Tarjeta');
            expect(headerEl.innerHTML).toContain('Añadir Submazo');
            expect(headerEl.innerHTML).not.toContain('Estadísticas');
            expect(headerEl.innerHTML).not.toContain('btn-fh-stats');
            expect(headerEl.innerHTML).not.toContain('btn-fh-guide');
            expect(headerEl.innerHTML).not.toContain('btn-fh-visibility');
            expect(headerEl.innerHTML).not.toContain('Hacer Público');
            expect(mgr.openStatsModal).toBeUndefined();
        });

        test('restricts Hacer Público strictly to role === "admin" (hidden even if subscriptionTier is "admin")', () => {
            const nonAdmin = setupHeaderManager({ role: 'student', subscriptionTier: 'admin' });
            nonAdmin.mgr.renderDeckHeader(sampleDeck, sampleCards);
            expect(nonAdmin.mgr.isAdmin).toBe(false);
            expect(nonAdmin.headerEl.innerHTML).not.toContain('btn-fh-visibility');

            const realAdmin = setupHeaderManager({ role: 'admin', subscriptionTier: 'free' });
            realAdmin.mgr.renderDeckHeader(sampleDeck, sampleCards);
            expect(realAdmin.mgr.isAdmin).toBe(true);
            expect(realAdmin.headerEl.innerHTML).toContain('btn-fh-visibility');
            expect(realAdmin.headerEl.innerHTML).toContain('Hacer Público');
        });

        test('toggleDeckVisibility refuses to execute for non-admin users', async () => {
            const { mgr } = setupHeaderManager({ role: 'student', subscriptionTier: 'advanced' });
            await mgr.toggleDeckVisibility('d-1', true);
            expect(global.window.NetworkService.fetch).not.toHaveBeenCalled();
            expect(global.document.body.insertAdjacentHTML).not.toHaveBeenCalled();
        });
    });

    describe('4. Two-Tab Content & Front-Only Flashcards', () => {
        test('switchDeckContentTab toggles active tab and hidden panel cleanly', () => {
            const cardsTab = createMockElement('button');
            const subdecksTab = createMockElement('button');
            const cardsPanel = createMockElement('section');
            const subdecksPanel = createMockElement('section');
            const map = {
                'tab-deck-cards': cardsTab,
                'tab-deck-subdecks': subdecksTab,
                'cards-container': cardsPanel,
                'subdecks-container': subdecksPanel
            };
            global.document.getElementById = jest.fn(id => map[id] || null);

            const mgr = Object.create(RepasoManager.prototype);
            mgr.switchDeckContentTab('subdecks');

            expect(mgr.activeDeckTab).toBe('subdecks');
            expect(subdecksTab.classList.contains('active')).toBe(true);
            expect(cardsTab.classList.contains('active')).toBe(false);
            expect(cardsPanel.hidden).toBe(true);
            expect(subdecksPanel.hidden).toBe(false);

            mgr.switchDeckContentTab('cards');
            expect(cardsPanel.hidden).toBe(false);
            expect(subdecksPanel.hidden).toBe(true);
        });

        test('renderCards displays ONLY front preview — NEVER back answer, explanation image, or duplicate + Crear Tarjeta', () => {
            global.localStorage._store.set('authToken', 'tok-123');
            const cardsContainer = createMockElement('section');
            const listContainer = createMockElement('div');
            global.document.getElementById = jest.fn(id => {
                if (id === 'cards-container') return cardsContainer;
                if (id === 'cards-list-container') return listContainer;
                return null;
            });

            const cards = [
                {
                    id: 'card-1',
                    deck_id: 'd-1',
                    front_content: 'These are not my keys. Are they ___?',
                    back_content: 'SECRET_BACK_ANSWER_THEIRS',
                    explanation_image_url: 'https://cdn.example.com/secret-back.png',
                    interval_days: 30,
                    next_review_at: new Date(Date.now() - 1000).toISOString()
                }
            ];

            const mgr = Object.create(RepasoManager.prototype);
            mgr.currentCards = cards;
            mgr.renderCards(cards);

            expect(cardsContainer.innerHTML).not.toContain('Crear Tarjeta');
            expect(listContainer.children.length).toBe(1);

            const renderedCardHtml = listContainer.children[0].innerHTML;
            expect(renderedCardHtml).toContain('These are not my keys. Are they ___?');
            expect(renderedCardHtml).not.toContain('SECRET_BACK_ANSWER_THEIRS');
            expect(renderedCardHtml).not.toContain('secret-back.png');
            expect(renderedCardHtml).not.toContain('card-row-back');
            expect(renderedCardHtml).not.toContain('badge-mastered');
            expect(listContainer.children[0].className).not.toContain('is-due-glow');
        });
    });

    describe('5. Hardened Clone UX (200 / 409 / 429 / 403 Paywall / 403 Email)', () => {
        function buildCloneManager() {
            global.localStorage._store.set('authToken', 'tok-123');
            const mgr = Object.create(RepasoManager.prototype);
            mgr._clonedDeckIds = new Set();
            mgr._cloningDeckIds = new Set();
            mgr.invalidateCache = jest.fn();
            mgr.explorer = { loadTree: jest.fn().mockResolvedValue(undefined) };
            return mgr;
        }

        test('handles 200 OK by marking deck cloned, invalidating cache, reloading explorer, and showing quota toast', async () => {
            const mgr = buildCloneManager();
            global.window.NetworkService.fetch.mockResolvedValue({
                ok: true,
                status: 200,
                json: jest.fn().mockResolvedValue({
                    success: true,
                    deck: { id: 'new-1' },
                    dailyClonesUsed: 2,
                    dailyCloneLimit: 5,
                    creditConsumed: true
                })
            });

            await mgr.cloneDeck('pub-10');

            expect(mgr._clonedDeckIds.has('pub-10')).toBe(true);
            expect(mgr.invalidateCache).toHaveBeenCalled();
            expect(mgr.explorer.loadTree).toHaveBeenCalled();
            expect(global.window.uiManager.showToast).toHaveBeenCalledWith(
                expect.stringContaining('2/5'),
                'success'
            );
        });

        test('handles 409 ALREADY_CLONED cleanly without opening paywall', async () => {
            const mgr = buildCloneManager();
            global.window.NetworkService.fetch.mockResolvedValue({
                ok: false,
                status: 409,
                json: jest.fn().mockResolvedValue({
                    error: 'Ya has clonado este mazo en tu biblioteca.',
                    code: 'ALREADY_CLONED'
                })
            });

            await mgr.cloneDeck('pub-10');

            expect(mgr._clonedDeckIds.has('pub-10')).toBe(true);
            expect(global.window.uiManager.showPaywallModal).not.toHaveBeenCalled();
            expect(global.window.uiManager.showToast).toHaveBeenCalledWith(
                'Ya has clonado este mazo en tu biblioteca.',
                'warning'
            );
        });

        test('handles 429 DAILY_CLONE_LIMIT_REACHED cleanly', async () => {
            const mgr = buildCloneManager();
            global.window.NetworkService.fetch.mockResolvedValue({
                ok: false,
                status: 429,
                json: jest.fn().mockResolvedValue({
                    error: 'Has alcanzado el límite diario de 5 clonaciones de mazos. Vuelve mañana.',
                    code: 'DAILY_CLONE_LIMIT_REACHED',
                    limit: 5
                })
            });

            await mgr.cloneDeck('pub-11');

            expect(mgr._clonedDeckIds.has('pub-11')).toBe(false);
            expect(global.window.uiManager.showToast).toHaveBeenCalledWith(
                expect.stringContaining('5 clonaciones'),
                'warning'
            );
        });

        test('handles 403 FREE_LIVES_EXHAUSTED (paywall: true) by opening paywall modal without error toast', async () => {
            const mgr = buildCloneManager();
            global.window.NetworkService.fetch.mockResolvedValue({
                ok: false,
                status: 403,
                json: jest.fn().mockResolvedValue({
                    error: 'Sin créditos gratuitos disponibles.',
                    code: 'FREE_LIVES_EXHAUSTED',
                    paywall: true
                })
            });

            await mgr.cloneDeck('pub-12');

            expect(global.window.uiManager.showPaywallModal).toHaveBeenCalledWith(
                'Sin créditos gratuitos disponibles.',
                'flashcards'
            );
            expect(global.window.uiManager.showToast).not.toHaveBeenCalledWith(
                expect.any(String),
                'error'
            );
        });

        test('handles 403 EMAIL_VERIFICATION_REQUIRED without triggering paywall', async () => {
            const mgr = buildCloneManager();
            global.window.NetworkService.fetch.mockResolvedValue({
                ok: false,
                status: 403,
                json: jest.fn().mockResolvedValue({
                    error: 'Verifica tu correo antes de clonar.',
                    reason: 'EMAIL_VERIFICATION_REQUIRED',
                    emailVerified: false
                })
            });

            await mgr.cloneDeck('pub-13');

            expect(global.window.uiManager.showPaywallModal).not.toHaveBeenCalled();
            expect(global.window.uiManager.showToast).toHaveBeenCalledWith(
                'Verifica tu correo antes de clonar.',
                'warning'
            );
        });
    });
});
