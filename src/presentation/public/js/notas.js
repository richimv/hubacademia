/**
 * notas.js
 * Controlador de arranque para la vista dedicada de Mis Notas (/notas).
 * Reutiliza RepasoNotesUI y LibraryService sin acoplarse al explorador de mazos.
 */
document.addEventListener('DOMContentLoaded', async () => {
    const loadingEl = document.getElementById('loading');
    const mainEl = document.getElementById('main-content');

    try {
        if (window.sessionManager && typeof window.sessionManager.initialize === 'function') {
            await window.sessionManager.initialize();
        }
    } catch (error) {
        console.warn('[Notas] Error inicializando sesión:', error);
    }

    if (loadingEl) loadingEl.style.display = 'none';
    if (mainEl) mainEl.style.display = 'block';

    try {
        if (window.repasoNotesUI && typeof window.repasoNotesUI.renderNotesBoard === 'function') {
            await window.repasoNotesUI.renderNotesBoard();
        }
    } catch (error) {
        console.error('[Notas] Error renderizando tablero de notas:', error);
    }

    if (window.sessionManager && typeof window.sessionManager.onStateChange === 'function') {
        window.sessionManager.onStateChange(() => {
            if (window.repasoNotesUI) {
                window.repasoNotesUI._hasLoadedOnce = false;
                window.repasoNotesUI.renderNotesBoard();
            }
        });
    }
});
