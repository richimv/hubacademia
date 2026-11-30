const User = require('../models/user');
const db = require('../../infrastructure/database/db');
const crypto = require('crypto');
const { FREE_PLAN_CONFIG } = require('../../infrastructure/config/limits');
const { isValidUsageColumn } = require('../utils/securityUtils');

class UserRepository {
    // Helper privado para mapear fila de DB a Modelo
    _mapRowToUser(row) {
        if (!row) return null;
        const user = new User(
            row.id,
            row.email,
            row.password_hash,
            row.role,
            row.name,
            row.subscription_status,
            row.payment_id,
            row.usage_count,
            row.max_free_limit,
            row.subscription_tier,
            row.subscription_expires_at,
            row.daily_simulator_usage,
            row.daily_ai_usage,
            0, // daily_arena_usage removed
            row.last_usage_reset,
            row.last_name_change_at,
            row.monthly_flashcards_usage,
            row.daily_import_usage,
            row.last_free_renewal,
            row.daily_rag_usage,
            row.avatar_url
        );
        user.dailyCloneUsage = Number(row.daily_clone_usage) || 0;
        return user;
    }

    async findByEmail(email) {
        const res = await db.query('SELECT * FROM users WHERE email = $1', [email.toLowerCase()]);
        return this._mapRowToUser(res.rows[0]);
    }

    async findById(id) {
        const res = await db.query('SELECT * FROM users WHERE id = $1', [id]);
        return this._mapRowToUser(res.rows[0]);
    }

    /**
     * Obtiene únicamente las columnas de perfil y cuotas requeridas por checkLimitsMiddleware.
     * @param {string} userId - UUID del usuario
     * @returns {Promise<Object|null>}
     */
    async findLimitsProfileById(userId) {
        if (!userId) return null;
        try {
            const result = await db.query(`
                SELECT
                    role,
                    subscription_tier,
                    subscription_status,
                    usage_count,
                    max_free_limit,
                    subscription_expires_at,
                    daily_ai_usage,
                    daily_rag_usage,
                    monthly_flashcards_usage,
                    daily_simulator_usage,
                    daily_import_usage,
                    daily_clone_usage,
                    last_usage_reset,
                    last_free_renewal
                FROM public.users
                WHERE id = $1
            `, [userId]);
            return result.rows[0] || null;
        } catch (error) {
            if (error.code === '42703') {
                const fallbackResult = await db.query(`
                    SELECT
                        role,
                        subscription_tier,
                        subscription_status,
                        usage_count,
                        max_free_limit,
                        subscription_expires_at,
                        daily_ai_usage,
                        daily_rag_usage,
                        monthly_flashcards_usage,
                        daily_simulator_usage,
                        daily_import_usage,
                        last_usage_reset,
                        last_free_renewal
                    FROM public.users
                    WHERE id = $1
                `, [userId]);
                const row = fallbackResult.rows[0];
                return row ? { ...row, daily_clone_usage: 0 } : null;
            }
            console.error('❌ [UserRepository] Error en findLimitsProfileById:', error.message);
            throw error;
        }
    }

    /**
     * Rebaja una suscripción expirada a plan gratuito con 10 vidas de fidelización.
     * @param {string} userId - UUID del usuario
     * @returns {Promise<boolean>}
     */
    async expireSubscription(userId) {
        if (!userId) throw new Error('userId es requerido para expireSubscription');
        try {
            const maxLives = FREE_PLAN_CONFIG?.MAX_LIVES || 10;
            const result = await db.query(`
                UPDATE public.users
                SET subscription_tier = 'free',
                    subscription_status = 'expired',
                    usage_count = 0,
                    max_free_limit = $2,
                    last_free_renewal = CURRENT_TIMESTAMP
                WHERE id = $1
            `, [userId, maxLives]);
            return result.rowCount > 0;
        } catch (error) {
            console.error('❌ [UserRepository] Error en expireSubscription:', error.message);
            throw error;
        }
    }

