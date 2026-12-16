// LOT 100b (FLY-02): the motion of the flight towards the Sun. (1) The path (src/gateway/sun-flight-path.js), pure:
// five moments, no jump at their boundaries, the Earth and the Moon in the frame after the retreat, the Sun centred
// after the turn, a crossing on a logarithmic scale, the arrival exactly on the page's disc (centre, radius).
// (2) The transition: the ENTERING text (and the bar) go when the flight turns, before the arrival; only with the flag.
// No network, no WebGL.
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as A from '../lib/astronomy-engine@2.1.19/esm/astronomy.js';
import * as THREE from '../lib/three@0.185.1/build/three.module.js';
import { platformRegistry } from '../src/core/platform-registry.js';
import {
  FLIGHT_EXPOSURE, FLIGHT_MOMENTS, FLIGHT_SETTLE_MS, FLIGHT_TEXT_OUT_MS, FLIGHT_TIMELINE, FLIGHT_TOTAL_MS,
  approachShare, arrivalDistance, flightPlan, flightPose, guessTarget, momentStart,
} from '../src/gateway/sun-flight-path.js';
// LOT 101 (FLY-03) changed the rhythm (overlapping moments, an ease-out approach, 8.3 s): the exact numbers are in
// tests/sun-flight-lot101.test.js; the guarantees of LOT 100b below hold for the new path.

const flights = [];
vi.mock('../src/gateway/sun-flight.js', () => ({
  createSunFlight: ({ host, onTextOut }) => {
    const flight = { host, onTextOut, showFinal: vi.fn(async () => { await new Promise((r) => setTimeout(r, 5000)); }), dispose: vi.fn() };
    flights.push(flight);
    return flight;
  },
}));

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
const SCREENS = [{ name: 'desktop', w: 1920, h: 1080, fov: 44 }, { name: 'mobile', w: 390, h: 844, fov: 64 }];
const DATES = ['2026-12-15T03:34:03Z', '2026-06-21T12:00:00Z', '2027-03-20T18:00:00Z'].map((d) => new Date(d));

function cameraFor(pose, screen) {
  const camera = new THREE.PerspectiveCamera(screen.fov, screen.w / screen.h, 0.01, 1e7);
  camera.position.copy(pose.position); camera.up.copy(pose.up); camera.lookAt(pose.look);
  if (pose.viewOffset.x || pose.viewOffset.y) camera.setViewOffset(screen.w, screen.h, pose.viewOffset.x, pose.viewOffset.y, screen.w, screen.h);
  camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  return camera;
}
const toPx = (v, camera, screen) => { const p = v.clone().project(camera); return { x: (p.x + 1) / 2 * screen.w, y: (1 - p.y) / 2 * screen.h, ahead: p.z < 1 }; };
const forwardOf = (pose) => pose.look.clone().sub(pose.position).normalize();

describe('LOT 100b: the timeline', () => {
  it('five moments in order, ~8 s; the text goes when the turn starts; the disc settles before the end', () => {
    expect(FLIGHT_MOMENTS).toEqual(['earth', 'retreat', 'turn', 'traverse', 'arrival']);
    expect(FLIGHT_TOTAL_MS).toBeGreaterThan(7500); expect(FLIGHT_TOTAL_MS).toBeLessThan(8600);
    const starts = FLIGHT_MOMENTS.map(momentStart);
    expect(starts[0]).toBe(0);
    starts.slice(1).forEach((t, i) => expect(t).toBeGreaterThan(starts[i]));
    expect(FLIGHT_TEXT_OUT_MS).toBe(momentStart('turn'));
    expect(FLIGHT_SETTLE_MS).toBeGreaterThan(momentStart('arrival'));
    expect(FLIGHT_SETTLE_MS).toBeLessThan(FLIGHT_TOTAL_MS);
  });
});

