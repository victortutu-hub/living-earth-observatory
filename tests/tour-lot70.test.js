// LOT 70: the real sky in the Moon scene and in the flight: the one of Living Earth, at one brightness, one orientation, one size.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as A from '../lib/astronomy-engine@2.1.19/esm/astronomy.js';
import { composeCaption, creditLines } from '../dev/tour/captions.js';
import { DEV_MODULE_SOURCES } from '../dev/tour/dev-sources.js';
import { moonState } from '../dev/tour/moon/moon-ephemeris.js';
import { apply, skyToEarthScene } from '../src/core/sky/sky-frame.js';
import * as V from '../dev/tour/moon/vec.js';

const read = (f) => fs.readFileSync(fileURLToPath(new URL(`../${f}`, import.meta.url)), 'utf8');
const scene = read('dev/tour/moon/moon-scene.js');
const scenario = JSON.parse(read('dev/tour/scenario.json'));
const sky = { id: 'realSky', title: 'Real sky (Milky Way + stars)', provenance: 'observed', provenanceLabel: 'Observed', status: { value: 'MAP + STARS', state: 'ready', updated: '2027-01-02T15:00:00.000Z' } };

describe('LOT 70: the sky', () => {
  it('is the sky of Living Earth (createRealSky), nothing of its own', () => {
    expect(scene).toMatch(/import \{ createRealSky \} from '..\/..\/..\/src\/earth\/real-sky\.js'/);
    expect(scene).toMatch(/own\(createRealSky\(\{ THREE, scene: earthScene/);
    expect(scene).not.toMatch(/SKY_STAR_|milkyway|hyg-v44/);
  });

  it('the sky matrix and the axes of the Moon scene agree: the Sun and the Moon among the stars (0.02 degrees)', () => {
    for (const iso of ['2027-01-02T15:00:00Z', '2026-12-03T10:00:00Z']) {
      const date = new Date(iso); const state = moonState(A, date); const { matrix } = skyToEarthScene({ date, Astronomy: A });
      for (const [vector, km] of [[A.GeoMoon(A.MakeTime(date)), state.moonKm], [A.GeoVector(A.Body.Sun, A.MakeTime(date), true), state.sunKm]]) {
        const angle = Math.acos(Math.min(1, V.dot(V.unit(apply(matrix, [vector.x, vector.y, vector.z])), V.unit(km)))) / V.DEG;
        expect(angle).toBeLessThan(0.02);
      }
    }
  });

  it('is divided by the exposure of the frame, so its brightness on screen does not change', () => {
    expect(scene).toMatch(/skyExposure = exposure; skyScale\.value = \(skySceneScale \* SKY_GAIN\) \/ exposure;/);
    expect(scene).toMatch(/uFluxToPixels\.value \*= SKY_GAIN \/ skyExposure/);
  });

  it('has the bloom of Living Earth, drawn before the Moon', () => {
    expect(read('src/earth/scene-runtime.js')).toMatch(/0\.24, \/\/ strength[^]*0\.40, \/\/ radius[^]*0\.55 {2}\/\/ threshold/);
    expect(scene).toMatch(/strength: 0\.24, radius: 0\.4, threshold: 0\.55/);
    expect(scene.indexOf('bloom.render(renderer')).toBeLessThan(scene.indexOf('renderer.render(moonScene, camera)'));
  });

  it('is drawn behind the Earth, and before the Moon is drawn over it', () => {
    expect(scene.indexOf('renderer.render(earthScene, camera)')).toBeLessThan(scene.indexOf('renderer.render(moonScene, camera)'));
    expect(read('src/core/sky/sky-layer.js')).toMatch(/depthWrite: false, depthTest: true, blending: THREE\.AdditiveBlending/);
  });
});

describe('LOT 70: the caption and the credits', () => {
  const frame = (s) => ({ observatory: 'moon', scene: {}, sources: s ? [s] : [] });
  const rows = (beat, s) => composeCaption({ beat, frame: frame(s), recordedAt: new Date(0), observatories: [] }).sources.map((x) => x.text);
  it('both Moon beats show the row of Living Earth, with its real status', () => {
    expect(DEV_MODULE_SOURCES.moon).toContain('realSky');
    const earth = composeCaption({ beat: { caption: { en: '' }, sources: ['realSky'] }, frame: frame(sky), recordedAt: new Date(0), observatories: [] }).sources[0].text;
    expect(earth).toBe('Real sky (Milky Way + stars) · Observed · bundled sky map and star catalogue');
    for (const beat of scenario.beats.slice(0, 2)) {
      expect(beat.sources).toContain('realSky'); expect(rows(beat, sky)).toContain(earth);
      expect(rows(beat, { ...sky, status: { ...sky.status, value: 'UNAVAILABLE', state: 'offline', reason: 'sky-unavailable' } }).join()).not.toContain('bundled sky map');
      expect(rows(beat, null).join()).toContain('status not reported');
    }
  });
  it('one time in the credits', () => {
    const shown = scenario.beats.slice(0, 3).map((beat) => ({ beat, frame: frame(sky) }));
    const line = creditLines({ shown, score: '', recordedAt: new Date(0) }).find((l) => l.startsWith('Sources:'));
    expect(line.split('Real sky').length - 1).toBe(1);
  });
});

describe('LOT 70: the cut at 16 s', () => {
  it('the programs of the event marks are drawn and kept before the cut', () => {
    const earth = read('dev/tour/adapters/earth-tour-adapter.js');
    expect(earth).toMatch(/await warmMarks\(signal\);\n\s+const base = await prepare\(\{ time: runTime \}/);
    expect(earth).toMatch(/for \(const m of warmMaterials\.splice\(0\)\) m\.dispose\(\)/);
  });
});
