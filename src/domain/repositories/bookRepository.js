const db = require('../../infrastructure/database/db');
const { BULLETIN_TYPES, normalizeResourceData } = require('../utils/resourcePolicy');

const globalBulletinCache = new Map();

/**
 * Repositorio exclusivo para publicaciones del Boletín IA (tabla `resources`, tipos `noticia` y `paper`).
 */
class BookRepository {
    constructor() {
        this.cache = globalBulletinCache;
        this.CACHE_TTL_MS = 5 * 60 * 1000;
    }

    clearCache() {
        this.cache.clear();
    }

    static clearCache() {
        globalBulletinCache.clear();
    }

    /**
     * Lista publicaciones del Boletín IA para administración (o público si includeHidden = false).
     */
    async findAll(filters = {}) {
        const { type, includeHidden = false } = filters;
        const isPublicCacheable = !includeHidden;
        const cacheKey = `bulletin_findAll_${type || 'all'}`;

        if (isPublicCacheable) {
            const cached = this.cache.get(cacheKey);
            if (cached && (Date.now() - cached.timestamp < this.CACHE_TTL_MS)) {
                return cached.data;
            }
        }

        const params = [];
        const conditions = [
            "r.publish_in_bulletin = true",
            "r.resource_type IN ('noticia', 'paper')"
        ];

        if (type && BULLETIN_TYPES.includes(type)) {
            params.push(type);
            conditions.push(`r.resource_type = $${params.length}`);
        }

        if (!includeHidden) {
            conditions.push('r.visible = true');
        }

        const query = `
            SELECT
                r.id, r.title, r.author, r.image_url, r.url, r.resource_type,
                r.is_premium, r.content_html, r.publish_in_bulletin, r.visible,
                r.open_directly, r.created_at
            FROM resources r
            WHERE ${conditions.join(' AND ')}
            ORDER BY r.created_at DESC, r.id DESC
        `;

        const { rows } = await db.query(query, params);
        if (isPublicCacheable) {
            this.cache.set(cacheKey, { timestamp: Date.now(), data: rows });
        }
        return rows;
    }

    /**
     * Feed editorial público: exige visible=true, publish_in_bulletin=true y tipo noticia/paper.
     */
    async findBulletin({ type, query = '' } = {}) {
        const params = [];
        const conditions = [
            'r.visible = true',
            'r.publish_in_bulletin = true',
            "r.resource_type IN ('noticia', 'paper')"
        ];

        if (BULLETIN_TYPES.includes(type)) {
            params.push(type);
            conditions.push('r.resource_type = $' + params.length);
        }

        if (query && String(query).trim()) {
            params.push('%' + String(query).trim().slice(0, 120) + '%');
            conditions.push('(r.title ILIKE $' + params.length + ' OR r.author ILIKE $' + params.length + ')');
        }

        const sql = `
            SELECT
                r.id, r.title, r.author, r.url, r.image_url, r.resource_type, r.created_at,
                LEFT(regexp_replace(COALESCE(r.content_html, ''), '<[^>]+>', ' ', 'g'), 220) AS excerpt
            FROM resources r
            WHERE ${conditions.join(' AND ')}
            ORDER BY r.created_at DESC, r.id DESC
            LIMIT 60
        `;

        const { rows } = await db.query(sql, params);
        return rows;
    }

    async findById(id) {
        const query = `
            SELECT
                id, title, author, image_url, url, resource_type,
                is_premium, content_html, publish_in_bulletin, visible,
                open_directly, created_at
            FROM resources
            WHERE id = $1 AND resource_type IN ('noticia', 'paper')
        `;
        const { rows } = await db.query(query, [id]);
        return rows[0] || null;
    }

    async create(rawData) {
        const data = normalizeResourceData(rawData);
        const {
            title,
            author = null,
            url,
            image_url = null,
            resource_type,
            content_html = null,
            visible = true
        } = data;

        const resourceId = `RES_${Date.now()}`;
        const { rows } = await db.query(
            `INSERT INTO resources (
                resource_id, title, author, url, image_url, resource_type,
                is_premium, content_html, publish_in_bulletin, visible, open_directly
            ) VALUES ($1, $2, $3, $4, $5, $6, false, $7, true, $8, true)
            RETURNING *`,
            [resourceId, title, author, url, image_url, resource_type, content_html, visible]
        );

        this.clearCache();
        return rows[0];
    }

    async update(id, rawData) {
        const data = normalizeResourceData(rawData, { partial: true });
        const fields = [];
        const params = [];

        if (data.title !== undefined) {
            params.push(data.title);
            fields.push(`title = $${params.length}`);
        }
        if (data.author !== undefined) {
            params.push(data.author);
            fields.push(`author = $${params.length}`);
        }
        if (data.url !== undefined) {
            params.push(data.url);
            fields.push(`url = $${params.length}`);
        }
        if (data.resource_type !== undefined) {
            params.push(data.resource_type);
            fields.push(`resource_type = $${params.length}`);
        }
        if (data.image_url !== undefined) {
            params.push(data.image_url);
            fields.push(`image_url = $${params.length}`);
        }
        if (data.content_html !== undefined) {
            params.push(data.content_html);
            fields.push(`content_html = $${params.length}`);
        }
        if (data.visible !== undefined) {
            params.push(Boolean(data.visible));
            fields.push(`visible = $${params.length}`);
        }

        // Siempre garantizar políticas editoriales del Boletín IA
        fields.push('publish_in_bulletin = true', 'is_premium = false', 'open_directly = true');

        params.push(id);
        const query = `UPDATE resources SET ${fields.join(', ')} WHERE id = $${params.length} RETURNING *`;
        const { rows } = await db.query(query, params);

        if (rows.length === 0) {
            throw new Error(`Publicación del boletín con ID ${id} no encontrada.`);
        }

        this.clearCache();
        return rows[0];
    }

    async delete(id) {
        const { rowCount } = await db.query('DELETE FROM resources WHERE id = $1', [id]);
        if (rowCount === 0) {
            throw new Error(`Publicación del boletín con ID ${id} no encontrada para eliminar.`);
        }
        this.clearCache();
        return { success: true };
    }
}

module.exports = BookRepository;
