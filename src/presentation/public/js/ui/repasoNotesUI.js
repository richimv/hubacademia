/**
 * repasoNotesUI.js
 * Controlador modular de Mis Notas de Estudio (/notas).
 * Consume LibraryService (/api/library/my-library y /api/library/notes) respetando la arquitectura de 4 capas.
 */
const NOTE_SOURCE_META = {
    chat: { label: 'Tutor IA', modalTitle: 'Nota de Tutor IA', defaultColor: '#2563eb' },
    quiz: { label: 'Simulador', modalTitle: 'Nota de Simulador', defaultColor: '#2563eb' },
    flashcard: { label: 'Flashcards', modalTitle: 'Nota de Flashcards', defaultColor: '#0d9488' },
    manual: { label: 'Manual', modalTitle: 'Nota de Estudio', defaultColor: '#64748b' }
};

const NOTE_COLOR_OPTIONS = [
    { hex: '#2563eb', label: 'Azul' },
    { hex: '#0d9488', label: 'Verde azulado' },
    { hex: '#10b981', label: 'Esmeralda' },
    { hex: '#64748b', label: 'Neutro' },
    { hex: '#f43f5e', label: 'Rosa' },
    { hex: '#f59e0b', label: 'Ámbar' }
];

class RepasoNotesUI {
    constructor() {
        this.service = window.libraryService;
        this.editingNoteId = null;
        this.activeSourceFilter = 'all';
        this._hasLoadedOnce = false;
        this._initialized = false;
        this._previousFocus = null;
    }

    /**
     * Cambia el filtro de origen activo (all, quiz, flashcard, chat, manual) y actualiza el tablero.
     * @param {string} source
     */
    setSourceFilter(source = 'all') {
        const allowed = new Set(['all', 'quiz', 'flashcard', 'chat', 'manual']);
        this.activeSourceFilter = allowed.has(source) ? source : 'all';
        document.querySelectorAll('.notes-source-pill').forEach((btn) => {
            const isActive = btn.dataset.sourceFilter === this.activeSourceFilter;
            btn.classList.toggle('active', isActive);
            btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
        });
        this.filterAndSortNotes();
    }

