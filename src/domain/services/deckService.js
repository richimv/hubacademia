const trainingRepository = require('../repositories/flashcardRepository');
const { CLONE_CONFIG, FREE_PLAN_CONFIG } = require('../../infrastructure/config/limits');

const MAX_DECK_NAME_LENGTH = 100;
const CLONE_NAME_SUFFIX = ' (Clon)';

/**
 * Construye un error de dominio estructurado con código HTTP y código legible por máquina.
 */
function createDeckError(message, statusCode, code, extra = {}) {
    const error = new Error(message);
    error.statusCode = statusCode;
    error.code = code;
    Object.assign(error, extra);
    return error;
}

class DeckService {
    constructor(flashcardRepository = trainingRepository) {
        this.flashcardRepository = flashcardRepository;
    }

    _isAdminRole(userRole) {
        return String(userRole || '').trim().toLowerCase() === 'admin';
    }

    _buildCloneName(sourceName) {
        const baseName = String(sourceName || 'Mazo').trim();
        const maxBaseLength = MAX_DECK_NAME_LENGTH - CLONE_NAME_SUFFIX.length;
        return `${baseName.slice(0, maxBaseLength)}${CLONE_NAME_SUFFIX}`;
    }

    _getLimaTodayDate() {
        return new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Lima' });
    }

    _extractDateOnly(value) {
        if (!value) return '';
        if (value instanceof Date) {
            return value.toISOString().split('T')[0];
        }
        return String(value).split('T')[0];
    }

    async getUserDecks(userId, parentId = null) {
        return await this.flashcardRepository.getDecks(userId, parentId);
    }

    async getDeckTree(userId) {
        return await this.flashcardRepository.getAllUserDecks(userId);
    }

    async getDeckById(userId, deckId) {
        return await this.flashcardRepository.getDeckById(userId, deckId);
    }

    async createDeck(userId, name, icon, parentId = null, color = null, category = 'General', options = {}) {
        const isAdmin = this._isAdminRole(options?.userRole);
        if (options?.isPublic && !isAdmin) {
            throw createDeckError(
                'Solo los administradores pueden publicar mazos en la comunidad.',
                403,
                'ADMIN_ONLY_PUBLISH'
            );
        }

        const safeIsPublic = isAdmin ? Boolean(options?.isPublic) : false;
        return await this.flashcardRepository.createDeck(
            userId,
            name,
            'USER',
            'MANUAL',
            icon,
            parentId,
            color,
            category,
            { isPublic: safeIsPublic, clonedFromId: options?.clonedFromId || null, client: options?.client || null }
        );
    }

    async getDueCards(userId, deckId) {
        return await this.flashcardRepository.getDueFlashcards(userId, deckId);
    }

    async getDeckCards(deckId) {
        return await this.flashcardRepository.getDeckCards(deckId);
    }

    async getCardById(cardId) {
        return await this.flashcardRepository.getFlashcardById(cardId);
    }

    async addCard(userId, deckId, front, back, imageUrl = null, backImageUrl = null, audioUrlFront = null, audioUrlBack = null, ttsLangFront = 'es-ES', ttsLangBack = 'es-ES', hideTextFront = false, hideTextBack = false) {
        const deck = await this.flashcardRepository.getDeckById(userId, deckId);
        if (!deck) {
            throw new Error('Mazo no encontrado o acceso denegado');
        }
        const card = await this.flashcardRepository.createFlashcard(
            userId,
            deckId,
            front,
            back,
            imageUrl,
            backImageUrl,
            audioUrlFront,
            audioUrlBack,
            ttsLangFront,
            ttsLangBack,
            hideTextFront,
            hideTextBack
        );
        await this.flashcardRepository.touchDeck(deckId);
        return card;
    }

