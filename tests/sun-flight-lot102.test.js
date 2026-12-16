// LOT 102 (FLY-04): what the flight says about itself. (1) A provenance line per moment (Earth observed, Blue Marble not
// VIIRS, lighting computed; path and distance a stylisation, log scale; the Sun observed, SDO AIA <channel>), in a
// corner clear of the arriving disc, contrast >= 4.5. (2) The real distance left to the Sun and the light time to the
// Earth, in step with the camera on the path; the Earth-Sun distance at arrival. (3) The planets within 5 deg of the
// direction of travel (Astronomy Engine). Values checked against Astronomy Engine. No network, no WebGL.
// LOT 103 (FLY-05): the long lines became short tags + one row of figures (hudRows; see sun-flight-lot103.test.js);
// the Earth-Sun distance at arrival is no longer shown in flight. The checks of the values stay, on the new rows.
import fs from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import * as A from '../lib/astronomy-engine@2.1.19/esm/astronomy.js';
import * as THREE from '../lib/three@0.185.1/build/three.module.js';
import {
  FLIGHT_SETTLE_MS, FLIGHT_TIMELINE, HUD_PLANET_MAX_DEG, LIGHT_KM_S, arrivalDistance, contrastRatio, flightPlan, flightPose,
  formatLightShort, formatMillionKm, hudCorner, hudRows, hudStage, planetLabelPlacement, planetsAhead, rectMeetsCircle,
} from '../src/gateway/sun-flight-path.js';

const flight = await vi.importActual('../src/gateway/sun-flight.js');
const text = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const EARTH_KM = 6378.137;
const AU = 149_597_870.7;
const SUN_R = 696_000 / EARTH_KM;
const MOON_R = 1737.4 / EARTH_KM;
const SCREENS = [{ name: 'desktop', w: 1920, h: 1080, fov: 44, page: { cx: 747, cy: 671.62, r: 289.32 } }, { name: 'mobile', w: 390, h: 844, fov: 64, page: { cx: 195, cy: 300.07, r: 89.24 } }];
const DATES = ['2026-12-16T05:20:00Z', '2026-06-21T12:00:00Z', '2027-03-20T18:00:00Z', '2026-09-10T08:00:00Z', '2027-01-05T20:00:00Z'].map((d) => new Date(d));

function sceneAt(date) {
  const eph = flight.flightEphemeris(A, date);
  const pole = A.RotateVector(A.Rotation_EQD_EQJ(eph.time), new A.Vector(0, 0, 1, eph.time));
  return { eph, scene: { sunDir: eph.sunDir, sunDistance: eph.sunDistance, sunRadius: SUN_R, moon: eph.moon, moonRadius: MOON_R, north: { x: pole.x, y: pole.y, z: pole.z } } };
}