    /**
     * Reinicia contadores diarios de uso (y opcionalmente monthly_flashcards_usage) junto con last_usage_reset.
     * @param {string} userId - UUID del usuario
     * @param {Object|Array<string>|string} [fields={}] - Fecha o campos de cuota a reiniciar
     * @returns {Promise<boolean>}
     */
    async resetDailyUsage(userId, fields = {}) {
        if (!userId) throw new Error('userId es requerido para resetDailyUsage');
        try {
            const allowedResetColumns = [
                'daily_ai_usage',
                'daily_rag_usage',
                'daily_simulator_usage',
                'daily_import_usage',
                'daily_clone_usage',
                'monthly_flashcards_usage'
            ];

            let todayDate = null;
            let columnsToReset = [
                'daily_ai_usage',
                'daily_rag_usage',
                'daily_simulator_usage',
                'daily_import_usage',
                'daily_clone_usage'
            ];

            if (typeof fields === 'string') {
                todayDate = fields;
            } else if (Array.isArray(fields)) {
                const filtered = fields.filter(col => allowedResetColumns.includes(col));
                if (filtered.length > 0) columnsToReset = filtered;
            } else if (fields && typeof fields === 'object') {
                todayDate = fields.last_usage_reset || fields.lastUsageReset || fields.todayDate || null;
                const explicitCols = Object.keys(fields).filter(key => allowedResetColumns.includes(key));
                if (explicitCols.length > 0) {
                    columnsToReset = explicitCols;
                } else if (fields.includeMonthlyFlashcards === true || fields.resetMonthlyFlashcards === true) {
                    columnsToReset = [...columnsToReset, 'monthly_flashcards_usage'];
                }
            }

            if (!todayDate) {
                todayDate = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Lima' });
            }

            const buildSetClauses = (cols) => [...cols.map(col => `${col} = 0`), 'last_usage_reset = $1'];

            try {
                const result = await db.query(
                    `UPDATE public.users SET ${buildSetClauses(columnsToReset).join(', ')} WHERE id = $2`,
                    [todayDate, userId]
                );
                return result.rowCount > 0;
            } catch (colError) {
                if (colError.code === '42703' && columnsToReset.includes('daily_clone_usage')) {
                    const fallbackCols = columnsToReset.filter(col => col !== 'daily_clone_usage');
                    const fallbackResult = await db.query(
                        `UPDATE public.users SET ${buildSetClauses(fallbackCols).join(', ')} WHERE id = $2`,
                        [todayDate, userId]
                    );
                    return fallbackResult.rowCount > 0;
                }
                throw colError;
            }
        } catch (error) {
            console.error('❌ [UserRepository] Error en resetDailyUsage:', error.message);
            throw error;
        }
    }

    /**
     * Reinicia el contador mensual de generación de flashcards para el usuario.
     * @param {string} userId - UUID del usuario
     * @param {string} [currentMonth] - Mes actual YYYY-MM
     * @returns {Promise<{reset: boolean, month: string}>}
     */
    async resetMonthlyFlashcards(userId, currentMonth = null) {
        if (!userId) throw new Error('userId es requerido para resetMonthlyFlashcards');
        try {
            const normalizedMonth = typeof currentMonth === 'string' && currentMonth.trim()
                ? currentMonth.trim().slice(0, 7)
                : new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Lima' }).slice(0, 7);

            const result = await db.query(
                `UPDATE public.users SET monthly_flashcards_usage = 0 WHERE id = $1`,
                [userId]
            );
            return { reset: result.rowCount > 0, month: normalizedMonth };
        } catch (error) {
            console.error('❌ [UserRepository] Error en resetMonthlyFlashcards:', error.message);
            throw error;
        }
    }

    /**
     * Renueva las vidas gratuitas de un usuario elegible de forma atómica cada 30 días (mensual).
     * La regla de negocio se orquesta desde UsageService; el repositorio
     * mantiene aquí el acceso SQL a la tabla users.
     *
     * @param {string} userId - UUID del usuario
     * @returns {Promise<boolean>} true si se actualizó la fila
     */
    async renewFreeLivesIfNeeded(userId) {
        const maxLives = FREE_PLAN_CONFIG?.MAX_LIVES || 10;
        const result = await db.query(`
            UPDATE public.users
            SET usage_count = 0,
                max_free_limit = $2,
                last_free_renewal = CURRENT_TIMESTAMP
            WHERE id = $1
              AND subscription_tier = 'free'
              AND (
                   last_free_renewal IS NULL
                   OR (last_free_renewal AT TIME ZONE 'America/Lima')::date
                      <= ((NOW() AT TIME ZONE 'America/Lima') - INTERVAL '30 days')::date
              )
        `, [userId, maxLives]);

        return result.rowCount > 0;
    }

    /**
     * Alias de retrocompatibilidad para renewFreeLivesIfNeeded
     */
    async renewWeeklyLivesIfNeeded(userId) {
        return this.renewFreeLivesIfNeeded(userId);
    }