    async updateCard(userId, cardId, front, back, imageUrl = null, backImageUrl = null, audioUrlFront = null, audioUrlBack = null, ttsLangFront = 'es-ES', ttsLangBack = 'es-ES', hideTextFront = false, hideTextBack = false) {
        return await this.flashcardRepository.updateFlashcardContent(
            userId,
            cardId,
            front,
            back,
            imageUrl,
            backImageUrl,
            audioUrlFront,
            audioUrlBack,
            ttsLangFront,
            ttsLangBack,
            hideTextFront,
            hideTextBack
        );
    }

    async deleteCard(userId, cardId) {
        return await this.flashcardRepository.deleteFlashcard(userId, cardId);
    }

    async updateCardsOrder(userId, deckId, sortedIds) {
        return await this.flashcardRepository.updateFlashcardsOrder(userId, deckId, sortedIds);
    }

    async deleteBulkCards(userId, cardIds) {
        return await this.flashcardRepository.deleteBulkFlashcards(userId, cardIds);
    }

    async updateDeck(userId, deckId, name, icon, color = null, category = 'General', options = {}) {
        const isAdmin = this._isAdminRole(options?.userRole);
        if (options?.isPublic !== undefined && !isAdmin) {
            throw createDeckError(
                'Solo los administradores pueden publicar o cambiar la visibilidad de un mazo en la comunidad.',
                403,
                'ADMIN_ONLY_PUBLISH'
            );
        }

        const repoOptions = {
            ...(isAdmin && typeof options?.isPublic === 'boolean' ? { isPublic: options.isPublic } : {}),
            client: options?.client || null
        };
        return await this.flashcardRepository.updateDeck(userId, deckId, name, icon, color, category, repoOptions);
    }

    async deleteDeck(userId, deckId) {
        return await this.flashcardRepository.deleteDeck(userId, deckId);
    }

    async getCardsImages(userId, cardIds) {
        return await this.flashcardRepository.getCardsImages(userId, cardIds);
    }

    async getDeckTreeImages(userId, deckId) {
        return await this.flashcardRepository.getDeckTreeImages(userId, deckId);
    }

    async addBulkCards(userId, deckId, cards) {
        const deck = await this.flashcardRepository.getDeckById(userId, deckId);
        if (!deck) {
            throw new Error('Mazo no encontrado o acceso denegado');
        }
        const createdCards = await this.flashcardRepository.createFlashcardsManualBatch(userId, deckId, cards);
        await this.flashcardRepository.touchDeck(deckId);
        return createdCards;
    }

    async getPublicDecks(page = 1, limit = 20, category = 'ALL', userId = null) {
        return await this.flashcardRepository.getPublicDecks(page, limit, category, userId);
    }

    async updateDeckVisibility(userId, deckId, isPublic, category = null, userRole = null) {
        if (!this._isAdminRole(userRole)) {
            throw createDeckError(
                'Solo los administradores pueden publicar o cambiar la visibilidad de un mazo en la comunidad.',
                403,
                'ADMIN_ONLY_PUBLISH'
            );
        }

        const updated = await this.flashcardRepository.updateDeckVisibility(userId, deckId, Boolean(isPublic), category);
        if (!updated) {
            throw createDeckError('Mazo no encontrado', 404, 'DECK_NOT_FOUND');
        }
        return updated;
    }

