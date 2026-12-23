// HIM-FIX-01: one canonical Living Himalaya route, /#living-himalaya and /#living-himalaya/<summit>.
//   - a summit chosen in the frame (list, marker) writes #living-himalaya/<summit>; Close writes #living-himalaya;
//     Back / Forward walk the same way back and the frame shows the summit of the address;
//   - the address opened directly (or reloaded) opens that summit, for every summit; an unknown name opens the overview;
//   - the Atlas card and the Earth link go to the canonical route; living-himalaya.html opened on its own redirects there.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HIMALAYA_ALL_PEAK_IDS, HIMALAYA_PEAK_IDS } from '../src/config/himalaya-peaks.js';
import { platformRegistry } from '../src/core/platform-registry.js';
import {
  OBSERVATORY_FOCUS_MESSAGE, OBSERVATORY_SET_FOCUS_MESSAGE, readFocusMessage,
} from '../src/core/observatory/observatory-messages.js';
import { initObservatoryModuleController } from '../src/atlas/observatory-module-controller.js';
import { createHimalayaFocusLink } from '../src/himalaya/himalaya-focus-link.js';
import { enterHimalaya } from '../src/earth/layers/himalaya-peaks.js';

// The portal transition (LOT 89/90) draws in a real page; here only its order matters: it lets the Atlas enter.
vi.mock('../src/gateway/portal-transition.js', () => ({
  createAtlasTransition: () => ({ enter: async () => true, beforeReveal: async () => {}, beginReturn() {}, finishReturn() {}, dispose() {} }),
}));

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const text = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const ORIGIN = 'https://lumi.test';

// ---- The message contract --------------------------------------------------------------------------------------
describe('HIM-FIX-01 focus messages: strict', () => {
  const source = {};
  const options = { type: OBSERVATORY_FOCUS_MESSAGE, id: 'living-himalaya', origin: ORIGIN, source, isValidFocus: (f) => HIMALAYA_ALL_PEAK_IDS.includes(f) };
  const good = (focus) => ({ origin: ORIGIN, source, data: { type: OBSERVATORY_FOCUS_MESSAGE, id: 'living-himalaya', focus } });

  it('accepts a summit or null (closed)', () => {
    expect(readFocusMessage(good('everest'), options)).toEqual({ focus: 'everest' });
    expect(readFocusMessage(good(null), options)).toEqual({ focus: null });
  });

  it.each([
    ['another origin', { ...good('k2'), origin: 'https://evil.test' }],
    ['another window', { ...good('k2'), source: {} }],
    ['an unknown summit', good('nope')],
    ['a number', good(3)],
    ['an extra key', { ...good('k2'), data: { ...good('k2').data, time: 'x' } }],
    ['a missing key', { ...good('k2'), data: { type: OBSERVATORY_FOCUS_MESSAGE, id: 'living-himalaya' } }],
    ['another observatory', { ...good('k2'), data: { ...good('k2').data, id: 'living-earth' } }],
    ['the other direction', { ...good('k2'), data: { ...good('k2').data, type: OBSERVATORY_SET_FOCUS_MESSAGE } }],
    ['an array', { ...good('k2'), data: ['k2'] }],
  ])('refuses %s', (_name, event) => {
    expect(readFocusMessage(event, options)).toBeNull();
  });
});

// ---- The frame side (Living Himalaya) ----------------------------------------------------------------------------
function frameWindow({ framed = true } = {}) {
  const listeners = new Set();
  const parent = { posted: [], postMessage(data, origin) { this.posted.push({ data, origin }); } };
  const win = {
    location: { origin: ORIGIN },
    addEventListener: (type, fn, { signal } = {}) => { if (type !== 'message') return; listeners.add(fn); signal?.addEventListener('abort', () => listeners.delete(fn)); },
  };
  win.parent = framed ? parent : win;
  const receive = (data, { origin = ORIGIN, source = parent } = {}) => listeners.forEach((fn) => fn({ origin, source, data }));
  return { win, parent, receive, listeners };
}
function link(env, { embedded = true } = {}) {
  const controller = new AbortController();
  const state = { active: null, calls: [] };
  const focusLink = createHimalayaFocusLink({
    win: env.win, embedded, signal: controller.signal, isPeak: (id) => HIMALAYA_ALL_PEAK_IDS.includes(id), activeId: () => state.active,
    select: (id) => { state.active = id; state.calls.push(['select', id]); }, overview: () => { state.active = null; state.calls.push(['overview']); },
  });
  return { focusLink, state, abort: () => controller.abort() };
}

