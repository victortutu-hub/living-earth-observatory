// LOT 69: leaving the Moon: ln(distance to the Moon / distance to the Earth) is linear in time, and the Moon leaves the frame in view.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as A from '../lib/astronomy-engine@2.1.19/esm/astronomy.js';
import { cruise, FLIGHT, fromBipolar, MOON_TIMELINE, moonPose, shotPose, terminatorPosition, toBipolar } from '../dev/tour/moon/moon-camera.js';
import { createTourAdapter } from '../dev/tour/adapters/moon-tour-adapter.js';
import { TOUR_TIMING } from '../dev/tour/director.js';
import { GRADUAL_RELEASE_MS, RELEASE_CUE_SEC } from '../dev/tour/slots.js';
import { MOON_RADIUS_KM, moonState } from '../dev/tour/moon/moon-ephemeris.js';
import * as V from '../dev/tour/moon/vec.js';

const { flightAt, end } = MOON_TIMELINE;
const STATES = ['2027-01-02T09:00:00Z', '2027-01-02T15:00:00Z', '2027-01-02T18:00:00Z'].map((t) => moonState(A, new Date(t)));
const u = (state, T, portrait) => toBipolar(state, moonPose(state, T, portrait).position).u;
const rate = (a, b, dt) => (2 * Math.acos(Math.min(1, Math.abs(a.reduce((s, x, i) => s + x * b[i], 0))))) / V.DEG / dt;

/** The highest pixel of the Moon's limb in a 1920 x 1080 frame, or null when the limb is out of it. */
function limbTop(state, T) {
  const p = moonPose(state, T); const W = 1920; const H = 1080; const f = 1 / Math.tan((p.fov * V.DEG) / 2);
  const m = V.rotate(V.conjugate(p.quaternion), V.add(state.moonKm, p.position, -1)); const n = V.unit(m); const rho = Math.asin(MOON_RADIUS_KM / V.length(m));
  const a = V.unit(V.cross(n, [0.3, 0.5, 0.8])); const b = V.cross(n, a); let top = null;
  for (let i = 0; i < 3600; i++) {
    const w = (i * V.DEG) / 10; const v = V.add(V.scale(n, Math.cos(rho)), V.add(V.scale(a, Math.cos(w)), b, Math.sin(w)), Math.sin(rho));
    if (v[2] > -1e-4) continue;
    const x = (((v[0] * f * H) / W / -v[2] + 1) / 2) * W; const y = ((1 - (v[1] * f) / -v[2]) / 2) * H;
    if (x >= 0 && x <= W && y >= 0 && y <= H && (top === null || y < top)) top = y;
  }
  return top;
}

