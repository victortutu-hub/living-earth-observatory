// LOT 90 (SUN-04): NOAA SWPC space weather on Living Sun; the curtain that waits for the first view; the portal
// transition in snow light for Living Himalaya, with the filmed tour entering it exactly as before. No network.
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { platformRegistry } from '../src/core/platform-registry.js';
import { SOURCE_DEFINITIONS } from '../src/config/source-registry.js';
import { PORTAL_TRANSITION, createAtlasTransition } from '../src/gateway/portal-transition.js';
import { createLivingHimalayaAtlasModule } from '../src/himalaya/living-himalaya-atlas-module.js';
import { createLivingSunAtlasModule } from '../src/sun/living-sun-atlas-module.js';
import {
  DAY_MS, HOUR_MS, compactFlares, compactKp, compactScales, compactSpacecraft, compactWind, compactXray, gScale, kpAt, mergeRows,
  sceneCoverage, spacecraftAt, swpcTime, travelTimeMs, windAt, xrayAt, xrayClass,
} from '../src/sun/space-weather.js';
import { createSpaceWeatherPanel, neededSeries } from '../src/sun/space-weather-panel.js';
import { SWPC_CACHE_MAX_BYTES, SWPC_PROXY_ENABLED, SWPC_SERIES, createSwpcClient, swpcCacheVictims, swpcDirectUrl, swpcProxyUrl } from '../src/sun/swpc-client.js';

