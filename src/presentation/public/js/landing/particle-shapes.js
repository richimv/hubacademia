/**
 * Deterministic parametric 3D particle sculptures for the Hub Academia landing page.
 * Each point is packed as [x, y, z, light] in a Float32Array; `light` drives depth and rim shading.
 */

/** Ordered scene registry mapping each landing section ID to its primary RGB tint. */
export const PARTICLE_SCENES = Object.freeze({
    cloud: [0.44, 0.78, 1.0],
    docente: [0.32, 0.65, 1.0],
    medico: [0.18, 0.85, 0.75],
    flashcards: [0.42, 0.68, 1.0],
    tutor: [0.34, 0.80, 1.0],
    inicial: [0.24, 0.86, 0.78],
    boletin: [0.54, 0.76, 1.0],
    aprender: [0.28, 0.82, 1.0]
});

/** Deterministic 32-bit LCG PRNG so particle layouts never flicker across reloads. */
function randomSequence(seed) {
    return () => {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        return seed / 4294967296;
    };
}

/** Rotates a 3D point by yaw (Y axis) then pitch (X axis). */
function rotatePoint(x, y, z, yaw, pitch) {
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const cx = Math.cos(pitch);
    const sx = Math.sin(pitch);
    const rx = x * cy + z * sy;
    const rz = z * cy - x * sy;
    return [rx, y * cx - rz * sx, y * sx + rz * cx];
}

/** Normalizes a 3D vector with a safe fallback axis. */
function normalize3(x, y, z) {
    const length = Math.hypot(x, y, z);
    return length > 1e-6 ? [x / length, y / length, z / length] : [0, 1, 0];
}

/** Builds an orthonormal tangent basis (u, v) perpendicular to a normal vector. */
function makeBasis(nx, ny, nz) {
    const [ax, ay, az] = normalize3(nx, ny, nz);
    const ref = Math.abs(ay) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const [ux, uy, uz] = normalize3(
        ay * ref[2] - az * ref[1],
        az * ref[0] - ax * ref[2],
        ax * ref[1] - ay * ref[0]
    );
    const vx = ay * uz - az * uy;
    const vy = az * ux - ax * uz;
    const vz = ax * uy - ay * ux;
    return [[ux, uy, uz], [vx, vy, vz]];
}

/** Evaluates directional surface lighting from a normalized normal and base intensity. */
function shadeNormal(nx, ny, nz, baseLight) {
    const keyDot = nx * 0.36 + ny * 0.56 + nz * 0.74;
    const rim = 1 - Math.abs(nz);
    return Math.max(0.18, Math.min(1.25, baseLight * (0.64 + 0.34 * keyDot + 0.24 * rim)));
}

/** Samples the multi-lobed sculptural wave/cloud nebula shared by dispersion and Hero. */
function sampleCloud(random, radius, sculpturalWaves = false) {
    if (sculpturalWaves && random() < 0.32) {
        const ribbon = Math.floor(random() * 3);
        const u = random() * 2 - 1;
        const envelope = Math.cos(u * Math.PI * 0.48);
        const v = (random() - 0.5) * 0.42 * envelope;
        const phase = ribbon * 2.09;
        const x = u * 0.96 * radius;
        const y = (0.24 * Math.sin(u * 2.8 + phase) * envelope + (ribbon - 1) * 0.18 * envelope + v * 0.40) * radius;
        const z = (0.30 * Math.cos(u * 2.3 - phase) * envelope + v * 0.52) * radius;
        const edge = Math.abs(v) / Math.max(0.05, 0.21 * envelope);
        return [x, y, z, 0.44 + 0.56 * Math.min(1, Math.max(0.28, edge))];
    }

    const vertical = random() * 2 - 1;
    const angle = random() * 2 * Math.PI;
    const ring = Math.sqrt(Math.max(0, 1 - vertical * vertical));
    const lobe = 1 + 0.22 * Math.sin(3 * angle + vertical * 3) + 0.12 * Math.cos(5 * angle - vertical * 4);
    const scale = radius * lobe * Math.pow(random(), 0.34);
    const x = ring * Math.cos(angle) * scale;
    const z = ring * Math.sin(angle) * scale;
    const y = (0.66 * vertical + 0.19 * Math.sin(x * 3.4)) * scale;
    return [1.06 * x, y, z * 0.76, 0.32 + 0.68 * random()];
}

/** Shared distribution used between scenes when particles disperse into ambient space. */
export function buildDispersedPoints(count) {
    const random = randomSequence(80611);
    const points = new Float32Array(count * 4);
    for (let offset = 0; offset < points.length; offset += 4) {
        const [x, y, z, light] = sampleCloud(random, 1.15 + random() * 0.62, false);
        points.set([x, y, z, light], offset);
    }
    return points;
}

/**
 * Creates a weighted parametric 3D sculpture sampler.
 * Primitives concentrate samples on silhouettes and rims for crisp legibility.
 */
