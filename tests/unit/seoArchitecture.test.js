const fs = require('fs');
const path = require('path');

describe('SEO Architecture & Indexing Test Suite', () => {
    const publicDir = path.join(__dirname, '../../src/presentation/public');

    const publicPages = [
        'index.html',
        'pricing.html',
        'repaso.html',
        'simulator-dashboard.html',
        'library.html'
    ];

    const legalNoindexPages = [
        'privacy.html',
        'terms.html'
    ];

    const privatePages = [
        'notas.html',
        'login.html',
        'admin.html',
        'profile.html',
        'flashcards.html',
        'quiz.html'
    ];

    const retiredHtmlPages = [
        'course.html',
        'resource.html',
        'dashboard.html',
        'deck-editor.html'
    ];

    describe('1. Public Pages SEO Meta Tags & Schema Validation', () => {
        publicPages.forEach(page => {
            test(`${page} has valid title, meta description, canonical link, and Open Graph tags`, () => {
                const filePath = path.join(publicDir, page);
                expect(fs.existsSync(filePath)).toBe(true);
                const content = fs.readFileSync(filePath, 'utf8');

                // Title check
                expect(content).toMatch(/<title>[^<]+<\/title>/i);
                
                // Canonical check
                expect(content).toMatch(/<link\s+rel="canonical"\s+href="https:\/\/www\.hubacademia\.com/i);
                
                // Meta Description check
                expect(content).toMatch(/<meta\s+name="description"\s+content="[^"]+"/i);

                // Open Graph check
                expect(content).toMatch(/<meta\s+property="og:title"/i);
                expect(content).toMatch(/<meta\s+property="og:description"/i);
                expect(content).toMatch(/<meta\s+property="og:image"/i);

                // Check noindex is NOT present on public pages
                expect(content).not.toMatch(/<meta\s+name="robots"\s+content="noindex/i);
            });
        });

        test('index.html describes the actual organization, website, and canonical sitelinks navigation without fabricated reviews', () => {
            const content = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
            const match = content.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/i);
            expect(match).not.toBeNull();
            const parsed = JSON.parse(match[1]);
            expect(parsed['@context']).toBe('https://schema.org');
            expect(parsed['@graph'].some(node => node['@type'] === 'Organization')).toBe(true);
            expect(parsed['@graph'].some(node => node['@type'] === 'WebSite')).toBe(true);
            const navUrls = parsed['@graph']
                .filter(node => node['@type'] === 'SiteNavigationElement')
                .map(node => node.url);
            expect(navUrls).toEqual(expect.arrayContaining([
                'https://www.hubacademia.com/simulator-dashboard',
                'https://www.hubacademia.com/repaso',
                'https://www.hubacademia.com/library',
                'https://www.hubacademia.com/pricing'
            ]));
            const navMatch = content.match(/<nav class="exec-nav"[\s\S]*?<\/nav>/i);
            expect(navMatch).not.toBeNull();
            ['/simulator-dashboard', '/repaso', '/library', '/pricing'].forEach(href => {
                expect(navMatch[0]).toContain(`href="${href}"`);
            });
            expect(content).not.toContain('"aggregateRating"');
            expect(content).not.toContain('"review"');
        });

        legalNoindexPages.forEach(page => {
            test(`legal page ${page} stays publicly accessible with canonical and noindex, follow to protect Sitelinks`, () => {
                const filePath = path.join(publicDir, page);
                expect(fs.existsSync(filePath)).toBe(true);
                const content = fs.readFileSync(filePath, 'utf8');
                expect(content).toMatch(/<title>[^<]+<\/title>/i);
                expect(content).toMatch(/<link\s+rel="canonical"\s+href="https:\/\/www\.hubacademia\.com\/(privacy|terms)"/i);
                expect(content).toMatch(/<meta\s+name="robots"\s+content="noindex,\s*follow"/i);
            });
        });

        test('pricing.html describes the real access-pass page without fabricated reviews', () => {
            const content = fs.readFileSync(path.join(publicDir, 'pricing.html'), 'utf8');
            const match = content.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/i);
            expect(match).not.toBeNull();
            const parsed = JSON.parse(match[1]);
            expect(parsed['@context']).toBe('https://schema.org');
            expect(parsed['@type']).toBe('WebPage');
            expect(parsed.url).toBe('https://www.hubacademia.com/pricing');
            expect(content).not.toContain('"aggregateRating"');
            expect(content).not.toContain('"review"');
        });
        test('simulator-dashboard.html uses valid WebApplication Schema.org JSON-LD', () => {
            const content = fs.readFileSync(path.join(publicDir, 'simulator-dashboard.html'), 'utf8');
            const match = content.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/i);
            expect(match).not.toBeNull();
            const parsed = JSON.parse(match[1]);
            expect(parsed['@context']).toBe('https://schema.org');
            expect(parsed['@type']).toBe('WebApplication');
            expect(parsed.applicationCategory).toBe('EducationalApplication');
        });
    });

    describe('2. Private Pages Noindex Enforcement & Retired Pages Removal', () => {
        privatePages.forEach(page => {
            test(`${page} MUST have noindex robots directive`, () => {
                const filePath = path.join(publicDir, page);
                expect(fs.existsSync(filePath)).toBe(true);
                const content = fs.readFileSync(filePath, 'utf8');
                expect(content).toMatch(/<meta\s+name="robots"\s+content="noindex/i);
            });
        });

        retiredHtmlPages.forEach(page => {
            test(`retired page ${page} MUST be deleted from public directory`, () => {
                expect(fs.existsSync(path.join(publicDir, page))).toBe(false);
            });
        });
    });

    describe('3. Robots.txt & Vercel X-Robots-Tag De-confliction Validation', () => {
        test('robots.txt disallows backend/admin routes, avoids blocking noindex/301 routes, and declares sitemap', () => {
            const robotsPath = path.join(publicDir, 'robots.txt');
            expect(fs.existsSync(robotsPath)).toBe(true);
            const content = fs.readFileSync(robotsPath, 'utf8');

            expect(content).toMatch(/Disallow:\s*\/admin/);
            expect(content).not.toMatch(/Disallow:\s*\/dashboard/);
            expect(content).toMatch(/Disallow:\s*\/api\//);
            expect(content).toMatch(/Sitemap:\s*https:\/\/www\.hubacademia\.com\/sitemap\.xml/);

            // Routes carrying noindex or 301 redirects must remain crawlable so Googlebot reads the directive
            ['/quiz', '/profile', '/notas', '/login', '/simulators', '/flashcards', '/deck-editor']
                .forEach(route => {
                    expect(content).not.toMatch(new RegExp(`^Disallow:\\s*${route}\\b`, 'm'));
                });
        });

        test('vercel.json sends X-Robots-Tag noindex on active private routes and 301 redirects retired routes', () => {
            const vercelPath = path.join(__dirname, '../../vercel.json');
            const vercelConfig = JSON.parse(fs.readFileSync(vercelPath, 'utf8'));

            const noindexSources = vercelConfig.headers
                .filter(rule => (rule.headers || []).some(h => h.key === 'X-Robots-Tag' && /noindex/i.test(h.value)))
                .map(rule => rule.source)
                .join(' ');
            expect(noindexSources.length).toBeGreaterThan(0);
            ['admin', 'login', 'profile', 'flashcards', 'quiz', 'notas']
                .forEach(segment => {
                    expect(noindexSources).toContain(segment);
                });

            const redirectSources = (vercelConfig.redirects || []).map(r => `${r.source}->${r.destination}:${r.permanent}`);
            expect(redirectSources).toContain('/simulators->/simulator-dashboard:true');
            expect(redirectSources).toContain('/notes->/notas:true');
            expect(redirectSources).toContain('/my-vocabulary->/repaso:true');
            expect(redirectSources).toContain('/language-tutor->/simulator-dashboard:true');
        });
    });

    describe('4. Sitemap.xml Canonical Consistency Validation', () => {
        test('sitemap.xml only includes active clean URLs and excludes obsolete pages', () => {
            const sitemapPath = path.join(publicDir, 'sitemap.xml');
            expect(fs.existsSync(sitemapPath)).toBe(true);
            const content = fs.readFileSync(sitemapPath, 'utf8');

            // Must include active pages
            expect(content).toMatch(/<loc>https:\/\/www\.hubacademia\.com\/<\/loc>/);
            expect(content).toMatch(/<loc>https:\/\/www\.hubacademia\.com\/simulator-dashboard<\/loc>/);
            expect(content).toMatch(/<loc>https:\/\/www\.hubacademia\.com\/repaso<\/loc>/);
            expect(content).toMatch(/<loc>https:\/\/www\.hubacademia\.com\/library<\/loc>/);
            expect(content).toMatch(/<loc>https:\/\/www\.hubacademia\.com\/pricing<\/loc>/);

            // Must NOT include obsolete/draft/legal pages
            expect(content).not.toMatch(/<loc>https:\/\/www\.hubacademia\.com\/simulators<\/loc>/);
            expect(content).not.toMatch(/<loc>https:\/\/www\.hubacademia\.com\/login<\/loc>/);
            expect(content).not.toMatch(/<loc>https:\/\/www\.hubacademia\.com\/course<\/loc>/);
            expect(content).not.toMatch(/<loc>https:\/\/www\.hubacademia\.com\/resource<\/loc>/);
            expect(content).not.toMatch(/<loc>https:\/\/www\.hubacademia\.com\/privacy<\/loc>/);
            expect(content).not.toMatch(/<loc>https:\/\/www\.hubacademia\.com\/terms<\/loc>/);

            // Must NOT contain .html in URLs
            expect(content).not.toMatch(/\.html<\/loc>/);
        });
    });
});
