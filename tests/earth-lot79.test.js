// LOT 79: the VIIRS day "as captured" (the displayed pixel is the GIBS pixel on the day side: the inverse of the
// tone mapping, no platform light, no bloom) and its mosaic composed in a worker.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
    CAPTURED_ALPHA, CAPTURED_LIGHT_GLSL, CAPTURED_ODT_MAX, CAPTURED_TERMINATOR_EDGES, acesFilmic, capturedBloomWeight, capturedRadiance,
    excludeCapturedFromBloom, opaqueOutput,
} from '../src/earth/captured-light.js';
import { createViirsMosaicCore } from '../src/earth/viirs-mosaic.js';
import { createViirsMosaicEngine, releaseViirsSurface } from '../src/earth/gibs-surface.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const toLinear = (s) => (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4);
const toSrgb = (l) => (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055);

describe('LOT 79: the inverse of the tone mapping', () => {
    it('the JS mirror is three 0.185.1 ACESFilmicToneMapping (the constants of the bundled build)', () => {
        const three = read('lib/three@0.185.1/build/three.module.js');
        for (const c of ['0.59719, 0.07600, 0.02840', '0.35458, 0.90834, 0.13383', '0.04823, 0.01566, 0.83777',
            '1.60475, -0.10208, -0.00327', '-0.53108,  1.10813, -0.07276', '-0.07367, -0.00605,  1.07602',
            'color *= toneMappingExposure / 0.6;', 'vec3 a = v * ( v + 0.0245786 ) - 0.000090537;',
            'vec3 b = v * ( 0.983729 * v + 0.4329510 ) + 0.238081;']) expect(three).toContain(c);
        expect(read('src/earth/scene-runtime.js')).toContain('renderer.toneMapping = THREE.ACESFilmicToneMapping;');
    });
    it('ACES(capturedRadiance(c)) = c within 0.5/255 in sRGB for 99.9 % of the sRGB cube, at the exposures of the page', () => {
        let worst = 0; let n = 0; let exact = 0;
        for (const exposure of [1, 1.04, 1.1, 1.16]) {
            for (let r = 0; r <= 255; r += 15) for (let g = 0; g <= 255; g += 15) for (let b = 0; b <= 255; b += 15) {
                const target = [r, g, b].map((v) => toLinear(v / 255));
                const shown = acesFilmic(capturedRadiance(target, exposure), exposure).map((v) => toSrgb(v) * 255);
                const e = Math.max(...shown.map((v, i) => Math.abs(v - [r, g, b][i])));
                n++;
                if (e < 0.5) exact++; else worst = Math.max(worst, e);
            }
        }
        expect(exact / n).toBeGreaterThan(0.999); // the rest: very saturated colours outside the ACES output space
        expect(worst).toBeLessThan(130);
    });
    it('the control colours of the day (GIBS 2026-12-04) are reached; white is held just below the fit asymptote', () => {
        for (const rgb of [[245, 245, 245], [253, 252, 250], [197, 167, 129], [13, 16, 35], [75, 76, 42]]) {
            const shown = acesFilmic(capturedRadiance(rgb.map((v) => toLinear(v / 255)), 1), 1).map((v) => toSrgb(v) * 255);
            shown.forEach((v, i) => expect(Math.abs(v - rgb[i])).toBeLessThan(0.6));
        }
        const white = acesFilmic(capturedRadiance([1, 1, 1], 1), 1).map((v) => toSrgb(v) * 255);
        white.forEach((v) => expect(v).toBeGreaterThan(254));
        expect(CAPTURED_ODT_MAX).toBeLessThan(1.0166);
        expect(capturedRadiance([1, 1, 1], 1).every(Number.isFinite)).toBe(true);
    });
    it('the GLSL: the same steps, the exposure of the renderer, a smooth terminator of +-0.06 in cos(zenith)', () => {
        expect(CAPTURED_LIGHT_GLSL).toContain('vec3 capturedRadianceTw(vec3 target, float exposure)');
        expect(CAPTURED_LIGHT_GLSL).not.toContain('max('); // negative radiance kept (half-float buffer)
        expect(CAPTURED_LIGHT_GLSL).toContain('* 0.6 / exposure;');
        expect(CAPTURED_LIGHT_GLSL).toContain('smoothstep(-0.06, 0.06,');
        expect(CAPTURED_TERMINATOR_EDGES).toEqual([-0.06, 0.06]);
    });
});

