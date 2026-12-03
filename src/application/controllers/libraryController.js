const LibraryRepository = require('../../domain/repositories/libraryRepository');
const libraryRepo = new LibraryRepository();

/**
 * Parsea un identificador entero positivo estricto desde parámetros de ruta.
 * @param {string|number} rawId
 * @returns {number|null}
 */
function parsePositiveIntId(rawId) {
    const normalized = String(rawId ?? '').trim();
    if (!/^\d+$/.test(normalized)) return null;
    const parsed = Number.parseInt(normalized, 10);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

// ==========================================
// NOTAS DEL USUARIO
// ==========================================

exports.saveNote = async (req, res) => {
    try {
        const userId = req.user.id;
        const { title, content, sourceType, color } = req.body || {};

        if (!content || String(content).trim() === '') {
            return res.status(400).json({ error: 'El contenido de la nota no puede estar vacío.' });
        }

        const type = sourceType || 'manual';
        let finalColor = color;
        if (!finalColor) {
            if (type === 'chat' || type === 'quiz') finalColor = '#3b82f6';
            else if (type === 'flashcard') finalColor = '#10b981';
            else finalColor = '#64748b';
        }

        const note = await libraryRepo.saveNote(userId, {
            title: title || 'Nota sin título',
            content: String(content).trim(),
            sourceType: type,
            color: finalColor
        });

        return res.status(201).json({ success: true, note });
    } catch (error) {
        console.error('Save note error:', error);
        return res.status(500).json({ error: 'Error al guardar la nota.' });
    }
};

exports.getNotes = async (req, res) => {
    try {
        const userId = req.user.id;
        const notes = await libraryRepo.getUserNotes(userId);
        return res.json(notes);
    } catch (error) {
        console.error('Get notes error:', error);
        return res.status(500).json({ error: 'Error al obtener las notas.' });
    }
};

exports.updateNote = async (req, res) => {
    try {
        const userId = req.user.id;
        const noteId = parsePositiveIntId(req.params.id);
        if (!noteId) {
            return res.status(400).json({ error: 'ID de nota inválido.' });
        }
        const { title, content, color } = req.body || {};

        const updated = await libraryRepo.updateNote(userId, noteId, { title, content, color });
        if (!updated) {
            return res.status(404).json({ error: 'Nota no encontrada.' });
        }
        return res.json({ success: true, note: updated });
    } catch (error) {
        console.error('Update note error:', error);
        return res.status(500).json({ error: 'Error al actualizar la nota.' });
    }
};

exports.deleteNote = async (req, res) => {
    try {
        const userId = req.user.id;
        const noteId = parsePositiveIntId(req.params.id);
        if (!noteId) {
            return res.status(400).json({ error: 'ID de nota inválido.' });
        }

        const deleted = await libraryRepo.deleteNote(userId, noteId);
        if (!deleted) {
            return res.status(404).json({ error: 'Nota no encontrada.' });
        }
        return res.status(204).send();
    } catch (error) {
        console.error('Delete note error:', error);
        return res.status(500).json({ error: 'Error al eliminar la nota.' });
    }
};
