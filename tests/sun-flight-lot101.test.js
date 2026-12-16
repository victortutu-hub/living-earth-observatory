// LOT 101 (FLY-03): the rhythm of the flight and the arrival on the real image. (1) The path: overlapping moments,
// frames with nothing but stars <= 0.5 s, the Sun not a point for more than 1 s, the last second only the approach,
// ~8 s in all. (2) The disc carries the page's SDO image from 40 px wide: the drawing without labels for the approach
// texture (src/sun/sun-imagery-draw.js, labels = false; the page keeps labels = true). No network, no WebGL.
import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as A from '../lib/astronomy-engine@2.1.19/esm/astronomy.js';
import * as THREE from '../lib/three@0.185.1/build/three.module.js';
import {
  APPROACH_EASE_POWER, FLIGHT_SETTLE_MS, FLIGHT_TEXT_OUT_MS, FLIGHT_TIMELINE, FLIGHT_TOTAL_MS, approachShare,
  flightPlan, flightPose, momentStart, projectedRadius,
} from '../src/gateway/sun-flight-path.js';

const text = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const EARTH_KM = 6378.137;
const SUN_R = 696_000 / EARTH_KM;
const MOON_R = 1737.4 / EARTH_KM;
function sceneAt(date) {
  const time = A.MakeTime(date);
  const sun = A.GeoVector(A.Body.Sun, time, true);
  const n = Math.hypot(sun.x, sun.y, sun.z);
  const moon = A.GeoMoon(time);
  const k = 149_597_870.7 / EARTH_KM;
  const pole = A.RotateVector(A.Rotation_EQD_EQJ(time), new A.Vector(0, 0, 1, time));
  return { sunDir: { x: sun.x / n, y: sun.y / n, z: sun.z / n }, sunDistance: n * k, sunRadius: SUN_R, moon: { x: moon.x * k, y: moon.y * k, z: moon.z * k }, moonRadius: MOON_R, north: { x: pole.x, y: pole.y, z: pole.z } };
}
// The page's Fit discs measured in LOT 100b/101 (Atlas iframe, desktop 1920x1080 and mobile 390x844).
const SCREENS = [{ name: 'desktop', w: 1920, h: 1080, fov: 44, page: { cx: 747, cy: 671.62, r: 289.32 } }, { name: 'mobile', w: 390, h: 844, fov: 64, page: { cx: 195, cy: 300.07, r: 89.24 } }];
const DATES = ['2026-12-16T05:20:00Z', '2026-06-21T12:00:00Z', '2027-03-20T18:00:00Z', '2026-09-10T08:00:00Z', '2027-01-05T20:00:00Z'].map((d) => new Date(d));

describe('LOT 101: the timeline', () => {
  it('the moments overlap: the turn starts during the retreat, the approach during the turn; 8.0 s of motion, 0.3 s of crossfade', () => {
    const T = FLIGHT_TIMELINE;
    expect(T).toEqual({ earthMs: 1000, retreatEnd: 2400, turnStart: 2300, turnEnd: 3400, approachStart: 2700, arrivalMs: 1000, settleMs: 8000, fadeMs: 300 });
    expect(T.turnStart).toBeLessThan(T.retreatEnd);
    expect(T.approachStart).toBeLessThan(T.turnEnd);
    expect(T.approachStart).toBeGreaterThanOrEqual(T.retreatEnd); // the approach starts where the retreat ended
    expect(FLIGHT_SETTLE_MS).toBe(8000); expect(FLIGHT_TOTAL_MS).toBe(8300);
    expect(FLIGHT_TEXT_OUT_MS).toBe(T.turnStart);
    expect(['earth', 'retreat', 'turn', 'traverse', 'arrival'].map(momentStart)).toEqual([0, 1000, 2300, 3400, 7000]);
    // ease-out: fast at first (the Sun grows early), at rest on the Fit frame
    expect(APPROACH_EASE_POWER).toBe(2.5);
    expect(approachShare(T.approachStart)).toBe(0); expect(approachShare(FLIGHT_SETTLE_MS)).toBe(1);
    expect(approachShare(T.approachStart + 0.2 * (FLIGHT_SETTLE_MS - T.approachStart))).toBeGreaterThan(0.4);
  });
});

