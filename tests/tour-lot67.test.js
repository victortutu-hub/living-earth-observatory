// LOT 67: the Moon module of the tour - ephemeris, camera, data, the new beats, and the simulated time (never a final file).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as A from '../lib/astronomy-engine@2.1.19/esm/astronomy.js';
import { createManualClock } from '../dev/tour/audio-clock.js';
import { composeCaption, creditLines } from '../dev/tour/captions.js';
import { DEV_MODULE_SOURCES, DEV_SOURCES } from '../dev/tour/dev-sources.js';
import { createDirector, TOUR_TIMING } from '../dev/tour/director.js';
import { exportName } from '../dev/tour/export-clip.mjs';
import { buildFrameState } from '../dev/tour/frame-state.js';
import { MOON_TIMELINE, moonPose, terminatorPosition, TERMINATOR_CAMERA } from '../dev/tour/moon/moon-camera.js';
import { KM_PER_EARTH_UNIT, MOON_RADIUS_KM, moonSite, moonState } from '../dev/tour/moon/moon-ephemeris.js';
import { decodeRelief } from '../dev/tour/moon/relief-codec.js';
import * as V from '../dev/tour/moon/vec.js';
import { clipName } from '../dev/tour/recorder.js';
import { placeholdersIn, validateScenario } from '../dev/tour/scenario.js';
import { exportPolicy, markerBytes, simulatedTime, SIMULATED_LABEL } from '../dev/tour/simulated-time.js';
import { ISOLATION } from '../dev/tour/tour-origins.js';
import { tourPreset } from '../dev/tour/tour-presets.js';
import { terminatorAtEquator } from '../dev/tour/adapters/earth-tour-helpers.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => fs.readFileSync(path.join(ROOT, p));
const json = (p) => JSON.parse(read(p).toString());
const SCENARIO = json('dev/tour/scenario.json');
const LOT66 = json('tests/fixtures/tour-scenario-lot66.json');
const clone = (v) => JSON.parse(JSON.stringify(v));
const AT = new Date('2027-01-02T15:00:00Z');
const state = moonState(A, AT);
const site = moonSite(state);
const ndc = (pose, point, aspect) => {
  const [x, y, z, w] = pose.quaternion; const v = V.rotate([-x, -y, -z, w], V.add(point, pose.position, -1)); const f = 1 / Math.tan((pose.fov * V.DEG) / 2);
  return [(v[0] * f) / aspect / -v[2], (v[1] * f) / -v[2], v[2]];
};

describe('LOT 67: positions and phases, real km', () => {
  it('2027-01-02 15:00 UTC: Sun, Earth, phase and distance from Astronomy Engine', () => {
    expect(site.sun.alt).toBeCloseTo(20.59, 1); expect(site.sun.az).toBeCloseTo(290.1, 1);
    expect(site.earth.alt).toBeCloseTo(14.85, 1); expect(site.earth.az).toBeCloseTo(64.3, 1);
    expect(site.earthDiameterDeg).toBeCloseTo(1.834, 2); // real angular size
    // The Earth's and the Moon's phases add up (seen from each other), within the parallax of the site.
    expect(site.earthLit + A.Illumination(A.Body.Moon, A.MakeTime(AT)).phase_fraction).toBeCloseTo(1, 1);
    const m = A.GeoMoon(A.MakeTime(AT));
    expect(V.length(state.moonKm)).toBeCloseTo(Math.hypot(m.x, m.y, m.z) * 149597870.7, 3);
  });

  it('the orientation agrees with Astronomy Engine libration (sub-Earth point)', () => {
    const d = V.unit(state.toBody(V.scale(state.moonKm, -1)));
    const lib = A.Libration(A.MakeTime(AT));
    expect(Math.asin(d[2]) / V.DEG).toBeCloseTo(lib.elat, 0); expect(Math.atan2(d[1], d[0]) / V.DEG).toBeCloseTo(lib.elon, 0);
  });
});

