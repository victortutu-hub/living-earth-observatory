// LOT 71: Everest from above - the orbit, the routes and camps (OpenStreetMap, ODbL), the 10 m image, nothing starting or ending
// in the page during the beat.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { selectionCacheKey } from '../src/himalaya/sentinel-scene.js';
import { getTerrainPatch } from '../src/config/himalaya-terrain-patches.js';
import { EVEREST_ORBIT, keepOut, labelOpacity, layoutLabels, metresPerPixel, orbitView, placeKm, projectPoint, rotationDeg, SIDES, viewAxes } from '../dev/tour/adapters/everest-path.js';
import { densify, labelList, reliefKm, ROUTE_STYLE, ROUTES_FILE } from '../dev/tour/adapters/everest-routes.js';
import { createTourAdapter } from '../dev/tour/adapters/himalaya-tour-adapter.js';
import { routesStatus, selectionKey, sentinelStatus } from '../dev/tour/adapters/himalaya-tour-helpers.js';
import { createManualClock } from '../dev/tour/audio-clock.js';
import { composeCaption, creditLines } from '../dev/tour/captions.js';
import { createDirector, MAX_LIVE_SLOTS, PARK_SEC, TOUR_TIMING } from '../dev/tour/director.js';
import { buildFrameState } from '../dev/tour/frame-state.js';
import { validateScenario } from '../dev/tour/scenario.js';
import { tourRoutes } from '../dev/tour/slots.js';
import { cutNorth, joinWays, NORTH_EDGE_LAT } from '../dev/tour/tools/build-everest-routes.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIR = path.join(ROOT, 'dev/tour/assets/everest');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8'));
const asset = JSON.parse(fs.readFileSync(path.join(DIR, manifest.file), 'utf8'));
const SCENARIO = JSON.parse(read('dev/tour/scenario.json'));
const everest = SCENARIO.beats.find((b) => b.preset === 'everest-observed');
const FRAME = { width: 1920, height: 1080 };
const clone = (x) => JSON.parse(JSON.stringify(x));

