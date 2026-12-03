/**
 * studyNavigationAndNotesPage.test.js
 * Verifica la reorganización arquitectónica:
 *  - Retiro de simulators.html / js/simulatorsHub.js y redirecciones 301 en vercel.json y server.js
 *  - Página independiente /notas (notas.html + js/notas.js) sin explorador de mazos
 *  - Limpieza de repaso.html / repaso.js / deck-explorer.js
 *  - Enlaces unificados hacia /notas y /pricing (Pases de Estudio)
 */
const fs = require('fs');
const path = require('path');

describe('Reorganización de Navegación, /notas y Pases de Estudio', () => {
    const rootDir = path.join(__dirname, '../..');
    const publicDir = path.join(rootDir, 'src/presentation/public');

    test('simulators.html y js/simulatorsHub.js fueron retirados y tienen redirección 301 en vercel.json y server.js', () => {
        expect(fs.existsSync(path.join(publicDir, 'simulators.html'))).toBe(false);
        expect(fs.existsSync(path.join(publicDir, 'js/simulatorsHub.js'))).toBe(false);

        const vercel = JSON.parse(fs.readFileSync(path.join(rootDir, 'vercel.json'), 'utf8'));
        expect(Array.isArray(vercel.redirects)).toBe(true);
        expect(vercel.redirects).toEqual(expect.arrayContaining([
            expect.objectContaining({ source: '/simulators', destination: '/simulator-dashboard', permanent: true }),
            expect.objectContaining({ source: '/notes', destination: '/notas', permanent: true })
        ]));

        const serverSrc = fs.readFileSync(path.join(rootDir, 'src/infrastructure/config/server.js'), 'utf8');
        expect(serverSrc).toContain("'/notas'");
        expect(serverSrc).toContain("'/simulators'");
        expect(serverSrc).toContain("res.redirect(301, '/notas')");
    });

    test('notas.html y js/notas.js existen como página independiente sin TinyMCE ni explorador de mazos', () => {
        const notasHtmlPath = path.join(publicDir, 'notas.html');
        const notasJsPath = path.join(publicDir, 'js/notas.js');
        const notasCssPath = path.join(publicDir, 'css/notas.css');
        expect(fs.existsSync(notasHtmlPath)).toBe(true);
        expect(fs.existsSync(notasJsPath)).toBe(true);
        expect(fs.existsSync(notasCssPath)).toBe(true);

        const notasHtml = fs.readFileSync(notasHtmlPath, 'utf8');
        expect(notasHtml).toContain('data-workspace="notes"');
        expect(notasHtml).toContain('id="notes-view"');
        expect(notasHtml).toContain('/css/notas.css');
        expect(notasHtml).toContain('/js/ui/repasoNotesUI.js');
        expect(notasHtml).toContain('/js/notas.js');
        expect(notasHtml).not.toContain('explorer-sidebar');
        expect(notasHtml).not.toContain('tinymce');
        expect(notasHtml).not.toContain('/css/repaso.css');
        expect(notasHtml).not.toContain('/css/workspace-repaso.css');
        expect(notasHtml).not.toContain('/css/components.css');
        expect(notasHtml).not.toContain('/css/dashboard.css');
        expect(notasHtml).not.toContain('/js/ui/components.js');
        expect(notasHtml).not.toContain('/js/services/analyticsApiService.js');

        const notasCss = fs.readFileSync(notasCssPath, 'utf8');
        expect(notasCss).toContain('#note-modal-overlay .note-modal');
        expect(notasCss).toContain('max-width: 840px');
        expect(notasCss).toContain('line-height: 1.72');
    });

    test('repaso.html, repaso.js y deck-explorer.js ya no contienen la pestaña Notas y redirigen enlaces antiguos a /notas', () => {
        const repasoHtml = fs.readFileSync(path.join(publicDir, 'repaso.html'), 'utf8');
        const repasoJs = fs.readFileSync(path.join(publicDir, 'js/repaso.js'), 'utf8');
        const explorerJs = fs.readFileSync(path.join(publicDir, 'js/deck-explorer.js'), 'utf8');

        expect(repasoHtml).not.toContain('data-repaso-view="notes"');
        expect(repasoHtml).not.toContain('id="notes-view"');
        expect(repasoHtml).not.toContain('repasoNotesUI.js');
        expect(repasoJs).toContain("window.location.replace('/notas')");
        expect(repasoJs).toContain("window.location.href = '/notas'");
        expect(explorerJs).not.toContain("id: 'NOTES'");
    });

    test('pricing.html presenta Pases de Estudio con los 4 módulos incluidos y conserva contratos de checkout', () => {
        const pricingHtml = fs.readFileSync(path.join(publicDir, 'pricing.html'), 'utf8');
        expect(pricingHtml).toContain('class="pricing-suite-strip"');
        expect(pricingHtml).toContain('/simulator-dashboard?context=EDUCACION');
        expect(pricingHtml).toContain('/simulator-dashboard?context=MEDICINA');
        expect(pricingHtml).toContain('/repaso');
        expect(pricingHtml).toContain('/notas');
        expect(pricingHtml).toContain('id="plan-card-basic"');
        expect(pricingHtml).toContain('id="plan-card-advanced"');
        expect(pricingHtml).toContain('id="btn-plan-basic"');
        expect(pricingHtml).toContain('id="btn-plan-advanced"');
    });

    test('workspace-shell.js, sidebar.js, studyTutorView.js y tutor scripts apuntan a /notas y /pricing sin libraryUI', () => {
        const workspaceShell = fs.readFileSync(path.join(publicDir, 'js/ui/workspace-shell.js'), 'utf8');
        const sidebar = fs.readFileSync(path.join(publicDir, 'js/ui/sidebar.js'), 'utf8');
        const tutorView = fs.readFileSync(path.join(publicDir, 'js/ui/studyTutorView.js'), 'utf8');
        const quizTutor = fs.readFileSync(path.join(publicDir, 'js/quiz-tutor.js'), 'utf8');
        const tutorChat = fs.readFileSync(path.join(publicDir, 'js/tutor-chat.js'), 'utf8');

        expect(fs.existsSync(path.join(publicDir, 'js/ui/libraryUI.js'))).toBe(false);
        expect(workspaceShell).toContain("['notes', '/notas', 'Notas']");
        expect(workspaceShell).toContain("['pricing', '/pricing', 'Pases']");
        expect(workspaceShell).not.toContain('dashboard:');
        expect(workspaceShell).not.toContain('resource:');
        expect(sidebar).toContain('href="/notas"');
        expect(tutorView).toContain('href="/notas"');
        expect(quizTutor).toContain("window.location.href = '/notas'");
        expect(tutorChat).toContain("window.location.href = '/notas'");
    });
});
