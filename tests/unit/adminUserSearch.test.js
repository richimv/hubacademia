/**
 * Unit tests for Admin Panel User Card Rendering & Email/Name/Role/Tier Search Filtering.
 * Executes real createAdminItemCardHTML and AdminManager directly from admin.js.
 */

const { AdminManager, createAdminItemCardHTML } = require('../../src/presentation/public/js/admin');

function createClassList() {
    const set = new Set();
    return {
        add: jest.fn((...c) => c.forEach(x => set.add(x))),
        remove: jest.fn((...c) => c.forEach(x => set.delete(x))),
        contains: jest.fn((c) => set.has(c))
    };
}

describe('Admin Panel - Búsqueda y Filtrado de Usuarios por Correo, Nombre, Rol y Plan', () => {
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

    test('createAdminItemCardHTML incluye data-email, data-name, data-role y data-tier en tarjetas de alumnos', () => {
        const student = {
            id: 'usr_123',
            name: 'Carlos Mendoza',
            email: 'carlos.mendoza@universidad.edu.pe',
            subscriptionTier: 'advanced',
            subscriptionStatus: 'active',
            subscriptionExpiresAt: '2026-12-31T00:00:00.000Z'
        };

        const cardHtml = createAdminItemCardHTML(student, 'student', `(${student.email})`);

        expect(cardHtml).toContain('data-email="carlos.mendoza@universidad.edu.pe"');
        expect(cardHtml).toContain('data-name="Carlos Mendoza"');
        expect(cardHtml).toContain('data-role="student"');
        expect(cardHtml).toContain('data-tier="advanced"');
        expect(cardHtml).toContain('carlos.mendoza@universidad.edu.pe');
        expect(cardHtml).toContain('ADVANCED');
        expect(cardHtml).toContain('ACTIVE');
    });

    test('_createTabHeaderHTML asigna placeholder de correo/nombre y filtros de rol/plan únicamente a tab-students', () => {
        const manager = Object.create(AdminManager.prototype);
        manager.tabSortState = { 'tab-students': 'date-desc', 'tab-bulletin': 'date-desc' };

        const studentsHeader = manager._createTabHeaderHTML('student', 'Añadir Alumno', 'tab-students');
        const bulletinHeader = manager._createTabHeaderHTML('bulletin', 'Nueva Publicación', 'tab-bulletin');

        expect(studentsHeader).toContain('placeholder="Buscar por nombre o correo..."');
        expect(studentsHeader).toContain('admin-role-filter');
        expect(studentsHeader).toContain('admin-tier-filter');
        expect(studentsHeader).toContain("openGenericModal('admin')");
        expect(bulletinHeader).toContain('placeholder="Buscar..."');
        expect(bulletinHeader).not.toContain('admin-role-filter');
    });

    test('applySearchFilterForTab filtra tarjetas reales por prefijo, dominio, rol, plan y estado vacío', () => {
        const makeUserCard = (name, email, { role = 'student', tier = 'basic', extraText = 'basic active' } = {}) => ({
            dataset: { email, name, role, tier },
            textContent: `${name} (${email}) ${extraText}`,
            style: { display: '' }
        });

        const anaCard = makeUserCard('Ana García', 'ana.garcia@medicina.pe', { role: 'student', tier: 'basic' });
        const carlosCard = makeUserCard('Carlos Mendoza', 'carlos.mendoza@universidad.edu.pe', { role: 'student', tier: 'advanced', extraText: 'advanced active' });
        const adminCard = makeUserCard('Soporte Admin', 'hubacademia01@gmail.com', { role: 'admin', tier: 'admin', extraText: 'ADMIN' });
        const cards = [anaCard, carlosCard, adminCard];

        const searchInput = { value: '' };
        let emptyStateEl = null;

        const tabContent = {
            querySelector: jest.fn((sel) => {
                if (sel === '.admin-search-input') return searchInput;
                if (sel === '.search-empty-state') return emptyStateEl;
                return null;
            }),
            querySelectorAll: jest.fn((sel) => (sel === '.admin-item-card, .item-card' ? cards : [])),
            appendChild: jest.fn((node) => { emptyStateEl = node; })
        };

        global.document = {
            getElementById: jest.fn((id) => (id === 'tab-students' ? tabContent : null)),
            createElement: jest.fn(() => ({
                className: '',
                textContent: '',
                style: { display: '' },
                classList: createClassList()
            }))
        };

        const manager = Object.create(AdminManager.prototype);
        manager.tabSortState = { 'tab-students': 'date-desc' };
        manager.searchState = { 'tab-students': { search: 'ana', filter: 'all', role: 'all', tier: 'all' } };

        // Prefijo de correo / nombre
        manager.applySearchFilterForTab('tab-students');
        expect(anaCard.style.display).toBe('');
        expect(carlosCard.style.display).toBe('none');
        expect(adminCard.style.display).toBe('none');

        // Dominio del correo
        manager.searchState['tab-students'].search = 'medicina.pe';
        manager.applySearchFilterForTab('tab-students');
        expect(anaCard.style.display).toBe('');
        expect(carlosCard.style.display).toBe('none');

        // Filtro por rol admin
        manager.searchState['tab-students'] = { search: '', filter: 'all', role: 'admin', tier: 'all' };
        manager.applySearchFilterForTab('tab-students');
        expect(anaCard.style.display).toBe('none');
        expect(carlosCard.style.display).toBe('none');
        expect(adminCard.style.display).toBe('');

        // Filtro por plan advanced
        manager.searchState['tab-students'] = { search: '', filter: 'all', role: 'student', tier: 'advanced' };
        manager.applySearchFilterForTab('tab-students');
        expect(anaCard.style.display).toBe('none');
        expect(carlosCard.style.display).toBe('');
        expect(adminCard.style.display).toBe('none');

        // Sin resultados -> genera emptyState con mensaje
        manager.searchState['tab-students'] = { search: 'inexistente@nope.com', filter: 'all', role: 'all', tier: 'all' };
        manager.applySearchFilterForTab('tab-students');
        expect(cards.every(c => c.style.display === 'none')).toBe(true);
        expect(emptyStateEl).not.toBeNull();
        expect(emptyStateEl.textContent).toContain('inexistente@nope.com');
    });
});