function makeSculpture() {
    const parts = [];
    let total = 0;

    function add(weight, sample) {
        if (weight <= 0) return;
        total += weight;
        parts.push({ end: total, sample });
    }

    /** Tapered 3D cubic Bezier tube with shell-biased cylindrical cross-section. */
    function bezierTube(p0, p1, p2, p3, r0, r1, light = 1, weight = 1, rimBias = 0.72) {
        const approxLen =
            Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]) +
            Math.hypot(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]) +
            Math.hypot(p3[0] - p2[0], p3[1] - p2[1], p3[2] - p2[2]);
        add(Math.max(0.08, approxLen) * weight, (random) => {
            const t = random();
            const mt = 1 - t;
            const mt2 = mt * mt;
            const t2 = t * t;
            const bx = mt2 * mt * p0[0] + 3 * mt2 * t * p1[0] + 3 * mt * t2 * p2[0] + t2 * t * p3[0];
            const by = mt2 * mt * p0[1] + 3 * mt2 * t * p1[1] + 3 * mt * t2 * p2[1] + t2 * t * p3[1];
            const bz = mt2 * mt * p0[2] + 3 * mt2 * t * p1[2] + 3 * mt * t2 * p2[2] + t2 * t * p3[2];

            const tx = 3 * mt2 * (p1[0] - p0[0]) + 6 * mt * t * (p2[0] - p1[0]) + 3 * t2 * (p3[0] - p2[0]);
            const ty = 3 * mt2 * (p1[1] - p0[1]) + 6 * mt * t * (p2[1] - p1[1]) + 3 * t2 * (p3[1] - p2[1]);
            const tz = 3 * mt2 * (p1[2] - p0[2]) + 6 * mt * t * (p2[2] - p1[2]) + 3 * t2 * (p3[2] - p2[2]);

            const [u, v] = makeBasis(tx, ty, tz);
            const theta = random() * Math.PI * 2;
            const radial = (r0 + (r1 - r0) * t) * (rimBias + (1 - rimBias) * Math.sqrt(random()));
            const ct = Math.cos(theta);
            const st = Math.sin(theta);
            const nx = u[0] * ct + v[0] * st;
            const ny = u[1] * ct + v[1] * st;
            const nz = u[2] * ct + v[2] * st;
            return [bx + nx * radial, by + ny * radial, bz + nz * radial, shadeNormal(nx, ny, nz, light)];
        });
    }

    /** Curved quadratic Bezier tube helper delegating to cubic Bezier. */
    function quadTube(p0, p1, p2, r0, r1, light = 1, weight = 1, rimBias = 0.72) {
        const c1 = [p0[0] + (2 / 3) * (p1[0] - p0[0]), p0[1] + (2 / 3) * (p1[1] - p0[1]), p0[2] + (2 / 3) * (p1[2] - p0[2])];
        const c2 = [p2[0] + (2 / 3) * (p1[0] - p2[0]), p2[1] + (2 / 3) * (p1[1] - p2[1]), p2[2] + (2 / 3) * (p1[2] - p2[2])];
        bezierTube(p0, c1, c2, p2, r0, r1, light, weight, rimBias);
    }

    /** Shell-biased 3D ellipsoid with directional normal lighting. */
    function ellipsoid(center, radii, yaw = 0, pitch = 0, light = 1, weight = 1, shellBias = 0.82) {
        add(weight, (random) => {
            const z = random() * 2 - 1;
            const theta = random() * Math.PI * 2;
            const r = Math.sqrt(Math.max(0, 1 - z * z));
            const shell = shellBias + (1 - shellBias) * Math.pow(random(), 0.5);
            const lx = r * Math.cos(theta) * radii[0] * shell;
            const ly = z * radii[1] * shell;
            const lz = r * Math.sin(theta) * radii[2] * shell;
            const [rx, ry, rz] = rotatePoint(lx, ly, lz, yaw, pitch);
            const [nx, ny, nz] = normalize3(...rotatePoint(r * Math.cos(theta) / radii[0], z / radii[1], r * Math.sin(theta) / radii[2], yaw, pitch));
            return [center[0] + rx, center[1] + ry, center[2] + rz, shadeNormal(nx, ny, nz, light)];
        });
    }

    /** Curved 2D manifold in 3D space with luminous perimeter edge emphasis. */
    function curvedSheet(origin, uVec, vVec, bendFn, light = 0.9, weight = 1, rimBoost = 0.42) {
        add(weight, (random) => {
            let u = random();
            let v = random();
            let isRim = false;
            if (random() < rimBoost) {
                isRim = true;
                const side = Math.floor(random() * 4);
                const jitter = (random() - 0.5) * 0.018;
                if (side === 0) u = Math.max(0, Math.min(1, jitter));
                else if (side === 1) u = Math.max(0, Math.min(1, 1 + jitter));
                else if (side === 2) v = Math.max(0, Math.min(1, jitter));
                else v = Math.max(0, Math.min(1, 1 + jitter));
            }
            const [bx, by, bz] = bendFn ? bendFn(u, v) : [0, 0, 0];
            const x = origin[0] + uVec[0] * u + vVec[0] * v + bx;
            const y = origin[1] + uVec[1] * u + vVec[1] * v + by;
            const z = origin[2] + uVec[2] * u + vVec[2] * v + bz;
            const edgeLight = isRim ? light * 1.12 : light * (0.48 + 0.38 * (1 - Math.abs(u - 0.5)));
            return [x, y, z, Math.min(1.2, edgeLight)];
        });
    }

    /** Parametric 3D torus ring or partial orbital arc. */
    function torusRing(center, majorR, minorR, normal, arcStart = 0, arcEnd = Math.PI * 2, light = 1, weight = 1) {
        const [u, v] = makeBasis(normal[0], normal[1], normal[2]);
        const span = Math.abs(arcEnd - arcStart);
        add(Math.max(0.2, majorR * span * 0.35) * weight, (random) => {
            const phi = arcStart + (arcEnd - arcStart) * random();
            const psi = random() * Math.PI * 2;
            const cp = Math.cos(phi);
            const sp = Math.sin(phi);
            const rx = u[0] * cp + v[0] * sp;
            const ry = u[1] * cp + v[1] * sp;
            const rz = u[2] * cp + v[2] * sp;

            const [nx, ny, nz] = normalize3(normal[0], normal[1], normal[2]);
            const tubeR = minorR * (0.62 + 0.38 * Math.sqrt(random()));
            const cpsi = Math.cos(psi);
            const spsi = Math.sin(psi);
            const ox = (rx * cpsi + nx * spsi) * tubeR;
            const oy = (ry * cpsi + ny * spsi) * tubeR;
            const oz = (rz * cpsi + nz * spsi) * tubeR;

            return [
                center[0] + rx * majorR + ox,
                center[1] + ry * majorR + oy,
                center[2] + rz * majorR + oz,
                shadeNormal(rx * cpsi + nx * spsi, ry * cpsi + ny * spsi, rz * cpsi + nz * spsi, light)
            ];
        });
    }

    /** Luminous spherical core + soft halo for hubs, sparks, and synaptic buds. */
    function radialNode(center, radius, light = 1.15, weight = 0.5) {
        add(weight, (random) => {
            const z = random() * 2 - 1;
            const theta = random() * Math.PI * 2;
            const r = Math.sqrt(Math.max(0, 1 - z * z));
            const isCore = random() < 0.65;
            const dist = radius * (isCore ? Math.pow(random(), 0.7) * 0.55 : 0.55 + random() * 0.55);
            return [
                center[0] + r * Math.cos(theta) * dist,
                center[1] + z * dist,
                center[2] + r * Math.sin(theta) * dist,
                isCore ? Math.min(1.25, light * 1.1) : light * 0.62
            ];
        });
    }

    /** Smoothly chamfered/beveled 3D rounded block (no harsh sharp corners). */
    function roundedPrism(center, half, bevel, yaw = 0, pitch = 0, light = 1, weight = 1) {
        const inner = [
            Math.max(0.01, half[0] - bevel),
            Math.max(0.01, half[1] - bevel),
            Math.max(0.01, half[2] - bevel)
        ];
        add(weight, (random) => {
            const mode = random();
            let lx;
            let ly;
            let lz;
            let nx;
            let ny;
            let nz;
            if (mode < 0.55) {
                // Beveled edges and rounded corners carry bright silhouette definition.
                const z = random() * 2 - 1;
                const theta = random() * Math.PI * 2;
                const r = Math.sqrt(Math.max(0, 1 - z * z));
                nx = r * Math.cos(theta);
                ny = z;
                nz = r * Math.sin(theta);
                const sx = nx >= 0 ? 1 : -1;
                const sy = ny >= 0 ? 1 : -1;
                const sz = nz >= 0 ? 1 : -1;
                const edgeRoll = random();
                const ax = edgeRoll < 0.33 ? (random() * 2 - 1) * inner[0] : sx * inner[0];
                const ay = edgeRoll >= 0.33 && edgeRoll < 0.66 ? (random() * 2 - 1) * inner[1] : sy * inner[1];
                const az = edgeRoll >= 0.66 ? (random() * 2 - 1) * inner[2] : sz * inner[2];
                lx = ax + nx * bevel;
                ly = ay + ny * bevel;
                lz = az + nz * bevel;
            } else {
                const face = Math.floor(random() * 6);
                const u = (random() * 2 - 1) * inner[0];
                const v = (random() * 2 - 1) * inner[1];
                const w = (random() * 2 - 1) * inner[2];
                const sign = face % 2 === 0 ? 1 : -1;
                if (face < 2) {
                    lx = sign * half[0];
                    ly = v;
                    lz = w;
                    [nx, ny, nz] = [sign, 0, 0];
                } else if (face < 4) {
                    lx = u;
                    ly = sign * half[1];
                    lz = w;
                    [nx, ny, nz] = [0, sign, 0];
                } else {
                    lx = u;
                    ly = v;
                    lz = sign * half[2];
                    [nx, ny, nz] = [0, 0, sign];
                }
            }
            const [rx, ry, rz] = rotatePoint(lx, ly, lz, yaw, pitch);
            const [rnx, rny, rnz] = rotatePoint(nx, ny, nz, yaw, pitch);
            return [center[0] + rx, center[1] + ry, center[2] + rz, shadeNormal(rnx, rny, rnz, light) * (mode < 0.55 ? 1.06 : 0.72)];
        });
    }

    function sample(random) {
        const pick = random() * total;
        let low = 0;
        let high = parts.length - 1;
        while (low < high) {
            const mid = (low + high) >> 1;
            if (parts[mid].end <= pick) low = mid + 1;
            else high = mid;
        }
        return parts[low].sample(random);
    }

    return { bezierTube, quadTube, ellipsoid, curvedSheet, torusRing, radialNode, roundedPrism, sample };
}

