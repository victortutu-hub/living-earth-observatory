// LOT 87 (SUN-03): Living Sun observational module - SDO imagery through the proxy branch /helioviewer (LOT 86),
// instrument switch keeping the region, observation time and age, header grid (decision C), runtime states.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  SUN_INSTRUMENTS, SUN_LOCAL_PROXY, SUN_TILE_SCALES, chooseTileScale, closestImageDate, closestImageUrl,
  createHelioviewerClient, imageHeaderUrl, instrumentProvenance, sunProxyBase, tileHalfRange, tileUrl, tilesForRect,
} from '../src/sun/helioviewer-client.js';
import { HV_NOMINAL_RADIUS_ARCSEC, discLayout, imageFrameFromHeader, measureLimb, viewTransform } from '../src/sun/sun-imagery-geometry.js';
import { SUN_RUNTIME_REASONS, sunRuntimeState } from '../src/sun/sun-runtime-state.js';
import { SUN_SOURCES, formatDuration, observationAge, observationSpread } from '../src/sun/sun-app.js';
import { OBSERVATORY_REGISTRY } from '../src/config/observatory-registry.js';
import { SOURCE_DEFINITIONS } from '../src/config/source-registry.js';

const text = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// AIA 171 Å, 2026-12-12 15:59:57 UTC: closest-image record and header keywords (through the LOT 86 proxy).
const IMAGE = { id: '194795591', sourceId: 10, observedAt: '2026-12-12T15:59:57.000Z', scale: 0.5906723707494869, refPixelX: 2048.5, refPixelY: 2048.5 };
const HEADER = { keywords: { 'DATE-OBS': '2026-12-12T15:59:57.349', CDELT1: 0.60000002, CDELT2: 0.60000002, CRPIX1: 2048.5, CRPIX2: 2048.5, CRVAL1: 0, CRVAL2: 0, CROTA2: 0,
  RSUN_OBS: 974.79923, RSUN_REF: 696000000, DSUN_OBS: 147272210000, CRLN_OBS: 56.237255, CRLT_OBS: -0.56230771, CAR_ROT: 2318 } };

