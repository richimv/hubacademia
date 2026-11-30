/** Unit tests for landing/bulletin-preview.js: API hydration, offline fallback, URL safety and escaping. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const modulePath = path.join(__dirname, '../../src/presentation/public/js/landing/bulletin-preview.js');

function createMockElement(tagName) {
    const attrs = new Map();
    const element = {
        tagName: tagName.toUpperCase(),
        className: '',
        href: '',
        target: '',
        rel: '',
        dataset: {},
        children: [],
        _textContent: '',
        get textContent() {
            return this._textContent;
        },
        set textContent(value) {
            this._textContent = String(value);
        },
        setAttribute(name, value) {
            attrs.set(name, String(value));
        },
        getAttribute(name) {
            return attrs.has(name) ? attrs.get(name) : null;
        },
        removeAttribute(name) {
            attrs.delete(name);
        },
        addEventListener: jest.fn(),
        append(...nodes) {
            this.children.push(...nodes);
        },
        replaceChildren(...nodes) {
            this.children = [...nodes];
        }
    };
    return element;
}

function loadBulletinPreview(elementsById = {}) {
    const source = fs.readFileSync(modulePath, 'utf8').replace(/^export\s+(?=(async\s+)?function\b)/gm, '');
    const mockDocument = {
        createElement: (tag) => createMockElement(tag),
        getElementById: (id) => elementsById[id] || null
    };
    const mockWindow = { AppConfig: { API_URL: '' } };
    const context = {
        document: mockDocument,
        window: mockWindow,
        URL,
        AbortController,
        setTimeout,
        clearTimeout,
        console: { warn: jest.fn(), error: jest.fn() }
    };
    const exports = vm.runInNewContext(
        `(function() { ${source}\nreturn { sanitizeBulletinUrl, formatBulletinDate, buildBulletinCard, renderBulletinCards, initBulletinPreview }; })()`,
        context
    );
    return { ...exports, mockDocument, mockWindow, consoleWarn: context.console.warn };
}

describe('Landing Boletín IA preview (bulletin-preview.js)', () => {
    test('sanitizeBulletinUrl accepts safe http/https and root-relative paths and rejects dangerous schemes', () => {
        const { sanitizeBulletinUrl } = loadBulletinPreview();

        expect(sanitizeBulletinUrl('https://www.nature.com/articles/s41586')).toEqual({
            href: 'https://www.nature.com/articles/s41586',
            host: 'nature.com',
            external: true
        });
        expect(sanitizeBulletinUrl('http://example.org/post')).toEqual({
            href: 'http://example.org/post',
            host: 'example.org',
            external: true
        });
        expect(sanitizeBulletinUrl('/library?type=paper')).toEqual({
            href: '/library?type=paper',
            host: 'hubacademia.com',
            external: false
        });

        expect(sanitizeBulletinUrl('javascript:alert(1)')).toBeNull();
        expect(sanitizeBulletinUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
        expect(sanitizeBulletinUrl('//evil.example.com/phish')).toBeNull();
        expect(sanitizeBulletinUrl('   ')).toBeNull();
        expect(sanitizeBulletinUrl(null)).toBeNull();
    });

    test('buildBulletinCard safely assigns textContent without innerHTML and sanitizes external attributes', () => {
        const { buildBulletinCard } = loadBulletinPreview();
        const xssTitle = '<img src=x onerror=alert(1)> IA en Educación';
        const xssExcerpt = '<script>steal()</script> Hallazgos clave sobre tutoría socrática.';
        const xssAuthor = '<b>Equipo</b>';

        const card = buildBulletinCard({
            title: xssTitle,
            url: 'https://arxiv.org/abs/2501.00001',
            resource_type: 'paper',
            excerpt: xssExcerpt,
            author: xssAuthor,
            created_at: '2026-10-15T12:00:00Z'
        });

        expect(card).not.toBeNull();
        expect(card.tagName).toBe('A');
        expect(card.href).toBe('https://arxiv.org/abs/2501.00001');
        expect(card.target).toBe('_blank');
        expect(card.rel).toBe('noopener noreferrer');

        const [meta, heading, excerpt, foot] = card.children.at(-1).children;
        expect(meta.textContent).toBe('Investigación · arxiv.org');
        expect(heading.textContent).toBe(xssTitle);
        expect(excerpt.textContent).toBe(xssExcerpt);
        expect(foot.children[0].textContent).toContain(xssAuthor);
        expect(foot.children[1].textContent).toBe('Leer publicación');
        expect(card.innerHTML).toBeUndefined();

        const localCard = buildBulletinCard({
            title: 'Nota local',
            url: '/library?type=noticia',
            resource_type: 'noticia'
        });
        expect(localCard.target).toBe('');
        expect(localCard.rel).toBe('');
        expect(localCard.children[0].children[0].textContent).toBe('Noticia · hubacademia.com');
    });

    test('initBulletinPreview hydrates up to 2 cards from /api/bulletin and clears aria-busy', async () => {
        const container = createMockElement('div');
        const fallbackCard = createMockElement('a');
        container.children = [fallbackCard];

        const { initBulletinPreview } = loadBulletinPreview({ 'landing-bulletin-preview': container });
        const fetchMock = jest.fn().mockResolvedValue({
            ok: true,
            json: async () => ({
                items: [
                    { title: 'Primera noticia', url: 'https://openai.com/research', resource_type: 'noticia', excerpt: 'Resumen 1', image_url: '/assets/portada.webp' },
                    { title: 'Segundo paper', url: 'https://arxiv.org/abs/2502.00002', resource_type: 'paper', excerpt: 'Resumen 2', image_url: '/assets/secundaria.webp' },
                    { title: 'Tercer item ignorado', url: 'https://example.com/3', resource_type: 'noticia' }
                ]
            })
        });

        const hydrated = await initBulletinPreview({ fetchImpl: fetchMock, apiBase: 'https://api.hubacademia.test' });

        expect(hydrated).toBe(true);
        expect(fetchMock).toHaveBeenCalledWith(
            'https://api.hubacademia.test/api/bulletin',
            expect.objectContaining({ headers: { Accept: 'application/json' } })
        );
        expect(container.dataset.hydrated).toBe('true');
        expect(container.children).toHaveLength(2);
        expect(container.children[0].children[0].src).toBe('/assets/portada.webp');
        expect(container.children[0].children.at(-1).children[1].textContent).toBe('Primera noticia');
        expect(container.children[1].children).toHaveLength(2);
        expect(container.children[1].children[0].children[1].textContent).toBe('Segundo paper');
        expect(container.children[1].children[1].src).toBe('/assets/secundaria.webp');
        expect(container.getAttribute('aria-busy')).toBeNull();
    });

    test('initBulletinPreview preserves static fallback cards when API fails, is offline, or returns invalid items', async () => {
        const makeContainerWithFallback = () => {
            const container = createMockElement('div');
            const fallback = createMockElement('a');
            fallback.textContent = 'Fallback editorial';
            container.children = [fallback];
            return { container, fallback };
        };

        // 1. Network error / offline
        const offline = makeContainerWithFallback();
        const env1 = loadBulletinPreview({ 'landing-bulletin-preview': offline.container });
        const resultOffline = await env1.initBulletinPreview({
            fetchImpl: jest.fn().mockRejectedValue(new Error('Network down'))
        });
        expect(resultOffline).toBe(false);
        expect(offline.container.children).toEqual([offline.fallback]);
        expect(offline.container.dataset.hydrated).toBeUndefined();
        expect(offline.container.getAttribute('aria-busy')).toBeNull();
        expect(env1.consoleWarn).toHaveBeenCalled();

        // 2. Non-OK HTTP status
        const serverErr = makeContainerWithFallback();
        const env2 = loadBulletinPreview({ 'landing-bulletin-preview': serverErr.container });
        const resultHttpErr = await env2.initBulletinPreview({
            fetchImpl: jest.fn().mockResolvedValue({ ok: false, status: 503 })
        });
        expect(resultHttpErr).toBe(false);
        expect(serverErr.container.children).toEqual([serverErr.fallback]);
        expect(serverErr.container.getAttribute('aria-busy')).toBeNull();

        // 3. Invalid / unsafe payload items only
        const unsafePayload = makeContainerWithFallback();
        const env3 = loadBulletinPreview({ 'landing-bulletin-preview': unsafePayload.container });
        const resultInvalid = await env3.initBulletinPreview({
            fetchImpl: jest.fn().mockResolvedValue({
                ok: true,
                json: async () => [{ title: 'Bad link', url: 'javascript:alert(1)' }]
            })
        });
        expect(resultInvalid).toBe(false);
        expect(unsafePayload.container.children).toEqual([unsafePayload.fallback]);
        expect(unsafePayload.container.getAttribute('aria-busy')).toBeNull();
    });
});
