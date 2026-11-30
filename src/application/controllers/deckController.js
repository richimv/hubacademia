const DeckService = require('../../domain/services/deckService');
const UsageService = require('../../domain/services/usageService');
const { isValidUsageColumn } = require('../../domain/utils/securityUtils');
const { CLONE_CONFIG } = require('../../infrastructure/config/limits');

// 🛡️ CONSTANTES DE SEGURIDAD Y CONTROL DE COSTOS
const SECURITY_LIMITS = {
    MAX_TEXT_LENGTH: 1000,      // Límite estándar por cara (Frente / Dorso)
    MIN_TEXT_LENGTH: 2,         // Evitar basura
    MAX_BATCH_SIZE: 100         // Tarjetas por archivo Excel
};

const DECK_CATEGORIES = new Set([
    'General', 'Medicina', 'Educación', 'Idiomas'
]);

const ADMIN_ONLY_PUBLISH_ERROR = 'Solo los administradores pueden publicar o cambiar la visibilidad de un mazo en la comunidad.';

class DeckController {
    constructor(usageService = new UsageService()) {
        this.usageService = usageService;
    }

    _normalizeCategory = (category, fallback = 'General') => {
        const value = String(category || '').trim();
        return DECK_CATEGORIES.has(value) ? value : fallback;
    };

    /**
     * Helper to get common user context.
     * `isAdmin` valida estrictamente `role === 'admin'`.
     */
    _getUserContext = (req) => {
        const rawTier = req.user?.subscriptionTier || req.user?.subscription_tier || req.userTier || 'free';
        const tier = String(rawTier).toLowerCase();
        const role = String(req.user?.role || '').trim().toLowerCase();
        const isAdmin = role === 'admin';
        return {
            userId: req.user ? req.user.id : 'GUEST',
            isGuest: !req.user,
            userTier: tier,
            role,
            isAdmin,
            isAdvanced: ['advanced', 'admin'].includes(tier) || isAdmin
        };
    }

    /**
     * Extrae el valor bruto de visibilidad (is_public o isPublic) si fue enviado en req.body.
     */
    _extractRequestedVisibility = (body = {}) => {
        if (body && body.is_public !== undefined) return body.is_public;
        if (body && body.isPublic !== undefined) return body.isPublic;
        return undefined;
    }

    /**
     * Limpia de forma segura una lista de URLs de GCS si ya no están en uso en el sistema.
     * @param {Array<string>} urls - URLs de imágenes o audios
     */
    _cleanOrphanMedia = async (urls) => {
        if (!urls || !Array.isArray(urls) || urls.length === 0) return;
        const mediaController = require('./mediaController');
        const processed = new Set();

        for (const url of urls) {
            if (!url || typeof url !== 'string' || processed.has(url)) continue;
            processed.add(url);
            try {
                const inUse = await DeckService.isMediaInUse(url);
                if (!inUse) {
                    await mediaController.deleteFile(url);
                }
            } catch (err) {
                console.warn(`[DeckController] Error al verificar/eliminar media ${url}:`, err.message);
            }
        }
    }

    /**
     * Helper to increment usage if middleware detected a quota need
     */
    _syncUsage = async (req) => {
        try {
            if (req.usageType && req.user && req.user.id) {
                if (isValidUsageColumn(req.usageType)) {
                    await this.usageService.incrementUsageColumn(req.user.id, req.usageType, 1);
                    console.log(`📉 Usage ${req.usageType} incremented for user ${req.user.id}`);
                }
            }
        } catch (e) {
            console.error('[DeckController._syncUsage] Error:', e.message);
        }
    }

    /**
     * Mapea errores de dominio estructurados de DeckService a respuestas HTTP limpias sin filtrar stack traces.
     */
    _handleDomainError = (res, error, fallbackMessage) => {
        if (error && error.statusCode) {
            const payload = {
                error: error.message,
                ...(error.code ? { code: error.code } : {}),
                ...(error.reason ? { reason: error.reason } : {}),
                ...(error.paywall ? { paywall: true } : {}),
                ...(error.limit !== undefined ? { limit: error.limit } : {}),
                ...(error.dailyClonesUsed !== undefined ? { dailyClonesUsed: error.dailyClonesUsed } : {})
            };
            return res.status(error.statusCode).json(payload);
        }

        if (error && error.code === '22P02') {
            return res.status(404).json({ error: 'Mazo no encontrado', code: 'DECK_NOT_FOUND' });
        }

        return res.status(500).json({ error: fallbackMessage });
    }