describe('LOT 87: Helioviewer client (proxy only)', () => {
  it('six instruments in the switch order, each with an allowed proxy sourceId', () => {
    expect(SUN_INSTRUMENTS.map((i) => [i.key, i.sourceId])).toEqual([
      ['aia171', 10], ['aia193', 11], ['aia304', 13], ['aia131', 9], ['hmiContinuum', 18], ['hmiMagnetogram', 19]]);
    expect(SUN_TILE_SCALES).toEqual([4.8, 2.4, 1.2]);
  });

  it('provenance per kind: AIA false colour, HMI continuum greyscale, magnetogram with its polarity key', () => {
    const [aia, , , , ic, m] = SUN_INSTRUMENTS;
    expect(instrumentProvenance(aia)).toBe('observed · processed for display by the Helioviewer Project · false colour (instrument standard)');
    expect(instrumentProvenance(ic)).toBe('observed · processed for display by the Helioviewer Project · greyscale');
    expect(instrumentProvenance(m)).toContain('white positive (outward), black negative (inward)');
  });

  it('proxy base: the page origin in production, a local http proxy only on a local page', () => {
    expect(sunProxyBase({ hostname: 'luminomorphism.ro', origin: 'https://luminomorphism.ro', search: '' })).toBe('https://luminomorphism.ro/nasaproxy');
    expect(sunProxyBase({ hostname: 'www.luminomorphism.ro', origin: 'https://www.luminomorphism.ro', search: '?proxyBase=http://127.0.0.1:8798' })).toBe('https://www.luminomorphism.ro/nasaproxy');
    expect(sunProxyBase({ hostname: 'localhost', origin: 'http://localhost:8797', search: '' })).toBe(SUN_LOCAL_PROXY);
    expect(sunProxyBase({ hostname: 'localhost', origin: 'http://localhost:8797', search: '?proxyBase=http://127.0.0.1:8798/' })).toBe('http://127.0.0.1:8798');
    expect(sunProxyBase({ hostname: 'localhost', origin: 'http://localhost:8797', search: '?proxyBase=https://evil.example' })).toBe(SUN_LOCAL_PROXY);
  });

  it('closest-image time: "now" in 5-minute buckets, an explicit time to the minute', () => {
    expect(closestImageDate('2026-12-12T16:08:41Z', { followNow: true })).toBe('2026-12-12T16:05Z');
    expect(closestImageDate('2026-12-12T16:08:41Z')).toBe('2026-12-12T16:08Z');
  });

  it('URLs go to the proxy branch only', () => {
    const base = 'https://luminomorphism.ro/nasaproxy';
    expect(closestImageUrl(base, 10, '2026-12-12T16:00Z')).toBe(`${base}/helioviewer/closest-image?date=2026-12-12T16%3A00Z&sourceId=10`);
    expect(imageHeaderUrl(base, 194795591)).toBe(`${base}/helioviewer/image-header?id=194795591`);
    expect(tileUrl(base, 194795591, -1, 0, 2.4)).toBe(`${base}/helioviewer/tile?id=194795591&x=-1&y=0&scale=2.4`);
    expect(text('src/sun/helioviewer-client.js')).not.toMatch(/https:\/\/api\.helioviewer\.org/);
  });

  it('tile scale follows the zoom (4.8 / 2.4 / 1.2) and only the visible tiles are listed', () => {
    expect(chooseTileScale(0.12, 1)).toBe(4.8); // a phone at fit
    expect(chooseTileScale(0.33, 1)).toBe(2.4); // a desktop at fit
    expect(chooseTileScale(0.33, 2)).toBe(1.2);
    expect(chooseTileScale(5, 2)).toBe(1.2); // never finer than 1.2"/px
    expect([tileHalfRange(4.8), tileHalfRange(2.4), tileHalfRange(1.2)]).toEqual([1, 1, 2]);
    expect(tilesForRect({ minX: -1000, maxX: 1000, minY: -1000, maxY: 1000 }, 2.4)).toHaveLength(4);
    expect(tilesForRect({ minX: 100, maxX: 500, minY: -200, maxY: 200 }, 1.2)).toEqual([{ x: 0, y: -1 }, { x: 0, y: 0 }]);
    // One tile of margin, clamped to the tiles that exist (4 at 2.4"/px, 16 at 1.2"/px).
    expect(tilesForRect({ minX: 100, maxX: 500, minY: -200, maxY: 200 }, 1.2, 1)).toHaveLength(12);
    expect(tilesForRect({ minX: -3000, maxX: 3000, minY: -3000, maxY: 3000 }, 1.2, 1)).toHaveLength(16);
    expect(tilesForRect({ minX: -1400, maxX: 1400, minY: -1400, maxY: 1400 }, 2.4, 1)).toHaveLength(4);
    expect(tilesForRect({ minX: 5000, maxX: 6000, minY: 0, maxY: 10 }, 1.2)).toEqual([]);
  });

  it('requests go through the shared request runtime with per-image cache keys', async () => {
    const calls = [];
    const fetchJson = async (key, url, options) => { calls.push({ key, url, ttl: options.ttl }); return { state: 'live', data: { proxyStatus: 'live', data: { id: 1 } } }; };
    const fetchBlob = async (key, url) => { calls.push({ key, url }); return { state: 'live', data: 'blob' }; };
    const client = createHelioviewerClient({ base: 'http://127.0.0.1:8798', fetchJson, fetchBlob });
    expect((await client.closestImage(10, '2026-12-12T16:00Z')).proxyStatus).toBe('live');
    await client.imageHeader('194795591');
    expect((await client.tile('194795591', 0, -1, 1.2)).blob).toBe('blob');
    expect(calls.map((c) => c.key)).toEqual(['sun:hv:closest:10:2026-12-12T16:00Z', 'sun:hv:header:194795591', 'sun:hv:tile:194795591:1.2:0:-1']);
  });
});

