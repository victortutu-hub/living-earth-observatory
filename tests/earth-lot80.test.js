// LOT 80: the polar / swath gaps of the VIIRS day (feathered edge; dimmed and hatched on the day side only, the normal
// night on the night side) and the regional VIIRS detail (finer tiles of the same day, the rules of the mosaic per tile).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
    CAPTURED_COVER_BODY, CAPTURED_LIGHT_BODY, CAPTURED_LIGHT_GLSL, VIIRS_GAP_FILL, viirsGapFillSrgb,
} from '../src/earth/captured-light.js';
import { VIIRS_FEATHER, createViirsMosaicCore, createViirsTileCore, featherViirsMask } from '../src/earth/viirs-mosaic.js';
import { VIIRS_SURFACE_POLICY, viirsSurfaceStatus } from '../src/earth/gibs-surface.js';
import { REGIONAL_FRAGMENT_BODY, REGIONAL_FRAGMENT_PARS } from '../src/earth/gibs-regional-surface.js';
import {
    VIIRS_REGIONAL_FRAGMENT_BODY, VIIRS_REGIONAL_FRAGMENT_PARS, createViirsTileEngine, describeViirsRegionalStatus, viirsTileSource,
} from '../src/earth/viirs-regional-surface.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

class FakeImageData { constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); } }
globalThis.ImageData = globalThis.ImageData || FakeImageData;
// A canvas good enough for the cores: images carry their RGBA; putImageData keeps the last image; ops are logged.
function fakeCanvas(width, height, log = []) {
    let last = null;
    const canvas = { width, height, put: null };
    const ctx = {
        globalCompositeOperation: 'source-over',
        drawImage(image) { last = image; log.push(['draw', width, height, ctx.globalCompositeOperation]); },
        getImageData(_x, _y, w, h) { const d = new FakeImageData(w, h); if (last?.rgba) d.data.set(last.rgba); return d; },
        putImageData(img) { canvas.put = img; log.push(['put', width, height]); },
        fillRect() { log.push(['fillRect']); }, beginPath() {}, moveTo() {}, lineTo() {}, stroke() { log.push(['stroke']); },
    };
    canvas.getContext = () => ctx;
    return canvas;
}
const image = (rgba) => ({ rgba, width: 2, closed: false, close() { this.closed = true; this.width = 0; } });
const filled = (n, v) => new Uint8ClampedArray(n * 4).fill(v);

