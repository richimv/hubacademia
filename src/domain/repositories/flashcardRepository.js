const db = require('../../infrastructure/database/db');

class FlashcardRepository {
    /**
     * Ejecuta una unidad de trabajo dentro de una transacción PostgreSQL si el pool está disponible.
     * Si se ejecuta con db.query mockeado sin pool.connect, delega directamente con client = null.
     *
     * @param {Function} work - Callback asíncrono que recibe el cliente transaccional (o null)
     * @returns {Promise<*>}
     */
    async runInTransaction(work) {
        if (typeof db.pool === 'function') {
            const pool = db.pool();
            if (pool && typeof pool.connect === 'function') {
                const client = await pool.connect();
                try {
                    await client.query('BEGIN');
                    const result = await work(client);
                    await client.query('COMMIT');
                    return result;
                } catch (error) {
                    await client.query('ROLLBACK').catch(() => {});
                    throw error;
                } finally {
                    client.release();
                }
            }
        }
        return await work(null);
    }

    /**
     * Ejecuta una consulta primaria con fallback seguro dentro o fuera de una transacción
     * usando SAVEPOINT para evitar abortar la transacción PostgreSQL (25P02).
     */
    async _runWithFallback(client, primaryFn, shouldFallback, fallbackFn) {
        if (!client) {
            try {
                return await primaryFn();
            } catch (error) {
                if (shouldFallback(error)) {
                    return await fallbackFn(error);
                }
                throw error;
            }
        }

        const savepointName = `sp_${Math.random().toString(36).slice(2, 10)}`;
        await client.query(`SAVEPOINT ${savepointName}`);
        try {
            const result = await primaryFn();
            await client.query(`RELEASE SAVEPOINT ${savepointName}`);
            return result;
        } catch (error) {
            await client.query(`ROLLBACK TO SAVEPOINT ${savepointName}`).catch(() => {});
            await client.query(`RELEASE SAVEPOINT ${savepointName}`).catch(() => {});
            if (shouldFallback(error)) {
                return await fallbackFn(error);
            }
            throw error;
        }
    }

    async getDecks(userId, parentId = null) {
        if (userId === 'GUEST') {
            return [];
        }

        const buildQuery = (orderByClause) => `
            SELECT 
                d.id, d.name, d.type, d.icon, d.color, d.source_module, d.parent_id,
                COALESCE(d.category, 'General') as category,
                d.is_public, d.saves_count, d.likes_count, d.cloned_from_id,
                COUNT(uf.id) as total_cards,
                COUNT(uf.id) FILTER (WHERE uf.next_review_at <= NOW()) as due_cards,
                (SELECT COUNT(*) FROM decks children WHERE children.parent_id = d.id) as children_count,
                ROUND((COUNT(uf.id) FILTER (WHERE uf.interval_days > 21)::float / NULLIF(COUNT(uf.id), 0)) * 100) as mastery_percentage
            FROM decks d
            LEFT JOIN user_flashcards uf ON d.id = uf.deck_id
            WHERE d.user_id = $1 AND d.type <> 'SYSTEM'
            ${parentId ? 'AND d.parent_id = $2' : 'AND d.parent_id IS NULL'}
            GROUP BY d.id ${orderByClause}
        `;

        const params = parentId ? [userId, parentId] : [userId];
        try {
            const result = await db.query(buildQuery('ORDER BY COALESCE(d.updated_at, d.created_at) DESC, d.created_at DESC'), params);
            return result.rows;
        } catch (error) {
            if (error.code === '42703') {
                const fallbackResult = await db.query(buildQuery('ORDER BY d.created_at DESC'), params);
                return fallbackResult.rows;
            }
            throw error;
        }
    }