    /**
     * Reserva vidas gratuitas con una única operación condicional para impedir
     * que solicitudes concurrentes sobrepasen el límite.
     */
    async consumeFreeUsage(userId, amount = 1) {
        const result = await db.query(`
            UPDATE public.users
            SET usage_count = COALESCE(usage_count, 0) + $2
            WHERE id = $1
              AND COALESCE(usage_count, 0) + $2 <= COALESCE(max_free_limit, 10)
            RETURNING usage_count, COALESCE(max_free_limit, 10) AS max_free_limit
        `, [userId, amount]);

        if (result.rows.length > 0) {
            return {
                allowed: true,
                usage: result.rows[0].usage_count,
                limit: result.rows[0].max_free_limit
            };
        }

        const current = await db.query(`
            SELECT COALESCE(usage_count, 0) AS usage_count,
                   COALESCE(max_free_limit, 10) AS max_free_limit
            FROM public.users
            WHERE id = $1
        `, [userId]);

        if (current.rows.length === 0) throw new Error('Usuario no encontrado');
        return {
            allowed: false,
            usage: current.rows[0].usage_count,
            limit: current.rows[0].max_free_limit
        };
    }

    /**
     * Incrementa de forma atómica una columna de uso validada contra lista blanca.
     */
    async incrementUsageColumn(userId, columnName, amount = 1) {
        if (!isValidUsageColumn(columnName)) {
            throw new Error(`Invalid usage column: ${columnName}`);
        }
        const safeAmount = Math.max(1, parseInt(amount, 10) || 1);
        const col = columnName.trim();
        await db.query(
            `UPDATE public.users SET ${col} = COALESCE(${col}, 0) + $2 WHERE id = $1`,
            [userId, safeAmount]
        );
    }

    async findByRole(role) {
        const res = await db.query(`SELECT * FROM users WHERE role = $1 ORDER BY name`, [role]);
        return res.rows.map(row => this._mapRowToUser(row));
    }

    async create(userData) {
        const { email, name, role = 'student', id: externalId = null, avatar_url = null } = userData;

        // Placeholder criptográfico ligero (sin bloqueo CPU de bcrypt, dado que el login es OAuth/Supabase)
        const passwordHash = `oauth_sha256_${crypto.createHash('sha256').update(crypto.randomBytes(32)).digest('hex')}`;
        const id = externalId || crypto.randomUUID();

        try {
            const queryText = 'SELECT * FROM sp_register_user($1, $2, $3, $4, $5, $6)';
            const values = [id, name, email.toLowerCase(), passwordHash, role, avatar_url];
            const res = await db.query(queryText, values);

            if (res.rows.length > 0) return this._mapRowToUser(res.rows[0]);
        } catch (dbError) {
            if (dbError.code === '42883' || dbError.message.includes('function sp_register_user')) {
                console.warn('⚠️ sp_register_user no encontrada. Usando SQL manual con resolución de conflictos...');

                const manualQuery = `
                    INSERT INTO public.users (id, name, email, password_hash, role, avatar_url, subscription_status, subscription_tier, usage_count, max_free_limit, last_usage_reset, last_free_renewal, updated_at)
                    VALUES ($1, $2, $3, $4, $5, $6, 'pending', 'free', 0, 10, CURRENT_DATE, NOW(), NOW())
                    ON CONFLICT (email) 
                    DO UPDATE SET 
                        id = EXCLUDED.id,
                        name = COALESCE(NULLIF(TRIM(public.users.name), ''), EXCLUDED.name),
                        role = CASE 
                            WHEN EXCLUDED.role = 'admin' THEN 'admin'
                            ELSE public.users.role
                        END,
                        avatar_url = COALESCE(EXCLUDED.avatar_url, public.users.avatar_url),
                        updated_at = NOW()
                    RETURNING *;
                `;
                const manualRes = await db.query(manualQuery, [id, name, email.toLowerCase(), passwordHash, role, avatar_url]);
                return this._mapRowToUser(manualRes.rows[0]);
            }

            if (dbError.code === '23505') {
                const updateQuery = `
                    UPDATE public.users 
                    SET id = $1, 
                        name = COALESCE(NULLIF(TRIM(public.users.name), ''), $3),
                        avatar_url = COALESCE($4, avatar_url), 
                        updated_at = NOW() 
                    WHERE lower(email) = $2
                    RETURNING *;
                `;
                const updateRes = await db.query(updateQuery, [id, email.toLowerCase(), name, avatar_url]);
                return this._mapRowToUser(updateRes.rows[0]);
            }

            console.error('❌ Error crítico en persistencia de usuario:', dbError.message);
            throw dbError;
        }
    }