describe('LOT 69: the flight', () => {
  it('bipolar coordinates and back', () => {
    for (const state of STATES) for (const p of [terminatorPosition(state), moonPose(state, 3).position, moonPose(state, 7).position]) expect(V.length(V.add(fromBipolar(state, toBipolar(state, p)), p, -1))).toBeLessThan(0.001);
  });

  it('u is linear in time between a 1 s departure and a 0.3 s arrival, and always grows', () => {
    expect([FLIGHT.rampInSec, FLIGHT.rampOutSec]).toEqual([1, 0.3]);
    for (const state of STATES) for (const portrait of [false, true]) {
      const speed = (T) => (u(state, T + 0.005, portrait) - u(state, T - 0.005, portrait)) / 0.01; const mid = speed(7);
      for (let T = flightAt + 1.01; T < end - 0.31; T += 0.1) expect(speed(T), `${T}`).toBeCloseTo(mid, 4);
      for (let T = flightAt + 0.02; T < end - 0.01; T += 0.05) { expect(speed(T)).toBeGreaterThan(0); expect(speed(T)).toBeLessThan(mid + 1e-3); }
    }
    expect([cruise(0, 0.2, 0.1), cruise(0.5, 0.1), cruise(1, 0.2, 0.1)]).toEqual([0, expect.closeTo(0.5, 12), 1]);
  });

  it('no jump of speed at 5.10 s: the opening move goes on into the flight', () => {
    const h = 0.001;
    for (const state of STATES) for (const portrait of [false, true]) {
      const at = (T) => moonPose(state, T, portrait); const speed = (x, y) => V.length(V.add(at(y).position, at(x).position, -1)) / (y - x);
      expect(speed(flightAt - h, flightAt)).toBeGreaterThan(0.5); // km/s: still moving
      const before = V.scale(V.add(at(flightAt).position, at(flightAt - h).position, -1), 1 / h); const after = V.scale(V.add(at(flightAt + h).position, at(flightAt).position, -1), 1 / h);
      expect(V.length(V.add(after, before, -1))).toBeLessThan(25); // km/s, 1 ms into a ramp that reaches thousands: tends to 0 with h
      const turn = (x, y) => rate(at(x).quaternion, at(y).quaternion, y - x);
      expect(Math.abs(turn(flightAt, flightAt + h) - turn(flightAt - h, flightAt))).toBeLessThan(3);
      expect(Math.abs((at(flightAt + h).fov - at(flightAt).fov) - (at(flightAt).fov - at(flightAt - h).fov)) / h).toBeLessThan(0.5);
    }
    expect(shotPose(STATES[1], 0).fov).toBe(27);
  });

  it('the limb of the Moon stays in the frame for 30 frames after 5.10 s, moves one way, at most 60 px per frame', () => {
    for (const state of STATES) {
      let previous = limbTop(state, flightAt); let frames = 0;
      for (let i = 1; i < 60; i++) {
        const y = limbTop(state, flightAt + i / 30);
        if (y === null) break;
        expect(y).toBeLessThanOrEqual(previous + 0.5); expect(previous - y).toBeLessThan(60); previous = y; frames += 1;
      }
      expect(frames).toBeGreaterThanOrEqual(30);
    }
  });

  it('the turn of the frame is uniform', () => {
    for (const state of STATES) for (const portrait of [false, true]) {
      let previous = moonPose(state, flightAt + 0.5, portrait).quaternion;
      for (let T = flightAt + 0.6; T <= end - 0.35; T += 0.1) {
        const q = moonPose(state, T, portrait).quaternion; const r = rate(previous, q, 0.1); previous = q;
        // LOT 72: the portrait adds a roll so that the Moon leaves at the top (tour-lot72.test.js): not uniform, within 30-90 degrees/s.
        if (portrait) { expect(r, `${T}`).toBeGreaterThan(30); expect(r, `${T}`).toBeLessThan(90); continue; }
        expect(r, `${T}`).toBeGreaterThan(45); expect(r, `${T}`).toBeLessThan(68);
      }
    }
  });
});

describe('LOT 69: the removal of the Moon page', () => {
  it('what only the Moon needs is released in steps, while the Moon is not drawn', () => {
    const scene = fs.readFileSync(fileURLToPath(new URL('../dev/tour/moon/moon-scene.js', import.meta.url)), 'utf8');
    const fromT = Number(/RELEASE = Object\.freeze\(\{ fromT: ([\d.]+)/.exec(scene)[1]); const drawn = Number(/MOON_DRAWN_KM = (\d+)/.exec(scene)[1]);
    for (const state of STATES) for (const portrait of [false, true]) {
      for (let T = fromT; T <= end; T += 0.05) expect(V.length(V.add(moonPose(state, T, portrait).position, state.moonKm, -1))).toBeGreaterThan(drawn);
    }
    expect(scene).toMatch(/moonOnly\[released\+\+\]\.dispose\(\)/);
  });
});

describe('LOT 69: the slot', () => {
  afterEach(() => vi.unstubAllGlobals());
  const read = (f) => fs.readFileSync(fileURLToPath(new URL(`../dev/tour/${f}`, import.meta.url)), 'utf8');
  it('only the page left behind by a match is removed in steps, before the next cut at 16 s', () => {
    expect(read('director.js')).toMatch(/T\.matchSec \+ T\.matchHoldSec, true\)/);
    expect(read('slots.js')).toMatch(/if \(gradual && module === 'moon'\)/);
    expect(8.95 + TOUR_TIMING.matchSec + TOUR_TIMING.matchHoldSec + GRADUAL_RELEASE_MS / 1000).toBeLessThan(15.8);
    expect(RELEASE_CUE_SEC).toBeGreaterThan(100);
  });
  it('the Moon page releases its memory on that cue, and only then', () => {
    vi.stubGlobal('requestAnimationFrame', (f) => setTimeout(f, 0));
    const calls = []; const scene = { date: new Date(), release: () => calls.push('release'), play: () => calls.push('play'), hold() {} };
    const a = createTourAdapter({ ready: Promise.resolve(scene) });
    a.cue(RELEASE_CUE_SEC); expect(calls).toEqual([]); // no scene yet: nothing to give back
    return a.applyPreset({ id: 'flight' }).then(() => { a.cue(3); a.cue(RELEASE_CUE_SEC); expect(calls).toEqual(['play', 'release']); });
  });
});
