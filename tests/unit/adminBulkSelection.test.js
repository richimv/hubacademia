/**
 * Unit tests for Admin Panel Bulk Selection (visible-only + Shift+Click),
 * Confirmation Message Generation, Bulletin Filters & Self-Contained Card Generation.
 * Executes real logic directly from admin.js (zero dependency on deleted components.js).
 */

const {
    AdminManager,
    ADMIN_BULLETIN_TYPES,
    createAdminItemCardHTML
} = require('../../src/presentation/public/js/admin');

function createClassList(initial = []) {
    const set = new Set(initial);
    return {
        add: jest.fn((...cls) => cls.forEach(c => set.add(c))),
        remove: jest.fn((...cls) => cls.forEach(c => set.delete(c))),
        contains: jest.fn((c) => set.has(c))
    };
}

function createCardAndCheckbox({ id, name, type = 'bulletin', resourceType = 'paper', visible = true }) {
    const card = {
        style: { display: visible ? '' : 'none' },
        dataset: { email: '', name, resourceType, publication: 'bulletin', role: '', tier: '' },
        textContent: name,
        querySelector: jest.fn((sel) => (sel === 'h3' ? { textContent: name } : null))
    };
    const checkbox = {
        checked: false,
        dataset: { id: String(id), type },
        classList: createClassList(['admin-item-checkbox']),
        closest: jest.fn((sel) => (sel === '.admin-item-card, .item-card' ? card : null))
    };
    return { card, checkbox };
}