describe('HIM-FIX-01 the frame tells the Atlas, and follows it', () => {
  it('a summit chosen or Close: one message to the parent, same origin', () => {
    const env = frameWindow();
    const { focusLink } = link(env);
    expect(focusLink.report('everest')).toBe(true);
    expect(focusLink.report(null)).toBe(true);
    expect(focusLink.report('nope')).toBe(false);
    expect(env.parent.posted).toEqual([
      { data: { type: OBSERVATORY_FOCUS_MESSAGE, id: 'living-himalaya', focus: 'everest' }, origin: ORIGIN },
      { data: { type: OBSERVATORY_FOCUS_MESSAGE, id: 'living-himalaya', focus: null }, origin: ORIGIN },
    ]);
  });

  it('Back / Forward: the Atlas request selects the summit or shows the overview, nothing is reported back', () => {
    const env = frameWindow();
    const { state } = link(env);
    env.receive({ type: OBSERVATORY_SET_FOCUS_MESSAGE, id: 'living-himalaya', focus: 'k2' });
    env.receive({ type: OBSERVATORY_SET_FOCUS_MESSAGE, id: 'living-himalaya', focus: 'k2' }); // already shown: nothing
    env.receive({ type: OBSERVATORY_SET_FOCUS_MESSAGE, id: 'living-himalaya', focus: null });
    env.receive({ type: OBSERVATORY_SET_FOCUS_MESSAGE, id: 'living-himalaya', focus: 'lhotse' }, { source: {} }); // not the parent
    env.receive({ type: OBSERVATORY_FOCUS_MESSAGE, id: 'living-himalaya', focus: 'lhotse' }); // wrong direction
    expect(state.calls).toEqual([['select', 'k2'], ['overview']]);
    expect(env.parent.posted).toEqual([]);
  });

  it('not framed, or not embedded in the Atlas: nothing sent, nothing listened to; the listener ends with the app', () => {
    const alone = frameWindow({ framed: false });
    expect(link(alone).focusLink.report('everest')).toBe(false);
    expect(alone.listeners.size).toBe(0);
    const notAtlas = frameWindow();
    expect(link(notAtlas, { embedded: false }).focusLink.report('everest')).toBe(false);
    expect(notAtlas.listeners.size).toBe(0);
    const framed = frameWindow();
    const l = link(framed);
    expect(framed.listeners.size).toBe(1);
    l.abort();
    expect(framed.listeners.size).toBe(0);
    expect(l.focusLink.report('everest')).toBe(false);
  });

  it('the app wires it to the list, the markers and the Close button only', () => {
    const app = text('src/himalaya/himalaya-app.js');
    expect(app).toContain("on(button, 'click', () => { select(peak.id); reportFocus(peak.id); });");
    expect(app).toContain('onSelect: (id) => { select(id); reportFocus(id); }, reducedMotion,');
    expect(app).toContain("close.addEventListener('click', () => { showOverview(); reportFocus(null); }, { signal: listeners.signal });");
    expect(app.match(/reportFocus\(/g)).toHaveLength(4); // the three above + its definition
    expect(app).toContain("const close = element('button', 'himalaya-panel-close', 'Close');");
    expect(text('styles/himalaya.css')).toContain('.himalaya-panel-close {');
  });
});

// ---- The Atlas side: history ---------------------------------------------------------------------------------------
const saved = { window: globalThis.window, document: globalThis.document, history: globalThis.history };
const classList = () => { const set = new Set(); return { add: (...c) => c.forEach((x) => set.add(x)), remove: (...c) => c.forEach((x) => set.delete(x)), contains: (c) => set.has(c), toggle: (c, on) => (on ? set.add(c) : set.delete(c)) }; };

function installBrowser(url, { state = null } = {}) {
  const entries = [{ state, url }];
  let index = 0;
  const listeners = { popstate: new Set(), message: new Set() };
  const docListeners = { click: new Set() };
  const location = {
    get href() { return entries[index].url; },
    get hash() { return new URL(entries[index].url).hash; },
    get origin() { return new URL(entries[index].url).origin; },
  };
  const pop = () => queueMicrotask(() => listeners.popstate.forEach((fn) => fn({ state: entries[index].state })));
  const history = {
    get state() { return entries[index].state; },
    get length() { return entries.length; },
    pushState(next, _title, to) { entries.splice(index + 1); entries.push({ state: next, url: new URL(to, location.href).href }); index += 1; },
    replaceState(next, _title, to) { entries[index] = { state: next, url: new URL(to, location.href).href }; },
    back() { history.go(-1); },
    forward() { history.go(1); },
    go(delta) { const next = Math.max(0, Math.min(entries.length - 1, index + delta)); if (next === index) return; index = next; pop(); },
  };
  const stage = { hidden: true, classList: classList() };
  const mount = {
    children: [],
    replaceChildren(...children) { this.children = children; },
    querySelector(selector) { return selector === 'iframe' ? this.children.find((child) => child.tagName === 'IFRAME') || null : null; },
  };
  const returnButton = { handlers: [], addEventListener(type, fn) { if (type === 'click') this.handlers.push(fn); }, removeEventListener() {}, click() { this.handlers.forEach((fn) => fn()); } };
  const byId = { observatoryStage: stage, observatoryMount: mount, observatoryReturn: returnButton, observatoryMountStatus: { textContent: '' }, loadingScreen: { classList: classList(), querySelector: () => null } };
  globalThis.history = history;
  globalThis.window = {
    location, history, setTimeout, clearTimeout,
    matchMedia: () => ({ matches: true }),
    addEventListener: (type, fn) => listeners[type]?.add(fn),
    removeEventListener: (type, fn) => listeners[type]?.delete(fn),
  };
  globalThis.document = {
    body: { classList: classList() },
    getElementById: (id) => byId[id] || null,
    querySelectorAll: () => [],
    hidden: false,
    addEventListener: (type, fn) => docListeners[type]?.add(fn),
    removeEventListener: (type, fn) => docListeners[type]?.delete(fn),
    dispatchEvent: () => true,
  };
  const frameWindowOf = () => mount.querySelector('iframe')?.contentWindow;
  const post = (data, { origin = location.origin, source = frameWindowOf() } = {}) => listeners.message.forEach((fn) => fn({ origin, source, data }));
  const click = (href) => {
    const anchor = { target: '', hasAttribute: () => false, getAttribute: (name) => (name === 'href' ? href : null) };
    const event = { defaultPrevented: false, button: 0, target: { closest: () => anchor }, preventDefault() { this.defaultPrevented = true; } };
    docListeners.click.forEach((fn) => fn(event));
    return event;
  };
  return { stage, mount, location, history, returnButton, post, click, frameWindowOf, entries: () => entries.map((e) => e.url), index: () => index };
}

function fakeAdapter(id, extra = {}) {
  const frame = { tagName: 'IFRAME', contentWindow: { id: `${id}-window`, received: [], postMessage(data, origin) { this.received.push({ data, origin }); } } };
  return { id, ...extra, frame, start: vi.fn(async (_context, options) => { options.mount.replaceChildren(frame); }) };
}
function adapters() {
  const earth = fakeAdapter('living-earth', { acceptsFocus: (focus) => focus === 'himalaya' });
  const protein = fakeAdapter('living-protein');
  const himalaya = fakeAdapter('living-himalaya', { parentFocus: 'himalaya', acceptsFocus: (focus) => HIMALAYA_ALL_PEAK_IDS.includes(focus) });
  return { earth, protein, himalaya, list: [earth, protein, himalaya] };
}
const flush = async (ms = 0) => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, ms)); };
const focusMessage = (focus) => ({ type: OBSERVATORY_FOCUS_MESSAGE, id: 'living-himalaya', focus });
const H = `${ORIGIN}/index.html#living-himalaya`;

