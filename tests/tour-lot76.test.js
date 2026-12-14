// LOT 76: what the real rehearsal r1 (2026-12-05 08:31 UTC) showed - the Himalaya descent captioned "fallback" while the page drew
// ETOPO 2022 as designed (Terrarium is off beyond distance 4.6), a tropical cyclone on the night side - and the credits checked on
// the exported MP4 (raw contrast, encoder dashes on the 16 px grid).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import * as A from '../lib/astronomy-engine@2.1.19/esm/astronomy.js';
import { citedSources, composeCaption, offByDesign, primaryOnScreen } from '../dev/tour/captions.js';
import { validateScenario } from '../dev/tour/scenario.js';
import { eonetDaylightRow, framesOfShot, primaryProblem, runPreflight } from '../dev/tour/preflight.js';
import { chooseEonetEvent, EONET_DAYLIGHT, eventDaylight, sunAltitudeDeg, terrainStatus } from '../dev/tour/adapters/earth-tour-helpers.js';
import { CLIP_CHECK, cityBlock, contrastLines, dashesIn, rollSpan } from '../dev/tour/clip-check.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => fs.readFileSync(path.join(ROOT, p)).toString();
const SCENARIO = JSON.parse(read('dev/tour/scenario.json'));
const clone = (x) => JSON.parse(JSON.stringify(x));
const DESCENT = SCENARIO.beats.find((b) => b.preset === 'himalaya-descent');
const AT = new Date('2026-12-05T08:31:31Z');

/** LOT 94: runs `fn` on a controlled clock (setTimeout and performance.now, the two the pre-flight reads), 1 ms at a time, so the
 *  frames sampled do not depend on how busy the machine is. Fails if it is not done within `limitMs` of that clock. */
async function onFakeClock(fn, limitMs = 10000) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  try {
    let settled = false;
    const result = fn().finally(() => { settled = true; });
    result.catch(() => {}); // reported by the await below
    let ms = 0;
    for (; !settled && ms < limitMs; ms++) await vi.advanceTimersByTimeAsync(1);
    if (!settled) throw new Error(`not done within ${limitMs} ms of the controlled clock`);
    return await result;
  } finally { vi.useRealTimers(); }
}

const earthFrame = (status) => ({
  observatory: 'living-earth', scene: { sceneTime: '2026-12-05T08:32:00Z', runtime: { pending: status.pending || [] } },
  sources: [
    { id: 'gibs', provenance: 'observed', provenanceLabel: 'Observed', status: { state: 'ready', value: 'Blue Marble static reference' } },
    { id: 'terrariumTiles', provenance: 'reconstructed', provenanceLabel: 'Reconstructed', status: status.terrarium },
    ...(status.etopo === undefined ? [] : [{ id: 'etopo', provenance: 'reconstructed', provenanceLabel: 'Reconstructed', status: status.etopo }]),
  ],
});
const FAR = terrainStatus({ state: 'off' }); // beyond distance 4.6
const NEAR = terrainStatus({ state: 'active', level: 6, resident: 68, wanted: 68 });
const ETOPO = { value: 'LOCAL ASSET', state: 'declared', updated: null }; // the registry's declared status of the bundled asset

