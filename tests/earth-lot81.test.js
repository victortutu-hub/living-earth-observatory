// LOT 81: in VIIRS mode the static clouds stay over the gaps (polar night edge, ~60 N in December) and take over from
// the day's own clouds along the same feathered edge as the surface (~5 deg); the mask of the clouds follows the globe,
// not the turning cloud shell; the night side as before.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as THREE from '../lib/three@0.185.1/build/three.module.js';
import { VIIRS_FEATHER, featherViirsMask } from '../src/earth/viirs-mosaic.js';
import { viirsSurfaceStatus } from '../src/earth/gibs-surface.js';
import { observedLonOffset } from '../src/earth/frame-runtime.js';
import { makeCloudMat, setCloudObservedMask } from '../src/earth/cloud-shaders.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const W = 1024; const H = 512;
const latOfRow = (r) => 90 - (r + 0.5) * 180 / H;

// The observed area: everything south of `edgeLat` (a straight polar-night edge), on the 1024 x 512 page mask.
function polarEdge(edgeLat) {
    const c = new Float32Array(W * H);
    for (let r = 0; r < H; r++) if (latOfRow(r) < edgeLat) c.fill(1, r * W, (r + 1) * W);
    return featherViirsMask(c, { width: W, height: H });
}

describe('LOT 81: the feathered edge, ~5 deg, for the surface and the clouds', () => {
    it('the page setting is 5 deg', () => {
        expect(VIIRS_FEATHER.featherDeg).toBe(5);
    });
    it('a polar edge at 60 N: the weight goes 0 -> 1 over 4..6 deg of latitude, inside the observed area only', () => {
        const w = polarEdge(60);
        const column = (lat) => w[Math.round((90 - lat) * H / 180 - 0.5) * W + 300];
        expect(column(62)).toBe(0); // the gap: no halo of the day's image into it
        expect(column(60.2)).toBe(0);
        let ramp = 0;
        for (let r = 0; r < H; r++) { const v = w[r * W + 300]; if (v > 0.01 && v < 0.99) ramp++; }
        expect(ramp * 180 / H).toBeGreaterThan(4); expect(ramp * 180 / H).toBeLessThan(6);
        expect(column(53)).toBeGreaterThan(0.99); // a feather width further in: the day as observed
    });
    it('smooth: no step larger than a smoothstep over the ramp (no visible line)', () => {
        const w = polarEdge(60);
        let maxStep = 0;
        for (let r = 1; r < H; r++) maxStep = Math.max(maxStep, Math.abs(w[r * W + 300] - w[(r - 1) * W + 300]));
        expect(maxStep).toBeLessThan(0.12); // ~14 cells over the ramp, smoothstep slope 1.5
    });
    it('the same width on the ground at 45 deg: wider in longitude cells by 1 / cos(lat)', () => {
        const c = new Float32Array(W * H);
        for (let r = 0; r < H; r++) for (let x = 0; x < W / 2; x++) c[r * W + x] = 1;
        const w = featherViirsMask(c, { width: W, height: H });
        const row = Math.round((90 - 45) * H / 180);
        let ramp = 0; for (let x = W / 4; x < W / 2; x++) if (w[row * W + x] > 0.01 && w[row * W + x] < 0.99) ramp++;
        const groundDeg = ramp * 360 / W * Math.cos(latOfRow(row) * Math.PI / 180);
        expect(groundDeg).toBeGreaterThan(4); expect(groundDeg).toBeLessThan(6.5);
    });
});

describe('LOT 81: the static clouds read the mask in the globe UVs', () => {
    it('a turned cloud shell: the cloud vertex at u lies over the globe at u + observedLonOffset(rotation)', () => {
        const geometry = new THREE.SphereGeometry(2.03, 64, 32);
        const pos = geometry.attributes.position; const uv = geometry.attributes.uv;
        const globeU = (v) => { const u = Math.atan2(v.z, -v.x) / (2 * Math.PI); return u - Math.floor(u); };
        for (const rotation of [0.6, 2.0, -1.3, 40.25]) {
            const m = new THREE.Matrix4().makeRotationY(rotation);
            for (const i of [70, 500, 1111, 1600]) {
                const v = new THREE.Vector3().fromBufferAttribute(pos, i);
                expect(globeU(v)).toBeCloseTo(uv.getX(i) % 1, 6); // unturned: the same parametrisation as the globe
                const turned = globeU(v.clone().applyMatrix4(m));
                const predicted = (uv.getX(i) + observedLonOffset(rotation)) % 1;
                const d = Math.abs(turned - predicted);
                expect(Math.min(d, 1 - d)).toBeLessThan(1e-6);
            }
        }
    });
    it('observedLonOffset stays in [0, 1) for any turn', () => {
        for (const r of [0, 0.6, 2 * Math.PI, 1000.5, -0.3]) {
            const o = observedLonOffset(r);
            expect(o).toBeGreaterThanOrEqual(0); expect(o).toBeLessThan(1);
        }
        expect(observedLonOffset(Math.PI)).toBeCloseTo(0.5, 12);
    });
    it('the shader: the mask at the globe UV, the day side only (the night side as before)', () => {
        const mat = makeCloudMat({ THREE, texture: null, opacity: 0.42, fallbackTexture: null, lumaAlpha: true });
        expect(mat.uniforms.uObservedLonOffset.value).toBe(0);
        expect(mat.fragmentShader).toContain('uniform float uObservedLonOffset;');
        expect(mat.fragmentShader).toContain('float observed = uObservedOn * texture2D(uObservedMask, vec2(vUv.x + uObservedLonOffset, vUv.y)).r * lightTw;'); // LOT 82: lightTw = dayMask in Blue Marble mode
        expect(mat.fragmentShader).toContain('* (1.0 - observed));');
        const mask = { isTexture: true };
        setCloudObservedMask(mat, mask);
        expect(mat.uniforms.uObservedOn.value).toBe(1);
        setCloudObservedMask(mat, null);
        expect(mat.uniforms.uObservedOn.value).toBe(0); // Blue Marble mode: unmasked, as before
    });
    it('the frame loop sets the offset from the turn of the shell; the mask repeats in longitude', () => {
        const frame = read('src/earth/frame-runtime.js');
        expect(frame).toContain('if (lonOffset) lonOffset.value = observedLonOffset(clouds.rotation.y);');
        expect(frame.indexOf('clouds.rotation.y += 0.00018;')).toBeLessThan(frame.indexOf('observedLonOffset(clouds.rotation.y)'));
        expect(read('src/earth/gibs-surface.js')).toContain('mask.wrapS = THREE.RepeatWrapping;');
    });
});

describe('LOT 81: what the page says', () => {
    it('the status line: the share not covered, and that the surface and the clouds there are Blue Marble (interpretive)', () => {
        expect(viirsSurfaceStatus({ kind: 'ready', date: '2026-12-08', coverage: 0.919, resolution: '4096x2048' }).message)
            .toBe('Surface: VIIRS · 2026-12-08 · observed · daily mosaic of several passes · lighting as captured (NASA GIBS, NOAA-21 + NOAA-20, 4096x2048); not covered 8.1% of the globe; gap: Blue Marble surface and static clouds, reflectance convention as VIIRS, dimmed and hatched (interpretive)'); // LOT 82 wording
    });
    it('the source registry says it too', () => {
        const registry = read('src/config/source-registry.js');
        expect(registry).toContain('the edge of the observed area feathered (about 5 deg)'); // LOT 82: gap wording in earth-lot82
        expect(registry).toContain('keep them over the gaps');
    });
});