/** Simulador Docente: Sculpted open book / lectern + orbital verification ring. */
function makeDocente(model) {
    // Central spine and sculpted lectern base cradle.
    model.bezierTube([0, -0.34, 0.06], [0, -0.14, 0.02], [0, 0.08, -0.02], [0, 0.28, -0.05], 0.022, 0.018, 1.05, 1.3);
    model.quadTube([-0.54, -0.30, -0.02], [0, -0.48, 0.06], [0.54, -0.30, -0.02], 0.022, 0.022, 0.92, 1.4);
    model.bezierTube([0, -0.43, 0.04], [0, -0.52, 0.02], [0, -0.58, 0.0], [0, -0.64, 0.0], 0.032, 0.044, 0.85, 0.9);
    model.torusRing([0, -0.65, 0.0], 0.34, 0.018, [0, 1, 0.14], 0, Math.PI * 2, 0.88, 1.1);

    // Arched open book pages (left and right gull-wing curves + upper layered sheets).
    const archLeft = (u, v) => [0, 0.09 * Math.sin(u * Math.PI) - 0.03 * v, 0.12 * Math.sin(u * Math.PI)];
    const archRight = (u, v) => [0, 0.09 * Math.sin(u * Math.PI) - 0.03 * v, 0.12 * Math.sin(u * Math.PI)];
    model.curvedSheet([0, -0.30, 0.03], [-0.66, 0.04, -0.06], [0.02, 0.56, -0.08], archLeft, 0.95, 3.2, 0.45);
    model.curvedSheet([0, -0.30, 0.03], [0.66, 0.04, -0.06], [-0.02, 0.56, -0.08], archRight, 0.98, 3.2, 0.45);
    model.curvedSheet([0, -0.25, 0.06], [-0.58, 0.08, 0.02], [0.02, 0.50, -0.05], archLeft, 0.86, 1.4, 0.55);
    model.curvedSheet([0, -0.25, 0.06], [0.58, 0.08, 0.02], [-0.02, 0.50, -0.05], archRight, 0.88, 1.4, 0.55);

    // Subtle glowing pedagogical text arcs on the open pages.
    for (const row of [-0.04, 0.08, 0.20]) {
        model.quadTube([-0.50, row, 0.09], [-0.30, row + 0.05, 0.14], [-0.12, row + 0.02, 0.06], 0.008, 0.008, 1.0, 0.7);
        model.quadTube([0.12, row + 0.02, 0.06], [0.30, row + 0.05, 0.14], [0.50, row, 0.09], 0.008, 0.008, 1.0, 0.7);
    }

    // Orbital verification ring & crisp verification crest seal.
    model.torusRing([0, 0.04, 0.0], 0.76, 0.017, [0.26, 0.48, 0.84], 0, Math.PI * 2, 1.08, 2.2);
    model.torusRing([0.0, 0.50, 0.13], 0.125, 0.012, [0.05, 0.15, 0.98], 0, Math.PI * 2, 1.12, 0.85);
    model.quadTube([-0.065, 0.50, 0.14], [-0.02, 0.44, 0.15], [0.075, 0.56, 0.14], 0.014, 0.014, 1.24, 1.25);
}