describe('LOT 101: the rhythm', () => {
  for (const date of DATES) {
    const scene = sceneAt(date);
    for (const screen of SCREENS) {
      const plan = flightPlan(scene, { fovDeg: screen.fov, aspect: screen.w / screen.h });
      const frame = { width: screen.w, height: screen.h, travel: screen.page };
      const camera = new THREE.PerspectiveCamera(screen.fov, screen.w / screen.h, 0.01, 1e7);
      const look = (pose) => {
        camera.position.copy(pose.position); camera.up.copy(pose.up); camera.lookAt(pose.look);
        camera.clearViewOffset();
        if (pose.viewOffset.x || pose.viewOffset.y) camera.setViewOffset(screen.w, screen.h, pose.viewOffset.x, pose.viewOffset.y, screen.w, screen.h);
        camera.updateMatrixWorld(); camera.updateProjectionMatrix();
      };
      // In the frame: projected radius >= 0.75 px (the Sun: with its glow, ~5 radii, as the page's dataset flightSeen)
      const seen = (centre, radius, minPx, glow = 1) => {
        const r = projectedRadius(radius, centre.distanceTo(camera.position), screen.h, screen.fov) * glow;
        const p = centre.clone().project(camera);
        const x = (p.x + 1) / 2 * screen.w; const y = (1 - p.y) / 2 * screen.h;
        return { on: p.z < 1 && r >= minPx && x > -r && x < screen.w + r && y > -r && y < screen.h + r, r: r / glow };
      };
      const label = `${date.toISOString().slice(0, 10)} ${screen.name}`;

      it(`${label}: frames with nothing but stars <= 0.5 s; the Sun is a point (< 10 px) for <= 1 s; it is 40 px wide by 5.2 s`, () => {
        let starsOnly = 0; let point = 0; let wide = null;
        for (let t = 0; t <= FLIGHT_SETTLE_MS; t += 10) {
          look(flightPose(plan, t, frame));
          const earth = seen(new THREE.Vector3(), 1, 0.75); const moon = seen(plan.moon, MOON_R, 0.75);
          const sunGlow = seen(plan.sun, SUN_R, 0, 5); const sun = seen(plan.sun, SUN_R, 0);
          if (!earth.on && !moon.on && !sunGlow.on) starsOnly += 10;
          if (sun.on && sun.r < 10) point += 10;
          if (wide === null && sun.on && sun.r >= 20) wide = t;
        }
        expect(starsOnly).toBeLessThanOrEqual(500);
        expect(point).toBeLessThanOrEqual(1000);
        expect(wide).toBeLessThanOrEqual(5200);
      });

      it(`${label}: the last second is only the approach: aimed at the Sun, nearer at every step, onto the page's disc`, () => {
        let last = null;
        for (let t = FLIGHT_SETTLE_MS - FLIGHT_TIMELINE.arrivalMs; t <= FLIGHT_SETTLE_MS; t += 20) {
          const pose = flightPose(plan, t, frame);
          expect(pose.moment).toBe('arrival');
          expect(pose.look.distanceTo(plan.sun) / pose.sunDistance).toBeLessThan(1e-9); // no turning
          if (last) expect(pose.sunDistance).toBeLessThanOrEqual(last.sunDistance);
          last = pose;
        }
        look(last);
        const p = plan.sun.clone().project(camera);
        expect((p.x + 1) / 2 * screen.w).toBeCloseTo(screen.page.cx, 6); expect((1 - p.y) / 2 * screen.h).toBeCloseTo(screen.page.cy, 6);
        expect(projectedRadius(SUN_R, last.sunDistance, screen.h, screen.fov)).toBeCloseTo(screen.page.r, 6);
      });
    }
  }
});

describe('LOT 101: the real image on the disc', async () => {
  const flight = await vi.importActual('../src/gateway/sun-flight.js');
  afterEach(() => vi.unstubAllGlobals());

  it('the disc: white to the image mean while a point, the image from 40 px wide; the glow goes with the white', () => {
    const { tintFrom, imageFrom, imageFull } = flight.FLIGHT_SUN_PX;
    expect(tintFrom).toBeLessThan(imageFrom); expect(imageFrom).toBeLessThan(imageFull);
    expect(imageFull).toBe(20); // radius: 40 px wide
    expect(imageFrom).toBeLessThanOrEqual(12); // the colour has changed while the disc is <= 24 px wide
    const source = text('src/gateway/sun-flight.js');
    expect(source).toMatch(/drawImagery\(drawn, \{ \.\.\.options, showGrid: false, labels: false \}\)/);
    expect(source).toMatch(/blending: THREE\.AdditiveBlending, depthTest: false/);
    expect(source).toMatch(/glowMaterial\.opacity = 1 - w;/);
    expect(flight.FLIGHT_PROVENANCE.sunApproachImage).toMatch(/^observed/);
    expect(flight.FLIGHT_PROVENANCE.sunDisc).toMatch(/interpretive surface/);
  });

  it('drawImagery: labels = false draws the image without labels; the default (the page) keeps them', async () => {
    const { drawImagery } = await import('../src/sun/sun-imagery-draw.js');
    const calls = [];
    const ctx = new Proxy({}, {
      get: (target, key) => (key in target ? target[key] : (...args) => {
        calls.push(key);
        return key === 'createLinearGradient' ? { addColorStop() {} } : key === 'measureText' ? { width: 40 } : undefined;
      }),
      set: (target, key, value) => { target[key] = value; return true; },
    });
    vi.stubGlobal('window', { devicePixelRatio: 1 });
    const canvas = () => ({ clientWidth: 800, clientHeight: 600, width: 0, height: 0, dataset: {}, getContext: () => ctx });
    const frame = { ok: true, centre: { x: 0, y: 0 }, radius: 960, grid: { b0Deg: 0, l0Deg: 0, pDeg: 0 } };
    const image = { id: 'x', scale: 0.6, width: 4096, height: 4096 };
    const base = { view: { zoom: 1, centre: { x: 0, y: 0 } }, layoutOptions: {}, frame, tiles: new Map(), image, showGrid: false, pAngleDeg: 10, rotateP: true };
    const run = (options) => { calls.length = 0; const c = canvas(); drawImagery(c, { ...base, ...options }); return { fillText: calls.filter((k) => k === 'fillText').length, disc: c.dataset.discR }; };
    const page = run({});
    const approach = run({ labels: false });
    expect(page.fillText).toBe(4); // Solar N, Celestial N, E, W
    expect(approach.fillText).toBe(0);
    expect(approach.disc).toBe(page.disc); // the same place and size: the same pixels as the page
  });
});
