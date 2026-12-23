// LOT 85 (SUN-01): Living Sun page, module, Atlas adapter and disc geometry.
// The geometry is checked against the SDO image headers obtained in LOT 84 (Helioviewer JP2 headers, kept locally in
// tmp/lot84; the values are copied here, no request) and against an independent formula (Meeus 1998, ch. 29).
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import * as A from '../lib/astronomy-engine@2.1.19/esm/astronomy.js';
import { carringtonRotation, heliographicGrid, projectHeliographic, solarDiscGeometry } from '../src/sun/solar-disc-geometry.js';
import { SUN_RUNTIME_REASONS, createSunRuntimePublisher, sunRuntimeState } from '../src/sun/sun-runtime-state.js';
import { createLivingSunAtlasModule } from '../src/sun/living-sun-atlas-module.js';
import { geometryRows, fromUtcInputValue, toUtcInputValue } from '../src/sun/sun-app.js';
import { OBSERVATORY_REGISTRY } from '../src/config/observatory-registry.js';
import { SOURCE_DEFINITIONS } from '../src/config/source-registry.js';
import { PAGES } from '../tools/external-origins.mjs';

const root = new URL('../', import.meta.url);
const text = (p) => fs.readFileSync(new URL(p, root), 'utf8');
const RAD = Math.PI / 180;

// SDO headers (Helioviewer JP2 boxes, LOT 84, 2026-12-12). SDO is in a geosynchronous orbit: up to 42 164 km from the
// Earth's centre, i.e. up to 0.0164 deg seen from the Sun (the bound used for B0 / L0 below).
const SDO_HEADERS = [
  { name: 'AIA 171', dateObs: '2026-12-12T06:59:21.352Z', crln: 61.173126, crlt: -0.52975106, rsun: 974.35022, dsunM: 1.4734008e11, carRot: 2318 },
  { name: 'HMI continuum', dateObs: '2026-12-12T04:27:22.900Z', crln: 62.551197, crlt: -0.51875097, rsun: 974.42029, dsunM: 1.4732948e11, carRot: 2318 },
  { name: 'HMI magnetogram', dateObs: '2026-12-12T04:18:22.900Z', crln: 62.633091, crlt: -0.51798069, rsun: 974.42731, dsunM: 1.4732843e11, carRot: 2318 },
];
const SDO_PARALLAX_DEG = Math.asin(42_164 / 147_300_000) / RAD;

/** Meeus 1998, Astronomical Algorithms, ch. 29 (ephemeris for physical observations of the Sun): independent of RotationAxis. */
function meeus(date) {
  const t = A.MakeTime(date);
  const jde = 2451545 + t.tt;
  const T = t.tt / 36525;
  const theta = ((jde - 2398220) * 360) / 25.38;
  const I = 7.25 * RAD;
  const K = (73.6667 + (1.3958333 * (jde - 2396758)) / 36525) * RAD;
  const lam = A.SunPosition(date).elon * RAD; // apparent longitude (nutation included: < 0.005 deg here)
  const eps = (23.4392911 - 0.0130042 * T) * RAD;
  const P = (Math.atan(-Math.cos(lam) * Math.tan(eps)) + Math.atan(-Math.cos(lam - K) * Math.tan(I))) / RAD;
  const B0 = Math.asin(Math.sin(lam - K) * Math.sin(I)) / RAD;
  const eta = Math.atan2(-Math.sin(lam - K) * Math.cos(I), -Math.cos(lam - K)) / RAD;
  return { P, B0, L0: (((eta - theta) % 360) + 360) % 360 };
}
const angleDiff = (a, b) => ((((a - b) % 360) + 540) % 360) - 180;