    async getAllUserDecks(userId) {
        if (userId === 'GUEST') {
            return [];
        }

        const buildQuery = (orderByClause) => `
            SELECT 
                d.id, d.name, d.type, d.icon, d.color, d.source_module, d.parent_id,
                COALESCE(d.category, 'General') as category,
                d.is_public, d.saves_count, d.likes_count, d.cloned_from_id,
                COUNT(uf.id) as total_cards,
                COUNT(uf.id) FILTER (WHERE uf.next_review_at <= NOW()) as due_cards,
                (SELECT COUNT(*) FROM decks children WHERE children.parent_id = d.id) as children_count,
                ROUND((COUNT(uf.id) FILTER (WHERE uf.interval_days > 21)::float / NULLIF(COUNT(uf.id), 0)) * 100) as mastery_percentage
            FROM decks d
            LEFT JOIN user_flashcards uf ON d.id = uf.deck_id
            WHERE d.user_id = $1 AND d.type <> 'SYSTEM'
            GROUP BY d.id 
            ${orderByClause}
        `;

        try {
            const result = await db.query(buildQuery('ORDER BY COALESCE(d.updated_at, d.created_at) DESC, d.created_at DESC'), [userId]);
            return result.rows;
        } catch (error) {
            if (error.code === '42703') {
                const fallbackResult = await db.query(buildQuery('ORDER BY d.created_at DESC'), [userId]);
                return fallbackResult.rows;
            }
            throw error;
        }
    }

    async getDeckById(userId, deckId, client = null) {
        const executor = client || db;
        const query = `
            SELECT 
                d.id, d.name, d.type, d.icon, d.color, d.source_module, d.parent_id,
                COALESCE(d.category, 'General') as category,
                d.is_public, d.saves_count, d.likes_count, d.cloned_from_id,
                COUNT(uf.id) as total_cards,
                COUNT(uf.id) FILTER (WHERE uf.next_review_at <= NOW()) as due_cards,
                (SELECT COUNT(*) FROM decks children WHERE children.parent_id = d.id) as children_count,
                ROUND((COUNT(uf.id) FILTER (WHERE uf.interval_days > 21)::float / NULLIF(COUNT(uf.id), 0)) * 100) as mastery_percentage
            FROM decks d
            LEFT JOIN user_flashcards uf ON d.id = uf.deck_id
            WHERE ${userId === 'GUEST' ? 'd.is_public = true' : "d.user_id = $1 AND d.type <> 'SYSTEM'"} AND d.id = ${userId === 'GUEST' ? '$1' : '$2'}
            GROUP BY d.id
        `;
        const params = userId === 'GUEST' ? [deckId] : [userId, deckId];
        const result = await executor.query(query, params);
        return result.rows[0];
    }

    async createDeck(userId, name, type = 'USER', sourceModule = 'MANUAL', icon = '📚', parentId = null, color = null, category = 'General', options = {}) {
        const { isPublic = false, clonedFromId = null, client = null } = options || {};
        const executor = client || db;
        const safeCategory = category || 'General';
        const safeIsPublic = Boolean(isPublic);

        const primaryInsert = async () => {
            const query = `
                INSERT INTO decks (user_id, name, type, source_module, icon, parent_id, color, category, is_public, cloned_from_id, updated_at)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
                RETURNING id, name, icon, color, parent_id, category, is_public, cloned_from_id, created_at, updated_at
            `;
            const result = await executor.query(query, [
                userId,
                name,
                type,
                sourceModule,
                icon,
                parentId,
                color,
                safeCategory,
                safeIsPublic,
                clonedFromId
            ]);
            return result.rows[0];
        };

        const isLegacySchemaError = (error) => {
            if (!error) return false;
            if (error.code === '42703') return true;
            // Compatibilidad temporal si la BD aún tiene cloned_from_id como INTEGER antes de ejecutar la migración SQL
            return Boolean(clonedFromId && (error.code === '22P02' || error.code === '42804'));
        };

        return await this._runWithFallback(
            client,
            primaryInsert,
            isLegacySchemaError,
            async (err) => {
                if (clonedFromId && (err.code === '22P02' || err.code === '42804')) {
                    console.warn('⚠️ [FlashcardRepository] decks.cloned_from_id requiere migración a UUID (20261129_deck_clone_hardening.sql). Usando fallback sin cloned_from_id.');
                }
                const fallbackQuery = `
                    INSERT INTO decks (user_id, name, type, source_module, icon, parent_id, color, category, is_public)
                    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
                    RETURNING id, name, icon, color, parent_id, category, is_public, created_at
                `;
                const fallbackResult = await executor.query(fallbackQuery, [
                    userId,
                    name,
                    type,
                    sourceModule,
                    icon,
                    parentId,
                    color,
                    safeCategory,
                    safeIsPublic
                ]);
                return fallbackResult.rows[0];
            }
        );
    }

