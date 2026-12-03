import { buildDispersedPoints, buildShape, PARTICLE_SCENES } from './particle-shapes.js?v=a5c2b043e390';
import { lerp, particleDensity } from './world-math.js?v=a5c2b043e390';

const VERTEX_SHADER = `
attribute vec4 aFrom;
attribute vec4 aTo;
attribute vec4 aDispersed;
uniform vec2 uViewport;
uniform vec2 uCenter;
uniform vec2 uMorph;
uniform vec2 uRotation;
uniform vec3 uTint;
uniform float uScale;
uniform float uOpacity;
uniform float uPixelRatio;
uniform float uTime;
uniform float uCloud;
varying mediump vec3 vColor;
varying mediump float vOpacity;

void main() {
    vec4 point = mix(mix(aFrom, aDispersed, uMorph.x), aTo, uMorph.y);
    vec3 position = point.xyz;
    // Low-frequency harmonic waves carry neighboring Hero particles together.
    position.y += uCloud * 0.13 * sin(3.2 * position.x + 2.3 * position.z - uTime * 1.35);
    position.x += uCloud * 0.09 * sin(3.9 * position.y + uTime * 1.12);
    position.z += uCloud * 0.11 * cos(4.2 * position.x - uTime * 0.90);

    float cy = cos(uRotation.x);
    float sy = sin(uRotation.x);
    float cx = cos(uRotation.y);
    float sx = sin(uRotation.y);
    float depth = position.z * cy - position.x * sy;
    position = vec3(position.x * cy + position.z * sy, position.y * cx - depth * sx, position.y * sx + depth * cx);

    float perspective = 4.0 / (4.0 - position.z);
    vec2 pixel = uCenter + position.xy * vec2(1.0, -1.0) * uScale * perspective;
    gl_Position = vec4(pixel / uViewport * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);

    float seed = aDispersed.w;
    float light = clamp(point.w * 0.65 + position.z * 0.20 + position.x * 0.08 + 0.16, 0.04, 1.0);
    float shimmer = 1.0 + uCloud * 0.08 * sin(uTime * 2.0 + aDispersed.x * 37.0 + aDispersed.z * 19.0);
    vec3 shadow = mix(vec3(0.08, 0.24, 0.56), uTint * 0.42, 0.45);
    vec3 color = mix(shadow, uTint, light);
    vColor = mix(color, vec3(0.92, 0.97, 1.0), smoothstep(0.68, 1.0, light) * 0.72);
    vOpacity = uOpacity * shimmer * mix(0.28, 0.96, light) * (0.76 + 0.24 * seed);
    gl_PointSize = uPixelRatio * perspective * (1.55 + 2.1 * seed * light);
}
`;

const FRAGMENT_SHADER = `
precision mediump float;
varying mediump vec3 vColor;
varying mediump float vOpacity;

void main() {
    float radius = length(gl_PointCoord - 0.5) * 2.0;
    float alpha = vOpacity * (1.0 - smoothstep(0.27, 1.0, radius));
    gl_FragColor = vec4(vColor * alpha, alpha);
}
`;

function compile(gl, type, source) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error('Unable to allocate WebGL shader');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
    const message = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(message || 'Particle shader compilation failed');
}

function makeProgram(gl) {
    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    let fragment;
    try {
        fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
        const program = gl.createProgram();
        if (!program) throw new Error('Unable to allocate WebGL program');
        gl.attachShader(program, vertex);
        gl.attachShader(program, fragment);
        gl.linkProgram(program);
        if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
        const message = gl.getProgramInfoLog(program);
        gl.deleteProgram(program);
        throw new Error(message || 'Particle shader link failed');
    } finally {
        gl.deleteShader(vertex);
        if (fragment) gl.deleteShader(fragment);
    }
}

/**
 * Initializes a single WebGL point-cloud renderer for the landing stage.
 * Returns null safely if WebGL is unavailable or fails to initialize.
 */