/** Simulador Médico: Anatomical stethoscope / clinical helix & pulse ring. */
function makeMedico(model) {
    // Binaural earpieces & curved metal headset arms.
    model.ellipsoid([-0.20, 0.62, 0.05], [0.040, 0.032, 0.032], 0.3, 0, 1.15, 0.45);
    model.ellipsoid([0.24, 0.62, 0.05], [0.040, 0.032, 0.032], -0.3, 0, 1.15, 0.45);
    model.bezierTube([-0.20, 0.62, 0.05], [-0.30, 0.46, 0.07], [-0.20, 0.24, 0.06], [0.02, 0.14, 0.05], 0.021, 0.024, 1.05, 1.6);
    model.bezierTube([0.24, 0.62, 0.05], [0.34, 0.46, 0.07], [0.24, 0.24, 0.06], [0.02, 0.14, 0.05], 0.021, 0.024, 1.05, 1.6);

    // Sweeping flexible acoustic tubing from Y-junction down to chestpiece.
    model.bezierTube([0.02, 0.14, 0.05], [0.0, -0.14, 0.09], [-0.34, -0.36, 0.14], [-0.08, -0.54, 0.08], 0.028, 0.026, 0.96, 2.2);
    model.bezierTube([-0.08, -0.54, 0.08], [0.14, -0.66, 0.03], [0.44, -0.50, 0.08], [0.40, -0.26, 0.10], 0.026, 0.025, 0.98, 2.0);

    // Sculpted chestpiece diaphragm & bell.
    model.torusRing([0.40, -0.24, 0.11], 0.155, 0.024, [0.18, 0.10, 0.98], 0, Math.PI * 2, 1.18, 1.9);
    model.ellipsoid([0.40, -0.24, 0.10], [0.13, 0.13, 0.038], 0.18, -0.10, 0.85, 1.3, 0.85);
    model.radialNode([0.40, -0.24, 0.12], 0.045, 1.2, 0.6);

    // Clinical double-helix cleanly separated on the left flank.
    const helixSteps = 16;
    for (let i = 0; i < helixSteps; i++) {
        const t0 = i / helixSteps;
        const t1 = (i + 1) / helixSteps;
        const y0 = -0.34 + t0 * 0.66;
        const y1 = -0.34 + t1 * 0.66;
        const a0 = t0 * Math.PI * 2.6;
        const a1 = t1 * Math.PI * 2.6;
        const r = 0.095;
        model.quadTube(
            [-0.50 + Math.cos(a0) * r, y0, -0.10 + Math.sin(a0) * r],
            [-0.50 + Math.cos((a0 + a1) / 2) * r, (y0 + y1) / 2, -0.10 + Math.sin((a0 + a1) / 2) * r],
            [-0.50 + Math.cos(a1) * r, y1, -0.10 + Math.sin(a1) * r],
            0.010, 0.010, 0.95, 0.32
        );
        model.quadTube(
            [-0.50 - Math.cos(a0) * r, y0, -0.10 - Math.sin(a0) * r],
            [-0.50 - Math.cos((a0 + a1) / 2) * r, (y0 + y1) / 2, -0.10 - Math.sin((a0 + a1) / 2) * r],
            [-0.50 - Math.cos(a1) * r, y1, -0.10 - Math.sin(a1) * r],
            0.010, 0.010, 0.82, 0.32
        );
    }

    // Clinical pulse ring + ECG heartbeat waveform positioned cleanly above the tubing loop.
    model.torusRing([0.02, -0.04, -0.04], 0.70, 0.015, [-0.16, 0.28, 0.95], -0.45, Math.PI * 1.42, 1.05, 1.8);
    model.quadTube([-0.22, -0.16, 0.14], [-0.13, -0.16, 0.14], [-0.08, -0.09, 0.14], 0.011, 0.011, 1.15, 0.65);
    model.quadTube([-0.08, -0.09, 0.14], [-0.03, -0.25, 0.14], [0.02, 0.04, 0.14], 0.012, 0.012, 1.22, 0.85);
    model.quadTube([0.02, 0.04, 0.14], [0.07, -0.21, 0.14], [0.14, -0.16, 0.14], 0.011, 0.011, 1.18, 0.75);
}