describe('LOT 76: the descent is "reconstructed" all along (ETOPO 2022, then Terrarium near the globe)', () => {
  it('r1 26.7 s: Terrarium off by design, ETOPO on screen - not "fallback"', () => {
    expect(DESCENT.caption.primary).toEqual(['terrariumTiles', 'etopo']);
    expect(DESCENT.sources).toContain('etopo');
    const line = (f) => composeCaption({ beat: DESCENT, frame: f, recordedAt: AT }).text;
    expect(offByDesign({ status: FAR })).toBe(true);
    expect(line(earthFrame({ terrarium: FAR, etopo: ETOPO }))).toBe('HIMALAYA · 2026-12-05 · 08:32 UTC · reconstructed');
    expect(line(earthFrame({ terrarium: NEAR, etopo: ETOPO }))).toBe('HIMALAYA · 2026-12-05 · 08:32 UTC · reconstructed');
  });
  it('still "fallback" when no relief layer is on screen and available', () => {
    const line = (f) => composeCaption({ beat: DESCENT, frame: f, recordedAt: AT }).text;
    expect(line(earthFrame({ terrarium: FAR, etopo: ETOPO, pending: ['relief'] }))).toMatch(/ · fallback$/); // ETOPO still loading
    expect(line(earthFrame({ terrarium: terrainStatus({ state: 'unavailable' }), etopo: { state: 'fallback', value: 'FALLBACK' } }))).toMatch(/ · fallback$/);
    expect(line(earthFrame({ terrarium: FAR }))).toMatch(/ · fallback$/); // ETOPO not reported
    expect(primaryOnScreen('terrariumTiles', earthFrame({ terrarium: FAR, etopo: ETOPO }))).toBe(false); // a single layer, off: not on screen
  });
  it('the credits: a layer off at one distance is not marked "not fully available"', () => {
    const seen = citedSources([{ beat: DESCENT, frame: earthFrame({ terrarium: FAR, etopo: ETOPO }) }, { beat: DESCENT, frame: earthFrame({ terrarium: NEAR, etopo: ETOPO }) }]);
    expect(seen.get('terrariumTiles').degraded).toBe(false);
    expect(seen.get('etopo').degraded).toBe(false);
  });
  it('the validator: the layers that take turns are cited and share one provenance', () => {
    const bad = (fn) => { const s = clone(SCENARIO); fn(s.beats.find((b) => b.preset === 'himalaya-descent')); return validateScenario(s).join('; '); };
    expect(validateScenario(SCENARIO)).toEqual([]);
    expect(bad((b) => { b.caption.primary = ['terrariumTiles', 'gibs']; })).toMatch(/share one provenance/);
    expect(bad((b) => { b.caption.primary = ['terrariumTiles', 'eonet']; })).toMatch(/caption.primary must be a source the beat cites/);
    expect(bad((b) => { b.caption.primary = []; })).toMatch(/caption.primary/);
  });
});

