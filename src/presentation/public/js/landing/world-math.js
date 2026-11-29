/**
 * Pure scroll-driven morph timing and density budgets in CSS pixels.
 * Scroll position is the sole deterministic input so forward and reverse scrolling stay identical.
 */

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const lerp = (start, end, amount) => start + (end - start) * amount;

/** Cubic smoothstep easing clamped to [0, 1]. */
export function smoothProgress(value) {
    const t = clamp(value, 0, 1);
    return t * t * (3 - 2 * t);
}

/** Returns per-viewport particle count and pixel ratio cap. */
export function particleDensity(width) {
    return width <= 760 ? { count: 6500, maxDpr: 1.25 } : { count: 15000, maxDpr: 1.5 };
}

function resting(scene, scrollY, height) {
    const y = scene.y - scrollY;
    const visible = y + scene.radius > 0 && y - scene.radius < height;
    return {
        from: scene.name,
        to: scene.name,
        x: scene.x,
        y,
        scale: scene.scale,
        disperse: 0,
        gather: 0,
        opacity: Number(visible)
    };
}

/**
 * Computes the active particle frame for the current vertical scroll offset.
 * Safeguards closely spaced zigzag slots so morph windows never overlap into the next slot.
 */
export function computeParticleFrame(scenes, scrollY, height) {
    if (!scenes.length) {
        return { from: 'cloud', to: 'cloud', x: 0, y: 0, scale: 0, disperse: 0, gather: 0, opacity: 0 };
    }

    for (let index = 0; index < scenes.length - 1; index++) {
        const from = scenes[index];
        const to = scenes[index + 1];
        const start = from.y - 0.35 * height;
        if (scrollY <= start) return resting(from, scrollY, height);

        const nextStart = index + 2 < scenes.length ? to.y - 0.35 * height : Infinity;
        const minEnd = Math.min(nextStart, start + height * 0.22);
        const end = Math.max(minEnd, to.y - 0.70 * height);
        if (scrollY >= end) continue;

        const duration = Math.max(1, end - start);
        const phaseLength = Math.min(duration * 0.47, height * 0.46);
        const disperse = smoothProgress((scrollY - start) / phaseLength);
        const gather = smoothProgress((scrollY - end + phaseLength) / phaseLength);
        const travel = smoothProgress((scrollY - start) / duration);
        const outY = Math.max(height * 0.28, from.y - scrollY);
        const inY = Math.min(height * 0.77, to.y - scrollY);
        // Short zigzag transitions remain luminous; long section jumps fade softly into stardust.
        const dispersedOpacity = lerp(0.66, 0.22, clamp((duration - height * 0.45) / (height * 0.75), 0, 1));
        return {
            from: from.name,
            to: to.name,
            x: lerp(from.x, to.x, travel),
            y: lerp(outY, inY, travel),
            scale: lerp(from.scale, to.scale, travel),
            disperse,
            gather,
            opacity: lerp(1, dispersedOpacity, disperse * (1 - gather))
        };
    }

    return resting(scenes.at(-1), scrollY, height);
}