describe('LOT 85: disc geometry against the SDO headers of LOT 84', () => {
  for (const h of SDO_HEADERS) {
    it(`${h.name} ${h.dateObs}: B0 = CRLT_OBS, L0 = CRLN_OBS within the SDO parallax; CR; radius`, () => {
      const g = solarDiscGeometry(A, new Date(h.dateObs));
      expect(Math.abs(g.b0Deg - h.crlt)).toBeLessThanOrEqual(SDO_PARALLAX_DEG);
      expect(Math.abs(angleDiff(g.l0Deg, h.crln))).toBeLessThanOrEqual(SDO_PARALLAX_DEG);
      expect(g.carringtonRotation).toBe(h.carRot);
      // Same formula as RSUN_OBS (asin(RSUN_REF / DSUN)) at the SDO distance: equal to 0.01 arcsec.
      expect(Math.abs(Math.asin(696_000e3 / h.dsunM) / RAD * 3600 - h.rsun)).toBeLessThan(0.01);
      // From the Earth's centre (up to 42 000 km nearer or farther than SDO): within 0.3 arcsec.
      expect(Math.abs(g.apparentRadiusArcsec - h.rsun)).toBeLessThan(0.3);
    });
  }

  it('P against Meeus ch. 29 (the headers carry no P: the images are rotated to solar north, CROTA2 = 0)', () => {
    for (const h of SDO_HEADERS) {
      const g = solarDiscGeometry(A, new Date(h.dateObs));
      const m = meeus(new Date(h.dateObs));
      expect(Math.abs(g.pAngleDeg - m.P)).toBeLessThan(0.01);
      expect(Math.abs(g.b0Deg - m.B0)).toBeLessThan(0.01);
      expect(Math.abs(angleDiff(g.l0Deg, m.L0))).toBeLessThan(0.1);
    }
  });

  it('over a year: P within +/-26.4 deg, B0 within +/-7.3 deg, Meeus agreement everywhere', () => {
    for (let day = 0; day < 366; day += 7) {
      const date = new Date(Date.UTC(2026, 0, 1) + day * 86400000);
      const g = solarDiscGeometry(A, date);
      const m = meeus(date);
      expect(Math.abs(g.pAngleDeg)).toBeLessThan(26.4);
      expect(Math.abs(g.b0Deg)).toBeLessThan(7.3);
      expect(Math.abs(g.pAngleDeg - m.P)).toBeLessThan(0.01);
      expect(Math.abs(g.b0Deg - m.B0)).toBeLessThan(0.01);
      expect(Math.abs(angleDiff(g.l0Deg, m.L0))).toBeLessThan(0.1);
    }
  });

  it('L0 decreases by about 13.2 deg per day; the rotation number steps up when L0 wraps', () => {
    const a = solarDiscGeometry(A, new Date('2026-12-12T00:00:00Z'));
    const b = solarDiscGeometry(A, new Date('2026-12-13T00:00:00Z'));
    expect(angleDiff(a.l0Deg, b.l0Deg)).toBeGreaterThan(13.1);
    expect(angleDiff(a.l0Deg, b.l0Deg)).toBeLessThan(13.3);
    expect(carringtonRotation(2461386.5, 1)).toBe(carringtonRotation(2461386.5 + 0.2, 358) - 1);
  });
});

describe('LOT 85: projection and grid', () => {
  const g = { pAngleDeg: 11.43, b0Deg: -0.52, l0Deg: 61.17 };
  it('the disc centre is the sub-observer point; the north pole is turned east (left) by P', () => {
    const c = projectHeliographic(g.b0Deg, g.l0Deg, g);
    expect(Math.hypot(c.x, c.y)).toBeLessThan(1e-12);
    expect(c.visible).toBe(true);
    const n = projectHeliographic(90, 0, g);
    expect(n.x).toBeCloseTo(-Math.sin(g.pAngleDeg * RAD) * Math.cos(g.b0Deg * RAD), 12);
    expect(n.y).toBeCloseTo(Math.cos(g.pAngleDeg * RAD) * Math.cos(g.b0Deg * RAD), 12);
    expect(n.visible).toBe(false); // B0 < 0: the north pole is on the far side
    const solarUp = projectHeliographic(90, 0, g, { rotateP: false });
    expect(solarUp.x).toBeCloseTo(0, 12);
    // A point 30 deg west of the central meridian (larger Carrington longitude) is right of the centre.
    expect(projectHeliographic(0, g.l0Deg + 30, g, { rotateP: false }).x).toBeGreaterThan(0);
  });

  it('grid lines stay on the visible hemisphere, inside the disc', () => {
    const grid = heliographicGrid(g);
    expect(grid.parallels.map((line) => line.lat)).toEqual([-75, -60, -45, -30, -15, 0, 15, 30, 45, 60, 75]);
    expect(grid.meridians).toHaveLength(24);
    const points = [...grid.parallels, ...grid.meridians].flatMap((line) => line.segments.flat());
    expect(points.length).toBeGreaterThan(500);
    for (const p of points) expect(Math.hypot(p.x, p.y)).toBeLessThanOrEqual(1 + 1e-9);
  });
});