describe('LOT 87: geometry from the displayed image header (decision C)', () => {
  it('frame from the header: centre on the reference pixel, radius from RSUN_OBS, grid from CRLN_OBS / CRLT_OBS', () => {
    const f = imageFrameFromHeader(IMAGE, HEADER);
    expect(f.ok).toBe(true);
    expect(f.centre).toEqual({ x: 0, y: -0 });
    expect(f.radius).toBeCloseTo(974.79923 / 0.60000002 * IMAGE.scale, 6);
    expect(Math.abs(f.radius - HV_NOMINAL_RADIUS_ARCSEC)).toBeLessThan(0.5); // Helioviewer normalises to 1 au
    expect(f.grid).toEqual({ pAngleDeg: 0, b0Deg: -0.56230771, l0Deg: 56.237255 });
    expect(f.observedAt).toBe('2026-12-12T15:59:57.349Z');
    expect(f.carringtonRotation).toBe(2318);
    expect(f.radiusFromDistanceArcsec).toBeCloseTo(974.8, 0);
  });

  it('refuses a missing keyword, an incomplete image record and a rotated image', () => {
    const { CRLN_OBS, ...rest } = HEADER.keywords;
    expect(imageFrameFromHeader(IMAGE, { keywords: rest })).toEqual({ ok: false, reason: 'header-missing-CRLN_OBS' });
    expect(imageFrameFromHeader({ ...IMAGE, scale: undefined }, HEADER).reason).toBe('image-record-incomplete');
    expect(imageFrameFromHeader(IMAGE, { keywords: { ...HEADER.keywords, CROTA2: 0.5 } }).reason).toBe('header-rotation-not-zero');
  });

  it('an offset reference pixel moves the disc centre (y down in the Helioviewer frame)', () => {
    const f = imageFrameFromHeader(IMAGE, { keywords: { ...HEADER.keywords, CRPIX1: 2058.5, CRPIX2: 2038.5 } });
    expect(f.centre.x).toBeCloseTo(10 * IMAGE.scale, 9);
    expect(f.centre.y).toBeCloseTo(10 * IMAGE.scale, 9);
  });

  it('view transform: round trip, the zoom scales, sky mode turns by P without moving the centre', () => {
    const v = viewTransform({ anchor: { x: 700, y: 600 }, fitRadiusPx: 300, zoom: 2, centre: { x: 200, y: -100 }, pAngleDeg: 13 });
    const p = v.toScreen(450, 80);
    const back = v.toFrame(p.x, p.y);
    expect(back.x).toBeCloseTo(450, 9); expect(back.y).toBeCloseTo(80, 9);
    expect(v.toScreen(200, -100)).toEqual({ x: 700, y: 600 });
    expect(v.pxPerArcsec).toBeCloseTo(600 / HV_NOMINAL_RADIUS_ARCSEC, 12);
    // P > 0: the solar north (frame y < 0) goes towards the east (screen left).
    const north = v.toScreen(200, -1100);
    expect(north.x).toBeLessThan(700);
  });

  it('measureLimb finds the edge of a synthetic disc (and its median profile is robust to a bright inner ring)', () => {
    const lum = (x, y) => { const r = Math.hypot(x - 100, y - 100); return r <= 52 ? (r > 40 && r < 44 ? 255 : 150) : 5; };
    const m = measureLimb(lum, { cx: 100, cy: 100, radius: 50, rays: 90 });
    expect(Math.abs(m.profileEdgePx - 2)).toBeLessThanOrEqual(0.5);
    expect(m.rays).toBe(90);
  });

  it('the disc layout is the LOT 85 one (left of a side panel, above a bottom panel)', () => {
    const wide = discLayout(1920, 1080, { panelRect: { top: 70, left: 1494, width: 400 }, headerRect: { bottom: 160 }, footerRect: { top: 1046 } });
    expect(wide.area).toEqual({ x: 0, y: 0, w: 1494, h: 1046 });
    const phone = discLayout(390, 844, { panelRect: { top: 465, left: 0, width: 390 }, footerRect: { top: 760 } });
    expect(phone.area.h).toBe(465);
  });
});