/** Flashcards: Fanned curved study cards + spaced-repetition orbital arc. */
function makeFlashcards(model) {
    const cardBend = (bow) => (u, v) => [0, 0.04 * Math.sin(u * Math.PI), bow * Math.sin(u * Math.PI) + 0.03 * Math.sin(v * Math.PI)];

    // Three fanned curved study cards stacked in 3D depth.
    model.curvedSheet([-0.68, -0.22, -0.22], [0.84, 0.24, 0.04], [-0.16, 0.56, 0.06], cardBend(0.06), 0.74, 2.2, 0.45);
    model.curvedSheet([-0.42, -0.32, -0.02], [0.88, 0.08, 0.06], [-0.04, 0.58, 0.08], cardBend(0.07), 0.88, 2.5, 0.48);
    model.curvedSheet([-0.14, -0.38, 0.18], [0.90, -0.08, 0.04], [0.06, 0.60, 0.06], cardBend(0.08), 1.04, 3.0, 0.52);

    // Front card study prompt contours and mastery spark.
    for (const [idx, y] of [0.06, -0.06, -0.18].entries()) {
        model.quadTube([0.02, y, 0.28], [0.24, y - 0.02, 0.32], [0.54 - idx * 0.10, y - 0.05, 0.27], 0.011, 0.011, 1.08, 0.8);
    }
    model.radialNode([0.62, 0.11, 0.26], 0.055, 1.2, 0.6);

    // Spaced-repetition orbital arc with interval milestone nodes (1d -> 3d -> 7d -> 21d).
    model.torusRing([0.02, -0.02, 0.02], 0.80, 0.016, [0.22, -0.36, 0.90], -Math.PI * 0.75, Math.PI * 0.58, 1.1, 2.2);
    const milestones = [
        [-0.64, -0.38, 0.10],
        [-0.46, 0.48, -0.12],
        [0.14, 0.68, -0.16],
        [0.70, 0.34, 0.04]
    ];
    milestones.forEach((pos, idx) => model.radialNode(pos, 0.048 + idx * 0.008, 1.15, 0.55));
}

