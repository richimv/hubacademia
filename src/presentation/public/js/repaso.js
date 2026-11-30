/**
 * RepasoManager
 * Orchestrates the Repaso workspace: Mis Mazos, Comunidad, and Folder View (Tarjetas & Sub-mazos).
 */
class RepasoManager {
    constructor() {
        this.currentDeck = null;
        this.currentChildren = [];
        this.currentCards = [];
        this._isCreatingDeck = false;
        this.currentCardMode = 'individual';
        this._pendingFiles = { front: null, back: null };
        this._pendingBulkCards = [];
        this._clonedDeckIds = new Set();
        this._cloningDeckIds = new Set();

        this._cache = {
            decks: {},
            folderData: {},
            cards: {}
        };

        this._sharedRequests = {
            decks: {}
        };

        this.activeTab = 'mis-mazos';
        this.activeDeckTab = 'cards';
        this._activeDeckTabDeckId = null;

        this.explorer = new DeckExplorer(this);

        this.handlePopState = this.handlePopState.bind(this);
        window.addEventListener('popstate', this.handlePopState);
    }

    // --- Auth & Role Helpers ---
    get token() {
        return localStorage.getItem('authToken');
    }

    get isAdmin() {
        const user = window.sessionManager?.getUser();
        if (!user) return false;
        return String(user.role || '').toLowerCase() === 'admin';
    }

    get userTier() {
        const user = window.sessionManager?.getUser();
        if (!user) return 'free';
        const role = String(user.role || '').toLowerCase();
        const tier = String(user.subscriptionTier || user.subscription_tier || 'free').toLowerCase();
        if (role === 'admin' || tier === 'admin') return 'admin';
        return tier;
    }

    get isAdvancedOrAdmin() {
        const tier = this.userTier;
        return tier === 'advanced' || tier === 'admin';
    }