describe('Panel de Gestión Minimalista - Selección Masiva, Tarjetas y Filtros de Boletín IA', () => {
    beforeAll(() => {
        global.document = {
            addEventListener: jest.fn(),
            querySelector: jest.fn(),
            querySelectorAll: jest.fn(() => [])
        };
        global.window = {
            resolveImageUrl: (url) => url
        };
    });

    function setupBulkDom(items) {
        const containerListeners = {};
        const mainContainer = {
            addEventListener: jest.fn((event, handler) => {
                if (!containerListeners[event]) containerListeners[event] = [];
                containerListeners[event].push(handler);
            })
        };
        const bar = { classList: createClassList() };
        const barText = { textContent: '' };
        const modalStub = { addEventListener: jest.fn() };
        const activeTab = {
            contains: jest.fn((node) => items.some(it => it.checkbox === node)),
            querySelector: jest.fn((sel) => {
                const match = sel.match(/data-id="([^"]+)"/);
                if (match) {
                    const found = items.find(it => it.checkbox.dataset.id === match[1]);
                    return found ? found.checkbox : null;
                }
                return null;
            }),
            querySelectorAll: jest.fn((sel) => {
                if (sel === '.admin-item-checkbox') return items.map(it => it.checkbox);
                if (sel === '.admin-item-card, .item-card') return items.map(it => it.card);
                return [];
            })
        };

        global.document = {
            getElementById: jest.fn((id) => {
                if (id === 'admin-main-container') return mainContainer;
                if (id === 'admin-bulk-actions-bar') return bar;
                if (id === 'bulk-actions-text') return barText;
                return null;
            }),
            querySelector: jest.fn((sel) => {
                if (sel === '.tab-content.active') return activeTab;
                if (sel === '.admin-tabs') return { addEventListener: jest.fn() };
                return null;
            }),
            querySelectorAll: jest.fn((sel) => {
                if (sel === '.admin-item-checkbox') return items.map(it => it.checkbox);
                return [];
            }),
            createElement: jest.fn(() => ({ className: '', textContent: '', style: { display: '' } })),
            addEventListener: jest.fn()
        };

        const manager = Object.create(AdminManager.prototype);
        manager.selectedIds = [];
        manager.selectedType = '';
        manager.lastCheckedCheckbox = null;
        manager.genericForm = modalStub;
        manager.genericModal = modalStub;
        manager.searchState = { 'tab-bulletin': { search: '', filter: 'all' } };
        manager.tabSortState = { 'tab-bulletin': 'date-desc' };
        manager.setupMainContainerDelegation = jest.fn();
        manager.setupEventListeners();

        return { manager, containerListeners, bar, barText, activeTab };
    }

    describe('1. Tarjetas Autocontenidas en admin.js (createAdminItemCardHTML)', () => {
        test('ADMIN_BULLETIN_TYPES restringe estrictamente las publicaciones a noticia y paper', () => {
            expect(ADMIN_BULLETIN_TYPES.map(t => t.id)).toEqual(['noticia', 'paper']);
        });

        test('renderiza tarjetas de Boletín IA (noticia y paper) con atributos editoriales y visibilidad', () => {
            const paperCard = createAdminItemCardHTML({
                id: 'bul-1',
                title: 'Avances en IA Diagnóstica',
                author: 'Nature Medicine',
                resource_type: 'paper',
                publish_in_bulletin: true,
                visible: true
            }, 'bulletin', 'por Nature Medicine');

            const newsCard = createAdminItemCardHTML({
                id: 'bul-2',
                title: 'Nueva guía de IA educativa',
                author: 'UNESCO',
                resource_type: 'noticia',
                publish_in_bulletin: true,
                visible: false
            }, 'bulletin', 'por UNESCO');

            expect(paperCard).toContain('data-resource-type="paper"');
            expect(paperCard).toContain('data-publication="bulletin"');
            expect(paperCard).toContain('Boletín IA');
            expect(paperCard).toContain('Paper');
            expect(paperCard).toContain('fa-eye');

            expect(newsCard).toContain('data-resource-type="noticia"');
            expect(newsCard).toContain('Noticia');
            expect(newsCard).toContain('fa-eye-slash');
        });

        test('renderiza tarjetas de casuísticas con código, dominio, conteo de preguntas y fallback de título', () => {
            const fullCaseHtml = createAdminItemCardHTML({
                id: 'case-123',
                code: 'CASO-01',
                title: 'Lectura Comprensiva y Comprensión del Entorno',
                description_text: '<p>En una sesión de 3er grado...</p>',
                domain: 'education',
                questions_count: 3
            }, 'case');

            expect(fullCaseHtml).not.toContain('undefined');
            expect(fullCaseHtml).toContain('Lectura Comprensiva');
            expect(fullCaseHtml).toContain('CASO-01');
            expect(fullCaseHtml).toContain('Educación Docente');
            expect(fullCaseHtml).toContain('3 preguntas vinculadas');

            const fallbackCaseHtml = createAdminItemCardHTML({
                id: 'case-456',
                code: 'CASO-MED-99',
                title: null,
                description_text: 'Paciente varón de 45 años que acude a emergencia con dolor torácico...',
                domain: 'medicine',
                questions_count: 1
            }, 'case');

            expect(fallbackCaseHtml).not.toContain('undefined');
            expect(fallbackCaseHtml).toContain('Caso: CASO-MED-99');
            expect(fallbackCaseHtml).toContain('Salud Profesional');
            expect(fallbackCaseHtml).toContain('1 pregunta vinculada');
        });

        test('renderiza tarjetas de preguntas con dominio, tema, insignia de casuística y orden', () => {
            const questionHtml = createAdminItemCardHTML({
                id: 101,
                question_text: 'Lee la siguiente situación y responda las preguntas: Una mañana soleada...',
                domain: 'education',
                target: 'ASCENSO',
                topic: 'Pedagogía',
                case_id: 'case-abc-123',
                case_code: 'CASO-EBR-01',
                case_order: 1,
                case_title: 'Situación de Aprendizaje al Aire Libre'
            }, 'question');

            expect(questionHtml).not.toContain('undefined');
            expect(questionHtml).toContain('EDUCACIÓN • ASCENSO');
            expect(questionHtml).toContain('Pedagogía');
            expect(questionHtml).toContain('CASO-EBR-01');
            expect(questionHtml).toContain('Preg. #1');
            expect(questionHtml).toContain('Caso: <strong>Situación de Aprendizaje al Aire Libre</strong>');
        });
    });

    describe('2. Selección Masiva Real (Shift + Clic, selectVisibleItems y clearBulkSelection)', () => {
        test('Shift + Clic delegado selecciona rango visible omitiendo elementos ocultos', () => {
            const items = [
                createCardAndCheckbox({ id: '1', name: 'Paper 1', resourceType: 'paper', visible: true }),
                createCardAndCheckbox({ id: '2', name: 'Noticia Oculta 2', resourceType: 'noticia', visible: false }),
                createCardAndCheckbox({ id: '3', name: 'Noticia Oculta 3', resourceType: 'noticia', visible: false }),
                createCardAndCheckbox({ id: '4', name: 'Paper 4', resourceType: 'paper', visible: true }),
                createCardAndCheckbox({ id: '5', name: 'Paper 5', resourceType: 'paper', visible: true })
            ];

            const { manager, containerListeners, bar, barText } = setupBulkDom(items);
            const clickHandler = containerListeners.click.find(Boolean);
            expect(typeof clickHandler).toBe('function');

            items[0].checkbox.checked = true;
            clickHandler({ target: items[0].checkbox, shiftKey: false });
            expect(manager.selectedIds).toEqual(['1']);

            items[3].checkbox.checked = true;
            clickHandler({ target: items[3].checkbox, shiftKey: true });

            expect(manager.selectedIds).toEqual(['1', '4']);
            expect(items[1].checkbox.checked).toBe(false);
            expect(items[2].checkbox.checked).toBe(false);
            expect(bar.classList.add).toHaveBeenCalledWith('active');
            expect(barText.textContent).toBe('2 elementos seleccionados');
        });

        test('selectVisibleItems marca únicamente elementos visibles y clearBulkSelection limpia todo', () => {
            const items = [
                createCardAndCheckbox({ id: '1', name: 'Paper 1', visible: true }),
                createCardAndCheckbox({ id: '2', name: 'Noticia Oculta', visible: false }),
                createCardAndCheckbox({ id: '4', name: 'Paper 4', visible: true }),
                createCardAndCheckbox({ id: '5', name: 'Paper 5', visible: true })
            ];
            const { manager, bar } = setupBulkDom(items);

            manager.selectVisibleItems();

            expect(manager.selectedIds).toEqual(['1', '4', '5']);
            expect(items[1].checkbox.checked).toBe(false);
            expect(bar.classList.add).toHaveBeenCalledWith('active');

            manager.clearBulkSelection();

            expect(manager.selectedIds).toEqual([]);
            expect(items.every(i => !i.checkbox.checked)).toBe(true);
            expect(bar.classList.remove).toHaveBeenCalledWith('active');
        });
    });

    describe('3. Construcción Real del Mensaje Transparente en handleBulkDelete()', () => {
        test('handleBulkDelete construye la lista de títulos y etiqueta amigable "Boletín IA"', async () => {
            const items = [
                createCardAndCheckbox({ id: '1', name: 'Paper de Cardiología 2026', type: 'bulletin', visible: true }),
                createCardAndCheckbox({ id: '4', name: 'Paper de Neumología', type: 'bulletin', visible: true })
            ];
            const { manager } = setupBulkDom(items);
            manager.selectedIds = ['1', '4'];
            manager.selectedType = 'bulletin';

            global.window.confirmationModal = {
                show: jest.fn().mockResolvedValue(false)
            };

            await manager.handleBulkDelete();

            expect(global.window.confirmationModal.show).toHaveBeenCalledTimes(1);
            const [confirmMsg, title] = global.window.confirmationModal.show.mock.calls[0];
            expect(title).toBe('Eliminación Masiva');
            expect(confirmMsg).toContain('2 elementos de tipo "Boletín IA"');
            expect(confirmMsg).toContain('• Paper de Cardiología 2026');
            expect(confirmMsg).toContain('• Paper de Neumología');
            expect(confirmMsg).toContain('Esta acción no se puede deshacer');
        });
    });

    describe('4. Filtros Reales de Boletín IA en displayBulletin y applySearchFilterForTab', () => {
        test('displayBulletin muestra únicamente tipos noticia/paper, sin Drive Sync ni recursos legacy', () => {
            const items = [
                createCardAndCheckbox({ id: '1', name: 'Paper IA Clínica', resourceType: 'paper', visible: true }),
                createCardAndCheckbox({ id: '2', name: 'Noticia MINEDU', resourceType: 'noticia', visible: true })
            ];

            let bulletinHtml = '';
            const tabBulletin = {
                set innerHTML(val) { bulletinHtml = val; },
                get innerHTML() { return bulletinHtml; },
                querySelector: jest.fn(() => null),
                querySelectorAll: jest.fn((sel) => (sel === '.admin-item-card, .item-card' ? items.map(i => i.card) : [])),
                appendChild: jest.fn()
            };

            global.document = {
                getElementById: jest.fn((id) => (id === 'tab-bulletin' ? tabBulletin : null)),
                createElement: jest.fn(() => ({ className: '', textContent: '', style: { display: '' } }))
            };

            const manager = Object.create(AdminManager.prototype);
            manager.tabSortState = { 'tab-bulletin': 'date-desc' };
            manager.searchState = { 'tab-bulletin': { search: '', filter: 'paper' } };
            manager.allBulletinItems = [
                { id: '1', title: 'Paper IA Clínica', author: 'Autor', resource_type: 'paper', created_at: '2026-01-01' }
            ];

            manager.displayBulletin();

            expect(bulletinHtml).toContain('value="noticia"');
            expect(bulletinHtml).toContain('value="paper"');
            expect(bulletinHtml).not.toContain('drive-sync');
            expect(bulletinHtml).not.toContain('value="book"');
            expect(bulletinHtml).not.toContain('value="norma"');
            expect(bulletinHtml).not.toContain('value="guia"');
            expect(bulletinHtml).not.toContain('value="video"');
            expect(items[0].card.style.display).toBe('');
            expect(items[1].card.style.display).toBe('none');
        });
    });
});
