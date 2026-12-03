/**
 * libraryService.js
 * Servicio Central de Estado para "Mis Notas de Estudio" (/notas).
 *
 * Responsabilidades:
 * 1. Mantener el estado sincronizado de las notas del usuario autenticado.
 * 2. Comunicarse con el endpoint REST GET /api/library/notes.
 * 3. Emitir eventos reactivos cuando el listado de notas cambia.
 */
class LibraryService {
    constructor() {
        this.state = {
            notes: []
        };
        this.CONSTANTS = {
            EVENT_CHANGE: 'library:state-changed',
            EVENT_ERROR: 'library:error'
        };
    }

    /**
     * Inicializa el servicio cargando las notas del usuario autenticado.
     */
    async init() {
        if (typeof localStorage === 'undefined' || !localStorage.getItem('authToken')) return;
        try {
            await this.loadNotes();
        } catch (error) {
            console.error('📚 LibraryService Error:', error);
        }
    }

    /**
     * Obtiene las notas del usuario desde GET /api/library/notes.
     * @returns {Promise<Array>}
     */
    async loadNotes() {
        if (typeof localStorage === 'undefined' || !localStorage.getItem('authToken')) {
            this.state.notes = [];
            return [];
        }

        try {
            const apiUrl = (typeof window !== 'undefined' && window.AppConfig?.API_URL) || '';
            const response = await window.NetworkService.fetch(`${apiUrl}/api/library/notes`, {
                cache: 'no-cache'
            });

            if (!response.ok) {
                console.warn(`📚 LibraryService: Error cargando notas (HTTP ${response.status})`);
                return this.state.notes;
            }

            const payload = await response.json();
            this.state.notes = Array.isArray(payload)
                ? payload
                : (Array.isArray(payload?.notes) ? payload.notes : []);

            this._dispatchChange();
            return this.state.notes;
        } catch (error) {
            console.error('Error cargando notas:', error);
            this._dispatchError('No se pudieron cargar tus notas. Revisa tu conexión.');
            return this.state.notes;
        }
    }

    /**
     * Devuelve el listado actual de notas en memoria.
     * @returns {Array}
     */
    getNotes() {
        return this.state.notes;
    }

    /**
     * Devuelve la estructura de datos compatible para vistas de notas.
     * @returns {{ notes: Array }}
     */
    getLibraryData() {
        return { notes: this.state.notes };
    }

    _dispatchChange() {
        if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
        const detail = { notesCount: this.state.notes.length };
        const evt = typeof CustomEvent === 'function'
            ? new CustomEvent(this.CONSTANTS.EVENT_CHANGE, { detail })
            : { type: this.CONSTANTS.EVENT_CHANGE, detail };
        window.dispatchEvent(evt);
    }

    _dispatchError(msg) {
        if (typeof window !== 'undefined' && window.uiManager?.showToast) {
            window.uiManager.showToast(msg, 'error');
        } else {
            console.error('[LibraryService Error]', msg);
        }
    }
}

if (typeof window !== 'undefined') {
    window.libraryService = new LibraryService();
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { LibraryService };
}
