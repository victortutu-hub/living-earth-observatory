// LOT 72: the 9:16 run laid out for the safe zones of Reels/Stories (caption at the top, subject in 0.40-0.76 of the height, nothing
// written in the bottom 22 % or the right band of 10 %), each scene framed for the narrow frame; 16:9 unchanged.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as A from '../lib/astronomy-engine@2.1.19/esm/astronomy.js';
import { HIMALAYA_ALL_PEAKS } from '../src/config/himalaya-peaks.js';
import { getTerrainPatch } from '../src/config/himalaya-terrain-patches.js';
import { HIMALAYA_REGION_CENTER } from '../src/config/himalaya-peaks.js';
import { projectLonLat } from '../src/himalaya/projection.js';
import { EVEREST_ORBIT, EVEREST_ORBIT_PORTRAIT, keepOut, orbitFor, orbitView, PORTRAIT_LABEL_VMIN, PORTRAIT_LABELS, projectPoint, rotationDeg, viewAxes } from '../dev/tour/adapters/everest-path.js';
import { createTourAdapter } from '../dev/tour/adapters/himalaya-tour-adapter.js';
import { labelList } from '../dev/tour/adapters/everest-routes.js';
import { MOON_TIMELINE, moonPose, PORTRAIT_EXIT, SHOT } from '../dev/tour/moon/moon-camera.js';
import { MOON_RADIUS_KM, moonSite, moonState } from '../dev/tour/moon/moon-ephemeris.js';
import * as V from '../dev/tour/moon/vec.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => fs.readFileSync(`${ROOT}/${p}`, 'utf8');
const W = 607; const H = 1080; // the 9:16 stage in CSS px (1080x1920 recorded)
const STATES = ['2027-01-02T09:00:00Z', '2027-01-02T15:00:00Z', '2027-01-02T18:00:00Z'].map((t) => moonState(A, new Date(t)));
const SUBJECT = { top: 0.4, bottom: 0.76 };
// The Earth adapter imports three.js through the page's import map: its constants are read from the source.
const EARTH_ADAPTER = read('dev/tour/adapters/earth-tour-adapter.js');
const constant = (name) => {
  const text = EARTH_ADAPTER.split('\n').find((line) => line.startsWith(`export const ${name} = Object.freeze(`));
  return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1).replace(/(\w+):/g, '"$1":'));
};
const DESCENT = constant('DESCENT'); const DESCENT_PORTRAIT = constant('DESCENT_PORTRAIT');

// --- the Moon
function project(pose, world, w = W, h = H) {
  const f = 1 / Math.tan((pose.fov * V.DEG) / 2); const v = V.rotate(V.conjugate(pose.quaternion), V.add(world, pose.position, -1));
  if (v[2] > -1e-6) return null;
  return [((v[0] * f * h) / w / -v[2] + 1) / 2, (1 - (v[1] * f) / -v[2]) / 2];
}
/** The Moon in the frame on a 25 x 41 grid: [top (fraction of the height), share of the frame] or null. */
function moonInFrame(state, T, portrait) {
  const w = portrait ? W : 1920; const h = 1080; const p = moonPose(state, T, portrait); const f = 1 / Math.tan((p.fov * V.DEG) / 2);
  const m = V.rotate(V.conjugate(p.quaternion), V.add(state.moonKm, p.position, -1)); const n = V.unit(m); const cosR = Math.cos(Math.asin(MOON_RADIUS_KM / V.length(m)));
  let top = null; let count = 0;
  for (let gx = 0; gx <= 24; gx++) for (let gy = 0; gy <= 40; gy++) {
    const d = V.unit([((2 * gx) / 24 - 1) * (w / h) / f, (1 - (2 * gy) / 40) / f, -1]);
    if (V.dot(d, n) > cosR) { count++; if (top === null) top = gy / 40; }
  }
  return count ? [top, count / 1025] : null;
}