    /**
     * GET /api/decks
     * Query Params: ?parentId=uuid (optional)
     */
    listDecks = async (req, res) => {
        try {
            const { userId } = this._getUserContext(req);
            const { parentId } = req.query;
            const decks = await DeckService.getUserDecks(userId, parentId || null);
            res.json({ success: true, decks });
        } catch (error) {
            console.error('[listDecks] Error:', error);
            res.status(500).json({ error: 'Error al obtener los mazos' });
        }
    }

    /**
     * GET /api/decks/tree
     */
    getDeckTree = async (req, res) => {
        try {
            const { userId } = this._getUserContext(req);
            const decks = await DeckService.getDeckTree(userId);
            res.json({ success: true, decks });
        } catch (error) {
            console.error('[getDeckTree] Error:', error);
            res.status(500).json({ error: 'Error al obtener el árbol de mazos' });
        }
    }

    /**
     * GET /api/decks/:deckId
     */
    getDeckById = async (req, res) => {
        try {
            const { userId, isGuest } = this._getUserContext(req);
            const { deckId } = req.params;
            const deck = await DeckService.getDeckById(userId, deckId);

            if (!deck) return res.status(404).json({ error: 'Mazo no encontrado', code: 'DECK_NOT_FOUND' });

            // Security: Guests only for SYSTEM or PUBLIC decks
            if (isGuest && deck.type !== 'SYSTEM' && !deck.is_public) {
                return res.status(403).json({ error: 'Acceso denegado: Inicia sesión para ver este mazo' });
            }

            res.json({ success: true, deck });
        } catch (error) {
            console.error('[getDeckById] Error:', error);
            return this._handleDomainError(res, error, 'Error al obtener el mazo');
        }
    }

    /**
     * POST /api/decks
     */
    createDeck = async (req, res) => {
        try {
            const { name, icon, parentId, color, category } = req.body || {};
            const requestedVisibility = this._extractRequestedVisibility(req.body);
            const { userId, isGuest, role, isAdmin } = this._getUserContext(req);

            if (isGuest) return res.status(403).json({ error: 'Debes iniciar sesión para crear mazos' });
            if (!name || !String(name).trim()) return res.status(400).json({ error: 'El nombre es obligatorio' });

            // 🛡️ Publicación estrictamente reservada para role === 'admin'
            if (requestedVisibility !== undefined && Boolean(requestedVisibility) && !isAdmin) {
                return res.status(403).json({
                    error: ADMIN_ONLY_PUBLISH_ERROR,
                    code: 'ADMIN_ONLY_PUBLISH'
                });
            }

            const safeCategory = this._normalizeCategory(category);
            const deck = await DeckService.createDeck(
                userId,
                String(name).trim(),
                icon || 'fas fa-layer-group',
                parentId || null,
                color || null,
                safeCategory,
                { isPublic: isAdmin ? Boolean(requestedVisibility) : false, userRole: role }
            );
            await this._syncUsage(req);
            res.json({ success: true, deck });
        } catch (error) {
            console.error('[createDeck] Error:', error);
            return this._handleDomainError(res, error, 'Error al crear el mazo');
        }
    }

    /**
     * PUT /api/decks/:deckId
     */
    updateDeck = async (req, res) => {
        try {
            const { deckId } = req.params;
            const { name, icon, color, category } = req.body || {};
            const requestedVisibility = this._extractRequestedVisibility(req.body);
            const { userId, isGuest, role, isAdmin } = this._getUserContext(req);

            if (isGuest) return res.status(403).json({ error: 'Debes iniciar sesión para actualizar mazos' });
            if (!name || !String(name).trim()) return res.status(400).json({ error: 'El nombre es obligatorio' });

            // 🛡️ Impedir manipulación de visibilidad vía PUT /api/decks/:deckId por usuarios no-admin
            if (requestedVisibility !== undefined && !isAdmin) {
                return res.status(403).json({
                    error: ADMIN_ONLY_PUBLISH_ERROR,
                    code: 'ADMIN_ONLY_PUBLISH'
                });
            }

            const currentDeck = await DeckService.getDeckById(userId, deckId);
            if (!currentDeck) return res.status(404).json({ error: 'Mazo no encontrado', code: 'DECK_NOT_FOUND' });

            const safeCategory = this._normalizeCategory(category);
            const updateOptions = {
                userRole: role,
                ...(isAdmin && requestedVisibility !== undefined ? { isPublic: Boolean(requestedVisibility) } : {})
            };

            const deck = await DeckService.updateDeck(
                userId,
                deckId,
                String(name).trim(),
                icon,
                color || null,
                safeCategory,
                updateOptions
            );

            res.json({ success: true, deck });
        } catch (error) {
            console.error('[updateDeck] Error:', error);
            return this._handleDomainError(res, error, 'Error al actualizar el mazo');
        }
    }

