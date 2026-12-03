/** Política editorial estricta del Boletín IA: solo `noticia` y `paper` con publicación activa. */
const BULLETIN_TYPES = Object.freeze(['noticia', 'paper']);
const RESOURCE_TYPES = BULLETIN_TYPES;
const asBoolean = value => value === true || value === 'true' || value === 1;

function normalizeResourceData(input, { partial = false } = {}) {
    const result = { ...(input || {}) };
    delete result.domain;

    const invalid = message => Object.assign(new Error(message), { statusCode: 400 });

    if (result.resource_type !== undefined || !partial) {
        const rawType = String(result.resource_type || '').trim().toLowerCase();
        result.resource_type = rawType === 'article' ? 'paper' : rawType;
        if (!BULLETIN_TYPES.includes(result.resource_type)) {
            throw invalid('Tipo de publicación no válido. Solo se permiten "noticia" o "paper".');
        }
    }

    if (result.url !== undefined || !partial) {
        try {
            const value = String(result.url || '').trim();
            const url = new URL(value);
            if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
                throw new Error();
            }
            result.url = url.href;
        } catch {
            throw invalid('Indica un enlace HTTP o HTTPS válido para la publicación del boletín.');
        }
    }

    result.publish_in_bulletin = true;
    result.is_premium = false;
    result.open_directly = true;
    return result;
}

module.exports = { RESOURCE_TYPES, BULLETIN_TYPES, normalizeResourceData, asBoolean };