describe('LOT 72: the Moon in 9:16', () => {
  it('Schickard whole in the subject zone, the Earth in the frame at 4.5 s', () => {
    for (const state of STATES) {
      const site = moonSite(state); const R = V.length(site.at);
      const rim = Array.from({ length: 36 }, (_, k) => { const a = k * 10 * V.DEG; return V.scale(V.unit(V.add(site.at, V.add(V.scale(site.east, Math.cos(a) * 113), site.north, Math.sin(a) * 113))), R); });
      for (const T of [0, 1, 2.5, 3.5, 4.5, MOON_TIMELINE.flightAt]) {
        const pose = moonPose(state, T, true);
        for (const b of rim) {
          const [x, y] = project(pose, V.add(state.moonKm, state.fromBody(b)));
          expect(y, `T ${T}`).toBeGreaterThan(SUBJECT.top); expect(y, `T ${T}`).toBeLessThan(SUBJECT.bottom);
          expect(x).toBeGreaterThan(0.02); expect(x).toBeLessThan(0.9);
        }
      }
      const [ex, ey] = project(moonPose(state, 4.5, true), [0, 0, 0]);
      expect(ex).toBeGreaterThan(0.08); expect(ex).toBeLessThan(0.85); expect(ey).toBeGreaterThan(SUBJECT.top); expect(ey).toBeLessThan(0.7);
    }
  });

  it('leaving the Moon: it rises monotonically and leaves at the top, seen for at least 30 frames after 5.10 s', () => {
    for (const state of STATES) {
      let previous = moonInFrame(state, MOON_TIMELINE.flightAt, true); let frames = 0; let last = previous;
      for (let i = 1; i < 120; i++) {
        const now = moonInFrame(state, MOON_TIMELINE.flightAt + i / 30, true);
        if (!now) break;
        expect(now[0], `frame ${i}`).toBeLessThanOrEqual(previous[0] + 1e-9); // its top edge never goes down
        previous = now; last = now; frames++;
      }
      expect(frames).toBeGreaterThanOrEqual(30);
      expect(last[0]).toBe(0); // the last of it at the top of the frame
    }
  });

  it('landscape unchanged: its shot, its exit (top, 34-35 frames)', () => {
    expect(SHOT.landscape).toEqual({ from: { distance: 450, elevation: 23, fov: 27, tilt: 2.6 }, to: { distance: 680, elevation: 12, fov: 38, earthAt: 0.8, right: 0.36 } });
    for (const state of STATES) {
      let frames = 0; let last = null;
      for (let i = 1; i < 120; i++) { const now = moonInFrame(state, MOON_TIMELINE.flightAt + i / 30, false); if (!now) break; last = now; frames++; }
      expect(frames).toBeGreaterThanOrEqual(33); expect(frames).toBeLessThanOrEqual(35); expect(last[0]).toBe(0);
    }
    expect(PORTRAIT_EXIT.widen).toBeLessThanOrEqual(40); // the lens widens for the portrait exit only
  });
});

// --- Everest
const PATCH = getTerrainPatch('everest');
const patchLat = [(PATCH.latTopArcsec - PATCH.rows) / 3600, PATCH.latTopArcsec / 3600];
const patchLon = [PATCH.lonLeftArcsec / 3600, (PATCH.lonLeftArcsec + PATCH.cols) / 3600];
const camps = Object.fromEntries(labelList(JSON.parse(read(`dev/tour/assets/everest/${JSON.parse(read('dev/tour/assets/everest/manifest.json')).file}`)))
  .map((l) => [l.id, l]));
const HEIGHT_KM = { summit: 8.849, s4: 8.0, s3: 7.163, s2: 6.4 };
const scenePoint = (lat, lon, y) => { const p = projectLonLat(lon, lat, HIMALAYA_REGION_CENTER); return [p.x, y, p.z]; };
const o = projectLonLat(86.92521, 27.98806, HIMALAYA_REGION_CENTER); const e1 = projectLonLat(86.93521, 27.98806, HIMALAYA_REGION_CENTER); const n1 = projectLonLat(86.92521, 27.99806, HIMALAYA_REGION_CENTER);
function lonLatOf(x, z) {
  const a = [e1.x - o.x, e1.z - o.z]; const b = [n1.x - o.x, n1.z - o.z]; const d = [x - o.x, z - o.z]; const det = a[0] * b[1] - a[1] * b[0];
  return [27.98806 + ((a[0] * d[1] - a[1] * d[0]) / det) * 0.01, 86.92521 + ((d[0] * b[1] - d[1] * b[0]) / det) * 0.01];
}

