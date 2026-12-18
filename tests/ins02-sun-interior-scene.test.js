// INS-02: "Inside the Sun" behind ?interior=1. Without the flag the page is the one of HEAD (no button, no request more);
// with it, a button under the instruments loads three.js, the scene and the data only at the click. The shells come
// from the model (order and radii), the colours from a blackbody scale (STYLISATION), the explosion lasts ~4 s the first
// time in the session and ~1.5 s after, and every way out (Back, Esc, Skip) ends on the page's own view (0 px).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSunInteriorModel } from '../src/sun/sun-interior-model.js';
import {
  INTERIOR_COLOUR, blackbodyColour, cameraPose, discShellIndex, displayRadius, explodeAxis, explodeLayout, shellPlan, toScreen,
} from '../src/sun/sun-interior-scene.js';
import {
  INTERIOR_HUD_TEXT, INTERIOR_SESSION_KEY, INTERIOR_TIMING, createInteriorTimeline, interiorHold, interiorSessionMode, openSunInterior,
} from '../src/sun/sun-interior-controller.js';
import { FLIGHT_WATCHDOG } from '../src/gateway/sun-flight-path.js';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const text = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const data = JSON.parse(text('src/sun/data/sun-interior.json'));
const model = createSunInteriorModel(data);
const app = text('src/sun/sun-app.js');
const sceneSrc = text('src/sun/sun-interior-scene.js');
const controllerSrc = text('src/sun/sun-interior-controller.js');
const block = app.slice(app.indexOf('  let interior = null;'), app.indexOf('  let engineTimer = 0;'));

// ---- A tiny DOM, enough for the controller and the sun-app block.
function el(tag) {
  const node = {
    tag, children: [], style: {}, dataset: {}, attrs: {}, listeners: {}, hidden: false, textContent: '', className: '', parent: null,
    append(...items) { items.forEach((c) => { c.parent = node; node.children.push(c); }); },
    after(...items) { node.afterNodes = (node.afterNodes || []).concat(items); },
    remove() { node.removed = true; if (node.parent) node.parent.children = node.parent.children.filter((c) => c !== node); },
    setAttribute(k, v) { node.attrs[k] = v; },
    addEventListener(type, fn) { (node.listeners[type] ||= []).push(fn); },
    removeEventListener(type, fn) { node.listeners[type] = (node.listeners[type] || []).filter((f) => f !== fn); },
    fire(type, event = {}) { (node.listeners[type] || []).slice().forEach((fn) => fn({ preventDefault() {}, stopPropagation() {}, target: node, ...event })); },
    focus() {}, setPointerCapture() {}, closest() { return node; },
    getContext: () => null,
  };
  return node;
}
function fakeWorld() {
  let clock = 0;
  const frames = [];
  const intervals = [];
  const body = el('body');
  const win = el('window');
  Object.assign(win, {
    innerWidth: 1920, innerHeight: 1080,
    performance: { now: () => clock },
    requestAnimationFrame: (cb) => { frames.push(cb); return frames.length; },
    cancelAnimationFrame: () => {},
    setTimeout: () => 1, clearTimeout: () => {},
    setInterval: (fn) => { intervals.push(fn); return intervals.length; },
    clearInterval: (id) => { intervals[id - 1] = null; },
    console,
  });
  const doc = el('document');
  Object.assign(doc, { body, visibilityState: 'visible', createElement: (tag) => el(tag) });
  return {
    win, doc, body,
    advance(ms) { clock += ms; },
    runFrames(ms, step = 16) { for (let t = 0; t < ms; t += step) { clock += step; const due = frames.splice(0); due.forEach((cb) => cb(clock)); } },
    tickWatchdog() { intervals.forEach((fn) => fn?.()); },
    get pending() { return frames.length; },
  };
}
function fakeScene() {
  const calls = { render: 0, disposed: 0, discs: [] };
  return {
    calls,
    module: {
      createSunInteriorScene: ({ disc }) => {
        calls.discs.push(disc);
        return {
          plan: shellPlan(model.layers()), canvas: el('canvas'), bloom: false,
          setProgress(t) { calls.t = t; }, relax() {}, setMargins() {}, setDisc(d) { calls.discs.push(d); }, rotateBy() {}, zoomBy() {}, resize() {},
          shellsOnScreen: () => model.layers().map((s) => ({ id: s.id, x: 0, y: 0, r: 10, visible: true, axis: { x: 0.8, y: 0.6 } })),
          render() { calls.render += 1; return true; }, dispose() { calls.disposed += 1; },
        };
      },
    },
  };
}
const memoryStorage = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };
const DISC = { cx: 690, cy: 600, r: 300, pDeg: -24.3 };

