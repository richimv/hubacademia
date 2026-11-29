/**
 * Scroll and reveal effects for the landing page.
 * Underlying HTML content stays visible if JS or animations are disabled.
 */
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const runningAnimations = new Set();

function isMotionDisabled() {
    return reducedMotion.matches || document.documentElement.dataset.reduceMotion === 'true';
}

/**
 * Runs a GPU-composited Web Animation unless motion is disabled.
 * @param {Element | null} element
 * @param {Keyframe[]} keyframes
 * @param {KeyframeAnimationOptions} [options]
 */
function animate(element, keyframes, options = {}) {
    if (!element || isMotionDisabled() || !element.animate) return;
    const animation = element.animate(keyframes, {
        duration: 540,
        easing: 'cubic-bezier(.22,1,.36,1)',
        ...options
    });
    runningAnimations.add(animation);
    const release = () => runningAnimations.delete(animation);
    animation.finished.then(release, release);
}

/**
 * Observes [data-reveal] blocks and applies subtle, reduced-motion-safe entrance motion.
 */
export function initReveals() {
    if (!('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver((entries) => {
        entries.forEach(({ target, isIntersecting }) => {
            if (!isIntersecting) return;
            observer.unobserve(target);
            const parent = target.parentElement;
            const siblings = parent ? [...parent.querySelectorAll(':scope > [data-reveal]')] : [];
            const index = Math.max(0, siblings.indexOf(target));
            animate(
                target,
                [
                    { opacity: 0.25, transform: 'translate3d(0, 20px, 0)' },
                    { opacity: 1, transform: 'translate3d(0, 0, 0)' }
                ],
                { duration: 720, delay: Math.min(index, 3) * 75 }
            );
        });
    }, { threshold: 0.08, rootMargin: '0px 0px -6% 0px' });

    document.querySelectorAll('[data-reveal]').forEach((element) => observer.observe(element));
}

function initVisionRoadmap() {
    const section = document.getElementById('vision-section');
    const stages = [...(section?.querySelectorAll('[data-vision-stage]') || [])];
    if (!stages.length) return;

    let active = -1;
    let scrollStage = -1;
    let frame = 0;

    function activate(index) {
        if (index === active) return;
        active = index;
        section.dataset.activeStage = stages[index].dataset.visionStage;
        stages.forEach((stage, candidate) => stage.setAttribute('aria-pressed', String(candidate === index)));
    }

    function update() {
        frame = 0;
        if (isMotionDisabled()) return;
        const bounds = section.getBoundingClientRect();
        const start = window.scrollY + bounds.top - Math.min(120, innerHeight * 0.22);
        const remaining = document.documentElement.scrollHeight - innerHeight - start;
        const span = Math.max(1, Math.min(Math.min(bounds.height, innerHeight) * 0.58, remaining));
        const progress = (window.scrollY - start) / span;
        const next = Math.max(0, Math.min(stages.length - 1, Math.floor(progress * stages.length)));
        if (next === scrollStage) return;
        scrollStage = next;
        activate(next);
    }

    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    stages.forEach((stage, index) => {
        stage.disabled = false;
        stage.addEventListener('click', () => activate(index));
    });
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    window.addEventListener('hub:motion-preference-changed', schedule);
    activate(0);
    schedule();
}

/** Use the existing ScrollTrigger timeline for the header progress bar. */
export function initScrollMotion() {
    initVisionRoadmap();
    const gsap = window.gsap;
    const ScrollTrigger = window.ScrollTrigger;
    if (!gsap || !ScrollTrigger) return;
    gsap.registerPlugin(ScrollTrigger);

    let effects = null;

    function sync() {
        effects?.revert();
        effects = null;
        if (isMotionDisabled()) return;

        effects = gsap.context(() => {
            gsap.to('#home-reading-progress', {
                scaleX: 1,
                ease: 'none',
                scrollTrigger: {
                    trigger: document.body,
                    start: 'top top',
                    end: 'bottom bottom',
                    scrub: true
                }
            });

        });
    }

    window.addEventListener('hub:motion-preference-changed', sync);
    sync();
    document.fonts?.ready.then(() => ScrollTrigger.refresh());
    window.addEventListener('pageshow', () => ScrollTrigger.refresh());
}

reducedMotion.addEventListener('change', (event) => {
    if (event.matches) runningAnimations.forEach((animation) => animation.cancel());
});
window.addEventListener('hub:motion-preference-changed', (event) => {
    if (event.detail?.reduced) runningAnimations.forEach((animation) => animation.cancel());
});