describe('LOT 76: the pre-flight reads the caption main layer over the whole preset', () => {
  const ready = (module, extra = []) => ({
    observatory: module,
    scene: { eonet: { chosen: { id: 'E', title: 'Wildfire', sunAltDeg: 40, sunAltAheadDeg: 44, lit: true }, candidates: 9, inDaylight: 4 }, satellite: { status: 'ready', shown: true }, image: { res: 10 }, overviewIdle: true, regional: { state: 'active' }, terrain: { state: 'active' }, runtime: { pending: [] } },
    sources: [...new Set(SCENARIO.beats.flatMap((b) => b.sources))].filter((id) => !extra.some((x) => x.id === id)).map((id) => ({ id, status: { state: 'ready', value: 'ready' } })).concat(extra),
  });
  it('a descent whose relief is not on screen in some frames: named, not ready (no recording)', async () => {
    let n = 0;
    const slots = { create: (module) => ({
      start: async () => {},
      goTo: async (preset) => { if (preset === 'himalaya-descent') { n = 0; await new Promise((r) => setTimeout(r, 60)); } return { ok: true, frame: ready(module) }; },
      // the first frames of the descent: Terrarium off (far) and ETOPO failed
      frameState: async () => (module === 'living-earth' && n++ < 2 ? ready(module, [{ id: 'terrariumTiles', status: FAR }, { id: 'etopo', status: { state: 'fallback', value: 'FALLBACK', reason: 'relief-unavailable' } }]) : ready(module)),
      destroy: async () => {},
    }) };
    const r = await onFakeClock(() => runPreflight({ scenario: SCENARIO, slots, recordedAt: AT, limits: { eonetMs: 50, surfaceMs: 50, satelliteMs: 50, sampleMs: 10, shotScale: 0.005 } })); // 40 ms of each 8 s shot; the descent: 6 frames in its 60 ms + the last
    expect(r.ok).toBe(false);
    expect(r.missing.find((m) => m.includes('himalaya-descent'))).toMatch(/^living-earth caption main layer \(himalaya-descent\): "fallback" in 2 of 7 frames: terrariumTiles declared "not shown at this distance", etopo fallback "FALLBACK" \(relief-unavailable\)$/);
    expect(r.warm.filter((w) => w.what.startsWith('caption main layer')).map((w) => [w.what, w.ok])).toEqual(expect.arrayContaining([['caption main layer (terminator)', true], ['caption main layer (eonet-event)', true], ['caption main layer (himalaya-descent)', false]]));
  });
  it('the frames of a shot as on screen: a move from its cut (during the preset), a prepared shot from its ready; then its length', async () => {
    const slot = (log) => { let k = 0; return { frameState: async () => { log.push(k); return { k: k++ }; } }; };
    const preset = () => new Promise((r) => setTimeout(() => r({ ok: true }), 60));
    const move = await onFakeClock(() => framesOfShot(slot([]), preset(), { during: true, shotMs: 150, everyMs: 10 }));
    const prepared = await onFakeClock(() => framesOfShot(slot([]), preset(), { during: false, shotMs: 150, everyMs: 10 }));
    expect(move.frames[0].k).toBe(0); // the first frame of the move is checked (r1: "fallback" 1.5-3 s into the descent)
    expect(prepared.frames[0].k).toBeGreaterThan(0); // Everest loading before its ready is not on screen (preroll)
    expect(move.frames).toHaveLength(15); expect(prepared.frames).toHaveLength(15); // 150 ms, one every 10 ms
    expect(read('dev/tour/preflight.js')).toContain("during: ['move', 'dip'].includes(shot.transition)");
  });
  it('primaryProblem: null when one of the layers is on screen', () => {
    expect(primaryProblem(['terrariumTiles', 'etopo'], earthFrame({ terrarium: FAR, etopo: ETOPO }))).toBe(null);
    expect(primaryProblem(['terrariumTiles', 'etopo'], earthFrame({ terrarium: FAR, etopo: ETOPO, pending: ['relief'] }))).toBe('terrariumTiles declared "not shown at this distance", etopo loading');
  });
});

// The events of the test: one per kind, where such events are found.
const PLACES = {
  'wildfire, Amazon': [-60, -10], 'volcano, Villarrica (Chile)': [-71.9, -39.4], 'volcano, Popocatépetl': [-98.6, 19.0], 'severe storm, Caribbean': [-70, 15],
  'sea ice, iceberg off the Antarctic Peninsula': [-40, -70], 'wildfire, South Africa': [30, -25], 'volcano, Nyiragongo': [29.2, -1.5], 'volcano, Etna': [15.0, 37.7],
  'wildfire, California': [-120, 36], 'volcano, Iceland': [-22.5, 63.9], 'volcano, Merapi (Indonesia)': [110.4, -7.5], 'wildfire, New South Wales': [150, -33],
  'tropical cyclone, south Indian Ocean': [70, -15], 'sea ice, iceberg off East Antarctica': [100, -66],
};
const event = (title, i, cat) => ({ id: `E${i}`, title, cat, age: i, where: { lon: PLACES[title][0], lat: PLACES[title][1] } });
const utils = { eventLonLat: (e) => e.where, eventCategory: (e) => e.cat, eventSortAge: (e) => e.age, eventRecency: () => 0 };
const CAT = (t) => (t.startsWith('wildfire') ? 'wildfires' : t.startsWith('volcano') ? 'volcanoes' : t.startsWith('sea ice') ? 'seaLakeIce' : 'severeStorms');
const EVENTS = Object.keys(PLACES).map((t, i) => event(t, i, CAT(t)));
const JAN2 = new Date('2027-01-02T15:00:00Z');

