/**
 * DeckExplorer
 * Handles the sidebar tree navigation, collapsible hierarchy, and deck creation modal.
 */
class DeckExplorer {
    constructor(manager) {
        this.manager = manager;
        this.treeContainer = document.getElementById('deck-tree');
        this.expandedNodes = this._loadExpandedState();
        this.activeNodeId = null;
        this.api = `${window.AppConfig.API_URL}/api/decks`;
        this.flatTree = [];
    }

    get token() {
        return localStorage.getItem('authToken');
    }

    _loadExpandedState() {
        try {
            const saved = localStorage.getItem('repaso_explorer_expanded');
            return saved ? new Set(JSON.parse(saved)) : new Set();
        } catch (_) {
            return new Set();
        }
    }

    _saveExpandedState() {
        try {
            localStorage.setItem('repaso_explorer_expanded', JSON.stringify([...this.expandedNodes]));
            if (this.treeContainer) {
                localStorage.setItem('repaso_explorer_scroll', String(this.treeContainer.scrollTop));
            }
        } catch (_) {
            // Storage quota / private mode fallback
        }
    }

    async init() {
        if (this.treeContainer && !this.treeContainer.dataset.scrollBound) {
            this.treeContainer.dataset.scrollBound = 'true';
            this.treeContainer.addEventListener('scroll', () => {
                try {
                    localStorage.setItem('repaso_explorer_scroll', String(this.treeContainer.scrollTop));
                } catch (_) {}
            });
        }

        this.restoreCollapseState();

        if (typeof window !== 'undefined' && !this._resizeBound) {
            this._resizeBound = true;
            window.addEventListener('resize', () => {
                const sidebar = document.getElementById('explorer-sidebar');
                const isCollapsed = sidebar ? sidebar.classList.contains('is-collapsed') : false;
                this.updateToggleIcon(isCollapsed);
            });
        }

        await this.loadTree();
    }

    toggleCollapseSidebar() {
        const sidebar = document.getElementById('explorer-sidebar');
        const container = document.querySelector('.explorer-container');
        if (!sidebar || !container) return;

        const isCollapsed = sidebar.classList.toggle('is-collapsed');
        container.classList.toggle('sidebar-collapsed', isCollapsed);

        try {
            localStorage.setItem('repaso_sidebar_collapsed', isCollapsed ? 'true' : 'false');
        } catch (_) {}
        this.updateToggleIcon(isCollapsed);
    }

    updateToggleIcon(isCollapsed) {
        const btn = document.getElementById('btn-toggle-explorer');
        if (!btn) return;
        const icon = btn.querySelector('i');
        if (!icon) return;

        const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
        if (isCollapsed) {
            icon.className = isMobile ? 'fas fa-chevron-down' : 'fas fa-chevron-right';
            btn.setAttribute('title', 'Desplegar Explorador');
            btn.setAttribute('aria-label', 'Desplegar Explorador');
        } else {
            icon.className = isMobile ? 'fas fa-chevron-up' : 'fas fa-chevron-left';
            btn.setAttribute('title', 'Contraer Explorador');
            btn.setAttribute('aria-label', 'Contraer Explorador');
        }
    }

    restoreCollapseState() {
        let saved = null;
        try {
            saved = localStorage.getItem('repaso_sidebar_collapsed');
        } catch (_) {}

        if (saved === 'true') {
            const sidebar = document.getElementById('explorer-sidebar');
            const container = document.querySelector('.explorer-container');
            if (sidebar && container) {
                sidebar.classList.add('is-collapsed');
                container.classList.add('sidebar-collapsed');
                this.updateToggleIcon(true);
            }
        }
    }

    async loadTree() {
        if (!this.treeContainer) return;

        try {
            const res = await window.NetworkService.fetch(`${this.api}/tree`);
            const data = await res.json();
            this.flatTree = (data.decks || []).filter(d => d.type !== 'SYSTEM');

            this.renderTree();

            let savedScroll = null;
            try {
                savedScroll = localStorage.getItem('repaso_explorer_scroll');
            } catch (_) {}

            if (savedScroll && this.treeContainer) {
                setTimeout(() => {
                    if (this.treeContainer) {
                        this.treeContainer.scrollTop = parseInt(savedScroll, 10) || 0;
                    }
                }, 100);
            }
        } catch (e) {
            console.error('[DeckExplorer.loadTree] Error:', e);
            this.treeContainer.innerHTML = `
                <div class="explorer-error-state">
                    <p>No se pudo cargar el explorador.</p>
                    <button type="button" onclick="window.repasoManager?.explorer?.loadTree()" class="btn-premium btn-premium-secondary explorer-retry-btn">
                        <i class="fas fa-sync-alt" aria-hidden="true"></i> Reintentar
                    </button>
                </div>
            `;
        }
    }

    getClonedSourceIds() {
        const ids = new Set();
        for (const deck of this.flatTree) {
            const sourceId = deck?.cloned_from_id || deck?.source_deck_id;
            if (sourceId) ids.add(String(sourceId));
        }
        return ids;
    }