    // ✅ ACTUALIZACIÓN ROBUSTA: Soporta camelCase y snake_case
    async update(id, userData) {
        const fields = [];
        const values = [];
        let idx = 1;

        if (userData.name !== undefined) { fields.push(`name = $${idx++}`); values.push(userData.name); }
        if (userData.email !== undefined) { fields.push(`email = $${idx++}`); values.push(userData.email); }
        if (userData.role !== undefined) { fields.push(`role = $${idx++}`); values.push(userData.role); }

        if (userData.subscriptionStatus !== undefined) { fields.push(`subscription_status = $${idx++}`); values.push(userData.subscriptionStatus); }
        else if (userData.subscription_status !== undefined) { fields.push(`subscription_status = $${idx++}`); values.push(userData.subscription_status); }

        if (userData.paymentId !== undefined) { fields.push(`payment_id = $${idx++}`); values.push(userData.paymentId); }
        else if (userData.payment_id !== undefined) { fields.push(`payment_id = $${idx++}`); values.push(userData.payment_id); }

        if (userData.subscriptionTier !== undefined) { fields.push(`subscription_tier = $${idx++}`); values.push(userData.subscriptionTier); }
        else if (userData.subscription_tier !== undefined) { fields.push(`subscription_tier = $${idx++}`); values.push(userData.subscription_tier); }

        if (userData.subscriptionExpiresAt !== undefined) { fields.push(`subscription_expires_at = $${idx++}`); values.push(userData.subscriptionExpiresAt); }
        else if (userData.subscription_expires_at !== undefined) { fields.push(`subscription_expires_at = $${idx++}`); values.push(userData.subscription_expires_at); }

        const usage = userData.usageCount !== undefined ? userData.usageCount : userData.usage_count;
        if (usage !== undefined) { fields.push(`usage_count = $${idx++}`); values.push(usage); }

        const simUsage = userData.dailySimulatorUsage !== undefined ? userData.dailySimulatorUsage : userData.daily_simulator_usage;
        if (simUsage !== undefined) { fields.push(`daily_simulator_usage = $${idx++}`); values.push(simUsage); }

        const aiUsage = userData.dailyAiUsage !== undefined ? userData.dailyAiUsage : userData.daily_ai_usage;
        if (aiUsage !== undefined) { fields.push(`daily_ai_usage = $${idx++}`); values.push(aiUsage); }

        const ragUsage = userData.dailyRagUsage !== undefined ? userData.dailyRagUsage : userData.daily_rag_usage;
        if (ragUsage !== undefined) { fields.push(`daily_rag_usage = $${idx++}`); values.push(ragUsage); }

        const lastReset = userData.lastUsageReset !== undefined ? userData.lastUsageReset : userData.last_usage_reset;
        if (lastReset !== undefined) { fields.push(`last_usage_reset = $${idx++}`); values.push(lastReset); }

        const monthlyFlashcardsUsage = userData.monthlyFlashcardsUsage !== undefined ? userData.monthlyFlashcardsUsage : userData.monthly_flashcards_usage;
        if (monthlyFlashcardsUsage !== undefined) { fields.push(`monthly_flashcards_usage = $${idx++}`); values.push(monthlyFlashcardsUsage); }

        const dailyImportUsage = userData.dailyImportUsage !== undefined ? userData.dailyImportUsage : userData.daily_import_usage;
        if (dailyImportUsage !== undefined) { fields.push(`daily_import_usage = $${idx++}`); values.push(dailyImportUsage); }

        const dailyCloneUsage = userData.dailyCloneUsage !== undefined ? userData.dailyCloneUsage : userData.daily_clone_usage;
        if (dailyCloneUsage !== undefined) { fields.push(`daily_clone_usage = $${idx++}`); values.push(dailyCloneUsage); }

        const lastNameChange = userData.lastNameChangeAt !== undefined ? userData.lastNameChangeAt : userData.last_name_change_at;
        if (lastNameChange !== undefined) { fields.push(`last_name_change_at = $${idx++}`); values.push(lastNameChange); }

        const lastFreeRenewal = userData.lastFreeRenewal !== undefined ? userData.lastFreeRenewal : userData.last_free_renewal;
        if (lastFreeRenewal !== undefined) { fields.push(`last_free_renewal = $${idx++}`); values.push(lastFreeRenewal); }

        if (fields.length === 0) return this.findById(id);

        values.push(id);
        const query = `UPDATE users SET ${fields.join(', ')} WHERE id = $${idx} RETURNING *`;

        const res = await db.query(query, values);
        if (res.rows.length === 0) throw new Error(`Usuario ${id} no encontrado.`);

        return this._mapRowToUser(res.rows[0]);
    }