    async updateDeck(userId, deckId, name, icon, color = null, category = 'General', options = {}) {
        const { isPublic, client = null } = options || {};
        const executor = client || db;
        const safeCategory = category || 'General';
        const hasVisibilityChange = typeof isPublic === 'boolean';

        const executeUpdate = async (includeUpdatedAt) => {
            const setParts = ['name = $3', 'icon = $4', 'color = $5', 'category = $6'];
            const params = [userId, deckId, name, icon, color, safeCategory];

            if (hasVisibilityChange) {
                params.push(isPublic);
                setParts.push(`is_public = $${params.length}`);
            }
            if (includeUpdatedAt) {
                setParts.push('updated_at = NOW()');
            }

            const returningCols = includeUpdatedAt
                ? 'id, name, icon, color, category, is_public, updated_at'
                : 'id, name, icon, color, category, is_public';

            const query = `
                UPDATE decks
                SET ${setParts.join(', ')}
                WHERE id = $2 AND user_id = $1
                RETURNING ${returningCols}
            `;
            const result = await executor.query(query, params);

            if (result.rows.length > 0) {
                await executor.query(
                    `UPDATE user_flashcards SET topic = $1 WHERE deck_id = $2 AND user_id = $3`,
                    [name, deckId, userId]
                );
            }

            return result.rows[0];
        };

        return await this._runWithFallback(
            client,
            () => executeUpdate(true),
            (error) => error && error.code === '42703',
            () => executeUpdate(false)
        );
    }

    async updateDeckVisibility(userId, deckId, isPublic, category = null) {
        const executeVisibilityUpdate = async (includeUpdatedAt) => {
            const setParts = ['is_public = $3'];
            const params = [userId, deckId, Boolean(isPublic)];

            if (includeUpdatedAt) {
                setParts.push('updated_at = NOW()');
            }
            if (category) {
                params.push(category);
                setParts.push(`category = $${params.length}`);
            }

            const categorySelect = category ? 'category' : "COALESCE(category, 'General') as category";
            const returningCols = includeUpdatedAt
                ? `id, is_public, ${categorySelect}, updated_at`
                : `id, is_public, ${categorySelect}`;

            const query = `
                UPDATE decks
                SET ${setParts.join(', ')}
                WHERE id = $2 AND user_id = $1
                RETURNING ${returningCols}
            `;
            const result = await db.query(query, params);
            return result.rows[0];
        };

        try {
            return await executeVisibilityUpdate(true);
        } catch (error) {
            if (error.code === '42703') {
                return await executeVisibilityUpdate(false);
            }
            throw error;
        }
    }

    async getPublicDecks(page = 1, limit = 20, category = 'ALL', userId = null) {
        const offset = (page - 1) * limit;
        const safeCategory = category || 'ALL';
        const hasAuthenticatedUser = Boolean(userId && userId !== 'GUEST');

        const buildQuery = ({ includeUpdatedAt, matchClonedByUuid }) => {
            const alreadyClonedExpr = hasAuthenticatedUser
                ? (matchClonedByUuid
                    ? `EXISTS (
                        SELECT 1 FROM decks ud
                        WHERE ud.user_id = $4
                          AND (ud.cloned_from_id = d.id OR (ud.cloned_from_id IS NULL AND ud.name = LEFT(d.name, 93) || ' (Clon)'))
                    ) as already_cloned`
                    : `EXISTS (
                        SELECT 1 FROM decks ud
                        WHERE ud.user_id = $4
                          AND ud.name = LEFT(d.name, 93) || ' (Clon)'
                    ) as already_cloned`)
                : 'false as already_cloned';

            const updatedAtCol = includeUpdatedAt ? ', d.updated_at' : '';
            const orderBy = includeUpdatedAt
                ? 'ORDER BY COALESCE(d.updated_at, d.created_at) DESC, d.created_at DESC'
                : 'ORDER BY d.created_at DESC';

            return `
                SELECT 
                    d.id, d.name, d.icon, d.color, COALESCE(d.category, 'General') as category,
                    d.saves_count, d.likes_count, d.created_at${updatedAtCol},
                    (SELECT COUNT(*) FROM user_flashcards uf WHERE uf.deck_id = d.id) as total_cards,
                    ${alreadyClonedExpr}
                FROM decks d
                WHERE d.is_public = true AND ($3 = 'ALL' OR COALESCE(d.category, 'General') = $3)
                ${orderBy}
                LIMIT $1 OFFSET $2
            `;
        };

        const params = hasAuthenticatedUser
            ? [limit, offset, safeCategory, userId]
            : [limit, offset, safeCategory];

        try {
            const result = await db.query(buildQuery({ includeUpdatedAt: true, matchClonedByUuid: true }), params);
            return result.rows;
        } catch (error) {
            if (error.code === '42703' || error.code === '42883' || error.code === '22P02') {
                const fallbackResult = await db.query(buildQuery({ includeUpdatedAt: false, matchClonedByUuid: false }), params);
                return fallbackResult.rows;
            }
            throw error;
        }
    }