describe('LOT 79: the platform adds no light on the day side while the day is shown', () => {
    const material = read('src/earth/earth-material.js');
    it('both materials: the image itself on the day side, flagged for the bloom; no relief, tint, SSS or specular', () => {
        expect(material).toContain("shader.uniforms.uAsCapturedTw = capturedLight ?? { value: 0 };");
        expect(material).toContain('#include <opaque_fragment>${CAPTURED_ALPHA_BODY}');
        expect(material).toContain('}${CAPTURED_LIGHT_BODY}');
        // LOT 80: per fragment, uAsCapturedTw x the observed weight (capturedCoverTw): the gaps keep the Blue Marble rendering.
        expect(material).toContain('reliefSunTw * (1.0 - capturedCoverTw); // LOT 79');
        expect(material.match(/twilightTw \* uEarthTwilightTw \* \(1\.0 - capturedCoverTw\)/g)).toHaveLength(2);
        expect(material.match(/uSSSEnabledTw \* \(1\.0 - capturedCoverTw\)/g)).toHaveLength(2);
        expect(material).toContain('specularStrength *= 1.0 - capturedCoverTw;');
        expect(material.match(/shadingGain,\n            capturedLight,\n            observedMask\n        \}\);/g)).toHaveLength(2);
        const layers = read('src/earth/earth-layers.js');
        expect(layers).toContain('const capturedLight = { value: 0 };');
        expect(layers).toContain('capturedLight.value = 1; // LOT 79: lighting as captured');
        expect(layers).toContain('capturedLight.value = 0;');
        expect(layers).toContain('uniforms.uCapturedExposureTw.value = _renderer.toneMappingExposure; // LOT 79');
        expect(CAPTURED_LIGHT_GLSL).toContain('uniform float uCapturedExposureTw;');
        expect(layers.match(/terrainRelief,\n\s+capturedLight,/g)).toHaveLength(2);
    });
    it('the bloom skips the flagged pixels (the real high pass of three 0.185.1, patched, not edited)', () => {
        const source = read('lib/three@0.185.1/examples/jsm/shaders/LuminosityHighPassShader.js');
        const fragmentShader = source.slice(source.indexOf('fragmentShader: /* glsl */`') + 27, source.lastIndexOf('`'));
        const bloomPass = { materialHighPassFilter: { fragmentShader, userData: {}, needsUpdate: false } };
        expect(excludeCapturedFromBloom(bloomPass)).toBe(true);
        expect(bloomPass.materialHighPassFilter.fragmentShader).toContain('alpha * clamp( ( texel.a - 0.50 ) / 0.50, 0.0, 1.0 )');
        expect(bloomPass.materialHighPassFilter.needsUpdate).toBe(true);
        expect(excludeCapturedFromBloom(bloomPass)).toBe(true); // once
        expect(bloomPass.materialHighPassFilter.fragmentShader.match(/LOT 79/g)).toHaveLength(1);
        expect([capturedBloomWeight(1), capturedBloomWeight(CAPTURED_ALPHA), capturedBloomWeight(0.75)]).toEqual([1, 0, 0.5]);
        expect(read('src/earth/scene-runtime.js')).toContain('excludeCapturedFromBloom(bloomPass);');
        expect(read('src/earth/export-system.js')).toContain('excludeCapturedFromBloom(exportBloom);');
        expect(excludeCapturedFromBloom({ materialHighPassFilter: { fragmentShader: 'void main() {}' } })).toBe(false);
    });
    it('the canvas stays opaque: the OutputPass writes alpha 1 (the real OutputShader, patched, not edited)', () => {
        const source = read('lib/three@0.185.1/examples/jsm/shaders/OutputShader.js');
        const start = source.indexOf('fragmentShader: /* glsl */`') + 27;
        const fragmentShader = source.slice(start, source.indexOf('`', start));
        const outputPass = { material: { fragmentShader, userData: {}, needsUpdate: false } };
        expect(opaqueOutput(outputPass)).toBe(true);
        expect(outputPass.material.fragmentShader).toMatch(/sRGBTransferOETF\( gl_FragColor \);\s*#endif\s*gl_FragColor\.a = 1\.0; \/\/ LOT 79: the canvas is opaque\n\t\}$/);
        expect(opaqueOutput(outputPass)).toBe(true);
        expect(outputPass.material.fragmentShader.match(/LOT 79/g)).toHaveLength(1);
        expect(opaqueOutput({ material: { fragmentShader: 'void main() {}' } })).toBe(false);
        expect(read('src/earth/scene-runtime.js')).toContain('opaqueOutput(outputPass);');
        expect(read('src/earth/export-system.js')).toContain('opaqueOutput(exportOutput);');
    });
});

// A canvas good enough for the core: images carry their RGBA; drawImage/putImageData copy whole tiles.
class FakeImageData { constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); } }
function fakeCanvas(width, height, log) {
    let last = null;
    const ctx = {
        drawImage(image) { last = image; log.push(['draw', width, height]); },
        getImageData(_x, _y, w, h) { const d = new FakeImageData(w, h); if (last?.rgba) d.data.set(last.rgba); return d; },
        putImageData(img, x, y) { log.push(['put', x, y, img.data[3]]); },
        fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
    };
    return { width, height, getContext: () => ctx };
}
const tileOf = (rgba) => ({ rgba, closed: false, close() { this.closed = true; } });