    static _escape(value) {
        const str = String(value ?? '');
        if (typeof window !== 'undefined' && typeof window.escapeHtml === 'function') {
            return window.escapeHtml(str);
        }
        return str
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    /**
     * Renders icon with a restrained semantic tint for deck cards and headers.
     */
    static renderColoredIcon(icon, fallbackFA = 'fas fa-folder') {
        const resolved = RepasoManager._resolveIcon(icon, fallbackFA);
        if (resolved.html) return `<span style="color:${resolved.color}">${resolved.html}</span>`;
        return `<i class="${resolved.faClass}" style="color:${resolved.color}" aria-hidden="true"></i>`;
    }

    /**
     * Renders icon inheriting currentColor for clean explorer sidebar hierarchy.
     */
    static renderWhiteIcon(icon, fallbackFA = 'fas fa-folder') {
        const resolved = RepasoManager._resolveIcon(icon, fallbackFA);
        if (resolved.html) return `<span style="color:inherit;">${resolved.html}</span>`;
        return `<i class="${resolved.faClass || fallbackFA}" style="color:inherit;" aria-hidden="true"></i>`;
    }

    static _resolveIcon(icon, fallbackFA = 'fas fa-folder') {
        if (!icon) return { faClass: fallbackFA, color: '#60a5fa' };
        const iconValue = String(icon).trim();

        if (/^(?:fas|far|fab|fal|fad|fa-solid|fa-regular)(?:\s+fa-[a-z0-9-]+)+$/i.test(iconValue)) {
            return { faClass: iconValue, color: RepasoManager._iconColor(iconValue) };
        }

        const emojiMap = {
            '📚': { fa: 'fas fa-layer-group', color: '#60a5fa' },
            '📁': { fa: 'fas fa-folder', color: '#fbbf24' },
            '🏠': { fa: 'fas fa-home', color: '#34d399' },
            '🧠': { fa: 'fas fa-brain', color: '#f472b6' },
            '🩺': { fa: 'fas fa-stethoscope', color: '#22d3ee' },
            '🗣️': { fa: 'fas fa-comments', color: '#a78bfa' },
            '🗣': { fa: 'fas fa-comments', color: '#a78bfa' },
            '💡': { fa: 'fas fa-lightbulb', color: '#fbbf24' },
            '⭐': { fa: 'fas fa-star', color: '#fbbf24' },
            '🎓': { fa: 'fas fa-graduation-cap', color: '#818cf8' },
            '📖': { fa: 'fas fa-book-open', color: '#2dd4bf' },
            '📝': { fa: 'fas fa-pen-alt', color: '#94a3b8' },
            '🔬': { fa: 'fas fa-microscope', color: '#c084fc' },
            '💊': { fa: 'fas fa-pills', color: '#f87171' },
            '❤️': { fa: 'fas fa-heartbeat', color: '#f87171' },
            '🫀': { fa: 'fas fa-heartbeat', color: '#f87171' },
            '👶': { fa: 'fas fa-baby', color: '#fda4af' },
            '🦴': { fa: 'fas fa-bone', color: '#d4d4d8' },
            '👁️': { fa: 'fas fa-eye', color: '#67e8f9' },
            '🧬': { fa: 'fas fa-dna', color: '#34d399' }
        };

        if (emojiMap[iconValue]) {
            return { faClass: emojiMap[iconValue].fa, color: emojiMap[iconValue].color };
        }

        return { faClass: null, html: RepasoManager._escape(iconValue), color: '#94a3b8' };
    }

    static _iconColor(faClass) {
        const colorMap = {
            'fas fa-layer-group': '#60a5fa',
            'fas fa-folder': '#fbbf24',
            'fas fa-folder-open': '#fbbf24',
            'fas fa-home': '#34d399',
            'fas fa-brain': '#f472b6',
            'fas fa-stethoscope': '#22d3ee',
            'fas fa-comments': '#a78bfa',
            'fas fa-lightbulb': '#fbbf24',
            'fas fa-star': '#fbbf24',
            'fas fa-graduation-cap': '#818cf8',
            'fas fa-book-open': '#2dd4bf',
            'fas fa-pen-alt': '#94a3b8',
            'fas fa-microscope': '#c084fc',
            'fas fa-pills': '#f87171',
            'fas fa-heartbeat': '#f87171',
            'fas fa-baby': '#fda4af',
            'fas fa-bone': '#d4d4d8',
            'fas fa-eye': '#67e8f9',
            'fas fa-dna': '#34d399',
            'fas fa-laptop-code': '#38bdf8',
            'fas fa-code': '#a855f7',
            'fas fa-language': '#a78bfa'
        };
        return colorMap[faClass] || '#60a5fa';
    }

    static renderDeckIconHtml(deck, fallbackFA = 'fas fa-folder') {
        const resolved = RepasoManager._resolveIcon(deck?.icon, fallbackFA);
        if (resolved.html) return `<span style="color:${resolved.color}">${resolved.html}</span>`;
        return `<i class="${resolved.faClass}" style="color:${resolved.color}" aria-hidden="true"></i>`;
    }

    async init() {
        if (window.sessionManager) {
            try {
                await window.sessionManager.initialize();
            } catch (_) {}
        }

        await this.explorer.init();

        const urlParams = new URLSearchParams(window.location.search);
        const deckId = urlParams.get('deckId');
        const viewParam = urlParams.get('view');
        const categoryParam = urlParams.get('category');
        const isGuest = !this.token;

        if (deckId) {
            this.loadFolder(deckId, false);
        } else if (viewParam === 'notes') {
            window.location.replace('/notas');
            return;
        } else if (viewParam === 'community' || categoryParam) {
            this.loadCommunity(false, categoryParam);
        } else if (viewParam === 'dashboard') {
            this.loadDashboard(false);
        } else if (isGuest) {
            this.loadCommunity(false, categoryParam);
        } else {
            const savedView = localStorage.getItem('repaso_active_view');
            if (savedView === 'community') {
                this.loadCommunity(false, categoryParam);
            } else {
                if (savedView === 'notes') {
                    localStorage.setItem('repaso_active_view', 'dashboard');
                }
                this.loadDashboard(false);
            }
        }

        this._lastObservedToken = this.token;
        if (window.sessionManager) {
            window.sessionManager.onStateChange(() => {
                const currentToken = this.token;
                if (currentToken !== this._lastObservedToken) {
                    this._lastObservedToken = currentToken;
                    this.invalidateCache();
                    this.explorer.loadTree();
                }

                if (this.currentDeck) {
                    this.renderDeckHeader(this.currentDeck, this.currentCards);
                } else if (this.activeTab === 'comunidad') {
                    this.renderCommunityDecks(1, this.currentCommunityCategory);
                } else {
                    this.renderRootDecks();
                }
            });
        }

        const loadingEl = document.getElementById('loading');
        if (loadingEl) loadingEl.style.display = 'none';
        const mainEl = document.getElementById('main-content');
        if (mainEl) mainEl.style.display = 'block';

        this.bindEvents();

        setTimeout(() => {
            if (window.tooltipManager && !localStorage.getItem('hasSeenRepasoTour_v1')) {
                window.tooltipManager.startRepasoTour(false);
            }
        }, 800);
    }

    /**
     * Shared deck fetch to avoid duplicate requests between sidebar and main content.
     */
    async fetchDecksShared(parentId = null) {
        const key = parentId || 'ROOT';
        if (this._sharedRequests.decks[key]) {
            return this._sharedRequests.decks[key];
        }

        const promise = (async () => {
            try {
                const url = parentId
                    ? `${window.AppConfig.API_URL}/api/decks?parentId=${parentId}`
                    : `${window.AppConfig.API_URL}/api/decks`;

                const res = await window.NetworkService.fetch(url);
                const data = await res.json();
                return data.decks || [];
            } finally {
                delete this._sharedRequests.decks[key];
            }
        })();

        this._sharedRequests.decks[key] = promise;
        return promise;
    }

    bindEvents() {
        const createForm = document.getElementById('create-deck-form');
        if (createForm) {
            createForm.addEventListener('submit', (e) => {
                if (!localStorage.getItem('authToken') && window.uiManager) {
                    e.preventDefault();
                    window.uiManager.showAuthPromptModal();
                    return;
                }
                this.handleCreateDeck(e);
            });
        }

        const cardForm = document.getElementById('card-form');
        if (cardForm) {
            cardForm.addEventListener('submit', (e) => this.handleSaveCard(e));
        }

        // Refresh deck mastery/pending counts when returning from flashcards study via BFCache
        window.addEventListener('pageshow', async (event) => {
            if (event.persisted && this.currentDeck) {
                this.invalidateCache(this.currentDeck.id);
                await new Promise(resolve => setTimeout(resolve, 400));
                this.loadFolder(this.currentDeck.id, false);
            }
        });
    }

    // --- Views ---

    _syncViewSwitcher(viewKey) {
        const tabs = document.querySelectorAll('.repaso-view-tab');
        tabs.forEach(tab => {
            const isMatch = tab.getAttribute('data-repaso-view') === viewKey;
            tab.classList.toggle('active', isMatch);
            tab.setAttribute('aria-selected', isMatch ? 'true' : 'false');
        });
        document.dispatchEvent(new CustomEvent('repaso:view-changed', { detail: { view: viewKey } }));
    }

    loadDashboard(pushState = true) {
        const dashView = document.getElementById('dashboard-view');
        const folderView = document.getElementById('folder-view');
        const commView = document.getElementById('community-view');
        if (dashView) dashView.style.display = 'block';
        if (folderView) folderView.style.display = 'none';
        if (commView) commView.style.display = 'none';

        this.currentDeck = null;
        this.activeTab = 'mis-mazos';
        this.explorer.setActive('ROOT');
        this._syncViewSwitcher('dashboard');
        localStorage.setItem('repaso_active_view', 'dashboard');

        if (pushState && window.history.pushState) {
            const url = new URL(window.location.href);
            url.searchParams.set('view', 'dashboard');
            url.searchParams.delete('deckId');
            window.history.pushState({ view: 'dashboard' }, 'Centro de Repaso', url.toString());
        }

        this.renderRootDecks();
    }

    async loadFolder(deckId, pushState = true) {
        const dashView = document.getElementById('dashboard-view');
        const folderView = document.getElementById('folder-view');
        const commView = document.getElementById('community-view');
        if (dashView) dashView.style.display = 'none';
        if (folderView) folderView.style.display = 'block';
        if (commView) commView.style.display = 'none';

        this.activeTab = 'folder';
        this.explorer.setActive(deckId);
        this._syncViewSwitcher('dashboard');
        localStorage.setItem('repaso_active_view', 'folder');

        const isSameDeck = String(this._activeDeckTabDeckId || '') === String(deckId);
        if (!isSameDeck) {
            this._lastSearchQuery = '';
        }

        if (this._cache.folderData[deckId]) {
            const cached = this._cache.folderData[deckId];
            this.currentDeck = cached.deck;
            this.currentChildren = cached.children || [];
            this.currentCards = cached.cards || [];
            this._renderFolderView(cached.deck, this.currentChildren, this.currentCards, !isSameDeck);
        }

        const headerContainer = document.getElementById('folder-header');
        const isCurrentlyViewing = this.currentDeck && String(this.currentDeck.id) === String(deckId);
        if (headerContainer && !this._cache.folderData[deckId] && !isCurrentlyViewing) {
            headerContainer.innerHTML = '<div class="repaso-spinner-box"><i class="fas fa-circle-notch fa-spin fa-2x"></i></div>';
        }

        try {
            const previousDeck = this.currentDeck;
            const [deck, children, cards] = await Promise.all([
                this.getDeckById(deckId),
                this.fetchDecksShared(deckId),
                this.fetchCards(deckId)
            ]);

            if (!deck) {
                if (window.uiManager?.showToast) {
                    window.uiManager.showToast('El mazo solicitado no existe o fue eliminado.', 'error');
                }
                this.loadDashboard();
                return;
            }

            this._cache.folderData[deckId] = { deck, children, cards };

            if (pushState && window.history.pushState) {
                const url = new URL(window.location.href);
                url.searchParams.set('deckId', deckId);
                let navigationType = 'push';
                if (previousDeck) {
                    if (String(deck.parent_id) === String(previousDeck.parent_id)
                        || String(deck.id) === String(previousDeck.parent_id)) {
                        navigationType = 'replace';
                    }
                }
                if (navigationType === 'replace') {
                    window.history.replaceState({ view: 'folder', deckId }, `Mazo ${deck.name}`, url.toString());
                } else {
                    window.history.pushState({ view: 'folder', deckId }, `Mazo ${deck.name}`, url.toString());
                }
            }

            this.currentDeck = deck;
            this.currentChildren = children || [];
            this.currentCards = cards || [];
            this._renderFolderView(deck, this.currentChildren, this.currentCards, !isSameDeck);
        } catch (e) {
            console.error('[RepasoManager.loadFolder] Error:', e);
            if (!this._cache.folderData[deckId]) this.loadDashboard();
        }
    }

    _renderFolderView(deck, children, cards, autoSelectTab = false) {
        this.renderDeckHeader(deck, cards);
        this._updateDeckTabCounts(cards.length, children.length);
        this.renderCards(cards);
        this.renderSubDecks(children);

        if (autoSelectTab) {
            const preferredTab = (cards.length === 0 && children.length > 0) ? 'subdecks' : 'cards';
            this._activeDeckTabDeckId = deck.id;
            this.switchDeckContentTab(preferredTab);
        } else {
            this._activeDeckTabDeckId = deck.id;
            this.switchDeckContentTab(this.activeDeckTab || 'cards');
        }
    }

    _updateDeckTabCounts(cardsCount = 0, subdecksCount = 0) {
        const cardsBadge = document.getElementById('tab-count-cards');
        const subdecksBadge = document.getElementById('tab-count-subdecks');
        if (cardsBadge) cardsBadge.textContent = String(Math.max(0, Number(cardsCount) || 0));
        if (subdecksBadge) subdecksBadge.textContent = String(Math.max(0, Number(subdecksCount) || 0));
    }

    switchDeckContentTab(tab = 'cards') {
        const resolvedTab = tab === 'subdecks' ? 'subdecks' : 'cards';
        this.activeDeckTab = resolvedTab;

        const cardsTab = document.getElementById('tab-deck-cards');
        const subdecksTab = document.getElementById('tab-deck-subdecks');
        const cardsPanel = document.getElementById('cards-container');
        const subdecksPanel = document.getElementById('subdecks-container');

        const isCards = resolvedTab === 'cards';

        if (cardsTab) {
            cardsTab.classList.toggle('active', isCards);
            cardsTab.setAttribute('aria-selected', isCards ? 'true' : 'false');
        }
        if (subdecksTab) {
            subdecksTab.classList.toggle('active', !isCards);
            subdecksTab.setAttribute('aria-selected', !isCards ? 'true' : 'false');
        }
        if (cardsPanel) {
            cardsPanel.classList.toggle('active', isCards);
            cardsPanel.hidden = !isCards;
        }
        if (subdecksPanel) {
            subdecksPanel.classList.toggle('active', !isCards);
            subdecksPanel.hidden = isCards;
        }
    }

    invalidateCache() {
        this._cache = { decks: {}, folderData: {}, cards: {} };
        this._sharedRequests.decks = {};
    }

    async refreshView() {
        if (this.currentDeck) {
            await this.loadFolder(this.currentDeck.id, false);
        } else {
            this.loadDashboard(false);
        }
    }

    loadNotes() {
        window.location.href = '/notas';
    }

    loadCommunity(pushState = true, category = null) {
        const dashView = document.getElementById('dashboard-view');
        const folderView = document.getElementById('folder-view');
        const commView = document.getElementById('community-view');
        if (dashView) dashView.style.display = 'none';
        if (folderView) folderView.style.display = 'none';
        if (commView) commView.style.display = 'block';

        this.currentDeck = null;
        this.activeTab = 'comunidad';
        this.explorer.setActive('COMMUNITY');
        this._syncViewSwitcher('community');
        localStorage.setItem('repaso_active_view', 'community');

        const targetCat = category || this.currentCommunityCategory || localStorage.getItem('repaso_community_category') || 'ALL';

        if (pushState && window.history.pushState) {
            const url = new URL(window.location.href);
            url.searchParams.set('view', 'community');
            url.searchParams.delete('deckId');
            if (targetCat && targetCat !== 'ALL') {
                url.searchParams.set('category', targetCat);
            } else {
                url.searchParams.delete('category');
            }
            window.history.pushState({ view: 'community', category: targetCat }, 'Comunidad', url.toString());
        }

        this.renderCommunityDecks(1, targetCat);
    }

    // --- Renderers: Mis Mazos ---

    async renderRootDecks() {
        const container = document.getElementById('dashboard-view');
        if (!container) return;

        const existingGrid = document.getElementById('root-decks-grid');
        const hasLoadedDecks = existingGrid
            && existingGrid.children.length > 0
            && !existingGrid.querySelector('.deck-skeleton-card')
            && !existingGrid.querySelector('.repaso-guest-card');

        if (!hasLoadedDecks || !this.token) {
            container.innerHTML = `
                <div class="repaso-dashboard-header">
                    <div class="repaso-header-top-row">
                        <h1 class="repaso-header-title">Mis Mazos de Repaso</h1>
                        <button type="button" id="btn-repaso-guide" class="btn-guide-hero" data-tooltip="Ver guía rápida de repaso" aria-label="Guía rápida">
                            <i class="fas fa-circle-question" aria-hidden="true"></i>
                            <span>Guía</span>
                        </button>
                    </div>
                    <p class="repaso-header-subtitle">Estudia con repetición espaciada, resuelve tus dudas con el Tutor IA y guarda sus respuestas en las mismas Notas que usas en los simuladores.</p>
                </div>
                <div id="root-decks-grid" class="decks-grid">
                    ${this.token ? '<div class="deck-skeleton-card"></div><div class="deck-skeleton-card"></div><div class="deck-skeleton-card"></div>' : ''}
                </div>
            `;

            const btnGuide = container.querySelector('#btn-repaso-guide');
            if (btnGuide) {
                btnGuide.onclick = (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (window.tooltipManager) {
                        window.tooltipManager.startRepasoTour(true);
                    }
                };
            }
        }

        if (!this.token) {
            this.renderGuestMisMazosBanner();
            return;
        }

        try {
            const decks = await this.fetchDecksShared(null);
            const grid = document.getElementById('root-decks-grid');
            if (grid) {
                grid.innerHTML = '';
                const filteredDecks = decks.filter(d => d.type !== 'SYSTEM');
                this.renderDeckCards(filteredDecks, grid, null);
            }
        } catch (e) {
            console.error('[renderRootDecks] Error:', e);
            const grid = document.getElementById('root-decks-grid');
            if (grid) {
                grid.innerHTML = '<div class="repaso-empty-state repaso-empty-state--error">No se pudieron cargar tus mazos. Intenta nuevamente.</div>';
            }
        }
    }

    renderGuestMisMazosBanner() {
        const grid = document.getElementById('root-decks-grid');
        if (!grid) return;

        grid.innerHTML = `
            <div class="repaso-guest-card">
                <h2 class="repaso-guest-title">Inicia sesión para gestionar tus mazos</h2>
                <p class="repaso-guest-copy">Organiza tus temas en mazos y sub-mazos, crea tarjetas SM-2 y sincroniza tu progreso en todos tus dispositivos.</p>
                <div class="repaso-guest-actions">
                    <button type="button" class="btn-action btn-primary" onclick="window.uiManager?.showAuthPromptModal()">
                        Iniciar sesión
                    </button>
                    <button type="button" class="btn-action btn-secondary-action" onclick="window.repasoManager?.loadCommunity()">
                        Explorar Comunidad
                    </button>
                </div>
            </div>
        `;
    }

    // --- Renderers: Comunidad ---

    _isDeckAlreadyCloned(deck) {
        if (!deck) return false;
        const idStr = String(deck.id);
        if (deck.already_cloned === true) return true;
        if (this._clonedDeckIds.has(idStr)) return true;
        const explorerCloned = this.explorer?.getClonedSourceIds?.();
        return Boolean(explorerCloned && explorerCloned.has(idStr));
    }

    _syncCommunityCloneButtons(deckId) {
        const idStr = String(deckId);
        const cards = document.querySelectorAll(`.deck-card[data-community-deck-id="${idStr}"]`);
        cards.forEach(card => {
            const desktopBtn = card.querySelector('.btn-clone-desktop');
            if (desktopBtn) {
                desktopBtn.disabled = true;
                desktopBtn.classList.add('is-cloned');
                desktopBtn.innerHTML = '<i class="fas fa-check" aria-hidden="true"></i> En tus mazos';
            }
            const mobileBtn = card.querySelector('.btn-clone-mobile');
            if (mobileBtn) {
                mobileBtn.disabled = true;
                mobileBtn.classList.add('is-cloned');
                mobileBtn.setAttribute('title', 'Ya está en tus mazos');
                mobileBtn.setAttribute('aria-label', 'Ya está en tus mazos');
                mobileBtn.innerHTML = '<i class="fas fa-check" aria-hidden="true"></i>';
            }
        });
    }

    async renderCommunityDecks(page = 1, category = null) {
        if (category !== null && category !== undefined) {
            this.currentCommunityCategory = category;
        } else if (!this.currentCommunityCategory) {
            this.currentCommunityCategory = localStorage.getItem('repaso_community_category') || 'ALL';
        }

        if (this.currentCommunityCategory) {
            localStorage.setItem('repaso_community_category', this.currentCommunityCategory);
            if (window.history && window.history.replaceState) {
                const url = new URL(window.location.href);
                url.searchParams.set('view', 'community');
                if (this.currentCommunityCategory !== 'ALL') {
                    url.searchParams.set('category', this.currentCommunityCategory);
                } else {
                    url.searchParams.delete('category');
                }
                window.history.replaceState({ view: 'community', category: this.currentCommunityCategory }, '', url.toString());
            }
        }

        const container = document.getElementById('community-view');
        if (!container) return;

        const CATEGORIES = [
            { id: 'ALL', name: 'Todas', icon: 'fas fa-border-all' },
            { id: 'Educación', name: 'Educación', icon: 'fas fa-graduation-cap' },
            { id: 'Medicina', name: 'Medicina', icon: 'fas fa-user-md' },
            { id: 'Idiomas', name: 'Idiomas', icon: 'fas fa-language' },
            { id: 'General', name: 'General', icon: 'fas fa-book' }
        ];

        let categoryBar = container.querySelector('.community-category-bar');
        let grid = document.getElementById('community-decks-grid');

        if (!categoryBar || !grid) {
            const categoryPillsHtml = CATEGORIES.map(cat => `
                <button type="button" class="category-pill ${cat.id === this.currentCommunityCategory ? 'active' : ''}" data-category="${cat.id}">
                    <i class="${cat.icon}" aria-hidden="true"></i> ${cat.name}
                </button>
            `).join('');

            container.innerHTML = `
                <div class="community-banner">
                    <h1 class="repaso-header-title">Comunidad de Repaso</h1>
                    <p class="repaso-header-subtitle">Explora mazos públicos clasificados por área temática y clónalos a tu biblioteca personal para practicar con SM-2.</p>
                </div>

                <div class="community-category-bar" role="group" aria-label="Filtrar mazos por categoría">
                    ${categoryPillsHtml}
                </div>

                <div id="community-decks-grid" class="decks-grid">
                    <div class="repaso-spinner-box repaso-grid-span"><i class="fas fa-circle-notch fa-spin fa-2x"></i></div>
                </div>
            `;

            categoryBar = container.querySelector('.community-category-bar');
            this.enableCategoryBarDrag();
        } else {
            categoryBar.querySelectorAll('.category-pill').forEach(pill => {
                pill.classList.toggle('active', pill.dataset.category === this.currentCommunityCategory);
            });

            if (grid.children.length === 0 || grid.querySelector('.fa-spin')) {
                grid.innerHTML = '<div class="repaso-spinner-box repaso-grid-span"><i class="fas fa-circle-notch fa-spin fa-2x"></i></div>';
            }
        }

        const activePill = categoryBar?.querySelector(`.category-pill[data-category="${this.currentCommunityCategory}"]`);
        if (activePill && typeof activePill.scrollIntoView === 'function') {
            activePill.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
        }

        try {
            const res = await window.NetworkService.fetch(
                `${window.AppConfig.API_URL}/api/decks/public?page=${page}&limit=20&category=${encodeURIComponent(this.currentCommunityCategory)}`
            );
            const data = await res.json();

            grid = document.getElementById('community-decks-grid');
            if (!grid) return;
            grid.innerHTML = '';

            if (!data.decks || data.decks.length === 0) {
                grid.innerHTML = `
                    <div class="repaso-empty-state repaso-grid-span">
                        <i class="fas fa-folder-open" aria-hidden="true"></i>
                        <p>No se encontraron mazos públicos en esta categoría.</p>
                    </div>
                `;
                return;
            }

            const fragment = document.createDocumentFragment();
            const esc = RepasoManager._escape;

            data.decks.forEach(deck => {
                const card = document.createElement('div');
                card.className = 'deck-card deck-card--community';
                card.dataset.communityDeckId = String(deck.id);

                if (deck.already_cloned) {
                    this._clonedDeckIds.add(String(deck.id));
                }

                const isCloned = this._isDeckAlreadyCloned(deck);
                const iconHtml = RepasoManager.renderColoredIcon(deck.icon, 'fas fa-folder');
                const catObj = CATEGORIES.find(c => c.id === deck.category) || { name: deck.category || 'General', icon: 'fas fa-tag' };
                const totalCards = Math.max(0, Number(deck.total_cards) || 0);
                const savesCount = Math.max(0, Number(deck.saves_count) || 0);

                card.innerHTML = `
                    <div class="deck-card-inner">
                        <div class="deck-card-desktop">
                            <div class="deck-card-top-row">
                                <span class="deck-category-tag"><i class="${catObj.icon}" aria-hidden="true"></i> ${esc(catObj.name)}</span>
                                <span class="deck-saves-count" title="${savesCount} clonaciones"><i class="fas fa-clone" aria-hidden="true"></i> ${savesCount}</span>
                            </div>
                            <div class="deck-card-icon-center">${iconHtml}</div>
                            <h3 class="deck-card-title-text" title="${esc(deck.name)}">${esc(deck.name)}</h3>
                            <div class="deck-card-meta-text">
                                <span>${totalCards} ${totalCards === 1 ? 'tarjeta' : 'tarjetas'}</span>
                            </div>
                            <div class="deck-card-footer-box">
                                <button type="button" class="btn-clone-deck btn-clone-desktop ${isCloned ? 'is-cloned' : ''}" ${isCloned ? 'disabled' : ''}>
                                    <i class="fas ${isCloned ? 'fa-check' : 'fa-clone'}" aria-hidden="true"></i>
                                    ${isCloned ? 'En tus mazos' : 'Clonar Mazo'}
                                </button>
                            </div>
                        </div>

                        <div class="deck-card-mobile">
                            <div class="deck-card-mob-icon">${iconHtml}</div>
                            <div class="deck-card-mob-info">
                                <div class="deck-card-mob-title">${esc(deck.name)}</div>
                                <div class="deck-card-mob-meta">
                                    <span>${totalCards} tarj.</span>
                                    <span class="meta-sep">·</span>
                                    <span>${esc(catObj.name)}</span>
                                    <span class="meta-sep">·</span>
                                    <span><i class="fas fa-clone" aria-hidden="true"></i> ${savesCount}</span>
                                </div>
                            </div>
                            <div class="deck-card-mob-side">
                                <button type="button" class="deck-action-btn btn-clone-mobile ${isCloned ? 'is-cloned' : ''}"
                                    title="${isCloned ? 'Ya está en tus mazos' : 'Clonar Mazo'}"
                                    aria-label="${isCloned ? 'Ya está en tus mazos' : 'Clonar Mazo'}"
                                    ${isCloned ? 'disabled' : ''}>
                                    <i class="fas ${isCloned ? 'fa-check' : 'fa-clone'}" aria-hidden="true"></i>
                                </button>
                            </div>
                        </div>
                    </div>
                `;

                card.onclick = () => {
                    this.previewPublicDeck(deck.id, deck.name, this._isDeckAlreadyCloned(deck));
                };

                const cloneDesktop = card.querySelector('.btn-clone-desktop');
                if (cloneDesktop) {
                    cloneDesktop.onclick = (e) => {
                        e.stopPropagation();
                        this.cloneDeck(deck.id);
                    };
                }

                const cloneMobile = card.querySelector('.btn-clone-mobile');
                if (cloneMobile) {
                    cloneMobile.onclick = (e) => {
                        e.stopPropagation();
                        this.cloneDeck(deck.id);
                    };
                }

                fragment.appendChild(card);
            });

            grid.appendChild(fragment);
        } catch (e) {
            console.error('[RepasoManager.renderCommunityDecks] Error:', e);
            const errGrid = document.getElementById('community-decks-grid');
            if (errGrid) {
                errGrid.innerHTML = '<div class="repaso-empty-state repaso-empty-state--error repaso-grid-span">No se pudo cargar la comunidad. Intenta nuevamente.</div>';
            }
        }
    }

    enableCategoryBarDrag() {
        const slider = document.querySelector('.community-category-bar');
        if (!slider) return;

        let isDown = false;
        let startX = 0;
        let scrollLeft = 0;
        let isDragging = false;

        slider.onmousedown = (e) => {
            isDown = true;
            isDragging = false;
            slider.classList.add('dragging');
            startX = e.pageX - slider.offsetLeft;
            scrollLeft = slider.scrollLeft;
        };

        slider.onmouseleave = () => {
            isDown = false;
            slider.classList.remove('dragging');
        };

        slider.onmouseup = () => {
            isDown = false;
            setTimeout(() => {
                isDragging = false;
                slider.classList.remove('dragging');
            }, 50);
        };

        slider.onmousemove = (e) => {
            if (!isDown) return;
            e.preventDefault();
            const x = e.pageX - slider.offsetLeft;
            const walk = (x - startX) * 1.6;
            if (Math.abs(walk) > 5) isDragging = true;
            slider.scrollLeft = scrollLeft - walk;
        };

        if (!slider.dataset.wheelBound) {
            slider.dataset.wheelBound = 'true';
            slider.addEventListener('wheel', (e) => {
                if (e.deltaY !== 0) {
                    e.preventDefault();
                    slider.scrollLeft += e.deltaY * 1.2;
                }
            }, { passive: false });
        }

        slider.querySelectorAll('.category-pill').forEach(btn => {
            btn.onclick = (e) => {
                if (isDragging) {
                    e.stopImmediatePropagation();
                    e.preventDefault();
                    return;
                }
                const catId = btn.dataset.category || 'ALL';
                this.renderCommunityDecks(1, catId);
            };
        });
    }

    async previewPublicDeck(deckId, deckName, alreadyCloned = false) {
        const modal = document.getElementById('preview-deck-modal');
        const content = document.getElementById('preview-deck-content');
        const titleEl = document.getElementById('preview-deck-title');
        if (!modal || !content) return;

        if (titleEl) titleEl.textContent = deckName;

        const isCloned = alreadyCloned || this._clonedDeckIds.has(String(deckId));
        const cloneBtn = document.getElementById('btn-preview-clone');
        if (cloneBtn) {
            cloneBtn.disabled = isCloned;
            cloneBtn.classList.toggle('is-cloned', isCloned);
            cloneBtn.innerHTML = isCloned
                ? '<i class="fas fa-check" aria-hidden="true"></i> Ya en Mis Mazos'
                : '<i class="fas fa-clone" aria-hidden="true"></i> Clonar a Mis Mazos';
            cloneBtn.onclick = () => {
                if (!this.token) {
                    window.uiManager?.showAuthPromptModal();
                    return;
                }
                this.closePreviewModal();
                this.cloneDeck(deckId);
            };
        }

        if (window.uiManager && typeof window.uiManager.pushModalState === 'function') {
            window.uiManager.pushModalState('preview-deck-modal');
        }

        modal.classList.add('active');
        content.innerHTML = '<div class="repaso-spinner-box"><i class="fas fa-circle-notch fa-spin fa-2x"></i></div>';

        try {
            const res = await window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/decks/${deckId}/cards`);
            const data = await res.json();

            if (!data.success || !data.cards || data.cards.length === 0) {
                content.innerHTML = '<div class="repaso-empty-state">Este mazo no tiene tarjetas disponibles para previsualizar.</div>';
                return;
            }

            const renderMd = (txt) => (window.MarkdownRenderer ? window.MarkdownRenderer.render(txt || '') : RepasoManager._escape(txt || ''));
            const resolveImg = (url) => (window.resolveImageUrl ? window.resolveImageUrl(url) : url);

            const itemsHtml = data.cards.map((c, index) => {
                const imageHtml = c.image_url
                    ? `<div class="preview-card-media"><img src="${resolveImg(c.image_url)}" alt="Imagen frontal" loading="lazy"></div>`
                    : '';
                const expImageHtml = c.explanation_image_url
                    ? `<div class="preview-card-media"><img src="${resolveImg(c.explanation_image_url)}" alt="Imagen explicativa" loading="lazy"></div>`
                    : '';

                return `
                    <div class="preview-card-item">
                        <div class="preview-card-index">Tarjeta ${index + 1}</div>
                        <div class="preview-card-front">
                            ${renderMd(c.front_content)}
                            ${imageHtml}
                        </div>
                        <div class="preview-card-back">
                            ${renderMd(c.back_content)}
                            ${expImageHtml}
                        </div>
                    </div>
                `;
            }).join('');

            content.innerHTML = `<div class="preview-cards-list">${itemsHtml}</div>`;
        } catch (e) {
            console.error('[RepasoManager.previewPublicDeck] Error:', e);
            content.innerHTML = '<div class="repaso-empty-state repaso-empty-state--error">Error al cargar las tarjetas de previsualización.</div>';
        }
    }

    async cloneDeck(deckId) {
        if (!this.token) {
            window.uiManager?.showAuthPromptModal();
            return;
        }

        const idKey = String(deckId);
        if (this._cloningDeckIds.has(idKey)) return;
        this._cloningDeckIds.add(idKey);

        try {
            window.uiManager?.showToast('Clonando mazo a tu biblioteca...', 'info');
            const res = await window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/decks/${deckId}/clone`, {
                method: 'POST'
            });

            if (res.status === 409) {
                const err = await res.json().catch(() => ({}));
                this._clonedDeckIds.add(idKey);
                this._syncCommunityCloneButtons(deckId);
                window.uiManager?.showToast(err.error || 'Ya has clonado este mazo en tu biblioteca.', 'warning');
                return;
            }

            if (res.status === 429) {
                const err = await res.json().catch(() => ({}));
                window.uiManager?.showToast(
                    err.error || 'Has alcanzado el límite diario de 5 clonaciones de mazos. Vuelve mañana.',
                    'warning'
                );
                return;
            }

            if (res.status === 403) {
                const err = await res.json().catch(() => ({}));
                if (err.reason === 'EMAIL_VERIFICATION_REQUIRED' || err.emailVerified === false) {
                    if (typeof window.uiManager?.showEmailVerificationModal === 'function') {
                        window.uiManager.showEmailVerificationModal(err.error);
                    } else {
                        window.uiManager?.showToast(err.error || 'Debes verificar tu correo electrónico para clonar mazos.', 'warning');
                    }
                    return;
                }
                if (err.paywall === true || err.code === 'FREE_LIVES_EXHAUSTED' || err.reason === 'FREE_LIVES_EXHAUSTED') {
                    window.uiManager?.showPaywallModal(err.error, 'flashcards');
                    return;
                }
                window.uiManager?.showToast(err.error || 'No tienes permiso para clonar este mazo.', 'error');
                return;
            }

            if (res.ok) {
                const data = await res.json().catch(() => ({}));
                this._clonedDeckIds.add(idKey);
                this._syncCommunityCloneButtons(deckId);

                const limitNote = (data.dailyCloneLimit && Number.isFinite(Number(data.dailyClonesUsed)))
                    ? ` (${data.dailyClonesUsed}/${data.dailyCloneLimit} hoy)`
                    : '';
                window.uiManager?.showToast(`¡Mazo clonado con éxito!${limitNote}`, 'success');

                this.invalidateCache();
                await this.explorer.loadTree();
                if (window.sessionManager && typeof window.sessionManager.refreshUser === 'function') {
                    window.sessionManager.refreshUser().catch(() => {});
                }
            } else {
                const err = await res.json().catch(() => ({}));
                window.uiManager?.showToast(err.error || 'Error al clonar el mazo.', 'error');
            }
        } catch (e) {
            console.error('[RepasoManager.cloneDeck] Error:', e);
            window.uiManager?.showToast('Error de conexión al clonar el mazo.', 'error');
        } finally {
            this._cloningDeckIds.delete(idKey);
        }
    }

