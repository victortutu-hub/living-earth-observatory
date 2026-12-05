// LOT 77: the EONET shot - the event in the central third of the frame for the whole shot, on the lit disc, in both formats (9:16:
// in the subject zone, 0.40-0.76 of the height); its caption and its credit "reported". The camera of the shot is simulated with the
// page's own flight (src/earth/camera-motion.js focusOnLonLat, centred: an arc, smoothstep, radius from 6.6 to 3.9) and projected
// with the page's camera (PerspectiveCamera 45 deg vertical, looking at the globe centre, up +y).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as A from '../lib/astronomy-engine@2.1.19/esm/astronomy.js';
import { approachStart, eventDaylight } from '../dev/tour/adapters/earth-tour-helpers.js';
import { composeCaption, eonetObservedText, rollBlocks } from '../dev/tour/captions.js';
import { validateScenario } from '../dev/tour/scenario.js';
import { GRID_MAX_SEGMENTS, gridProblem } from '../dev/tour/export-clip.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => fs.readFileSync(path.join(ROOT, p)).toString();
const SCENARIO = JSON.parse(read('dev/tour/scenario.json'));
const BEAT = SCENARIO.beats.find((b) => b.preset === 'eonet-event');
// The adapter's constants (earth-tour-adapter.js imports three, not loaded here: read from its source and checked to match).
const FLIGHT = { distance: 3.9, durationSec: 6.5, fromDistance: 6.6, approachDeg: { landscape: 16, portrait: 8 } };
const DISC = { lat: 12, distance: 6.6 };

