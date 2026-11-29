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
        instance.service = { loadFullLibrary: jest.fn().mockResolvedValue({ notes: [] }), getLibraryData: () => ({ notes: [] }) };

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
        instance.service = { loadFullLibrary: jest.fn().mockResolvedValue({ notes: [] }), getLibraryData: () => ({ notes: [] }) };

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
        expect(createdModal.innerHTML).toContain('note-editor-hint');
        expect(createdModal.innerHTML).toContain("insertFormat('`', '`')");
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
});