describe('LOT 80: the feathered edge of the observed area', () => {
    const W = 256; const H = 128; const size = { width: W, height: H }; // 1.40625 deg per cell
    const half = () => { const c = new Float32Array(W * H); for (let r = 0; r < H; r++) for (let x = 0; x < W / 2; x++) c[r * W + x] = 1; return c; };
    const ROW = 64; // the equator
    it('0 in the gap and at the edge, rising inside to 1 within about one feather width; never outside the observed area', () => {
        const w = featherViirsMask(half(), size, { featherDeg: 12 }); // the ramp: about 8.5 cells here
        for (let x = W / 2; x < W - 30; x++) expect(w[ROW * W + x]).toBe(0); // the gap (away from the wrap)
        expect(w[ROW * W + W / 2 - 1]).toBeLessThan(0.1); // the last observed cell: the edge
        expect(w[ROW * W + W / 2 - 20]).toBeCloseTo(1, 5); // well inside
        for (let x = W / 2 - 20; x < W / 2 - 1; x++) expect(w[ROW * W + x]).toBeGreaterThanOrEqual(w[ROW * W + x + 1]); // monotonic
        let ramp = 0; for (let x = W / 4; x < W / 2; x++) if (w[ROW * W + x] > 0.01 && w[ROW * W + x] < 0.99) ramp++; // one edge (x = 0 is the other, across the wrap)
        expect(ramp * 180 / H).toBeGreaterThan(6); expect(ramp * 180 / H).toBeLessThan(18); // about featherDeg on the ground
    });
    it('no hard step: neighbouring cells differ by much less than 1 across the edge', () => {
        const w = featherViirsMask(half(), size, { featherDeg: 12 });
        let step = 0; for (let x = W / 2 - 30; x < W / 2 + 4; x++) step = Math.max(step, Math.abs(w[ROW * W + x] - w[ROW * W + x + 1]));
        expect(step).toBeLessThan(0.25);
    });
    it('the page setting: a ramp of about 5 deg on the 1024 x 512 mask (LOT 81; LOT 80 had 1.5 deg)', () => {
        const mw = 1024; const mh = 512; const c = new Float32Array(mw * mh);
        for (let r = 0; r < mh; r++) for (let x = 0; x < mw / 2; x++) c[r * mw + x] = 1;
        const w = featherViirsMask(c, { width: mw, height: mh });
        let ramp = 0; for (let x = mw / 4; x < mw / 2; x++) if (w[256 * mw + x] > 0.01 && w[256 * mw + x] < 0.99) ramp++; // one edge
        expect(ramp * 180 / mh).toBeGreaterThan(4); expect(ramp * 180 / mh).toBeLessThan(6);
    });
    it('an isolated dark cell read as partly no data leaves no trace (the upper edge 0.9)', () => {
        const c = new Float32Array(W * H).fill(1); c[ROW * W + 10] = 0.84;
        const w = featherViirsMask(c, size, { featherDeg: 12 });
        expect(w[ROW * W + 10]).toBeGreaterThan(0.999);
        expect(VIIRS_FEATHER).toEqual({ featherDeg: 5, edges: [0.5, 0.9] }); // LOT 81 (LOT 80: 1.5)
        expect(VIIRS_SURFACE_POLICY.feather).toBe(VIIRS_FEATHER);
        expect(VIIRS_SURFACE_POLICY.gapDim).toBeUndefined(); // the fill moved to the shader
    });
    it('the same width on the ground: in longitude the feather is wider (in cells) near the pole', () => {
        const w = featherViirsMask(half(), size, { featherDeg: 12 });
        const ramp = (row) => { let n = 0; for (let x = 0; x < W / 2; x++) if (w[row * W + x] > 0.01 && w[row * W + x] < 0.99) n++; return n; };
        expect(ramp(8)).toBeGreaterThan(ramp(ROW) * 2); // 79 deg: cos = 0.19
    });
    it('the mosaic: the day keeps the feathered weight as alpha over plain Blue Marble (no canvas fill or hatch any more)', () => {
        const log = [];
        const policy = { noDataMax: 10, maskSize: { width: 4, height: 2 }, feather: VIIRS_FEATHER };
        const core = createViirsMosaicCore({ crop: { width: 4, height: 2, columns: 2, rows: 1 }, tileSize: 2, policy, make: (w, h) => fakeCanvas(w, h, log) });
        core.primary(0, 0, image(filled(4, 200))); core.combine(0, 0, null);
        core.primary(1, 0, image(filled(4, 0))); core.combine(1, 0, null);
        const out = core.finish(image(null), { width: 4, height: 2 });
        expect(log.some(([op]) => op === 'fillRect' || op === 'stroke')).toBe(false);
        expect(log).toContainEqual(['draw', 4, 2, 'destination-in']); // the weight applied to the day's pixels
        const mask = out.maskCanvas.put.data;
        expect(mask[0]).toBe(255); // observed, far from the edge on this tiny grid? (2 cells: the feather is one cell wide)
        expect(mask[3 * 4]).toBe(0); // the gap
        expect(out.coverage).toBeCloseTo(0.5, 6); // the unfeathered coverage
    });
});