const text = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const raw = JSON.parse(text('tests/fixtures/swpc-2026-12-13.json'));
const NOW = Date.parse('2026-12-13T09:51:00Z');
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('LOT 90: the SWPC products as values', () => {
  it('times without a zone are UTC', () => {
    expect(swpcTime('2026-12-13T09:00:00')).toBe(Date.parse('2026-12-13T09:00:00Z'));
    expect(swpcTime('2026-12-13 09:00:00')).toBe(Date.parse('2026-12-13T09:00:00Z'));
    expect(swpcTime(null)).toBeNull();
  });

  it('the flare class is cut to one decimal, as NOAA does: all 35 flares of the sample', () => {
    expect(raw.flares).toHaveLength(35);
    for (const flare of raw.flares) expect(xrayClass(flare.max_xrlong), flare.max_time).toBe(flare.max_class);
    expect([1e-8, 1e-4, 1.5e-3, 0].map(xrayClass)).toEqual(['A1.0', 'X1.0', 'X15.0', null]);
  });

  it('X-rays: the 0.1-0.8 nm channel only; a value is never taken over a gap in a past scene', () => {
    const { rows, satellite } = compactXray(raw.xray);
    expect(satellite).toBe(18);
    expect(rows).toHaveLength(raw.xray.length / 2);
    const last = rows.at(-1);
    expect(xrayAt(rows, [], last[0] + 5 * 60_000).value).toEqual(last);
    expect(xrayAt(rows, [], last[0] + 30 * 60_000).value).toBeNull();
    expect(xrayAt(rows, [], last[0] + 30 * 60_000, { live: true }).value).toEqual(last); // "now": the last one, with its age
    expect(xrayAt(rows, [], rows[0][0] - 60_000).value).toBeNull();
  });

  it('flares: those begun in the 24 h before the scene, newest first; none from after it', () => {
    const { flares } = compactFlares(raw.flares);
    const t = Date.parse('2026-12-12T22:00:00Z');
    const list = xrayAt([], flares, t).flares;
    expect(list.length).toBeGreaterThan(0);
    for (const flare of list) { expect(flare.begin).toBeLessThanOrEqual(t); expect(flare.begin).toBeGreaterThan(t - DAY_MS); }
    expect(list[0].begin).toBe(Math.max(...list.map((f) => f.begin)));
    expect(Object.keys(flares[0])).not.toContain('position');
  });

  it('wind: measured values, the computed travel time and NOAA\'s own propagated time stay apart', () => {
    const { rows } = compactWind(raw.wind);
    const wind = windAt(rows, NOW, { live: true });
    expect(wind).toMatchObject({ speed: 319.5, density: 1.1, bz: 1.78, time: Date.parse('2026-12-13T09:49:00Z'), noaaArrival: Date.parse('2026-12-13T10:50:26Z') });
    expect(wind.travelMs / 60_000).toBeCloseTo(1_500_000 / 319.5 / 60, 6);
    expect(wind.arrival).toBe(wind.time + wind.travelMs);
    expect(windAt(rows, NOW + HOUR_MS)).toBeNull();
    expect(travelTimeMs(null)).toBeNull();
    expect(windAt([[NOW, null, null, -3, 5, null]], NOW)).toMatchObject({ speed: null, travelMs: null, arrival: null });
  });

  it('the spacecraft is the one SWPC marks active, not a fixed name', () => {
    const record = compactSpacecraft(raw.rtsw);
    expect(spacecraftAt(record, NOW)).toMatchObject({ name: 'SOLAR-1 (SWFO-L1)' });
    expect(spacecraftAt(record, NOW - 2 * DAY_MS)).toBeNull();
    expect(spacecraftAt(compactSpacecraft([{ time_tag: '2026-12-13T09:50:00', active: true, source: 'ACE' }]), NOW).name).toBe('ACE');
  });

  it('Kp: observed, estimated and predicted are kept; an interval that has not begun is forecast; a past scene has none', () => {
    const { rows } = compactKp(raw.kp);
    const live = kpAt(rows, NOW, { live: true });
    expect(live.current).toMatchObject({ kp: 2.67, kind: 'estimated' });
    for (const bar of live.bars) if (bar.time > NOW) expect(bar.kind).toBe('predicted');
    expect(live.bars.find((b) => b.time === Date.parse('2026-12-13T12:00:00Z'))).toMatchObject({ kind: 'predicted', source: 'estimated' });
    const past = kpAt(rows, NOW - DAY_MS);
    expect(past.bars.every((b) => b.time <= NOW - DAY_MS && b.kind === 'observed')).toBe(true);
    expect([4.33, 4.67, 5.33, 5.67, 8.67, 9].map(gScale)).toEqual([null, 1, 1, 2, 4, 5]);
  });

  it('scales: current, 24 h maximum and the forecast; a missing value stays missing', () => {
    const scales = compactScales(raw.scales);
    expect(scales.current).toMatchObject({ R: 0, S: 0, G: 0, rMinor: null });
    expect(scales.forecast[0]).toMatchObject({ R: null, rMinor: 15, rMajor: 1, sProb: 1, G: 0 });
  });

  it('an unexpected format throws: nothing is invented and nothing is cached', () => {
    for (const compact of [compactXray, compactWind, compactKp, compactSpacecraft, compactScales, compactFlares]) expect(() => compact({ message: 'maintenance' })).toThrow(/unexpected SWPC format/);
    expect(() => compactXray([])).toThrow();
    expect(compactFlares([])).toEqual({ flares: [] }); // a quiet week is an answer
  });

  it('the scene: now, inside the 7 days SWPC keeps, or not available', () => {
    expect(sceneCoverage(NOW, { followNow: true, now: NOW })).toBe('now');
    expect(sceneCoverage(NOW - 6.9 * DAY_MS, { followNow: false, now: NOW })).toBe('past');
    expect(sceneCoverage(NOW - 7.1 * DAY_MS, { followNow: false, now: NOW })).toBe('none');
    const needs = (days, open = true) => neededSeries(sceneCoverage(NOW - days * DAY_MS, { followNow: false, now: NOW }), { open, sceneMs: NOW - days * DAY_MS, now: NOW });
    expect(needs(20)).toEqual([]);
    expect(needs(1.5)).toContain('xray3d');
    expect(needs(4)).toContain('xray7d');
    expect(needs(4, false)).toEqual(['kp']); // the large files only for an open panel
    expect(neededSeries('now', { open: false, sceneMs: NOW, now: NOW })).toEqual(['scales', 'kp', 'wind', 'xray6h']);
  });

  it('joined series: the newer answer wins, in order', () => {
    expect(mergeRows([[1, 'a'], [2, 'a']], [[2, 'b'], [3, 'b']], 2)).toEqual([[2, 'b'], [3, 'b']]);
  });
});

