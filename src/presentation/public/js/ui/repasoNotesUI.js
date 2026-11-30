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

const LEGACY_FORMAT_MAP = {
    '**': 'bold',
    '*': 'italic',
    '### ': 'heading',
    '- ': 'ul',
    '1. ': 'ol',
    '> ': 'quote',
    '`': 'code'
};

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

    _bindRichEditorEvents(richEl) {
        if (!richEl || typeof richEl.addEventListener !== 'function') return;

        richEl.addEventListener('input', () => {
            this._syncRichToBacking();
            this._updateToolbarStates();
        });

        richEl.addEventListener('keyup', () => this._updateToolbarStates());
        richEl.addEventListener('mouseup', () => this._updateToolbarStates());
        richEl.addEventListener('focus', () => this._updateToolbarStates());

        richEl.addEventListener('keydown', (e) => {
            const mod = e.ctrlKey || e.metaKey;
            if (!mod) return;
            const key = String(e.key || '').toLowerCase();
            if (key === 'b') {
                e.preventDefault();
                this.applyRichFormat('bold');
            } else if (key === 'i') {
                e.preventDefault();
                this.applyRichFormat('italic');
            } else if (key === 'enter') {
                e.preventDefault();
                this.saveNote();
            }
        });

        richEl.addEventListener('paste', (e) => {
            e.preventDefault();
            const text = e.clipboardData?.getData('text/plain') || '';
            if (!text) return;

            try {
                if (typeof document.execCommand === 'function') {
                    document.execCommand('insertText', false, text);
                } else {
                    const sel = window.getSelection?.();
                    if (sel && sel.rangeCount > 0) {
                        const range = sel.getRangeAt(0);
                        range.deleteContents();
                        range.insertNode(document.createTextNode(text));
                        range.collapse(false);
                    }
                }
            } catch (_) {
                richEl.textContent = `${richEl.textContent || ''}${text}`;
            }

            this._syncRichToBacking();
            this._updateToolbarStates();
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
        const plainPreview = this._toPlainPreview(note.content);
        const preview = plainPreview.substring(0, 140).trim();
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
                <p class="note-card-preview">${this._escape(preview || 'Sin contenido...')}${plainPreview.length > 140 ? '...' : ''}</p>
                <div class="note-card-footer">
                    <span class="note-card-badge">${sourceMeta.label}</span>
                    <span class="note-card-date">${dateStr}</span>
                </div>
            </article>
        `;
    }

    _toPlainPreview(content) {
        if (!content || typeof content !== 'string') return '';
        return content
            .replace(/<[^>]+>/g, ' ')
            .replace(/[*#>`_~\[\]]/g, '')
            .replace(/\s+/g, ' ')
            .trim();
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
        const plain = this._toPlainPreview(content);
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
                            <button type="button" class="note-toolbar-btn" data-format-cmd="bold" aria-pressed="false" onmousedown="event.preventDefault()" onclick="window.repasoNotesUI.applyRichFormat('bold')" title="Negrita (Ctrl+B)" aria-label="Negrita"><i class="fas fa-bold" aria-hidden="true"></i></button>
                            <button type="button" class="note-toolbar-btn" data-format-cmd="italic" aria-pressed="false" onmousedown="event.preventDefault()" onclick="window.repasoNotesUI.applyRichFormat('italic')" title="Cursiva (Ctrl+I)" aria-label="Cursiva"><i class="fas fa-italic" aria-hidden="true"></i></button>
                            <button type="button" class="note-toolbar-btn" data-format-cmd="heading" aria-pressed="false" onmousedown="event.preventDefault()" onclick="window.repasoNotesUI.applyRichFormat('heading')" title="Subtítulo" aria-label="Subtítulo"><i class="fas fa-heading" aria-hidden="true"></i></button>
                            <button type="button" class="note-toolbar-btn" data-format-cmd="ul" aria-pressed="false" onmousedown="event.preventDefault()" onclick="window.repasoNotesUI.applyRichFormat('ul')" title="Lista con viñetas" aria-label="Lista con viñetas"><i class="fas fa-list-ul" aria-hidden="true"></i></button>
                            <button type="button" class="note-toolbar-btn" data-format-cmd="ol" aria-pressed="false" onmousedown="event.preventDefault()" onclick="window.repasoNotesUI.applyRichFormat('ol')" title="Lista numerada" aria-label="Lista numerada"><i class="fas fa-list-ol" aria-hidden="true"></i></button>
                            <button type="button" class="note-toolbar-btn" data-format-cmd="quote" aria-pressed="false" onmousedown="event.preventDefault()" onclick="window.repasoNotesUI.applyRichFormat('quote')" title="Cita" aria-label="Cita"><i class="fas fa-quote-left" aria-hidden="true"></i></button>
                            <button type="button" class="note-toolbar-btn" data-format-cmd="code" aria-pressed="false" onmousedown="event.preventDefault()" onclick="window.repasoNotesUI.applyRichFormat('code')" title="Código" aria-label="Código"><i class="fas fa-code" aria-hidden="true"></i></button>
                        </div>
                        <div class="note-color-picker" id="note-color-picker" role="group" aria-label="Color de etiqueta">
                            <input type="hidden" id="note-editor-color" value="">
                        </div>
                    </div>
                    <div id="note-editor-rich" class="note-editor-rich markdown-content is-empty" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Contenido de la nota" data-placeholder="Escribe aquí tu nota..."></div>
                    <textarea id="note-editor-textarea" class="note-editor-textarea note-editor-backing" aria-hidden="true" tabindex="-1"></textarea>
                    <p class="note-editor-hint">Usa la barra superior para dar formato al texto (negrita, cursiva, subtítulos, listas o citas).</p>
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

        const richEl = typeof document.getElementById === 'function' ? document.getElementById('note-editor-rich') : null;
        this._bindRichEditorEvents(richEl);
    }

    _setEditorContent(rawContent = '') {
        const content = String(rawContent || '');
        const textareaInput = document.getElementById('note-editor-textarea');
        const richEl = document.getElementById('note-editor-rich');

        if (textareaInput) textareaInput.value = content;
        if (richEl) {
            richEl.innerHTML = content.trim() ? this._renderMarkdown(content) : '';
            richEl.scrollTop = 0;
            this._refreshRichEmptyState(richEl);
        }
    }

    _refreshRichEmptyState(richEl) {
        if (!richEl || !richEl.classList) return;
        const hasMedia = typeof richEl.querySelector === 'function' && Boolean(richEl.querySelector('img, .katex, .katex-math, table, hr'));
        const text = String(richEl.textContent || '').replace(/\u200B/g, '').trim();
        const isEmpty = !text && !hasMedia;
        if (typeof richEl.classList.toggle === 'function') {
            richEl.classList.toggle('is-empty', isEmpty);
        }
    }

    _syncRichToBacking() {
        const richEl = document.getElementById('note-editor-rich');
        const textareaInput = document.getElementById('note-editor-textarea');
        if (!richEl) return;

        this._refreshRichEmptyState(richEl);
        const markdown = this._htmlToMarkdown(richEl);
        if (textareaInput) {
            textareaInput.value = markdown;
        }
        return markdown;
    }

    _getEditorContent() {
        const richEl = document.getElementById('note-editor-rich');
        const textareaInput = document.getElementById('note-editor-textarea');

        if (richEl) {
            const serialized = this._htmlToMarkdown(richEl).trim();
            if (textareaInput) textareaInput.value = serialized;
            return serialized;
        }
        return textareaInput ? String(textareaInput.value || '').trim() : '';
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

        if (noteId) {
            const data = this.service ? this.service.getLibraryData() : { notes: [] };
            const note = (data.notes || []).find((n) => n.id == noteId);
            if (!note) return;

            const resolvedColor = this._resolveNoteColor(note);
            const sourceMeta = this._getSourceMeta(note.source_type);
            const dateStr = this._formatNoteDate(note.updated_at || note.created_at, true);
            const readMins = this._estimateReadMinutes(note.content);

            if (titleInput) titleInput.value = note.title || '';
            this._setEditorContent(note.content || '');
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
            this._setEditorContent('');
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
        this._updateToolbarStates();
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

        if (this.service) {
            const data = this.service.getLibraryData() || {};
            const note = (data.notes || []).find((n) => n.id == this.editingNoteId);
            if (note) {
                if (headerText) headerText.textContent = this._getSourceMeta(note.source_type).modalTitle;
                this._setModalAccent(this._resolveNoteColor(note));
                const titleInput = document.getElementById('note-editor-title');
                if (titleInput) titleInput.value = note.title || '';
                this._setEditorContent(note.content || '');
            }
        }
    }

    /**
     * Aplica formato visual directamente sobre el editor enriquecido (#note-editor-rich).
     * @param {'bold'|'italic'|'heading'|'ul'|'ol'|'quote'|'code'} command
     */
    applyRichFormat(command) {
        const richEl = document.getElementById('note-editor-rich');
        if (!richEl) return;

        this._ensureSelectionInsideEditor(richEl);

        try {
            switch (command) {
                case 'bold':
                    if (typeof document.execCommand === 'function') document.execCommand('bold', false, null);
                    break;
                case 'italic':
                    if (typeof document.execCommand === 'function') document.execCommand('italic', false, null);
                    break;
                case 'ul':
                    if (typeof document.execCommand === 'function') document.execCommand('insertUnorderedList', false, null);
                    break;
                case 'ol':
                    if (typeof document.execCommand === 'function') document.execCommand('insertOrderedList', false, null);
                    break;
                case 'heading': {
                    const existingHeading = this._closestInEditor(richEl, 'H1,H2,H3,H4');
                    if (typeof document.execCommand === 'function') {
                        document.execCommand('formatBlock', false, existingHeading ? 'P' : 'H3');
                    }
                    break;
                }
                case 'quote': {
                    const existingQuote = this._closestInEditor(richEl, 'BLOCKQUOTE');
                    if (existingQuote) {
                        this._unwrapElement(existingQuote);
                    } else if (typeof document.execCommand === 'function') {
                        document.execCommand('formatBlock', false, 'BLOCKQUOTE');
                    }
                    break;
                }
                case 'code':
                    this._toggleInlineCode(richEl);
                    break;
                default:
                    break;
            }
        } catch (err) {
            console.warn('[RepasoNotesUI] No se pudo aplicar formato:', command, err);
        }

        this._syncRichToBacking();
        this._updateToolbarStates();
    }

    /**
     * Compatibilidad con invocaciones previas basadas en prefijos Markdown.
     */
    insertFormat(prefix, suffix = '') {
        const richEl = document.getElementById('note-editor-rich');
        const mappedCmd = LEGACY_FORMAT_MAP[prefix];
        if (richEl && mappedCmd) {
            this.applyRichFormat(mappedCmd);
            return;
        }

        const textarea = document.getElementById('note-editor-textarea');
        if (!textarea) return;
        const start = textarea.selectionStart || 0;
        const end = textarea.selectionEnd || 0;
        const text = textarea.value || '';
        const selected = text.substring(start, end);

        textarea.value = text.substring(0, start) + prefix + selected + suffix + text.substring(end);
        textarea.focus?.();
        textarea.setSelectionRange?.(start + prefix.length, end + prefix.length);
    }

    _ensureSelectionInsideEditor(richEl) {
        if (!richEl) return;
        if (typeof richEl.focus === 'function') richEl.focus();

        const sel = typeof window !== 'undefined' ? window.getSelection?.() : null;
        if (!sel) return;

        const isInside = sel.rangeCount > 0 && richEl.contains?.(sel.anchorNode);
        if (!isInside && typeof document.createRange === 'function') {
            const range = document.createRange();
            range.selectNodeContents(richEl);
            range.collapse(false);
            sel.removeAllRanges();
            sel.addRange(range);
        }
    }

    _closestInEditor(richEl, selector) {
        const sel = typeof window !== 'undefined' ? window.getSelection?.() : null;
        if (!sel || !sel.anchorNode) return null;
        const node = sel.anchorNode.nodeType === 3 ? sel.anchorNode.parentNode : sel.anchorNode;
        if (!node || typeof node.closest !== 'function') return null;
        const found = node.closest(selector);
        return found && richEl.contains?.(found) && found !== richEl ? found : null;
    }

    _unwrapElement(el) {
        if (!el || !el.parentNode) return;
        const parent = el.parentNode;
        while (el.firstChild) {
            parent.insertBefore(el.firstChild, el);
        }
        parent.removeChild(el);
    }

    _toggleInlineCode(richEl) {
        const existingCode = this._closestInEditor(richEl, 'CODE');
        if (existingCode && existingCode.parentNode?.tagName !== 'PRE') {
            this._unwrapElement(existingCode);
            return;
        }

        const sel = typeof window !== 'undefined' ? window.getSelection?.() : null;
        if (!sel || sel.rangeCount === 0) return;

        const range = sel.getRangeAt(0);
        if (!richEl.contains?.(range.commonAncestorContainer)) return;

        const codeEl = document.createElement('code');
        if (range.collapsed) {
            codeEl.textContent = 'código';
            range.insertNode(codeEl);
            const innerRange = document.createRange();
            innerRange.selectNodeContents(codeEl);
            sel.removeAllRanges();
            sel.addRange(innerRange);
        } else {
            const fragment = range.extractContents();
            codeEl.appendChild(fragment);
            range.insertNode(codeEl);
            const afterRange = document.createRange();
            afterRange.setStartAfter(codeEl);
            afterRange.collapse(true);
            sel.removeAllRanges();
            sel.addRange(afterRange);
        }
    }

    _updateToolbarStates() {
        if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return;
        const richEl = document.getElementById('note-editor-rich');
        if (!richEl) return;

        const queryState = (cmd) => {
            try {
                return typeof document.queryCommandState === 'function' ? Boolean(document.queryCommandState(cmd)) : false;
            } catch (_) {
                return false;
            }
        };

        const states = {
            bold: queryState('bold'),
            italic: queryState('italic'),
            ul: queryState('insertUnorderedList'),
            ol: queryState('insertOrderedList'),
            heading: Boolean(this._closestInEditor(richEl, 'H1,H2,H3,H4')),
            quote: Boolean(this._closestInEditor(richEl, 'BLOCKQUOTE')),
            code: Boolean(this._closestInEditor(richEl, 'CODE'))
        };

        document.querySelectorAll('.note-toolbar-btn[data-format-cmd]').forEach((btn) => {
            const cmd = btn.dataset?.formatCmd;
            const active = Boolean(states[cmd]);
            btn.classList?.toggle('is-active', active);
            btn.setAttribute?.('aria-pressed', active ? 'true' : 'false');
        });
    }

    /**
     * Convierte el DOM visual del editor enriquecido a Markdown limpio preservando
     * negrita, cursiva, encabezados, listas, citas, código, tablas y fórmulas LaTeX.
     * @param {HTMLElement|string} source
     * @returns {string}
     */
    _htmlToMarkdown(source) {
        if (!source) return '';

        let root = source;
        if (typeof source === 'string') {
            if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
                return source.trim();
            }
            const wrapper = document.createElement('div');
            wrapper.innerHTML = source;
            root = wrapper;
        } else if (!Array.isArray(source.childNodes) && (!source.childNodes || typeof source.childNodes.length !== 'number')) {
            if (typeof source.innerHTML === 'string' && typeof document?.createElement === 'function') {
                const wrapper = document.createElement('div');
                wrapper.innerHTML = source.innerHTML;
                root = wrapper;
            } else {
                return String(source.textContent || '').trim();
            }
        }

        const raw = this._serializeChildren(root, { inStrong: false, inEm: false, listDepth: 0 });
        return raw
            .replace(/\r\n/g, '\n')
            .replace(/[ \t]+\n/g, '\n')
            .replace(/\n{3,}/g, '\n\n')
            .trim();
    }

    _serializeChildren(node, ctx) {
        if (!node || !node.childNodes) return '';
        const children = Array.from(node.childNodes);
        return children.map((child, idx) => this._serializeNode(child, ctx, idx === children.length - 1)).join('');
    }

    _wrapInlineMarker(text, marker) {
        if (!text || !text.trim()) return text || '';
        const leading = (text.match(/^\s*/) || [''])[0];
        const trailing = (text.match(/\s*$/) || [''])[0];
        const core = text.trim();
        return `${leading}${marker}${core}${marker}${trailing}`;
    }

    _serializeTable(tableNode, ctx) {
        if (!tableNode || typeof tableNode.querySelectorAll !== 'function') return '';
        const rows = Array.from(tableNode.querySelectorAll('tr'));
        if (rows.length === 0) return '';

        const grid = rows.map((tr) =>
            Array.from(tr.children || tr.childNodes || [])
                .filter((cell) => /^(TH|TD)$/i.test(cell.tagName || ''))
                .map((cell) => this._serializeChildren(cell, ctx).replace(/\n+/g, '<br>').replace(/\|/g, '\\|').trim())
        ).filter((r) => r.length > 0);

        if (grid.length === 0) return '';

        const colCount = Math.max(...grid.map((r) => r.length));
        const padRow = (r) => {
            const cells = [...r];
            while (cells.length < colCount) cells.push('');
            return `| ${cells.join(' | ')} |`;
        };

        const header = padRow(grid[0]);
        const separator = `| ${Array(colCount).fill('---').join(' | ')} |`;
        const body = grid.slice(1).map(padRow);

        return `\n\n${[header, separator, ...body].join('\n')}\n\n`;
    }

    _serializeList(listNode, ordered, ctx) {
        const directChildren = Array.from(listNode.childNodes || []);
        const indent = '  '.repeat(ctx.listDepth || 0);
        const lines = [];
        let itemNumber = 0;

        directChildren.forEach((child) => {
            const tag = (child.tagName || '').toUpperCase();
            if (tag === 'LI') {
                itemNumber += 1;
                const marker = ordered ? `${itemNumber}. ` : '- ';
                const innerChildren = Array.from(child.childNodes || []);
                const mainParts = [];
                const nestedParts = [];

                innerChildren.forEach((sub) => {
                    const subTag = (sub.tagName || '').toUpperCase();
                    if (subTag === 'UL' || subTag === 'OL') {
                        nestedParts.push(this._serializeList(sub, subTag === 'OL', { ...ctx, listDepth: (ctx.listDepth || 0) + 1 }));
                    } else {
                        mainParts.push(this._serializeNode(sub, ctx, false));
                    }
                });

                const mainText = mainParts.join('').replace(/\n{2,}/g, '\n').trim();
                const nestedText = nestedParts.filter(Boolean).join('\n');
                lines.push(nestedText ? `${indent}${marker}${mainText}\n${nestedText}` : `${indent}${marker}${mainText}`);
            } else if (tag === 'UL' || tag === 'OL') {
                // Soporta listas anidadas directas emitidas por contenteditable en algunos navegadores
                const nested = this._serializeList(child, tag === 'OL', { ...ctx, listDepth: (ctx.listDepth || 0) + 1 });
                if (nested) lines.push(nested);
            }
        });

        if (lines.length === 0) return '';
        const block = lines.join('\n');
        return ctx.listDepth > 0 ? block : `\n\n${block}\n\n`;
    }

    _serializeNode(node, ctx, isLastChild) {
        if (!node) return '';

        // Text node (nodeType === 3 o MockNode '#TEXT')
        if (node.nodeType === 3 || node.tagName === '#TEXT') {
            return String(node.nodeValue || '')
                .replace(/\u00A0/g, ' ')
                .replace(/\u200B/g, '');
        }

        const tag = String(node.tagName || '').toUpperCase();
        if (!tag) return '';

        // Preservar fórmulas LaTeX sin degradar el DOM de KaTeX
        const rawLatex = typeof node.getAttribute === 'function'
            ? (node.getAttribute('data-latex') || node.getAttribute('data-math'))
            : null;
        if (rawLatex) {
            let decoded = rawLatex;
            try { decoded = decodeURIComponent(rawLatex); } catch (_) { /* mantener literal */ }
            const isDisplay = node.classList?.contains?.('katex-display-wrapper')
                || (typeof node.className === 'string' && node.className.includes('katex-display-wrapper'))
                || (typeof node.getAttribute === 'function' && node.getAttribute('data-display') === 'true');
            return isDisplay ? `\n\n$$\n${decoded}\n$$\n\n` : `$${decoded}$`;
        }

        if (tag === 'BR') {
            return isLastChild ? '' : '\n';
        }

        if (tag === 'HR') {
            return '\n\n---\n\n';
        }

        if (tag === 'IMG') {
            const src = node.getAttribute?.('src') || '';
            const alt = node.getAttribute?.('alt') || '';
            return src ? `![${alt}](${src})` : '';
        }

        if (tag === 'PRE') {
            const codeText = String(node.textContent || '').replace(/\u00A0/g, ' ').replace(/\n$/, '');
            return `\n\n\`\`\`\n${codeText}\n\`\`\`\n\n`;
        }

        if (tag === 'CODE') {
            const codeText = String(node.textContent || '').replace(/\u00A0/g, ' ').replace(/\u200B/g, '');
            if (!codeText) return '';
            return codeText.includes('`') ? `\`\` ${codeText} \`\`` : `\`${codeText}\``;
        }

        if (tag === 'STRONG' || tag === 'B') {
            const inner = this._serializeChildren(node, { ...ctx, inStrong: true });
            return ctx.inStrong ? inner : this._wrapInlineMarker(inner, '**');
        }

        if (tag === 'EM' || tag === 'I') {
            const inner = this._serializeChildren(node, { ...ctx, inEm: true });
            return ctx.inEm ? inner : this._wrapInlineMarker(inner, '*');
        }

        if (tag === 'A') {
            const href = node.getAttribute?.('href') || '';
            const label = this._serializeChildren(node, ctx).trim();
            if (!href) return label;
            return label && label !== href ? `[${label}](${href})` : href;
        }

        if (/^H[1-6]$/.test(tag)) {
            const level = Number(tag.charAt(1));
            const inner = this._serializeChildren(node, ctx).replace(/\n+/g, ' ').trim();
            return inner ? `\n\n${'#'.repeat(level)} ${inner}\n\n` : '';
        }

        if (tag === 'BLOCKQUOTE') {
            const inner = this._serializeChildren(node, ctx).trim();
            if (!inner) return '';
            const quoted = inner.split('\n').map((line) => `> ${line}`).join('\n');
            return `\n\n${quoted}\n\n`;
        }

        if (tag === 'UL') {
            return this._serializeList(node, false, ctx);
        }

        if (tag === 'OL') {
            return this._serializeList(node, true, ctx);
        }

        if (tag === 'TABLE') {
            return this._serializeTable(node, ctx);
        }

        if (tag === 'DIV' && typeof node.className === 'string' && node.className.includes('table-wrapper')) {
            const table = typeof node.querySelector === 'function' ? node.querySelector('table') : null;
            return table ? this._serializeTable(table, ctx) : this._serializeChildren(node, ctx);
        }

        if (tag === 'P' || tag === 'DIV') {
            const inner = this._serializeChildren(node, ctx).trim();
            return inner ? `\n\n${inner}\n\n` : '';
        }

        return this._serializeChildren(node, ctx);
    }

    async saveNote() {
        const titleEl = document.getElementById('note-editor-title');
        const title = (titleEl ? titleEl.value.trim() : '') || 'Nota sin título';
        const content = this._getEditorContent();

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