describe('LOT 72: Everest in 9:16', () => {
  const frame = { width: W, height: H };
  const view = (t) => orbitView(t, orbitFor(frame));

  it('framed on its content: Summit, Camp IV · South Col, Camp III, Camp II across the width (margin) and in the subject zone', () => {
    expect(PORTRAIT_LABELS).toEqual(['summit', 's4', 's3', 's2']);
    for (let t = 0; t <= EVEREST_ORBIT_PORTRAIT.spanSec + 1e-9; t += 0.1) {
      for (const id of PORTRAIT_LABELS) {
        const l = camps[id]; const p = projectPoint(view(t), scenePoint(l.lat, l.lon, HEIGHT_KM[id]), frame);
        expect(p.x / W, `${id} ${t}`).toBeGreaterThan(0.1); expect(p.x / W, `${id} ${t}`).toBeLessThan(0.82);
        expect(p.y / H, `${id} ${t}`).toBeGreaterThan(0.41); expect(p.y / H, `${id} ${t}`).toBeLessThan(SUBJECT.bottom);
      }
    }
  });

  it('the same arc and span, at most 20 degrees/s; the whole frame on the 10 m image (down to the lowest valley)', () => {
    expect(EVEREST_ORBIT_PORTRAIT.arcDeg).toBe(EVEREST_ORBIT.arcDeg); expect(EVEREST_ORBIT_PORTRAIT.spanSec).toBe(EVEREST_ORBIT.spanSec);
    const f = H / 2 / Math.tan(21 * V.DEG);
    for (let k = 0; k <= 96; k++) {
      const v = view(k / 10);
      if (k) expect(rotationDeg(view((k - 1) / 10), v) * 10).toBeLessThan(20);
      const ax = viewAxes(v);
      for (const [sx, sy] of [[0, 0], [W / 2, 0], [W, 0], [0, H / 2], [W, H / 2], [0, H], [W, H]]) {
        const d = ax.d.map((x, i) => x * f + ax.r[i] * (sx - W / 2) + ax.u[i] * (H / 2 - sy));
        expect(d[1]).toBeLessThan(0);
        const l = (PATCH.minM / 1000 - v.camera[1]) / d[1]; const g = v.camera.map((x, i) => x + d[i] * l); const [lat, lon] = lonLatOf(g[0], g[2]);
        expect(lat).toBeGreaterThan(patchLat[0]); expect(lat).toBeLessThan(patchLat[1]); expect(lon).toBeGreaterThan(patchLon[0]); expect(lon).toBeLessThan(patchLon[1]);
      }
    }
  });

  it('labels: only the four, at 2.4vmin; the attribution above the bottom 22 %; keep-out zones of the narrow frame; 16:9 unchanged', () => {
    const overlay = read('dev/tour/adapters/everest-overlay.js');
    expect(PORTRAIT_LABEL_VMIN).toBe(2.4);
    expect(overlay).toMatch(/!portrait \|\| PORTRAIT_LABELS\.includes\(l\.id\)/);
    expect(overlay).toMatch(/portrait \? `position:absolute;left:4vw;top:76\.4vh;/);
    const zones = keepOut(frame);
    expect(zones).toContainEqual({ left: 0, right: W, top: 0, bottom: H * 0.4 });
    expect(zones).toContainEqual({ left: 0, right: W, top: H * 0.76, bottom: H });
    expect(zones).toContainEqual({ left: W * 0.9, right: W, top: 0, bottom: H });
    expect(keepOut({ width: 1920, height: 1080 })).toEqual([
      { left: 0, right: 1920 * 0.69, top: 1080 * 0.793, bottom: 1080 },
      { left: 1920 * 0.705, right: 1920, top: 0, bottom: 1080 * 0.07 },
      { left: 1920 * 0.78, right: 1920, top: 1080 * 0.94, bottom: 1080 },
    ]);
    expect(orbitFor({ width: 1920, height: 1080 })).toBe(EVEREST_ORBIT);
    expect(EVEREST_ORBIT).toMatchObject({ heightKm: 12, radiusKm: 4, fromAzimuth: 180, arcDeg: 110, spanSec: 9.6, targetHeightKm: 7 });
    expect(EVEREST_ORBIT.shiftKm).toBeUndefined();
  });

  it('the page\'s mobile framing (principal point shift) is held at 0 during the orbit', async () => {
    let offset = 37; const calls = [];
    const scene = { viewOffsetY: () => offset, setViewOffsetY: (x) => { calls.push(x); offset = x; }, setView: () => {}, setFrameProbe: () => {} };
    const win = { location: { search: '' }, innerWidth: W, innerHeight: H, performance: { now: () => 0 }, requestAnimationFrame: () => 1, cancelAnimationFrame: () => {}, setTimeout, clearTimeout };
    const adapter = createTourAdapter({ scene }, { win });
    expect(typeof adapter.applyPreset).toBe('function');
    const source = read('dev/tour/adapters/himalaya-tour-adapter.js');
    expect(source).toMatch(/if \(scene\.viewOffsetY\?\.\(\)\) scene\.setViewOffsetY\(0\);/);
    expect(calls).toEqual([]); // nothing before the orbit
  });
});

// --- the descent
describe('LOT 72: the Himalaya descent in 9:16', () => {
  const vec = (lon, lat, r) => { const phi = (90 - lat) * V.DEG; const th = (lon + 180) * V.DEG; return [-r * Math.sin(phi) * Math.cos(th), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(th)]; };
  it('ends on the whole chain: the 20 peaks (markers at 2.14) across 0.10-0.82 of the width, in the subject zone', () => {
    const cam = vec(DESCENT_PORTRAIT.lon, DESCENT_PORTRAIT.lat, DESCENT_PORTRAIT.distance);
    const fw = V.unit(V.scale(cam, -1)); const r = V.unit(V.cross(fw, [0, 1, 0])); const u = V.cross(r, fw); const f = H / 2 / Math.tan(22.5 * V.DEG);
    expect(HIMALAYA_ALL_PEAKS.length).toBe(20);
    for (const p of HIMALAYA_ALL_PEAKS) {
      const w = V.add(vec(p.lon, p.lat, 2.14), cam, -1); const z = V.dot(w, fw);
      const x = (W / 2 + (V.dot(w, r) / z) * f) / W; const y = (H / 2 - (V.dot(w, u) / z) * f) / H;
      expect(x, p.id).toBeGreaterThan(0.1); expect(x, p.id).toBeLessThan(0.82); expect(y, p.id).toBeGreaterThan(SUBJECT.top); expect(y, p.id).toBeLessThan(SUBJECT.bottom);
    }
    expect(DESCENT).toEqual({ lon: 86.92521, lat: 27.98806, from: { lon: 74, lat: 16, distance: 5.2 }, distance: 3.1, durationSec: 5.2 });
    expect(EARTH_ADAPTER).toMatch(/const end = win\.innerWidth < win\.innerHeight \? DESCENT_PORTRAIT : DESCENT;/);
  });
});

// --- the stage
describe('LOT 72: the 9:16 stage (safe zones)', () => {
  const html = read('dev/tour/tour.html');
  const rule = (selector) => { const m = new RegExp(`${selector.replace(/[[\]().*"=]/g, (c) => `\\${c}`)} \\{([^}]*)\\}`).exec(html); return m ? m[1] : null; };
  const num = (text, prop) => Number(new RegExp(`(?:^|;|\\s)${prop}: ([\\d.]+)cq[wh]`).exec(text)?.[1]);
  it('caption at the top: from 0.115 to at most 0.38 of the height, at most 0.86 of the width; badge above it at the left', () => {
    const cap = rule('#stage[data-format="9x16"] .tour-caption');
    expect(num(cap, 'top')).toBeGreaterThanOrEqual(10); expect(num(cap, 'top')).toBeLessThanOrEqual(12);
    expect(cap).toMatch(/bottom: auto/); expect(cap).not.toMatch(/overflow: hidden|max-height/); // the sources are never clipped
    expect(100 - num(cap, 'left') - num(cap, 'right')).toBeLessThanOrEqual(86); expect(num(cap, 'right')).toBeGreaterThanOrEqual(10);
    const badge = rule('#stage[data-format="9x16"] .tour-simulated');
    expect(num(badge, 'top')).toBeGreaterThanOrEqual(8); expect(badge).toMatch(/left: 4cqw; right: auto/);
    expect(num(badge, 'top') + num(badge, 'font-size') * 1.3 + 0.7).toBeLessThanOrEqual(num(cap, 'top'));
  });
  it('cards: nothing in the bottom 22 % nor in the right band; 16:9 rules unchanged', () => {
    expect(rule('#stage[data-format="9x16"] .tour-card')).toMatch(/padding: 10cqh 10cqw 22cqh 4cqw/);
    expect(num(rule('#stage[data-format="9x16"] .tour-constellation'), 'width')).toBeLessThanOrEqual(86);
    expect(html).toMatch(/\.tour-caption \{ position: absolute; z-index: 3; left: 4\.4cqw; bottom: 5\.6cqh; max-width: 62cqw;/);
    expect(html).toMatch(/\.tour-simulated \{ position: absolute; z-index: 4; right: 2cqw; top: 3cqh;/);
  });
});
