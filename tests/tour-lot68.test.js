// LOT 68: the rhythm of the flight (the Earth's angular diameter grows exponentially) and the slot that waits for a match drawn whole.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as A from '../lib/astronomy-engine@2.1.19/esm/astronomy.js';
import { TOUR_TIMING } from '../dev/tour/director.js';
import { cruise, earthDiameter, MOON_TIMELINE, moonPose, terminatorPosition } from '../dev/tour/moon/moon-camera.js';
import { MOON_RADIUS_KM, moonState } from '../dev/tour/moon/moon-ephemeris.js';
import * as V from '../dev/tour/moon/vec.js';

const { flightAt, end } = MOON_TIMELINE;
const STATES = ['2027-01-02T09:00:00Z', '2027-01-02T15:00:00Z', '2027-01-02T18:00:00Z'].map((t) => moonState(A, new Date(t)));
const diameter = (state, T, portrait = false) => earthDiameter(V.length(moonPose(state, T, portrait).position));

describe('LOT 68: the flight', () => {
  it('log(angular diameter) is linear in time, eased in the first and last 0.3 s only', () => {
    for (const state of STATES) {
      const rate = (T) => (Math.log(diameter(state, T + 0.005)) - Math.log(diameter(state, T - 0.005))) / 0.01;
      const mid = rate(7);
      for (let T = flightAt + 0.31; T <= end - 0.31; T += 0.1) expect(rate(T)).toBeCloseTo(mid, 5);
      for (let T = flightAt + 0.02; T < end - 0.01; T += 0.05) { expect(rate(T)).toBeGreaterThan(0); expect(rate(T)).toBeLessThan(mid + 1e-4); }
      expect(diameter(state, 7.025) / Math.sqrt(diameter(state, flightAt) * diameter(state, end))).toBeCloseTo(1, 6);
    }
    expect([cruise(0, 0.1), cruise(0.5, 0.1), cruise(1, 0.1)]).toEqual([0, expect.closeTo(0.5, 12), 1]);
  });

  it('the turn is spread over the whole flight (frame and place around the Earth)', () => {
    const state = STATES[1]; const to = V.unit(terminatorPosition(state));
    const left = (T) => Math.acos(Math.min(1, V.dot(V.unit(moonPose(state, T).position), to)));
    for (const [T, part] of [[6, 0.8], [7.025, 0.5], [8, 0.2]]) expect(left(T) / left(flightAt)).toBeCloseTo(part, 1);
    let previous = moonPose(state, flightAt).quaternion;
    for (let T = flightAt + 0.1; T <= end; T += 0.1) {
      const q = moonPose(state, T).quaternion; const rate = (2 * Math.acos(Math.min(1, Math.abs(q.reduce((a, x, i) => a + x * previous[i], 0))))) / V.DEG / 0.1; previous = q;
      expect(rate, `${T}`).toBeLessThan(60); if (T > flightAt + 0.4 && T < end - 0.3) expect(rate, `${T}`).toBeGreaterThan(25);
    }
  });

  it('no pass through the Moon; the Earth in the frame all the way', () => {
    for (const state of STATES) for (const portrait of [false, true]) {
      for (let T = flightAt; T <= end; T += 0.002) {
        const p = moonPose(state, T, portrait);
        expect(V.length(V.add(p.position, state.moonKm, -1))).toBeGreaterThan(MOON_RADIUS_KM + 50);
        const v = V.rotate(V.conjugate(p.quaternion), V.scale(p.position, -1)); const f = 1 / Math.tan((p.fov * V.DEG) / 2);
        expect(Math.abs((v[0] * f) / (portrait ? 9 / 16 : 16 / 9) / -v[2])).toBeLessThan(0.9); expect(Math.abs((v[1] * f) / -v[2])).toBeLessThan(0.9);
      }
    }
  });
});

describe('LOT 68: the match crossfade', () => {
  it('the waiting slot is drawn whole at no more than one level of 255; the old one is removed well after', () => {
    const slots = fs.readFileSync(fileURLToPath(new URL('../dev/tour/slots.js', import.meta.url)), 'utf8');
    const opacity = Number(/MATCH_WAIT_OPACITY = ([\d.]+)/.exec(slots)[1]);
    expect(opacity).toBeGreaterThan(0); expect(opacity * 255).toBeLessThanOrEqual(1.02 + 1e-9);
    expect(slots).toMatch(/if \(away\) el\.style\.clipPath/);
    expect(TOUR_TIMING.matchHoldSec).toBeGreaterThanOrEqual(1); // the removal of the old page (memory freed at once) is clear of the crossfade
  });
});