describe('LOT 67: the camera', () => {
  it('the opening: the whole crater in the frame, never closer than 140 m per screen pixel (16:9, 1080 lines)', () => {
    const r = 106 / MOON_RADIUS_KM;
    const wrong = []; // LOT 94: every point checked, one expect (5,000 expect calls with a message cost seconds on a busy machine)
    for (let T = 0; T <= MOON_TIMELINE.flightAt + 1e-9; T += 0.1) {
      for (const portrait of [false, true]) {
        const pose = moonPose(state, T, portrait);
        for (let a = 0; a < 360; a += 15) {
          const d = V.add(V.scale(site.up, Math.cos(r)), V.add(V.scale(site.east, Math.sin(a * V.DEG)), site.north, Math.cos(a * V.DEG)), Math.sin(r));
          const p = V.add(state.moonKm, state.fromBody(V.scale(d, MOON_RADIUS_KM)));
          const n = ndc(pose, p, portrait ? 9 / 16 : 16 / 9);
          const edge = Math.max(Math.abs(n[0]), Math.abs(n[1]));
          const mPerPx = (V.length(V.add(p, pose.position, -1)) * 1000 * 2 * Math.tan((pose.fov * V.DEG) / 2)) / (portrait ? 1920 : 1080);
          if (!(edge < 0.95 && mPerPx > 140)) wrong.push({ T, portrait, a, edge, mPerPx });
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it('the Earth enters and stays in the frame; the camera stays above the ground', () => {
    expect(ndc(moonPose(state, 1), [0, 0, 0], 16 / 9)[1]).toBeGreaterThan(1);
    for (let T = 4; T <= MOON_TIMELINE.end; T += 0.05) { const n = ndc(moonPose(state, T), [0, 0, 0], 16 / 9); expect(Math.abs(n[0]), `${T}`).toBeLessThan(1); expect(Math.abs(n[1]), `${T}`).toBeLessThan(1); expect(n[2]).toBeLessThan(0); }
    for (let T = 0; T <= MOON_TIMELINE.end; T += 0.05) expect(V.length(V.add(moonPose(state, T).position, state.moonKm, -1))).toBeGreaterThan(MOON_RADIUS_KM + 50);
  });

  it('the last frame is the terminator camera of Living Earth: position, target, up, field of view, hour', () => {
    const disc = /DISC_VIEW = Object\.freeze\(\{ lat: ([\d.]+), distance: ([\d.]+) \}\)/.exec(read('dev/tour/adapters/earth-tour-adapter.js').toString());
    expect(TERMINATOR_CAMERA).toEqual({ lat: Number(disc[1]), distanceUnits: Number(disc[2]), fov: 45 });
    expect(read('src/earth/scene-runtime.js').toString()).toMatch(/PerspectiveCamera\(\s*45,/);
    const end = moonPose(state, MOON_TIMELINE.end);
    const { dawnLon } = terminatorAtEquator(state.subsolar);
    const geo = (lon, lat) => { const c = Math.cos(lat * V.DEG); return [c * Math.cos(lon * V.DEG), Math.sin(lat * V.DEG), -c * Math.sin(lon * V.DEG)]; };
    const want = V.scale(geo(dawnLon, 12), 6.6 * KM_PER_EARTH_UNIT);
    expect(V.length(V.add(end.position, want, -1))).toBeLessThan(1e-6);
    expect(end.position).toEqual(terminatorPosition(state));
    expect(end.fov).toBeCloseTo(45, 12);
    expect(V.dot(V.rotate(end.quaternion, [0, 0, -1]), V.unit(V.scale(end.position, -1)))).toBeCloseTo(1, 12);
    expect(V.dot(V.rotate(end.quaternion, [1, 0, 0]), [0, 1, 0])).toBeCloseTo(0, 12);
    expect(V.rotate(end.quaternion, [0, 1, 0])[1]).toBeGreaterThan(0);
  });

  it('the path is continuous at the cut', () => {
    const a = moonPose(state, MOON_TIMELINE.flightAt); const b = moonPose(state, MOON_TIMELINE.flightAt + 1e-6);
    expect(V.length(V.add(a.position, b.position, -1))).toBeLessThan(1); expect(Math.abs(V.dot([...a.quaternion].slice(0, 3), [...b.quaternion].slice(0, 3)) + a.quaternion[3] * b.quaternion[3])).toBeCloseTo(1, 6);
  });
});

describe('LOT 67: data', () => {
  it('the region relief matches its record; the grey Moon is fitted on the patch, the colour map of the Kit is not shown', () => {
    const r = json('dev/tour/assets/moon/region.json'); const b = read(`dev/tour/assets/moon/${r.relief.file}`);
    expect(crypto.createHash('sha256').update(b).digest('hex')).toBe(r.relief.sha256);
    expect(decodeRelief(zlib.inflateSync(b), r.relief.width, r.relief.height)).toHaveLength(r.relief.width * r.relief.height);
    expect(r.tone.samples).toBeGreaterThan(10000); expect(r.tone.r).toBeGreaterThan(0.95);
    expect(r.tone.sourceSha256).toBe(crypto.createHash('sha256').update(read(r.tone.source)).digest('hex'));
    expect(read('dev/tour/moon/moon-shaders.js').toString()).toContain('dot(kit, vec3(0.2126, 0.7152, 0.0722))');
  });

  it('no external URL in the module; nothing in src/, the pages or sw.js refers to it', () => {
    for (const f of fs.readdirSync(path.join(ROOT, 'dev/tour/moon'))) expect(read(`dev/tour/moon/${f}`).toString(), f).not.toMatch(/https?:\/\//);
    expect(read('dev/tour/moon.html').toString()).not.toMatch(/https?:\/\//);
    for (const f of ['index.html', 'sw.js', 'earth-eonet-relief.html']) expect(read(f).toString()).not.toMatch(/moon-tour|dev\/tour\/moon/);
  });

  it('the frame state lists the declared sources with their provenance', () => {
    const f = buildFrameState({ observatory: 'moon' });
    expect(f.sources.map((s) => s.id)).toEqual([...DEV_MODULE_SOURCES.moon]);
    for (const s of f.sources) { expect(s.title, s.id).toBeTruthy(); expect(s.provenanceLabel, s.id).toBeTruthy(); }
    expect(DEV_SOURCES.moonKitGrey.provenance).toBe('interpretive');
  });
});

describe('LOT 67: the beats', () => {
  it('0-5.10 and 5.10-8.95 the Moon, the terminator 8.95-16; nothing changes from 16 s', () => {
    expect(validateScenario(SCENARIO)).toEqual([]);
    expect(SCENARIO.beats.slice(0, 3).map((b) => [b.t0, b.t1, b.module, b.preset, b.transition])).toEqual([[0, 5.1, 'moon', 'schickard', 'none'], [5.1, 8.95, 'moon', 'flight', 'move'], [8.95, 16, 'living-earth', 'terminator', 'crossfade']]);
    expect([SCENARIO.beats[0].t1, SCENARIO.beats[1].t1]).toEqual([MOON_TIMELINE.flightAt, MOON_TIMELINE.end]);
    // LOT 71 (intentional): Everest (caption, sources, still) and the start of p53 (preroll); the cuts and all else are the same.
    // LOT 73 (intentional): Everest prepared before the music (preroll instead of leadSec 13).
    // LOT 74 (intentional): one typed line per shot (the former line is caption.detail), the constellation and end cards become the roll.
    // LOT 76 (intentional): the descent cites ETOPO 2022, the relief on screen beyond distance 4.6 (Terrarium near the globe).
    // LOT 77 (intentional): the EONET shot opens behind a dip (the event in the central third), no longer a move from the terminator.
    const same = (s) => s.beats.filter((b) => b.t0 >= 16 && b.t0 < 48).map((b) => ({ t0: b.t0, t1: b.t1, module: b.module, preset: b.preset, transition: b.t0 === 16 ? null : b.transition, ...([24, 32].includes(b.t0) ? {} : { sources: b.sources, en: b.caption.detail ?? b.caption.en }) }));
    expect(same(SCENARIO)).toEqual(same(LOT66));
    for (const k of ['audio', 'formats']) expect(SCENARIO[k]).toEqual(LOT66[k]);
    expect(SCENARIO.credits.score).toBe(LOT66.credits.score);
    for (const p of ['schickard', 'flight']) expect(tourPreset('moon', p)).not.toBe(null);
  });

  it('rows and match are validated', () => {
    const bad = (fn) => { const s = clone(SCENARIO); fn(s); return validateScenario(s).join('; '); };
    expect(bad((s) => { s.beats[0].caption.rows.push('An amazing view'); })).toMatch(/forbidden word "amazing"/);
    expect(bad((s) => { s.beats[0].caption.rows.push('{mood}'); })).toMatch(/unknown placeholder/);
    expect(bad((s) => { s.beats[2].caption.en = '{sunAlt}'; })).toMatch(/not available for living-earth/);
    expect(bad((s) => { s.beats[3].match = true; })).toMatch(/match is true, on a crossfade/);
    expect(bad((s) => { s.beats.at(-1).caption.rows = ['x']; })).toMatch(/caption\.rows/);
  });

  it('the captions from the frame state', () => {
    const frame = { observatory: 'moon', scene: { sceneTime: AT.toISOString(), site: { sunAlt: site.sun.alt, earthLit: site.earthLit } }, sources: [] };
    const c = composeCaption({ beat: SCENARIO.beats[0], frame, recordedAt: AT });
    expect(c.detail).toBe('Schickard, Moon · 2027-01-02 · 15:00 UTC · Sun 20.6°'); // LOT 74: the former line, now in the roll
    expect(c.line).toBe('SCHICKARD, MOON · 2027-01-02 · 15:00 UTC · fallback'); // its sources report no status here
    expect(c.sources.map((s) => s.text).slice(0, 3)).toEqual(['LRO WAC 643 nm normalized mosaic · Observed composite', 'SLDEM2015 · Reconstructed · lighting computed', 'Earth: 77 % lit · position and phase computed']);
    expect(composeCaption({ beat: SCENARIO.beats[1], frame, recordedAt: AT }).detail).toBe('Camera flight, time compressed · positions and phases at 2027-01-02 · 15:00 UTC');
    expect(composeCaption({ beat: SCENARIO.beats[1], frame, recordedAt: AT }).line).toBe('CAMERA FLIGHT · time compressed');
    const credits = creditLines({ shown: [{ beat: SCENARIO.beats[0], frame: null }], score: 'x', recordedAt: AT }).join(' ');
    for (const id of ['moonWacEmp643', 'moonSldem2015']) { expect(credits).toContain(DEV_SOURCES[id].title); expect(credits).toContain(DEV_SOURCES[id].credit); }
  });

  it('the Moon and the Earth are prepared before the music; the match crossfade keeps the old view whole', async () => {
    const clock = { ...createManualClock({ durationSec: 55.833 }) }; const calls = [];
    const slots = { create: (module) => ({ module, start: async () => { calls.push(`start ${module}`); }, goTo: async (p) => { calls.push(`goTo ${p}`); return { ok: true, frame: { observatory: module, scene: {}, sources: [] } }; }, frameState: async () => null, cue: async () => {}, setVisible: (o, s) => calls.push(`visible ${module} ${o} ${s}`), retire: () => calls.push(`retire ${module}`), destroy: async () => { calls.push(`destroy ${module}`); } }) };
    const d = createDirector({ scenario: SCENARIO, clock, slots, ui: { setCaption() {}, showCard() {}, hideCard() {}, cardShown: () => false } });
    await d.preroll();
    for (const c of ['start moon', 'goTo schickard', 'start living-earth', 'goTo terminator']) expect(calls).toContain(c);
    await clock.start(); d.start();
    for (let t = 0.05; t < 11.2; t += 0.05) { clock.set(t); d.tick(); for (let i = 0; i < 12; i++) await Promise.resolve(); }
    expect(calls).toContain(`visible living-earth 1 ${TOUR_TIMING.matchSec}`);
    expect(calls.filter((c) => c.startsWith('visible moon 0'))).toEqual([]);
    // LOT 73 (intentional): the Moon is retired (not drawn), not destroyed, until the release; all four modules are mounted
    expect(calls).toContain('retire moon'); expect(calls).not.toContain('destroy moon');
    expect(d.report().maxLiveSlots).toBe(4); expect(d.report().missedBeats).toEqual([]);
  });

  it('the Moon loads from the other origin', () => { expect(ISOLATION.alternate).toContain('moon'); expect(ISOLATION.alternate).not.toContain('living-earth'); });
});

describe('LOT 67: simulated time', () => {
  it('parsed strictly', () => {
    expect(simulatedTime('')).toBe(null);
    expect(simulatedTime('?at=2027-01-02T15:00Z').getTime()).toBe(AT.getTime());
    for (const t of ['2027-01-02', '2027-13-02T15:00Z', '2027-02-30T15:00Z', 'now', '']) expect(() => simulatedTime(`?at=${t}`)).toThrow(/expected/);
  });

  it('every caption, the cards and the credits say it; without it nothing changes', () => {
    for (const beat of SCENARIO.beats) {
      const frame = beat.module.startsWith('card:') ? null : { observatory: beat.module, scene: {}, sources: [] };
      expect(composeCaption({ beat, frame, recordedAt: AT, simulatedAt: AT }).line.startsWith(`${SIMULATED_LABEL} · `)).toBe(true);
      expect(composeCaption({ beat, frame, recordedAt: AT }).line).not.toContain(SIMULATED_LABEL);
      expect(placeholdersIn(beat.caption.en).length).toBeGreaterThanOrEqual(0);
    }
    expect(creditLines({ shown: [], score: 'x', recordedAt: AT, simulatedAt: AT })[0]).toContain(SIMULATED_LABEL);
    expect(read('dev/tour/stage-ui.js').toString()).toContain("badge.className = 'tour-simulated'"); // on every frame
    expect(read('dev/tour/tour.html').toString()).toContain('createStageUi({ root: stage, simulatedAt })');
  });

  it('file names and the marker', () => {
    expect(clipName('16x9', AT, 'webm', AT)).toBe('luminomorphism-tour-16x9-20270102-1500Z-simulated.webm');
    expect(clipName('16x9', AT)).toBe('luminomorphism-tour-16x9-20270102-1500Z.webm');
    const tail = markerBytes(AT);
    expect(exportPolicy('a-simulated.webm', tail)).toEqual({ simulated: true });
    expect(exportPolicy('a.webm', new Uint8Array(8))).toEqual({ simulated: false });
    for (const n of ['a.webm', 'a.mp4', 'simulated.x.webm', 'asimulated.webm']) expect(() => exportPolicy(n, tail)).toThrow(/simulated time/);
    expect(exportName('x/clip-simulated.webm', tail)).toBe('clip-30cfr-simulated.mp4');
    expect(exportName('x/clip.webm', new Uint8Array(0))).toBe('clip-30cfr.mp4');
  });

  it('the export command refuses a renamed simulated recording and writes nothing', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lot67-'));
    try {
      const f = path.join(dir, 'final.webm'); fs.writeFileSync(f, Buffer.concat([Buffer.alloc(5000), Buffer.from(markerBytes(AT))]));
      const r = spawnSync(process.execPath, [path.join(ROOT, 'dev/tour/export-clip.mjs'), f, '--out', path.join(dir, 'out')], { encoding: 'utf8' });
      expect(r.status).not.toBe(0); expect(r.stderr).toMatch(/made with simulated time/);
      expect(fs.existsSync(path.join(dir, 'out'))).toBe(false);
    } finally { fs.rmSync(dir, { recursive: true }); }
  });
});