describe('LOT 100b: the path', () => {
  for (const date of DATES) {
    const scene = sceneAt(date);
    for (const screen of SCREENS) {
      const plan = flightPlan(scene, { fovDeg: screen.fov, aspect: screen.w / screen.h });
      const frame = { width: screen.w, height: screen.h };
      const label = `${date.toISOString().slice(0, 10)} ${screen.name}`;

      it(`${label}: no jump - position, aim and exposure continuous at every boundary, and smooth step to step`, () => {
        for (const t of [...FLIGHT_MOMENTS.slice(1).map(momentStart), FLIGHT_TIMELINE.retreatEnd, FLIGHT_TIMELINE.approachStart, FLIGHT_SETTLE_MS]) {
          const a = flightPose(plan, t - 1e-6, frame); const b = flightPose(plan, t, frame);
          expect(a.position.distanceTo(b.position) / Math.max(1, b.position.length())).toBeLessThan(1e-6);
          expect(forwardOf(a).angleTo(forwardOf(b))).toBeLessThan(1e-5);
          expect(Math.abs(a.exposure - b.exposure)).toBeLessThan(1e-6);
          expect(a.up.angleTo(b.up)).toBe(0);
        }
        // 10 ms steps: the aim never turns by more than 3 deg, the log distance to the Sun never moves by more than 0.12
        let last = flightPose(plan, 0, frame);
        for (let t = 10; t <= FLIGHT_TOTAL_MS; t += 10) {
          const pose = flightPose(plan, t, frame);
          expect(forwardOf(last).angleTo(forwardOf(pose))).toBeLessThan(3 * Math.PI / 180);
          const dl = Math.log(plan.sun.distanceTo(pose.position)) - Math.log(plan.sun.distanceTo(last.position));
          expect(Math.abs(dl)).toBeLessThan(0.12);
          last = pose;
        }
      });

      it(`${label}: the retreat keeps the Earth in the frame; the Earth and the Moon are in it together (>= 250 ms)`, () => {
        const inFrame = (p, margin = 0) => p.ahead && p.x >= margin && p.x <= screen.w - margin && p.y >= margin && p.y <= screen.h - margin;
        for (let t = momentStart('retreat'); t < momentStart('turn'); t += 25) {
          const pose = flightPose(plan, t, frame);
          expect(inFrame(toPx(new THREE.Vector3(), cameraFor(pose, screen), screen))).toBe(true);
        }
        // LOT 101: the turn starts before the retreat ends: the two are in the frame together while it overlaps
        let together = 0;
        for (let t = momentStart('retreat'); t < FLIGHT_TIMELINE.turnEnd; t += 10) {
          const camera = cameraFor(flightPose(plan, t, frame), screen);
          if (inFrame(toPx(new THREE.Vector3(), camera, screen)) && inFrame(toPx(plan.moon, camera, screen))) together += 10;
        }
        expect(together).toBeGreaterThanOrEqual(250);
      });

      it(`${label}: the turn ends on the Sun, centred; the exposure falls with it`, () => {
        const pose = flightPose(plan, momentStart('traverse'), frame);
        const sun = toPx(plan.sun, cameraFor(pose, screen), screen);
        expect(sun.x).toBeCloseTo(screen.w / 2, 6); expect(sun.y).toBeCloseTo(screen.h / 2, 6);
        expect(flightPose(plan, momentStart('turn'), frame).exposure).toBeCloseTo(FLIGHT_EXPOSURE.earth, 9);
        let last = Infinity; // LOT 101: the approach starts during the turn: the exposure only falls, to nearSun
        for (let t = momentStart('turn'); t <= FLIGHT_SETTLE_MS; t += 50) { const e = flightPose(plan, t, frame).exposure; expect(e).toBeLessThanOrEqual(last + 1e-12); last = e; }
        expect(pose.exposure).toBeLessThan(FLIGHT_EXPOSURE.sunInView + 1e-9);
        expect(flightPose(plan, FLIGHT_SETTLE_MS, frame).exposure).toBeCloseTo(FLIGHT_EXPOSURE.nearSun, 9);
      });

      it(`${label}: the crossing runs on a logarithmic scale of distance, straight at the Sun`, () => {
        const c = FLIGHT_TIMELINE.approachStart;
        const travel = guessTarget(screen.w, screen.h);
        const dEnd = arrivalDistance(SUN_R, travel.r, screen.h, screen.fov);
        for (let t = c; t <= FLIGHT_SETTLE_MS; t += 50) {
          const pose = flightPose(plan, t, frame);
          const d = plan.sun.distanceTo(pose.position);
          const share = (Math.log(plan.dStart) - Math.log(d)) / (Math.log(plan.dStart) - Math.log(dEnd));
          expect(share).toBeCloseTo(approachShare(t), 9);
          expect(pose.position.clone().sub(plan.sun).normalize().angleTo(plan.fs.clone().negate())).toBeLessThan(1e-6);
        }
        // the distance falls by a factor of ~50 (1 AU to a few hundred Earth radii): log, not linear
        expect(plan.dStart / dEnd).toBeGreaterThan(30);
      });

      it(`${label}: the arrival puts the Sun exactly on the page's disc (centre, radius); a disc told late is reached too`, () => {
        const page = { cx: screen.w * 0.39, cy: screen.h * 0.62, r: Math.min(screen.w, screen.h) * 0.27 };
        const check = (pose) => {
          const camera = cameraFor(pose, screen);
          const centre = toPx(plan.sun, camera, screen);
          expect(centre.x).toBeCloseTo(page.cx, 6); expect(centre.y).toBeCloseTo(page.cy, 6);
          const d = plan.sun.distanceTo(pose.position);
          const rPx = Math.tan(Math.asin(SUN_R / d)) * (screen.h / 2) / Math.tan(screen.fov * Math.PI / 360);
          expect(rPx).toBeCloseTo(page.r, 6);
          // the limb: a point of the silhouette circle projects at r from the centre
          const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
          const limb = toPx(plan.sun.clone().addScaledVector(up, d * Math.tan(Math.asin(SUN_R / d))), camera, screen);
          expect(Math.hypot(limb.x - centre.x, limb.y - centre.y)).toBeCloseTo(page.r, 4);
        };
        for (const t of [FLIGHT_SETTLE_MS, FLIGHT_TOTAL_MS]) {
          const pose = flightPose(plan, t, { ...frame, travel: page });
          expect(pose.settled).toBe(true);
          check(pose);
        }
        check(flightPose(plan, FLIGHT_SETTLE_MS + 700, { ...frame, travel: guessTarget(screen.w, screen.h), correction: { to: page, k: 1 } }));
        expect(flightPose(plan, FLIGHT_SETTLE_MS - 1, frame).settled).toBe(false);
      });
    }
  }

  it('arrivalDistance is the inverse of the projected radius', () => {
    for (const [r, h, fov] of [[289.32, 1080, 44], [89.24, 844, 64], [10, 500, 30]]) {
      const d = arrivalDistance(SUN_R, r, h, fov);
      expect(Math.tan(Math.asin(SUN_R / d)) * (h / 2) / Math.tan(fov * Math.PI / 360)).toBeCloseTo(r, 9);
    }
  });
});