/** Tutor IA + Notas: Neural spark core orbited by curved notebook pages. */
function makeTutor(model) {
    // Central neural spark core + star flares + intersecting energy orbits.
    model.radialNode([0, 0.02, 0.04], 0.11, 1.24, 1.5);
    model.quadTube([-0.24, 0.02, 0.04], [0, 0.02, 0.06], [0.24, 0.02, 0.04], 0.008, 0.008, 1.2, 0.9);
    model.quadTube([0, -0.24, 0.04], [0, 0.02, 0.06], [0, 0.28, 0.04], 0.008, 0.008, 1.2, 0.9);
    model.torusRing([0, 0.02, 0.04], 0.34, 0.014, [0.45, 0.35, 0.82], 0, Math.PI * 2, 1.12, 1.4);
    model.torusRing([0, 0.02, 0.04], 0.38, 0.013, [-0.52, 0.28, 0.80], 0, Math.PI * 2, 1.05, 1.4);

    // Three curved notebook pages orbiting the neural spark core.
    const pageWave = (amp) => (u, v) => [0, amp * Math.sin(u * Math.PI), amp * 1.4 * Math.cos(v * Math.PI * 0.8)];
    model.curvedSheet([-0.82, -0.06, -0.08], [0.46, 0.12, 0.18], [-0.08, 0.56, -0.08], pageWave(0.05), 0.94, 2.3, 0.48);
    model.curvedSheet([0.36, -0.14, 0.04], [0.48, -0.08, -0.16], [0.06, 0.58, 0.08], pageWave(0.05), 0.98, 2.4, 0.48);
    model.curvedSheet([-0.24, -0.62, 0.16], [0.56, 0.04, -0.06], [0.04, 0.36, 0.16], pageWave(0.04), 0.92, 1.9, 0.50);

    // Ruled note lines & margin binding rings on the right notebook page.
    for (const y of [0.24, 0.12, 0.0]) {
        model.quadTube([0.44, y, 0.05], [0.58, y - 0.02, 0.01], [0.74, y - 0.05, -0.05], 0.009, 0.009, 1.04, 0.65);
    }
    model.torusRing([0, 0.02, 0.02], 0.74, 0.013, [0.12, 0.92, 0.36], 0.3, Math.PI * 1.8, 0.86, 1.5);
}

/**
 * Educación Inicial: Expressive 3D silhouette profile of a toddler/young child
 * reaching forward and stacking a luminous rounded cube onto base blocks.
 */