    /**
     * Clona un mazo público de la comunidad de forma atómica y protegida contra condiciones de carrera:
     * - Impide clonar el mismo mazo origen más de una vez (409 ALREADY_CLONED), incluso tras renombrar.
     * - Aplica tope estricto de 5 clonaciones/día calendario (America/Lima) a todo usuario no-admin (429 DAILY_CLONE_LIMIT_REACHED).
     * - Descuenta exactamente 1 crédito/vida a usuarios Free (403 FREE_LIVES_EXHAUSTED + paywall: true si sin saldo).
     * - Siempre crea la copia como privada (is_public = false) sin copiar guías eliminadas.
     */
    async cloneDeck(userId, publicDeckId, options = {}) {
        const dailyLimit = Number.isInteger(options?.dailyLimit) && options.dailyLimit > 0
            ? options.dailyLimit
            : CLONE_CONFIG.DAILY_LIMIT;

        const executeInTx = typeof this.flashcardRepository.runInTransaction === 'function'
            ? (work) => this.flashcardRepository.runInTransaction(work)
            : (work) => work(null);

        try {
            return await executeInTx(async (client) => {
                // 1. Serializar solicitudes concurrentes del mismo usuario mediante bloqueo de fila (FOR UPDATE)
                const userQuota = typeof this.flashcardRepository.lockUserForClone === 'function'
                    ? await this.flashcardRepository.lockUserForClone(userId, client)
                    : null;

                const isAdmin = this._isAdminRole(userQuota?.role || options?.userRole);
                const resolvedTier = String(userQuota?.subscription_tier || 'free').toLowerCase();
                const resolvedStatus = String(userQuota?.subscription_status || 'pending').toLowerCase();
                const isPaidActive = ['basic', 'advanced'].includes(resolvedTier) && resolvedStatus === 'active';
                const shouldConsumeFreeCredit = !isAdmin && (
                    userQuota ? !isPaidActive : Boolean(options?.consumeFreeCredit)
                );

                // 2. Validar existencia y disponibilidad pública del mazo origen
                const deck = await this.flashcardRepository.getPublicDeckForClone(publicDeckId, client);
                if (!deck) {
                    throw createDeckError(
                        'Mazo público no encontrado o no está disponible.',
                        404,
                        'DECK_NOT_FOUND'
                    );
                }

                // 3. Anti-duplicados estricto por ID de mazo origen (inmune a renombrado y concurrencia)
                const cloneName = this._buildCloneName(deck.name);
                const alreadyCloned = await this.flashcardRepository.hasUserClonedDeck(userId, publicDeckId, cloneName, client);
                if (alreadyCloned) {
                    throw createDeckError(
                        'Ya has clonado este mazo en tu biblioteca.',
                        409,
                        'ALREADY_CLONED'
                    );
                }

                // 4. Límite diario estricto de 5 clonaciones para todo usuario no-admin (Free, Basic, Advanced)
                const todayDate = this._getLimaTodayDate();
                let dailyClonesCount = 0;
                let needsDailyReset = false;

                if (!isAdmin) {
                    const hasUserDailyCounter = Boolean(
                        userQuota &&
                        userQuota.daily_clone_usage !== null &&
                        userQuota.daily_clone_usage !== undefined
                    );

                    if (hasUserDailyCounter) {
                        const lastResetDate = this._extractDateOnly(userQuota.last_usage_reset);
                        needsDailyReset = !lastResetDate || lastResetDate !== todayDate;
                        dailyClonesCount = needsDailyReset ? 0 : (Number(userQuota.daily_clone_usage) || 0);
                    } else {
                        dailyClonesCount = await this.flashcardRepository.countDailyClones(userId, client);
                    }

                    if (dailyClonesCount >= dailyLimit) {
                        throw createDeckError(
                            `Has alcanzado el límite diario de ${dailyLimit} clonaciones de mazos. Vuelve mañana.`,
                            429,
                            'DAILY_CLONE_LIMIT_REACHED',
                            { limit: dailyLimit, dailyClonesUsed: dailyClonesCount }
                        );
                    }
                }

                // 5. Verificar y descontar atómicamente 1 crédito para usuarios Free + registrar cuota diaria
                let creditConsumedInTx = false;
                let nextDailyClonesUsed = isAdmin ? null : dailyClonesCount + 1;

                if (!isAdmin && shouldConsumeFreeCredit && userQuota) {
                    const currentUsage = Number(userQuota.usage_count) || 0;
                    const maxFreeLimit = Number(userQuota.max_free_limit) || FREE_PLAN_CONFIG.MAX_LIVES;
                    if (currentUsage >= maxFreeLimit) {
                        throw createDeckError(
                            'Se han agotado tus vidas de prueba. Mejora tu plan para continuar clonando mazos.',
                            403,
                            'FREE_LIVES_EXHAUSTED',
                            { reason: 'FREE_LIVES_EXHAUSTED', paywall: true }
                        );
                    }
                }

                if (!isAdmin && userQuota && typeof this.flashcardRepository.recordCloneQuotaUsage === 'function') {
                    const quotaRes = await this.flashcardRepository.recordCloneQuotaUsage(userId, {
                        incrementDailyClone: true,
                        incrementFreeUsage: shouldConsumeFreeCredit,
                        todayDate,
                        resetDailyCounters: needsDailyReset
                    }, client);

                    if (shouldConsumeFreeCredit && quotaRes && quotaRes.updated === false) {
                        throw createDeckError(
                            'Se han agotado tus vidas de prueba. Mejora tu plan para continuar clonando mazos.',
                            403,
                            'FREE_LIVES_EXHAUSTED',
                            { reason: 'FREE_LIVES_EXHAUSTED', paywall: true }
                        );
                    }

                    creditConsumedInTx = shouldConsumeFreeCredit && Boolean(quotaRes?.updated);
                    if (quotaRes?.row && quotaRes.row.daily_clone_usage !== undefined) {
                        nextDailyClonesUsed = Number(quotaRes.row.daily_clone_usage);
                    }
                }

                // 6. Crear el mazo clonado siempre privado (is_public = false) con referencia al origen
                let newDeck;
                try {
                    newDeck = await this.flashcardRepository.createDeck(
                        userId,
                        cloneName,
                        'USER',
                        'MANUAL',
                        deck.icon || 'fas fa-layer-group',
                        null,
                        deck.color || null,
                        deck.category || 'General',
                        { isPublic: false, clonedFromId: publicDeckId, client }
                    );
                } catch (insertError) {
                    if (insertError && insertError.code === '23505') {
                        throw createDeckError(
                            'Ya has clonado este mazo en tu biblioteca.',
                            409,
                            'ALREADY_CLONED'
                        );
                    }
                    throw insertError;
                }

                // 7. Copiar tarjetas originales reutilizando referencias multimedia sin duplicar GCS
                const cards = await this.flashcardRepository.getDeckCards(publicDeckId, client);
                if (cards && cards.length > 0) {
                    const mappedCards = cards.map((c, index) => ({
                        front: c.front_content,
                        back: c.back_content,
                        image_url: c.image_url,
                        explanation_image_url: c.explanation_image_url,
                        sort_order: Number.isInteger(c.sort_order) ? c.sort_order : index
                    }));

                    await this.flashcardRepository.createFlashcardsManualBatch(userId, newDeck.id, mappedCards, client);
                }

                // 8. Incrementar contador de guardados del mazo en comunidad
                await this.flashcardRepository.incrementDeckSaves(publicDeckId, client);

                return {
                    deck: newDeck,
                    dailyClonesUsed: nextDailyClonesUsed,
                    dailyCloneLimit: isAdmin ? null : dailyLimit,
                    creditConsumed: shouldConsumeFreeCredit,
                    creditConsumedInTx
                };
            });
        } catch (error) {
            if (!error.statusCode) {
                console.error('❌ [DeckService] Error en cloneDeck:', error.message);
            }
            throw error;
        }
    }

    async isMediaInUse(url) {
        if (!url || typeof url !== 'string') return false;
        try {
            return Boolean(await this.flashcardRepository.isMediaInUse(url));
        } catch (error) {
            console.error('❌ [DeckService] Error en isMediaInUse:', error.message);
            throw error;
        }
    }
}

module.exports = new DeckService();
module.exports.DeckService = DeckService;
module.exports.createDeckError = createDeckError;
