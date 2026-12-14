// LOT 96: nothing of NOAA, no refused request and no missing file leaves the stage of Living Sun black. No network.
// The whole page with these faults in a real browser: captures of LOT 96 (27 cases); here, the parts.
import fs from 'node:fs';
import vm from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHelioviewerClient } from '../src/sun/helioviewer-client.js';
import { createRegionsPanel, drawRegions } from '../src/sun/active-regions-panel.js';
import { compactFlareRegions, compactRegions } from '../src/sun/active-regions.js';
import { rateLimitWaitMs, SUN_RETRY_DELAYS_MS } from '../src/sun/sun-app.js';

const text = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const raw = JSON.parse(text('tests/fixtures/swpc-regions-2026-12-14.json'));
const html = text('living-sun.html');
const app = text('src/sun/sun-app.js');
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

class Node {
  constructor(tag) { Object.assign(this, { tag, children: [], attributes: {}, listeners: {}, dataset: {}, style: {}, hidden: false }); }
  setAttribute(k, v) { this.attributes[k] = v; if (k.startsWith('data-')) this.dataset[k.slice(5)] = v; }
  append(...c) { this.children.push(...c); }
  appendChild(c) { this.children.push(c); }
  replaceChildren(...c) { this.children = c; }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  contains() { return false; }
  set textContent(v) { this.children = [v]; }
  get textContent() { return this.children.map((c) => (typeof c === 'object' ? c.textContent : String(c))).join(' '); }
}