    /**
     * GET /api/decks/:deckId/cards/due
     */
    getDueCards = async (req, res) => {
        try {
            const { deckId } = req.params;
            const { userId } = this._getUserContext(req);
            const cards = await DeckService.getDueCards(userId, deckId);

            // 🪙 CONSUMO DE VIDA: Solo si hay tarjetas pendientes y el middleware lo marcó
            if (cards && cards.length > 0) {
                await this._syncUsage(req);
            }

            res.json({ success: true, cards });
        } catch (error) {
            console.error('[getDueCards] Error:', error);
            res.status(500).json({ error: 'Error al obtener tarjetas pendientes' });
        }
    }

    /**
     * GET /api/decks/:deckId/cards/:cardId/study
     */
    getStudyCard = async (req, res) => {
        try {
            const { cardId } = req.params;
            const { userId } = this._getUserContext(req);

            const card = await DeckService.getCardById(cardId);

            // Validar propiedad de la tarjeta (seguridad básica)
            if (!card || card.user_id !== userId) {
                return res.status(403).json({ error: 'Tarjeta no encontrada o sin acceso' });
            }

            // 🪙 CONSUMO DE VIDA: Estudiar una tarjeta individual también gasta 1 vida (Botón Play pequeño)
            await this._syncUsage(req);

            res.json({ success: true, cards: [card] }); // Envuelto en array para compatibilidad con el frontend
        } catch (error) {
            console.error('[getStudyCard] Error:', error);
            res.status(500).json({ error: 'Error al obtener tarjeta de estudio' });
        }
    }

    /**
     * GET /api/decks/:deckId/cards
     */
    listCards = async (req, res) => {
        try {
            const { deckId } = req.params;
            const { isGuest } = this._getUserContext(req);

            // Security: If Guest, ensure it's a SYSTEM deck OR a PUBLIC deck
            if (isGuest) {
                const deck = await DeckService.getDeckById('GUEST', deckId);
                if (!deck || (deck.type !== 'SYSTEM' && !deck.is_public)) {
                    return res.status(403).json({ error: 'Acceso denegado: No puedes ver estas tarjetas' });
                }
            }

            const cards = await DeckService.getDeckCards(deckId);
            res.json({ success: true, cards });
        } catch (error) {
            console.error('[listCards] Error:', error);
            res.status(500).json({ error: 'Error al listar tarjetas' });
        }
    }

    /**
     * POST /api/decks/:deckId/cards
     */
    addCard = async (req, res) => {
        try {
            const { deckId } = req.params;
            const { front, back, imageUrl, backImageUrl } = req.body;
            const { userId, isAdvanced } = this._getUserContext(req);

            // Validar que al menos haya texto o imagen en ambos lados
            const hasFront = (front && front.trim()) || imageUrl;
            const hasBack = (back && back.trim()) || backImageUrl;

            if (!hasFront || !hasBack) {
                return res.status(400).json({ error: 'La tarjeta debe tener contenido (texto o imagen) en ambos lados.' });
            }

            // 🛡️ REGLA PREMIUM / CONTROL DE COSTOS: Imágenes son exclusivas del Plan Advanced
            const hasMedia = imageUrl || backImageUrl;
            if (hasMedia && !isAdvanced) {
                return res.status(403).json({
                    error: 'La asignación de imágenes es una función exclusiva del Plan Avanzado. ¡Mejora tu plan para desbloquearla!',
                    paywall: true
                });
            }

            // 🛡️ VALIDACIÓN DE LONGITUD (1000 chars texto estándar)
            if ((front && front.length > SECURITY_LIMITS.MAX_TEXT_LENGTH) || (back && back.length > SECURITY_LIMITS.MAX_TEXT_LENGTH)) {
                return res.status(400).json({ error: `El texto de la tarjeta no puede superar los ${SECURITY_LIMITS.MAX_TEXT_LENGTH} caracteres por cara.` });
            }

            const card = await DeckService.addCard(userId, deckId, front, back, imageUrl, backImageUrl);
            await this._syncUsage(req);
            res.json({ success: true, card });
        } catch (error) {
            console.error('[addCard] Error:', error);
            if (error.message === 'Mazo no encontrado o acceso denegado') {
                return res.status(403).json({ error: error.message });
            }
            res.status(500).json({ error: 'Error al añadir tarjeta' });
        }
    }