    async fetchDecks(parentId = null) {
        return await this.manager.fetchDecksShared(parentId);
    }

    renderTree() {
        if (!this.treeContainer) return;
        this.treeContainer.innerHTML = '';
        const fragment = document.createDocumentFragment();

        // Primary root navigation items
        fragment.appendChild(this.createTreeItem({ id: 'ROOT', name: 'Mis Mazos', icon: 'fas fa-layer-group' }, 0, true));
        fragment.appendChild(this.createTreeItem({ id: 'COMMUNITY', name: 'Comunidad', icon: 'fas fa-globe' }, 0, true));

        // Personal deck tree
        const roots = this.flatTree.filter(d => !d.parent_id);
        if (roots.length > 0) {
            const divider = document.createElement('div');
            divider.className = 'explorer-tree-section';
            divider.textContent = 'Tus mazos';
            fragment.appendChild(divider);

            roots.forEach(deck => {
                fragment.appendChild(this.renderNodeRecursive(deck, 0));
            });
        }

        this.treeContainer.appendChild(fragment);
    }

    _getChildDecks(parentId) {
        return this.flatTree.filter(d => String(d.parent_id || '') === String(parentId));
    }

    createTreeItem(deck, level, isRootLink = false, isExpanded = false, hasChildren = false) {
        const container = document.createElement('div');
        container.className = 'tree-node';
        container.dataset.id = deck.id;
        container.setAttribute('role', 'treeitem');
        if (hasChildren) {
            container.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
        }

        const paddingLeft = 0.55 + (level * 0.72);
        const content = document.createElement('div');
        content.className = `tree-content ${isRootLink ? 'tree-content--nav' : ''} ${this.activeNodeId === deck.id ? 'active' : ''}`.trim();
        content.style.paddingLeft = `${paddingLeft}rem`;
        content.setAttribute('title', deck.name || 'Mazo sin nombre');

        // Expand/collapse toggle (only interactive when the deck actually has children)
        const toggle = document.createElement('span');
        toggle.className = `tree-toggle ${hasChildren ? 'has-children' : 'is-leaf'}`;
        if (hasChildren && !isRootLink) {
            toggle.innerHTML = isExpanded
                ? '<i class="fas fa-chevron-down" aria-hidden="true"></i>'
                : '<i class="fas fa-chevron-right" aria-hidden="true"></i>';
            toggle.onclick = (e) => {
                e.stopPropagation();
                this.toggleNode(deck.id);
            };
        }

        // Icon + Label
        const label = document.createElement('span');
        label.className = 'tree-label';

        const displayIcon = (typeof RepasoManager !== 'undefined' && RepasoManager.renderWhiteIcon)
            ? RepasoManager.renderWhiteIcon(deck.icon, 'fas fa-folder')
            : `<i class="${deck.icon || 'fas fa-folder'}" aria-hidden="true"></i>`;

        const iconWrapper = document.createElement('span');
        iconWrapper.className = 'tree-icon-wrapper';
        iconWrapper.innerHTML = displayIcon;

        const textLabel = document.createElement('span');
        textLabel.className = 'tree-text-label';
        textLabel.textContent = String(deck.name || 'Mazo sin nombre');
        label.append(iconWrapper, textLabel);

        content.onclick = () => {
            this.setActive(deck.id);
            if (isRootLink) {
                if (deck.id === 'COMMUNITY') {
                    this.manager.loadCommunity();
                } else {
                    this.manager.loadDashboard();
                }
            } else {
                this.manager.loadFolder(deck.id);
            }
        };

        content.appendChild(toggle);
        content.appendChild(label);

        if (this.token && !isRootLink && deck.type !== 'SYSTEM') {
            const addBtn = document.createElement('button');
            addBtn.type = 'button';
            addBtn.className = 'tree-add-btn';
            addBtn.innerHTML = '<i class="fas fa-plus" aria-hidden="true"></i>';
            addBtn.title = 'Añadir sub-mazo';
            addBtn.setAttribute('aria-label', `Añadir sub-mazo en ${deck.name || 'mazo'}`);
            addBtn.onclick = (e) => {
                e.stopPropagation();
                DeckExplorer.openCreateModal(deck.id);
            };
            content.appendChild(addBtn);
        }

        container.appendChild(content);
        return container;
    }

    renderNodeRecursive(deck, level) {
        const kids = this._getChildDecks(deck.id);
        const hasChildren = kids.length > 0;
        const isExpanded = hasChildren && this.expandedNodes.has(deck.id);
        const container = this.createTreeItem(deck, level, false, isExpanded, hasChildren);

        if (isExpanded) {
            const childrenContainer = document.createElement('div');
            childrenContainer.className = 'tree-children';
            childrenContainer.setAttribute('role', 'group');

            kids.forEach(child => {
                childrenContainer.appendChild(this.renderNodeRecursive(child, level + 1));
            });

            container.appendChild(childrenContainer);
        }

        return container;
    }