describe('LOT 79: the mosaic core (shared by the worker and the inline path)', () => {
    it('primary -> its no data; combine -> the tile; finish -> surface, mask, area coverage; tiles closed, base kept', () => {
        globalThis.ImageData = globalThis.ImageData || FakeImageData;
        const log = [];
        const policy = { noDataMax: 10, maskSize: { width: 4, height: 2 }, gapDim: 0.42, hatchEveryPx: 28 };
        const core = createViirsMosaicCore({ crop: { width: 4, height: 2, columns: 2, rows: 1 }, tileSize: 2, policy, make: (w, h) => fakeCanvas(w, h, log) });
        const full = new Uint8ClampedArray(16).fill(200);
        const empty = new Uint8ClampedArray(16);
        const a = tileOf(full); const b = tileOf(empty); const c = tileOf(full);
        expect(core.primary(0, 0, a)).toBe(0);
        expect(core.primary(1, 0, b)).toBe(1);
        expect(core.combine(0, 0, null)).toEqual({ pixels: 4, covered: 4, fromSecondary: 0 });
        expect(core.combine(1, 0, c)).toEqual({ pixels: 4, covered: 4, fromSecondary: 4 });
        expect([a.closed, b.closed, c.closed]).toEqual([true, true, true]);
        const base = tileOf(null);
        const out = core.finish(base, { width: 4, height: 2 });
        expect(base.closed).toBe(false);
        expect(out.coverage).toBeCloseTo(1, 12);
        expect(out.stats).toEqual({ pixels: 8, covered: 8, fromSecondary: 4 });
        expect([out.canvas.width, out.maskCanvas.width]).toEqual([4, 4]);
        expect(() => core.combine(0, 0, null)).toThrow(/no primary/);
    });
});

describe('LOT 79: the worker engine (owned, transferred, terminated)', () => {
    function fakeWorker(reply) {
        const w = { posted: [], terminated: false, onmessage: null, onerror: null,
            postMessage(message, transfer) { this.posted.push({ message, transfer }); queueMicrotask(() => this.onmessage({ data: reply(message) })); },
            terminate() { this.terminated = true; } };
        return w;
    }
    it('the bitmaps are transferred; the results come back as flipped ImageBitmaps; dispose terminates', async () => {
        globalThis.createImageBitmap = async (src) => ({ copyOf: src, close() {} });
        const worker = fakeWorker((m) => (m.type === 'primary' ? { id: m.id, noData: 0.5 } : m.type === 'combine' ? { id: m.id, tile: { pixels: 1 } }
            : m.type === 'finish' ? { id: m.id, surface: 'S', mask: 'M', coverage: 0.9, stats: {} } : { id: m.id }));
        const engine = createViirsMosaicEngine({ make: () => null, createWorker: () => worker });
        expect(engine.usesWorker).toBe(true);
        await engine.begin({ crop: {}, tileSize: 512, policy: { maskSize: { width: 1, height: 1 } } });
        const bitmap = { close() {} };
        expect(await engine.primary(0, 0, bitmap)).toBe(0.5);
        expect(worker.posted[1].transfer).toEqual([bitmap]);
        expect(await engine.combine(0, 0, null)).toEqual({ pixels: 1 });
        expect(worker.posted[2].transfer).toEqual([]);
        const base = { the: 'blue marble image' };
        const done = await engine.finish(base, { width: 2, height: 1 });
        expect(worker.posted[3].message.base.copyOf).toBe(base); // a copy: the texture keeps its own image
        expect(done).toMatchObject({ surface: 'S', mask: 'M', flipped: true, coverage: 0.9 });
        engine.dispose();
        expect(worker.terminated).toBe(true);
        await expect(engine.primary(0, 0, { close() {} })).rejects.toThrow(/disposed/);
    });
    it('a worker error fails what is pending (the day is then composed inline); no worker -> inline', async () => {
        const worker = { postMessage() {}, terminate() {}, onmessage: null, onerror: null };
        const engine = createViirsMosaicEngine({ make: () => null, createWorker: () => worker });
        const pending = engine.begin({ crop: {}, tileSize: 1, policy: {} });
        worker.onerror({ message: 'boom', preventDefault() {} });
        await expect(pending).rejects.toThrow('VIIRS mosaic worker error: boom');
        expect(createViirsMosaicEngine({ make: () => null, createWorker: () => null }).usesWorker).toBe(false);
        const src = read('src/earth/gibs-surface.js');
        expect(src).toContain("if (signal?.aborted || !/VIIRS mosaic worker/.test(error?.message || '')) throw error;");
        expect(src).toContain('} finally {\n        engine.dispose();\n    }');
        expect(read('src/earth/viirs-mosaic-worker.js')).toContain("import { createViirsMosaicCore, createViirsTileCore } from './viirs-mosaic.js';"); // LOT 80: + fine tiles
    });
    it('releaseViirsSurface: both textures disposed, the ImageBitmaps closed', () => {
        const calls = [];
        const t = (n) => ({ dispose: () => calls.push(`${n}.dispose`), image: { close: () => calls.push(`${n}.close`) } });
        releaseViirsSurface({ texture: t('surface'), mask: t('mask') });
        expect(calls).toEqual(['surface.dispose', 'surface.close', 'mask.dispose', 'mask.close']);
        releaseViirsSurface(null);
    });
});