describe('LOT 85: runtime state (never LIVE in SUN-01)', () => {
  it('loading, geometry only, Astronomy Engine missing', () => {
    expect(sunRuntimeState({})).toMatchObject({ state: 'fallback', phase: 'loading', reason: SUN_RUNTIME_REASONS.loading });
    expect(sunRuntimeState({ astronomy: 'loaded' })).toMatchObject({ state: 'fallback', phase: 'ready', reason: 'geometry-only; imagery-pending' });
    expect(sunRuntimeState({ astronomy: 'unavailable' })).toMatchObject({ state: 'fallback', phase: 'ready', reason: 'astronomy-engine-unavailable; imagery-pending' });
    for (const astronomy of ['loading', 'loaded', 'unavailable']) expect(sunRuntimeState({ astronomy }).state).not.toBe('live');
  });

  it('the publisher writes nothing before start, only changes, nothing after stop', () => {
    const writes = [];
    const publisher = createSunRuntimePublisher((state, meta) => writes.push([state, meta.phase, meta.reason]));
    publisher.update({ astronomy: 'loading' });
    expect(writes).toEqual([]);
    publisher.start();
    publisher.update({ astronomy: 'loading' });
    publisher.update({ astronomy: 'loaded' });
    publisher.stop();
    publisher.update({ astronomy: 'unavailable' });
    expect(writes).toEqual([['fallback', 'loading', 'geometry-loading'], ['fallback', 'ready', 'geometry-only; imagery-pending']]);
  });
});

describe('LOT 85: page helpers', () => {
  it('readout rows and the UTC time input', () => {
    const g = solarDiscGeometry(A, new Date('2026-12-12T06:59:21.352Z'));
    const rows = Object.fromEntries(geometryRows(g));
    expect(rows['Scene time']).toBe('2026-12-12 06:59 UTC');
    expect(rows['Carrington rotation']).toBe('CR 2318');
    expect(rows['P (position angle of the solar north pole)']).toBe('+11.43°');
    expect(rows['B0 (heliographic latitude of the disc centre)']).toBe('−0.52°');
    expect(rows['L0 (Carrington longitude of the disc centre)']).toBe('61.17°');
    const now = new Date('2026-12-12T12:00:00Z');
    // ISO, 24-hour, UTC (LOT 85 review): never the browser's locale format.
    expect(toUtcInputValue(new Date('2026-12-12T15:36:21Z'))).toBe('2026-12-12 15:36 UTC');
    for (const typed of ['2026-12-12 06:59 UTC', '2026-12-12 06:59', '2026-12-12T06:59', ' 2026-12-12 06:59 utc ']) {
      expect(fromUtcInputValue(typed, now)).toBe('2026-12-12T06:59:00.000Z');
    }
    for (const bad of ['', '2026-12-12', '12/12/2026 03:34 PM', '2026-12-12 6:59', '2026-12-12 06:59 EET', '2026-02-30 10:00', '2026-12-12 24:00']) {
      expect(fromUtcInputValue(bad, now)).toBe(null);
    }
    expect(fromUtcInputValue('2024-01-01 00:00', now)).toBe(null); // outside the shared 366-day window
  });
});

describe('LOT 85: registry, page and Atlas', () => {
  const sun = OBSERVATORY_REGISTRY.find((o) => o.id === 'living-sun');
  // LOT 87 (SUN-03) adds the SDO imagery: sources, representations and progress follow it (tests/sun-lot87.test.js).
  it('in development, routed, no gateway, progress from criteria (LOT 87: + SDO imagery)', () => {
    expect(sun).toMatchObject({ status: 'development', route: './living-sun.html', sources: ['helioviewerSdo', 'helioviewerLasco', 'astronomy', 'swpcObserved', 'swpcForecast', 'swpcRegions'], representations: ['observed', 'physical-model', 'prediction', 'reported'] });
    expect(sun.gateway).toBeUndefined();
    expect(sun.roadmap.progressSource).toBe('criteria');
    expect(sun.roadmap.criteria.filter((c) => c.done).map((c) => c.id)).toEqual(['page-lifecycle', 'disc-geometry', 'sdo-imagery', 'instrument-switch', 'space-weather', 'active-regions']); // LOT 90: + space weather; LOT 95: + active regions
    expect(sun.roadmap.progress).toBe(55);
    expect(SOURCE_DEFINITIONS.astronomy.observatories).toContain('living-sun');
    expect(PAGES.sun).toBe('living-sun.html');
  });

  it('the page: one module host, one module URL, no claim before an image or the geometry is shown (LOT 90), versioned stylesheet', () => {
    const html = text('living-sun.html');
    expect(html).toContain("window.LUMINOMORPHISM_SUN = Object.freeze({ moduleHost });");
    expect(html).toContain("import { livingSunModule } from './src/sun/living-sun-module.js?v=ins07';"); // INS-07
    expect(html).toContain('href="./styles/sun.css?v=ins07"');
    expect(html).toMatch(/id="sunClaim" class="sun-claim">Loading — no image shown yet\./);
    expect(text('src/sun/sun-app.js')).toContain("claim = 'GEOMETRY ONLY — IMAGERY PENDING'");
  });

  it('the Atlas controller mounts it with its own adapter', () => {
    const controller = text('src/atlas/observatory-module-controller.js');
    expect(controller).toContain('createLivingSunAtlasModule()]');
  });

  it('LOT 85 review: the Atlas card of an observatory in development is a secondary "Preview (in development)" link', () => {
    const atlas = text('src/atlas/observatory-atlas.js');
    expect(atlas).toContain("if (item.route && item.status === 'development') {");
    expect(atlas).toContain("createElement('a','obs-cta obs-cta-preview','Preview (in development)')");
    const css = text('styles/main.css');
    expect(css).toMatch(/\.obs-cta\.obs-cta-preview\{[^}]*background:none;[^}]*border:1px dashed[^}]*box-shadow:none/);
    expect(text('index.html')).toContain('href="./styles/main.css?v=lot92aviolet1"');
  });

  it('LOT 85 review: in the tour constellation the development point has its own class and style', async () => {
    const { pointClass, constellationLayout } = await import('../dev/tour/constellation.js');
    const points = constellationLayout().points;
    expect(pointClass(points.find((p) => p.id === 'living-sun'))).toBe('future development');
    expect(pointClass(points.find((p) => p.id === 'living-earth'))).toBe('live');
    expect(pointClass(points.find((p) => p.id === 'quantum-materials'))).toBe('future');
    const tour = text('dev/tour/tour.html');
    expect(tour).toContain('.tour-constellation .development { fill: #05060a; stroke: #c9d3e2; stroke-width: 2; stroke-dasharray: 3 3; }');
    expect(tour).toContain('.tour-roll-sky .development {');
  });
});