    /**
     * POST /api/decks/:deckId/cards/batch
     */
    addBulkCards = async (req, res) => {
        try {
            const { deckId } = req.params;
            const { cards } = req.body;
            const { userId, isGuest } = this._getUserContext(req);

            if (isGuest) return res.status(403).json({ error: 'Inicia sesión para subir tarjetas.' });
            if (!cards || !Array.isArray(cards)) return res.status(400).json({ error: 'Se requiere un array de tarjetas.' });

            // LÍMITE DE SEGURIDAD (Backend Enforcement: 100 tarjetas por Excel)
            if (cards.length > SECURITY_LIMITS.MAX_BATCH_SIZE) {
                return res.status(400).json({ error: `Límite de ${SECURITY_LIMITS.MAX_BATCH_SIZE} tarjetas por archivo Excel excedido.` });
            }

            const hasOverlength = cards.some(c => (c.front && c.front.length > SECURITY_LIMITS.MAX_TEXT_LENGTH) || (c.back && c.back.length > SECURITY_LIMITS.MAX_TEXT_LENGTH));
            if (hasOverlength) {
                return res.status(400).json({ error: `Una o más tarjetas en el lote exceden el límite de ${SECURITY_LIMITS.MAX_TEXT_LENGTH} caracteres.` });
            }

            const result = await DeckService.addBulkCards(userId, deckId, cards);
            await this._syncUsage(req);
            res.json({ success: true, count: result.inserted });
        } catch (error) {
            console.error('[addBulkCards] Error:', error);
            if (error.message === 'Mazo no encontrado o acceso denegado') {
                return res.status(403).json({ error: error.message });
            }
            res.status(500).json({ error: 'Error en la carga masiva.' });
        }
    }

    /**
     * PUT /api/decks/:deckId/cards/reorder
     */
    reorderCards = async (req, res) => {
        try {
            const { deckId } = req.params;
            const { sortedIds } = req.body;
            const { userId } = this._getUserContext(req);

            if (!sortedIds || !Array.isArray(sortedIds)) {
                return res.status(400).json({ error: 'Se requiere una lista de IDs para reordenar' });
            }

            await DeckService.updateCardsOrder(userId, deckId, sortedIds);
            res.json({ success: true });
        } catch (error) {
            console.error('[reorderCards] Error:', error);
            res.status(500).json({ error: 'Error al reordenar tarjetas' });
        }
    }

    /**
     * DELETE /api/cards/batch
     */
    deleteBulkCards = async (req, res) => {
        try {
            const { cardIds } = req.body;
            const { userId } = this._getUserContext(req);

            if (!cardIds || !Array.isArray(cardIds) || cardIds.length === 0) {
                return res.status(400).json({ error: 'Se requieren IDs de tarjetas' });
            }

            // 1. Obtener las imágenes de GCS a eliminar
            const imagesToDelete = await DeckService.getCardsImages(userId, cardIds);

            // 2. Eliminar tarjetas de la BD
            await DeckService.deleteBulkCards(userId, cardIds);

            // 3. Limpiar GCS de forma unificada (solo si no están en uso)
            const urlsToDelete = [];
            for (const img of imagesToDelete) {
                if (img.image_url) urlsToDelete.push(img.image_url);
                if (img.explanation_image_url) urlsToDelete.push(img.explanation_image_url);
                if (img.audio_url_frente) urlsToDelete.push(img.audio_url_frente);
                if (img.audio_url_dorso) urlsToDelete.push(img.audio_url_dorso);
            }
            await this._cleanOrphanMedia(urlsToDelete);

            res.json({ success: true, deletedCount: cardIds.length });
        } catch (error) {
            console.error('[deleteBulkCards] Error:', error);
            res.status(500).json({ error: 'Error al eliminar tarjetas masivamente' });
        }
    }