    async incrementDeckSaves(deckId, client = null) {
        const executor = client || db;
        const query = `UPDATE decks SET saves_count = COALESCE(saves_count, 0) + 1 WHERE id = $1`;
        await executor.query(query, [deckId]);
    }

    async createFlashcardsManualBatch(userId, deckId, cards, client = null) {
        if (!cards || cards.length === 0) return { inserted: 0 };
        const executor = client || db;

        const deckQuery = `SELECT name FROM decks WHERE id = $1`;
        const deckRes = await executor.query(deckQuery, [deckId]);
        const deckName = deckRes.rows[0]?.name || 'Manual Import';

        const existingQuery = `
            SELECT front_content FROM user_flashcards 
            WHERE user_id = $1 AND deck_id = $2
        `;
        const existingRes = await executor.query(existingQuery, [userId, deckId]);
        const existingFronts = new Set(existingRes.rows.map(r => String(r.front_content || '').trim()));

        const values = [];
        const placeholders = [];
        let insertCount = 0;

        cards.forEach((c, idx) => {
            const front = String(c.front || '').trim();
            const back = String(c.back || '').trim();

            if (!front && !c.image_url) return;
            if (front && existingFronts.has(front)) return;
            if (front) existingFronts.add(front);

            const sortOrder = Number.isInteger(c.sort_order) ? c.sort_order : idx;
            const offset = insertCount * 11;
            placeholders.push(`($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5}, $${offset + 6}, $${offset + 7}, $${offset + 8}, $${offset + 9}, $${offset + 10}, $${offset + 11})`);
            values.push(
                userId,
                deckId,
                front,
                back,
                deckName,
                new Date(),
                c.image_url || null,
                c.explanation_image_url || null,
                c.audioUrlFront || null,
                c.audioUrlBack || null,
                sortOrder
            );
            insertCount++;
        });

        if (insertCount === 0) return { inserted: 0 };

        const query = `
            INSERT INTO user_flashcards (user_id, deck_id, front_content, back_content, topic, created_at, image_url, explanation_image_url, audio_url_frente, audio_url_dorso, sort_order)
            VALUES ${placeholders.join(', ')}
        `;

        await executor.query(query, values);
        return { inserted: insertCount };
    }

    async checkExistingFlashcards(userId, deckId, fronts = []) {
        if (!fronts || fronts.length === 0) return [];

        const query = `
            SELECT front_content FROM user_flashcards
            WHERE user_id = $1 AND deck_id = $2 AND front_content = ANY($3::text[])
        `;
        const result = await db.query(query, [userId, deckId, fronts]);
        return result.rows.map(r => r.front_content);
    }

    async getDueFlashcards(userId, deckId = null) {
        let query = `
            SELECT * FROM user_flashcards
            WHERE user_id = $1 
            AND next_review_at <= NOW()
        `;
        const params = [userId];

        if (deckId) {
            query += ` AND deck_id = $2`;
            params.push(deckId);
        }

        query += ` ORDER BY sort_order ASC, next_review_at ASC LIMIT 50`;

        const result = await db.query(query, params);
        return result.rows;
    }

    async updateFlashcard(cardId, interval, ef, reps, nextDate, lastQuality = 0) {
        const query = `
            UPDATE user_flashcards
            SET interval_days = $2, easiness_factor = $3, repetition_number = $4, 
                next_review_at = $5, last_reviewed_at = NOW(), last_quality = $6
            WHERE id = $1
        `;
        await db.query(query, [cardId, interval, ef, reps, nextDate, lastQuality]);
    }

    async getFlashcardById(cardId) {
        const query = `SELECT * FROM user_flashcards WHERE id = $1`;
        const result = await db.query(query, [cardId]);
        return result.rows[0];
    }

    async getDeckCards(deckId, client = null) {
        const executor = client || db;
        const query = `
            SELECT * FROM user_flashcards 
            WHERE deck_id = $1 
            ORDER BY sort_order ASC, created_at DESC
        `;
        const result = await executor.query(query, [deckId]);
        return result.rows;
    }

