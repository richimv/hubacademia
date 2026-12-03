describe('RepasoNotesUI Unit Tests', () => {
    test('El método openNoteEditor debe inicializar el estado en modo edición cuando se llama sin noteId', () => {
        const { RepasoNotesUI } = require('../../src/presentation/public/js/ui/repasoNotesUI');

        const dummyDocument = {
            getElementById: jest.fn((id) => ({
                id,
                value: 'test',
                style: {},
                classList: { add: jest.fn(), remove: jest.fn(), contains: jest.fn().mockReturnValue(true) },
                innerHTML: '',
                addEventListener: jest.fn(),
                focus: jest.fn()
            })),
            body: {
                classList: { add: jest.fn(), remove: jest.fn() },
                appendChild: jest.fn()
            },
            querySelector: jest.fn().mockReturnValue(null),
            querySelectorAll: jest.fn().mockReturnValue([]),
            addEventListener: jest.fn(),
            createElement: jest.fn(() => ({ innerHTML: '', firstElementChild: {} }))
        };

        global.document = dummyDocument;
        global.window = {
            libraryService: { getLibraryData: () => ({ notes: [] }) },
            escapeHtml: (s) => s,
            AppConfig: { API_URL: '' },
            NetworkService: { fetch: jest.fn() }
        };

        const instance = new RepasoNotesUI();
        expect(typeof instance.openNoteModal).toBe('function');
        expect(typeof instance.openNoteEditor).toBe('function');

        const editorSpy = jest.spyOn(instance, 'openNoteEditor').mockImplementation(() => {});
        instance.openNoteModal();
        expect(editorSpy).toHaveBeenCalledWith(null);

        instance.openNoteModal('note-123');
        expect(editorSpy).toHaveBeenCalledWith('note-123');
    });

    test('saveNote deshabilita botones, muestra spinner y restaura el estado original al finalizar', async () => {
        const { RepasoNotesUI } = require('../../src/presentation/public/js/ui/repasoNotesUI');

        const saveBtn = { id: 'note-modal-save', disabled: false, innerHTML: 'Guardar' };
        const cancelBtn = { id: 'note-modal-cancel', disabled: false, innerHTML: 'Cancelar' };
        const titleInput = { id: 'note-editor-title', value: 'Título de prueba' };
        const textareaInput = { id: 'note-editor-textarea', value: 'Contenido de prueba' };

        const elements = {
            'note-modal-save': saveBtn,
            'note-modal-cancel': cancelBtn,
            'note-editor-title': titleInput,
            'note-editor-textarea': textareaInput,
            'note-modal-overlay': { classList: { remove: jest.fn() } }
        };

        global.document = {
            getElementById: jest.fn(id => elements[id] || null),
            querySelector: jest.fn().mockReturnValue(null),
            querySelectorAll: jest.fn().mockReturnValue([]),
            body: { classList: { remove: jest.fn(), add: jest.fn() }, appendChild: jest.fn() }
        };

        let capturedDisabledDuringFetch = null;
        let capturedHtmlDuringFetch = null;

        global.window = {
            AppConfig: { API_URL: 'http://test' },
            NetworkService: {
                fetch: jest.fn().mockImplementation(async () => {
                    capturedDisabledDuringFetch = saveBtn.disabled;
                    capturedHtmlDuringFetch = saveBtn.innerHTML;
                    return { ok: true };
                })
            },
            uiManager: {
                showToast: jest.fn(),
                popModalState: jest.fn()
            },
            escapeHtml: s => s
        };

        const instance = new RepasoNotesUI();
        instance.service = { loadNotes: jest.fn().mockResolvedValue([]), getLibraryData: () => ({ notes: [] }) };

        await instance.saveNote();

        expect(capturedDisabledDuringFetch).toBe(true);
        expect(capturedHtmlDuringFetch).toContain('fa-spinner');
        expect(capturedHtmlDuringFetch).toContain('Guardando...');

        expect(saveBtn.disabled).toBe(false);
        expect(saveBtn.innerHTML).toBe('Guardar');
        expect(cancelBtn.disabled).toBe(false);
    });

    test('deleteNote deshabilita el botón, muestra spinner y restaura el estado original al finalizar', async () => {
        const { RepasoNotesUI } = require('../../src/presentation/public/js/ui/repasoNotesUI');

        const deleteBtn = { id: 'note-modal-delete', disabled: false, innerHTML: 'Eliminar' };
        const elements = {
            'note-modal-delete': deleteBtn,
            'note-modal-overlay': { classList: { remove: jest.fn() } }
        };

        global.document = {
            getElementById: jest.fn(id => elements[id] || null),
            querySelector: jest.fn().mockReturnValue(null),
            querySelectorAll: jest.fn().mockReturnValue([]),
            body: { classList: { remove: jest.fn(), add: jest.fn() }, appendChild: jest.fn() }
        };

        let capturedDisabledDuringFetch = null;
        let capturedHtmlDuringFetch = null;

        global.window = {
            AppConfig: { API_URL: 'http://test' },
            confirmationModal: {
                show: jest.fn().mockResolvedValue(true)
            },
            NetworkService: {
                fetch: jest.fn().mockImplementation(async () => {
                    capturedDisabledDuringFetch = deleteBtn.disabled;
                    capturedHtmlDuringFetch = deleteBtn.innerHTML;
                    return { ok: true };
                })
            },
            uiManager: {
                showToast: jest.fn(),
                popModalState: jest.fn()
            },
            escapeHtml: s => s
        };

        const instance = new RepasoNotesUI();
        instance.service = { loadNotes: jest.fn().mockResolvedValue([]), getLibraryData: () => ({ notes: [] }) };

        await instance.deleteNote('note-123');

        expect(capturedDisabledDuringFetch).toBe(true);
        expect(capturedHtmlDuringFetch).toContain('fa-spinner');
        expect(capturedHtmlDuringFetch).toContain('Eliminando...');

        expect(deleteBtn.disabled).toBe(false);
        expect(deleteBtn.innerHTML).toBe('Eliminar');
    });

    test('setSourceFilter filtra notas por origen (quiz, flashcard, manual y all)', () => {
        const { RepasoNotesUI } = require('../../src/presentation/public/js/ui/repasoNotesUI');

        const listContainer = { innerHTML: '' };
        const pills = [
            { dataset: { sourceFilter: 'all' }, classList: { toggle: jest.fn() }, setAttribute: jest.fn() },
            { dataset: { sourceFilter: 'quiz' }, classList: { toggle: jest.fn() }, setAttribute: jest.fn() },
            { dataset: { sourceFilter: 'flashcard' }, classList: { toggle: jest.fn() }, setAttribute: jest.fn() },
            { dataset: { sourceFilter: 'manual' }, classList: { toggle: jest.fn() }, setAttribute: jest.fn() }
        ];

        global.document = {
            getElementById: jest.fn((id) => (id === 'notes-list-container' ? listContainer : null)),
            querySelectorAll: jest.fn((sel) => (sel === '.notes-source-pill' ? pills : []))
        };
        global.window = { escapeHtml: (s) => String(s || '') };

        const instance = new RepasoNotesUI();
        instance.service = {
            getLibraryData: () => ({
                notes: [
                    { id: 'n1', title: 'Casuística CNEB', content: 'A', source_type: 'quiz', created_at: '2026-11-01' },
                    { id: 'n2', title: 'Tarjeta SM-2', content: 'B', source_type: 'flashcard', created_at: '2026-11-02' },
                    { id: 'n3', title: 'Apunte propio', content: 'C', created_at: '2026-11-03' }
                ]
            })
        };

        instance.setSourceFilter('quiz');
        expect(listContainer.innerHTML).toContain('Casuística CNEB');
        expect(listContainer.innerHTML).not.toContain('Tarjeta SM-2');
        expect(listContainer.innerHTML).not.toContain('Apunte propio');

        instance.setSourceFilter('flashcard');
        expect(listContainer.innerHTML).toContain('Tarjeta SM-2');
        expect(listContainer.innerHTML).not.toContain('Casuística CNEB');

        instance.setSourceFilter('manual');
        expect(listContainer.innerHTML).toContain('Apunte propio');
        expect(listContainer.innerHTML).not.toContain('Casuística CNEB');

        instance.setSourceFilter('all');
        expect(listContainer.innerHTML).toContain('Casuística CNEB');
        expect(listContainer.innerHTML).toContain('Tarjeta SM-2');
        expect(listContainer.innerHTML).toContain('Apunte propio');
    });

    test('_renderNoteModal crea diálogo accesible sin estilos inline restrictivos de ancho', () => {
        const { RepasoNotesUI } = require('../../src/presentation/public/js/ui/repasoNotesUI');

        let createdModal = null;
        global.document = {
            querySelector: jest.fn().mockReturnValue(null),
            createElement: jest.fn(() => {
                createdModal = {
                    className: '',
                    id: '',
                    innerHTML: '',
                    attrs: {},
                    setAttribute(k, v) { this.attrs[k] = v; },
                    addEventListener: jest.fn()
                };
                return createdModal;
            }),
            body: { appendChild: jest.fn() }
        };
        global.window = {};

        const instance = new RepasoNotesUI();
        instance._renderNoteModal();

        expect(createdModal).not.toBeNull();
        expect(createdModal.id).toBe('note-modal-overlay');
        expect(createdModal.attrs.role).toBe('dialog');
        expect(createdModal.attrs['aria-modal']).toBe('true');
        expect(createdModal.attrs['aria-labelledby']).toBe('note-modal-header-text');
        expect(createdModal.innerHTML).not.toContain('max-width: 650px');
        expect(createdModal.innerHTML).toContain('note-modal-color-dot');
        expect(createdModal.innerHTML).toContain('note-editor-rich');
        expect(createdModal.innerHTML).toContain('contenteditable="true"');
        expect(createdModal.innerHTML).toContain('note-editor-backing');
        expect(createdModal.innerHTML).toContain('note-editor-hint');
        expect(createdModal.innerHTML).not.toContain('Markdown');
        expect(createdModal.innerHTML).toContain("applyRichFormat('code')");
        expect(createdModal.innerHTML).toContain("applyRichFormat('ol')");
    });

    test('openNoteEditor renderiza cabecera editorial con metadatos y permite abrir directo en edición', () => {
        const { RepasoNotesUI } = require('../../src/presentation/public/js/ui/repasoNotesUI');

        const makeEl = (id) => ({
            id,
            value: '',
            textContent: '',
            innerHTML: '',
            scrollTop: 99,
            style: { setProperty: jest.fn() },
            classList: { add: jest.fn(), remove: jest.fn(), contains: jest.fn().mockReturnValue(false) },
            focus: jest.fn(),
            children: [],
            appendChild(child) { this.children.push(child); }
        });

        const elements = {
            'note-modal-viewer': makeEl('note-modal-viewer'),
            'note-modal-editor': makeEl('note-modal-editor'),
            'note-modal-header-text': makeEl('note-modal-header-text'),
            'note-modal-color-dot': makeEl('note-modal-color-dot'),
            'note-modal-close': makeEl('note-modal-close'),
            'note-editor-title': makeEl('note-editor-title'),
            'note-editor-textarea': makeEl('note-editor-textarea'),
            'note-color-picker': makeEl('note-color-picker'),
            'note-view-actions': makeEl('note-view-actions'),
            'note-edit-actions': makeEl('note-edit-actions'),
            'note-modal-overlay': makeEl('note-modal-overlay')
        };

        global.document = {
            activeElement: null,
            getElementById: jest.fn((id) => elements[id] || null),
            createElement: jest.fn((tag) => ({
                tagName: tag.toUpperCase(),
                type: '',
                id: '',
                value: '',
                className: '',
                style: { setProperty: jest.fn() },
                attrs: {},
                classList: { add: jest.fn(), remove: jest.fn() },
                setAttribute(k, v) { this.attrs[k] = v; }
            })),
            body: { classList: { add: jest.fn(), remove: jest.fn() } }
        };
        global.window = {
            escapeHtml: (s) => String(s || ''),
            MarkdownRenderer: { render: (md) => `<p>${md}</p>` },
            uiManager: { pushModalState: jest.fn(), popModalState: jest.fn() }
        };

        const instance = new RepasoNotesUI();
        instance.service = {
            getLibraryData: () => ({
                notes: [
                    {
                        id: 'n-quiz-1',
                        title: 'Evaluación formativa',
                        content: 'La retroalimentación descriptiva fortalece la autonomía del estudiante.',
                        source_type: 'quiz',
                        color: '#2563eb',
                        created_at: '2026-11-20T12:00:00Z'
                    }
                ]
            })
        };

        instance.openNoteEditor('n-quiz-1');

        expect(elements['note-modal-header-text'].textContent).toBe('Nota de Simulador');
        expect(elements['note-modal-viewer'].innerHTML).toContain('class="note-article"');
        expect(elements['note-modal-viewer'].innerHTML).toContain('Evaluación formativa');
        expect(elements['note-modal-viewer'].innerHTML).toContain('Simulador');
        expect(elements['note-modal-viewer'].innerHTML).toContain('1 min de lectura');
        expect(elements['note-modal-viewer'].scrollTop).toBe(0);
        expect(elements['note-modal-viewer'].style.display).toBe('block');
        expect(elements['note-modal-editor'].style.display).toBe('none');

        const swatchButtons = elements['note-color-picker'].children.filter((c) => c.tagName === 'BUTTON');
        expect(swatchButtons.length).toBe(6);
        expect(swatchButtons[0].className).toContain('note-color-swatch');
        expect(swatchButtons[0].attrs['aria-pressed']).toBe('true');

        instance.openNoteEditor('n-quiz-1', { startInEditor: true });
        expect(elements['note-modal-header-text'].textContent).toBe('Editar Nota');
        expect(elements['note-modal-editor'].style.display).toBe('flex');
        expect(elements['note-modal-viewer'].style.display).toBe('none');
    });

    test('la tecla Escape cierra el modal de nota solo cuando no hay confirmación activa encima', () => {
        const { RepasoNotesUI } = require('../../src/presentation/public/js/ui/repasoNotesUI');

        const listeners = {};
        let confirmActive = true;
        const overlay = { classList: { contains: jest.fn((cls) => cls === 'open'), remove: jest.fn() } };
        const confirmModal = { classList: { contains: jest.fn(() => confirmActive) } };

        global.document = {
            addEventListener: jest.fn((ev, cb) => { listeners[ev] = cb; }),
            getElementById: jest.fn((id) => {
                if (id === 'note-modal-overlay') return overlay;
                if (id === 'confirmation-modal') return confirmModal;
                return null;
            }),
            body: { classList: { remove: jest.fn() } }
        };
        global.window = { uiManager: { popModalState: jest.fn() } };

        const instance = new RepasoNotesUI();
        const closeSpy = jest.spyOn(instance, 'closeNoteModal');
        instance._bindEvents();

        const preventedConfirm = jest.fn();
        listeners.keydown({ key: 'Escape', preventDefault: preventedConfirm });
        expect(closeSpy).not.toHaveBeenCalled();

        confirmActive = false;
        const preventedNote = jest.fn();
        listeners.keydown({ key: 'Escape', preventDefault: preventedNote });
        expect(preventedNote).toHaveBeenCalled();
        expect(closeSpy).toHaveBeenCalledTimes(1);
    });

    test('editor WYSIWYG muestra formato visual sin asteriscos ** crudos y preserva ida y vuelta al guardar', async () => {
        jest.resetModules();

        class MiniNode {
            constructor(tagName = 'DIV') {
                this.tagName = tagName.toUpperCase();
                this.nodeType = this.tagName === '#TEXT' ? 3 : 1;
                this.nodeValue = '';
                this.childNodes = [];
                this.parentNode = null;
                this._attrs = new Map();
                this.style = { setProperty: jest.fn() };
                this._classes = new Set();
                this.classList = {
                    add: (...cls) => cls.forEach((c) => this._classes.add(c)),
                    remove: (...cls) => cls.forEach((c) => this._classes.delete(c)),
                    toggle: (c, force) => (force ? this._classes.add(c) : this._classes.delete(c)),
                    contains: (c) => this._classes.has(c)
                };
                this.scrollTop = 0;
            }
            get className() { return Array.from(this._classes).join(' '); }
            set className(val) { this._classes = new Set(String(val || '').split(/\s+/).filter(Boolean)); }
            get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
            setAttribute(k, v) {
                const key = k.toLowerCase();
                if (key === 'class') this.className = v;
                this._attrs.set(key, String(v));
            }
            getAttribute(k) { return this._attrs.get(k.toLowerCase()) || null; }
            removeAttribute(k) { this._attrs.delete(k.toLowerCase()); }
            get attributes() { return Array.from(this._attrs, ([name, value]) => ({ name, value })); }
            appendChild(node) { node.parentNode = this; this.childNodes.push(node); }
            removeChild(node) {
                const idx = this.childNodes.indexOf(node);
                if (idx > -1) { this.childNodes.splice(idx, 1); node.parentNode = null; }
            }
            insertBefore(node, ref) {
                const idx = this.childNodes.indexOf(ref);
                node.parentNode = this;
                if (idx > -1) this.childNodes.splice(idx, 0, node);
                else this.childNodes.push(node);
            }
            remove() { if (this.parentNode) this.parentNode.removeChild(this); }
            contains(target) {
                if (target === this) return true;
                return this.childNodes.some((c) => c === target || (typeof c.contains === 'function' && c.contains(target)));
            }
            get textContent() {
                if (this.nodeType === 3) return this.nodeValue;
                return this.childNodes.map((c) => c.textContent).join('');
            }
            set textContent(val) {
                this.childNodes = [];
                const t = new MiniNode('#TEXT');
                t.nodeValue = String(val || '');
                this.appendChild(t);
            }
            set innerHTML(html) {
                this.childNodes = [];
                const str = String(html || '');
                const stack = [this];
                const tokenRegex = /<\/([a-zA-Z0-9]+)>|<([a-zA-Z0-9]+)([^>]*?)(\/?)>|([^<]+)/g;
                let m;
                const voidTags = new Set(['BR', 'HR', 'IMG', 'INPUT']);
                while ((m = tokenRegex.exec(str)) !== null) {
                    const top = stack[stack.length - 1];
                    if (m[5]) {
                        const txt = new MiniNode('#TEXT');
                        txt.nodeValue = m[5];
                        top.appendChild(txt);
                    } else if (m[1]) {
                        const closing = m[1].toUpperCase();
                        for (let i = stack.length - 1; i > 0; i--) {
                            if (stack[i].tagName === closing) {
                                stack.length = i;
                                break;
                            }
                        }
                    } else if (m[2]) {
                        const node = new MiniNode(m[2]);
                        const attrRegex = /([a-zA-Z0-9:-]+)="([^"]*)"/g;
                        let am;
                        while ((am = attrRegex.exec(m[3] || '')) !== null) {
                            node.setAttribute(am[1], am[2]);
                        }
                        top.appendChild(node);
                        if (!m[4] && !voidTags.has(node.tagName)) {
                            stack.push(node);
                        }
                    }
                }
            }
            get innerHTML() {
                if (this.nodeType === 3) return this.nodeValue;
                const voidTags = new Set(['BR', 'HR', 'IMG', 'INPUT']);
                return this.childNodes.map((c) => {
                    if (c.nodeType === 3) return c.nodeValue;
                    const attrs = c.attributes.map((a) => `${a.name}="${a.value}"`).join(' ');
                    const attrStr = attrs ? ` ${attrs}` : '';
                    if (voidTags.has(c.tagName)) return `<${c.tagName.toLowerCase()}${attrStr}>`;
                    return `<${c.tagName.toLowerCase()}${attrStr}>${c.innerHTML}</${c.tagName.toLowerCase()}>`;
                }).join('');
            }
            querySelectorAll(selector) {
                const tags = selector.split(',').map((s) => s.trim().toLowerCase());
                const out = [];
                const walk = (n) => {
                    if (n.nodeType === 1) {
                        const tag = n.tagName.toLowerCase();
                        if (tags.includes('*') || tags.includes(tag) || tags.some((sel) => sel.startsWith('.') && n.classList.contains(sel.slice(1)))) {
                            out.push(n);
                        }
                    }
                    n.childNodes.forEach(walk);
                };
                this.childNodes.forEach(walk);
                return out;
            }
            querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
            focus() {}
        }

        const elements = {};
        [
            'note-modal-overlay', 'note-modal-viewer', 'note-modal-editor',
            'note-modal-header-text', 'note-modal-color-dot', 'note-modal-close',
            'note-editor-title', 'note-editor-rich', 'note-editor-textarea',
            'note-color-picker', 'note-view-actions', 'note-edit-actions',
            'note-modal-save', 'note-modal-cancel'
        ].forEach((id) => {
            const el = new MiniNode('DIV');
            el.id = id;
            el.value = '';
            elements[id] = el;
        });

        let savedPayload = null;
        const execCommandMock = jest.fn();

        global.document = {
            activeElement: null,
            createElement: (tag) => new MiniNode(tag),
            getElementById: (id) => elements[id] || null,
            querySelector: () => null,
            querySelectorAll: () => [],
            execCommand: execCommandMock,
            queryCommandState: () => false,
            body: { classList: { add: jest.fn(), remove: jest.fn() }, appendChild: jest.fn() }
        };
        global.window = {
            location: { origin: 'https://www.hubacademia.com' },
            escapeHtml: (s) => String(s || ''),
            AppConfig: { API_URL: 'http://test' },
            NetworkService: {
                fetch: jest.fn(async (_url, opts) => {
                    savedPayload = JSON.parse(opts.body);
                    return { ok: true };
                })
            },
            katex: {
                renderToString: (expr) => `<span class="katex">${expr}</span>`
            },
            uiManager: { pushModalState: jest.fn(), popModalState: jest.fn(), showToast: jest.fn() }
        };

        require('../../src/presentation/public/js/utils/markdown-renderer');
        const { RepasoNotesUI } = require('../../src/presentation/public/js/ui/repasoNotesUI');

        const noteContent = [
            "Usamos **doesn't** en **Present Simple** con fórmula $x^2 + 1$.",
            "1. **El Verbo Auxiliar 'Do'**: Este auxiliar es **'do'** y **'does'**.",
            "2. **La Regla de la '-s'**: Se añade una **'-s'**."
        ].join('\n');

        const instance = new RepasoNotesUI();
        instance.service = {
            loadNotes: jest.fn().mockResolvedValue([]),
            getLibraryData: () => ({
                notes: [{
                    id: 'n-grammar',
                    title: 'Present Simple',
                    content: noteContent,
                    source_type: 'flashcard',
                    color: '#10b981',
                    created_at: '2026-11-29T12:00:00Z'
                }]
            })
        };

        // 1. Abrir directamente en edición: el editor visual NO debe mostrar asteriscos ** crudos
        instance.openNoteEditor('n-grammar', { startInEditor: true });
        expect(elements['note-editor-rich'].innerHTML).toContain("<strong>doesn't</strong>");
        expect(elements['note-editor-rich'].innerHTML).toContain("<strong>'do'</strong>");
        expect(elements['note-editor-rich'].innerHTML).toContain("<strong>'-s'</strong>");
        expect(elements['note-editor-rich'].innerHTML).toContain('<ol>');
        expect(elements['note-editor-rich'].innerHTML).not.toContain('**');

        // 2. Botón de barra aplica formato visual real (execCommand) sin inyectar ** en el DOM
        instance.applyRichFormat('bold');
        expect(execCommandMock).toHaveBeenCalledWith('bold', false, null);

        // 3. Guardar convierte el DOM enriquecido a Markdown limpio y conserva LaTeX y listas
        await instance.saveNote();
        expect(savedPayload).not.toBeNull();
        expect(savedPayload.content).toContain("**doesn't**");
        expect(savedPayload.content).toContain("**'do'**");
        expect(savedPayload.content).toContain("**'-s'**");
        expect(savedPayload.content).toContain('$x^2 + 1$');
        expect(savedPayload.content).toContain("1. **El Verbo Auxiliar 'Do'**:");

        // 4. Al volver a renderizar el contenido guardado, cero asteriscos ** visibles
        const reRendered = window.MarkdownRenderer.render(savedPayload.content);
        expect(reRendered).toContain("<strong>doesn't</strong>");
        expect(reRendered).toContain("<strong>'do'</strong>");
        expect(reRendered).toContain("<strong>'-s'</strong>");
        expect(reRendered).not.toContain('**');
    });

    test('LibraryService (Notes-only) carga notas desde GET /api/library/notes sin endpoints heredados', async () => {
        const mockNotes = [
            { id: 1, title: 'Nota CNEB', content: 'Resumen', source_type: 'quiz', color: '#2563eb' }
        ];
        const dispatchSpy = jest.fn();

        global.localStorage = { getItem: jest.fn((k) => (k === 'authToken' ? 'jwt-123' : null)) };
        global.window = {
            AppConfig: { API_URL: 'http://test' },
            NetworkService: {
                fetch: jest.fn().mockResolvedValue({
                    ok: true,
                    json: jest.fn().mockResolvedValue(mockNotes)
                })
            },
            dispatchEvent: dispatchSpy
        };

        const { LibraryService } = require('../../src/presentation/public/js/services/libraryService');
        const svc = new LibraryService();

        expect(svc.toggleItem).toBeUndefined();
        expect(svc.loadFullLibrary).toBeUndefined();
        expect(svc.isSaved).toBeUndefined();
        expect(svc.isFavorite).toBeUndefined();

        const loaded = await svc.loadNotes();
        expect(global.window.NetworkService.fetch).toHaveBeenCalledWith(
            'http://test/api/library/notes',
            { cache: 'no-cache' }
        );
        expect(loaded).toEqual(mockNotes);
        expect(svc.getNotes()).toEqual(mockNotes);
        expect(svc.getLibraryData()).toEqual({ notes: mockNotes });
        expect(dispatchSpy).toHaveBeenCalledTimes(1);
    });
});