    /**
     * PUT /api/cards/:cardId
     */
    updateCard = async (req, res) => {
        try {
            const { cardId } = req.params;
            const { front, back, imageUrl, backImageUrl } = req.body;
            const { userId, isAdvanced } = this._getUserContext(req);

            // Validar que al menos haya texto o imagen en ambos lados
            const hasFront = (front && front.trim()) || imageUrl;
            const hasBack = (back && back.trim()) || backImageUrl;

            if (!hasFront || !hasBack) {
                return res.status(400).json({ error: 'La tarjeta debe tener contenido (texto o imagen) en ambos lados.' });
            }

            // 1. Obtener la tarjeta actual para comparar imágenes
            const currentCard = await DeckService.getCardById(cardId);
            if (!currentCard) return res.status(404).json({ error: 'Tarjeta no encontrada' });

            // 🛡️ REGLA PREMIUM / CONTROL DE COSTOS: Imágenes son exclusivas de Advanced
            const isAddingImage = (imageUrl && imageUrl !== currentCard.image_url) || (backImageUrl && backImageUrl !== currentCard.explanation_image_url);

            if (isAddingImage && !isAdvanced) {
                return res.status(403).json({
                    error: 'La asignación de imágenes es una función exclusiva del Plan Avanzado. ¡Mejora tu plan para desbloquearla!',
                    paywall: true
                });
            }

            // 🛡️ VALIDACIÓN DE LONGITUD
            if ((front && front.length > SECURITY_LIMITS.MAX_TEXT_LENGTH) || (back && back.length > SECURITY_LIMITS.MAX_TEXT_LENGTH)) {
                return res.status(400).json({ error: `El texto de la tarjeta no puede superar los ${SECURITY_LIMITS.MAX_TEXT_LENGTH} caracteres por cara.` });
            }

            const card = await DeckService.updateCard(userId, cardId, front, back, imageUrl, backImageUrl);
            await this._syncUsage(req);

            // 2. Limpieza de GCS (Post-Guardado para imágenes)
            const replacedUrls = [];
            if (currentCard.image_url && currentCard.image_url !== imageUrl) replacedUrls.push(currentCard.image_url);
            if (currentCard.explanation_image_url && currentCard.explanation_image_url !== backImageUrl) replacedUrls.push(currentCard.explanation_image_url);
            await this._cleanOrphanMedia(replacedUrls);

            res.json({ success: true, card });
        } catch (error) {
            console.error('[updateCard] Error:', error);
            res.status(500).json({ error: 'Error al actualizar tarjeta' });
        }
    }

    /**
     * DELETE /api/cards/:cardId
     */
    deleteCard = async (req, res) => {
        try {
            const { cardId } = req.params;
            const { userId } = this._getUserContext(req);

            // 1. Obtener la tarjeta para saber qué archivos borrar
            const card = await DeckService.getCardById(cardId);
            if (!card) return res.status(404).json({ error: 'Tarjeta no encontrada' });

            await DeckService.deleteCard(userId, cardId);

            // 2. Limpiar GCS solo si nadie más usa la imagen/audio
            await this._cleanOrphanMedia([
                card.image_url,
                card.explanation_image_url,
                card.audio_url_frente,
                card.audio_url_dorso
            ]);

            res.json({ success: true });
        } catch (error) {
            console.error('[deleteCard] Error:', error);
            res.status(500).json({ error: 'Error al eliminar tarjeta' });
        }
    }

    /**
     * DELETE /api/decks/:deckId
     */
    deleteDeck = async (req, res) => {
        try {
            const { deckId } = req.params;
            const { userId } = this._getUserContext(req);

            // 1. Obtener todas las imágenes y audios de tarjetas del árbol de mazos
            const rawImageData = await DeckService.getDeckTreeImages(userId, deckId);

            // 2. Eliminar el mazo y sub-mazos de la BD
            await DeckService.deleteDeck(userId, deckId);

            // 3. Limpiar GCS de forma segura y unificada
            const urlsToDelete = [];
            for (const row of rawImageData) {
                if (row.image_url) urlsToDelete.push(row.image_url);
                if (row.explanation_image_url) urlsToDelete.push(row.explanation_image_url);
                if (row.audio_url_frente) urlsToDelete.push(row.audio_url_frente);
                if (row.audio_url_dorso) urlsToDelete.push(row.audio_url_dorso);
            }
            await this._cleanOrphanMedia(urlsToDelete);

            res.json({ success: true });
        } catch (error) {
            console.error('[deleteDeck] Error:', error);
            res.status(500).json({ error: 'Error al eliminar el mazo' });
        }
    }

