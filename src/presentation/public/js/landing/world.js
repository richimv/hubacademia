/**
 * One fixed WebGL canvas whose destinations are measured from the normal HTML slot layout.
 * Safely degrades to static .webp stills on WebGL failure, context loss, Save-Data, or reduced motion.
 */
import { PARTICLE_SCENES } from './particle-shapes.js?v=83cf62384a59';
import { clamp, computeParticleFrame } from './world-math.js?v=83cf62384a59';
import { createParticleRenderer } from './particle-renderer.js?v=83cf62384a59';

export function initLandingWorld() {
    const canvas = document.getElementById('landing-webgl-stage');
    const slots = [...document.querySelectorAll('[data-particle-scene]')].filter(
        (slot) => Boolean(PARTICLE_SCENES[slot.dataset.particleScene])
    );
    if (!canvas || !slots.length) return;

    const root = document.documentElement;
    const button = document.querySelector('[data-motion-toggle]');
    const hero = slots[0];
    const osMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const connection = navigator.connection;
    const events = new AbortController();
    const { signal } = events;
    let renderer;
    let unavailable = false;
    let paused = false;
    let request = 0;
    let dirty = true;
    let width = 0;
    let height = 0;
    let scenes = [];
    let drag;
    let yawOffset = 0;
    let pitchOffset = 0;
    let time = 0;
    let previousTime;

    const canRender = () => !paused && !osMotion.matches && !connection?.saveData;
    const canAnimate = () => canRender() && !document.hidden;

    function schedule() {
        if (!request && renderer && canAnimate()) request = requestAnimationFrame(paint);
    }

    function stop() {
        cancelAnimationFrame(request);
        request = 0;
        previousTime = undefined;
    }

    function fallbackToStills(error) {
        if (error) console.warn('[Landing:particles] Static illustration:', error);
        stop();
        try { renderer?.dispose(); } catch (_) { /* ignore cleanup failures on lost context */ }
        renderer = undefined;
        unavailable = true;
        delete root.dataset.particles;
        if (button) button.hidden = true;
    }

    function measure() {
        dirty = false;
        width = canvas.clientWidth;
        height = canvas.clientHeight;
        const scrollY = window.scrollY;
        scenes = slots.map((slot) => {
            const bounds = slot.getBoundingClientRect();
            const style = getComputedStyle(slot);
            const fitX = Number(style.getPropertyValue('--particle-fit-x')) || 0.39;
            const fitY = Number(style.getPropertyValue('--particle-fit-y')) || 0.50;
            return {
                name: slot.dataset.particleScene,
                x: bounds.left + bounds.width / 2,
                y: scrollY + bounds.top + bounds.height / 2,
                scale: Math.min(bounds.width * fitX, bounds.height * fitY),
                radius: bounds.height / 2
            };
        });
        renderer.resize(width, height, window.devicePixelRatio);
    }

    function invalidate() {
        dirty = true;
        schedule();
    }

    function paint(now) {
        request = 0;
        if (!renderer || !canAnimate()) return;
        try {
            if (dirty) measure();
            if (width <= 0 || height <= 0 || !scenes.length) return;
            const frame = computeParticleFrame(scenes, window.scrollY, height);
            const cloud = frame.from === 'cloud' ? 1 - frame.disperse : 0;
            if (cloud > 0 && frame.opacity > 0) {
                time += previousTime === undefined ? 0 : Math.min(48, now - previousTime) / 1000;
                previousTime = now;
            } else {
                previousTime = undefined;
            }
            renderer.draw(
                frame,
                time,
                cloud * (yawOffset + 0.24 * Math.sin(time * 0.53)),
                cloud * (pitchOffset + 0.12 * Math.sin(time * 0.65)),
                cloud
            );
            if (root.dataset.particles !== 'active') root.dataset.particles = 'active';
            if (cloud > 0 && frame.opacity > 0) schedule();
        } catch (error) {
            fallbackToStills(error);
        }
    }

    function syncMotion() {
        const reduced = paused || osMotion.matches;
        if (root.dataset.reduceMotion !== String(reduced)) {
            root.dataset.reduceMotion = String(reduced);
            window.dispatchEvent(new CustomEvent('hub:motion-preference-changed', { detail: { reduced } }));
        }
        if (canAnimate() && !renderer && !unavailable) {
            try {
                renderer = createParticleRenderer(canvas);
            } catch (error) {
                console.warn('[Landing:particles] Static illustration:', error);
            }
            unavailable = !renderer;
        }
        if (button) {
            button.hidden = !renderer || osMotion.matches || Boolean(connection?.saveData);
            button.setAttribute('aria-pressed', String(paused));
            button.textContent = paused ? 'Reanudar animación' : 'Pausar animación';
        }
        if (renderer && canAnimate()) invalidate();
        else {
            stop();
            if (!renderer || !canRender()) delete root.dataset.particles;
        }
    }

    button?.addEventListener('click', () => {
        paused = !paused;
        syncMotion();
    }, { signal });

    hero.addEventListener('pointerdown', (event) => {
        if (event.pointerType !== 'mouse' || event.button !== 0 || root.dataset.particles !== 'active') return;
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
        hero.setPointerCapture(event.pointerId);
        hero.classList.add('is-dragging');
    }, { signal });
    hero.addEventListener('pointermove', (event) => {
        if (drag?.id !== event.pointerId) return;
        yawOffset = clamp(yawOffset + (event.clientX - drag.x) * 0.007, -0.48, 0.48);
        pitchOffset = clamp(pitchOffset + (event.clientY - drag.y) * 0.006, -0.30, 0.30);
        drag.x = event.clientX;
        drag.y = event.clientY;
        schedule();
    }, { signal });
    hero.addEventListener('lostpointercapture', () => {
        drag = undefined;
        hero.classList.remove('is-dragging');
    }, { signal });

    window.addEventListener('scroll', schedule, { passive: true, signal });
    window.addEventListener('resize', invalidate, { passive: true, signal });
    document.addEventListener('visibilitychange', syncMotion, { signal });
    osMotion.addEventListener('change', syncMotion, { signal });
    connection?.addEventListener('change', syncMotion, { signal });

    const observer = 'ResizeObserver' in window ? new ResizeObserver(invalidate) : null;
    observer?.observe(document.body);
    slots.forEach((slot) => observer?.observe(slot));
    document.fonts?.ready.then(invalidate).catch(() => {});

    canvas.addEventListener('webglcontextlost', (event) => {
        event.preventDefault();
        renderer = undefined;
        unavailable = true;
        syncMotion();
    }, { signal });
    canvas.addEventListener('webglcontextrestored', () => {
        unavailable = false;
        syncMotion();
    }, { signal });

    window.addEventListener('pagehide', (event) => {
        stop();
        if (event.persisted) return;
        observer?.disconnect();
        try { renderer?.dispose(); } catch (_) { /* ignore cleanup failures */ }
        renderer = undefined;
        events.abort();
    }, { signal });
    window.addEventListener('pageshow', syncMotion, { signal });

    syncMotion();
}
