/**
 * LANDING ENTRY — modular orchestration only.
 * Content: index.html / bulletin preview: landing/bulletin-preview.js / particles: landing/world.js.
 * Global session, account menu and Hubi remain owned by app.js.
 */
import { initBulletinPreview } from './landing/bulletin-preview.js?v=718c088afc9a';
import { initMobileMenu, initGuide, initNavigation } from './landing/navigation.js?v=718c088afc9a';
import { initReveals, initScrollMotion } from './landing/motion.js?v=718c088afc9a';
import { initLandingWorld } from './landing/world.js?v=718c088afc9a';

function initLanding() {
    if (!document.body.classList.contains('landing-page')) return;

    const initializers = [
        ['mobile-menu', initMobileMenu],
        ['guide-link', initGuide],
        ['bulletin-preview', () => {
            initBulletinPreview().catch((error) => {
                console.warn('[Landing:bulletin-preview]', error);
            });
        }],
        ['reveals', initReveals],
        ['navigation', initNavigation],
        ['scroll', initScrollMotion],
        ['world', initLandingWorld]
    ];

    for (const [name, initialize] of initializers) {
        try {
            initialize();
        } catch (error) {
            console.error(`[Landing:${name}]`, error);
        }
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initLanding, { once: true });
} else {
    initLanding();
}
