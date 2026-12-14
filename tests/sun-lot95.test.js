// LOT 95 (SUN-06): the NOAA active regions on the disc of Living Sun. No network; the samples are NOAA's own records.
import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Astronomy from '../lib/astronomy-engine@2.1.19/esm/astronomy.js';
import { SOURCE_DEFINITIONS } from '../src/config/source-registry.js';
import {
  compactFlareRegions, compactRegions, driftCarrington, flareRegion, flaresOfRegion, locationText, magneticText, placeLabels,
  regionName, regionsOnDisc, reportAt, siderealDegPerDay,
} from '../src/sun/active-regions.js';
import { createRegionsPanel, regionUnder } from '../src/sun/active-regions-panel.js';
import { solarDiscGeometry } from '../src/sun/solar-disc-geometry.js';
import { compactFlares } from '../src/sun/space-weather.js';
import { createSwpcClient } from '../src/sun/swpc-client.js';

const text = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const raw = JSON.parse(text('tests/fixtures/swpc-regions-2026-12-14.json'));
const goes = compactFlares(JSON.parse(text('tests/fixtures/swpc-2026-12-13.json')).flares).flares;
const record = compactRegions(raw.regions);
const events = compactFlareRegions(raw.events);
const at = (iso) => Date.parse(iso);
const HOUR = 3_600_000;
afterEach(() => { vi.unstubAllGlobals(); });