describe('LOT 100b: the flight module', async () => {
  const flight = await vi.importActual('../src/gateway/sun-flight.js');
  it('?flightStep=N for the frame-by-frame evidence; the Sun at its real distance; provenance of the path and the exposure', () => {
    expect(flight.flightStep('?flightStep=100')).toBe(100);
    expect(flight.flightStep('?flightStep=0')).toBe(0);
    expect(flight.flightStep('?flightStep=x')).toBe(0);
    expect(flight.flightStep('')).toBe(0);
    expect(flight.flightStep('?flightStep=99999')).toBe(1000);
    const e = flight.flightEphemeris(A, new Date('2026-12-15T12:00:00Z'));
    expect(e.sunDistance * flight.EARTH_RADIUS_KM / 149_597_870.7).toBeGreaterThan(0.983); // December: near perihelion
    expect(e.sunDistance * flight.EARTH_RADIUS_KM / 149_597_870.7).toBeLessThan(0.986);
    expect(flight.FLIGHT_PROVENANCE.flightPath).toMatch(/^interpretive/);
    expect(flight.FLIGHT_PROVENANCE.exposure).toMatch(/^interpretive/);
    expect(flight.FLIGHT_PROVENANCE.sunDisc).toMatch(/interpretive surface/);
    expect('earthFrameCamera' in flight).toBe(false);
    const source = text('src/gateway/sun-flight.js');
    expect(source).not.toMatch(/SUN_PLACE_DISTANCE/);
    expect(source).toMatch(/import \{[^}]*flightPose[^}]*\} from '\.\/sun-flight-path\.js'/);
  });

  it('the path module is pure: THREE only, no DOM, no WebGL, no network', () => {
    const source = text('src/gateway/sun-flight-path.js');
    expect([...source.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1])).toEqual(['../../lib/three@0.185.1/build/three.module.js']);
    expect(source).not.toMatch(/document|window|fetch\(|WebGLRenderer/);
  });
});