    async delete(id) {
        if (typeof db.pool === 'function') {
            const pool = db.pool();
            if (pool && typeof pool.connect === 'function') {
                const client = await pool.connect();
                try {
                    await client.query('BEGIN');

                    // 1. Eliminar datos dependientes de flashcards y mazos
                    await client.query('DELETE FROM user_flashcards WHERE user_id = $1', [id]);
                    await client.query('DELETE FROM decks WHERE user_id = $1', [id]);

                    // 2. Eliminar sesiones de simulacros, preguntas asociadas y estadísticas
                    await client.query(`
                        DELETE FROM quiz_session_questions 
                        WHERE session_id IN (SELECT id FROM quiz_sessions WHERE user_id = $1)
                    `, [id]);
                    await client.query('DELETE FROM quiz_sessions WHERE user_id = $1', [id]);
                    await client.query('DELETE FROM quiz_history WHERE user_id = $1', [id]);
                    await client.query('DELETE FROM user_question_history WHERE user_id = $1', [id]);
                    await client.query('DELETE FROM user_simulator_preferences WHERE user_id = $1', [id]);

                    // 3. Eliminar bibliotecas guardadas y notas del usuario
                    await client.query('DELETE FROM user_book_library WHERE user_id = $1', [id]);
                    await client.query('DELETE FROM user_course_library WHERE user_id = $1', [id]);
                    await client.query('DELETE FROM user_notes WHERE user_id = $1', [id]);

                    // 4. Eliminar historial de búsqueda y eventos de pago (tabla feedback obsoleta removida para no abortar la transacción 25P02)
                    await client.query('DELETE FROM search_history WHERE user_id = $1', [id]);
                    await client.query('DELETE FROM payment_events WHERE user_id = $1', [id]);

                    // 5. Anonimizar analíticas históricas
                    await client.query('UPDATE page_views SET user_id = NULL WHERE user_id = $1', [id]);
                    await client.query('UPDATE web_traffic SET user_id = NULL WHERE user_id = $1', [id]);

                    // 6. Eliminar el registro maestro del usuario
                    const { rowCount } = await client.query('DELETE FROM users WHERE id = $1', [id]);

                    await client.query('COMMIT');
                    if (rowCount === 0) throw new Error(`Usuario no encontrado.`);
                    return { success: true };
                } catch (err) {
                    await client.query('ROLLBACK').catch(() => {});
                    throw err;
                } finally {
                    client.release();
                }
            }
        }

        // Fallback vía db.query (para pruebas o conexiones simples)
        await db.query('DELETE FROM user_flashcards WHERE user_id = $1', [id]).catch(() => {});
        await db.query('DELETE FROM decks WHERE user_id = $1', [id]).catch(() => {});
        await db.query(`
            DELETE FROM quiz_session_questions 
            WHERE session_id IN (SELECT id FROM quiz_sessions WHERE user_id = $1)
        `, [id]).catch(() => {});
        await db.query('DELETE FROM quiz_sessions WHERE user_id = $1', [id]).catch(() => {});
        await db.query('DELETE FROM quiz_history WHERE user_id = $1', [id]).catch(() => {});
        await db.query('DELETE FROM user_question_history WHERE user_id = $1', [id]).catch(() => {});
        await db.query('DELETE FROM user_simulator_preferences WHERE user_id = $1', [id]).catch(() => {});
        await db.query('DELETE FROM user_book_library WHERE user_id = $1', [id]).catch(() => {});
        await db.query('DELETE FROM user_course_library WHERE user_id = $1', [id]).catch(() => {});
        await db.query('DELETE FROM user_notes WHERE user_id = $1', [id]).catch(() => {});
        await db.query('DELETE FROM search_history WHERE user_id = $1', [id]).catch(() => {});
        await db.query('DELETE FROM payment_events WHERE user_id = $1', [id]).catch(() => {});
        await db.query('UPDATE page_views SET user_id = NULL WHERE user_id = $1', [id]).catch(() => {});
        await db.query('UPDATE web_traffic SET user_id = NULL WHERE user_id = $1', [id]).catch(() => {});
        const { rowCount } = await db.query('DELETE FROM users WHERE id = $1', [id]);
        if (rowCount === 0) throw new Error(`Usuario no encontrado.`);
        return { success: true };
    }
}

module.exports = UserRepository;
