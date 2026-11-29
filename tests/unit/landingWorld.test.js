/** Timing, deterministic geometry and page integration for the shared particle canvas. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const publicDir = path.join(__dirname, '../../src/presentation/public');
const read = (file) => fs.readFileSync(path.join(publicDir, file), 'utf8');

function loadPureModule(file, exports) {
    const source = read(`js/landing/${file}`).replace(/^export\s+(?=(const|function)\b)/gm, '');
    return vm.runInNewContext(`(function() { ${source}\nreturn { ${exports} }; })()`, { Float32Array });
}

const { computeParticleFrame, particleDensity } = loadPureModule('world-math.js', 'computeParticleFrame, particleDensity');
const { PARTICLE_SCENES, buildShape, buildDispersedPoints } = loadPureModule('particle-shapes.js', 'PARTICLE_SCENES, buildShape, buildDispersedPoints');
const EXPECTED_SCENE_NAMES = ['cloud', 'docente', 'medico', 'flashcards', 'tutor', 'inicial', 'boletin', 'aprender'];
const centers = [420, 1250, 2050, 2850, 3650, 4450, 5250, 6050];
const scenes = Object.keys(PARTICLE_SCENES).map((name, index) => ({
    name, x: index % 2 === 0 ? 1000 : 375, y: centers[index], scale: 185, radius: 200
}));
const height = 900;

describe('Landing particle scenes', () => {
    test('mobile uses fewer points and a lower pixel ratio budget', () => {
        expect(particleDensity(390)).toEqual({ count: 6500, maxDpr: 1.25 });
        expect(particleDensity(1440)).toEqual({ count: 15000, maxDpr: 1.5 });
    });

    test('dissolves then assembles, with continuous boundaries in both directions', () => {
        for (let index = 0; index < scenes.length - 1; index++) {
            const from = scenes[index];
            const to = scenes[index + 1];
            const start = from.y - 0.35 * height;
            const end = to.y - 0.70 * height;
            const offsets = [start, start + 0.001, (start + end) / 2, end - 0.001, end];
            const frames = offsets.map((offset) => computeParticleFrame(scenes, offset, height));
            expect(frames[0]).toMatchObject({ from: from.name, to: from.name, disperse: 0, gather: 0 });
            expect(frames[1].x).toBeCloseTo(frames[0].x);
            expect(frames[1].y).toBeCloseTo(frames[0].y);
            expect(frames[2]).toMatchObject({ from: from.name, to: to.name, disperse: 1, gather: 0 });
            expect(frames[3].x).toBeCloseTo(frames[4].x);
            expect(frames[3].y).toBeCloseTo(frames[4].y);
            expect(frames[4]).toMatchObject({ from: to.name, to: to.name, disperse: 0, gather: 0 });
            expect(offsets.reverse().map((offset) => computeParticleFrame(scenes, offset, height))).toEqual(frames.reverse());
        }
    });

    test('closely spaced zigzag slots never invert or overlap into the next slot', () => {
        const tightScenes = EXPECTED_SCENE_NAMES.map((name, index) => ({
            name,
            x: index % 2 === 0 ? 1000 : 375,
            y: 420 + index * 460,
            scale: 185,
            radius: 200
        }));
        for (let index = 0; index < tightScenes.length - 1; index++) {
            const from = tightScenes[index];
            const to = tightScenes[index + 1];
            const start = from.y - 0.35 * height;
            const mid = start + height * 0.11;
            const frame = computeParticleFrame(tightScenes, mid, height);
            expect(frame.from).toBe(from.name);
            expect(frame.to).toBe(to.name);
            expect(Number.isFinite(frame.x)).toBe(true);
            expect(Number.isFinite(frame.y)).toBe(true);
            expect(frame.opacity).toBeGreaterThan(0);
        }
    });

    test('the last figure goes offscreen naturally and clears the drawing', () => {
        expect(computeParticleFrame(scenes, centers.at(-1) + 550, height).opacity).toBe(0);
    });

    test('each figure has distinct, finite and repeatable point sets', () => {
        expect(Object.keys(PARTICLE_SCENES)).toEqual(EXPECTED_SCENE_NAMES);
        const packed = Object.keys(PARTICLE_SCENES).map((name) => {
            const points = buildShape(name, 240);
            expect(points).toHaveLength(240 * 4);
            expect(Array.from(points).every(Number.isFinite)).toBe(true);
            expect(points).toEqual(buildShape(name, 240));
            return Buffer.from(points.buffer).toString('base64');
        });
        expect(new Set(packed).size).toBe(EXPECTED_SCENE_NAMES.length);
        expect(buildDispersedPoints(240)).toHaveLength(240 * 4);
    });

    test('the landing uses one canvas, one neuron and a static equivalent for each figure', () => {
        const html = read('index.html');
        const landingCss = read('css/landing-home.css');
        const landingEntry = read('js/landing-home.js');
        const motionJs = read('js/landing/motion.js');

        expect(html).toContain('<html lang="es" data-theme="dark" data-theme-locked="dark">');
        expect(html).not.toContain('id="theme-toggle-btn"');
        expect(html).not.toContain('id="chapter-rail"');
        expect(html).not.toContain('id="planes-section"');
        expect(html).not.toContain('VERTEX AI');
        expect(html).toContain('href="/pricing"');
        expect(html).toContain('href="/notas"');
        expect(html.match(/<canvas\b/g)).toHaveLength(1);
        expect(html).toContain('id="landing-webgl-stage"');
        expect(html).toContain('data-motion-toggle');
        expect(html).toContain('id="landing-bulletin-preview"');
        expect(html).not.toContain('id="tools-live-stage"');
        expect(html).not.toContain('id="inicial-demo"');
        expect(html).toContain('"@type":"Organization"');
        expect(html).not.toContain('data-media-slot');
        expect(html).not.toMatch(/[↗→]|fa-(arrow|external-link)/);
        expect([...html.matchAll(/data-vision-stage="([a-z]+)"/g)].map((match) => match[1])).toEqual(['hoy', 'formacion', 'instituciones']);

        [html, landingCss, landingEntry, motionJs].forEach((source) => {
            expect(source).not.toContain('stars.webp');
            expect(source).not.toContain('demos.js');
            expect(source).not.toContain('data.js');
        });

        ['js/landing/demos.js', 'js/landing/data.js', 'assets/editorial/stars.webp'].forEach((deadAsset) => {
            expect(fs.existsSync(path.join(publicDir, deadAsset))).toBe(false);
        });
        ['cards.webp', 'blocks.webp', 'bulletin.webp', 'vision.webp', 'aplicar.webp', 'construir.webp'].forEach((obsoleteStill) => {
            expect(fs.existsSync(path.join(publicDir, 'assets/landing/particles', obsoleteStill))).toBe(false);
        });

        const names = [...html.matchAll(/data-particle-scene="([a-z]+)"/g)].map((match) => match[1]);
        expect(names).toEqual(EXPECTED_SCENE_NAMES);
        names.forEach((name) => {
            const asset = `assets/landing/particles/${name}.webp`;
            expect(html).toContain(`/${asset}`);
            expect(fs.existsSync(path.join(publicDir, asset))).toBe(true);
        });
        expect(landingEntry).toMatch(/['"]\.\/landing\/world\.js\?v=[^'"]+['"]/);
        expect(landingEntry).toMatch(/['"]\.\/landing\/bulletin-preview\.js\?v=[^'"]+['"]/);
    });

    test('the shared dark theme maintains neutral surfaces', () => {
        const themeCss = read('css/theme.css');
        expect(themeCss).toContain('--bg-main: #050507;');
        expect(themeCss).toContain('--bg-secondary: #0d0d10;');
        expect(themeCss).toContain('--bg-tertiary: #141418;');
    });
});