export function createParticleRenderer(canvas) {
    if (!canvas) return null;
    const options = { alpha: true, antialias: false, depth: false, powerPreference: 'low-power' };
    let gl;
    let program;
    try {
        gl = canvas.getContext('webgl', options) || canvas.getContext('experimental-webgl', options);
        if (!gl) return null;
        program = makeProgram(gl);
    } catch (error) {
        console.warn('[Landing:particles] WebGL initialization failed:', error);
        return null;
    }

    const attributes = ['aFrom', 'aTo', 'aDispersed'].map((name) => gl.getAttribLocation(program, name));
    if (attributes.some((loc) => loc < 0)) {
        gl.deleteProgram(program);
        return null;
    }

    const uniforms = Object.fromEntries([
        'Viewport', 'Center', 'Morph', 'Rotation', 'Tint', 'Scale', 'Opacity', 'PixelRatio', 'Time', 'Cloud'
    ].map((name) => [name, gl.getUniformLocation(program, 'u' + name)]));

    const buffers = new Map();
    let count = 0;
    let pixelRatio = 1;
    let viewportWidth = 0;
    let viewportHeight = 0;

    gl.useProgram(program);
    gl.clearColor(0, 0, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    function bufferFor(name) {
        if (!buffers.has(name)) {
            const data = name === 'dispersed' ? buildDispersedPoints(count) : buildShape(name, count);
            const buffer = gl.createBuffer();
            if (!buffer) throw new Error('Unable to allocate particle buffer');
            gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
            gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
            buffers.set(name, buffer);
        }
        return buffers.get(name);
    }

    function resize(width, height, devicePixelRatio) {
        if (gl.isContextLost()) return;
        const density = particleDensity(width);
        if (density.count !== count) {
            buffers.forEach((buffer) => gl.deleteBuffer(buffer));
            buffers.clear();
            count = density.count;
        }
        const ratio = Math.min(devicePixelRatio || 1, density.maxDpr);
        if (width === viewportWidth && height === viewportHeight && ratio === pixelRatio) return;
        viewportWidth = width;
        viewportHeight = height;
        pixelRatio = ratio;
        canvas.width = Math.max(1, Math.round(width * ratio));
        canvas.height = Math.max(1, Math.round(height * ratio));
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform2f(uniforms.Viewport, width, height);
        gl.uniform1f(uniforms.PixelRatio, ratio);
    }

    function draw(frame, time, yaw, pitch, cloud) {
        if (gl.isContextLost() || count <= 0) return;
        gl.clear(gl.COLOR_BUFFER_BIT);
        if (frame.opacity <= 0) return;

        const fromName = PARTICLE_SCENES[frame.from] ? frame.from : 'cloud';
        const toName = PARTICLE_SCENES[frame.to] ? frame.to : 'cloud';
        const names = [fromName, toName, 'dispersed'];
        attributes.forEach((attribute, index) => {
            gl.bindBuffer(gl.ARRAY_BUFFER, bufferFor(names[index]));
            gl.enableVertexAttribArray(attribute);
            gl.vertexAttribPointer(attribute, 4, gl.FLOAT, false, 0, 0);
        });

        const from = PARTICLE_SCENES[fromName];
        const to = PARTICLE_SCENES[toName];
        const tintMix = frame.gather * 0.77 + frame.disperse * 0.23;
        gl.uniform3f(uniforms.Tint, lerp(from[0], to[0], tintMix), lerp(from[1], to[1], tintMix), lerp(from[2], to[2], tintMix));
        gl.uniform2f(uniforms.Center, frame.x, frame.y);
        gl.uniform2f(uniforms.Morph, frame.disperse, frame.gather);
        gl.uniform2f(uniforms.Rotation, yaw, pitch);
        gl.uniform1f(uniforms.Scale, frame.scale);
        gl.uniform1f(uniforms.Opacity, frame.opacity);
        gl.uniform1f(uniforms.Cloud, cloud);
        gl.uniform1f(uniforms.Time, time);
        gl.drawArrays(gl.POINTS, 0, count);
    }

    return {
        resize,
        draw,
        dispose() {
            buffers.forEach((buffer) => gl.deleteBuffer(buffer));
            buffers.clear();
            gl.deleteProgram(program);
        }
    };
}