function makeInicial(model) {
    // Toddler head in 3/4 profile facing right + subtle brow/nose contour and hair curl.
    model.ellipsoid([-0.42, 0.34, 0.02], [0.185, 0.20, 0.175], -0.12, 0.08, 0.98, 2.5, 0.86);
    model.ellipsoid([-0.245, 0.325, 0.025], [0.024, 0.022, 0.024], 0, 0, 0.95, 0.18, 0.85);
    model.quadTube([-0.44, 0.53, 0.02], [-0.52, 0.58, 0.01], [-0.57, 0.48, 0.01], 0.028, 0.016, 0.96, 0.55);

    // Leaning torso & curved toddler spine.
    model.ellipsoid([-0.43, -0.06, 0.01], [0.145, 0.215, 0.14], 0.0, -0.22, 0.92, 2.2, 0.84);
    model.bezierTube([-0.41, 0.15, 0.02], [-0.45, 0.02, 0.01], [-0.47, -0.14, -0.01], [-0.46, -0.28, -0.02], 0.055, 0.068, 0.88, 1.0);

    // Crouching / kneeling toddler legs & rounded feet grounded on the play baseline.
    model.bezierTube([-0.38, -0.25, 0.07], [-0.22, -0.34, 0.11], [-0.18, -0.44, 0.11], [-0.34, -0.57, 0.09], 0.062, 0.042, 0.88, 1.25);
    model.ellipsoid([-0.28, -0.59, 0.10], [0.075, 0.038, 0.045], 0.1, 0, 0.86, 0.45, 0.85);
    model.bezierTube([-0.47, -0.27, -0.06], [-0.38, -0.42, -0.08], [-0.42, -0.52, -0.07], [-0.56, -0.58, -0.05], 0.058, 0.040, 0.78, 1.1);
    model.ellipsoid([-0.54, -0.59, -0.05], [0.068, 0.036, 0.042], 0, 0, 0.76, 0.4, 0.85);

    // Both arms reaching forward to guide and stack the luminous rounded cube onto the base blocks.
    model.bezierTube([-0.33, 0.07, 0.09], [-0.18, 0.09, 0.12], [-0.02, 0.11, 0.11], [0.12, 0.12, 0.09], 0.044, 0.032, 1.02, 1.45);
    model.ellipsoid([0.14, 0.12, 0.09], [0.042, 0.034, 0.036], 0, 0, 1.12, 0.45, 0.85);
    model.bezierTube([-0.34, 0.03, -0.08], [-0.18, 0.00, -0.07], [-0.02, 0.01, -0.04], [0.13, 0.02, -0.01], 0.042, 0.031, 0.94, 1.25);
    model.ellipsoid([0.15, 0.02, -0.01], [0.040, 0.032, 0.034], 0, 0, 1.04, 0.4, 0.85);

    // Two rounded base blocks resting on the right.
    model.roundedPrism([0.26, -0.44, 0.05], [0.145, 0.145, 0.145], 0.042, -0.18, 0.14, 0.88, 2.3);
    model.roundedPrism([0.56, -0.44, -0.05], [0.145, 0.145, 0.145], 0.042, 0.12, 0.14, 0.84, 2.2);

    // Luminous rounded cube being lowered directly above the base blocks.
    model.roundedPrism([0.36, 0.05, 0.03], [0.155, 0.155, 0.155], 0.048, -0.14, 0.18, 1.20, 3.2);
    model.radialNode([0.36, 0.05, 0.03], 0.09, 1.25, 0.9);

    // Gentle ground curve anchoring toddler and blocks.
    model.quadTube([-0.68, -0.62, 0.0], [0.02, -0.64, 0.02], [0.74, -0.61, -0.02], 0.012, 0.012, 0.72, 0.8);
}

/** Boletín IA: Orbital signal globe + editorial sheets radiating research pulse arcs. */
function makeBoletin(model) {
    // Signal globe with meridian/latitude rings and active research beacon nodes.
    model.ellipsoid([-0.28, 0.06, -0.08], [0.36, 0.36, 0.36], 0, 0, 0.72, 2.2, 0.92);
    model.torusRing([-0.28, 0.06, -0.08], 0.37, 0.013, [0.15, 0.95, 0.25], 0, Math.PI * 2, 1.02, 1.3);
    model.torusRing([-0.28, 0.06, -0.08], 0.37, 0.013, [0.92, 0.18, 0.34], 0, Math.PI * 2, 1.02, 1.3);
    model.torusRing([-0.28, 0.06, -0.08], 0.37, 0.012, [0.32, 0.42, 0.85], 0, Math.PI * 2, 0.96, 1.2);

    const beacons = [[-0.44, 0.28, 0.18], [-0.14, 0.32, 0.14], [-0.04, 0.02, 0.24], [-0.38, -0.18, 0.16]];
    beacons.forEach((pos) => model.radialNode(pos, 0.042, 1.2, 0.55));

    // Curved editorial sheets on the right side receiving the signal.
    const sheetCurl = (u, v) => [0, 0.03 * Math.sin(u * Math.PI), 0.07 * Math.sin(u * Math.PI) + 0.02 * v];
    model.curvedSheet([0.14, -0.34, 0.02], [0.56, 0.04, -0.06], [-0.02, 0.70, 0.06], sheetCurl, 0.82, 2.2, 0.46);
    model.curvedSheet([0.22, -0.38, 0.14], [0.58, -0.02, -0.04], [0.02, 0.72, 0.04], sheetCurl, 1.02, 3.0, 0.50);

    // Headline and editorial column lines on the front dispatch sheet.
    model.quadTube([0.30, 0.20, 0.20], [0.46, 0.20, 0.24], [0.68, 0.19, 0.18], 0.014, 0.014, 1.18, 1.1);
    for (const y of [0.06, -0.06, -0.18, -0.28]) {
        model.quadTube([0.30, y, 0.19], [0.46, y, 0.23], [0.64, y - 0.01, 0.17], 0.009, 0.009, 0.96, 0.7);
    }

    // Concentric research pulse arcs radiating from the globe and bridging to the editorial sheets.
    model.torusRing([-0.24, 0.06, -0.04], 0.52, 0.013, [0.18, 0.26, 0.95], -0.65, 0.78, 1.14, 1.0);
    model.torusRing([-0.24, 0.06, -0.04], 0.68, 0.012, [0.18, 0.26, 0.95], -0.52, 0.68, 1.18, 1.1);
    model.quadTube([-0.04, 0.14, 0.10], [0.10, 0.26, 0.18], [0.28, 0.20, 0.18], 0.011, 0.009, 1.18, 0.65);
    model.quadTube([-0.02, -0.02, 0.12], [0.12, -0.12, 0.20], [0.28, -0.06, 0.18], 0.011, 0.009, 1.16, 0.65);
}