describe('LOT 102: the provenance line', () => {
  it('changes with the moment: the Earth until the turn, the path, the Sun once its image carries the disc', () => {
    expect(hudStage(0)).toBe('earth');
    expect(hudStage(FLIGHT_TIMELINE.turnStart - 1)).toBe('earth');
    expect(hudStage(FLIGHT_TIMELINE.turnStart)).toBe('path');
    expect(hudStage(6000, 0.49)).toBe('path');
    expect(hudStage(6000, 0.5)).toBe('sun');
    expect(hudRows(0).rows[0]).toEqual([{ kind: 'observed', text: 'Earth · NASA Blue Marble, not VIIRS' }, { kind: 'computed', text: 'sunlight at the scene time' }]);
    expect(hudRows(FLIGHT_TIMELINE.turnStart).rows[0]).toEqual([{ kind: 'stylisation', text: 'distance compressed (log scale)' }]);
    expect(hudRows(6000, { imageShare: 1, channel: 'SDO AIA 171 Å', observedAt: '2026-12-16T05:19:57.350Z' }).rows[0][1]).toEqual({ kind: 'observed', text: 'SDO AIA 171 Å · 05:19 UTC' });
    expect(hudRows(6000, { imageShare: 1 }).rows[0][1].text).toBe('SDO, channel not told'); // never a made-up channel
  });

  it('the channel is the page\'s instrument (#sunStage data-instrument)', () => {
    expect(flight.channelLabel('aia171')).toBe('SDO AIA 171 Å');
    expect(flight.channelLabel('aia304')).toBe('SDO AIA 304 Å');
    expect(flight.channelLabel('hmiContinuum')).toBe('SDO HMI Continuum');
    expect(flight.channelLabel('nope')).toBeNull();
    expect(text('src/gateway/sun-flight.js')).toMatch(/channel: channelLabel\(stage\.dataset\.instrument\)/);
  });

  it('contrast >= 4.5: the box colours of the module, over a white frame and over a black one', () => {
    const source = text('src/gateway/sun-flight.js');
    expect(source).toMatch(/background:rgba\(\$\{HUD_BOX\.background\.join\(','\)\},\$\{HUD_BOX\.alpha\}\);color:\$\{HUD_BOX\.ink\};/);
    const [r, g, b] = flight.HUD_BOX.background;
    const { alpha } = flight.HUD_BOX;
    const ink = flight.HUD_BOX.ink.slice(1).match(/../g).map((h) => parseInt(h, 16));
    const over = (under) => [r, g, b].map((c, i) => c * alpha + under[i] * (1 - alpha));
    expect(contrastRatio(ink, over([255, 255, 255]))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(ink, over([0, 0, 0]))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio([255, 255, 255], [0, 0, 0])).toBeCloseTo(21, 6);
    expect(contrastRatio([118, 118, 118], [255, 255, 255])).toBeCloseTo(4.54, 2); // WCAG reference grey
  });

  it('reduced motion inside the module: the page\'s drawing is shown at once (opacity set after render, which sets it from the clock)', () => {
    const source = text('src/gateway/sun-flight.js');
    expect(source).toMatch(/safeRender\(\); finalWrap\.style\.opacity = '1'; end\(true\);/);
    expect(source).not.toMatch(/finalWrap\.style\.opacity = '1'; (safeR|r)ender\(\);/);
  });

  it('the corner: clear of the page\'s arriving disc on both screens; it moves when the disc would be under it', () => {
    for (const s of SCREENS) {
      const box = { w: Math.min(s.w - 24, 420), h: 64 };
      const placed = hudCorner(box, { width: s.w, height: s.h }, s.page);
      expect(placed.corner).toBe('bottom-left');
      expect(placed.clearOfDisc).toBe(true);
      expect(rectMeetsCircle({ left: placed.x, top: placed.y, right: placed.x + box.w, bottom: placed.y + box.h }, s.page)).toBe(false);
    }
    const low = hudCorner({ w: 300, h: 60 }, { width: 800, height: 600 }, { cx: 150, cy: 560, r: 80 });
    expect(low.corner).toBe('top-left');
    const blocked = hudCorner({ w: 300, h: 60 }, { width: 800, height: 600 }, { cx: 400, cy: 300, r: 50 }, { obstacles: [{ left: 0, top: 500, right: 800, bottom: 600 }] });
    expect(blocked.corner).toBe('top-left');
    // it stays where it is while clear (no jumping as the box grows a line), and leaves only when the disc reaches it
    expect(hudCorner({ w: 300, h: 90 }, { width: 800, height: 600 }, { cx: 400, cy: 300, r: 50 }, { prefer: 'top-right' }).corner).toBe('top-right');
    expect(hudCorner({ w: 300, h: 60 }, { width: 800, height: 600 }, { cx: 700, cy: 40, r: 60 }, { prefer: 'top-right' }).corner).toBe('bottom-left');
  });

  it('the module keeps the corner and passes only the arriving disc (the flight frames have no page header or footer)', () => {
    expect(text('src/gateway/sun-flight.js')).toMatch(/hudCorner\(\{ w: hudBox\.offsetWidth, h: hudBox\.offsetHeight \}, \{ width, height \}, target \|\| travel \|\| guessTarget\(width, height\), \{ prefer: hudCornerName, obstacles: \[skipBox\] \}\)/);
  });
});