describe('LOT 80: the gap fill is on the day side only, and only where the day has no data', () => {
    it('GLSL: the observed weight per fragment; the gap fill weighted by (uAsCaptured - cover) x the sun; captured light only where observed', () => {
        expect(CAPTURED_LIGHT_GLSL).toContain('uniform sampler2D uObservedMaskTw;');
        expect(CAPTURED_LIGHT_GLSL).toContain('float capturedCoverTw;');
        expect(CAPTURED_LIGHT_GLSL).toContain('vec3 viirsGapFillTw(vec3 albedo, vec2 uv)');
        expect(CAPTURED_LIGHT_GLSL).not.toContain('max('); // the LOT 79 rule (negative radiance kept)
        // LOT 82: the whole day side as captured (observed or filled); the fill still weighted by the gap x the sun.
        expect(CAPTURED_COVER_BODY).toContain('capturedCoverTw = uAsCapturedTw;');
        expect(CAPTURED_COVER_BODY).toContain('uAsCapturedTw * (1.0 - texture2D(uObservedMaskTw, vMapUv).r) * capturedSunTw(vWorldNormalTw, uSunDirTw)');
        expect(CAPTURED_LIGHT_BODY).toContain('float capturedTw = capturedCoverTw * capturedSunTw(vWorldNormalTw, uSunDirTw);');
    });
    it('Blue Marble mode (uAsCaptured = 0): cover 0 and gap weight 0, so every factor is the LOT 78 one', () => {
        // LOT 82: cover = uAsCaptured (LOT 80: x the mask); the captured light is cover x sun, the fill gap x sun.
        const weights = (asCaptured, mask, sun) => { const cover = asCaptured; return { captured: cover * sun, gap: asCaptured * (1 - mask) * sun, platform: 1 - cover }; };
        expect(weights(0, 0.3, 1)).toEqual({ captured: 0, gap: 0, platform: 1 });
        expect(weights(1, 1, 1)).toEqual({ captured: 1, gap: 0, platform: 0 }); // observed day: as captured
        expect(weights(1, 0, 1)).toEqual({ captured: 1, gap: 1, platform: 0 }); // a day-side gap: filled, as captured (LOT 82)
        expect(weights(1, 0, 0)).toEqual({ captured: 0, gap: 0, platform: 0 }); // a night-side gap: the normal night
    });
    it('the fill: sRGB 0.75 + base since LOT 82 (LOT 80: 0.42), lines of 28 px of the 4096 px surface', () => {
        expect(VIIRS_GAP_FILL.hatchDeg).toBeCloseTo(2.4609375, 9);
        expect(viirsGapFillSrgb([1, 1, 1]).map((v) => Math.round(v * 255))).toEqual([193, 194, 195]); // LOT 82 (LOT 80: [112, 113, 115])
        expect(CAPTURED_LIGHT_GLSL).toContain('/ 2.460938;');
    });
    it('both materials: the cover body after the map (and the regional detail), the platform factors per fragment', () => {
        const material = read('src/earth/earth-material.js');
        expect(material.match(/#include <map_fragment>\$\{CAPTURED_COVER_BODY\}/g)).toHaveLength(2);
        expect(material).not.toContain('uAsCapturedTw)'); // no factor reads the uniform alone any more
        expect(material).toContain("shader.uniforms.uObservedMaskTw = observedMask ?? { value: null };");
        expect(material.match(/injectViirsRegionalSurface\(shader, viirsRegionalSurface\); \/\/ LOT 80/g)).toHaveLength(2);
    });
    it('the status line says how a gap is shown', () => {
        expect(viirsSurfaceStatus({ kind: 'ready', date: '2026-12-04', coverage: 0.921, resolution: '4096x2048' }).message)
            .toMatch(/not covered 7\.9% of the globe; gap: Blue Marble surface and static clouds, reflectance convention as VIIRS, dimmed and hatched \(interpretive\)$/); // LOT 82
    });
});

describe('LOT 80: the regional VIIRS detail', () => {
    it('GLSL: the Blue Marble blend renamed, the tile alpha and the observed weight applied; the Blue Marble strings untouched', () => {
        expect(VIIRS_REGIONAL_FRAGMENT_PARS).toBe(REGIONAL_FRAGMENT_PARS.replaceAll('uRegional', 'uViirsRegional'));
        expect(VIIRS_REGIONAL_FRAGMENT_BODY).not.toMatch(/uRegional[A-Z]/);
        expect(VIIRS_REGIONAL_FRAGMENT_BODY).toContain('vec3 regColorTw = regSampleTw.rgb / (regSampleTw.a + 1e-4);');
        expect(VIIRS_REGIONAL_FRAGMENT_BODY).toContain('* uViirsRegionalFadeTw * regSampleTw.a * uAsCapturedTw * texture2D(uObservedMaskTw, vMapUv).r;');
        expect(REGIONAL_FRAGMENT_BODY).toContain('vec3 regColorTw = textureLod(uRegionalAtlasTw,');
        expect(REGIONAL_FRAGMENT_BODY).not.toContain('uViirs');
    });
    it('the tile core: NOAA-21 first, NOAA-20 where it has no data, transparent where neither has', () => {
        const core = createViirsTileCore({ tileSize: 2, policy: { noDataMax: 10 }, make: (w, h) => fakeCanvas(w, h) });
        const p = new Uint8ClampedArray([200, 200, 200, 255, 0, 0, 0, 255, 0, 0, 0, 255, 5, 5, 5, 255]);
        const s = new Uint8ClampedArray([1, 1, 1, 255, 90, 90, 90, 255, 0, 0, 0, 255, 0, 0, 0, 255]);
        expect(core.primary('k', image(p))).toBe(0.75);
        const { canvas, tile } = core.combine('k', image(s));
        expect(tile).toEqual({ pixels: 4, covered: 2, fromSecondary: 1 });
        expect([...canvas.put.data]).toEqual([200, 200, 200, 255, 90, 90, 90, 255, 0, 0, 0, 0, 0, 0, 0, 0]);
        expect(core.pending).toBe(0);
        core.primary('a', image(p)); core.drop('a'); expect(core.pending).toBe(0);
        expect(() => core.combine('a', null)).toThrow(/no primary/);
    });
    it('the source: same day, NOAA-20 only above secondaryGapFraction, a primary dropped when the tile is abandoned', async () => {
        const urls = [];
        const T = 512 * 512; // a whole tile
        const loadImage = async (url) => { urls.push(url); return image(url.includes('NOAA21') ? (url.includes('/4/1/') ? filled(T, 0) : filled(T, 200)) : filled(T, 120)); };
        const source = viirsTileSource({ loadImage, createWorker: () => null, make: (w, h) => fakeCanvas(w, h) });
        expect(() => source.url(4, 0, 0)).toThrow(/no day/);
        source.setDay('2026-12-04');
        expect(() => source.setDay('2026-12-05')).toThrow(/already/);
        const full = await source.load(source.url(4, 0, 0));
        expect(full.put.data[3]).toBe(255);
        expect(urls).toEqual(['https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/VIIRS_NOAA21_CorrectedReflectance_TrueColor/default/2026-12-04/250m/4/0/0.jpg']);
        const gap = await source.load(source.url(4, 0, 1));
        expect(urls[2]).toBe('https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/VIIRS_NOAA20_CorrectedReflectance_TrueColor/default/2026-12-04/250m/4/1/0.jpg');
        expect(gap.put.data[0]).toBe(120);
        expect(source.debugState()).toMatchObject({ day: '2026-12-04', worker: false, primaryTiles: 2, secondaryTiles: 1 });
        const controller = new AbortController();
        const pending = source.load(source.url(4, 0, 1), { signal: controller.signal });
        controller.abort(new DOMException('gone', 'AbortError'));
        await expect(pending).rejects.toThrow();
        source.release(gap); expect(source.alive(gap)).toBe(false);
    });
    it('the worker engine: bitmaps transferred, a failed worker gives way to the inline engine on the next attempt', async () => {
        const posted = [];
        const worker = { onmessage: null, onerror: null, terminated: false, terminate() { this.terminated = true; },
            postMessage(m, transfer) { posted.push({ m, transfer }); if (m.type === 'tile-primary') queueMicrotask(() => this.onerror({ message: 'boom', preventDefault() {} })); else if (m.id) queueMicrotask(() => this.onmessage({ data: { id: m.id } })); } };
        const engine = createViirsTileEngine({ createWorker: () => worker, make: (w, h) => fakeCanvas(w, h) });
        expect(engine.usesWorker).toBe(true);
        const bitmap = image(filled(4, 200));
        await expect(engine.primary('k', bitmap)).rejects.toThrow('VIIRS tile worker error: boom');
        expect(posted[0].m.type).toBe('tile-begin');
        expect(posted[1].transfer).toEqual([bitmap]);
        engine.dispose(); expect(worker.terminated).toBe(true);
        let first = true;
        const source = viirsTileSource({ loadImage: async () => image(filled(4, 200)), make: (w, h) => fakeCanvas(w, h),
            createWorker: () => (first ? (first = false, { ...worker, postMessage(m) { if (m.type === 'tile-primary') queueMicrotask(() => this.onerror({ message: 'boom', preventDefault() {} })); }, terminate() {} }) : null) });
        source.setDay('2026-12-04');
        await expect(source.load(source.url(4, 0, 0))).rejects.toThrow(/VIIRS tile worker/);
        expect(source.debugState()).toMatchObject({ worker: false, workerFallbacks: 1 });
        expect((await source.load(source.url(4, 0, 0))).put.data[0]).toBe(200);
    });
    it('the status suffix names the source of the detail', () => {
        expect(describeViirsRegionalStatus({ state: 'off' })).toBe('');
        expect(describeViirsRegionalStatus({ state: 'active', level: 5, wanted: 30, resident: 30, failed: 0 }))
            .toBe(' · regional detail z5 (30/30 tiles); observed VIIRS, same day (NOAA-21 + NOAA-20)');
        expect(describeViirsRegionalStatus({ state: 'partial', level: 5, wanted: 30, resident: 28, failed: 2 })).toContain('VIIRS z3 shown there');
    });
    it('the page: suspended until the day is shown, the same day, suspended again with Blue Marble, disposed', () => {
        const layers = read('src/earth/earth-layers.js');
        expect(layers).toContain("observedMask.value = viirs.mask; // LOT 80");
        expect(layers).toContain('viirsRegionalSurface?.setDay(viirs.day); // LOT 80: the same day, finer tiles\n        viirsRegionalSurface?.setSuspended(false);');
        expect(layers).toContain('viirsRegionalSurface?.setSuspended(true); // LOT 80');
        expect(layers).toContain('viirsRegionalSurface?.dispose(); // LOT 80: requests, LRU tiles, atlas, worker');
        expect(layers).toContain('viirsRegionalSurface?.bindRenderer(_renderer); // LOT 80: idem');
        expect(layers.match(/observedMask,\n\s+viirsRegionalSurface,/g)).toHaveLength(2);
        expect(read('src/earth/viirs-regional-surface.js')).toContain('layer.setSuspended(true);');
        const worker = read('src/earth/viirs-mosaic-worker.js');
        expect(worker).toContain("case 'tile-combine': {");
        expect(worker).toContain('self.postMessage({ id, tile, counts }, [tile]);');
    });
});