describe('HIM-FIX-01 the address follows the summit (Atlas)', () => {
  afterEach(() => {
    globalThis.window = saved.window; globalThis.document = saved.document; globalThis.history = saved.history;
    vi.restoreAllMocks();
  });

  it('click on a summit -> #living-himalaya/<summit>; Close -> #living-himalaya; Back walks the same way back; Return leaves', async () => {
    const env = installBrowser(`${ORIGIN}/index.html`);
    const a = adapters();
    const controller = initObservatoryModuleController({ adapters: a.list });
    await controller.enter(platformRegistry.getObservatory('living-himalaya'), { fromAtlas: true });
    expect(env.location.href).toBe(H);
    env.post(focusMessage('everest'));
    expect(env.location.href).toBe(`${H}/everest`);
    env.post(focusMessage('everest')); // the same summit again: no new entry
    env.post(focusMessage('k2'));
    env.post(focusMessage(null)); // Close
    expect(env.entries()).toEqual([`${ORIGIN}/index.html`, H, `${H}/everest`, `${H}/k2`, H]);
    // Back: the frame is told which summit the address names; nothing is mounted again, no entry is added.
    const frame = a.himalaya.frame.contentWindow;
    env.history.back(); await flush();
    expect(env.location.href).toBe(`${H}/k2`);
    env.history.back(); await flush();
    expect(env.location.href).toBe(`${H}/everest`);
    env.history.back(); await flush();
    expect(env.location.href).toBe(H);
    env.history.forward(); await flush();
    expect(frame.received.map((m) => m.data)).toEqual(['k2', 'everest', null, 'everest'].map((focus) => ({ type: OBSERVATORY_SET_FOCUS_MESSAGE, id: 'living-himalaya', focus })));
    expect(frame.received.every((m) => m.origin === ORIGIN)).toBe(true);
    expect(a.himalaya.start).toHaveBeenCalledTimes(1);
    expect(env.entries()).toHaveLength(5);
    // Return (opened from its card) leaves every summit entry at once and goes back to the Atlas.
    env.returnButton.click(); await flush(20);
    expect(env.location.href).toBe(`${ORIGIN}/index.html`);
    expect(env.stage.hidden).toBe(true);
    await controller.dispose();
  });

  it('a summit message from another window, origin or an unknown name changes nothing', async () => {
    const env = installBrowser(`${ORIGIN}/index.html`);
    const controller = initObservatoryModuleController({ adapters: adapters().list });
    await controller.enter(platformRegistry.getObservatory('living-himalaya'));
    env.post(focusMessage('everest'), { source: {} });
    env.post(focusMessage('everest'), { origin: 'https://evil.test' });
    env.post(focusMessage('nope'));
    env.post({ ...focusMessage('everest'), id: 'living-earth' });
    expect(env.entries()).toEqual([`${ORIGIN}/index.html`, H]);
    await controller.dispose();
  });

  it('entered from the Earth: summits chosen, then Return goes back to the Earth on the region', async () => {
    const env = installBrowser(`${ORIGIN}/index.html`);
    const a = adapters();
    const controller = initObservatoryModuleController({ adapters: a.list });
    await controller.enter(platformRegistry.getObservatory('living-earth'));
    env.post({ type: 'lumi:switch-observatory', id: 'living-himalaya', focus: 'everest' });
    await flush();
    env.post(focusMessage('lhotse'));
    env.post(focusMessage(null));
    env.returnButton.click(); await flush(20);
    expect(env.location.href).toBe(`${ORIGIN}/index.html#living-earth/himalaya`);
    expect(a.earth.start).toHaveBeenCalledTimes(2);
    await controller.dispose();
  });
});