    toggleNode(deckId) {
        const kids = this._getChildDecks(deckId);
        if (kids.length === 0) {
            this.expandedNodes.delete(deckId);
            return;
        }

        if (this.expandedNodes.has(deckId)) {
            this.expandedNodes.delete(deckId);
        } else {
            this.expandedNodes.add(deckId);
        }
        this._saveExpandedState();

        const currentScroll = this.treeContainer ? this.treeContainer.scrollTop : 0;
        this.renderTree();
        if (this.treeContainer) {
            this.treeContainer.scrollTop = currentScroll;
        }
    }

    setActive(id) {
        if (this.activeNodeId) {
            const prev = document.querySelector(`.tree-node[data-id="${this.activeNodeId}"] > .tree-content`);
            if (prev) prev.classList.remove('active');
        }

        this.activeNodeId = id;
        const curr = document.querySelector(`.tree-node[data-id="${id}"] > .tree-content`);
        if (curr) curr.classList.add('active');
    }

    // --- Icon Picker & Create Deck Modal ---
    static ICON_OPTIONS = [
        { fa: 'fas fa-layer-group', color: '#60a5fa', label: 'Capas' },
        { fa: 'fas fa-folder', color: '#fbbf24', label: 'Carpeta' },
        { fa: 'fas fa-book-open', color: '#2dd4bf', label: 'Libro' },
        { fa: 'fas fa-brain', color: '#f472b6', label: 'Cerebro' },
        { fa: 'fas fa-stethoscope', color: '#22d3ee', label: 'Medicina' },
        { fa: 'fas fa-lightbulb', color: '#fbbf24', label: 'Idea' },
        { fa: 'fas fa-graduation-cap', color: '#818cf8', label: 'Estudio' },
        { fa: 'fas fa-microscope', color: '#c084fc', label: 'Ciencia' },
        { fa: 'fas fa-laptop-code', color: '#38bdf8', label: 'Tecnología' },
        { fa: 'fas fa-code', color: '#a855f7', label: 'Código' },
        { fa: 'fas fa-pills', color: '#f87171', label: 'Farmacia' },
        { fa: 'fas fa-heartbeat', color: '#f87171', label: 'Cardio' },
        { fa: 'fas fa-dna', color: '#34d399', label: 'Genética' },
        { fa: 'fas fa-star', color: '#fbbf24', label: 'Favorito' },
        { fa: 'fas fa-pen-alt', color: '#94a3b8', label: 'Escritura' },
        { fa: 'fas fa-language', color: '#a78bfa', label: 'Idiomas' }
    ];

    static renderIconPicker(selectedIcon = 'fas fa-layer-group') {
        const iconInput = document.getElementById('new-deck-icon');
        const grid = document.getElementById('icon-picker-grid');
        if (!grid || !iconInput) return;

        iconInput.value = selectedIcon;
        grid.innerHTML = '';

        DeckExplorer.ICON_OPTIONS.forEach(opt => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.title = opt.label;
            btn.setAttribute('aria-label', opt.label);
            btn.dataset.icon = opt.fa;
            btn.className = `icon-picker-option ${opt.fa === iconInput.value ? 'is-selected' : ''}`.trim();
            btn.style.setProperty('--icon-accent', opt.color);
            btn.innerHTML = `<i class="${opt.fa}" aria-hidden="true"></i>`;

            btn.onclick = () => {
                iconInput.value = opt.fa;
                grid.querySelectorAll('.icon-picker-option').forEach(b => {
                    b.classList.toggle('is-selected', b.dataset.icon === opt.fa);
                });
            };
            grid.appendChild(btn);
        });
    }

    static openCreateModal(parentId = null) {
        if (window.uiManager && !window.uiManager.validateFreemiumAction(null, 'flashcards')) return;

        const form = document.getElementById('create-deck-form');
        if (form) form.reset();

        const idInput = document.getElementById('new-deck-id');
        if (idInput) idInput.value = '';
        const titleEl = document.getElementById('modal-deck-title');
        if (titleEl) titleEl.textContent = parentId ? 'Crear Sub-mazo' : 'Crear Nuevo Mazo';
        const parentInput = document.getElementById('new-deck-parent');
        if (parentInput) parentInput.value = parentId || '';
        const nameInput = document.getElementById('new-deck-name');
        if (nameInput) nameInput.value = '';
        const submitBtn = document.getElementById('btn-save-deck');
        if (submitBtn) submitBtn.textContent = 'Crear';

        DeckExplorer.renderIconPicker('fas fa-layer-group');

        const modal = document.getElementById('create-deck-modal');
        if (modal) modal.classList.add('active');
        if (window.uiManager && typeof window.uiManager.pushModalState === 'function') {
            window.uiManager.pushModalState('create-deck-modal');
        }
    }

    static closeCreateModal() {
        const modal = document.getElementById('create-deck-modal');
        if (modal) modal.classList.remove('active');
        if (window.uiManager && typeof window.uiManager.popModalState === 'function') {
            window.uiManager.popModalState('create-deck-modal');
        }
    }
}

if (typeof window !== 'undefined') {
    window.DeckExplorer = DeckExplorer;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { DeckExplorer };
}