    async init() {
        if (this._initialized) return;
        this._initialized = true;

        this._renderNoteModal();
        this._bindEvents();

        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
            window.addEventListener('library:state-changed', () => {
                const notesView = document.getElementById('notes-view');
                if (notesView && notesView.style?.display !== 'none') {
                    this.filterAndSortNotes();
                }
            });
        }
    }

    _bindEvents() {
        if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;

        document.addEventListener('click', (e) => {
            const noteActionEl = e.target?.closest?.('[data-note-action]');
            if (!noteActionEl) return;

            const notesView = document.getElementById('notes-view');
            if (!notesView || !notesView.contains(noteActionEl)) return;

            e.stopPropagation();
            const noteId = noteActionEl.dataset.noteId;
            if (!noteId) return;

            const action = noteActionEl.dataset.noteAction;
            if (action === 'delete') {
                this.deleteNote(noteId);
            } else if (action === 'edit') {
                this.openNoteEditor(noteId, { startInEditor: true });
            } else {
                this.openNoteEditor(noteId);
            }
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                const overlay = document.getElementById('note-modal-overlay');
                const confirmation = document.getElementById('confirmation-modal');
                const isConfirmOpen = Boolean(confirmation?.classList?.contains('active'));
                const isNoteOpen = Boolean(
                    overlay?.classList?.contains('open') || overlay?.classList?.contains('active')
                );
                if (isNoteOpen && !isConfirmOpen) {
                    e.preventDefault();
                    this.closeNoteModal();
                }
                return;
            }

            if ((e.key === 'Enter' || e.key === ' ') && e.target?.classList?.contains('note-card')) {
                const noteId = e.target.dataset?.noteId;
                if (noteId) {
                    e.preventDefault();
                    this.openNoteEditor(noteId);
                }
            }
        });
    }

    async renderNotesBoard() {
        const container = document.getElementById('notes-view');
        if (!container) return;

        await this.init();

        const isAuthenticated = typeof localStorage !== 'undefined' && !!localStorage.getItem('authToken');
        if (!isAuthenticated) {
            container.innerHTML = `
                <div class="repaso-dashboard-header">
                    <div class="repaso-header-top-row">
                        <h1 class="repaso-header-title">Mis Notas de Estudio</h1>
                    </div>
                    <p class="repaso-header-subtitle">Centraliza tus apuntes personales y las explicaciones guardadas desde el Tutor IA.</p>
                </div>
                <div class="notes-guest-empty">
                    <h3>Inicia sesión para gestionar tus notas</h3>
                    <p>Tus apuntes manuales y las respuestas guardadas durante tus simulacros y sesiones de flashcards se sincronizan aquí.</p>
                    <button type="button" class="btn-action btn-primary" onclick="window.uiManager?.showAuthPromptModal()">
                        Iniciar sesión
                    </button>
                </div>
            `;
            return;
        }

        if (!this._hasLoadedOnce && this.service && typeof this.service.loadFullLibrary === 'function') {
            container.innerHTML = `
                <div class="repaso-dashboard-header">
                    <div class="repaso-header-top-row">
                        <h1 class="repaso-header-title">Mis Notas de Estudio</h1>
                    </div>
                    <p class="repaso-header-subtitle">Cargando tus apuntes sincronizados...</p>
                </div>
            `;
            try {
                await this.service.loadFullLibrary();
                this._hasLoadedOnce = true;
            } catch (error) {
                console.error('[RepasoNotesUI] Error cargando notas:', error);
                if (window.uiManager?.showToast) {
                    window.uiManager.showToast('No se pudieron cargar tus notas. Intenta nuevamente.', 'error');
                }
            }
        }

        if (!document.getElementById('notes-list-container')) {
            container.innerHTML = `
                <div class="repaso-dashboard-header">
                    <div class="repaso-header-top-row">
                        <h1 class="repaso-header-title">Mis Notas de Estudio</h1>
                    </div>
                    <p class="repaso-header-subtitle">Centraliza tus apuntes personales y las explicaciones guardadas desde el Tutor IA.</p>
                </div>
                <div id="notes-toolbar" class="notes-toolbar">
                    <div class="notes-search-wrapper">
                        <i class="fas fa-search search-icon" aria-hidden="true"></i>
                        <input type="text" id="notes-search-input" placeholder="Buscar por título o contenido..." aria-label="Buscar en Mis Notas" oninput="window.repasoNotesUI.filterAndSortNotes()">
                    </div>
                    <div class="notes-sort-wrapper">
                        <label for="notes-sort-select">Ordenar:</label>
                        <select id="notes-sort-select" onchange="window.repasoNotesUI.filterAndSortNotes()">
                            <option value="recent">Recientes</option>
                            <option value="oldest">Más antiguas</option>
                            <option value="title">Título (A-Z)</option>
                        </select>
                    </div>
                </div>
                <div class="notes-source-filters" role="group" aria-label="Filtrar notas por origen">
                    <button type="button" class="notes-source-pill ${this.activeSourceFilter === 'all' ? 'active' : ''}" data-source-filter="all" aria-pressed="${this.activeSourceFilter === 'all'}" onclick="window.repasoNotesUI.setSourceFilter('all')">Todas</button>
                    <button type="button" class="notes-source-pill ${this.activeSourceFilter === 'quiz' ? 'active' : ''}" data-source-filter="quiz" aria-pressed="${this.activeSourceFilter === 'quiz'}" onclick="window.repasoNotesUI.setSourceFilter('quiz')">Simulador</button>
                    <button type="button" class="notes-source-pill ${this.activeSourceFilter === 'flashcard' ? 'active' : ''}" data-source-filter="flashcard" aria-pressed="${this.activeSourceFilter === 'flashcard'}" onclick="window.repasoNotesUI.setSourceFilter('flashcard')">Flashcards</button>
                    <button type="button" class="notes-source-pill ${this.activeSourceFilter === 'chat' ? 'active' : ''}" data-source-filter="chat" aria-pressed="${this.activeSourceFilter === 'chat'}" onclick="window.repasoNotesUI.setSourceFilter('chat')">Tutor IA</button>
                    <button type="button" class="notes-source-pill ${this.activeSourceFilter === 'manual' ? 'active' : ''}" data-source-filter="manual" aria-pressed="${this.activeSourceFilter === 'manual'}" onclick="window.repasoNotesUI.setSourceFilter('manual')">Manuales</button>
                </div>
                <div id="notes-list-container" class="notes-grid"></div>
            `;
        }

        this.filterAndSortNotes();
    }

    filterAndSortNotes() {
        const container = document.getElementById('notes-list-container');
        if (!container || !this.service) return;

        const data = this.service.getLibraryData() || {};
        let notes = [...(data.notes || [])];

        if (this.activeSourceFilter && this.activeSourceFilter !== 'all') {
            notes = notes.filter((note) => {
                const source = note.source_type || 'manual';
                if (this.activeSourceFilter === 'manual') {
                    return source === 'manual' || !note.source_type;
                }
                return source === this.activeSourceFilter;
            });
        }

        const searchInput = document.getElementById('notes-search-input');
        if (searchInput) {
            const query = searchInput.value.toLowerCase().trim();
            if (query) {
                notes = notes.filter((note) =>
                    (note.title || '').toLowerCase().includes(query) ||
                    (note.content || '').toLowerCase().includes(query)
                );
            }
        }

        const sortSelect = document.getElementById('notes-sort-select');
        const sortBy = sortSelect ? sortSelect.value : 'recent';

        notes.sort((a, b) => {
            if (sortBy === 'recent') {
                return new Date(b.created_at || b.updated_at || 0) - new Date(a.created_at || a.updated_at || 0);
            }
            if (sortBy === 'oldest') {
                return new Date(a.created_at || a.updated_at || 0) - new Date(b.created_at || b.updated_at || 0);
            }
            if (sortBy === 'title') {
                return (a.title || '').localeCompare(b.title || '');
            }
            return 0;
        });

        let html = `
            <button type="button" class="library-add-note-btn" onclick="window.repasoNotesUI.openNoteModal()">
                <div class="add-icon-circle"><i class="fas fa-plus" aria-hidden="true"></i></div>
                <span class="add-note-label">Nueva Nota</span>
                <span class="add-note-sub">Crear apunte de estudio</span>
            </button>
        `;

        if (notes.length === 0) {
            const hasSearch = searchInput && searchInput.value.trim().length > 0;
            html += `
                <div class="notes-empty-inline">
                    <h4>${hasSearch ? 'Sin coincidencias para tu búsqueda' : 'Aún no tienes notas registradas'}</h4>
                    <p>${hasSearch ? 'Prueba con otro término o limpia el buscador.' : 'Crea apuntes con "Nueva Nota" o guarda explicaciones del Tutor IA durante tus simulacros y repasos.'}</p>
                </div>
            `;
        } else {
            html += notes.map((note) => this._createNoteItemHTML(note)).join('');
        }

        container.innerHTML = html;
    }

    _createNoteItemHTML(note) {
        const preview = (note.content || '').substring(0, 140).replace(/[*#>\-\[\]`]/g, '').trim();
        const sourceMeta = this._getSourceMeta(note.source_type);
        const dateStr = this._formatNoteDate(note.created_at || note.updated_at, false);
        const color = this._resolveNoteColor(note);
        const noteId = this._escape(note.id);
        const safeTitle = this._escape(note.title || 'Sin título');

        return `
            <article class="note-card" tabindex="0" data-note-id="${noteId}" data-note-action="view" style="--note-color: ${color};" aria-label="Abrir nota: ${safeTitle}">
                <div class="note-card-heading">
                    <h4 class="note-card-title">${safeTitle}</h4>
                    <div class="note-card-actions">
                        <button type="button" class="note-card-action-btn edit" data-note-id="${noteId}" data-note-action="edit" title="Editar nota" aria-label="Editar nota">
                            <i class="fas fa-pen" aria-hidden="true"></i>
                        </button>
                        <button type="button" class="note-card-action-btn delete" data-note-id="${noteId}" data-note-action="delete" title="Eliminar nota" aria-label="Eliminar nota">
                            <i class="fas fa-trash" aria-hidden="true"></i>
                        </button>
                    </div>
                </div>
                <p class="note-card-preview">${this._escape(preview || 'Sin contenido...')}${note.content && note.content.length > 140 ? '...' : ''}</p>
                <div class="note-card-footer">
                    <span class="note-card-badge">${sourceMeta.label}</span>
                    <span class="note-card-date">${dateStr}</span>
                </div>
            </article>
        `;
    }

    _escape(value) {
        if (typeof window !== 'undefined' && typeof window.escapeHtml === 'function') {
            return window.escapeHtml(value);
        }
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    _getSourceMeta(sourceType) {
        return NOTE_SOURCE_META[sourceType] || NOTE_SOURCE_META.manual;
    }

    _safeNoteColor(value) {
        return /^#[0-9a-f]{6}$/i.test(String(value || '')) ? value : '#64748b';
    }

    _resolveNoteColor(note) {
        if (note && /^#[0-9a-f]{6}$/i.test(String(note.color || ''))) {
            return note.color;
        }
        return this._getSourceMeta(note?.source_type).defaultColor;
    }

    _formatNoteDate(dateValue, longFormat = false) {
        if (!dateValue) return '';
        try {
            const parsed = new Date(dateValue);
            if (Number.isNaN(parsed.getTime())) return '';
            const opts = longFormat
                ? { day: 'numeric', month: 'short', year: 'numeric' }
                : { day: 'numeric', month: 'short' };
            return parsed.toLocaleDateString('es-PE', opts);
        } catch (_) {
            return '';
        }
    }

    _estimateReadMinutes(content) {
        if (!content || typeof content !== 'string') return 0;
        const plain = content.replace(/[#>*`_\-\[\]()]/g, ' ').trim();
        if (!plain) return 0;
        const words = plain.split(/\s+/).filter(Boolean).length;
        return Math.max(1, Math.ceil(words / 200));
    }

    _setModalAccent(color) {
        const dot = document.getElementById('note-modal-color-dot');
        if (!dot || !dot.style) return;
        const safe = this._safeNoteColor(color);
        if (typeof dot.style.setProperty === 'function') {
            dot.style.setProperty('--note-modal-accent', safe);
        } else {
            dot.style.background = safe;
        }
    }

    _renderNoteModal() {
        if (document.querySelector('.note-modal-overlay')) return;

        const modal = document.createElement('div');
        modal.className = 'modal-overlay note-modal-overlay';
        modal.id = 'note-modal-overlay';
        if (typeof modal.setAttribute === 'function') {
            modal.setAttribute('role', 'dialog');
            modal.setAttribute('aria-modal', 'true');
            modal.setAttribute('aria-labelledby', 'note-modal-header-text');
        }
        modal.innerHTML = `
            <div class="modal-content note-modal">
                <div class="modal-header note-modal-header">
                    <div class="note-modal-header-meta">
                        <span class="note-modal-color-dot" id="note-modal-color-dot" aria-hidden="true"></span>
                        <h2 id="note-modal-header-text">Ver Nota</h2>
                    </div>
                    <button type="button" class="modal-close-btn note-modal-close" id="note-modal-close" onclick="window.repasoNotesUI.closeNoteModal()" aria-label="Cerrar nota">&times;</button>
                </div>

                <div class="modal-body note-modal-body note-modal-viewer" id="note-modal-viewer"></div>

                <div class="modal-body note-modal-body note-modal-editor" id="note-modal-editor">
                    <input type="text" id="note-editor-title" class="note-editor-title form-input" placeholder="Título de la nota" aria-label="Título de la nota">
                    <div class="note-editor-toolbar" role="toolbar" aria-label="Formato y color de la nota">
                        <div class="note-toolbar-group">
                            <button type="button" class="note-toolbar-btn" onclick="window.repasoNotesUI.insertFormat('**', '**')" title="Negrita" aria-label="Negrita"><i class="fas fa-bold" aria-hidden="true"></i></button>
                            <button type="button" class="note-toolbar-btn" onclick="window.repasoNotesUI.insertFormat('*', '*')" title="Cursiva" aria-label="Cursiva"><i class="fas fa-italic" aria-hidden="true"></i></button>
                            <button type="button" class="note-toolbar-btn" onclick="window.repasoNotesUI.insertFormat('### ', '')" title="Subtítulo" aria-label="Subtítulo"><i class="fas fa-heading" aria-hidden="true"></i></button>
                            <button type="button" class="note-toolbar-btn" onclick="window.repasoNotesUI.insertFormat('- ', '')" title="Lista" aria-label="Lista"><i class="fas fa-list-ul" aria-hidden="true"></i></button>
                            <button type="button" class="note-toolbar-btn" onclick="window.repasoNotesUI.insertFormat('> ', '')" title="Cita" aria-label="Cita"><i class="fas fa-quote-left" aria-hidden="true"></i></button>
                            <button type="button" class="note-toolbar-btn" onclick="window.repasoNotesUI.insertFormat('\`', '\`')" title="Código" aria-label="Código"><i class="fas fa-code" aria-hidden="true"></i></button>
                        </div>
                        <div class="note-color-picker" id="note-color-picker" role="group" aria-label="Color de etiqueta">
                            <input type="hidden" id="note-editor-color" value="">
                        </div>
                    </div>
                    <textarea id="note-editor-textarea" class="note-editor-textarea form-input" placeholder="Escribe aquí tu nota..." aria-label="Contenido de la nota"></textarea>
                    <p class="note-editor-hint">Admite formato Markdown y fórmulas matemáticas con LaTeX ($...$).</p>
                </div>

                <div class="modal-footer note-modal-footer">
                    <div id="note-view-actions" class="note-modal-actions note-modal-actions--view">
                        <button type="button" class="btn-action btn-secondary-action note-delete-btn" id="note-modal-delete" onclick="window.repasoNotesUI.deleteNote(window.repasoNotesUI.editingNoteId)"><i class="fas fa-trash" aria-hidden="true"></i> Eliminar</button>
                        <div class="note-modal-actions-end">
                            <button type="button" class="btn-action btn-secondary-action" onclick="window.repasoNotesUI.closeNoteModal()">Cerrar</button>
                            <button type="button" class="btn-action btn-primary" onclick="window.repasoNotesUI.switchToEditor()"><i class="fas fa-pen" aria-hidden="true"></i> Editar</button>
                        </div>
                    </div>
                    <div id="note-edit-actions" class="note-modal-actions note-modal-actions--edit">
                        <button type="button" class="btn-action btn-secondary-action" id="note-modal-cancel" onclick="window.repasoNotesUI.switchToViewer()">Cancelar</button>
                        <button type="button" class="btn-action btn-primary" id="note-modal-save" onclick="window.repasoNotesUI.saveNote()"><i class="fas fa-save" aria-hidden="true"></i> Guardar</button>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        if (typeof modal.addEventListener === 'function') {
            modal.addEventListener('click', (e) => {
                if (e.target === modal) this.closeNoteModal();
            });
        }
    }

    openNoteModal(noteId = null) {
        this.openNoteEditor(noteId);
    }

    openNoteEditor(noteId = null, options = {}) {
        if (!noteId && typeof localStorage !== 'undefined' && !localStorage.getItem('authToken') && window.uiManager?.showAuthPromptModal) {
            window.uiManager.showAuthPromptModal();
            return;
        }

        this._previousFocus = typeof document !== 'undefined' ? document.activeElement || null : null;
        this.editingNoteId = noteId;

        const viewer = document.getElementById('note-modal-viewer');
        const headerText = document.getElementById('note-modal-header-text');
        const titleInput = document.getElementById('note-editor-title');
        const textareaInput = document.getElementById('note-editor-textarea');

        if (noteId) {
            const data = this.service ? this.service.getLibraryData() : { notes: [] };
            const note = (data.notes || []).find((n) => n.id == noteId);
            if (!note) return;

            const resolvedColor = this._resolveNoteColor(note);
            const sourceMeta = this._getSourceMeta(note.source_type);
            const dateStr = this._formatNoteDate(note.updated_at || note.created_at, true);
            const readMins = this._estimateReadMinutes(note.content);

            if (titleInput) titleInput.value = note.title || '';
            if (textareaInput) textareaInput.value = note.content || '';
            this._renderColorOptions(note.color || resolvedColor);
            this._setModalAccent(resolvedColor);

            if (viewer) {
                const metaParts = [
                    `<span class="note-meta-badge">${sourceMeta.label}</span>`,
                    dateStr ? `<span class="note-meta-item"><i class="far fa-calendar" aria-hidden="true"></i>${this._escape(dateStr)}</span>` : '',
                    readMins > 0 ? `<span class="note-meta-item"><i class="far fa-clock" aria-hidden="true"></i>${readMins} min de lectura</span>` : ''
                ].filter(Boolean).join('');

                viewer.innerHTML = `
                    <article class="note-article">
                        <header class="note-viewer-header">
                            <h3 class="note-viewer-title">${this._escape(note.title || 'Sin título')}</h3>
                            <div class="note-viewer-meta">${metaParts}</div>
                        </header>
                        <div class="markdown-content">${this._renderMarkdown(note.content)}</div>
                    </article>
                `;
                viewer.scrollTop = 0;
            }

            if (headerText) headerText.textContent = sourceMeta.modalTitle;

            if (options && options.startInEditor) {
                this.switchToEditor();
            } else {
                this.switchToViewer();
            }
        } else {
            if (titleInput) titleInput.value = '';
            if (textareaInput) textareaInput.value = '';
            this._renderColorOptions('#64748b');
            this._setModalAccent('#64748b');
            if (headerText) headerText.textContent = 'Nueva Nota';

            this.switchToEditor();
        }

        const overlay = document.getElementById('note-modal-overlay');
        if (overlay) overlay.classList.add('open', 'active');
        if (window.uiManager && typeof window.uiManager.pushModalState === 'function') {
            window.uiManager.pushModalState('note-modal-overlay');
        } else if (document.body && document.body.classList) {
            document.body.classList.add('modal-open');
        }

        const focusTarget = (!noteId || options?.startInEditor)
            ? titleInput
            : document.getElementById('note-modal-close');
        if (focusTarget && typeof focusTarget.focus === 'function') {
            focusTarget.focus();
        }
    }

    _renderColorOptions(selectedColor) {
        const picker = document.getElementById('note-color-picker');
        if (!picker || typeof document.createElement !== 'function') return;

        const normalizedSelected = this._safeNoteColor(selectedColor);
        picker.innerHTML = '';

        const colorInput = document.createElement('input');
        colorInput.type = 'hidden';
        colorInput.id = 'note-editor-color';
        colorInput.value = normalizedSelected;
        if (typeof picker.appendChild === 'function') {
            picker.appendChild(colorInput);
        }

        NOTE_COLOR_OPTIONS.forEach(({ hex, label }) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `note-color-swatch${hex === normalizedSelected ? ' is-selected' : ''}`;
            if (btn.style && typeof btn.style.setProperty === 'function') {
                btn.style.setProperty('--swatch-color', hex);
            } else if (btn.style) {
                btn.style.background = hex;
            }
            if (typeof btn.setAttribute === 'function') {
                btn.setAttribute('aria-label', `Color ${label}`);
                btn.setAttribute('aria-pressed', hex === normalizedSelected ? 'true' : 'false');
                btn.setAttribute('title', label);
            }
            btn.onclick = () => {
                colorInput.value = hex;
                this._setModalAccent(hex);
                Array.from(picker.children || []).forEach((child) => {
                    if (child.tagName === 'BUTTON') {
                        child.classList?.remove('is-selected');
                        child.setAttribute?.('aria-pressed', 'false');
                    }
                });
                btn.classList?.add('is-selected');
                btn.setAttribute?.('aria-pressed', 'true');
            };
            if (typeof picker.appendChild === 'function') {
                picker.appendChild(btn);
            }
        });
    }

    switchToEditor() {
        const viewer = document.getElementById('note-modal-viewer');
        const editor = document.getElementById('note-modal-editor');
        const viewActions = document.getElementById('note-view-actions');
        const editActions = document.getElementById('note-edit-actions');
        const headerText = document.getElementById('note-modal-header-text');

        if (viewer?.style) viewer.style.display = 'none';
        if (editor?.style) {
            editor.style.display = 'flex';
            editor.style.flexDirection = 'column';
        }
        if (viewActions?.style) viewActions.style.display = 'none';
        if (editActions?.style) editActions.style.display = 'flex';
        if (headerText) {
            headerText.textContent = this.editingNoteId ? 'Editar Nota' : 'Nueva Nota';
        }

        const titleInput = document.getElementById('note-editor-title');
        if (titleInput && typeof titleInput.focus === 'function') {
            titleInput.focus();
        }
    }

    switchToViewer() {
        if (!this.editingNoteId) {
            this.closeNoteModal();
            return;
        }
        const viewer = document.getElementById('note-modal-viewer');
        const editor = document.getElementById('note-modal-editor');
        const viewActions = document.getElementById('note-view-actions');
        const editActions = document.getElementById('note-edit-actions');
        const headerText = document.getElementById('note-modal-header-text');

        if (viewer?.style) viewer.style.display = 'block';
        if (editor?.style) editor.style.display = 'none';
        if (viewActions?.style) viewActions.style.display = 'flex';
        if (editActions?.style) editActions.style.display = 'none';

        if (headerText && this.service) {
            const data = this.service.getLibraryData() || {};
            const note = (data.notes || []).find((n) => n.id == this.editingNoteId);
            if (note) {
                headerText.textContent = this._getSourceMeta(note.source_type).modalTitle;
                this._setModalAccent(this._resolveNoteColor(note));
            }
        }
    }

    insertFormat(prefix, suffix) {
        const textarea = document.getElementById('note-editor-textarea');
        if (!textarea) return;
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        const text = textarea.value;
        const selected = text.substring(start, end);

        textarea.value = text.substring(0, start) + prefix + selected + suffix + text.substring(end);
        textarea.focus();
        textarea.setSelectionRange(start + prefix.length, end + prefix.length);
    }

    async saveNote() {
        const titleEl = document.getElementById('note-editor-title');
        const contentEl = document.getElementById('note-editor-textarea');
        const title = (titleEl ? titleEl.value.trim() : '') || 'Nota sin título';
        const content = contentEl ? contentEl.value.trim() : '';

        if (!content) {
            if (window.uiManager) window.uiManager.showToast('El contenido de la nota no puede estar vacío.');
            return;
        }

        const saveBtn = document.getElementById('note-modal-save');
        const cancelBtn = document.getElementById('note-modal-cancel');
        const originalHTML = saveBtn ? saveBtn.innerHTML : '';
        if (saveBtn) {
            saveBtn.disabled = true;
            saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Guardando...';
        }
        if (cancelBtn) cancelBtn.disabled = true;

        try {
            const method = this.editingNoteId ? 'PUT' : 'POST';
            const url = this.editingNoteId
                ? `${window.AppConfig.API_URL}/api/library/notes/${this.editingNoteId}`
                : `${window.AppConfig.API_URL}/api/library/notes`;

            const colorEl = document.getElementById('note-editor-color');
            const res = await window.NetworkService.fetch(url, {
                method,
                body: JSON.stringify({
                    title,
                    content,
                    color: colorEl ? colorEl.value : undefined,
                    sourceType: this.editingNoteId ? undefined : 'manual'
                })
            });

            if (res.ok) {
                if (this.service && typeof this.service.loadFullLibrary === 'function') {
                    await this.service.loadFullLibrary();
                }
                this._hasLoadedOnce = true;
                this.closeNoteModal();
                this.filterAndSortNotes();
            } else if (window.uiManager) {
                window.uiManager.showToast('Error al guardar la nota. Verifica tu conexión.');
            }
        } catch (err) {
            console.error('Error guardando nota:', err);
            if (window.uiManager) window.uiManager.showToast('Ocurrió un error al guardar la nota.');
        } finally {
            if (saveBtn) {
                saveBtn.disabled = false;
                saveBtn.innerHTML = originalHTML;
            }
            if (cancelBtn) cancelBtn.disabled = false;
        }
    }

    async deleteNote(noteId) {
        if (!noteId) return;

        if (!window.confirmationModal && typeof ConfirmationModal !== 'undefined') {
            window.confirmationModal = new ConfirmationModal();
        }

        const confirmed = window.confirmationModal
            ? await window.confirmationModal.show('¿Estás seguro de eliminar esta nota?', 'Eliminar Nota', 'Eliminar', 'Cancelar')
            : confirm('¿Estás seguro de eliminar esta nota?');

        if (!confirmed) return;

        const deleteBtn = document.getElementById('note-modal-delete');
        const cardDeleteBtn = document.querySelector(`.note-card-action-btn.delete[data-note-id="${noteId}"]`);
        const targetBtn = deleteBtn || cardDeleteBtn;
        const originalHTML = targetBtn ? targetBtn.innerHTML : '';
        if (targetBtn) {
            targetBtn.disabled = true;
            targetBtn.innerHTML = deleteBtn
                ? '<i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Eliminando...'
                : '<i class="fas fa-spinner fa-spin" aria-hidden="true"></i>';
        }

        try {
            const res = await window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/library/notes/${noteId}`, {
                method: 'DELETE'
            });
            if (res.ok) {
                if (this.service && typeof this.service.loadFullLibrary === 'function') {
                    await this.service.loadFullLibrary();
                }
                this.closeNoteModal();
                this.filterAndSortNotes();
            } else if (window.uiManager) {
                window.uiManager.showToast('Error al eliminar la nota.');
            }
        } catch (err) {
            console.error('Error eliminando nota:', err);
            if (window.uiManager) window.uiManager.showToast('Ocurrió un error al eliminar la nota.');
        } finally {
            if (targetBtn) {
                targetBtn.disabled = false;
                targetBtn.innerHTML = originalHTML;
            }
        }
    }

    closeNoteModal() {
        const overlay = document.getElementById('note-modal-overlay');
        if (overlay) {
            overlay.classList.remove('open', 'active');
        }
        if (window.uiManager && typeof window.uiManager.popModalState === 'function') {
            window.uiManager.popModalState('note-modal-overlay');
        } else if (document.body && document.body.classList) {
            document.body.classList.remove('modal-open');
        }
        this.editingNoteId = null;

        if (this._previousFocus && this._previousFocus.isConnected && typeof this._previousFocus.focus === 'function') {
            this._previousFocus.focus();
        }
        this._previousFocus = null;
    }

    _renderMarkdown(text) {
        if (!text) return '';
        return window.MarkdownRenderer
            ? window.MarkdownRenderer.render(text)
            : this._escape(text).replace(/\n/g, '<br>');
    }
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('DOMContentLoaded', () => {
        window.repasoNotesUI = new RepasoNotesUI();
        if (!window.libraryUI) {
            window.libraryUI = window.repasoNotesUI;
        }
        window.repasoNotesUI.init();
    });
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { RepasoNotesUI };
}
