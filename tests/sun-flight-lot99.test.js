// LOT 99 (FLY-01): the static scene of the flight towards the Sun. (1) Frozen clip: with or without ?flight=1, the
// transitions of Living Earth (hero functions), Living Protein, Living Himalaya and of Living Sun without the flag are
// step for step those of HEAD (a14cfdf, copied unchanged in tests/fixtures/portal-transition-head-lot97.js).
// (2) With the flag, Living Sun only: the flight is made at the entry, its final frame comes before the text leaves,
// it is disposed on every exit. (3) The pure geometry of the scene. No network, no WebGL.
// LOT 103 (FLY-05): the flight is the default on Living Sun; the frozen clip now holds for Protein, Himalaya and Earth
// whatever the search, and for Living Sun with ?flight=0, with reduced motion and without WebGL.
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as A from '../lib/astronomy-engine@2.1.19/esm/astronomy.js';
import { platformRegistry } from '../src/core/platform-registry.js';

const flightCalls = [];
vi.mock('../src/gateway/sun-flight.js', () => ({
  createSunFlight: ({ host }) => {
    const flight = {
      host,
      showFinal: vi.fn(async (frame) => { flightCalls.push(['showFinal', frame]); await new Promise((r) => setTimeout(r, 250)); flightCalls.push(['final-shown']); }),
      dispose: vi.fn(() => flightCalls.push(['dispose'])),
    };
    flightCalls.push(['create', host]);
    return flight;
  },
}));

const text = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const timers = { setTimeout: (...a) => setTimeout(...a), clearTimeout: (t) => clearTimeout(t) };
beforeEach(() => { vi.useFakeTimers(); flightCalls.length = 0; });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** A page whose every visible change is logged with its time. */
function stubPage(search, { webgl = true, reduced = false } = {}) {
  const log = [];
  const t0 = Date.now();
  const at = () => Date.now() - t0;
  const classSet = (name) => {
    const set = new Set();
    return {
      set,
      add: (...c) => c.forEach((x) => { if (!set.has(x)) log.push([at(), name, '+', x]); set.add(x); }),
      remove: (...c) => c.forEach((x) => { if (set.has(x)) log.push([at(), name, '-', x]); set.delete(x); }),
      contains: (x) => set.has(x),
    };
  };
  const body = classSet('body');
  const screenClasses = classSet('screen');
  let markText = 'LUMINOMORPHISM';
  const mark = { get textContent() { return markText; }, set textContent(v) { markText = v; log.push([at(), 'mark', v]); } };
  const screen = { classList: screenClasses, querySelector: (s) => (s === '.loading-mark' ? mark : null) };
  const frame = { tag: 'iframe' };
  vi.stubGlobal('document', { body: { classList: body }, getElementById: (id) => (id === 'loadingScreen' ? screen : null), querySelector: (s) => (s === 'iframe.atlas-observatory-frame' ? frame : null) });
  vi.stubGlobal('window', { matchMedia: () => ({ matches: reduced }), location: { search }, ...timers, ...(webgl ? { WebGLRenderingContext: function WebGLRenderingContext() {} } : {}) });
  vi.stubGlobal('requestAnimationFrame', (cb) => setTimeout(cb, 0));
  return { log, screen, frame };
}

async function runAtlasScenario(module, id, tone, search, opts) {
  const page = stubPage(search, opts);
  const transition = module.createAtlasTransition();
  const opened = transition.enter(platformRegistry.getObservatory(id), tone);
  await vi.advanceTimersByTimeAsync(module.PORTAL_TRANSITION.enterMs);
  page.log.push(['opened', await opened]);
  const revealed = transition.beforeReveal(() => new Promise((r) => setTimeout(r, 300)));
  await vi.advanceTimersByTimeAsync(2000);
  await revealed;
  page.log.push(['revealed']);
  transition.beginReturn(tone);
  await vi.advanceTimersByTimeAsync(500);
  transition.finishReturn(tone);
  await vi.advanceTimersByTimeAsync(3000);
  // a second entry, cancelled by a close
  void transition.enter(platformRegistry.getObservatory(id), tone);
  await vi.advanceTimersByTimeAsync(400);
  transition.dispose();
  await vi.advanceTimersByTimeAsync(3000);
  page.log.push(['timers', vi.getTimerCount()]);
  return page.log;
}