describe('LOT 100b: the transition (default since LOT 103)', () => {
  let classes;
  beforeEach(() => {
    vi.useFakeTimers();
    flights.length = 0;
    classes = new Set();
    const classList = { add: (...c) => c.forEach((x) => classes.add(x)), remove: (...c) => c.forEach((x) => classes.delete(x)), contains: (x) => classes.has(x) };
    const screen = { classList: { add() {}, remove() {}, contains: () => false }, querySelector: () => ({ textContent: '' }) };
    vi.stubGlobal('document', { body: { classList }, getElementById: (id) => (id === 'loadingScreen' ? screen : null), querySelector: () => ({ tag: 'iframe' }) });
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }), location: { search: '' }, WebGLRenderingContext: function WebGLRenderingContext() {}, setTimeout: (...a) => setTimeout(...a), clearTimeout: (t) => clearTimeout(t) });
    vi.stubGlobal('requestAnimationFrame', (cb) => setTimeout(cb, 0));
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('the text and the bar go when the flight turns (before the arrival); the class is gone with the flight; a stale flight changes nothing', async () => {
    const { PORTAL_TRANSITION, createAtlasTransition } = await import('../src/gateway/portal-transition.js');
    const transition = createAtlasTransition();
    const sun = platformRegistry.getObservatory('living-sun');
    void transition.enter(sun, 'solar');
    await vi.advanceTimersByTimeAsync(0);
    expect(flights).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(PORTAL_TRANSITION.enterMs);
    let revealed = false;
    void transition.beforeReveal(() => Promise.resolve()).then(() => { revealed = true; });
    await vi.advanceTimersByTimeAsync(100);
    expect(classes.has('portal-mark-off')).toBe(false);
    flights[0].onTextOut(); // the flight turns towards the Sun
    expect(classes.has('portal-mark-off')).toBe(true);
    expect(classes.has('portal-flight-clear')).toBe(true);
    expect(revealed).toBe(false); // the arrival (showFinal) is still to come
    await vi.advanceTimersByTimeAsync(5000 + PORTAL_TRANSITION.markFadeMs);
    expect(revealed).toBe(true);
    await vi.advanceTimersByTimeAsync(1000); // disposed after the reveal: the class goes with it
    expect(flights[0].dispose).toHaveBeenCalledTimes(1);
    expect(classes.has('portal-flight-clear')).toBe(false);
    // a new entry: the old flight's late callback does nothing
    void transition.enter(sun, 'solar');
    await vi.advanceTimersByTimeAsync(0);
    expect(flights).toHaveLength(2);
    classes.delete('portal-mark-off');
    flights[0].onTextOut();
    expect(classes.has('portal-mark-off')).toBe(false);
    expect(classes.has('portal-flight-clear')).toBe(false);
    transition.beginReturn('solar'); // a return disposes the flight and its class
    expect(flights[1].dispose).toHaveBeenCalledTimes(1);
    flights[1].onTextOut();
    expect(classes.has('portal-flight-clear')).toBe(false);
    transition.dispose();
  });

  it('the bar rule exists only under the flight class; without the flag nothing sets it', () => {
    const css = text('styles/main.css');
    const rules = css.split('\n').filter((line) => line.includes('portal-flight-clear'));
    expect(rules).toEqual([
      '    body.portal-flight-clear #loadingScreen .loading-bar{opacity:0;transition:opacity .35s ease;}',
      // LOT 103b: a skip, the text and the bar at once (still only under the flight class)
      '    body.portal-flight-clear.portal-flight-skip #loadingScreen .loading-mark,body.portal-flight-clear.portal-flight-skip #loadingScreen .loading-bar{opacity:0;transition:none;}',
    ]);
    const source = text('src/gateway/portal-transition.js');
    expect((source.match(/portal-flight-clear/g) || []).length).toBe(3); // added in onTextOut and onSkip (LOT 103b), removed in dropFlight
  });
});