describe('LOT 90: the SWPC client', () => {
  const memoryCache = () => {
    const records = new Map();
    return {
      records, get: async (key) => records.get(key) || null, touch: async (key) => records.get(key),
      set: async (key, value, meta) => { const r = { key, value, storedAt: Date.now(), ...meta }; records.set(key, r); return r; },
      remove: async (key) => records.delete(key), listPrefix: async (p) => [...records.values()].filter((r) => r.key.startsWith(p)).map((r) => ({ ...r, sizeBytes: JSON.stringify(r.value).length })),
    };
  };
  const answers = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

  it('direct first; the proxy transport is behind the same interface (switched on in LOT 91)', async () => {
    expect(SWPC_PROXY_ENABLED).toBe(true);
    expect(swpcDirectUrl(SWPC_SERIES.scales.path)).toBe('https://services.swpc.noaa.gov/products/noaa-scales.json');
    expect(swpcProxyUrl('https://luminomorphism.ro/nasaproxy', SWPC_SERIES.scales.path)).toBe('https://luminomorphism.ro/nasaproxy/swpc/products/noaa-scales.json');
    expect(createSwpcClient({ cache: memoryCache(), proxyBase: 'https://x.test/nasaproxy' }).transports).toEqual(['direct', 'proxy']);
    expect(createSwpcClient({ cache: memoryCache() }).transports).toEqual(['direct']);
    const urls = [];
    vi.stubGlobal('fetch', vi.fn(async (url) => { urls.push(String(url)); if (String(url).startsWith('https://services')) throw new TypeError('blocked'); return answers(raw.scales); }));
    const client = createSwpcClient({ cache: memoryCache(), proxyBase: 'https://x.test/nasaproxy', proxyEnabled: true });
    expect(await client.fetch('scales')).toMatchObject({ state: 'live', via: 'proxy' });
    expect(urls).toEqual(['https://services.swpc.noaa.gov/products/noaa-scales.json', 'https://x.test/nasaproxy/swpc/products/noaa-scales.json']);
  });

  it('keeps the compact record, marks a failed refresh stale, refuses an unexpected format, throws without any value', async () => {
    const cache = memoryCache(); const client = createSwpcClient({ cache });
    let body = raw.wind;
    vi.stubGlobal('fetch', vi.fn(async () => { if (!body) throw new TypeError('offline'); return answers(body); }));
    const first = await client.fetch('wind');
    expect(first).toMatchObject({ state: 'live', via: 'direct' });
    await vi.waitFor(() => expect(cache.records.has('sun:swpc:wind')).toBe(true));
    expect(cache.records.get('sun:swpc:wind').value).toEqual(compactWind(raw.wind));
    await client.fetch('wind');
    expect(fetch).toHaveBeenCalledTimes(1); // fresh: no second request
    cache.records.get('sun:swpc:wind').storedAt -= 10 * 60_000;
    for (const bad of [null, { message: 'maintenance' }]) {
      body = bad;
      expect(await client.fetch('wind')).toMatchObject({ state: 'stale', data: compactWind(raw.wind) });
    }
    expect((await client.cached('wind')).state).toBe('stale');
    body = null;
    await expect(client.fetch('kp')).rejects.toThrow();
    expect(await client.cached('kp')).toBeNull();
  });

  it('a browser database busy for seconds holds back neither the question nor the answer', async () => {
    const cache = { ...memoryCache(), get: () => new Promise(() => {}), set: () => new Promise(() => {}) };
    vi.stubGlobal('fetch', vi.fn(async () => answers(raw.scales)));
    const t0 = performance.now();
    expect(await createSwpcClient({ cache }).fetch('scales')).toMatchObject({ state: 'live' });
    expect(performance.now() - t0).toBeLessThan(2000);
  });

  it('the cache is bounded: the oldest series go first', () => {
    const record = (key, storedAt, sizeBytes) => ({ key, storedAt, sizeBytes });
    expect(swpcCacheVictims([record('new', 3, 9), record('old', 1, 9), record('mid', 2, 9)], 20)).toEqual(['old']);
    expect(SWPC_CACHE_MAX_BYTES).toBe(2 * 1024 * 1024);
  });
});