async function runHeroScenario(module, search) {
  const page = stubPage(search);
  const earth = platformRegistry.getObservatory('living-earth');
  page.log.push(['enterMs', module.beginPortalEnter(earth)]);
  await vi.advanceTimersByTimeAsync(100);
  module.showPortalReturn();
  const cancel = module.finishPortalReturn();
  await vi.advanceTimersByTimeAsync(3000);
  cancel();
  return page.log;
}

describe('LOT 99/103: frozen clip - every transition but the Living Sun flight is that of HEAD', () => {
  it('the HEAD copy is the LOT 97 file, unchanged', () => {
    const head = text('tests/fixtures/portal-transition-head-lot97.js');
    expect(head).toMatch(/^\/\/ LOT 89: the portal transition/);
    expect(head).not.toMatch(/flight/i);
  });

  for (const search of ['', '?flight=1', '?flight=0', '?flight=1&flightHold=end']) {
    for (const [id, tone] of [['living-protein', 'violet'], ['living-himalaya', 'snow']]) {
      it(`${id} (${tone}) with "${search}": the same steps, texts and times as HEAD`, async () => {
        const head = await import('./fixtures/portal-transition-head-lot97.js');
        const now = await import('../src/gateway/portal-transition.js');
        const before = await runAtlasScenario(head, id, tone, search);
        const after = await runAtlasScenario(now, id, tone, search);
        expect(after).toEqual(before);
        expect(before.length).toBeGreaterThan(10);
        expect(flightCalls).toEqual([]);
      });
    }
    it(`Living Earth (hero functions) with "${search}": the same as HEAD`, async () => {
      const head = await import('./fixtures/portal-transition-head-lot97.js');
      const now = await import('../src/gateway/portal-transition.js');
      expect(await runHeroScenario(now, search)).toEqual(await runHeroScenario(head, search));
      expect(flightCalls).toEqual([]);
    });
  }

  it('Living Sun with ?flight=0, with reduced motion or without WebGL: no flight, the golden transition of HEAD', async () => {
    const now = await import('../src/gateway/portal-transition.js');
    const head = await import('./fixtures/portal-transition-head-lot97.js');
    const cases = [['?flight=0', {}], ['?flight=0&flightHold=end', {}], ['', { reduced: true }], ['?flight=1', { reduced: true }], ['', { webgl: false }]];
    for (const [search, opts] of cases) {
      expect(await runAtlasScenario(now, 'living-sun', 'solar', search, opts)).toEqual(await runAtlasScenario(head, 'living-sun', 'solar', search, opts));
    }
    expect(flightCalls).toEqual([]);
  });
});

describe('LOT 99/103: Living Sun, the flight by default', () => {
  it('the flight is made in the overlay at the entry; its final frame comes after the first view and before the text leaves', async () => {
    const { PORTAL_TRANSITION, createAtlasTransition } = await import('../src/gateway/portal-transition.js');
    const page = stubPage('');
    const transition = createAtlasTransition();
    const opened = transition.enter(platformRegistry.getObservatory('living-sun'), 'solar');
    await vi.advanceTimersByTimeAsync(0);
    expect(flightCalls[0]).toEqual(['create', page.screen]);
    await vi.advanceTimersByTimeAsync(PORTAL_TRANSITION.enterMs);
    expect(await opened).toBe(true);
    let done = false;
    void transition.beforeReveal(() => new Promise((r) => setTimeout(r, 300))).then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(300);
    expect(flightCalls.at(-1)).toEqual(['showFinal', page.frame]);
    expect(document.body.classList.contains('portal-mark-off')).toBe(false);
    await vi.advanceTimersByTimeAsync(250);
    expect(flightCalls.at(-1)).toEqual(['final-shown']);
    expect(document.body.classList.contains('portal-mark-off')).toBe(true);
    await vi.advanceTimersByTimeAsync(PORTAL_TRANSITION.markFadeMs);
    expect(done).toBe(true);
    expect(flightCalls.some(([name]) => name === 'dispose')).toBe(false); // the stage fades in over the final frame
    await vi.advanceTimersByTimeAsync(1000);
    expect(flightCalls.filter(([name]) => name === 'dispose')).toHaveLength(1);
    transition.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a close, a return or a new entry disposes it; a close before the module arrives leaves nothing', async () => {
    const { PORTAL_TRANSITION, createAtlasTransition } = await import('../src/gateway/portal-transition.js');
    stubPage('');
    const transition = createAtlasTransition();
    const sun = platformRegistry.getObservatory('living-sun');
    void transition.enter(sun, 'solar');
    transition.dispose(); // before the dynamic import resolved
    await vi.advanceTimersByTimeAsync(PORTAL_TRANSITION.enterMs);
    expect(flightCalls).toEqual([]);
    void transition.enter(sun, 'solar');
    await vi.advanceTimersByTimeAsync(10);
    transition.beginReturn('solar');
    expect(flightCalls.map(([n]) => n)).toEqual(['create', 'dispose']);
    void transition.enter(sun, 'solar');
    await vi.advanceTimersByTimeAsync(10);
    void transition.enter(sun, 'solar');
    await vi.advanceTimersByTimeAsync(10);
    expect(flightCalls.map(([n]) => n)).toEqual(['create', 'dispose', 'create', 'dispose', 'create']);
    transition.dispose();
    expect(flightCalls.at(-1)).toEqual(['dispose']);
  });
});