    // --- Renderers: Deck Header ---

    renderDeckHeader(deck, cards = []) {
        if (!deck) return;

        const container = document.getElementById('folder-header');
        if (!container) return;

        const esc = RepasoManager._escape;
        const total = cards?.length || 0;
        const mastered = cards?.filter(c => c.interval_days > 21).length || 0;
        const pending = Math.max(0, Number(deck.due_cards) || 0);
        const canManage = Boolean(this.token && deck.type !== 'SYSTEM');
        const canPublish = Boolean(this.token && this.isAdmin && deck.type !== 'SYSTEM');
        const categoryName = deck.category || 'General';

        container.innerHTML = `
            <div class="deck-header-info">
                <div class="deck-header-top">
                    <div class="deck-title-group">
                        <span class="deck-header-icon-box" aria-hidden="true">${RepasoManager.renderDeckIconHtml(deck, 'fas fa-layer-group')}</span>
                        <h1 class="deck-title">${esc(deck?.name || 'Mazo sin nombre')}</h1>
                    </div>
                    <button type="button" id="btn-deck-tour" class="btn-guide-hero btn-guide-deck" data-tooltip="Ver guía rápida de este mazo" aria-label="Guía rápida">
                        <i class="fas fa-circle-question" aria-hidden="true"></i>
                        <span>Guía</span>
                    </button>
                </div>

                <div class="deck-meta">
                    <span class="deck-meta-pill deck-meta-pill--category">${esc(categoryName)}</span>
                    <span class="deck-meta-pill"><strong class="meta-num">${total}</strong> ${total === 1 ? 'tarjeta' : 'tarjetas'}</span>
                    <span class="deck-meta-pill ${pending > 0 ? 'pill-pending' : ''}">
                        <span class="meta-dot meta-dot--pending" aria-hidden="true"></span>
                        <strong class="meta-num">${pending}</strong> pendientes
                    </span>
                    <span class="deck-meta-pill ${mastered > 0 ? 'pill-mastered' : ''}">
                        <span class="meta-dot meta-dot--mastered" aria-hidden="true"></span>
                        <strong class="meta-num">${mastered}</strong> dominadas
                    </span>
                </div>

                <div class="action-bar" id="deck-action-bar">
                    ${total > 0 && this.token ? `
                    <button type="button" class="btn-premium btn-premium-primary btn-fh-study">
                        <i class="fas fa-play" aria-hidden="true"></i> <span class="btn-text">Estudiar Ahora</span>
                    </button>
                    ` : ''}

                    ${!this.token ? `
                    <button type="button" class="btn-premium btn-premium-primary btn-fh-demo">
                        <i class="fas fa-play-circle" aria-hidden="true"></i> <span class="btn-text">Probar Demo</span>
                    </button>
                    ` : ''}

                    ${canManage ? `
                    <button type="button" class="btn-premium btn-premium-secondary btn-fh-add">
                        <i class="fas fa-plus" aria-hidden="true"></i> <span class="btn-text">Añadir Tarjeta</span>
                    </button>
                    <button type="button" class="btn-premium btn-premium-secondary btn-fh-add-subdeck">
                        <i class="fas fa-folder-plus" aria-hidden="true"></i> <span class="btn-text">Añadir Submazo</span>
                    </button>
                    ` : ''}

                    ${canPublish ? `
                    <button type="button" class="btn-premium btn-premium-secondary btn-fh-visibility ${deck.is_public ? 'is-public' : ''}">
                        <i class="fas ${deck.is_public ? 'fa-globe' : 'fa-lock'}" aria-hidden="true"></i>
                        <span class="btn-text">${deck.is_public ? 'Hacer Privado' : 'Hacer Público'}</span>
                    </button>
                    ` : ''}
                </div>
            </div>
        `;

        const btnDeckTour = container.querySelector('#btn-deck-tour');
        if (btnDeckTour) {
            btnDeckTour.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (window.tooltipManager) {
                    window.tooltipManager.startDeckViewTour(true);
                }
            };
        }

