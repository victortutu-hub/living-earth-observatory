// LOT 90: the portal curtain waits for the first view of the observatory; Living Himalaya runs the portal transition in
// snow light from its Atlas card; the filmed tour enters Living Himalaya exactly as before. Earth, Protein and the solar
// rules stay those of tests/sun-lot89.test.js. No network.
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { platformRegistry } from '../src/core/platform-registry.js';
import { PORTAL_TRANSITION, createAtlasTransition } from '../src/gateway/portal-transition.js';
import { createLivingHimalayaAtlasModule } from '../src/himalaya/living-himalaya-atlas-module.js';
import { createLivingSunAtlasModule } from '../src/sun/living-sun-atlas-module.js';

const text = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const timers = { setTimeout: (...a) => setTimeout(...a), clearTimeout: (t) => clearTimeout(t), setInterval: (...a) => setInterval(...a), clearInterval: (t) => clearInterval(t) };
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('LOT 90: the curtain waits for the first view', () => {
  let body;
  beforeEach(() => {
    body = new Set();
    const classList = { add: (...c) => c.forEach((x) => body.add(x)), remove: (...c) => c.forEach((x) => body.delete(x)), contains: (x) => body.has(x) };
    vi.stubGlobal('document', { body: { classList }, getElementById: () => null });
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }), ...timers });
    vi.stubGlobal('requestAnimationFrame', (cb) => setTimeout(cb, 0));
  });
  const entered = async (id = 'living-sun', tone = 'solar') => {
    const transition = createAtlasTransition();
    const opened = transition.enter(platformRegistry.getObservatory(id), tone);
    await vi.advanceTimersByTimeAsync(PORTAL_TRANSITION.enterMs);
    expect(await opened).toBe(true);
    return transition;
  };

  it('ready after 400 ms: the text leaves then; never ready: after 1500 ms, and the check is aborted', async () => {
    for (const [readyMs, expected] of [[400, 400], [null, 1500]]) {
      const transition = await entered(); let signal; let done = false;
      transition.beforeReveal((s) => { signal = s; return new Promise((r) => { if (readyMs) setTimeout(r, readyMs); }); }).then(() => { done = true; });
      await vi.advanceTimersByTimeAsync(expected - 1);
      expect(body.has('portal-mark-off')).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(body.has('portal-mark-off')).toBe(true);
      expect(signal.aborted).toBe(true);
      await vi.advanceTimersByTimeAsync(PORTAL_TRANSITION.markFadeMs);
      expect(done).toBe(true);
      transition.dispose();
      expect(vi.getTimerCount()).toBe(0);
    }
  });

  it('a check that fails does not hold the curtain', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const transition = await entered();
    void transition.beforeReveal(async () => { throw new Error('no page'); });
    await vi.advanceTimersByTimeAsync(0);
    expect(body.has('portal-mark-off')).toBe(true);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
    transition.dispose();
  });

  it('a close during the wait ends it, and it does not touch the return', async () => {
    const transition = await entered(); let signal; let done = false;
    transition.beforeReveal((s) => { signal = s; return new Promise(() => {}); }).then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(200);
    transition.beginReturn('solar'); transition.finishReturn('solar');
    await vi.advanceTimersByTimeAsync(0);
    expect(signal.aborted).toBe(true);
    expect(done).toBe(true);
    expect(body.has('portal-mark-off')).toBe(false);
    transition.dispose();
  });

  it('another observatory during a return takes its own tone', async () => {
    const transition = await entered('living-himalaya', 'snow');
    transition.beginReturn('snow'); transition.finishReturn('snow');
    void transition.enter(platformRegistry.getObservatory('living-sun'), 'solar');
    expect([...body].filter((c) => c.startsWith('portal-tone'))).toEqual(['portal-tone-solar']);
    transition.dispose();
    expect([...body]).toEqual([]);
  });

  it('the adapters read the page from outside: the stage of the Sun, the terrain of Himalaya', async () => {
    const mountWith = (frame) => ({ querySelector: () => frame });
    const stage = { dataset: {} }; let ready = null;
    const { signal } = new AbortController();
    createLivingSunAtlasModule().firstView(mountWith({ contentDocument: { getElementById: () => stage } }), signal).then((v) => { ready = v; });
    stage.dataset.shown = 'hold';
    await vi.advanceTimersByTimeAsync(300);
    expect(ready).toBe(null);
    stage.dataset.shown = 'image';
    await vi.advanceTimersByTimeAsync(50);
    expect(ready).toBe(true);
    const frame = { contentWindow: {} }; ready = null;
    createLivingHimalayaAtlasModule().firstView(mountWith(frame), signal).then((v) => { ready = v; });
    await vi.advanceTimersByTimeAsync(100);
    expect(ready).toBe(null); // still starting
    const scene = { overviewIdle: false, overview: { drawn: 4 } };
    frame.contentWindow.__livingHimalayaDebug = { snapshot: () => ({ scene }) };
    await vi.advanceTimersByTimeAsync(100);
    expect(ready).toBe(null);
    scene.overviewIdle = true;
    await vi.advanceTimersByTimeAsync(50);
    expect(ready).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('LOT 90: Living Himalaya in snow light', () => {
  const css = text('styles/main.css');
  const solar = css.slice(css.indexOf('    /* LOT 89:'), css.indexOf('    /* LOT 90:'));
  const snow = css.slice(css.indexOf('    /* LOT 90:'), css.indexOf('    /* LOT 92a:'));
  const noComments = (block) => block.replace(/\/\*[\s\S]*?\*\//g, '');

  it('the snow rules are the solar ones with other colours: same selectors, places, sizes and durations', () => {
    const shape = (block) => noComments(block).replace(/portal-tone-\w+/g, 'TONE').replace(/rgba\((?:var\([^)]*\)|\d+,\d+,\d+),/g, 'rgba(C,').replace(/\s+/g, ' ').trim();
    expect(shape(snow)).toBe(shape(solar));
    expect(noComments(snow)).not.toMatch(/amber|255,184,0|249,115,22/);
    expect(snow).toContain(platformRegistry.getObservatory('living-himalaya').accent); // the accent of its page
  });

  it('Return on the standalone page goes to the Atlas and names its page', () => {
    expect(text('living-himalaya.html')).toContain('class="himalaya-return" href="./index.html?portalReturn=atlas&amp;portalFrom=living-himalaya"');
  });

  it('from its card, Return goes back to the Atlas; entered from the Earth, still back to the Earth', () => {
    const controller = text('src/atlas/observatory-module-controller.js');
    expect(controller).toContain('enter(observatory, { fromAtlas: Boolean(observatory.parent) })');
    expect(controller).toContain('(history.state?.[FROM_PARENT_KEY] || history.state?.[FROM_ATLAS_KEY])) leaveMountedEntries();');
    expect(controller).toContain("void switchTo(request.id, { focus: request.focus, time: request.time, history: 'push', fromParent: true });");
  });
});

describe('LOT 90: the filmed tour enters Living Himalaya as before', () => {
  it('the same address in the same iframe, no class on the page, the first view never asked', async () => {
    const bodyClasses = [];
    class FakeElement { constructor() { this.children = []; } replaceChildren(...c) { this.children = c; } }
    vi.stubGlobal('HTMLElement', FakeElement);
    const child = { snapshot: () => ({ lifecycle: 'running', runtime: null }), destroy: vi.fn(async () => {}), subscribe: () => () => {} };
    const frame = { contentWindow: { LUMINOMORPHISM_HIMALAYA: { moduleHost: child }, addEventListener() {}, removeEventListener() {} }, addEventListener() {}, removeEventListener() {}, remove: vi.fn() };
    const classList = { add: (...c) => bodyClasses.push(...c), remove() {}, toggle: (c) => bodyClasses.push(c) };
    vi.stubGlobal('document', { createElement: vi.fn(() => frame), body: { classList } });
    vi.stubGlobal('window', { location: { href: 'http://localhost/dev/tour/director.html' }, ...timers });
    const { tourRoutes } = await import('../dev/tour/slots.js');
    expect(tourRoutes()['living-himalaya']).toBe('../../living-himalaya.html?tour=1');
    const adapter = createLivingHimalayaAtlasModule({ route: tourRoutes()['living-himalaya'] });
    const mount = new FakeElement();
    const stop = await adapter.start({ signal: new AbortController().signal, setRuntime() {} }, { mount });
    expect(document.createElement.mock.calls).toEqual([['iframe']]);
    expect(frame.src).toBe('http://localhost/living-himalaya.html?tour=1&portal=atlas&embedded=atlas');
    expect(mount.children).toEqual([frame]);
    await stop('tour-cut');
    expect(child.destroy).toHaveBeenCalledWith('living-himalaya', 'tour-cut');
    expect(frame.remove).toHaveBeenCalled();
    expect(bodyClasses).toEqual([]);
  });

  it('nothing under dev/tour uses the transition, the Atlas controller or the first view', () => {
    const files = fs.readdirSync(new URL('../dev/tour/', import.meta.url), { recursive: true }).map(String).filter((f) => /\.(js|html|css)$/.test(f));
    expect(files.length).toBeGreaterThan(5);
    for (const file of files) expect(text(`dev/tour/${file.replace(/\\/g, '/')}`), file).not.toMatch(/portal-transition|observatory-module-controller|first-view|firstView|portal-tone|portalTransition/);
    expect(text('src/himalaya/living-himalaya-atlas-module.js').split('async start(')[1]).not.toMatch(/firstView|FirstView/);
  });
});