describe('LOT 99: the geometry of the static scene', async () => {
  const flight = await vi.importActual('../src/gateway/sun-flight.js');
  const date = new Date('2026-12-15T12:00:00Z');

  it('the flag and the evidence holds', () => {
    expect(flight.flightEnabled({ id: 'living-sun' }, '?flight=1')).toBe(true);
    expect(flight.flightEnabled({ id: 'living-sun' }, '?flight=0')).toBe(false);
    expect(flight.flightEnabled({ id: 'living-sun' }, '')).toBe(true); // LOT 103: the default
    expect(flight.flightEnabled({ id: 'living-sun' }, '?flight=true')).toBe(true);
    for (const id of ['living-earth', 'living-protein', 'living-himalaya']) expect(flight.flightEnabled({ id }, '?flight=1')).toBe(false);
    expect(flight.flightHold('?flightHold=end')).toEqual(['end']);
    expect(flight.flightHold('?flightHold=earth,end')).toEqual(['earth', 'end']);
    expect(flight.flightHold('?flightHold=x')).toEqual([]);
    expect(flight.flightHold('')).toEqual([]);
  });

  it('the Earth axes in J2000: orthonormal, the pole near +Z (precession), lon 0 at the sidereal time', () => {
    const time = A.MakeTime(date);
    const [x, y, z] = flight.earthLocalToEqj(A, time);
    const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    for (const v of [x, y, z]) expect(Math.hypot(...v)).toBeCloseTo(1, 12);
    expect(dot(x, y)).toBeCloseTo(0, 12); expect(dot(y, z)).toBeCloseTo(0, 12); expect(dot(x, z)).toBeCloseTo(0, 12);
    const cross = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
    cross.forEach((c, i) => expect(c).toBeCloseTo(z[i], 12)); // right-handed, as the sphere's local frame
    const poleOffsetDeg = Math.acos(y[2]) * 180 / Math.PI; // ~20"/yr of precession in declination: ~0.15 deg in 27 years
    expect(poleOffsetDeg).toBeGreaterThan(0.12); expect(poleOffsetDeg).toBeLessThan(0.18);
    // Greenwich (lon 0) on the equator of date: its right ascension of date is GAST.
    const eqd = A.RotateVector(A.Rotation_EQJ_EQD(time), new A.Vector(...x, time));
    const raHours = ((Math.atan2(eqd.y, eqd.x) * 12 / Math.PI) + 24) % 24;
    expect(raHours).toBeCloseTo(A.SiderealTime(time), 9);
  });

  it('Sun and Moon at the scene time, as Astronomy Engine gives them', () => {
    const e = flight.flightEphemeris(A, date);
    expect(Math.hypot(e.sunDir.x, e.sunDir.y, e.sunDir.z)).toBeCloseTo(1, 12);
    expect(e.sunAngularRadius * 180 / Math.PI * 60).toBeGreaterThan(16.2); // December: near perihelion, ~16.25'
    expect(e.sunAngularRadius * 180 / Math.PI * 60).toBeLessThan(16.4);
    const eq = A.Equator(A.Body.Sun, A.MakeTime(date), new A.Observer(0, 0, 0), false, true); // J2000, aberration
    expect(((Math.atan2(e.sunDir.y, e.sunDir.x) * 12 / Math.PI) + 24) % 24).toBeCloseTo(eq.ra, 3);
    const moonDistance = Math.hypot(e.moon.x, e.moon.y, e.moon.z);
    expect(moonDistance).toBeGreaterThan(55); expect(moonDistance).toBeLessThan(64);
  });

  // LOT 100b: earthFrameCamera (phase 70, up from the flight direction: the globe came out south up, Antarctica on the
  // top limb as a white stripe) is replaced by the first pose of the flight path (tests/sun-flight-lot100.test.js).
  it('the Earth frame (LOT 100b): the Earth centred, north up, nearly full (phase 20), the Sun behind the camera and to one side', async () => {
    const THREE = await import('../lib/three@0.185.1/build/three.module.js');
    const path = await import('../src/gateway/sun-flight-path.js');
    const e = flight.flightEphemeris(A, date);
    const north = new THREE.Vector3(...e.earth[1]);
    for (const portrait of [false, true]) {
      const [w, h] = portrait ? [390, 844] : [1920, 1080];
      const fovDeg = portrait ? flight.EARTH_FRAME_FOV.portrait : flight.EARTH_FRAME_FOV.landscape;
      const plan = path.flightPlan({ sunDir: e.sunDir, sunDistance: e.sunDistance, sunRadius: flight.SUN_RADIUS_KM / flight.EARTH_RADIUS_KM, moon: e.moon, moonRadius: flight.MOON_RADIUS_EARTH, north }, { fovDeg, aspect: w / h });
      const pose = path.flightPose(plan, 0, { width: w, height: h });
      expect(pose.moment).toBe('earth');
      const camera = new THREE.PerspectiveCamera(fovDeg, w / h, 0.01, 4000);
      camera.position.copy(pose.position); camera.up.copy(pose.up); camera.lookAt(pose.look); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
      const earth = new THREE.Vector3(0, 0, 0).project(camera);
      expect(Math.abs(earth.x)).toBeLessThan(1e-9); expect(Math.abs(earth.y)).toBeLessThan(1e-9);
      const pole = north.clone().project(camera); // the north pole above the centre, on the vertical through it
      expect(pole.y).toBeGreaterThan(0.1); expect(Math.abs(pole.x)).toBeLessThan(1e-9);
      const s = new THREE.Vector3(e.sunDir.x, e.sunDir.y, e.sunDir.z);
      const sunInView = s.clone().transformDirection(camera.matrixWorldInverse); // camera space: -z ahead
      expect(sunInView.z).toBeGreaterThan(0.9); // behind the camera
      expect(Math.hypot(sunInView.x, sunInView.y)).toBeGreaterThan(0.3); // and to one side (20 deg)
      expect(Math.acos(s.dot(pose.position.clone().normalize())) * 180 / Math.PI).toBeCloseTo(path.FLIGHT_EARTH_PHASE_DEG, 6);
      expect((1 + Math.cos(path.FLIGHT_EARTH_PHASE_DEG * Math.PI / 180)) / 2).toBeGreaterThan(0.96); // share of the disc lit
    }
  });

  it('nothing of src/earth is imported by the flight; its provenance names every element', () => {
    const source = text('src/gateway/sun-flight.js');
    expect(source).not.toMatch(/from '\.\.\/earth\//);
    expect(flight.FLIGHT_PROVENANCE.earthTexture).toMatch(/not VIIRS/);
    expect(flight.FLIGHT_PROVENANCE.moonOrientation).toMatch(/^interpretive/);
    expect(flight.FLIGHT_PROVENANCE.sunGlow).toMatch(/^interpretive/);
    expect(flight.FLIGHT_PROVENANCE.finalFrame).toMatch(/^observed/);
  });
});