describe('LOT 71: the routes file', () => {
  it('its sha256, its licence, the OSM ids and the extract are in the manifest', () => {
    const bytes = fs.readFileSync(path.join(DIR, manifest.file));
    const sha = crypto.createHash('sha256').update(bytes).digest('hex');
    expect(manifest.sha256).toBe(sha);
    expect(manifest.file).toContain(sha.slice(0, 10));
    expect(ROUTES_FILE).toBe(`../assets/everest/${manifest.file}`);
    expect(manifest.license).toMatch(/ODbL/);
    expect(read('dev/tour/assets/everest/LICENSE-ODbL.md')).toMatch(/Open Database License[\s\S]*OpenStreetMap contributors/);
    expect(manifest.routes.map((r) => r.relation.id)).toEqual([17822898, 17675930]);
    for (const r of manifest.routes) expect(r.ways.every((w) => Number.isInteger(w.id) && Number.isInteger(w.version))).toBe(true);
    expect(manifest.extract.extracted).toBe('2026-12-03 17:10 UTC');
    expect(manifest.extract.mirror).toMatch(/^https:\/\/maps\.mail\.ru\//);
  });

  it('both routes end at the summit, inside the relief; no camp north of it, no dot at the south base camp', () => {
    const meta = getTerrainPatch('everest');
    for (const r of asset.routes) {
      expect(Math.hypot((r.points.at(-1)[0] - 27.98806) * 110.8, (r.points.at(-1)[1] - 86.92521) * 98.3)).toBeLessThan(0.1);
      for (const [lat, lon] of r.points) {
        expect(lat).toBeLessThanOrEqual(NORTH_EDGE_LAT + 1e-6);
        expect(lon * 3600).toBeGreaterThan(meta.lonLeftArcsec);
        expect(lon * 3600).toBeLessThan(meta.lonLeftArcsec + meta.cols - 1);
      }
    }
    const labels = labelList(asset);
    expect(labels.find((l) => l.id === 'base')).toMatchObject({ text: 'Base Camp (start of the route, approximate)', dot: false });
    expect(labels.map((l) => l.text).join('|')).not.toMatch(/Intermediate|North Base|North · Base/);
    expect(labels.find((l) => l.id === 's4').text).toBe('Camp IV · South Col · 8,000 m');
    const ids = labels.map((l) => l.id);
    expect(ids.indexOf('s4')).toBeLessThan(ids.indexOf('n1')); // the South Col first
  });

  it('joinWays turns and joins; a larger gap is refused; cutNorth cuts on the edge', () => {
    const a = [[28, 86.9], [28.001, 86.9]]; const b = [[28.002, 86.9], [28.001, 86.9]];
    expect(joinWays([a, b])).toEqual([[28, 86.9], [28.001, 86.9], [28.002, 86.9]]);
    expect(() => joinWays([a, [[28.01, 86.9], [28.02, 86.9]]])).toThrow(/do not meet/);
    const cut = cutNorth([[28.09, 86.9], [28.07, 86.9], [28, 86.9]], 28.08);
    const edge = cut.reduce((m, p) => Math.max(m, p[0]), 0);
    expect(edge).toBeCloseTo(28.08, 6);
  });

  it('one colour for both routes', () => { expect(Object.keys(ROUTE_STYLE)).toEqual(['core', 'outline', 'dotPx']); });
});

describe('LOT 71: on the relief', () => {
  it('the height is that of the grid (the higher diagonal), null outside; the line has a vertex every 20 m', () => {
    const meta = { rows: 2, cols: 2, latTopArcsec: 100, lonLeftArcsec: 200 };
    const positions = [0, 1, 0, 0, 2, 0, 0, 3, 0, 0, 10, 0];
    expect(reliefKm(positions, meta, 100 / 3600, 200 / 3600)).toBeCloseTo(1);
    expect(reliefKm(positions, meta, 99 / 3600, 201 / 3600)).toBeCloseTo(10);
    expect(reliefKm(positions, meta, 99.5 / 3600, 200.5 / 3600)).toBeCloseTo(5.5); // diagonals 5.5 and 2.5
    expect(reliefKm(positions, meta, 98 / 3600, 200.5 / 3600)).toBe(null);
    for (const r of asset.routes) {
      const d = densify(r.points);
      for (let k = 1; k < d.length; k++) expect(Math.hypot((d[k][0] - d[k - 1][0]) * 110.85, (d[k][1] - d[k - 1][1]) * 98.3)).toBeLessThanOrEqual(0.0201);
    }
  });
});

describe('LOT 71: the orbit', () => {
  const views = Array.from({ length: 961 }, (_, k) => orbitView(k / 100));
  it('an arc of 110 degrees, 12 km high, from the south; at most 20 degrees per second, without jumps', () => {
    expect(EVEREST_ORBIT).toMatchObject({ heightKm: 12, arcDeg: 110, fromAzimuth: 180 });
    expect(EVEREST_ORBIT.spanSec).toBeCloseTo(everest.t1 - everest.t0 + TOUR_TIMING.crossfadeSec, 6);
    const rates = views.slice(1).map((v, k) => rotationDeg(views[k], v) * 100);
    expect(Math.max(...rates)).toBeLessThanOrEqual(20);
    expect(Math.min(...rates)).toBeGreaterThan(5);
    for (let k = 1; k < rates.length; k++) expect(Math.abs(rates[k] - rates[k - 1])).toBeLessThan(0.3);
    expect(orbitView(-1)).toEqual(orbitView(0)); expect(orbitView(99)).toEqual(orbitView(9.6));
  });
  it('looks down 50-60 degrees (no sky in the frame); about 4 to 7 m per pixel', () => {
    for (const v of views) {
      const pitch = (Math.asin(-viewAxes(v).d[1]) * 180) / Math.PI;
      expect(pitch).toBeGreaterThan(50); expect(pitch).toBeLessThan(60);
      const m = metresPerPixel(v, 1080);
      expect(m).toBeGreaterThan(3.5); expect(m).toBeLessThan(7);
    }
  });
  it('the summit stays in the frame', () => {
    const top = placeKm(0, 0, 8.75);
    for (const v of views) { const p = projectPoint(v, top, FRAME); expect(p.x > 0 && p.x < 1920 && p.y > 0 && p.y < 1080).toBe(true); }
  });
});

describe('LOT 71: the labels', () => {
  const labels = [[0, 0, 8.75], [0.5, -1.6, 7.9], [-0.7, -2.1, 7.1], [-2.6, -0.7, 6.4], [-0.2, 3.1, 7], [0, 0.3, 8.6]].map(([e, n, y], i) => ({ id: `l${i}`, point: placeKm(e, n, y), w: 220, h: 28 }));
  const run = () => { const g = layoutLabels({ labels, dots: labels.map((l) => l.point), frame: FRAME, occluded: () => false }); for (let s = g.next(); ; s = g.next()) if (s.done) return s.value; };
  it('never overlap each other, the caption, the badge or the attribution; the same at each run', () => {
    const out = run();
    expect(run()).toEqual(out);
    let shown = 0;
    for (let t = 0; t <= 9.6; t += 0.1) {
      const v = orbitView(t);
      const rects = out.filter((l) => labelOpacity(l.intervals, t) > 0).map((l) => {
        const src = labels.find((x) => x.id === l.id); const p = projectPoint(v, src.point, FRAME); const [ox, oy] = SIDES[l.side](src.w, src.h);
        return { left: p.x + ox, right: p.x + ox + src.w, top: p.y + oy, bottom: p.y + oy + src.h };
      });
      shown += rects.length;
      const all = [...rects, ...keepOut(FRAME)];
      rects.forEach((a, i) => all.forEach((b, j) => { if (j !== i) expect(a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom, `t ${t}`).toBe(false); }));
      for (const r of rects) expect(r.left >= 0 && r.top >= 0 && r.right <= 1920 && r.bottom <= 1080).toBe(true);
    }
    expect(shown).toBeGreaterThan(200);
  });
  it('fade inside their interval, not at the cut', () => {
    expect(labelOpacity([[0, 9.6]], 0)).toBe(1); expect(labelOpacity([[0, 9.6]], 9.6)).toBe(1);
    expect(labelOpacity([[2, 5]], 2)).toBe(0); expect(labelOpacity([[2, 5]], 3)).toBe(1); expect(labelOpacity([[2, 5]], 5.1)).toBe(0);
  });
});

describe('LOT 71: captions and credits', () => {
  const PASS = '2026-12-02T05:01:07.414000Z';
  const frame = (shown) => ({ observatory: 'living-himalaya', scene: { satellite: { shown: true, pass: PASS } }, sources: buildFrameState({ observatory: 'living-himalaya', statuses: {} }).sources.map((s) => (s.id === 'everestRoutesOsm' ? { ...s, status: routesStatus(shown) } : s.id === 'sentinel2L2a' ? { ...s, status: sentinelStatus({ shown: true, pass: PASS }, 10) } : s)) });
  it('the Everest block', () => {
    const c = composeCaption({ beat: everest, frame: frame(true), recordedAt: new Date('2026-12-03T17:00:00Z') });
    expect(c.detail).toBe('Mount Everest, 8,849 m · Sentinel-2 L2A, observed 2026-12-02 05:01 UTC, lighting as captured'); // LOT 74: in the roll
    expect(c.line).toBe('MOUNT EVEREST · 2026-12-02 · 05:01 UTC · observed');
    const t = c.sources.map((s) => s.text).join('\n');
    expect(t).toContain('10 m bands');
    expect(t).toContain('Routes and camps: OpenStreetMap · Reported · reference list · approximate · typical spring-season positions · not occupied at recording');
    expect(t).toContain('North Base Camp outside the frame');
    expect(composeCaption({ beat: everest, frame: frame(false), recordedAt: new Date() }).sources.map((s) => s.text).join()).not.toMatch(/reference list|North Base Camp/);
  });
  it('the credits name each source once', () => {
    const text = creditLines({ shown: [{ beat: everest, frame: frame(true) }], score: 'x', recordedAt: new Date() }).join(' ');
    for (const w of ['© OpenStreetMap contributors (ODbL), openstreetmap.org/copyright', 'Alan Arnette (Everest FAQ)', 'contains modified Copernicus Sentinel data 2026']) expect(text.split(w)).toHaveLength(2);
  });
  it('notes, preroll and still are validated', () => {
    const bad = (fn) => { const s = clone(SCENARIO); fn(s.beats[5], s); return validateScenario(s).join('; '); };
    expect(validateScenario(SCENARIO)).toEqual([]);
    expect(bad((b) => { b.caption.notes[0].text = 'An amazing view'; })).toMatch(/forbidden word/);
    expect(bad((b) => { b.caption.notes[0].source = 'gibs'; })).toMatch(/caption\.notes/);
    expect(bad((b) => { b.still = 'yes'; })).toMatch(/still is true/);
    expect(bad((b) => { b.leadSec = 13; })).toMatch(/preroll is true/); // LOT 73: Everest has the preroll; with a leadSec it is refused
  });
});

describe('LOT 71: nothing starts or ends during Everest', () => {
  it('Protein starts before the music and waits parked; Earth is destroyed at the card (LOT 73: at the release)', async () => {
    const clock = createManualClock({ durationSec: 55.833 }); const log = [];
    const at = () => clock.now() ?? -1;
    const slots = { create: (module) => ({ module, start: async () => log.push([at(), 'start', module]), goTo: async () => ({ ok: true, frame: { observatory: module, scene: {}, sources: [] } }), frameState: async () => null, cue: async () => {}, park: (on) => log.push([at(), `park ${on}`, module]), setVisible() {}, destroy: async () => { log.push([at(), 'destroy', module]); } }) };
    const d = createDirector({ scenario: SCENARIO, clock, slots, ui: { setCaption() {}, showCard() {}, hideCard() {}, cardShown: () => false } });
    await d.preroll();
    expect(log.map((x) => x.slice(1).join(' '))).toContain('start living-protein');
    await clock.start(); d.start();
    for (let t = 0.05; t < 52; t += 0.05) { clock.set(t); d.tick(); for (let i = 0; i < 12; i++) await Promise.resolve(); }
    const when = (what, module) => log.filter((x) => x[1] === what && x[2] === module).map((x) => x[0]);
    expect(when('park false', 'living-protein')[0]).toBeCloseTo(40 - PARK_SEC, 1);
    expect(log.filter(([t, w]) => t >= 32 && t < 40 - PARK_SEC - 0.01 && /start|destroy|park false/.test(w))).toEqual([]);
    expect(when('destroy', 'living-earth')[0]).toBeGreaterThan(48);
    expect(d.report().maxLiveSlots).toBeLessThanOrEqual(MAX_LIVE_SLOTS + 1); // LOT 73: all four mounted
    expect(d.report().missedBeats).toEqual([]);
  });
});

describe('LOT 71: the adapter', () => {
  const PASS = { datetime: '2026-12-02T05:01:07.414000Z' };
  async function apply({ search = '?tour=1', tenMetre, makeOverlay = async () => null }) {
    vi.stubGlobal('requestAnimationFrame', (fn) => setTimeout(fn, 0));
    const scene = { patchStatus: () => ({ id: 'everest', visible: true, fading: false, flying: false }), skySnapshot: () => ({ status: 'ready' }), setView: vi.fn(), setFrameProbe() {}, setSatelliteImage: vi.fn(), snapshot: () => ({}) };
    const api = { scene, setTerrainMode() {}, setRoutes() {}, setTime() {}, select() {}, setImageMode() {}, state: () => ({}), clockPaused: () => false, chrome: () => ({}) };
    const win = { performance, location: { search }, requestAnimationFrame, cancelAnimationFrame() {}, __livingHimalayaDebug: { snapshot: () => ({ satellite: { status: 'ready', shown: true, level: 1, selection: { pass: PASS } }, upgradeFailed: false }) } };
    const a = createTourAdapter(api, { win, tenMetre, makeOverlay });
    const result = await a.applyPreset({ id: 'everest-observed', scenario: null });
    const image = a.scene().image; const sources = a.sourceStatus();
    a.dispose(); vi.unstubAllGlobals();
    return { result, image, sources, scene };
  }
  it('10 m shown when prepared; else 20 m, said so; only the pre-flight downloads', async () => {
    const asked = [];
    const ok = await apply({ tenMetre: async (o) => { asked.push(o.warm); return { image: { rgba: 1 }, requests: 12 }; } });
    expect(ok.scene.setSatelliteImage).toHaveBeenCalledWith('everest', { rgba: 1 });
    expect(ok.image).toMatchObject({ res: 10, requests: 12 });
    expect(ok.sources.sentinel2L2a.value).toContain('10 m bands');
    const no = await apply({ search: '?tour=1&tourWarm=1', tenMetre: async (o) => { asked.push(o.warm); throw new Error('not prepared'); } });
    expect(no.result).toEqual({ ok: true });
    expect(no.image).toMatchObject({ res: 20, error: 'not prepared' });
    expect(no.sources.sentinel2L2a.value).toContain('20 m bands');
    expect(asked).toEqual([false, true]);
    expect(tourRoutes()['living-himalaya']).not.toContain('tourWarm');
    expect(tourRoutes({ warm: true })['living-himalaya']).toContain('tourWarm=1');
    expect(read('dev/tour/adapters/everest-image-worker.js')).toMatch(/if \(!warm\) throw/);
  });
  it('the selection key of the page', () => { const d = new Date('2026-12-03T23:59:00Z'); expect(selectionKey('everest', d)).toBe(selectionCacheKey('everest', d)); });
  it('without the routes file the beat plays and the caption does not claim them', async () => {
    const r = await apply({ tenMetre: async () => { throw new Error('x'); }, makeOverlay: async () => { throw new Error('HTTP 404'); } });
    expect(r.result).toEqual({ ok: true });
    expect(r.sources.everestRoutesOsm).toMatchObject({ state: 'fallback' });
  });
});
