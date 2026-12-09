// LOT 82: one light convention on the VIIRS day side. VIIRS Corrected Reflectance is normalised for the solar angle;
// the day side of a gap (Blue Marble surface and static clouds) is shown in the same reflectance convention, as
// captured (no Lambert falloff, relief shading, specular), dimmed x0.75 and hatched; the only computed shading left is
// the day/night line. The night side stays the normal Black Marble night; Blue Marble mode unchanged.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as THREE from '../lib/three@0.185.1/build/three.module.js';
import {
    CAPTURED_COVER_BODY, CAPTURED_LIGHT_BODY, CAPTURED_TERMINATOR_EDGES, VIIRS_GAP_FILL,
    acesFilmic, capturedCloudRadiance, capturedRadiance, viirsGapFillSrgb,
} from '../src/earth/captured-light.js';
import { makeCloudMat } from '../src/earth/cloud-shaders.js';
import { viirsSurfaceStatus } from '../src/earth/gibs-surface.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
// What the screen shows for a surface emitting the captured radiance of an sRGB albedo (ACES at `exposure`).
const shown = (srgb, exposure) => acesFilmic(capturedRadiance(srgb.map(toLinear), exposure), exposure).map(toSrgb);

describe('LOT 82: the gap on the day side is a reflectance, as captured', () => {
    it('the dim is 0.75 (gentle: a gap, not night); the hatch as before', () => {
        expect(VIIRS_GAP_FILL.dim).toBe(0.75);
        expect(VIIRS_GAP_FILL.hatchAlpha).toBe(0.16);
        expect(VIIRS_GAP_FILL.hatchDeg).toBeCloseTo(2.4609375, 9);
    });
    it('the whole day side is "as captured" in VIIRS mode: the weight no longer depends on the observed mask', () => {
        expect(CAPTURED_COVER_BODY).toContain('capturedCoverTw = uAsCapturedTw;');
        expect(CAPTURED_COVER_BODY).not.toContain('capturedCoverTw = uAsCapturedTw *');
        // the fill only where the day has no data, only on the day side
        expect(CAPTURED_COVER_BODY).toContain('uAsCapturedTw * (1.0 - texture2D(uObservedMaskTw, vMapUv).r) * capturedSunTw(vWorldNormalTw, uSunDirTw)');
        // the only computed shading: the day/night line (the night side: the normal Black Marble night)
        expect(CAPTURED_LIGHT_BODY).toContain('float capturedTw = capturedCoverTw * capturedSunTw(vWorldNormalTw, uSunDirTw);');
        expect(CAPTURED_TERMINATOR_EDGES).toEqual([-0.06, 0.06]);
    });
    it('no Lambert, relief shading, specular, dusk tint or ice SSS in VIIRS mode (each factor is 1 - capturedCoverTw)', () => {
        const material = read('src/earth/earth-material.js');
        expect(material).toContain('reliefSunTw * (1.0 - capturedCoverTw)');
        expect(material).toContain('specularStrength *= 1.0 - capturedCoverTw;');
        expect(material.match(/uSSSEnabledTw \* \(1\.0 - capturedCoverTw\)\);/g)).toHaveLength(2);
        expect(material.match(/uEarthTwilightTw \* \(1\.0 - capturedCoverTw\)\);/g)).toHaveLength(2);
    });
    it('across the edge the luminance changes by the dim only: shown(gap of X) / shown(observed X) ~ 0.75', () => {
        for (const exposure of [1, 1.04, 1.1]) {
            for (const albedo of [[0.9, 0.9, 0.92], [0.55, 0.5, 0.42], [0.25, 0.3, 0.35], [0.1, 0.14, 0.2]]) {
                const observed = shown(albedo, exposure);
                const gap = shown(viirsGapFillSrgb(albedo), exposure);
                observed.forEach((c, i) => expect(Math.abs(c - albedo[i]) * 255).toBeLessThan(0.6)); // the image itself
                const ratio = luma(gap) / luma(observed);
                expect(ratio).toBeGreaterThan(0.75); expect(ratio).toBeLessThan(0.75 + 0.25 * 14 / 255 / luma(albedo) + 0.01); // + the base
            }
        }
    });
});

