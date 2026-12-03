const db = require('../../infrastructure/database/db');

class LibraryRepository {
    // ==========================================
    // NOTAS DEL USUARIO (CRUD Completo)
    // ==========================================

    async saveNote(userId, { title, content, sourceType = 'manual', color = null }) {
        const query = `
            INSERT INTO user_notes (user_id, title, content, source_type, color)
            VALUES ($1, $2, $3, $4, $5)
            RETURNING id, user_id, title, content, source_type, color, created_at, updated_at;
        `;
        const { rows } = await db.query(query, [userId, title, content, sourceType, color]);
        return rows[0];
    }

    async getUserNotes(userId) {
        const query = `
            SELECT id, title, content, source_type, color, created_at, updated_at
            FROM user_notes
            WHERE user_id = $1
            ORDER BY updated_at DESC;
        `;
        const { rows } = await db.query(query, [userId]);
        return rows;
    }

    async updateNote(userId, noteId, { title, content, color }) {
        const query = `
            UPDATE user_notes
            SET title = COALESCE($3, title), content = COALESCE($4, content), color = COALESCE($5, color), updated_at = NOW()
            WHERE id = $1 AND user_id = $2
            RETURNING id, user_id, title, content, source_type, color, created_at, updated_at;
        `;
        const { rows } = await db.query(query, [noteId, userId, title, content, color]);
        return rows[0];
    }

    async deleteNote(userId, noteId) {
        const query = 'DELETE FROM user_notes WHERE id = $1 AND user_id = $2 RETURNING id;';
        const { rows } = await db.query(query, [noteId, userId]);
        return rows.length > 0;
    }
}

module.exports = LibraryRepository;