// The adapter, with the fakes of tests/atlas-module-lifecycle.test.js.
const originalWindow = globalThis.window;
const originalDocument = globalThis.document;
const originalHTMLElement = globalThis.HTMLElement;
class FakeElement {}
class FakeFrame extends FakeElement {
  constructor() { super(); this.contentWindow = null; this.removed = false; this.src = ''; }
  remove() { this.removed = true; }
}
function installDom() {
  let frame = null;
  const mount = new FakeElement();
  mount.replaceChildren = (...children) => { [frame] = children; };
  globalThis.HTMLElement = FakeElement;
  globalThis.document = { createElement: () => new FakeFrame() };
  globalThis.window = { location: { href: 'https://example.test/index.html' }, setTimeout, clearTimeout };
  return { mount, getFrame: () => frame };
}
afterEach(() => {
  globalThis.window = originalWindow;
  globalThis.document = originalDocument;
  globalThis.HTMLElement = originalHTMLElement;
});

describe('LOT 85: Living Sun Atlas adapter lifecycle', () => {
  it('removes the iframe when readiness is aborted', async () => {
    const { mount, getFrame } = installDom();
    const controller = new AbortController();
    const start = createLivingSunAtlasModule().start({ signal: controller.signal }, { mount });
    const frame = getFrame();
    controller.abort('test-abort-before-ready');
    await expect(start).rejects.toMatchObject({ name: 'AbortError' });
    expect(frame.src).toBe('about:blank');
    expect(frame.removed).toBe(true);
  });

  it('passes the scene time, mirrors the child runtime, destroys the child before removing the frame', async () => {
    const { mount, getFrame } = installDom();
    const writes = [];
    const order = [];
    const context = { signal: new AbortController().signal, setRuntime: (state, meta) => writes.push([state, meta.reason]) };
    const time = new Date(Date.now() - 3600_000).toISOString();
    const start = createLivingSunAtlasModule().start(context, { mount, time });
    const frame = getFrame();
    expect(new URL(frame.src).searchParams.get('time')).toBe(time);
    expect(new URL(frame.src).pathname).toBe('/living-sun.html');
    frame.contentWindow = { LUMINOMORPHISM_SUN: { moduleHost: {
      snapshot: () => ({ lifecycle: 'running', runtime: { state: 'fallback', phase: 'ready', reason: 'geometry-only; imagery-pending' } }),
      destroy: async (id, reason) => { order.push(['destroy', id, reason, frame.removed]); },
    } } };
    const cleanup = await start;
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(writes).toEqual([['fallback', 'child: geometry-only; imagery-pending']]);
    await cleanup('atlas-observatory-close');
    expect(order).toEqual([['destroy', 'living-sun', 'atlas-observatory-close', false]]);
    expect(frame.removed).toBe(true);
  });
});