describe('LOT 76: the EONET event in daylight (Sun >= 10° at the event, now and 35 min on; Astronomy Engine)', () => {
  it('2027-01-02 15:00 UTC: the Sun over 22.9° S, 44.0° W - the Americas, the Atlantic and Antarctica lit; Asia and Australia at night', () => {
    const eq = A.EquatorFromVector(A.RotateVector(A.Rotation_EQJ_EQD(JAN2), A.GeoVector(A.Body.Sun, JAN2, true)));
    const lon = (((eq.ra - A.SiderealTime(JAN2)) * 15 + 540) % 360) - 180;
    expect(eq.dec).toBeCloseTo(-22.9, 1); expect(lon).toBeCloseTo(-44.0, 0);
    const lit = EVENTS.filter((e) => eventDaylight(A, JAN2, e.where).lit).map((e) => e.title);
    expect(lit).toEqual(['wildfire, Amazon', 'volcano, Villarrica (Chile)', 'volcano, Popocatépetl', 'severe storm, Caribbean', 'sea ice, iceberg off the Antarctic Peninsula', 'wildfire, South Africa']);
    // Nyiragongo 16.1° now but 8.1° in 35 min (the Sun setting): not lit for the whole window
    expect(eventDaylight(A, JAN2, { lon: 29.2, lat: -1.5 })).toEqual({ sunAltDeg: 16.1, sunAltAheadDeg: 8.1, lit: false });
    expect(sunAltitudeDeg(A, JAN2, -60, -10)).toBeCloseTo(70.0, 0);
    expect(EONET_DAYLIGHT).toEqual({ minSunDeg: 10, aheadMin: 35 });
  });
  it('the choice: the editorial criteria among the events in daylight (r1 chose a cyclone on the night side)', () => {
    // the editorial order puts the night-side cyclone first (age 0); in daylight the first is the Amazon fire
    const events = [{ ...EVENTS[12], age: -1 }, ...EVENTS];
    const c = chooseEonetEvent({ events, utils, astronomy: A, at: JAN2 });
    expect(c.status).toBe('editorial-selection, in daylight');
    expect(c.chosen).toMatchObject({ title: 'wildfire, Amazon', lit: true });
    expect(c.inDaylight).toBe(6);
    expect(chooseEonetEvent({ events, utils }).chosen.title).toBe('tropical cyclone, south Indian Ocean'); // without the Sun: as before
  });
  it('none in daylight: the editorial choice said "night-side", and the pre-flight refuses it; a pin is kept (tests)', () => {
    const night = EVENTS.filter((e) => !eventDaylight(A, JAN2, e.where).lit);
    const c = chooseEonetEvent({ events: night, utils, astronomy: A, at: JAN2 });
    expect(c.status).toBe('night-side (no event in daylight)');
    expect(c.chosen.lit).toBe(false);
    expect(eonetDaylightRow(c)).toMatchObject({ what: 'EONET event in daylight', ok: false });
    expect(eonetDaylightRow(c).detail).toMatch(/^.+: Sun -?\d+(\.\d)?° now, -?\d+(\.\d)?° in 35 min \(at least 10°\); 0 of 8 events in daylight$/);
    const pinned = chooseEonetEvent({ events: EVENTS, pinnedId: 'E12', utils, astronomy: A, at: JAN2 });
    expect(pinned).toMatchObject({ status: 'pinned', chosen: { title: 'tropical cyclone, south Indian Ocean', lit: false } });
    expect(eonetDaylightRow(pinned)).toMatchObject({ ok: true });
    expect(eonetDaylightRow(pinned).detail).toMatch(/\(pinned\)$/);
  });
  it('a polygon event (coordinates are rings: NaN) is not located - q2: it threw in Observer on every frame', () => {
    const poly = { id: 'P', title: 'sea ice polygon', cat: 'seaLakeIce', age: -5, where: { lon: NaN, lat: NaN } };
    const c = chooseEonetEvent({ events: [poly, ...EVENTS], utils, astronomy: A, at: JAN2 });
    expect(c.chosen.title).toBe('wildfire, Amazon');
    expect(chooseEonetEvent({ events: [poly], utils, astronomy: A, at: JAN2 }).status).toBe('no-located-event');
    const pinned = chooseEonetEvent({ events: [poly, ...EVENTS], pinnedId: 'P', utils, astronomy: A, at: JAN2 }).chosen; // as before: NaN, the preset refuses it
    expect(pinned.id).toBe('P'); expect(Number.isFinite(pinned.lon)).toBe(false); expect(pinned.sunAltDeg).toBeUndefined();
  });
  it('the adapter waits for the Sun and shows the event at the real time', () => {
    const src = read('dev/tour/adapters/earth-tour-adapter.js');
    expect(src).toContain("import { loadAstronomyEngine } from '../../../src/earth/astronomy-runtime.js';");
    expect(src).toContain('chooseEonetEvent({ events: debugState.filtered, pinnedId, utils, astronomy, at: new Date() })');
  });
});