describe('LOT 87 repairs: stale-while-revalidate (field edge and title card: tests/sun-lot88.test.js)', () => {
  it('cached closest image: "now" takes the last image shown live, an explicit time only its own record', async () => {
    const records = new Map();
    const cache = { get: async (key) => records.get(key) || null, set: async (key, value) => { records.set(key, { key, value, storedAt: Date.now() }); } };
    const client = createHelioviewerClient({ base: 'http://127.0.0.1:8798', cache });
    const date = '2026-12-12T16:00Z';
    expect(await client.cachedClosest(10, date, { followNow: true })).toBeNull();
    await client.rememberShown(10, IMAGE);
    expect(await client.cachedClosest(10, date, { followNow: true })).toEqual(IMAGE);
    expect(await client.cachedClosest(10, date)).toBeNull();
    records.set(`sun:hv:closest:10:${date}`, { value: { proxyStatus: 'live', data: IMAGE }, storedAt: Date.now() });
    expect(await client.cachedClosest(10, date)).toEqual(IMAGE);
    expect(await client.cachedClosest(10, '2026-12-12T16:01Z')).toBeNull();
    // LOT 91: records are written after the picture is shown; an old one is read by the next page.
    records.set('sun:hv:shown:10', { value: IMAGE, storedAt: Date.now() - 31 * 86_400_000 });
    expect(await createHelioviewerClient({ base: 'http://127.0.0.1:8798', cache }).cachedClosest(10, date, { followNow: true })).toBeNull();
  });

  it('the page: the cache is shown as stale before the network; tiles ignore the panel; the fade is declared', () => {
    const app = text('src/sun/sun-app.js');
    expect(app.indexOf('client.cachedClosest?.(')).toBeGreaterThan(0);
    expect(app.indexOf('client.cachedClosest?.(')).toBeLessThan(app.indexOf('client.closestImage('));
    expect(app).toContain("state: RUNTIME_STATE.STALE, error: null, revalidating: true");
    expect(app).toContain('lastTransform.frameRect(0, 0, canvas.clientWidth, canvas.clientHeight)');
    expect(text('living-sun.html')).toContain('only its last 0.15 solar radii are faded to black for display'); // 0.04 until LOT 100b
  });
});

describe('LOT 87: runtime states', () => {
  const R = SUN_RUNTIME_REASONS;
  it('LIVE only with fresh imagery; stale cache marked; holes and failures are FALLBACK', () => {
    expect(sunRuntimeState({ astronomy: 'loaded', imagery: 'live' })).toMatchObject({ state: 'live', phase: 'ready', reason: R.observed });
    expect(sunRuntimeState({ astronomy: 'loaded', imagery: 'stale' })).toMatchObject({ state: 'stale', phase: 'ready', reason: R.stale });
    expect(sunRuntimeState({ astronomy: 'loaded', imagery: 'partial' })).toMatchObject({ state: 'fallback', reason: R.incomplete });
    expect(sunRuntimeState({ astronomy: 'loaded', imagery: 'unavailable' })).toMatchObject({ state: 'fallback', phase: 'ready', reason: 'geometry-only; imagery-unavailable' });
    expect(sunRuntimeState({ astronomy: 'unavailable', imagery: 'unavailable' }).reason).toBe('astronomy-engine-unavailable; imagery-unavailable');
    expect(sunRuntimeState({ astronomy: 'loaded', imagery: 'loading' })).toMatchObject({ state: 'fallback', phase: 'loading', reason: R.imageryLoading });
  });
});