    async touchDeck(deckId, client = null) {
        if (!deckId) return;
        const executor = client || db;
        try {
            await executor.query('UPDATE decks SET updated_at = NOW() WHERE id = $1', [deckId]);
        } catch (e) {
            // Silencioso si la columna updated_at no existe o fallo temporal
        }
    }

    async createFlashcard(userId, deckId, front, back, imageUrl = null, backImageUrl = null, audioUrlFront = null, audioUrlBack = null, ttsLangFront = 'es-ES', ttsLangBack = 'es-ES', hideTextFront = false, hideTextBack = false) {
        const query = `
            INSERT INTO user_flashcards (user_id, deck_id, front_content, back_content, topic, interval_days, easiness_factor, repetition_number, next_review_at, image_url, explanation_image_url, audio_url_frente, audio_url_dorso, tts_lang_frente, tts_lang_dorso, hide_text_frente, hide_text_dorso)
            VALUES (
                $1, $2, $3, $4, 
                COALESCE((SELECT name FROM decks WHERE id = $2), 'GENERAL'), 
                0, 2.5, 0, NOW(), $5, $6, $7, $8, $9, $10, $11, $12
            )
            RETURNING id, front_content, back_content, topic, image_url, explanation_image_url, audio_url_frente, audio_url_dorso, tts_lang_frente, tts_lang_dorso, hide_text_frente, hide_text_dorso
        `;
        const result = await db.query(query, [userId, deckId, front, back, imageUrl, backImageUrl, audioUrlFront, audioUrlBack, ttsLangFront, ttsLangBack, hideTextFront, hideTextBack]);
        return result.rows[0];
    }

    async updateFlashcardContent(userId, cardId, front, back, imageUrl = null, backImageUrl = null, audioUrlFront = null, audioUrlBack = null, ttsLangFront = 'es-ES', ttsLangBack = 'es-ES', hideTextFront = false, hideTextBack = false) {
        const query = `
            UPDATE user_flashcards 
            SET front_content = $3, back_content = $4, image_url = $5, explanation_image_url = $6, audio_url_frente = $7, audio_url_dorso = $8, tts_lang_frente = $9, tts_lang_dorso = $10, hide_text_frente = $11, hide_text_dorso = $12
            WHERE id = $2 AND user_id = $1
            RETURNING id, front_content, back_content, image_url, explanation_image_url, audio_url_frente, audio_url_dorso, tts_lang_frente, tts_lang_dorso, hide_text_frente, hide_text_dorso
        `;
        const result = await db.query(query, [userId, cardId, front, back, imageUrl, backImageUrl, audioUrlFront, audioUrlBack, ttsLangFront, ttsLangBack, hideTextFront, hideTextBack]);
        return result.rows[0];
    }

    async deleteFlashcard(userId, cardId) {
        const query = `DELETE FROM user_flashcards WHERE id = $1 AND user_id = $2`;
        await db.query(query, [cardId, userId]);
    }

    async updateFlashcardsOrder(userId, deckId, sortedIds) {
        if (!sortedIds || sortedIds.length === 0) return;

        const checkQuery = `SELECT id FROM decks WHERE id = $1 AND user_id = $2`;
        const checkRes = await db.query(checkQuery, [deckId, userId]);
        if (checkRes.rows.length === 0) throw new Error('Deck not found or access denied');

        const valuesClause = sortedIds.map((_, index) => `($${index * 2 + 1}::uuid, $${index * 2 + 2}::int)`).join(', ');
        const params = [];
        sortedIds.forEach((id, index) => {
            params.push(id, index);
        });

        params.push(deckId, userId);
        const deckIdParamIndex = params.length - 1;
        const userIdParamIndex = params.length;

        const batchQuery = `
            UPDATE user_flashcards AS uf
            SET sort_order = v.ord
            FROM (VALUES ${valuesClause}) AS v(id, ord)
            WHERE uf.id = v.id AND uf.deck_id = $${deckIdParamIndex} AND uf.user_id = $${userIdParamIndex}
        `;

        await db.query(batchQuery, params);
    }

    async deleteBulkFlashcards(userId, cardIds) {
        if (!cardIds || cardIds.length === 0) return;
        const query = `DELETE FROM user_flashcards WHERE id = ANY($1::uuid[]) AND user_id = $2`;
        await db.query(query, [cardIds, userId]);
    }