describe('HIM-FIX-01 the address opened directly (or reloaded)', () => {
  afterEach(() => { globalThis.window = saved.window; globalThis.document = saved.document; globalThis.history = saved.history; });

  it('the 14 eight-thousanders are all in the summit list', () => {
    expect(HIMALAYA_PEAK_IDS).toHaveLength(14);
    expect(HIMALAYA_PEAK_IDS.every((id) => HIMALAYA_ALL_PEAK_IDS.includes(id))).toBe(true);
  });

  for (const id of HIMALAYA_ALL_PEAK_IDS) {
    it(`/#living-himalaya/${id} opens ${id}; a reload (same address, mount state kept) opens it again`, async () => {
      for (const state of [null, { __lumiMountedObservatory: 'living-himalaya', __lumiFocusSteps: 2 }]) {
        const env = installBrowser(`${H}/${id}`, { state });
        const a = adapters();
        const controller = initObservatoryModuleController({ adapters: a.list });
        await flush();
        expect(a.himalaya.start).toHaveBeenCalledTimes(1);
        expect(a.himalaya.start.mock.calls[0][1].focus).toBe(id);
        expect(env.location.href).toBe(`${H}/${id}`);
        expect(env.entries()[0]).toBe(`${ORIGIN}/index.html`); // Back leaves the observatory
        expect(env.history.state.__lumiFocusSteps).toBeUndefined();
        await controller.dispose();
      }
    });
  }

  it('an unknown name opens the observatory with no summit, without an error', async () => {
    const env = installBrowser(`${H}/not-a-summit`);
    const a = adapters();
    const errors = vi.spyOn(console, 'error');
    const controller = initObservatoryModuleController({ adapters: a.list });
    await flush();
    expect(a.himalaya.start.mock.calls[0][1].focus).toBeNull();
    expect(env.location.href).toBe(H);
    expect(errors).not.toHaveBeenCalled();
    await controller.dispose();
  });
});