describe('LOT 96: the NOAA part fails alone', () => {
  it('fields that are null, of another type or missing: the good rows stay, nothing throws', () => {
    const odd = raw.regions.map((r, i) => ({ ...r, region: i % 3 ? r.region : null, area: 'x', spot_class: 7, number_spots: {}, mag_class: [], c_flare_probability: 'n/a', observed_date: i % 5 ? r.observed_date : '2026-13-45' }));
    const { days } = compactRegions([null, 7, {}, ...odd]);
    const rows = days.flatMap((d) => d.regions);
    expect(rows.length).toBeGreaterThan(5);
    expect(rows.filter((r) => r.area !== null || r.mcintosh !== null || r.spots !== null || r.magnetic !== null || r.chance[0] !== null)).toEqual([]);
    expect(compactFlareRegions([null, 3, ...raw.events]).flares.length).toBe(compactFlareRegions(raw.events).flares.length);
  });

  it('the panel says unavailable instead of throwing, and comes back with the next good answer', () => {
    vi.stubGlobal('document', { createElement: (tag) => new Node(tag), activeElement: null });
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const root = new Node('section');
    let broken = true;
    const model = () => { if (broken) throw new Error('bad NOAA data'); return { enabled: true, state: 'loading', report: null, regions: [], imageMs: null, flares: null, flaresState: 'loading' }; };
    const panel = createRegionsPanel({ root, model, onSelect() {}, signal: null });
    expect(() => { panel.render(); panel.render(); }).not.toThrow();
    const [, when, list, detail] = root.children;
    expect([when.textContent, when.dataset.state, list.children.length, detail.hidden]).toEqual(['Active regions unavailable: the NOAA data could not be shown.', 'unavailable', 0, true]);
    expect(said).toHaveBeenCalledTimes(1); // once, not at every drawn frame
    broken = false;
    panel.render();
    expect(when.textContent).toMatch(/^Loading the region report/);
  });

  it('a drawing that fails gives the canvas back as it was', () => {
    const ctx = { save: vi.fn(), restore: vi.fn(), measureText: () => { throw new Error('no font'); } };
    expect(() => drawRegions({ getContext: () => ctx, clientWidth: 400, clientHeight: 800 }, { regions: [{ region: 4588, onDisc: true }], toScreen: () => ({ x: 1, y: 1 }), selected: null, short: true, obstacles: [] })).toThrow('no font');
    expect([ctx.save.mock.calls.length, ctx.restore.mock.calls.length]).toEqual([1, 1]);
  });

  it('the page: the images are asked for first, the regions only after a first view, every call to NOAA parts behind safely()', () => {
    expect(app.indexOf('\n  loadClosest();\n')).toBeGreaterThan(0);
    expect(app.indexOf('\n  loadClosest();\n')).toBeLessThan(app.indexOf('createSpaceWeatherPanel({'));
    expect(app).toContain('const regions = firstView && showRegions && regionFileCovers();');
    const calls = app.split('\n').filter((line) => /weather\??\.(refresh|sceneChanged|setOpen)\(|= createSpaceWeatherPanel\(|createRegionsPanel\(|hitRegions\(labelBoxes\)(?! \{)/.test(line));
    expect(calls.length).toBeGreaterThanOrEqual(7);
    expect(calls.filter((line) => !line.includes('safely('))).toEqual([]);
  });
});

describe('LOT 96: HTTP 429 on the still image', () => {
  it('the wait is the one the proxy asks for, at most one hour; other failures have none', () => {
    const refused = (retryAfter) => Object.assign(new Error('outer'), { cause: Object.assign(new Error('HTTP 429'), { status: 429, retryAfter }) });
    expect([refused(37_000), refused(null), refused(9e9), new Error('HTTP 500'), null].map(rateLimitWaitMs)).toEqual([37_000, 0, 3_600_000, null, null]);
  });

  it('six refusals of one round, milliseconds apart, make one retry after the asked wait (not 60 s)', () => {
    vi.useFakeTimers();
    try {
      const body = /  function cancelRetry\(\)[\s\S]*?\n  function scheduleRetry[\s\S]*?\n  \}\n/.exec(app)[0];
      const retryFailed = vi.fn();
      const schedule = new Function('rateLimitWaitMs', 'SUN_RETRY_DELAYS_MS', 'window', 'retryFailed',
        `let disposed = false, waitUntil = 0, retryAt = 0, retryTimer = 0, retryCount = 0; ${body}; return scheduleRetry;`)(rateLimitWaitMs, SUN_RETRY_DELAYS_MS, globalThis, retryFailed);
      for (let i = 0; i < 6; i += 1) { schedule(Object.assign(new Error('HTTP 429'), { status: 429, retryAfter: 12_000 })); vi.advanceTimersByTime(1); }
      vi.advanceTimersByTime(11_990);
      expect(retryFailed).toHaveBeenCalledTimes(0);
      vi.advanceTimersByTime(20);
      expect(retryFailed).toHaveBeenCalledTimes(1);
      schedule(new Error('HTTP 500')); // the second round: the second step of the usual waits
      vi.advanceTimersByTime(SUN_RETRY_DELAYS_MS[1]);
      expect(retryFailed).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });

  it('a refused tile is not asked again by the client (the page waits); a broken one is, once', async () => {
    const tries = async (status) => {
      const error = Object.assign(new Error('x'), { cause: { status } });
      const fetchBlob = vi.fn(async () => { throw error; });
      await createHelioviewerClient({ base: 'http://x.test', fetchBlob, cache: { get: async () => null, set: async () => null } }).tile('1', 0, 0, 4.8).catch(() => {});
      expect(fetchBlob.mock.calls.every(([, , o]) => o.retries === 0)).toBe(true); // the runtime would wait in silence
      return fetchBlob.mock.calls.length;
    };
    expect([await tries(429), await tries(404), await tries(502), await tries(undefined)]).toEqual([1, 1, 2, 2]);
  });
});

describe('LOT 96: the guard in the page itself', () => {
  const code = /<script>\n([\s\S]*?)<\/script>/.exec(html)[1];
  function open({ search = '', before = '', reloaded = null } = {}) {
    const nodes = { sunStage: new Node('canvas'), sunStatus: new Node('p'), sunClaim: new Node('p') };
    const drawn = [];
    Object.assign(nodes.sunStage, { clientWidth: 412, clientHeight: 915, getContext: () => new Proxy({}, { get: (_, k) => (...a) => drawn.push([k, ...a]), set: () => true }) });
    const on = {}; const timers = []; const store = new Map(reloaded ? [['sun-reloaded', reloaded]] : []);
    const listen = (type, fn) => { (on[type] ||= []).push(fn); };
    const window = { devicePixelRatio: 2, addEventListener: listen };
    const body = new Node('body');
    const context = vm.createContext({
      window, location: { search, reload: vi.fn(), href: 'https://x.test/living-sun.html' }, navigator: { userAgent: 'Old phone', onLine: true }, innerWidth: 412, innerHeight: 915, devicePixelRatio: 2, console: { error() {}, warn() {} },
      document: { body, hidden: false, addEventListener: listen, getElementById: (id) => nodes[id] || null, createElement: (tag) => new Node(tag), querySelectorAll: () => [] },
      Element: class { append() {} }, sessionStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) },
      setTimeout: (fn, ms) => { timers.push([ms, fn]); return 1; }, clearTimeout() {}, MutationObserver: class { observe() {} disconnect() {} }, URL,
    });
    vm.runInContext(before + code, context);
    on.readystatechange.forEach((fn) => fn());
    return { nodes, drawn, body, context, fire: (type, event) => on[type]?.forEach((fn) => fn(event)), late: () => { for (const wait of [8000, 1000]) timers.filter(([ms]) => ms === wait).forEach(([, fn]) => fn()); } };
  }
  const circles = (p) => p.drawn.filter(([k]) => k === 'arc').length;

  it('the page has not started after 8 s: an outline, the reason and a Reload button, never a claim of an image', () => {
    const p = open();
    expect(circles(p)).toBe(0);
    p.late();
    expect(circles(p)).toBe(1);
    expect(p.nodes.sunStatus.textContent).toMatch(/not started.*still loading.*Reload/);
    expect(p.nodes.sunClaim.textContent).toBe('Outline only — no ephemeris and no SDO image shown.');
  });

  it('it stands before the style files: one that never comes cannot hold it back', () => {
    expect(html.indexOf('<script>')).toBeLessThan(html.indexOf('rel="stylesheet"'));
  });

  it('the page runs: its stage is never touched; stopped by an error behind the dark hold, it is', () => {
    for (const shown of ['hold', 'image', 'geometry']) { const p = open(); p.nodes.sunStage.dataset.shown = shown; p.late(); expect(circles(p), shown).toBe(0); }
    const p = open(); p.nodes.sunStage.dataset.shown = 'hold';
    p.fire('sun-not-started', { detail: new Error('crash at start') });
    expect(circles(p)).toBe(1);
    expect(p.nodes.sunStatus.textContent).toContain('crash at start');
  });

  it('a file that fails: one reload, then the outline; with ?debug=1 no reload, so the cause can be read', () => {
    const failed = { target: { tagName: 'SCRIPT' } };
    const first = open(); first.fire('error', failed);
    expect([first.context.location.reload.mock.calls.length, circles(first)]).toEqual([1, 0]);
    const again = open({ reloaded: '1' }); again.fire('error', failed);
    expect([again.context.location.reload.mock.calls.length, circles(again)]).toEqual([0, 1]);
    const debug = open({ search: '?debug=1' }); debug.fire('error', failed);
    expect([debug.context.location.reload.mock.calls.length, circles(debug)]).toEqual([0, 1]);
  });

  it('?debug=1 writes the errors on the page; without it nothing is added', () => {
    const run = (search) => { const p = open({ search }); p.fire('error', { target: p.context.window, message: 'x is not a function', filename: 'a.js', lineno: 3 }); p.fire('unhandledrejection', { reason: new Error('lost promise') }); return p.body.children.map((n) => n.textContent).join('\n'); };
    expect(run('?debug=1')).toMatch(/Old phone[\s\S]*ERROR x is not a function \(a\.js:3\)[\s\S]*unhandled: [\s\S]*lost promise/);
    expect([run(''), run('?debug=0'), run('?xdebug=1')]).toEqual(['', '', '']);
  });

  it('a browser without Array.at, replaceChildren and throwIfAborted gets them; the syntax is that of old browsers', () => {
    const { context } = open({ before: 'delete Array.prototype.at; window.AbortSignal = this.AbortSignal = class AbortSignal {};\n' });
    expect(vm.runInContext('[[1, 2, 3].at(-1), [1, 2, 3].at(0), [1].at(5), [].at(-1), typeof Element.prototype.replaceChildren, typeof AbortSignal.prototype.throwIfAborted]', context)).toEqual([3, 1, undefined, undefined, 'function', 'function']);
    expect(code.replace(/\/\/.*$/gm, '')).not.toMatch(/=>|\?\.|\?\?|\blet\b|\bconst\b|`/);
  });
});