describe('LOT 90: the panel asks on its own rhythm', () => {
  // The smallest DOM the panel needs; only its requests are looked at here (the drawing: browser captures of LOT 90).
  function fakeDom() {
    const node = () => ({ attributes: {}, children: [], classList: { add() {} }, setAttribute(k, v) { this.attributes[k] = v; }, append(...c) { this.children.push(...c); }, replaceChildren(...c) { this.children = c; }, addEventListener() {}, contains: () => false, querySelectorAll: () => [], querySelector: () => null, clientWidth: 340 });
    const listeners = {};
    const doc = { hidden: false, activeElement: null, createElement: node, createElementNS: node, addEventListener: (type, fn, { signal }) => { listeners[type] = fn; signal.addEventListener('abort', () => { delete listeners[type]; }); } };
    vi.stubGlobal('document', doc);
    vi.stubGlobal('window', { setInterval: (...a) => setInterval(...a), clearInterval: (t) => clearInterval(t) });
    return { doc, listeners, strip: node(), root: node() };
  }
  const compact = { scales: compactScales(raw.scales), kp: compactKp(raw.kp), wind: compactWind(raw.wind), flares: compactFlares(raw.flares), xray6h: compactXray(raw.xray), xray1d: compactXray(raw.xray), spacecraft: compactSpacecraft(raw.rtsw), xray7d: compactXray(raw.xray), xray3d: compactXray(raw.xray), wind7d: compactWind(raw.wind) };
  function setup({ fail = false, scene = { followNow: true, sceneMs: NOW } } = {}) {
    vi.useFakeTimers({ now: NOW });
    const dom = fakeDom(); const calls = {}; let signal = null;
    const client = {
      cached: async () => null, dispose: vi.fn(),
      fetch: async (name, options) => { signal = options.signal; (calls[name] ||= []).push(Date.now() - NOW); if (fail) throw new Error('offline'); return { data: compact[name], state: 'live', error: null, fetchedAt: Date.now(), via: 'direct' }; },
    };
    const panel = createSpaceWeatherPanel({ strip: dom.strip, root: dom.root, client, scene: () => scene });
    return { ...dom, calls, panel, client, scene, signal: () => signal };
  }

  it('closed: four light series; open: the rest; each again only after its own minutes', async () => {
    const t = setup();
    await vi.advanceTimersByTimeAsync(1000);
    expect(Object.keys(t.calls)).toEqual(['scales', 'kp', 'wind', 'xray6h']);
    t.panel.setOpen(true);
    await vi.advanceTimersByTimeAsync(10 * 60_000 + 30_000);
    expect(Object.fromEntries(Object.entries(t.calls).map(([k, v]) => [k, v.length]))).toEqual({ scales: 3, kp: 2, wind: 6, xray6h: 3, flares: 3, xray1d: 1, spacecraft: 1 });
    t.panel.dispose();
  });

  it('a failure is asked again after 10 s, 30 s, 1 min, then every 5 min', async () => {
    const t = setup({ fail: true });
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    const gaps = t.calls.scales.slice(1).map((at, i) => at - t.calls.scales[i]);
    expect(gaps.slice(0, 3)).toEqual([15_000, 30_000, 60_000]); // the timer runs every 15 s
    expect(gaps.slice(3).every((g) => g >= 300_000)).toBe(true);
    t.panel.dispose();
  });

  it('hidden: nothing is asked; out of range: nothing either; after dispose: aborted, no timer, no listener', async () => {
    const t = setup();
    await vi.advanceTimersByTimeAsync(1000);
    t.doc.hidden = true;
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(t.calls.wind).toHaveLength(1);
    t.doc.hidden = false;
    Object.assign(t.scene, { followNow: false, sceneMs: NOW - 30 * DAY_MS });
    t.panel.setOpen(true);
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(Object.values(t.calls).map((c) => c.length)).toEqual([1, 1, 1, 1]);
    t.panel.dispose();
    expect(t.signal().aborted).toBe(true);
    expect(t.client.dispose).toHaveBeenCalled();
    expect(t.listeners).toEqual({});
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a past scene: its large files once, not on a rhythm', async () => {
    const t = setup({ scene: { followNow: false, sceneMs: Date.parse('2026-12-13T09:45:00Z') - 4 * DAY_MS } });
    await vi.advanceTimersByTimeAsync(1000);
    expect(Object.keys(t.calls)).toEqual(['kp']);
    t.panel.setOpen(true);
    await vi.advanceTimersByTimeAsync(3 * HOUR_MS);
    expect(t.calls.xray7d).toHaveLength(1);
    expect(t.calls.wind7d).toHaveLength(1);
    t.panel.dispose();
  });
});

describe('LOT 90: sources and page', () => {
  it('two SWPC sources with their own provenance, public domain, no proxy', () => {
    expect(SOURCE_DEFINITIONS.swpcObserved).toMatchObject({ provenance: 'observed', observatories: ['living-sun'] });
    expect(SOURCE_DEFINITIONS.swpcForecast).toMatchObject({ provenance: 'prediction', observatories: ['living-sun'] });
    for (const id of ['swpcObserved', 'swpcForecast']) {
      expect(SOURCE_DEFINITIONS[id].license).toMatch(/public domain/);
      expect(SOURCE_DEFINITIONS[id].access.requiresProxy).toBe(false);
    }
    expect(platformRegistry.getObservatory('living-sun').features).toContain('Space weather (NOAA SWPC)');
  });

  it('the panel says what GOES does not give and what is not available', () => {
    const panel = text('src/sun/space-weather-panel.js');
    expect(panel).toContain('it does not give a flare’s position on the Sun');
    expect(panel).toContain('Space weather is not available for this date.');
    expect(text('living-sun.html')).toMatch(/id="sunWeatherView" role="tabpanel"/);
  });

  it('no geometry while an image may still come: the stage holds, then crossfades', () => {
    const app = text('src/sun/sun-app.js');
    expect(app).toContain("return state === 'delayed' ? 'geometry' : 'hold';");
    expect(app).toContain("if (shown !== null && shown !== 'lapse' && kind !== shown) crossfade();"); // LOT 93: never around a time-lapse frame
    expect(text('styles/sun.css')).toContain('#sunStageFade.is-fading { opacity: 0; transition: opacity 0.6s ease; }');
  });
});