describe('LOT 87: observation time and age (never simultaneous)', () => {
  it('age against the clock when following now, against the scene time otherwise; the AIA-HMI spread', () => {
    const now = Date.parse('2026-12-12T16:34:00Z');
    expect(observationAge('2026-12-12T16:00:00Z', { now, followNow: true })).toBe('observed 34 min ago');
    expect(observationAge('2026-12-12T15:59:57Z', { sceneTime: '2026-12-12T16:00:00Z', followNow: false })).toBe('observed at the scene time');
    expect(observationAge('2026-12-12T14:27:22Z', { sceneTime: '2026-12-12T16:00:00Z', followNow: false })).toBe('observed 1 h 33 min before the scene time');
    expect(formatDuration(3 * 86_400_000 + 4 * 3_600_000)).toBe('3 d 4 h');
    expect(observationSpread(['2026-12-12T16:00:04Z', '2026-12-12T14:18:22Z', 'bad'])).toBe((60 + 41) * 60_000 + 42_000);
    expect(observationSpread(['2026-12-12T16:00:04Z'])).toBeNull();
  });
});

describe('LOT 87: registry, sources and page', () => {
  const sun = OBSERVATORY_REGISTRY.find((o) => o.id === 'living-sun');
  it('observed imagery + physical-model geometry; helioviewerSdo credited (provisional)', () => {
    expect(SUN_SOURCES).toEqual(['helioviewerSdo', 'helioviewerLasco', 'astronomy', 'swpcObserved', 'swpcForecast', 'swpcRegions']); // LOT 90: + NOAA SWPC; LOT 95: + its region reports; LOT 98: + SOHO/LASCO C2
    expect(sun.sources).toEqual(SUN_SOURCES);
    expect(sun.representations).toEqual(['observed', 'physical-model', 'prediction', 'reported']); // LOT 95: + reported
    expect(sun.roadmap.criteria.find((c) => c.id === 'sdo-imagery').done).toBe(true);
    expect(sun.roadmap.criteria.find((c) => c.id === 'instrument-switch').done).toBe(true);
    expect(SOURCE_DEFINITIONS.helioviewerSdo).toMatchObject({ provenance: 'observed', observatories: ['living-sun'] });
    // LOT 105: the final, official wording; no provisional mark anywhere
    expect(SOURCE_DEFINITIONS.helioviewerSdo.credit).toBe('Courtesy of NASA/SDO and the AIA, EVE, and HMI science teams. Images via the Helioviewer Project (helioviewer.org)');
    expect(SOURCE_DEFINITIONS.helioviewerSdo.creditStatus).toMatch(/^final \(official acknowledgement wording/);
    expect(SOURCE_DEFINITIONS.helioviewerSdo.creditStatus).not.toMatch(/provisional|provizoriu|confirm/i);
  });

  it('the page: switch, observation times, grid toggle, zoom, legend, orientation; the claims on the disc', () => {
    const html = text('living-sun.html');
    for (const id of ['sunInstruments', 'sunSpread', 'sunImageProvenance', 'sunMagLegend', 'sunZoomOut', 'sunZoomFit', 'sunZoomIn', 'sunGrid', 'sunImageReadout']) expect(html).toContain(`id="${id}"`);
    expect(html).toMatch(/id="sunMagLegend"[^>]*hidden/);
    const app = text('src/sun/sun-app.js');
    expect(app).toContain("'IMAGERY UNAVAILABLE — GEOMETRY ONLY'");
    expect(app).not.toContain('LOADING SDO IMAGERY'); // LOT 90: no geometry while an image may still come
    expect(app).toContain('Not calibrated radiance.');
    expect(text('styles/sun.css')).toContain('.sun-legend[hidden] { display: none; }');
  });

  it('the Atlas passes a local proxyBase to the frame (development only; the page validates it)', () => {
    expect(text('src/sun/living-sun-atlas-module.js')).toContain("if (proxyBase) source.searchParams.set('proxyBase', proxyBase);");
  });
});