describe('LOT 95: the NOAA records as values', () => {
  it('a report is valid at 24:00 UTC of its day: the record of the current day is never used before that', () => {
    expect(record.days.map((d) => d.date)).toEqual(['2026-12-07', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14']);
    expect(record.days[1].validAt).toBe(at('2026-12-12T00:00:00Z'));
    expect(reportAt(record, at('2026-12-14T09:00:00Z')).date).toBe('2026-12-13');
    expect(reportAt(record, at('2026-12-12T23:59:59Z')).date).toBe('2026-12-11');
    expect(reportAt(record, at('2026-12-13T00:00:00Z')).date).toBe('2026-12-12');
  });

  it('outside the reports there is none: before the first one, or over three days after the last', () => {
    expect(reportAt(record, at('2026-12-07T12:00:00Z'))).toBeNull();
    expect(reportAt(record, at('2026-12-11T00:00:00Z')).date).toBe('2026-12-07');
    expect(reportAt(record, at('2026-12-11T00:00:01Z'))).toBeNull();
    expect(reportAt(null, at('2026-12-12T12:00:00Z'))).toBeNull();
  });

  it('west is positive here, east in NOAA’s file: every position agrees with the text NOAA prints', () => {
    const printed = raw.regions.filter((r) => !r.location.includes('*'));
    expect(printed.length).toBe(22);
    expect(printed.map((r) => locationText(r.latitude, -r.longitude))).toEqual(printed.map((r) => r.location));
  });

  it('numbers, classes and missing values: nothing is filled in', () => {
    expect([4588, 14588].map(regionName)).toEqual(['14588', '14588']);
    expect(['A', 'BGD', null, 'Z9'].map(magneticText)).toEqual(['alpha (α)', 'beta-gamma-delta (βγδ)', null, 'Z9']);
    const plage = record.days.find((d) => d.date === '2026-12-13').regions.find((r) => r.region === 4591);
    expect(plage).toMatchObject({ lat: 18, west: 61, area: null, mcintosh: null, spots: null, magnetic: null });
  });

  it('another format is refused, not shown as an empty Sun', () => {
    for (const bad of [null, {}, [], [{ message: 'maintenance' }]]) expect(() => compactRegions(bad)).toThrow(/unexpected SWPC format/);
    for (const bad of [null, {}, [], [{ type: 'XRA' }]]) expect(() => compactFlareRegions(bad)).toThrow(/unexpected SWPC format/);
  });
});

describe('LOT 95: the position at the time of the image', () => {
  it('Howard, Harvey & Forgach 1990, sidereal: 14.33 deg/day at the equator, slower towards the poles, the same on both sides', () => {
    expect(siderealDegPerDay(0)).toBeCloseTo(2.894 * 1e-6 * 86_400 * 180 / Math.PI, 9);
    expect(siderealDegPerDay(0)).toBeCloseTo(14.326, 3);
    expect(siderealDegPerDay(30)).toBeCloseTo(13.682, 3);
    expect(siderealDegPerDay(-30)).toBe(siderealDegPerDay(30));
    expect(driftCarrington(359.95, 0, 24 * HOUR)).toBeCloseTo(0.092, 3); // ahead of the Carrington frame, across 360
    expect(driftCarrington(100, 45, 24 * HOUR)).toBeLessThan(99);
  });

  // L0 moves by 13.2 deg/day as seen from the Earth; the header of an image gives it for its own time.
  const report = record.days.find((d) => d.date === '2026-12-11');
  const grid = (hours) => ({ b0Deg: -0.7, l0Deg: 60 - (13.2 * hours) / 24, pDeg: 11 });

  it('at the time of the report a region is where NOAA puts it', () => {
    const regions = regionsOnDisc(report, { imageMs: report.validAt, grid: grid(0), reportL0Deg: 60 });
    expect(regions.map((r) => r.location)).toEqual(['S03W46', 'S12W33', 'N18W33', 'N16W74']);
    const r = regions[0];
    expect(r.x).toBeCloseTo(Math.cos(-3 * Math.PI / 180) * Math.sin(46 * Math.PI / 180), 6); // west to the right
    expect(r.y).toBeLessThan(0);
  });

  it('later it has rotated west, earlier it was east; what passed the limb is not on the disc', () => {
    const west = (hours) => regionsOnDisc(report, { imageMs: report.validAt + hours * HOUR, grid: grid(hours), reportL0Deg: 60 }).map((r) => r.westAtImage);
    const [later, earlier] = [west(12), west(-12)];
    for (const [i, r] of report.regions.entries()) { expect(later[i] - r.west).toBeGreaterThan(6); expect(later[i] - r.west).toBeLessThan(7.2); expect(earlier[i]).toBeLessThan(r.west); }
    const day = regionsOnDisc(report, { imageMs: report.validAt + 36 * HOUR, grid: grid(36), reportL0Deg: 60 });
    expect(day.map((r) => [r.region, r.onDisc])).toEqual([[4587, true], [4588, true], [4591, true], [4590, false]]);
  });

  it('LOT 97: seen from the Earth the rotation is synodic: the sidereal rate less the Earth’s own motion', () => {
    for (const [start, earth] of [['2026-01-03', 1.019], ['2026-07-06', 0.953], ['2026-12-12', 1.016]]) {
      const t0 = at(`${start}T00:00:00Z`);
      const l0 = (ms) => solarDiscGeometry(Astronomy, new Date(ms)).l0Deg;
      for (const lat of [0, 15, -30]) {
        const day = { validAt: t0, regions: [{ ...report.regions[0], lat, west: -20 }] };
        const [r] = regionsOnDisc(day, { imageMs: t0 + 24 * HOUR, grid: { b0Deg: 0, l0Deg: l0(t0 + 24 * HOUR) }, reportL0Deg: l0(t0) });
        expect(siderealDegPerDay(lat) - (r.westAtImage + 20), `${start} lat ${lat}`).toBeCloseTo(earth, 1);
      }
    }
  });

  it('without the ephemeris NOAA’s own Carrington longitude is used; without both there is no position', () => {
    const one = { validAt: report.validAt, regions: [report.regions[0], { ...report.regions[0], carrington: null }] };
    const [own, none] = regionsOnDisc(one, { imageMs: report.validAt, grid: { ...grid(0), l0Deg: report.regions[0].carrington - 46 }, reportL0Deg: null });
    expect(own.location).toBe('S03W46');
    expect(none).toMatchObject({ location: null, onDisc: false });
  });
});

describe('LOT 95: flares and regions, only as NOAA writes them', () => {
  it('a GOES flare takes the region of the same event, or none', () => {
    const region = (begin) => flareRegion(goes.find((f) => f.begin === at(begin)), events);
    expect(region('2026-12-12T00:08:00Z')).toBe(4590);
    expect(region('2026-12-12T12:24:00Z')).toBe(4588);
    expect(region('2026-12-12T20:55:00Z')).toBeNull(); // in the list, without a region
    const c97 = goes.find((f) => f.begin === at('2026-12-12T00:08:00Z'));
    expect(flareRegion({ ...c97, satellite: 16 }, events)).toBeNull();
    expect(flareRegion({ ...c97, begin: c97.begin + 60_000, peak: c97.peak + 60_000 }, events)).toBeNull(); // near is not the same
    expect(flareRegion(c97, null)).toBeNull();
  });

  it('the flares of a region: up to the scene time, newest first, once although two GOES saw them', () => {
    const list = flaresOfRegion(events, 4590, at('2026-12-12T06:00:00Z'));
    expect(list.map((f) => f.peakClass)).toEqual(['C9.7', 'C1.1', 'C1.1', 'B8.5', 'B7.9', 'B7.0', 'B8.6']);
    expect(flaresOfRegion(events, 4590, at('2026-12-11T10:00:00Z'))[0].begin).toBe(at('2026-12-11T08:06:00Z'));
    expect(flaresOfRegion(events, 4592, at('2026-12-14T12:00:00Z'))).toEqual([]);
  });
});

describe('LOT 95: labels', () => {
  const bounds = { x0: 0, y0: 0, x1: 400, y1: 400 };
  const hit = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

  it('a crowd of regions: no label covers another, a marker, an obstacle or the edge', () => {
    const items = Array.from({ length: 24 }, (_, i) => ({ x: 150 + (i % 6) * 22, y: 150 + Math.floor(i / 6) * 20, w: 42, h: 16, weight: i }));
    const obstacle = { x0: 280, y0: 100, x1: 320, y1: 300 };
    const boxes = placeLabels(items, { bounds, obstacles: [obstacle] });
    const shown = boxes.filter(Boolean);
    const clashes = shown.filter((a, i) => shown.some((b, j) => i !== j && hit(a, b)) || hit(a, obstacle) || a.x0 < 0 || a.y0 < 0 || a.x1 > 400 || a.y1 > 400
      || items.some(({ x, y }) => hit(a, { x0: x - 6, y0: y - 6, x1: x + 6, y1: y + 6 })));
    expect(clashes).toEqual([]);
    expect(shown.length).toBeGreaterThan(8);
    expect(boxes.at(-1)).not.toBeNull(); // the largest chooses first
  });

  it('the click: the label, else the nearest marker within reach', () => {
    const hits = [{ region: 1, x: 100, y: 100, box: { x0: 110, y0: 92, x1: 150, y1: 108 } }, { region: 2, x: 112, y: 100, box: null }];
    expect([[130, 100], [101, 100], [112, 89], [100, 130]].map(([x, y]) => regionUnder(hits, x, y))).toEqual([1, 1, 2, null]);
  });
});

describe('LOT 95: the list and the details', () => {
  class Node {
    constructor(tag) { Object.assign(this, { tag, children: [], attributes: {}, listeners: {}, dataset: {}, hidden: false }); }
    setAttribute(k, v) { this.attributes[k] = v; if (k.startsWith('data-')) this.dataset[k.slice(5)] = v; if (k === 'hidden') this.hidden = true; }
    append(...c) { this.children.push(...c); }
    replaceChildren(...c) { this.children = c; }
    addEventListener(type, fn) { this.listeners[type] = fn; }
    contains() { return false; }
    set textContent(v) { this.children = [v]; }
    get textContent() { return this.children.map((c) => (typeof c === 'object' ? c.textContent : String(c))).join(' '); }
  }
  function open(model) {
    vi.stubGlobal('document', { createElement: (tag) => new Node(tag), activeElement: null });
    const root = new Node('section');
    const panel = createRegionsPanel({ root, model: () => model, onSelect: vi.fn(), signal: null });
    panel.render();
    const [, when, list, detail] = root.children;
    return { root, panel, when, list, detail };
  }
  const report = reportAt(record, at('2026-12-14T09:00:00Z'));
  const l0 = 39; // NOAA: 14588 at W60 and Carrington 99
  const imageMs = report.validAt + 8.5 * HOUR;
  const base = { enabled: true, state: 'live', range: null, report, imageMs, sceneMs: imageMs, playing: false, flares: events, flaresState: 'live',
    regions: regionsOnDisc(report, { imageMs, grid: { b0Deg: -0.9, l0Deg: l0 - 4.67, pDeg: 10 }, reportL0Deg: l0 }) };

  it('a region past the limb stays in the list, last, and is said to be there; the age of the report is written', () => {
    const { when, list } = open(base);
    expect(when.textContent).toBe('NOAA report of 13 Dec 2026, positions valid at 2026-12-14 00:00 UTC, 8 h 30 min before the image · live.');
    expect(list.children.map((li) => li.textContent)).toEqual(['AR 14592 N18E45', 'AR 14591 N18W66', 'AR 14588 S11W65', 'AR 14587 S03W80', 'AR 14590 beyond the limb at image time']);
  });

  it('details: reported, computed and predicted stay apart', () => {
    const { panel, detail } = open(base);
    panel.select(4588);
    const said = detail.textContent;
    expect(detail.hidden).toBe(false);
    for (const part of ['AR 14588', 'reported NOAA / USAF region summary, 13 Dec 2026', 'S11W60 at 12-14 00:00 UTC', 'beta (β)', 'Cao', '10 millionths', 'computed S11W65 at 2026-12-14 08:30 UTC', 'predicted NOAA flare probabilities in this report: C 15% · M 1% · X 1%', 'C2.5 2026-12-13 22:39 23:26']) expect(said).toContain(part);
    panel.select(4591);
    expect(detail.textContent).toContain('none (no sunspots in the report)');
    expect(detail.textContent).toContain('not given');
  });

  it('no data: a clear text and no region', () => {
    const none = { ...base, report: null, regions: [], imageMs: null };
    const said = (extra) => { const { when, list } = open({ ...none, ...extra }); expect(list.children).toHaveLength(0); return when.textContent; };
    expect(said({ state: 'unavailable' })).toMatch(/No answer from NOAA SWPC.*No region is shown/);
    expect(said({ state: 'none', range: [at('2026-11-16T00:00:00Z'), at('2026-12-14T00:00:00Z')] })).toBe('Not available for this scene time: NOAA’s file holds the reports valid from 2026-11-16 00:00 UTC to 2026-12-14 00:00 UTC. No region is shown.');
    expect(open({ ...base, state: 'stale' }).when.textContent).toMatch(/stale cache/);
    expect(open({ ...base, enabled: false }).root.hidden).toBe(true);
  });
});

describe('LOT 95: the source', () => {
  it('direct first, the proxy only after a failure (LOT 97); a kept report comes back as stale', async () => {
    const records = new Map(); const urls = [];
    const cache = { get: async (k) => records.get(k) || null, set: async (k, value, meta) => { records.set(k, { key: k, value, storedAt: Date.now(), sizeBytes: 1, ...meta }); }, touch: async () => {}, listPrefix: async () => [...records.values()], remove: async (k) => records.delete(k) };
    let online = false;
    vi.stubGlobal('fetch', vi.fn(async (url) => { urls.push(String(url)); if (!online) throw new TypeError('blocked'); return new Response(JSON.stringify(raw.regions), { status: 200, headers: { 'Content-Type': 'application/json' } }); }));
    const client = createSwpcClient({ cache, proxyBase: 'https://x.test/nasaproxy', proxyEnabled: true });
    await expect(client.fetch('regions')).rejects.toThrow();
    online = true;
    expect(await client.fetch('regions', { force: true })).toMatchObject({ state: 'live', via: 'direct', data: record });
    expect(urls.map((u) => new URL(u).host)).toEqual(['services.swpc.noaa.gov', 'x.test', 'services.swpc.noaa.gov']);
    await vi.waitFor(() => expect(records.size).toBe(1));
    online = false;
    expect(await client.fetch('regions', { force: true })).toMatchObject({ state: 'stale', data: record });
    expect(new Set(urls)).toEqual(new Set(['https://services.swpc.noaa.gov/json/solar_regions.json', 'https://x.test/nasaproxy/swpc/json/solar_regions.json']));
  });

  it('registered as reported, public domain; the toggle is on and apart from the grid', () => {
    expect(JSON.stringify(SOURCE_DEFINITIONS.swpcRegions)).toMatch(/reported/);
    expect(JSON.stringify(SOURCE_DEFINITIONS.swpcRegions)).toMatch(/public domain/i);
    const page = text('living-sun.html');
    expect(page).toMatch(/<input[^>]*id="sunRegionsToggle"[^>]*checked/);
    expect(page).toContain('id="sunRegions"');
  });
});
