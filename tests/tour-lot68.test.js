// LOT 68: the flight (its rhythm since LOT 69: tour-lot69.test.js) and the slot that waits for a match drawn whole.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as A from '../lib/astronomy-engine@2.1.19/esm/astronomy.js';
import { TOUR_TIMING } from '../dev/tour/director.js';
import { MOON_TIMELINE, moonPose } from '../dev/tour/moon/moon-camera.js';
import { MOON_RADIUS_KM, moonState } from '../dev/tour/moon/moon-ephemeris.js';
import * as V from '../dev/tour/moon/vec.js';

const { flightAt, end } = MOON_TIMELINE;
const STATES = ['2027-01-02T09:00:00Z', '2027-01-02T15:00:00Z', '2027-01-02T18:00:00Z'].map((t) => moonState(A, new Date(t)));

describe('LOT 68: the flight', () => {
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
