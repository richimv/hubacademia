/**
 * Rasterizes synchronized 900x700 RGBA .webp stills directly from particle-shapes.js
 * using the same perspective projection, shading, and soft-point falloff as particle-renderer.js.
 * Also removes obsolete 5-scene stills (cards, blocks, bulletin, vision).
 */
const fs = require('fs/promises');
const fsSync = require('fs');
const path = require('path');
const vm = require('vm');
const sharp = require('sharp');

const WIDTH = 900;
const HEIGHT = 700;
const COUNT = 15000;
const PIXEL_RATIO = 1.5;
const SCALE = Math.min(WIDTH * 0.39, HEIGHT * 0.50);

const ROOT = path.resolve(__dirname, '..');
const SHAPES_PATH = path.join(ROOT, 'src/presentation/public/js/landing/particle-shapes.js');
const OUT_DIR = path.join(ROOT, 'src/presentation/public/assets/landing/particles');
const OBSOLETE_STILLS = ['cards.webp', 'blocks.webp', 'bulletin.webp', 'vision.webp'];

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (edge0, edge1, x) => {
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
};

/** Loads particle-shapes.js in a clean VM context matching the unit test loader. */
function loadShapesModule() {
    const source = fsSync.readFileSync(SHAPES_PATH, 'utf8').replace(/^export\s+(?=(const|function)\b)/gm, '');
    return vm.runInNewContext(
        `(function() { ${source}\nreturn { PARTICLE_SCENES, buildShape, buildDispersedPoints }; })()`,
        { Float32Array }
    );
}

/** Projects and rasterizes a single scene's Float32Array into a straight RGBA Uint8Array buffer. */
function rasterizeScene(points, dispersed, tint) {
    const accum = new Float32Array(WIDTH * HEIGHT * 4);
    const indices = new Uint32Array(COUNT);
    for (let i = 0; i < COUNT; i++) indices[i] = i;

    // Sort back-to-front by z so front particles composite cleanly over rear particles.
    indices.sort((a, b) => points[a * 4 + 2] - points[b * 4 + 2]);

    const cx = WIDTH * 0.5;
    const cy = HEIGHT * 0.5;
    const shadow = [
        lerp(0.08, tint[0] * 0.42, 0.45),
        lerp(0.24, tint[1] * 0.42, 0.45),
        lerp(0.56, tint[2] * 0.42, 0.45)
    ];

    for (let idx = 0; idx < COUNT; idx++) {
        const p = indices[idx];
        const off = p * 4;
        const x = points[off];
        const y = points[off + 1];
        const z = points[off + 2];
        const pointLight = points[off + 3];
        const seed = dispersed[off + 3];

        const perspective = 4.0 / (4.0 - z);
        const px = cx + x * SCALE * perspective;
        const py = cy - y * SCALE * perspective;

        const light = clamp(pointLight * 0.65 + z * 0.20 + x * 0.08 + 0.16, 0.04, 1.0);
        const spec = smoothstep(0.68, 1.0, light) * 0.72;
        const r = lerp(lerp(shadow[0], tint[0], light), 0.92, spec);
        const g = lerp(lerp(shadow[1], tint[1], light), 0.97, spec);
        const b = lerp(lerp(shadow[2], tint[2], light), 1.0, spec);
        const baseOpacity = lerp(0.28, 0.96, light) * (0.76 + 0.24 * seed);

        const diameter = PIXEL_RATIO * perspective * (1.55 + 2.1 * seed * light);
        const radius = Math.max(1.0, diameter * 0.52);
        const minX = Math.max(0, Math.floor(px - radius));
        const maxX = Math.min(WIDTH - 1, Math.ceil(px + radius));
        const minY = Math.max(0, Math.floor(py - radius));
        const maxY = Math.min(HEIGHT - 1, Math.ceil(py + radius));

        for (let iy = minY; iy <= maxY; iy++) {
            const dy = iy + 0.5 - py;
            for (let ix = minX; ix <= maxX; ix++) {
                const dx = ix + 0.5 - px;
                const distNorm = Math.hypot(dx, dy) / radius;
                if (distNorm >= 1.0) continue;

                const alpha = baseOpacity * (1.0 - smoothstep(0.27, 1.0, distNorm));
                if (alpha <= 0.002) continue;

                const dstOff = (iy * WIDTH + ix) * 4;
                const invA = 1.0 - alpha;
                accum[dstOff] = r * alpha + accum[dstOff] * invA;
                accum[dstOff + 1] = g * alpha + accum[dstOff + 1] * invA;
                accum[dstOff + 2] = b * alpha + accum[dstOff + 2] * invA;
                accum[dstOff + 3] = alpha + accum[dstOff + 3] * invA;
            }
        }
    }

    // Un-premultiply RGBA for sharp WebP encoding without dark fringes.
    const out = Buffer.alloc(WIDTH * HEIGHT * 4);
    for (let i = 0; i < accum.length; i += 4) {
        const a = accum[i + 3];
        if (a <= 0.0005) continue;
        const inv = 255 / a;
        out[i] = Math.min(255, Math.round(accum[i] * inv));
        out[i + 1] = Math.min(255, Math.round(accum[i + 1] * inv));
        out[i + 2] = Math.min(255, Math.round(accum[i + 2] * inv));
        out[i + 3] = Math.min(255, Math.round(a * 255));
    }
    return out;
}

async function main() {
    const { PARTICLE_SCENES, buildShape, buildDispersedPoints } = loadShapesModule();
    await fs.mkdir(OUT_DIR, { recursive: true });

    for (const obsolete of OBSOLETE_STILLS) {
        const target = path.join(OUT_DIR, obsolete);
        try {
            await fs.unlink(target);
            console.log(`Deleted obsolete still: ${obsolete}`);
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
        }
    }

    const dispersed = buildDispersedPoints(COUNT);
    const sceneNames = Object.keys(PARTICLE_SCENES);

    for (const name of sceneNames) {
        const points = buildShape(name, COUNT);
        if (points.length !== COUNT * 4 || !points.every(Number.isFinite)) {
            throw new Error(`Invalid geometry generated for scene "${name}"`);
        }

        const rawRgba = rasterizeScene(points, dispersed, PARTICLE_SCENES[name]);
        const outputPath = path.join(OUT_DIR, `${name}.webp`);
        const result = await sharp(rawRgba, {
            raw: { width: WIDTH, height: HEIGHT, channels: 4 }
        })
            .webp({ quality: 88, alphaQuality: 92, effort: 5 })
            .toFile(outputPath);

        console.log(`Rendered ${name}.webp (${result.width}x${result.height}, ${(result.size / 1024).toFixed(1)} KB)`);
    }
}

main().catch((error) => {
    console.error('[render-particle-stills] Failed:', error);
    process.exitCode = 1;
});