describe('HIM-FIX-01 links go to the canonical route', () => {
  afterEach(() => { globalThis.window = saved.window; globalThis.document = saved.document; globalThis.history = saved.history; });

  it('the registry names it; the Atlas card links to it ("Enter Living Himalaya")', () => {
    const himalaya = platformRegistry.getObservatory('living-himalaya');
    expect(himalaya.canonicalRoute).toBe('./#living-himalaya');
    expect(himalaya.route).toBe('./living-himalaya.html'); // the page the Atlas frames
    expect(text('src/atlas/observatory-atlas.js')).toContain('link.href = item.canonicalRoute || item.route;');
    expect(platformRegistry.observatories.filter((o) => o.canonicalRoute).map((o) => o.id)).toEqual(['living-himalaya']);
  });

  it('a click on the card link (./#living-himalaya) mounts Living Himalaya in the Atlas', async () => {
    const env = installBrowser(`${ORIGIN}/index.html`);
    const a = adapters();
    const controller = initObservatoryModuleController({ adapters: a.list });
    const event = env.click('./#living-himalaya');
    expect(event.defaultPrevented).toBe(true);
    await flush(20);
    await vi.waitFor(() => expect(a.himalaya.start).toHaveBeenCalledTimes(1));
    expect(env.location.href).toBe(H);
    await controller.dispose();
  });

  it('the standalone Earth opens the canonical route of the summit', () => {
    const win = { location: { href: `${ORIGIN}/earth-eonet-relief.html?x=1`, assign: vi.fn() } };
    win.parent = win;
    expect(enterHimalaya('kangchenjunga', { win, time: '2026-11-06T05:00:00.000Z' })).toBe('navigate');
    expect(win.location.assign).toHaveBeenCalledWith(`${ORIGIN}/#living-himalaya/kangchenjunga`);
  });
});

describe('HIM-FIX-01 living-himalaya.html opened on its own redirects', () => {
  const html = text('living-himalaya.html');
  const script = html.match(/<script>\n([\s\S]*?)<\/script>/)[1];
  const run = (url, { framed = false } = {}) => {
    const replaced = [];
    const win = { location: { href: url, search: new URL(url).search, replace: (to) => replaced.push(to) } };
    win.top = framed ? {} : win;
    new Function('window', 'URLSearchParams', 'URL', script)(win, URLSearchParams, URL);
    return { replaced, flag: win.LUMINOMORPHISM_HIMALAYA_REDIRECT || null };
  };

  it('keeps the summit; no summit or a malformed one -> the overview', () => {
    expect(run(`${ORIGIN}/living-himalaya.html?focus=everest`).replaced).toEqual([`${ORIGIN}/#living-himalaya/everest`]);
    expect(run(`${ORIGIN}/living-himalaya.html`).replaced).toEqual([`${ORIGIN}/#living-himalaya`]);
    expect(run(`${ORIGIN}/living-himalaya.html?focus=%3Cscript%3E`).replaced).toEqual([`${ORIGIN}/#living-himalaya`]);
    expect(run(`${ORIGIN}/living-himalaya.html?focus=k2&time=2026-11-06T05:00:00.000Z`).replaced).toEqual([`${ORIGIN}/#living-himalaya/k2`]);
    expect(run(`${ORIGIN}/sub/living-himalaya.html?focus=k2`).replaced).toEqual([`${ORIGIN}/sub/#living-himalaya/k2`]);
  });

  it('never inside a frame (the Atlas, the tour) nor for ?embedded, ?tour, ?perf', () => {
    expect(run(`${ORIGIN}/living-himalaya.html?portal=atlas&embedded=atlas&focus=k2`, { framed: true }).replaced).toEqual([]);
    expect(run(`${ORIGIN}/living-himalaya.html?focus=k2`, { framed: true }).replaced).toEqual([]);
    expect(run(`${ORIGIN}/living-himalaya.html?embedded=atlas`).replaced).toEqual([]);
    expect(run(`${ORIGIN}/living-himalaya.html?tour=1`).replaced).toEqual([]);
    expect(run(`${ORIGIN}/living-himalaya.html?perf=1`).replaced).toEqual([]);
  });

  it('a page that is leaving starts nothing (the module host waits for the flag)', () => {
    expect(run(`${ORIGIN}/living-himalaya.html`).flag).toBe(`${ORIGIN}/#living-himalaya`);
    expect(html).toContain('if (!window.LUMINOMORPHISM_HIMALAYA_REDIRECT) {');
    expect(html.indexOf('window.location.replace(target.href);')).toBeLessThan(html.indexOf('<script type="module">'));
  });
});
