/**
 * Progressive hydration for the landing page Boletín IA preview.
 * Static fallback cards remain visible in index.html if the API is offline or empty.
 */

const MAX_PREVIEW_CARDS = 2;
const FETCH_TIMEOUT_MS = 6000;

/**
 * Validates and normalizes a bulletin item URL for safe anchor assignment.
 * Allows http/https URLs and local root-relative paths; rejects unsafe schemes.
 * @param {unknown} value
 * @returns {{ href: string, host: string, external: boolean } | null}
 */
export function sanitizeBulletinUrl(value) {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!trimmed) return null;

    if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.includes('\\')) {
        return { href: trimmed, host: 'hubacademia.com', external: false };
    }

    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
        return {
            href: parsed.href,
            host: parsed.hostname.replace(/^www\./, ''),
            external: true
        };
    } catch {
        return null;
    }
}

/**
 * Formats an ISO or timestamp date string into Spanish (Peru) short format.
 * @param {unknown} value
 * @returns {string}
 */
export function formatBulletinDate(value) {
    if (!value) return '';
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    try {
        return date.toLocaleDateString('es-PE', {
            day: 'numeric',
            month: 'short',
            year: 'numeric'
        });
    } catch {
        return '';
    }
}

/**
 * Trims and normalizes plain-text excerpts to fit compact preview cards.
 * @param {unknown} value
 * @param {number} maxLength
 * @returns {string}
 */
function summarizeExcerpt(value, maxLength = 148) {
    if (typeof value !== 'string') return '';
    const cleaned = value.replace(/\s+/g, ' ').trim();
    if (!cleaned) return '';
    if (cleaned.length <= maxLength) return cleaned;
    const limit = cleaned.slice(0, maxLength - 1);
    const boundary = cleaned[maxLength - 1] === ' ' ? limit.length : limit.lastIndexOf(' ');
    return limit.slice(0, boundary > 0 ? boundary : limit.length).trimEnd() + '…';
}

function makeBulletinCover(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    const url = window.resolveImageUrl?.(value) || value;
    const safe = sanitizeBulletinUrl(url);
    if (!safe) return null;
    const cover = document.createElement('img');
    cover.className = 'bulletin-card-cover';
    cover.alt = '';
    cover.loading = 'lazy';
    cover.decoding = 'async';
    cover.addEventListener('error', () => cover.remove(), { once: true });
    cover.src = safe.href;
    return cover;
}

/** Builds a bulletin entry with the cover above the lead and below the secondary story. */
export function buildBulletinCard(item, featured = false) {
    if (!item || typeof item !== 'object') return null;
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    const linkInfo = sanitizeBulletinUrl(item.url);
    if (!title || !linkInfo) return null;

    const card = document.createElement('a');
    card.className = featured ? 'bulletin-preview-card bulletin-preview-card--lead' : 'bulletin-preview-card';
    card.href = linkInfo.href;
    if (linkInfo.external) {
        card.target = '_blank';
        card.rel = 'noopener noreferrer';
    }

    const typeLabel = item.resource_type === 'paper' ? 'Investigación' : 'Noticia';
    const meta = document.createElement('span');
    meta.className = 'bulletin-card-meta';
    meta.textContent = `${typeLabel} · ${linkInfo.host}`;

    const heading = document.createElement('h3');
    heading.className = 'bulletin-card-title';
    heading.textContent = title;

    const excerptText = summarizeExcerpt(item.excerpt);
    const body = document.createElement('div');
    body.className = 'bulletin-card-body';
    body.append(meta, heading);
    if (excerptText) {
        const excerpt = document.createElement('p');
        excerpt.className = 'bulletin-card-excerpt';
        excerpt.textContent = excerptText;
        body.append(excerpt);
    }

    const byline = document.createElement('span');
    byline.className = 'bulletin-card-byline';
    const author = typeof item.author === 'string' ? item.author.trim() : '';
    const dateText = formatBulletinDate(item.created_at);
    byline.textContent = author || (dateText ? `En el boletín desde el ${dateText}` : linkInfo.host);

    const action = document.createElement('span');
    action.className = 'bulletin-card-action';
    action.textContent = 'Leer publicación';

    const foot = document.createElement('div');
    foot.className = 'bulletin-card-foot';
    foot.append(byline, action);
    body.append(foot);
    const cover = makeBulletinCover(item.image_url);
    if (featured && cover) card.append(cover);
    card.append(body);
    if (!featured && cover) card.append(cover);
    return card;
}

/**
 * Replaces fallback cards with up to 2 hydrated editorial cards when valid items exist.
 * Preserves static fallback markup if no valid items are provided.
 * @param {HTMLElement | null} container
 * @param {unknown[]} items
 * @returns {boolean}
 */
export function renderBulletinCards(container, items) {
    if (!container || !Array.isArray(items)) return false;

    const cards = [];
    for (const item of items) {
        const card = buildBulletinCard(item, cards.length === 0);
        if (card) cards.push(card);
        if (cards.length >= MAX_PREVIEW_CARDS) break;
    }

    if (!cards.length) return false;
    container.replaceChildren(...cards);
    container.dataset.hydrated = 'true';
    return true;
}

/**
 * Fetches featured Boletín IA items and progressively enhances #landing-bulletin-preview.
 * @param {object} [options]
 * @param {string} [options.containerId]
 * @param {typeof fetch} [options.fetchImpl]
 * @param {string} [options.apiBase]
 * @returns {Promise<boolean>}
 */
export async function initBulletinPreview({
    containerId = 'landing-bulletin-preview',
    fetchImpl = typeof fetch === 'function' ? fetch.bind(window) : null,
    apiBase = (typeof window !== 'undefined' && window.AppConfig?.API_URL) || ''
} = {}) {
    if (typeof document === 'undefined') return false;
    const container = document.getElementById(containerId);
    if (!container || typeof fetchImpl !== 'function') return false;

    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : null;
    container.setAttribute('aria-busy', 'true');

    try {
        const response = await fetchImpl(`${apiBase}/api/bulletin`, {
            headers: { Accept: 'application/json' },
            ...(controller ? { signal: controller.signal } : {})
        });
        if (!response || !response.ok) return false;

        const payload = await response.json();
        const items = Array.isArray(payload) ? payload : (Array.isArray(payload?.items) ? payload.items : []);
        return renderBulletinCards(container, items);
    } catch (error) {
        if (error?.name !== 'AbortError') {
            console.warn('[Landing:bulletin-preview] Fallback estático conservado:', error?.message || error);
        }
        return false;
    } finally {
        if (timeoutId !== null) clearTimeout(timeoutId);
        container.removeAttribute('aria-busy');
    }
}
