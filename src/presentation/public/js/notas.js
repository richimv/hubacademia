/**
 * notas.js
 * Controlador de arranque para la vista dedicada de Mis Notas (/notas).
 * Reutiliza RepasoNotesUI y LibraryService sin acoplarse al explorador de mazos.
 */
async function renderNotesSafe() {
    try {
        if (window.repasoNotesUI && typeof window.repasoNotesUI.renderNotesBoard === 'function') {
            await window.repasoNotesUI.renderNotesBoard();
        }
    } catch (error) {
        console.error('[Notas] Error renderizando tablero de notas:', error);
    }
}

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

    let lastAuthSnapshot = !!localStorage.getItem('authToken');
    await renderNotesSafe();

    if (window.sessionManager && typeof window.sessionManager.onStateChange === 'function') {
        window.sessionManager.onStateChange(async () => {
            const currentAuth = !!localStorage.getItem('authToken');
            if (currentAuth === lastAuthSnapshot && window.repasoNotesUI?._hasLoadedOnce) {
                return;
            }
            lastAuthSnapshot = currentAuth;
            if (window.repasoNotesUI) {
                window.repasoNotesUI._hasLoadedOnce = false;
            }
            await renderNotesSafe();
        });
    }
});