    async deleteDeck(userId, deckId) {
        const fetchTreeQuery = `
            WITH RECURSIVE deck_tree AS (
                SELECT id, 1 as depth FROM decks WHERE id = $1 AND user_id = $2
                UNION ALL
                SELECT d.id, dt.depth + 1 FROM decks d
                INNER JOIN deck_tree dt ON d.parent_id = dt.id
                WHERE d.user_id = $2
            )
            SELECT id FROM deck_tree ORDER BY depth DESC;
        `;

        try {
            const { rows } = await db.query(fetchTreeQuery, [deckId, userId]);

            if (rows.length === 0) return;

            const deckIds = rows.map(row => row.id).filter(Boolean);
            await db.query('DELETE FROM decks WHERE id = ANY($1::uuid[]) AND user_id = $2', [deckIds, userId]);
        } catch (error) {
            console.error('Error deleting deck tree:', error);
            throw error;
        }
    }

    /**
     * Bloquea la fila del usuario (SELECT ... FOR UPDATE) dentro de la transacción de clonación
     * para serializar solicitudes concurrentes y prevenir condiciones de carrera en límites y créditos.
     */
    async lockUserForClone(userId, client = null) {
        const executor = client || db;
        const lockSuffix = client ? ' FOR UPDATE' : '';

        return await this._runWithFallback(
            client,
            async () => {
                const res = await executor.query(`
                    SELECT id, role, subscription_tier, subscription_status,
                           usage_count, max_free_limit, daily_clone_usage, last_usage_reset
                    FROM public.users
                    WHERE id = $1${lockSuffix}
                `, [userId]);
                return res.rows[0] || null;
            },
            (error) => error && error.code === '42703',
            async () => {
                const fallbackRes = await executor.query(`
                    SELECT id, role, subscription_tier, subscription_status,
                           usage_count, max_free_limit, last_usage_reset
                    FROM public.users
                    WHERE id = $1${lockSuffix}
                `, [userId]);
                const row = fallbackRes.rows[0];
                return row ? { ...row, daily_clone_usage: null } : null;
            }
        );
    }

    /**
     * Registra de forma atómica el consumo de cuota diaria de clonación y, para cuentas Free,
     * descuenta 1 crédito/vida con guarda condicional contra sobreconsumo.
     */
    async recordCloneQuotaUsage(userId, {
        incrementDailyClone = false,
        incrementFreeUsage = false,
        todayDate = null,
        resetDailyCounters = false
    } = {}, client = null) {
        if (!incrementDailyClone && !incrementFreeUsage) {
            return { updated: true, row: null };
        }

        const executor = client || db;
        const resolvedDate = todayDate || new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Lima' });

        const executeUpdate = async (includeDailyCloneColumn) => {
            const setParts = [];
            const params = [userId];

            if (resetDailyCounters && includeDailyCloneColumn) {
                params.push(resolvedDate);
                setParts.push(
                    'daily_ai_usage = 0',
                    'daily_rag_usage = 0',
                    'daily_simulator_usage = 0',
                    'daily_import_usage = 0',
                    `daily_clone_usage = ${incrementDailyClone ? 1 : 0}`,
                    `last_usage_reset = $${params.length}`
                );
            } else if (incrementDailyClone && includeDailyCloneColumn) {
                setParts.push('daily_clone_usage = COALESCE(daily_clone_usage, 0) + 1');
            }

            if (incrementFreeUsage) {
                setParts.push('usage_count = COALESCE(usage_count, 0) + 1');
            }

            if (setParts.length === 0) {
                return { updated: true, row: null };
            }

            const whereParts = ['id = $1'];
            if (incrementFreeUsage) {
                whereParts.push('COALESCE(usage_count, 0) + 1 <= COALESCE(max_free_limit, 10)');
            }

            const returningCols = includeDailyCloneColumn
                ? 'usage_count, COALESCE(max_free_limit, 10) AS max_free_limit, COALESCE(daily_clone_usage, 0) AS daily_clone_usage'
                : 'usage_count, COALESCE(max_free_limit, 10) AS max_free_limit';

            const result = await executor.query(`
                UPDATE public.users
                SET ${setParts.join(', ')}
                WHERE ${whereParts.join(' AND ')}
                RETURNING ${returningCols}
            `, params);

            return {
                updated: result.rows.length > 0,
                row: result.rows[0] || null
            };
        };

        return await this._runWithFallback(
            client,
            () => executeUpdate(true),
            (error) => error && error.code === '42703',
            () => executeUpdate(false)
        );
    }