describe('LOT 102: distance and light time, against Astronomy Engine', () => {
  it('formats (LOT 103, short): 1 au of light is 8 min 19 s; distances in million km', () => {
    expect(formatLightShort(AU / LIGHT_KM_S)).toBe('8 min 19 s');
    expect(formatLightShort(42.34)).toBe('42 s');
    expect(formatLightShort(59.6)).toBe('1 min 0 s');
    expect(formatMillionKm(AU)).toBe('149.6 million km');
    expect(formatMillionKm(AU, true)).toBe('149.6M km');
    expect(formatMillionKm(812_449)).toBe('812 400 km');
  });

  for (const date of DATES) {
    const label = date.toISOString().slice(0, 10);
    it(`${label}: the Earth-Sun distance of the scene is Astronomy Engine's; its light time is d / c`, () => {
      const { eph } = sceneAt(date);
      const km = eph.sunDistance * EARTH_KM;
      const geo = A.GeoVector(A.Body.Sun, eph.time, true);
      expect(Math.abs(km - Math.hypot(geo.x, geo.y, geo.z) * AU)).toBeLessThan(1e-3);
      expect(Math.abs(km - A.HelioDistance(A.Body.Earth, eph.time) * AU)).toBeLessThan(2000); // independent route, < 2000 km
      expect(Number(flight.flightEphemeris(A, date).sunDistance * EARTH_KM)).toBeCloseTo(km, 6);
      expect(km / LIGHT_KM_S).toBeGreaterThan(8 * 60 + 9); expect(km / LIGHT_KM_S).toBeLessThan(8 * 60 + 28); // perihelion..aphelion
    });

    for (const s of SCREENS) {
      it(`${label} ${s.name}: the counter is the camera's real distance, in step with the path, down to the arrival distance`, () => {
        const { scene, eph } = sceneAt(date);
        const plan = flightPlan(scene, { fovDeg: s.fov, aspect: s.w / s.h });
        const frame = { width: s.w, height: s.h, travel: s.page };
        expect(hudRows(FLIGHT_TIMELINE.approachStart - 1, { cameraSunKm: 1, cameraEarthKm: 1 }).rows).toHaveLength(1); // no figures yet
        let last = Infinity;
        for (let t = FLIGHT_TIMELINE.approachStart; t <= FLIGHT_SETTLE_MS; t += 50) {
          const pose = flightPose(plan, t, frame);
          const cameraSunKm = pose.sunDistance * EARTH_KM;
          expect(Math.abs(cameraSunKm - plan.sun.distanceTo(pose.position) * EARTH_KM)).toBeLessThan(1e-3);
          expect(cameraSunKm).toBeLessThanOrEqual(last + 1e-6);
          last = cameraSunKm;
          const cameraEarthKm = pose.position.length() * EARTH_KM;
          const { rows } = hudRows(t, { cameraSunKm, cameraEarthKm, compact: s.w < 560 });
          expect(rows).toHaveLength(2);
          expect(rows[1]).toEqual([{ kind: 'computed', text: s.w < 560
            ? `${formatMillionKm(cameraSunKm, true)} to the Sun · light to Earth ${formatLightShort(cameraEarthKm / LIGHT_KM_S)}`
            : `${formatMillionKm(cameraSunKm)} to the Sun · light to the Earth ${formatLightShort(cameraEarthKm / LIGHT_KM_S)}` }]);
          expect(eph.sunDistance).toBeGreaterThan(0);
        }
        expect(last).toBeCloseTo(arrivalDistance(SUN_R, s.page.r, s.h, s.fov) * EARTH_KM, 3); // on the page's disc
      });
    }
  }
});