/** Visión — Aprender mejor: Branched organic 3D neuron (soma, axon, dendrites, synaptic buds). */
function makeAprender(model) {
    // Soma (cell body) + bright nucleus.
    model.ellipsoid([-0.26, 0.04, 0.02], [0.19, 0.16, 0.15], 0.2, 0.15, 0.96, 2.3, 0.85);
    model.radialNode([-0.26, 0.04, 0.02], 0.085, 1.24, 1.0);

    // Myelinated axon sweeping right into terminal branches & synaptic buds.
    model.bezierTube([-0.10, 0.03, 0.02], [0.10, -0.02, 0.08], [0.28, -0.10, -0.04], [0.46, -0.08, 0.02], 0.036, 0.024, 1.02, 2.0);
    for (const [mx, my, mz] of [[0.04, 0.00, 0.05], [0.18, -0.04, 0.02], [0.32, -0.09, -0.02]]) {
        model.torusRing([mx, my, mz], 0.055, 0.016, [0.96, -0.22, -0.12], 0, Math.PI * 2, 1.12, 0.75);
    }

    const axonTerminals = [
        [[0.46, -0.08, 0.02], [0.58, 0.02, 0.08], [0.72, 0.14, 0.10]],
        [[0.46, -0.08, 0.02], [0.60, -0.10, -0.04], [0.76, -0.12, -0.06]],
        [[0.46, -0.08, 0.02], [0.56, -0.22, 0.04], [0.68, -0.34, 0.06]]
    ];
    for (const [p0, p1, p2] of axonTerminals) {
        model.quadTube(p0, p1, p2, 0.022, 0.010, 1.04, 0.85);
        model.radialNode(p2, 0.046, 1.22, 0.55);
    }

    // Branching dendrite arbors + terminal synaptic buds.
    const dendrites = [
        [[-0.36, 0.16, 0.04], [-0.52, 0.34, 0.10], [-0.66, 0.52, 0.12]],
        [[-0.48, 0.30, 0.08], [-0.42, 0.48, -0.02], [-0.36, 0.62, -0.06]],
        [[-0.42, 0.04, -0.04], [-0.62, 0.06, -0.10], [-0.78, 0.12, -0.08]],
        [[-0.36, -0.10, 0.04], [-0.52, -0.28, 0.10], [-0.66, -0.46, 0.12]],
        [[-0.22, -0.10, -0.06], [-0.26, -0.32, -0.14], [-0.28, -0.52, -0.14]],
        [[-0.20, 0.18, -0.04], [-0.14, 0.38, -0.12], [-0.04, 0.54, -0.14]]
    ];
    for (const [p0, p1, p2] of dendrites) {
        model.quadTube(p0, p1, p2, 0.032, 0.011, 0.98, 1.0);
        model.radialNode(p2, 0.044, 1.18, 0.5);
    }
}

const shapeBuilders = {
    docente: makeDocente,
    medico: makeMedico,
    flashcards: makeFlashcards,
    tutor: makeTutor,
    inicial: makeInicial,
    boletin: makeBoletin,
    aprender: makeAprender
};

const sceneAngles = {
    docente: [-0.20, 0.20],
    medico: [-0.16, 0.12],
    flashcards: [-0.18, 0.14],
    tutor: [-0.20, 0.15],
    inicial: [-0.12, 0.08],
    boletin: [-0.18, 0.14],
    aprender: [-0.15, 0.12]
};

/**
 * Builds deterministic [x, y, z, light] Float32Array coordinates for a named scene.
 * @param {string} name Scene identifier present in PARTICLE_SCENES.
 * @param {number} count Number of particles to generate.
 * @returns {Float32Array} Packed [x, y, z, light] coordinates of length count * 4.
 */
export function buildShape(name, count) {
    const random = randomSequence(71943);
    const points = new Float32Array(count * 4);
    if (name === 'cloud' || !shapeBuilders[name]) {
        for (let offset = 0; offset < points.length; offset += 4) {
            points.set(sampleCloud(random, 0.94, true), offset);
        }
        return points;
    }

    const model = makeSculpture();
    shapeBuilders[name](model);
    const [yaw, pitch] = sceneAngles[name] || [-0.20, 0.16];

    for (let offset = 0; offset < points.length; offset += 4) {
        const [x, y, z, light] = model.sample(random);
        const [rx, ry, rz] = rotatePoint(x, y, z, yaw, pitch);
        points.set([rx, ry, rz, light], offset);
    }
    return points;
}