describe('LOT 76: the credits checked on the exported MP4', () => {
  it('a flat isolated mark is an encoder dash; a comma, a dot near a glyph or a mark at the edge are not', () => {
    const w = 120; const h = 60; const g = new Uint8Array(w * h).fill(16);
    const put = (x, y, ww, hh) => { for (let yy = y; yy < y + hh; yy++) for (let xx = x; xx < x + ww; xx++) g[yy * w + xx] = 235; };
    put(20, 20, 3, 1); // a dash (LOT 74b c5: 2x1 at x 488)
    put(60, 20, 2, 3); // a comma
    put(90, 20, 3, 1); put(96, 26, 8, 8); // a dash next to a glyph
    put(40, 1, 3, 1); // at the edge of the window
    expect(dashesIn(g, w, h)).toEqual([{ x: 21, y: 20, w: 3, h: 1 }]);
  });
  it('contrast: glyph cores against the brightest background away from the text (WCAG)', () => {
    const w = 200; const h = 100; const rgb = new Uint8Array(w * h * 3);
    const fill = (x, y, ww, hh, v) => { for (let yy = y; yy < y + hh; yy++) for (let xx = x; xx < x + ww; xx++) rgb.fill(v, 3 * (yy * w + xx), 3 * (yy * w + xx) + 3); };
    fill(0, 0, w, h, 40); // background, linear 0.021
    fill(40, 45, 120, 8, 255); // a line of text
    const [line, ...rest] = contrastLines(rgb, w, h);
    expect(rest).toEqual([]);
    expect(line.ratio).toBeCloseTo(1.05 / (0.0212 + 0.05), 1);
    fill(0, 0, w, 20, 110); fill(0, 80, w, 20, 110); // a brighter sky band far from the text does not count; one near it does
    expect(contrastLines(rgb, w, h)[0].ratio).toBeCloseTo(1.05 / (0.0212 + 0.05), 1);
    fill(0, 30, w, 6, 80); // a faint background (linear 0.08, under the 0.12 of a lit node) 9 px above the line: it counts
    expect(contrastLines(rgb, w, h)[0].ratio).toBeCloseTo(1.05 / (0.0802 + 0.05), 1);
  });
  it('city-block distance; the span checked (after the fade-in) and the limits', () => {
    const d = cityBlock(Uint8Array.from([0, 0, 0, 0, 1, 0, 0, 0, 0]), 3, 3);
    expect([...d]).toEqual([2, 1, 2, 1, 0, 1, 2, 1, 2]);
    expect(rollSpan(SCENARIO, '16x9')).toEqual({ t0: 50.1, t1: 48 + SCENARIO.beats.find((b) => b.roll).roll.sec['16x9'] });
    expect(CLIP_CHECK).toMatchObject({ minContrast: 4.5, maxDashes: 0 });
  });
  it('the export checks its MP4 and warns (the file kept, exit 0)', () => {
    const src = read('dev/tour/export-clip.mjs');
    expect(src).toContain('const check = await checkClip(output, { scenario, format, ...size });');
    expect(src).toContain('console.error(`WARNING (${path.basename(output)}): ${w}`);');
  });
});