describe('LOT 102: the planets near the direction of travel', () => {
  it('flightPlanets: Astronomy Engine geocentric positions at the scene time, in Earth radii', () => {
    const time = A.MakeTime(DATES[0]);
    const planets = flight.flightPlanets(A, time);
    expect(planets.map((p) => p.name)).toEqual(['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune']);
    const venus = A.GeoVector(A.Body.Venus, time, true);
    expect(planets[1].position.x * EARTH_KM / AU).toBeCloseTo(venus.x, 12);
  });

  it('planetsAhead: within 5 deg of the line, nearest first; behind the disc is hidden', () => {
    const { scene } = sceneAt(DATES[0]);
    const plan = flightPlan(scene, { fovDeg: 44, aspect: 16 / 9 });
    const along = (k, offDeg = 0) => {
      const side = new THREE.Vector3().crossVectors(plan.fs, plan.north).normalize();
      const dir = plan.fs.clone().applyAxisAngle(side, offDeg * Math.PI / 180);
      return plan.p1.clone().addScaledVector(dir, k * plan.dStart);
    };
    const list = planetsAhead(plan, plan.p1, [
      { name: 'on-line', position: along(0.5) }, { name: 'off4', position: along(0.5, 4) }, { name: 'off6', position: along(0.5, 6) },
      { name: 'behind', position: along(1.5) },
    ]);
    expect(HUD_PLANET_MAX_DEG).toBe(5);
    expect(list.map((p) => p.name)).toEqual(['on-line', 'behind', 'off4']);
    expect(list.find((p) => p.name === 'behind').hiddenBySun).toBe(true);
    expect(list.find((p) => p.name === 'on-line').hiddenBySun).toBe(false);
  });

  it('planet labels: away from the Sun, on the screen, never over the disc (cases seen in the browser, LOT 102)', () => {
    const label = { w: 113, h: 18 };
    const meets = (at, p, disc) => rectMeetsCircle({ left: at.x + p.left, top: at.y + p.top, right: at.x + p.left + label.w, bottom: at.y + p.top + label.h }, disc);
    const cases = [
      { at: { x: 857, y: 534 }, view: { width: 1920, height: 1080 }, disc: { cx: 960, cy: 540, r: 86.6 }, side: 'left' }, // Neptune, desktop 4.6 s
      { at: { x: 8, y: 685 }, view: { width: 390, height: 844 }, disc: { cx: 66.4, cy: 686.2, r: 5.1 }, side: 'above' }, // Neptune, mobile 3.0 s
      { at: { x: 82, y: 549 }, view: { width: 390, height: 844 }, disc: { cx: 136.5, cy: 550.5, r: 6 }, side: 'above' }, // mobile 3.1 s
      { at: { x: 1041, y: 42 }, view: { width: 1920, height: 1080 }, disc: { cx: 1139, cy: -13.6, r: 10.8 }, side: 'left' }, // Mercury
      { at: { x: 300, y: 300 }, view: { width: 1920, height: 1080 }, disc: { cx: NaN, cy: NaN, r: 0 }, side: 'right' }, // no disc ahead
    ];
    for (const c of cases) {
      const p = planetLabelPlacement(c.at, label, c.view, c.disc);
      expect(p.side).toBe(c.side);
      expect(p.clear).toBe(true);
      expect(c.at.x + p.left).toBeGreaterThanOrEqual(0); expect(c.at.x + p.left + label.w).toBeLessThanOrEqual(c.view.width);
      if (Number.isFinite(c.disc.cx)) expect(meets(c.at, p, c.disc)).toBe(false);
    }
    // Neptune, desktop 3.0 s: the away side (left) runs into the provenance box at the bottom left; with a narrower box
    // the label goes above; with the box measured in the browser (to x = 540) nothing is clear: no marker that frame
    const nep = (right) => planetLabelPlacement({ x: 591, y: 1057 }, label, { width: 1920, height: 1080 }, { cx: 705.1, cy: 1064.2, r: 10.6 }, [{ left: 12, top: 1026, right, bottom: 1068 }]);
    expect(nep(513)).toMatchObject({ clear: true, side: 'above' });
    expect(nep(540).clear).toBe(false);
    expect(text('src/gateway/sun-flight.js')).toMatch(/mark\.style\.visibility = placed\.clear \? 'visible' : 'hidden';/);
    // nowhere clear: kept on the screen
    const forced = planetLabelPlacement({ x: 5, y: 5 }, label, { width: 120, height: 30 }, { cx: 60, cy: 15, r: 40 });
    expect(forced.clear).toBe(false);
    expect(5 + forced.left).toBeGreaterThanOrEqual(0); expect(5 + forced.left + label.w).toBeLessThanOrEqual(120);
  });

  it('the five dates: Neptune near the line on 2027-03-20, Mercury on 2027-01-05, none on the other three', () => {
    const near = DATES.map((date) => {
      const { scene, eph } = sceneAt(date);
      const plan = flightPlan(scene, { fovDeg: 44, aspect: 16 / 9 });
      const planets = flight.flightPlanets(A, eph.time);
      const names = new Set();
      for (let t = FLIGHT_TIMELINE.approachStart; t <= FLIGHT_SETTLE_MS; t += 20) {
        const pose = flightPose(plan, t, { width: 1920, height: 1080, travel: SCREENS[0].page });
        planetsAhead(plan, pose.position, planets).filter((p) => !p.hiddenBySun).forEach((p) => names.add(p.name));
      }
      return [...names];
    });
    expect(near).toEqual([[], [], ['Neptune'], [], ['Mercury']]);
  });

  it('the module: markers only during the approach, never on the disc nor under the box; provenance entries', () => {
    const source = text('src/gateway/sun-flight.js');
    expect(source).toMatch(/if \(clock >= FLIGHT_TIMELINE\.approachStart && fade < 1\)/);
    expect(source).toMatch(/sunDisc\.r \* HUD_PLANET_CLEAR_RADII/);
    expect(source).toMatch(/never under the box/);
    expect(source).toMatch(/planetLabelPlacement\(at, \{ w: label\.offsetWidth, h: label\.offsetHeight \}, \{ width, height \}, sunDisc, \[rect\]\)/);
    // Neptune lies ~7e5 Earth radii away, beyond the camera's far plane (~7e4): its direction is projected, not its point
    expect(source).toMatch(/\.setLength\(Math\.min\(ahead\.distance, camera\.far \* 0\.5\)\)\.add\(camera\.position\)\.project\(camera\)/);
    expect(source).toMatch(/label\.textContent = `\$\{name\} · computed`/);
    expect(flight.FLIGHT_PROVENANCE.flightPath).toMatch(/^interpretive \(stylisation:.*log scale/);
    expect(flight.FLIGHT_PROVENANCE.distanceCounter).toMatch(/^physical-model \(computed/);
    expect(flight.FLIGHT_PROVENANCE.earthSunDistance).toBeUndefined(); // LOT 103: no longer shown in flight
    expect(flight.FLIGHT_PROVENANCE.planets).toMatch(/^physical-model \(computed.*5 deg/);
  });
});