describe('LOT 82: the static clouds over a gap follow the same convention', () => {
    it('a white cloud shows as the dimmed white of the gap at any exposure', () => {
        const target = viirsGapFillSrgb([1, 1, 1]);
        for (const exposure of [1, 1.04, 1.1]) {
            const out = acesFilmic(capturedCloudRadiance(exposure), exposure).map(toSrgb);
            out.forEach((c, i) => expect(Math.abs(c - target[i]) * 255).toBeLessThan(0.6));
        }
    });
    it('the shader: in VIIRS mode the day/night line of the surface, the captured colour and opacity; Blue Marble mode as before', () => {
        const mat = makeCloudMat({ THREE, texture: null, opacity: 0.42, fallbackTexture: null, lumaAlpha: true });
        const fs_ = mat.fragmentShader;
        expect(mat.uniforms.uCapturedCloud.value.toArray()).toEqual([1, 1, 1]);
        expect(fs_).toContain('uniform vec3 uCapturedCloud;');
        expect(fs_).toContain('float lightTw = dayMask;\n    float opacityTw = uOpacity;\n    if (uObservedOn > 0.5) {');
        expect(fs_).toContain('lightTw = smoothstep(-0.06, 0.06, sunDot);');
        expect(fs_).toContain('litCloud = mix(c.rgb * vec3(0.10, 0.14, 0.22), c.rgb * uCapturedCloud, lightTw);');
        // the opacity: the cloud image itself on the VIIRS day side (a reflectance), uOpacity at night; the switch respected
        expect(fs_).toContain('float opacityTw = uOpacity;');
        expect(fs_).toContain('opacityTw = mix(uOpacity, step(0.001, uOpacity), lightTw);');
        expect(fs_).toContain('gl_FragColor = vec4(litCloud, c.a * opacityTw * mix(uCloudNight, 1.0, lightTw) * (1.0 - observed));');
        // the twilight tint and the dayMask lighting are computed before, untouched (Blue Marble mode)
        expect(fs_.indexOf('litCloud = mix(litCloud, litCloud * vec3(1.20, 0.84, 0.58), twilight * uCloudTwilight);'))
            .toBeLessThan(fs_.indexOf('float lightTw = dayMask;'));
    });
    it('the opacity model: day side of VIIRS mode = the image, night side = uOpacity, off stays off; Blue Marble mode = uOpacity', () => {
        const opacity = (observedOn, uOpacity, light) => (observedOn ? uOpacity + ((uOpacity > 0.001 ? 1 : 0) - uOpacity) * light : uOpacity);
        expect(opacity(true, 0.5, 1)).toBe(1);
        expect(opacity(true, 0.5, 0)).toBe(0.5);
        expect(opacity(true, 0, 1)).toBe(0); // the static clouds switched off (daily clouds, visual lock)
        expect(opacity(false, 0.5, 1)).toBe(0.5);
    });
    it('the colour follows the exposure of the renderer that draws (page or export), recomputed only when it changes', () => {
        const setup = read('src/earth/cloud-setup.js');
        expect(setup).toContain("import { capturedCloudRadiance } from './captured-light.js';");
        expect(setup).toContain('clouds.onBeforeRender = (drawingRenderer) => {');
        expect(setup).toContain('cloudMat.uniforms.uCapturedCloud.value.fromArray(capturedCloudRadiance(exposure));');
    });
});

describe('LOT 82: what the page says', () => {
    it('the status line', () => {
        expect(viirsSurfaceStatus({ kind: 'ready', date: '2026-12-08', coverage: 0.919, resolution: '4096x2048' }).message)
            .toMatch(/; not covered 8\.1% of the globe; gap: Blue Marble surface and static clouds, reflectance convention as VIIRS, dimmed and hatched \(interpretive\)$/);
    });
    it('the source registry', () => {
        const registry = read('src/config/source-registry.js');
        expect(registry).toContain('gap: Blue Marble surface and static clouds, reflectance convention as VIIRS, dimmed and hatched (interpretive) on the day side, under the normal night on the night side');
        expect(registry).toContain('lighting as captured on the whole day side, observed or gap');
    });
});