    /**
     * POST /api/cards/upload-image
     */
    uploadCardImage = async (req, res) => {
        try {
            const { isAdvanced, isGuest } = this._getUserContext(req);
            if (isGuest) return res.status(403).json({ error: 'Debes iniciar sesión para subir imágenes.' });

            if (!isAdvanced) {
                return res.status(403).json({
                    error: 'La subida de imágenes para tarjetas es una función exclusiva del Plan Avanzado. ¡Mejora tu plan para desbloquearla!',
                    paywall: true
                });
            }

            if (!req.file) {
                return res.status(400).json({ error: 'No se recibió ninguna imagen.' });
            }

            const mediaController = require('./mediaController');
            const gcsPath = await mediaController.uploadFile(req.file, 'flashcards', true, req.user.id);

            await this._syncUsage(req);
            res.json({ success: true, imageUrl: gcsPath });
        } catch (error) {
            console.error('[uploadCardImage] Error:', error);
            res.status(500).json({ error: 'Error al subir imagen de tarjeta' });
        }
    }

    /**
     * GET /api/decks/public
     */
    getPublicDecks = async (req, res) => {
        try {
            const page = parseInt(req.query.page, 10) || 1;
            const limit = parseInt(req.query.limit, 10) || 20;
            const requestedCategory = req.query.category || 'ALL';
            const category = requestedCategory === 'ALL'
                ? 'ALL'
                : this._normalizeCategory(requestedCategory);
            const { userId, isGuest } = this._getUserContext(req);

            const decks = await DeckService.getPublicDecks(page, limit, category, isGuest ? null : userId);
            res.json({ success: true, decks });
        } catch (error) {
            console.error('[getPublicDecks] Error:', error);
            res.status(500).json({ error: 'Error al obtener mazos públicos' });
        }
    }

    /**
     * PUT /api/decks/:deckId/visibility
     * Restringido estrictamente a usuarios con role === 'admin'.
     */
    toggleVisibility = async (req, res) => {
        try {
            const { deckId } = req.params;
            const { is_public, category } = req.body || {};
            const { userId, isGuest, role, isAdmin } = this._getUserContext(req);

            if (isGuest) return res.status(403).json({ error: 'Debes iniciar sesión' });
            if (!isAdmin) {
                return res.status(403).json({
                    error: ADMIN_ONLY_PUBLISH_ERROR,
                    code: 'ADMIN_ONLY_PUBLISH'
                });
            }
            if (typeof is_public !== 'boolean') {
                return res.status(400).json({ error: 'Estado de visibilidad inválido', code: 'INVALID_VISIBILITY' });
            }

            const safeCategory = category ? this._normalizeCategory(category) : null;
            const updated = await DeckService.updateDeckVisibility(userId, deckId, is_public, safeCategory, role);
            res.json({ success: true, deck: updated });
        } catch (error) {
            console.error('[toggleVisibility] Error:', error);
            return this._handleDomainError(res, error, 'Error al cambiar visibilidad');
        }
    }

    /**
     * POST /api/decks/:deckId/clone
     */
    cloneDeck = async (req, res) => {
        try {
            const { deckId } = req.params;
            const { userId, isGuest, role, isAdmin } = this._getUserContext(req);

            if (isGuest) return res.status(403).json({ error: 'Debes iniciar sesión para clonar' });

            const result = await DeckService.cloneDeck(userId, deckId, {
                userRole: role,
                consumeFreeCredit: req.usageType === 'usage_count'
            });

            const newDeck = result && result.deck ? result.deck : result;
            const creditConsumedInTx = Boolean(result && result.creditConsumedInTx);

            if (!creditConsumedInTx) {
                await this._syncUsage(req);
            }

            const creditConsumed = creditConsumedInTx || req.usageType === 'usage_count';
            res.json({
                success: true,
                deck: newDeck,
                dailyClonesUsed: result?.dailyClonesUsed ?? null,
                dailyCloneLimit: result?.dailyCloneLimit !== undefined
                    ? result.dailyCloneLimit
                    : (isAdmin ? null : CLONE_CONFIG.DAILY_LIMIT),
                creditConsumed
            });
        } catch (error) {
            if (!error || !error.statusCode) {
                console.error('[cloneDeck] Error:', error);
            }
            return this._handleDomainError(res, error, 'Error al clonar el mazo');
        }
    }
}

module.exports = new DeckController();