const rad = Math.PI / 180;
const vec = (lon, lat, r) => { const phi = (90 - lat) * rad; const th = (lon + 180) * rad; return [-r * Math.sin(phi) * Math.cos(th), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(th)]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => a.map((x, i) => x - b[i]);
const norm = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const slerp = (a, b, t) => { const w = Math.acos(Math.max(-1, Math.min(1, dot(a, b)))); if (w < 1e-9) return a; const s = Math.sin(w); return a.map((x, i) => (Math.sin((1 - t) * w) / s) * x + (Math.sin(t * w) / s) * b[i]); };

/** Where the event is on screen (fractions of the width / height from the top-left) at `sec` into the shot. */
function onScreen({ lon, lat }, fromCamera, aspect, sec) {
  const event = vec(lon, lat, 2);
  const start = approachStart(fromCamera, event, FLIGHT.approachDeg[aspect < 1 ? 'portrait' : 'landscape']).map((x) => x * FLIGHT.fromDistance);
  const k = Math.min(1, sec / FLIGHT.durationSec); const e = k * k * (3 - 2 * k);
  const dir = norm(slerp(norm(start), norm(event), e));
  const cam = dir.map((x) => x * (FLIGHT.fromDistance + (FLIGHT.distance - FLIGHT.fromDistance) * e));
  const f = norm(cam.map((x) => -x)); const r = norm(cross(f, [0, 1, 0])); const u = cross(r, f);
  const d = sub(event, cam); const z = dot(d, f); const t = Math.tan(22.5 * rad);
  return { x: 0.5 + dot(d, r) / (z * t * aspect) / 2, y: 0.5 - dot(d, u) / (z * t) / 2, facing: dot(norm(event), sub(cam, event)) > 0 };
}
const dawnCamera = (at) => {
  const eq = A.EquatorFromVector(A.RotateVector(A.Rotation_EQJ_EQD(at), A.GeoVector(A.Body.Sun, at, true)));
  const subsolar = (((eq.ra - A.SiderealTime(at)) * 15 + 540) % 360) - 180;
  return vec((((subsolar - 90) + 540) % 360) - 180, DISC.lat, DISC.distance); // the terminator shot's camera (the shot before)
};
const inThird = (v) => v >= 1 / 3 && v <= 2 / 3;

// Three events of the current feed (2026-12-05, the page's own events) and three at 2027-01-02 15:00 UTC, west.
const NOW = new Date('2026-12-05T10:50:00Z');
const CASES = [
  { at: NOW, name: 'Tropical Cyclone Bertrand', lon: 87.1, lat: -5.2 },
  { at: NOW, name: 'Iceberg C39', lon: 54, lat: -65.32 },
  { at: NOW, name: 'Iceberg A84 (Sun 14 deg)', lon: -88.4, lat: -68.67 },
  { at: new Date('2027-01-02T15:00:00Z'), name: 'wildfire, Amazon', lon: -60, lat: -10 },
  { at: new Date('2027-01-02T15:00:00Z'), name: 'severe storm, Caribbean', lon: -70, lat: 15 },
  { at: new Date('2027-01-02T15:00:00Z'), name: 'Iceberg D32', lon: -40.36, lat: -57.8 },
];

describe('LOT 77: the EONET shot frames the event', () => {
  it('the adapter: a dip, then from the disc a few degrees off the event (16, 9:16 8), the constants as here', () => {
    const src = read('dev/tour/adapters/earth-tour-adapter.js');
    expect(src).toContain('export const EONET_FLIGHT = Object.freeze({ distance: 3.9, durationSec: 6.5, fromDistance: 6.6, approachDeg: Object.freeze({ landscape: 16, portrait: 8 }) });');
    expect(src).toContain('export const DISC_VIEW = Object.freeze({ lat: 12, distance: 6.6 });');
    expect(src).toContain("EONET_FLIGHT.approachDeg[win.innerWidth < win.innerHeight ? 'portrait' : 'landscape']");
    expect(BEAT.transition).toBe('dip');
    expect(validateScenario(SCENARIO)).toEqual([]);
  });
  for (const c of CASES) {
    it(`${c.name} (${c.at.toISOString().slice(0, 16)}Z): lit; central third all the shot in 16:9; 9:16 central third and subject zone`, () => {
      expect(eventDaylight(A, c.at, c).lit).toBe(true);
      const from = dawnCamera(c.at);
      for (let s = 0; s <= BEAT.t1 - BEAT.t0; s += 0.25) {
        const l = onScreen(c, from, 16 / 9, s); const p = onScreen(c, from, 9 / 16, s);
        expect(l.facing && p.facing).toBe(true);
        expect(inThird(l.x) && inThird(l.y), `16:9 at ${s} s: ${l.x.toFixed(3)}, ${l.y.toFixed(3)}`).toBe(true);
        expect(inThird(p.x) && p.y >= 0.40 && p.y <= 0.76, `9:16 at ${s} s: ${p.x.toFixed(3)}, ${p.y.toFixed(3)}`).toBe(true);
      }
      const mid = onScreen(c, from, 16 / 9, 4);
      expect(Math.hypot(mid.x - 0.5, mid.y - 0.5)).toBeLessThan(0.1); // the middle of the shot: near the centre (A84: 0.078)
    });
  }
  it('v4 (1009Z) as it was: the 6.5 s move from the dawn terminator left Bertrand near the edge at 20 s', () => {
    const at = new Date('2026-12-05T10:09:30Z'); const from = dawnCamera(at); const ev = vec(87.1, -5.2, 2);
    const k = 4 / 6.5; const e = k * k * (3 - 2 * k);
    const dir = norm(slerp(norm(from), norm(ev), e));
    expect(Math.acos(dot(dir, norm(ev))) / rad).toBeGreaterThan(30); // the event 30+ deg from the view axis at the middle
  });
  it('approachStart: the event direction turned toward the camera before, at most the whole angle', () => {
    const a = approachStart([0, 0, 1], [1, 0, 0], 20);
    expect(Math.acos(dot(a, [1, 0, 0])) / rad).toBeCloseTo(20, 6);
    expect(a[2]).toBeGreaterThan(0);
    expect(approachStart([1, 0.01, 0], [1, 0, 0], 20)[0]).toBeCloseTo(1, 3); // closer than 20 deg: from where it is
    expect(Math.acos(dot(approachStart([-1, 0, 0], [1, 0, 0], 20), [1, 0, 0])) / rad).toBeCloseTo(20, 6); // opposite: any side
  });
});

describe('LOT 77: EONET is "reported" (the position and the time of its record; the clouds are the static Blue Marble)', () => {
  const eonet = { chosen: { id: 'EONET_26869', title: 'Tropical Cyclone Bertrand', categoryLabel: 'Severe Storms', date: '2026-12-04T18:00:00Z', lon: 87.1, lat: -5.2 }, status: 'editorial-selection, in daylight' };
  it('the typed line', () => {
    expect(eonetObservedText(eonet)).toBe('TROPICAL CYCLONE BERTRAND · 2026-12-04 · 18:00 UTC · reported');
    const frame = { observatory: 'living-earth', scene: { eonet, runtime: { pending: [] } }, sources: [{ id: 'eonet', provenance: 'observed', provenanceLabel: 'Observed', status: { state: 'live', value: 'LIVE', updated: '2026-12-05T10:09:00Z' } }] };
    expect(composeCaption({ beat: BEAT, frame, recordedAt: new Date('2026-12-05T10:09:00Z') }).text).toBe('TROPICAL CYCLONE BERTRAND · 2026-12-04 · 18:00 UTC · reported');
  });
  it('the credits: the EONET row says reported', () => {
    const frame = { observatory: 'living-earth', scene: { eonet, runtime: { pending: [] } }, sources: [{ id: 'eonet', title: 'NASA EONET', provenance: 'observed', provenanceLabel: 'Observed', status: { state: 'live', value: 'LIVE' } }] };
    const blocks = rollBlocks({ shown: [{ beat: { ...BEAT, sources: ['eonet'] }, frame }], credits: SCENARIO.credits, recordedAt: new Date('2026-12-05T10:09:00Z'), observatories: [] });
    const row = blocks.flatMap((b) => b.rows || []).find((r) => r.role === 'Event');
    expect(row.text).toMatch(/ · reported$/);
  });
});

describe('LOT 77 (repair): an irregular capture in the export', () => {
  it('v6 1037Z: 1542 runs on the frame grid - a final file refuses, a -simulated one keeps the plain timestamps; spawn errors said', () => {
    expect(GRID_MAX_SEGMENTS).toBe(200);
    expect(gridProblem({ segments: 30, frames: 2490, durationSec: 83, final: true })).toBe(null);
    expect(gridProblem({ segments: 1542, frames: 3770, durationSec: 95, final: true })).toBe('the capture is irregular: 1542 runs on the 60 Hz frame grid (39.7 frames/s captured), at most 200: record again');
    expect(gridProblem({ segments: 1542, frames: 3770, durationSec: 95, final: false })).toMatch(/^irregular capture, 1542 runs on the frame grid \(39\.7 frames\/s captured\): the frame grid is not applied, plain timestamps$/);
    const src = read('dev/tour/export-clip.mjs');
    expect(src).toContain('if (irregular && final) fail([irregular]);');
    expect(src).toContain("if (r.error) { console.error(`ffmpeg could not be started: ${r.error.code || ''} ${r.error.message}`); process.exit(1); }");
  });
});

describe('LOT 77: the clip is frozen', () => {
  it('README: repairs only, no new feature; the one exception, VIIRS (LOT 78)', () => {
    expect(read('dev/tour/README.md')).toContain('**The clip is frozen (LOT 77).**');
  });
});