    async getPublicDeckForClone(publicDeckId, client = null) {
        const executor = client || db;
        const result = await executor.query(
            `SELECT id, user_id, name, icon, color, COALESCE(category, 'General') as category, is_public FROM decks WHERE id = $1 AND is_public = true`,
            [publicDeckId]
        );
        return result.rows[0] || null;
    }

    async hasUserClonedDeck(userId, sourceDeckId, cloneName = null, client = null) {
        const executor = client || db;

        return await this._runWithFallback(
            client,
            async () => {
                const result = await executor.query(
                    `SELECT id FROM decks
                     WHERE user_id = $1
                       AND (cloned_from_id = $2 OR (cloned_from_id IS NULL AND $3::text IS NOT NULL AND name = $3))
                     LIMIT 1`,
                    [userId, sourceDeckId, cloneName]
                );
                return result.rows.length > 0;
            },
            (error) => error && (error.code === '42703' || error.code === '42883' || error.code === '22P02'),
            async () => {
                if (!cloneName) return false;
                const fallbackResult = await executor.query(
                    `SELECT id FROM decks WHERE user_id = $1 AND name = $2 LIMIT 1`,
                    [userId, cloneName]
                );
                return fallbackResult.rows.length > 0;
            }
        );
    }

    async countDailyClones(userId, client = null) {
        const executor = client || db;

        return await this._runWithFallback(
            client,
            async () => {
                const result = await executor.query(
                    `SELECT COUNT(*)::int as count
                     FROM decks
                     WHERE user_id = $1
                       AND (cloned_from_id IS NOT NULL OR name LIKE '% (Clon)')
                       AND (created_at AT TIME ZONE 'America/Lima')::date = (NOW() AT TIME ZONE 'America/Lima')::date`,
                    [userId]
                );
                return parseInt(result.rows[0]?.count || 0, 10);
            },
            (error) => error && error.code === '42703',
            async () => {
                const fallbackResult = await executor.query(
                    `SELECT COUNT(*)::int as count
                     FROM decks
                     WHERE user_id = $1
                       AND name LIKE '% (Clon)'
                       AND (created_at AT TIME ZONE 'America/Lima')::date = (NOW() AT TIME ZONE 'America/Lima')::date`,
                    [userId]
                );
                return parseInt(fallbackResult.rows[0]?.count || 0, 10);
            }
        );
    }

    async isMediaInUse(url) {
        const cardsQuery = `SELECT count(*) FROM user_flashcards WHERE image_url = $1 OR explanation_image_url = $1 OR audio_url_frente = $1 OR audio_url_dorso = $1`;
        const cardsRes = await db.query(cardsQuery, [url]);
        return parseInt(cardsRes.rows[0].count, 10) > 0;
    }

    async getCardsImages(userId, cardIds) {
        if (!cardIds || cardIds.length === 0) return [];
        const query = `
            SELECT image_url, explanation_image_url, audio_url_frente, audio_url_dorso 
            FROM user_flashcards 
            WHERE id = ANY($1::uuid[]) AND user_id = $2
            AND (image_url IS NOT NULL OR explanation_image_url IS NOT NULL OR audio_url_frente IS NOT NULL OR audio_url_dorso IS NOT NULL);
        `;
        const { rows } = await db.query(query, [cardIds, userId]);
        return rows;
    }

    async getDeckTreeImages(userId, deckId) {
        const query = `
            WITH RECURSIVE deck_tree AS (
                SELECT id FROM decks WHERE id = $1 AND user_id = $2
                UNION ALL
                SELECT d.id FROM decks d
                INNER JOIN deck_tree dt ON d.parent_id = dt.id
                WHERE d.user_id = $2
            )
            SELECT 
                uf.image_url, 
                uf.explanation_image_url,
                uf.audio_url_frente,
                uf.audio_url_dorso
            FROM deck_tree dt
            LEFT JOIN user_flashcards uf ON dt.id = uf.deck_id
            WHERE (uf.image_url IS NOT NULL OR uf.explanation_image_url IS NOT NULL OR uf.audio_url_frente IS NOT NULL OR uf.audio_url_dorso IS NOT NULL);
        `;
        const { rows } = await db.query(query, [deckId, userId]);
        return rows;
    }
}

module.exports = new FlashcardRepository();