        const btnStudy = container.querySelector('.btn-fh-study');
        if (btnStudy) btnStudy.onclick = () => this.startStudy(deck.id, deck.name, total);

        const btnDemo = container.querySelector('.btn-fh-demo');
        if (btnDemo) btnDemo.onclick = () => this.startStudyDemo(deck.id);

        const btnAdd = container.querySelector('.btn-fh-add');
        if (btnAdd) btnAdd.onclick = () => this.openAddCardModal();

        const btnAddSubdeck = container.querySelector('.btn-fh-add-subdeck');
        if (btnAddSubdeck) btnAddSubdeck.onclick = () => DeckExplorer.openCreateModal(deck.id);

        const btnVisibility = container.querySelector('.btn-fh-visibility');
        if (btnVisibility) btnVisibility.onclick = () => this.toggleDeckVisibility(deck.id, !deck.is_public);
    }

    async toggleDeckVisibility(deckId, makePublic) {
        if (!this.token || !this.isAdmin) return;

        if (makePublic) {
            const currentCat = (this.currentDeck && this.currentDeck.category) ? this.currentDeck.category : 'General';
            const modalHtml = `
            <div id="confirm-publish-modal" class="modal-overlay active">
                <div class="modal-content repaso-modal-xs">
                    <div class="modal-header">
                        <h2>
                            <i class="fas fa-globe repaso-modal-icon" aria-hidden="true"></i>
                            <span>Publicar en Comunidad</span>
                        </h2>
                        <button type="button" class="modal-close-btn" id="btn-close-publish" aria-label="Cerrar">&times;</button>
                    </div>
                    <div class="modal-body">
                        <p class="repaso-publish-copy">
                            Se publicará este mazo y sus tarjetas directas en Comunidad para que otros estudiantes puedan explorarlo y clonarlo.
                        </p>
                        <div class="form-group">
                            <label class="form-label" for="publish-deck-category">Categoría / Área Temática</label>
                            <select id="publish-deck-category" class="form-input-premium">
                                <option value="General" ${currentCat === 'General' ? 'selected' : ''}>General</option>
                                <option value="Medicina" ${currentCat === 'Medicina' ? 'selected' : ''}>Medicina</option>
                                <option value="Educación" ${currentCat === 'Educación' ? 'selected' : ''}>Educación</option>
                                <option value="Idiomas" ${currentCat === 'Idiomas' ? 'selected' : ''}>Idiomas</option>
                            </select>
                        </div>
                    </div>
                    <div class="modal-footer">
                        <button type="button" id="btn-cancel-publish" class="btn-action btn-secondary-action">Cancelar</button>
                        <button type="button" id="btn-confirm-publish" class="btn-action btn-primary">Publicar</button>
                    </div>
                </div>
            </div>`;
            document.body.insertAdjacentHTML('beforeend', modalHtml);

            const modal = document.getElementById('confirm-publish-modal');
            const closeModal = (confirmed) => {
                const selectedCat = document.getElementById('publish-deck-category')?.value || 'General';
                modal?.remove();
                if (confirmed) this._executeToggleVisibility(deckId, true, selectedCat);
            };

            document.getElementById('btn-close-publish')?.addEventListener('click', () => closeModal(false));
            document.getElementById('btn-cancel-publish')?.addEventListener('click', () => closeModal(false));
            document.getElementById('btn-confirm-publish')?.addEventListener('click', () => closeModal(true));
            return;
        }

        return this._executeToggleVisibility(deckId, makePublic);
    }

    async _executeToggleVisibility(deckId, makePublic, category = null) {
        if (!this.token || !this.isAdmin) return;

        try {
            const res = await window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/decks/${deckId}/visibility`, {
                method: 'PUT',
                body: JSON.stringify({ is_public: makePublic, category })
            });

            if (res.ok) {
                window.uiManager?.showToast(
                    makePublic ? 'Mazo publicado en la comunidad' : 'Mazo configurado como privado',
                    'success'
                );
                this.invalidateCache();
                this.loadFolder(deckId, false);
            } else {
                const data = await res.json().catch(() => ({}));
                window.uiManager?.showToast(data.error || 'Error al cambiar la visibilidad del mazo.', 'error');
            }
        } catch (e) {
            console.error('[RepasoManager._executeToggleVisibility] Error:', e);
            window.uiManager?.showToast('Error de red al actualizar la visibilidad.', 'error');
        }
    }

    // --- Renderers: Sub-mazos & Deck Grid ---

    renderSubDecks(decks = []) {
        const container = document.getElementById('subdecks-container');
        if (!container) return;
        container.innerHTML = '';

        if (!decks || decks.length === 0) {
            container.innerHTML = `
                <div class="repaso-empty-state">
                    <i class="fas fa-folder-open" aria-hidden="true"></i>
                    <p>Este mazo aún no tiene sub-mazos.${this.token ? ' Usa <strong>+ Añadir Submazo</strong> en la cabecera para organizar subtemas.' : ''}</p>
                </div>
            `;
            return;
        }

        const grid = document.createElement('div');
        grid.id = 'subdecks-grid';
        grid.className = 'decks-grid';
        container.appendChild(grid);

        this.renderDeckCards(decks, grid, this.currentDeck?.id || null);
    }

    renderDeckCards(decks, container, parentId = null) {
        container.innerHTML = '';
        const fragment = document.createDocumentFragment();
        const esc = RepasoManager._escape;

        // Show "Crear Mazo" tile only on root Mis Mazos grid (folder view already has "+ Añadir Submazo" in header)
        if (this.token && !parentId) {
            const addCard = document.createElement('div');
            addCard.className = 'deck-card add-deck-card';
            addCard.setAttribute('role', 'button');
            addCard.setAttribute('tabindex', '0');
            addCard.onclick = () => DeckExplorer.openCreateModal(null);
            addCard.onkeydown = (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    DeckExplorer.openCreateModal(null);
                }
            };
            addCard.innerHTML = `
                <div class="deck-card-desktop add-content">
                    <span class="add-deck-icon" aria-hidden="true"><i class="fas fa-plus"></i></span>
                    <span class="add-deck-label">Crear Mazo</span>
                </div>
                <div class="deck-card-mobile add-content-mobile">
                    <span class="add-deck-icon-sm" aria-hidden="true"><i class="fas fa-plus"></i></span>
                    <span class="add-deck-label">Crear Mazo</span>
                </div>
            `;
            fragment.appendChild(addCard);
        }

        decks.forEach(deck => {
            const card = document.createElement('div');
            card.className = 'deck-card';

            const mastery = Math.max(0, Math.min(100, Number(deck.mastery_percentage) || 0));
            const iconHtml = RepasoManager.renderDeckIconHtml(deck, 'fas fa-folder-open');
            const totalCards = Math.max(0, Number(deck.total_cards) || 0);
            const dueCards = Math.max(0, Number(deck.due_cards) || 0);
            const hasDue = dueCards > 0;
            const categoryText = esc(deck.category || 'General');

            const actionBtns = this.token
                ? `
                    <div class="deck-card-actions">
                        <button type="button" class="deck-action-btn btn-act-play" title="Estudiar" aria-label="Estudiar ${esc(deck.name)}">
                            <i class="fas fa-play" aria-hidden="true"></i>
                        </button>
                        <button type="button" class="deck-action-btn btn-act-edit" title="Editar mazo" aria-label="Editar ${esc(deck.name)}">
                            <i class="fas fa-pen" aria-hidden="true"></i>
                        </button>
                        <button type="button" class="deck-action-btn deck-action-btn--delete btn-act-delete" title="Eliminar mazo" aria-label="Eliminar ${esc(deck.name)}">
                            <i class="fas fa-trash-alt" aria-hidden="true"></i>
                        </button>
                    </div>`
                : `
                    <div class="deck-card-actions">
                        <button type="button" class="deck-action-btn btn-act-demo" title="Probar Demo" aria-label="Probar Demo">
                            <i class="fas fa-play" aria-hidden="true"></i>
                        </button>
                    </div>`;

            card.innerHTML = `
                <div class="deck-card-inner">
                    <div class="deck-card-desktop">
                        <div class="deck-card-top-row">
                            <span class="deck-badge" title="Categoría: ${categoryText}">${categoryText}</span>
                            ${actionBtns}
                        </div>
                        <div class="deck-card-icon-center">${iconHtml}</div>
                        <h3 class="deck-card-title-text" title="${esc(deck.name)}">${esc(deck.name)}</h3>
                        <div class="deck-card-meta-text">
                            <span>${totalCards} ${totalCards === 1 ? 'tarjeta' : 'tarjetas'}</span>
                            ${hasDue ? `<span class="deck-due-tag"><span class="meta-dot meta-dot--pending" aria-hidden="true"></span>${dueCards} pend.</span>` : ''}
                        </div>
                        <div class="deck-card-footer-box">
                            <div class="deck-mastery-header">
                                <span>Dominio</span><span>${mastery}%</span>
                            </div>
                            <div class="deck-mastery-track">
                                <div class="deck-mastery-fill" style="width:${mastery}%;"></div>
                            </div>
                        </div>
                    </div>

                    <div class="deck-card-mobile">
                        <div class="deck-card-mob-icon">${iconHtml}</div>
                        <div class="deck-card-mob-info">
                            <div class="deck-card-mob-title">${esc(deck.name)}</div>
                            <div class="deck-card-mob-meta">
                                <span>${totalCards} tarj.</span>
                                ${hasDue ? `<span class="deck-due-tag"><span class="meta-dot meta-dot--pending" aria-hidden="true"></span>${dueCards} pend.</span>` : ''}
                            </div>
                        </div>
                        <div class="deck-card-mob-side">
                            ${actionBtns}
                        </div>
                    </div>
                </div>
            `;

            card.onclick = (e) => {
                const btn = e.target.closest('button');
                if (btn) {
                    e.stopPropagation();
                    if (btn.classList.contains('btn-act-play')) {
                        const count = Number(deck.total_cards ?? deck.cards_count ?? deck.total ?? 0);
                        this.startStudy(deck.id, deck.name, count);
                    } else if (btn.classList.contains('btn-act-demo')) {
                        this.startStudyDemo(deck.id);
                    } else if (btn.classList.contains('btn-act-edit')) {
                        this.openEditDeckModal(deck.id, deck.name, deck.icon, deck.category);
                    } else if (btn.classList.contains('btn-act-delete')) {
                        this.confirmDeleteDeck(deck.id, deck.name);
                    }
                    return;
                }

                this.explorer.setActive(deck.id);
                this.loadFolder(deck.id);
            };

            fragment.appendChild(card);
        });

        container.appendChild(fragment);
    }

    // --- Renderers: Flashcards Tab (Front-only Preview) ---

    _getCardStatusMeta(card) {
        if ((Number(card.interval_days) || 0) > 21) {
            return { key: 'mastered', label: 'Dominada' };
        }
        const isDue = card.next_review_at ? new Date(card.next_review_at) <= new Date() : false;
        if (isDue) {
            return { key: 'pending', label: 'Pendiente' };
        }
        if ((Number(card.repetition_number) || 0) === 0) {
            return { key: 'new', label: 'Nueva' };
        }
        return { key: 'learning', label: 'En curso' };
    }

    _buildCardElement(card, index) {
        const esc = RepasoManager._escape;
        const status = this._getCardStatusMeta(card);
        const row = document.createElement('div');
        row.className = `card-row-item card-status--${status.key}`;
        row.dataset.id = card.id;
        row.dataset.index = String(index);
        row.draggable = true;

        const frontText = (card.front_content || '').trim();
        const imgSrc = card.image_url
            ? (typeof window.resolveImageUrl === 'function' ? window.resolveImageUrl(card.image_url) : card.image_url)
            : '';

        row.innerHTML = `
            <div class="flashcard-item-header">
                <div class="flashcard-item-controls">
                    <i class="fas fa-grip-vertical drag-handle" aria-hidden="true"></i>
                    ${this.token ? `<input type="checkbox" class="card-checkbox card-item-checkbox" value="${esc(card.id)}" data-id="${esc(card.id)}" aria-label="Seleccionar tarjeta ${index + 1}">` : ''}
                </div>
                <span class="flashcard-status-indicator flashcard-status--${status.key}" title="${status.label}">
                    <span class="flashcard-status-dot" aria-hidden="true"></span>
                    <span class="flashcard-status-label">${status.label}</span>
                </span>
            </div>

            <div class="card-row-front">
                ${imgSrc ? `<img class="flashcard-front-thumb" src="${esc(imgSrc)}" alt="Imagen del frente" loading="lazy">` : ''}
                <span class="flashcard-front-text">${esc(frontText || (imgSrc ? 'Tarjeta con imagen' : 'Sin texto'))}</span>
            </div>

            <div class="flashcard-item-footer">
                <span class="flashcard-item-index">#${index + 1}</span>
                <div class="card-row-actions">
                    <button type="button" class="deck-action-btn deck-action-btn--play" title="Estudiar tarjeta" aria-label="Estudiar tarjeta" data-action="play">
                        <i class="fas fa-play" aria-hidden="true"></i>
                    </button>
                    ${this.token ? `
                    <button type="button" class="deck-action-btn btn-act-edit" title="Editar tarjeta" aria-label="Editar tarjeta" data-action="edit">
                        <i class="fas fa-pen" aria-hidden="true"></i>
                    </button>
                    <button type="button" class="deck-action-btn deck-action-btn--delete" title="Eliminar tarjeta" aria-label="Eliminar tarjeta" data-action="delete">
                        <i class="fas fa-trash-alt" aria-hidden="true"></i>
                    </button>
                    ` : ''}
                </div>
            </div>
        `;

        this._bindCardRowDragEvents(row);
        return row;
    }

    renderCards(cards = this.currentCards) {
        const container = document.getElementById('cards-container');
        if (!container) return;

        const list = Array.isArray(cards) ? cards : [];
        const cardCount = list.length;
        const totalInDeck = Array.isArray(this.currentCards) ? this.currentCards.length : cardCount;

        this.isSelectionMode = false;

        if (totalInDeck === 0) {
            container.innerHTML = `
                <div class="repaso-empty-state">
                    <i class="fas fa-layer-group" aria-hidden="true"></i>
                    <p>Este mazo aún no tiene tarjetas.${this.token ? ' Usa <strong>+ Añadir Tarjeta</strong> en la cabecera para agregar la primera.' : ''}</p>
                </div>
            `;
            return;
        }

        container.innerHTML = `
            <div class="cards-toolbar">
                <div class="cards-search-box">
                    <i class="fas fa-search cards-search-icon" aria-hidden="true"></i>
                    <input type="text" id="card-search-input" class="cards-search-input" placeholder="Buscar por pregunta..." aria-label="Buscar tarjetas">
                </div>
                ${this.token ? `
                <div class="cards-bulk-controls">
                    <label class="cards-select-all">
                        <input type="checkbox" id="select-all-cards" class="card-checkbox">
                        <span>Seleccionar todo</span>
                    </label>
                    <button type="button" id="btn-bulk-delete" class="btn-bulk-delete" style="display: none;">
                        <i class="fas fa-trash-alt" aria-hidden="true"></i> Eliminar selección
                    </button>
                </div>
                ` : ''}
            </div>
            ${cardCount === 0
                ? '<div class="repaso-empty-state"><p>No se encontraron tarjetas que coincidan con tu búsqueda.</p></div>'
                : '<div id="cards-list-container" class="cards-grid-list"></div>'}
        `;

        const searchInput = document.getElementById('card-search-input');
        if (searchInput) {
            if (this._lastSearchQuery) searchInput.value = this._lastSearchQuery;
            searchInput.addEventListener('input', (e) => this.filterCards(e.target.value));
        }

        const selectAllCheckbox = document.getElementById('select-all-cards');
        if (selectAllCheckbox) {
            selectAllCheckbox.addEventListener('change', (e) => this.toggleSelectAllCards(e.target.checked));
        }

        const bulkDeleteBtn = document.getElementById('btn-bulk-delete');
        if (bulkDeleteBtn) {
            bulkDeleteBtn.addEventListener('click', () => {
                if (this.token) this.confirmBulkDelete();
                else window.uiManager?.showAuthPromptModal();
            });
        }

        if (cardCount === 0) return;

        const listContainer = document.getElementById('cards-list-container');
        if (!listContainer) return;

        listContainer.addEventListener('click', (e) => this._handleCardListClick(e));

        const limit = 50;
        const toRender = list.slice(0, limit);
        const fragment = document.createDocumentFragment();
        toRender.forEach((c, index) => fragment.appendChild(this._buildCardElement(c, index)));
        listContainer.appendChild(fragment);

        if (list.length > limit) {
            const moreBtn = document.createElement('button');
            moreBtn.type = 'button';
            moreBtn.className = 'btn-action btn-secondary-action btn-load-more-cards';
            moreBtn.innerHTML = `<i class="fas fa-plus" aria-hidden="true"></i> Ver todas las tarjetas (${list.length - limit} más)`;
            moreBtn.onclick = () => {
                moreBtn.remove();
                this._renderRemainingCards(list.slice(limit), limit);
            };
            container.appendChild(moreBtn);
        }
    }

    _renderRemainingCards(remainingCards, offset = 50) {
        const listContainer = document.getElementById('cards-list-container');
        if (!listContainer) return;
        const fragment = document.createDocumentFragment();
        remainingCards.forEach((c, index) => {
            fragment.appendChild(this._buildCardElement(c, offset + index));
        });
        listContainer.appendChild(fragment);
    }

    _handleCardListClick(e) {
        const row = e.target.closest('.card-row-item');
        if (!row) return;
        const id = row.dataset.id;
        const card = this.currentCards.find(c => String(c.id) === String(id));
        if (!card) return;

        const actionBtn = e.target.closest('button[data-action]');
        if (actionBtn) {
            e.stopPropagation();
            const action = actionBtn.dataset.action;
            if (action === 'play') {
                if (window.uiManager && window.uiManager.isResourceLocked(true)) {
                    window.uiManager.showPaywallModal(null, 'flashcards');
                    return;
                }
                if (this.token) {
                    const deckName = this.currentDeck?.name ? encodeURIComponent(this.currentDeck.name) : '';
                    const category = this.currentDeck?.category ? encodeURIComponent(this.currentDeck.category) : '';
                    window.location.href = `/flashcards?deckId=${card.deck_id}&cardId=${card.id}&deckName=${deckName}&category=${category}`;
                } else {
                    window.uiManager?.showAuthPromptModal();
                }
            } else if (action === 'edit') {
                this.onEditCardClick(card.id, card.front_content, card.back_content, card.image_url, card.explanation_image_url);
            } else if (action === 'delete') {
                this.onDeleteCardClick(card.id, card.front_content);
            }
            return;
        }

        const checkbox = e.target.closest('.card-item-checkbox');
        if (checkbox) {
            e.stopPropagation();
            this.updateBulkDeleteButton();
            return;
        }

        if (this.isSelectionMode) {
            const cb = row.querySelector('.card-item-checkbox');
            if (cb) {
                cb.checked = !cb.checked;
                this.updateBulkDeleteButton();
            }
        }
    }

    _bindCardRowDragEvents(row) {
        row.addEventListener('dragstart', (e) => this.handleDragStart(e, row));
        row.addEventListener('dragover', (e) => this.handleDragOver(e, row));
        row.addEventListener('drop', (e) => this.handleDrop(e, row));
        row.addEventListener('dragenter', () => row.classList.add('is-drag-over'));
        row.addEventListener('dragleave', () => row.classList.remove('is-drag-over'));
        row.addEventListener('dragend', () => {
            row.classList.remove('is-dragging');
            document.querySelectorAll('.card-row-item.is-drag-over').forEach(r => r.classList.remove('is-drag-over'));
        });
    }

    onEditCardClick(id, front, back, imageUrl = '', backImageUrl = '') {
        if (this.token) {
            this.openEditCardModal(id, front, back, imageUrl, backImageUrl);
        } else {
            window.uiManager?.showAuthPromptModal();
        }
    }

    onDeleteCardClick(id, front) {
        if (this.token) this.confirmDeleteCard(id, front);
        else window.uiManager?.showAuthPromptModal();
    }

    // --- Search & Bulk Actions ---

    filterCards(query) {
        if (!this.currentCards) return;
        this._lastSearchQuery = query;

        clearTimeout(this._filterTimeout);
        this._filterTimeout = setTimeout(() => {
            const q = String(query || '').toLowerCase().trim();
            if (!q) {
                this.renderCards(this.currentCards);
                return;
            }
            const filtered = this.currentCards.filter(c =>
                String(c.front_content || '').toLowerCase().includes(q)
            );
            this.renderCards(filtered);
            const input = document.getElementById('card-search-input');
            if (input) {
                input.focus();
                input.setSelectionRange(input.value.length, input.value.length);
            }
        }, 200);
    }

    toggleSelectAllCards(isChecked) {
        document.querySelectorAll('.card-item-checkbox').forEach(cb => {
            cb.checked = isChecked;
        });
        this.updateBulkDeleteButton();
    }

    updateBulkDeleteButton() {
        const checked = document.querySelectorAll('.card-item-checkbox:checked');
        const btn = document.getElementById('btn-bulk-delete');
        this.isSelectionMode = checked.length > 0;

        if (btn) {
            if (checked.length > 0) {
                btn.style.display = 'inline-flex';
                btn.innerHTML = `<i class="fas fa-trash-alt" aria-hidden="true"></i> Eliminar (${checked.length})`;
            } else {
                btn.style.display = 'none';
            }
        }
    }

    handlePopState(event) {
        const state = event?.state || {};
        const urlParams = new URLSearchParams(window.location.search);
        const deckId = state.deckId || urlParams.get('deckId');
        const view = state.view || urlParams.get('view');

        if (deckId) {
            if (!this.currentDeck || String(this.currentDeck.id) !== String(deckId)) {
                this.loadFolder(deckId, false);
            }
        } else if (view === 'notes') {
            this.loadNotes();
        } else if (view === 'community') {
            const grid = document.getElementById('community-decks-grid');
            if (grid && grid.children.length > 0 && this.activeTab === 'comunidad' && !grid.querySelector('.fa-spin')) {
                return;
            }
            this.loadCommunity(false);
        } else {
            const grid = document.getElementById('root-decks-grid');
            if (grid && grid.children.length > 0 && this.activeTab === 'mis-mazos' && !grid.querySelector('.deck-skeleton-card')) {
                return;
            }
            this.loadDashboard(false);
        }
    }

    _openDeleteModal({ heading, targetName, hint, onConfirm }) {
        const modal = document.getElementById('delete-confirm-modal');
        if (!modal) return;

        const headingEl = document.getElementById('delete-modal-heading');
        const targetEl = document.getElementById('delete-deck-name');
        const hintEl = document.getElementById('delete-modal-hint');
        if (headingEl) headingEl.textContent = heading;
        if (targetEl) targetEl.textContent = targetName;
        if (hintEl) hintEl.textContent = hint;

        const closeModal = () => {
            modal.classList.remove('active');
            if (window.uiManager && typeof window.uiManager.popModalState === 'function') {
                window.uiManager.popModalState('delete-confirm-modal');
            }
        };

        document.getElementById('btn-confirm-delete').onclick = async () => {
            closeModal();
            await onConfirm();
        };
        document.getElementById('btn-cancel-delete').onclick = closeModal;

        modal.classList.add('active');
        if (window.uiManager && typeof window.uiManager.pushModalState === 'function') {
            window.uiManager.pushModalState('delete-confirm-modal');
        }
    }

    confirmBulkDelete() {
        const checked = Array.from(document.querySelectorAll('.card-item-checkbox:checked')).map(cb => cb.value);
        if (checked.length === 0) return;

        this._openDeleteModal({
            heading: 'Eliminar Múltiples Tarjetas',
            targetName: `${checked.length} tarjetas seleccionadas`,
            hint: 'Esta acción eliminará permanentemente las tarjetas seleccionadas y no se puede deshacer.',
            onConfirm: () => this.deleteBulkCards(checked)
        });
    }

    async deleteBulkCards(cardIds) {
        try {
            const res = await window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/cards/batch`, {
                method: 'DELETE',
                body: JSON.stringify({ cardIds })
            });

            if (res.ok) {
                this.invalidateCache();
                if (this.currentDeck) this.loadFolder(this.currentDeck.id, false);
            } else {
                window.uiManager?.showToast('No se pudieron eliminar las tarjetas seleccionadas.', 'error');
            }
        } catch (err) {
            console.error('[RepasoManager.deleteBulkCards] Error:', err);
        }
    }

    // --- Drag & Drop Reordering ---

    handleDragStart(e, row) {
        this.draggedRowId = row.dataset.id;
        this.draggedRowIndex = parseInt(row.dataset.index, 10);
        e.dataTransfer.effectAllowed = 'move';
        setTimeout(() => row.classList.add('is-dragging'), 0);
    }

    handleDragOver(e) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        return false;
    }

    async handleDrop(e, targetRow) {
        e.stopPropagation();
        targetRow.classList.remove('is-drag-over');

        const draggedId = this.draggedRowId;
        const targetId = targetRow.dataset.id;
        if (!draggedId || draggedId === targetId) return false;

        const draggedIndex = this.currentCards.findIndex(c => String(c.id) === String(draggedId));
        const targetIndex = this.currentCards.findIndex(c => String(c.id) === String(targetId));
        if (draggedIndex === -1 || targetIndex === -1) return false;

        const [movedCard] = this.currentCards.splice(draggedIndex, 1);
        this.currentCards.splice(targetIndex, 0, movedCard);

        this.renderCards(this.currentCards);
        await this.syncCardOrder();
        return false;
    }

    async syncCardOrder() {
        if (!this.currentDeck || !this.currentCards) return;
        const sortedIds = this.currentCards.map(c => c.id);

        try {
            await window.uiManager.safeFetch(`${window.AppConfig.API_URL}/api/decks/${this.currentDeck.id}/cards/reorder`, {
                method: 'PUT',
                isRetryable: true,
                body: JSON.stringify({ sortedIds })
            });
        } catch (err) {
            console.error('[RepasoManager.syncCardOrder] Error:', err);
        }
    }

    // --- Card Modal ---

    _setCardModalTitle(text) {
        const titleContainer = document.getElementById('modal-title');
        if (!titleContainer) return;
        const span = titleContainer.querySelector('span');
        if (span) span.textContent = text;
        else titleContainer.textContent = text;
    }

    _clearCardModal() {
        const form = document.getElementById('card-form');
        if (form) form.reset();

        const cardIdInput = document.getElementById('card-id');
        if (cardIdInput) cardIdInput.value = '';
        this._pendingFiles = { front: null, back: null };
        this._pendingBulkCards = [];

        this._updateImagePreview('front', '');
        this._updateImagePreview('back', '');

        const imgUrlFront = document.getElementById('card-image-url-front');
        const imgUrlBack = document.getElementById('card-image-url-back');
        if (imgUrlFront) imgUrlFront.value = '';
        if (imgUrlBack) imgUrlBack.value = '';

        const preview = document.getElementById('bulk-upload-preview');
        if (preview) preview.style.display = 'none';
        const fileInput = document.getElementById('bulk-flashcard-input');
        if (fileInput) fileInput.value = '';
        const fileLabel = document.getElementById('bulk-file-label');
        if (fileLabel) fileLabel.textContent = 'Seleccionar Archivo';
        const bulkCountText = document.getElementById('bulk-count-text');
        if (bulkCountText) bulkCountText.textContent = '0 tarjetas detectadas';
    }

    openAddCardModal() {
        if (window.uiManager && !window.uiManager.validateFreemiumAction(null, 'flashcards')) return;

        this._clearCardModal();

        const deckIdInput = document.getElementById('card-deck-id');
        if (deckIdInput && this.currentDeck) deckIdInput.value = this.currentDeck.id;
        this._setCardModalTitle('Añadir Tarjeta');

        const tabs = document.getElementById('card-modal-tabs');
        if (tabs) tabs.style.display = 'grid';
        this.switchCardMode('individual');

        const modal = document.getElementById('card-modal');
        if (modal) modal.classList.add('active');
        if (window.uiManager && typeof window.uiManager.pushModalState === 'function') {
            window.uiManager.pushModalState('card-modal');
        }
    }

    closeCardModal() {
        this._clearCardModal();
        const modal = document.getElementById('card-modal');
        if (modal) modal.classList.remove('active');
        if (window.uiManager && typeof window.uiManager.popModalState === 'function') {
            window.uiManager.popModalState('card-modal');
        }
    }

    // --- Study Launch ---

    async startStudy(deckId, deckNameParam = null, cardCount = null) {
        if (window.uiManager && typeof window.uiManager.isResourceLocked === 'function') {
            if (window.uiManager.isResourceLocked(true)) {
                window.uiManager.showPaywallModal(null, 'flashcards');
                return;
            }
        }

        let totalCards = (cardCount !== null && cardCount !== undefined) ? Number(cardCount) : null;
        if (totalCards === null || Number.isNaN(totalCards)) {
            let deckToVerify = this.currentDeck;
            if (!deckToVerify || String(deckToVerify.id) !== String(deckId)) {
                deckToVerify = this.explorer?.flatTree?.find(d => String(d.id) === String(deckId));
            }
            if (deckToVerify) {
                totalCards = Number(deckToVerify.total_cards ?? deckToVerify.cards_count ?? deckToVerify.total ?? 0);
            }
        }

        if (totalCards !== null && totalCards === 0) {
            const msg = 'Este mazo no tiene tarjetas para repasar. ¡Agrega tarjetas primero!';
            if (window.uiManager?.showToast) window.uiManager.showToast(msg, 'warning');
            return;
        }

        const deckName = deckNameParam || this.currentDeck?.name || 'Mazo';
        const deckCategory = this.currentDeck?.category
            || this.explorer?.flatTree?.find(d => String(d.id) === String(deckId))?.category
            || 'General';

        window.location.href = `flashcards?deckId=${deckId}&deckName=${encodeURIComponent(deckName)}&category=${encodeURIComponent(deckCategory)}`;
    }

    // --- API Helpers ---

    async getDeckById(id) {
        const res = await window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/decks/${id}`, {
            cache: 'no-cache'
        });
        if (!res.ok) return null;
        const data = await res.json();
        return data.deck;
    }

    async fetchCards(deckId) {
        if (!this.token) {
            return [
                { id: 'demo-fc-1', front_content: '¿Cuál es la tríada de Charcot para la Colangitis Aguda?', back_content: '1. Fiebre\n2. Ictericia\n3. Dolor en hipocondrio derecho', next_review_at: new Date(Date.now() - 10000).toISOString(), interval_days: 0, last_quality: null, topic: 'Gastroenterología' },
                { id: 'demo-fc-2', front_content: 'Mujer de 30 años con exoftalmos, bocio y taquicardia. TSH disminuida y T4 libre elevada. Diagnóstico más probable.', back_content: 'Enfermedad de Graves-Basedow', next_review_at: new Date(Date.now() + 86400000).toISOString(), interval_days: 5, last_quality: 3, topic: 'Endocrinología' },
                { id: 'demo-fc-3', front_content: '¿Cuál es el signo clínico clásico de la apendicitis aguda caracterizado por dolor en fosa ilíaca derecha al presionar la fosa ilíaca izquierda?', back_content: 'Signo de Rovsing', next_review_at: new Date(Date.now() - 50000).toISOString(), interval_days: 1, last_quality: 1, topic: 'Cirugía General' },
                { id: 'demo-fc-4', front_content: '¿Cuál es el tratamiento de elección para la fibrilación auricular en un paciente inestable hemodinámicamente?', back_content: 'Cardioversión eléctrica sincronizada', next_review_at: new Date(Date.now() - 10000).toISOString(), interval_days: 0, last_quality: null, topic: 'Cardiología' },
                { id: 'demo-fc-5', front_content: '¿Cuál es la causa más común de hipertiroidismo a nivel mundial?', back_content: 'Enfermedad de Graves', next_review_at: new Date(Date.now() - 10000).toISOString(), interval_days: 0, last_quality: null, topic: 'Endocrinología' },
                { id: 'demo-fc-6', front_content: 'Signo característico de la colecistitis aguda que consiste en el cese de la inspiración profunda al palpar el hipocondrio derecho.', back_content: 'Signo de Murphy', next_review_at: new Date(Date.now() - 10000).toISOString(), interval_days: 0, last_quality: null, topic: 'Cirugía General' },
                { id: 'demo-fc-7', front_content: '¿Cuál es el agente etiológico más frecuente de la neumonía adquirida en la comunidad?', back_content: 'Streptococcus pneumoniae (Neumococo)', next_review_at: new Date(Date.now() - 10000).toISOString(), interval_days: 0, last_quality: null, topic: 'Neumología' }
            ];
        }

        const res = await window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/decks/${deckId}/cards`, {
            cache: 'no-cache'
        });
        const data = await res.json();
        return data.cards || [];
    }

    // --- Deck CRUD ---

    async handleCreateDeck(e) {
        e.preventDefault();

        if (this._isCreatingDeck) return;
        this._isCreatingDeck = true;

        const submitBtn = document.getElementById('btn-save-deck');
        const originalBtnText = submitBtn ? submitBtn.innerHTML : '';
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.innerHTML = '<i class="fas fa-circle-notch fa-spin" aria-hidden="true"></i> Guardando...';
        }

        const deckId = document.getElementById('new-deck-id')?.value || '';
        const name = document.getElementById('new-deck-name')?.value?.trim() || '';
        const parentId = document.getElementById('new-deck-parent')?.value || null;
        const category = document.getElementById('new-deck-category')?.value || 'General';
        const icon = document.getElementById('new-deck-icon')?.value || 'fas fa-layer-group';

        try {
            if (deckId) {
                const res = await window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/decks/${deckId}`, {
                    method: 'PUT',
                    body: JSON.stringify({ name, icon, category })
                });

                if (res.status === 403) {
                    const err = await res.json().catch(() => ({}));
                    window.uiManager?.showPaywallModal(err.error, 'flashcards');
                    return;
                }

                if (res.ok) {
                    DeckExplorer.closeCreateModal();
                    this.invalidateCache();
                    await this.explorer.loadTree();
                    if (this.currentDeck && String(this.currentDeck.id) === String(deckId)) {
                        await this.loadFolder(deckId, false);
                    } else {
                        await this.refreshView();
                    }
                } else {
                    const err = await res.json().catch(() => ({}));
                    window.uiManager?.showToast(err.error || 'Error al actualizar mazo.', 'error');
                }
            } else {
                const res = await window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/decks`, {
                    method: 'POST',
                    body: JSON.stringify({ name, icon, parentId, category })
                });

                if (res.status === 403) {
                    const err = await res.json().catch(() => ({}));
                    window.uiManager?.showPaywallModal(err.error, 'flashcards');
                    return;
                }

                if (res.ok) {
                    DeckExplorer.closeCreateModal();
                    this.invalidateCache();
                    await this.explorer.loadTree();
                    if (parentId) {
                        this.activeDeckTab = 'subdecks';
                        this._activeDeckTabDeckId = parentId;
                        await this.loadFolder(parentId, false);
                    } else {
                        this.loadDashboard(false);
                    }
                } else {
                    const err = await res.json().catch(() => ({}));
                    window.uiManager?.showToast(err.error || 'Error al crear mazo.', 'error');
                }
            }
        } catch (err) {
            console.error('[RepasoManager.handleCreateDeck] Error:', err);
            window.uiManager?.showToast('Error de conexión al guardar mazo.', 'error');
        } finally {
            this._isCreatingDeck = false;
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.innerHTML = originalBtnText;
            }
        }
    }

    openEditDeckModal(id, currentName, currentIcon, currentCategory = 'General') {
        DeckExplorer.openCreateModal(null);

        const titleEl = document.getElementById('modal-deck-title');
        if (titleEl) titleEl.textContent = 'Editar Mazo';
        const nameInput = document.getElementById('new-deck-name');
        if (nameInput) nameInput.value = currentName || '';
        const idInput = document.getElementById('new-deck-id');
        if (idInput) idInput.value = id || '';
        const catSelect = document.getElementById('new-deck-category');
        if (catSelect) catSelect.value = currentCategory || 'General';

        if (window.DeckExplorer) {
            window.DeckExplorer.renderIconPicker(currentIcon || 'fas fa-layer-group');
        }

        const submitBtn = document.getElementById('btn-save-deck');
        if (submitBtn) submitBtn.textContent = 'Guardar';
    }

    // --- Card CRUD ---

    async handleSaveCard(e) {
        e.preventDefault();
        const deckId = document.getElementById('card-deck-id').value;
        const cardId = document.getElementById('card-id').value;
        const front = document.getElementById('card-front').value.trim();
        const back = document.getElementById('card-back').value.trim();

        const imageUrl = document.getElementById('card-image-url-front').value || null;
        const backImageUrl = document.getElementById('card-image-url-back').value || null;

        const hasMedia = imageUrl || backImageUrl || this._pendingFiles.front || this._pendingFiles.back;
        if (hasMedia && !this.isAdvancedOrAdmin) {
            if (window.uiManager?.showPaywallModal) {
                window.uiManager.showPaywallModal('La asignación de imágenes es exclusiva del Plan Avanzado. ¡Mejora tu plan para desbloquearlas!', 'flashcards');
            } else {
                window.uiManager?.showToast('Las imágenes son exclusivas del Plan Avanzado.', 'warning');
            }
            return;
        }

        if (front.length > 1000 || back.length > 1000) {
            window.uiManager?.showToast('El texto de la tarjeta no puede superar los 1000 caracteres por cara.', 'warning');
            return;
        }

        if (this.currentCardMode === 'bulk') {
            if (!this._pendingBulkCards || this._pendingBulkCards.length === 0) {
                window.uiManager?.showToast('Primero selecciona un archivo Excel válido.', 'warning');
                return;
            }
            await this._saveBulkCards(deckId);
            return;
        }

        if (!front && !imageUrl) {
            window.uiManager?.showToast('El frente de la tarjeta no puede estar vacío.', 'warning');
            return;
        }
        if (!back && !backImageUrl) {
            window.uiManager?.showToast('El dorso de la tarjeta no puede estar vacío.', 'warning');
            return;
        }

        const submitBtn = document.querySelector('#card-form button[type="submit"]');
        const originalText = submitBtn ? submitBtn.innerHTML : '';
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.innerHTML = '<i class="fas fa-circle-notch fa-spin" aria-hidden="true"></i> Guardando...';
        }

        try {
            let finalImageUrl = imageUrl;
            let finalBackImageUrl = backImageUrl;

            const spinner = document.getElementById('card-upload-spinner');
            if (this._pendingFiles.front || this._pendingFiles.back) {
                if (spinner) spinner.style.display = 'flex';
            }

            if (this._pendingFiles.front) {
                finalImageUrl = await this._uploadFileToGCS(this._pendingFiles.front);
            }
            if (this._pendingFiles.back) {
                finalBackImageUrl = await this._uploadFileToGCS(this._pendingFiles.back);
            }

            const payload = {
                front,
                back,
                imageUrl: finalImageUrl,
                backImageUrl: finalBackImageUrl
            };

            const res = cardId
                ? await window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/cards/${cardId}`, {
                    method: 'PUT',
                    body: JSON.stringify(payload)
                })
                : await window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/decks/${deckId}/cards`, {
                    method: 'POST',
                    body: JSON.stringify(payload)
                });

            if (res.status === 403) {
                const errorData = await res.json().catch(() => ({}));
                window.uiManager?.showPaywallModal(errorData.error, 'flashcards');
                return;
            }

            if (res.ok) {
                this.invalidateCache();
                this.closeCardModal();
                this.activeDeckTab = 'cards';
                this._activeDeckTabDeckId = deckId;
                this.loadFolder(deckId, false);
                this._pendingBulkCards = [];
            } else {
                const errorData = await res.json().catch(() => ({}));
                window.uiManager?.showToast(`Error al guardar tarjeta: ${errorData.error || res.statusText}`, 'error');
            }
        } catch (err) {
            console.error('[RepasoManager.handleSaveCard] Error:', err);
            if (!err.isPaywall) {
                window.uiManager?.showToast(err.message || 'Error de red al guardar tarjeta.', 'error');
            }
        } finally {
            const spinner = document.getElementById('card-upload-spinner');
            if (spinner) spinner.style.display = 'none';
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.innerHTML = originalText;
            }
        }
    }

    async _uploadFileToGCS(file) {
        const formData = new FormData();
        formData.append('file', file);

        const res = await window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/cards/upload-image`, {
            method: 'POST',
            body: formData
        });

        let data;
        try {
            const text = await res.text();
            data = JSON.parse(text);
        } catch (_) {
            throw new Error(`Error del servidor (${res.status}). Es posible que la imagen sea demasiado pesada.`);
        }

        if (res.status === 403) {
            const errMsg = data?.error || 'La subida de imágenes para tarjetas es una función exclusiva del Plan Avanzado.';
            window.uiManager?.showPaywallModal(errMsg, 'flashcards');
            const paywallErr = new Error(errMsg);
            paywallErr.isPaywall = true;
            throw paywallErr;
        }

        if (res.ok && data.imageUrl) {
            return data.imageUrl;
        }
        throw new Error(data.error || 'Error al subir imagen');
    }

    openEditCardModal(id, front, back, imageUrl = '', backImageUrl = '') {
        this._clearCardModal();

        document.getElementById('card-deck-id').value = this.currentDeck.id;
        document.getElementById('card-id').value = id;
        document.getElementById('card-front').value = front || '';
        document.getElementById('card-back').value = back || '';
        this._setCardModalTitle('Editar Tarjeta');

        this._updateImagePreview('front', imageUrl);
        document.getElementById('card-image-url-front').value = imageUrl || '';

        this._updateImagePreview('back', backImageUrl);
        document.getElementById('card-image-url-back').value = backImageUrl || '';

        document.getElementById('card-modal').classList.add('active');

        const tabs = document.getElementById('card-modal-tabs');
        if (tabs) tabs.style.display = 'none';
        this.switchCardMode('individual');

        if (window.uiManager && typeof window.uiManager.pushModalState === 'function') {
            window.uiManager.pushModalState('card-modal');
        }
    }

    switchCardMode(mode) {
        if (!this.token) {
            if (window.uiManager?.showAuthPromptModal) {
                window.uiManager.showAuthPromptModal();
            }
            return;
        }

        if (mode === 'bulk' && this.userTier === 'free') {
            if (window.uiManager?.showPaywallModal) {
                window.uiManager.showPaywallModal('La Carga Masiva (Excel) es una función para usuarios con plan Basic o Advanced. ¡Ahorra tiempo mejorando tu plan!', 'flashcards');
            } else {
                window.uiManager?.showToast('La Carga Masiva requiere plan Basic o Advanced.', 'warning');
            }
            return;
        }

        this.currentCardMode = mode;

        document.getElementById('tab-card-individual').classList.toggle('active', mode === 'individual');
        document.getElementById('tab-card-bulk').classList.toggle('active', mode === 'bulk');

        document.getElementById('section-card-individual').style.display = mode === 'individual' ? 'block' : 'none';
        document.getElementById('section-card-bulk').style.display = mode === 'bulk' ? 'block' : 'none';
    }

    _updateImagePreview(side, url) {
        const previewBox = document.getElementById(`preview-${side}`);
        const img = document.getElementById(`img-${side}`);
        const urlInput = document.getElementById(`card-image-url-${side}`);
        const trigger = document.getElementById(`btn-trigger-${side}`);
        if (!previewBox || !img || !urlInput || !trigger) return;

        if (url) {
            urlInput.value = url;
            img.src = url.startsWith('blob:') ? url : window.resolveImageUrl(url);
            previewBox.style.display = 'block';
            trigger.style.display = 'none';
        } else {
            urlInput.value = '';
            previewBox.style.display = 'none';
            trigger.style.display = 'flex';
        }
    }

    async handleImageUpload(input, side) {
        if (!this.isAdvancedOrAdmin) {
            input.value = '';
            if (window.uiManager?.showPaywallModal) {
                window.uiManager.showPaywallModal('La asignación de imágenes a flashcards es una función exclusiva del Plan Avanzado. ¡Mejora tu plan para activarla!', 'flashcards');
            } else {
                window.uiManager?.showToast('Asignar imágenes es exclusivo del Plan Avanzado.', 'warning');
            }
            return;
        }

        const file = input.files[0];
        if (!file) return;

        if (file.size > 5 * 1024 * 1024) {
            window.uiManager?.showToast('La imagen es demasiado grande (máx 5MB).', 'warning');
            input.value = '';
            return;
        }

        this._pendingFiles[side] = file;
        const localUrl = URL.createObjectURL(file);
        this._updateImagePreview(side, localUrl);
        input.value = '';
    }

    removeImage(side) {
        const currentUrl = document.getElementById(`card-image-url-${side}`)?.value || '';
        if (currentUrl.startsWith('blob:')) {
            URL.revokeObjectURL(currentUrl);
        }
        this._pendingFiles[side] = null;
        this._updateImagePreview(side, '');
    }

    // --- Bulk Excel Import ---

    downloadFlashcardTemplate() {
        if (typeof window.XLSX === 'undefined') {
            window.uiManager?.showToast('Cargando motor de Excel...', 'info');
            return;
        }

        const wsData = [
            ['Frente', 'Dorso'],
            ['¿Cuál es la capital de Perú?', 'Lima'],
            ['Nombre del neurotransmisor principal de la placa motora', 'Acetilcolina (ACh)'],
            ['Triada de Virchow', '1. Estasis venosa\n2. Daño endotelial\n3. Hipercoagulabilidad']
        ];

        const ws = window.XLSX.utils.aoa_to_sheet(wsData);
        const wb = window.XLSX.utils.book_new();
        window.XLSX.utils.book_append_sheet(wb, ws, 'Flashcards');
        window.XLSX.writeFile(wb, 'HubAcademia_Plantilla_Flashcards.xlsx');
    }

    async handleBulkFlashcardUpload(input) {
        const file = input.files[0];
        if (!file) return;

        if (typeof window.XLSX === 'undefined') {
            window.uiManager?.showToast('El procesador de Excel no está listo. Reintenta en breve.', 'info');
            return;
        }

        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const data = new Uint8Array(e.target.result);
                const workbook = window.XLSX.read(data, { type: 'array' });
                const firstSheetName = workbook.SheetNames[0];
                const worksheet = workbook.Sheets[firstSheetName];
                const rows = window.XLSX.utils.sheet_to_json(worksheet, { header: 1 });

                const newCards = [];
                const headers = rows[0] || [];
                const frontIdx = headers.findIndex(h => h && h.toString().toLowerCase().includes('frente'));
                const backIdx = headers.findIndex(h => h && h.toString().toLowerCase().includes('dorso'));

                if (frontIdx === -1 || backIdx === -1) {
                    window.uiManager?.showToast('El Excel debe contener las columnas "Frente" y "Dorso".', 'error');
                    input.value = '';
                    return;
                }

                for (let i = 1; i < rows.length; i++) {
                    const front = rows[i][frontIdx]?.toString().trim();
                    const back = rows[i][backIdx]?.toString().trim();
                    if (front && back) {
                        if (front.length > 1000 || back.length > 1000) {
                            window.uiManager?.showToast(`Fila ${i + 1} ignorada: máximo 1000 caracteres permitidos.`, 'warning');
                            continue;
                        }
                        newCards.push({ front, back });
                    }
                }

                if (newCards.length > 100) {
                    window.uiManager?.showToast(`Máximo 100 tarjetas por carga (detectadas: ${newCards.length}).`, 'warning');
                    input.value = '';
                    return;
                }

                if (newCards.length === 0) {
                    window.uiManager?.showToast('No se detectaron tarjetas válidas en el archivo.', 'warning');
                    input.value = '';
                    return;
                }

                this._pendingBulkCards = newCards;

                const preview = document.getElementById('bulk-upload-preview');
                const text = document.getElementById('bulk-count-text');
                const fileLabel = document.getElementById('bulk-file-label');
                if (fileLabel) fileLabel.textContent = file.name;
                if (preview && text) {
                    text.textContent = `${newCards.length} tarjetas detectadas listas para guardar.`;
                    preview.style.display = 'block';
                }
            } catch (err) {
                console.error('[RepasoManager.handleBulkFlashcardUpload] Error:', err);
                window.uiManager?.showToast('Error al leer el archivo Excel.', 'error');
            }
        };
        reader.readAsArrayBuffer(file);
    }

    async _saveBulkCards(deckId) {
        const submitBtn = document.querySelector('#card-form button[type="submit"]');
        const originalText = submitBtn ? submitBtn.innerHTML : '';

        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.innerHTML = '<i class="fas fa-circle-notch fa-spin" aria-hidden="true"></i> Subiendo mazo...';
        }

        try {
            const res = await window.uiManager.safeFetch(`${window.AppConfig.API_URL}/api/decks/${deckId}/cards/batch`, {
                method: 'POST',
                isRetryable: true,
                body: JSON.stringify({ cards: this._pendingBulkCards })
            });

            if (res.ok) {
                this.invalidateCache();
                this._pendingBulkCards = [];
                this.closeCardModal();
                this.activeDeckTab = 'cards';
                this._activeDeckTabDeckId = deckId;
                this.loadFolder(deckId, false);
                window.uiManager?.showToast('¡Carga masiva completada con éxito!', 'success');
            } else {
                const data = await res.json().catch(() => ({}));
                window.uiManager?.showToast(`Error en carga masiva: ${data.error || 'Fallo desconocido'}`, 'error');
            }
        } catch (err) {
            console.error('[RepasoManager._saveBulkCards] Error:', err);
            window.uiManager?.showToast('Error de red en la carga masiva.', 'error');
        } finally {
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.innerHTML = originalText;
            }
        }
    }

    // --- Delete Deck & Card ---

    confirmDeleteDeck(deckId, deckName) {
        this._openDeleteModal({
            heading: 'Eliminar Mazo',
            targetName: deckName,
            hint: 'Esta acción eliminará todas las tarjetas y sub-mazos contenidos y no se puede deshacer.',
            onConfirm: () => this.deleteDeck(deckId)
        });
    }

    async deleteDeck(deckId) {
        try {
            const res = await window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/decks/${deckId}`, {
                method: 'DELETE'
            });

            if (res.ok) {
                this.invalidateCache();
                await this.explorer.loadTree();

                if (this.currentDeck && String(this.currentDeck.id) === String(deckId)) {
                    this.loadDashboard();
                } else if (this.currentDeck) {
                    this.loadFolder(this.currentDeck.id, false);
                } else {
                    this.loadDashboard();
                }
            } else {
                window.uiManager?.showToast('No se pudo eliminar el mazo.', 'error');
            }
        } catch (err) {
            console.error('[RepasoManager.deleteDeck] Error:', err);
        }
    }

    confirmDeleteCard(cardId, frontContent = '') {
        const preview = frontContent.length > 48 ? `${frontContent.substring(0, 48)}…` : frontContent;
        this._openDeleteModal({
            heading: 'Eliminar Tarjeta',
            targetName: preview || 'Tarjeta seleccionada',
            hint: 'Esta tarjeta y su progreso de repaso SM-2 se eliminarán permanentemente.',
            onConfirm: () => this.deleteCard(cardId)
        });
    }

    async deleteCard(cardId) {
        try {
            const res = await window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/cards/${cardId}`, {
                method: 'DELETE'
            });
            if (res.ok) {
                if (this.currentDeck) {
                    this.invalidateCache();
                    this.loadFolder(this.currentDeck.id, false);
                }
            } else {
                window.uiManager?.showToast('No se pudo eliminar la tarjeta.', 'error');
            }
        } catch (err) {
            console.error('[RepasoManager.deleteCard] Error:', err);
        }
    }

    startStudyDemo(deckId) {
        if (localStorage.getItem('hasCompletedDemo') === 'true') {
            window.uiManager?.showAuthPromptModal();
            return;
        }
        window.uiManager?.showToast('Iniciando modo demostración...', 'info');
        window.location.href = `flashcards?deckId=${deckId}&demo=true`;
    }

    closePreviewModal() {
        const modal = document.getElementById('preview-deck-modal');
        if (modal) {
            modal.classList.remove('active');
            if (window.uiManager && typeof window.uiManager.popModalState === 'function') {
                window.uiManager.popModalState('preview-deck-modal');
            }
        }
    }
}

const _isRepasoJestEnv = typeof process !== 'undefined' && process.env && Boolean(process.env.JEST_WORKER_ID);
if (typeof document !== 'undefined' && !_isRepasoJestEnv) {
    document.addEventListener('DOMContentLoaded', () => {
        window.repasoManager = new RepasoManager();
        window.repasoManager.init();
    });
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { RepasoManager };
}
