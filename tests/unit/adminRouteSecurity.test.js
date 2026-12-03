/**
 * adminRouteSecurity.test.js
 *
 * Pruebas unitarias para validar la seguridad integral del panel de administración (/admin):
 * 1. Escudo Zero-Flicker y desacoplamiento de scripts/estilos eliminados en admin.html.
 * 2. Guardia de seguridad síncrono previo al renderizado en el navegador.
 * 3. Validación criptográfica de sesión y purga de DOM en admin.js.
 * 4. Bloqueo de fuga de publicaciones ocultas en el feed público del Boletín IA (/api/bulletin).
 * 5. Cabeceras estrictas de caché y noindex para /admin en vercel.json.
 */

const fs = require('fs');
const path = require('path');

const BulletinController = require('../../src/application/controllers/bulletinController');

describe('Seguridad Blindada de la Ruta Administrativa (/admin Zero-Flicker y Control de Acceso)', () => {
    let adminHtml;
    let adminJs;
    let vercelConfig;

    beforeAll(() => {
        adminHtml = fs.readFileSync(path.join(__dirname, '../../src/presentation/public/admin.html'), 'utf8');
        adminJs = fs.readFileSync(path.join(__dirname, '../../src/presentation/public/js/admin.js'), 'utf8');
        vercelConfig = JSON.parse(fs.readFileSync(path.join(__dirname, '../../vercel.json'), 'utf8'));
    });

    describe('1. Protección Zero-Flicker y Desacoplamiento en admin.html (Pre-Render)', () => {
        test('admin.html incluye el estilo bloqueante en <head> para evitar renderizado parcial', () => {
            expect(adminHtml).toContain('id="admin-shield-style"');
            expect(adminHtml).toContain('html { display: none !important; }');
        });

        test('admin.html ejecuta guard síncrono con verificación de JWT y redirección inmediata', () => {
            expect(adminHtml).toContain("localStorage.getItem('authToken')");
            expect(adminHtml).toContain("window.location.replace('/')");
            expect(adminHtml).toContain('hubacademia01@gmail.com');
        });

        test('admin.html prohíbe indexación y archivado en motores de búsqueda', () => {
            expect(adminHtml).toContain('content="noindex, nofollow, noarchive"');
        });

        test('admin.html está desacoplado de scripts/estilos eliminados y no enlaza a /dashboard', () => {
            expect(adminHtml).not.toContain('/js/ui/components.js');
            expect(adminHtml).not.toContain('/js/security.js');
            expect(adminHtml).not.toContain('/css/dashboard.css');
            expect(adminHtml).not.toContain('/js/services/analyticsApiService.js');
            expect(adminHtml).not.toContain('href="/dashboard"');
        });
    });

    describe('2. Verificación en JavaScript y Purga del DOM en caso no autorizado', () => {
        test('admin.js espera a sessionManager.initialize() y purga el DOM si no es admin', () => {
            expect(adminJs).toContain('window.sessionManager.initialize()');
            expect(adminJs).toContain("user.role !== 'admin'");
            expect(adminJs).toContain("document.body.innerHTML = ''");
            expect(adminJs).toContain("window.location.replace('/')");
        });

        test('admin.js solo retira el escudo admin-shield-style tras verificar rol admin', () => {
            expect(adminJs).toContain("document.getElementById('admin-shield-style')");
            expect(adminJs).toContain("document.documentElement.style.display = ''");
        });

        test('admin.js purga el DOM y redirige si loadAllData recibe 401/403/Unauthorized', () => {
            expect(adminJs).toContain("error.message.includes('401')");
            expect(adminJs).toContain("error.message.includes('403')");
            expect(adminJs).toContain("error.message === 'Unauthorized'");
        });
    });

    describe('3. Protección Backend contra Fuga de Publicaciones Ocultas en Feed Público (/api/bulletin)', () => {
        test('BulletinController.getFeed ignora includeHidden y aplica Cache-Control: no-store', async () => {
            const mockRepo = {
                findBulletin: jest.fn().mockResolvedValue([
                    { id: 1, title: 'Paper Público IA', resource_type: 'paper', visible: true, publish_in_bulletin: true }
                ])
            };
            const controller = new BulletinController(mockRepo);
            const req = {
                query: { type: 'paper', q: 'IA', includeHidden: 'true' },
                user: { id: 'student-123', role: 'student' }
            };
            const res = {
                set: jest.fn(),
                json: jest.fn(),
                status: jest.fn().mockReturnThis()
            };

            await controller.getFeed(req, res);

            expect(mockRepo.findBulletin).toHaveBeenCalledWith({ type: 'paper', query: 'IA' });
            expect(mockRepo.findBulletin.mock.calls[0][0]).not.toHaveProperty('includeHidden');
            expect(res.set).toHaveBeenCalledWith('Cache-Control', 'no-store');
            expect(res.json).toHaveBeenCalledWith([
                expect.objectContaining({ id: 1, visible: true, publish_in_bulletin: true })
            ]);
        });
    });

    describe('4. Configuración de Cabeceras en vercel.json', () => {
        test('vercel.json configura Cache-Control private no-store y X-Robots-Tag para /admin', () => {
            const adminRule = vercelConfig.headers.find(
                (h) => typeof h.source === 'string' && h.source.includes('admin') && h.headers?.some(hdr => hdr.key === 'X-Robots-Tag')
            );
            expect(adminRule).toBeDefined();

            const routePattern = new RegExp(`^${adminRule.source}$`);
            expect(routePattern.test('/admin')).toBe(true);
            expect(routePattern.test('/admin.html')).toBe(true);

            const cacheHeader = adminRule.headers.find(h => h.key === 'Cache-Control');
            expect(cacheHeader).toBeDefined();
            expect(cacheHeader.value).toContain('no-store');
            expect(cacheHeader.value).toContain('private');

            const robotsHeader = adminRule.headers.find(h => h.key === 'X-Robots-Tag');
            expect(robotsHeader).toBeDefined();
            expect(robotsHeader.value).toBe('noindex, nofollow, noarchive');
        });
    });
});