async function open(world, extra = {}) {
  const scene = fakeScene();
  const closed = [];
  const note = { textContent: '' };
  const session = await openSunInterior({
    disc: () => DISC, note, search: '', doc: world.doc, win: world.win, storage: memoryStorage(), now: () => world.win.performance.now(),
    loadScene: async () => scene.module, loadData: async () => data, onClosed: (how) => closed.push(how), bloom: false, ...extra,
  });
  const root = world.body.children[0];
  const find = (cls, node = root) => (node.className === cls ? node : node.children.map((c) => find(cls, c)).find(Boolean) || null);
  return { session, scene, closed, note, root, find };
}

afterEach(() => vi.restoreAllMocks());

describe('INS-02 without ?interior=1 the page is the one of HEAD', () => {
  it('living-sun.html and styles/sun.css carry nothing of the interior', () => {
    expect(text('living-sun.html')).not.toMatch(/interior/i);
    expect(text('styles/sun.css')).not.toMatch(/interior/i);
  });

  it('the sun-app block creates the button only with the flag, under the instrument list', () => {
    const run = (search) => {
      const doc = { createElement: (tag) => el(tag) };
      const fieldset = el('fieldset');
      const instrumentList = { closest: () => fieldset };
      const make = new Function('params', 'document', 'instrumentList', 'lapse', 'selectedFrame', 'lastTransform', 'imageryTransform', 'canvas', 'view', 'layoutOptions', 'pForImage', 'rotateP', 'HV_NOMINAL_RADIUS_ARCSEC', 'signal', 'disposed', 'search', 'console',
        `${block}; return { interior };`);
      make(new URLSearchParams(search), doc, instrumentList, null, () => null, null, () => ({}), {}, {}, () => ({}), () => 0, true, 959.63, undefined, false, search, console);
      return fieldset.afterNodes || [];
    };
    expect(run('')).toEqual([]);
    expect(run('?interior=0')).toEqual([]);
    const nodes = run('?interior=1');
    expect(nodes.map((n) => n.id)).toEqual(['sunInteriorEnter', 'sunInteriorNote']);
    expect(nodes[0].textContent).toBe('Inside the Sun');
    expect(nodes[0].disabled).toBe(true); // the fake canvas has no WebGL
    expect(nodes[1].textContent).toMatch(/WebGL/);
  });

  it('sun-app.js adds under 40 lines, reads the view and never changes it', () => {
    const lines = block.split('\n').length - 1 + (app.match(/interior\?\.dispose\(\)/g) || []).length;
    expect(lines).toBeLessThan(40);
    expect(block).not.toMatch(/\bview\s*=|view\.(zoom|centre)\s*=|atFit\s*=|coronaOn\s*=|instrument\s*=|showRegions\s*=|showGrid\s*=|rotateP\s*=/);
    expect(block).not.toMatch(/render\(|update\(|tweenView|fitView/);
  });

  it('at page load nothing of three.js or of the interior is in the static module graph', () => {
    const seen = new Set();
    const walk = (file) => {
      if (seen.has(file)) return;
      seen.add(file);
      const src = text(path.relative(ROOT, file));
      for (const m of src.matchAll(/^\s*import\s[^;]*?from\s*'([^']+)'/gm)) walk(path.resolve(path.dirname(file), m[1].split('?')[0]));
      for (const m of src.matchAll(/^\s*export\s[^;]*?from\s*'([^']+)'/gm)) walk(path.resolve(path.dirname(file), m[1].split('?')[0]));
    };
    walk(path.join(ROOT, 'src/sun/living-sun-module.js'));
    const names = [...seen].map((f) => path.relative(ROOT, f).replace(/\\/g, '/'));
    expect(names).toContain('src/sun/sun-app.js');
    expect(names.filter((n) => /three|sun-interior|sun-flight/.test(n))).toEqual([]);
    expect(app).toMatch(/await import\('\.\/sun-interior-controller\.js'\)/);
    expect(app.match(/import\(/g)).toHaveLength(1);
  });
});

describe('INS-02 shells from the model', () => {
  const plan = shellPlan(model.layers());
  it('order and radii are the model\'s, no radius written by hand in the scene', () => {
    expect(plan.map((s) => s.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    model.layers().forEach((s, i) => {
      expect(plan[i].rInner).toBe(s.rInner);
      expect(plan[i].rOuter).toBe(s.rOuter);
      expect(plan[i].provenance).toBe(s.provenance);
    });
    expect(plan[0].rOuter).toBe(data.layers.core.r);
    expect(plan[3].rInner).toBe(data.layers.convectionZoneBase.r);
    expect(sceneSrc).not.toMatch(/\b(0\.713|0\.693|0\.2555\d*|1\.003|2\.3)\b|\b1\.3\b(?!\d)/);
  });

  it('display radii: true inside, compressed and increasing outside', () => {
    expect(displayRadius(0.5)).toBe(0.5);
    expect(displayRadius(1)).toBe(1);
    expect(displayRadius(6)).toBeGreaterThan(displayRadius(2.3));
    expect(displayRadius(6)).toBeLessThan(1.5);
  });

  it('the explosion: inner shells left-down, outer right-up, the photosphere on the disc', () => {
    const layout = explodeLayout(plan);
    const d = discShellIndex(plan);
    expect(plan[d].id).toBe(5);
    expect(layout.along[d]).toBe(0);
    for (let i = 1; i < plan.length; i += 1) expect(layout.along[i]).toBeGreaterThan(layout.along[i - 1]);
    expect(layout.along[0]).toBeLessThan(0);
    expect(layout.along.at(-1)).toBeGreaterThan(0);
  });

  it('the axis is oblique, right-up: flatter on a wide screen, steeper on a phone, the order kept', () => {
    const wide = explodeAxis({ width: 1872, height: 950 });
    const tall = explodeAxis({ width: 181, height: 1600 });
    for (const a of [wide, tall]) {
      expect(a.x).toBeGreaterThan(0);
      expect(a.y).toBeGreaterThan(0);
      expect(Math.hypot(a.x, a.y)).toBeCloseTo(1, 12);
      const layout = explodeLayout(plan, a);
      expect(layout.axis).toBe(a);
      expect(layout.along[0]).toBeLessThan(0);
      expect(layout.along.at(-1)).toBeGreaterThan(0);
    }
    expect(Math.atan2(wide.y, wide.x)).toBeLessThan(Math.atan2(tall.y, tall.x));
    expect(Math.atan2(tall.y, tall.x)).toBeLessThanOrEqual((80 * Math.PI) / 180 + 1e-12);
  });

  it('labels: name, radius from the JSON, temperature, tag', () => {
    expect(plan[0].label.radius).toBe(`0–${Number(data.layers.core.r.toFixed(3))} R☉`);
    expect(plan[0].label.temperature).toBe('15.7 MK');
    expect(plan[4].label.temperature).toBe('5 772 K');
    expect(plan[5].label.temperature).toBe('~50 000 K');
    expect(plan[8].label.temperature).toBe('white light');
    expect(plan.map((s) => s.label.tag)).toEqual(['COMPUTED', 'COMPUTED', 'COMPUTED', 'COMPUTED', 'OBSERVED', 'OBSERVED', 'OBSERVED', 'OBSERVED', 'OBSERVED']);
    expect(controllerSrc).toMatch(/observed image · INS-03/);
    expect(INTERIOR_HUD_TEXT).toBe('spacing not to scale · colours: blackbody scale (stylisation)');
  });

  it('observed shells carry no texture (INS-03), computed ones none either', () => {
    expect(sceneSrc).not.toMatch(/new THREE\.\w*Texture\b|TextureLoader|\bmap\s*:|\.map\s*=/);
  });
});

describe('INS-02 colour scale (STYLISATION)', () => {
  const temps = Array.from({ length: 400 }, (_, i) => 10 ** (Math.log10(INTERIOR_COLOUR.tMinK) + (i / 399) * (Math.log10(INTERIOR_COLOUR.tMaxK) - Math.log10(INTERIOR_COLOUR.tMinK))));
  it('is marked STYLISATION, not COMPUTED', () => {
    expect(INTERIOR_COLOUR.provenance).toBe('STYLISATION');
    expect(blackbodyColour(1e6).provenance).toBe('STYLISATION');
  });
  it('is monotone in temperature: brightness rises, blue over red never falls', () => {
    for (let i = 1; i < temps.length; i += 1) {
      const a = blackbodyColour(temps[i - 1]); const b = blackbodyColour(temps[i]);
      expect(b.brightness).toBeGreaterThan(a.brightness);
      expect(b.chroma.b / b.chroma.r).toBeGreaterThanOrEqual(a.chroma.b / a.chroma.r - 1e-12);
    }
    const sun = blackbodyColour(5772).chroma; const core = blackbodyColour(1.5e7).chroma;
    expect(sun.r).toBeGreaterThan(sun.b);
    expect(core.b).toBeGreaterThan(core.r);
  });
  it('is deterministic', () => {
    expect(blackbodyColour(2.2e6)).toEqual(blackbodyColour(2.2e6));
    expect(JSON.stringify(temps.map(blackbodyColour))).toBe(JSON.stringify(temps.map(blackbodyColour)));
  });
});

describe('INS-02 timing and session', () => {
  it('first entry ~4 s, the second ~1.5 s in the same session', () => {
    const storage = memoryStorage();
    const first = interiorSessionMode(storage, '');
    const second = interiorSessionMode(storage, '');
    expect([first, second]).toEqual(['full', 'short']);
    expect(storage.getItem(INTERIOR_SESSION_KEY)).toBe('1');
    const a = createInteriorTimeline({ mode: first, startedAt: 0 });
    expect(a.tick(3990).phase).toBe('enter');
    expect(a.tick(4000)).toMatchObject({ phase: 'open', t: 1 });
    const b = createInteriorTimeline({ mode: second, startedAt: 0 });
    expect(b.tick(1490).phase).toBe('enter');
    expect(b.tick(1500)).toMatchObject({ phase: 'open', t: 1 });
    expect(INTERIOR_TIMING).toMatchObject({ fullMs: 4000, shortMs: 1500, exitMs: 2000 });
    expect(interiorSessionMode(storage, '?interiorMode=full')).toBe('full');
    expect(interiorSessionMode({ getItem() { throw new Error('denied'); } }, '')).toBe('full');
    expect(interiorHold('?interiorHold=0.5')).toBe(0.5);
    expect(interiorHold('')).toBeNull();
  });

  it('the way back lasts ~2 s and Esc / Skip / Back end on the same state', () => {
    const ends = [];
    for (const how of ['back', 'escape', 'skip-in-exit', 'escape-twice']) {
      const tl = createInteriorTimeline({ mode: 'short', startedAt: 0 });
      tl.tick(1500);
      if (how === 'back') tl.back(2000);
      else tl.escape(2000);
      if (how === 'skip-in-exit') tl.skip();
      if (how === 'escape-twice') tl.escape(2100);
      if (how === 'back' || how === 'escape') { expect(tl.tick(3990).phase).toBe('exit'); tl.tick(4000); }
      ends.push(tl.state);
    }
    ends.forEach((s) => expect(s).toMatchObject({ phase: 'closed', t: 0 }));
  });
});

describe('INS-02 exact return onto the page\'s view', () => {
  const plan = shellPlan(model.layers());
  const layout = explodeLayout(plan);
  const viewport = { width: 1920, height: 1080 };
  const cases = {
    fit: { cx: 734, cy: 611, r: 301.2, pDeg: -24.31 },
    zoomedByHand: { cx: 1210.4, cy: -310.7, r: 1843.9, pDeg: 12.5 },
    coronaC2: { cx: 734, cy: 611, r: 84.3, pDeg: -24.31 },
  };
  for (const [name, disc] of Object.entries(cases)) {
    it(`t = 0 puts the photosphere exactly on the disc (${name}): scale, centre, P`, () => {
      const pose = cameraPose(0, disc, viewport, layout);
      const at = toScreen(pose, viewport, 0, 0);
      expect(Math.abs(at.x - disc.cx)).toBeLessThan(1e-9);
      expect(Math.abs(at.y - disc.cy)).toBeLessThan(1e-9);
      expect(plan[discShellIndex(plan)].dOuter * pose.k).toBe(disc.r);
      // A whole cycle (enter, open, back) ends at t = 0, i.e. on that same pose.
      const tl = createInteriorTimeline({ mode: 'full', startedAt: 0 });
      tl.tick(4000); tl.back(5000);
      const end = tl.tick(5000 + INTERIOR_TIMING.exitMs);
      expect(end).toMatchObject({ phase: 'closed', t: 0 });
      expect(cameraPose(end.t, disc, viewport, layout)).toEqual(pose);
    });
  }
  it('the roll of the shells is the page\'s P (the disc as drawn)', () => {
    expect(sceneSrc).toMatch(/setFromAxisAngle\(new THREE\.Vector3\(0, 0, 1\), \(\(disc\.pDeg \|\| 0\) \* Math\.PI\) \/ 180\)/);
    expect(block).toMatch(/pDeg: rotateP \? pForImage\(\) \?\? 0 : 0/);
  });
});

describe('INS-02 controller (fake DOM)', () => {
  it('Back, Esc and Skip all close it on the disc, with everything removed', async () => {
    for (const how of ['back', 'escape', 'skip']) {
      const world = fakeWorld();
      const { session, scene, closed, root, find } = await open(world);
      world.runFrames(1600); // first time: 4 s; run part of it
      if (how === 'back') find('sun-interior-back').fire('click');
      if (how === 'escape') world.win.fire('keydown', { key: 'Escape' });
      if (how === 'skip') { find('sun-interior-back').fire('click'); find('sun-interior-skip').fire('click'); }
      world.runFrames(2500);
      expect(closed).toEqual([how === 'skip' ? 'back' : how]);
      expect(root.removed).toBe(true);
      expect(scene.calls.disposed).toBe(1);
      expect(session.timeline.state).toMatchObject({ phase: 'closed', t: 0 });
      expect(world.win.listeners.keydown).toEqual([]);
      expect(session.reason).toBe(closed[0]);
      expect(world.pending).toBe(0);
    }
  });

  it('watchdog: no first frame within 1.5 s -> back on the disc, no console error', async () => {
    const errors = vi.spyOn(console, 'error');
    const world = fakeWorld();
    const { closed, root, note, scene } = await open(world);
    world.advance(FLIGHT_WATCHDOG.firstFrameMs - 100);
    world.tickWatchdog();
    expect(closed).toEqual([]);
    world.advance(200);
    world.tickWatchdog();
    expect(closed).toEqual(['watchdog']);
    expect(root.removed).toBe(true);
    expect(scene.calls.disposed).toBe(1);
    expect(note.textContent).toMatch(/back on the disc/);
    expect(errors).not.toHaveBeenCalled();
  });

  it('a hidden tab is not a failure', async () => {
    const world = fakeWorld();
    const { closed } = await open(world);
    world.doc.visibilityState = 'hidden';
    world.advance(5000);
    world.tickWatchdog();
    expect(closed).toEqual([]);
    world.doc.visibilityState = 'visible';
    world.doc.fire('visibilitychange');
    world.runFrames(100);
    world.tickWatchdog();
    expect(closed).toEqual([]);
  });

  it('the HUD says the spacing and the colour scale, in at most 2 rows', async () => {
    const world = fakeWorld();
    const { find } = await open(world);
    const hud = find('sun-interior-hud');
    expect(hud.children.length).toBeLessThanOrEqual(2);
    expect(hud.children[0].children.map((c) => c.textContent).join(' ')).toMatch(INTERIOR_HUD_TEXT);
  });
});
