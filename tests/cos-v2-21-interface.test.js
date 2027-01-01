// COS-V2-21: the simplified interface: one menu at a time, the keyboard, the first visit, every command in its place, the ring only for a missing measurement, the frame of a year.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { FIRST, legendTexts } from '../src/cosmos-v2/app/legend.js';
import { SEEN_KEY, createMenus, farWords, firstVisit, isFilmLink, megabytes } from '../src/cosmos-v2/app/menus.js';
import { YEAR_VIEW, followed, markFrames, yearDistance, yearRadius } from '../src/cosmos-v2/app/light-time.js';
import { uncertainWords } from '../src/cosmos-v2/app/star-bands.js';
import { FACTS_FILE, interfaceFacts } from '../tools/cosmos-v2/build-interface-facts.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url)); const at = (p) => path.join(ROOT, p); const text = (p) => fs.readFileSync(at(p), 'utf8'); const html = text('living-cosmos-v2.html');

/** A page small enough to be read here: elements in a tree, events that go down (capture) and up, one focus. */
function smallPage() {
  const doc = { handlers: [], activeElement: null }; const parentOf = (n) => n.parent ?? (n === doc ? null : doc);
  const listen = (n) => { n.addEventListener = (type, fn, opt = {}) => { n.handlers.push({ type, fn, capture: Boolean(opt.capture), once: Boolean(opt.once) }); }; }; listen(doc);
  const send = (target, type, more = {}) => {
    const e = { type, target, detail: 1, defaultPrevented: false, stopped: false, preventDefault() { e.defaultPrevented = true; }, stopImmediatePropagation() { e.stopped = true; }, ...more }; const way = []; for (let n = target; n; n = parentOf(n)) way.push(n);
    const at1 = (n, capture) => { for (const h of n.handlers.slice()) { if (e.stopped) return; if (h.type !== type || h.capture !== capture) continue; if (h.once) n.handlers.splice(n.handlers.indexOf(h), 1); h.fn(e); } }; for (const n of way.slice().reverse()) at1(n, true); for (const n of way) at1(n, false); return e;
  };
  const node = (name, parent = null, attrs = {}) => {
    const n = { name, parent, kids: [], handlers: [], attrs: { ...attrs }, hidden: false, scrollTop: 0, type: 'button', setAttribute(k, v) { n.attrs[k] = v; }, getAttribute: (k) => n.attrs[k] ?? null, contains(x) { for (let y = x; y; y = y.parent) if (y === n) return true; return false; }, closest: (s) => { const key = s.slice(1, -1); for (let y = n; y; y = y.parent) if (key in y.attrs) return y; return null; },
      querySelectorAll: () => n.kids.filter((k) => !k.attrs.off), getClientRects: () => { for (let y = n; y; y = y.parent) if (y.hidden) return []; return [1]; }, focus() { doc.activeElement = n; send(n, 'focusin'); } }; listen(n); parent?.kids.push(n); return n;
  };
  return { doc, node, send, click: (n, detail = 1) => { send(n, 'pointerdown'); if (detail) n.focus(); send(n, 'pointerup'); return send(n, 'click', { detail }); }, key: (k) => send(doc.activeElement ?? doc.body, 'keydown', { key: k }) };
}
function smallMenus() {
  const p = smallPage(); p.doc.body = p.node('body'); p.doc.activeElement = p.doc.body; const chosen = []; const make = (name) => { const button = p.node(`${name}Button`, p.doc.body, { 'aria-expanded': 'false' }); const panel = p.node(`${name}Panel`, p.doc.body); panel.hidden = true; const items = [1, 2, 3].map((i) => { const it1 = p.node(`${name}${i}`, panel, i === 3 ? {} : { 'data-closes': '' }); it1.addEventListener('click', () => { chosen.push([it1.name, p.doc.activeElement.name]); }); return it1; }); return { name, button, panel, items }; };
  const all = ['help', 'watch', 'explore', 'far'].map(make); const card = p.node('legendPanel', p.doc.body); card.hidden = true; const x = p.node('x', card, { 'data-closes': '' }); const sky = p.node('sky', p.doc.body); const seen = []; const menus = createMenus({ items: [...all, { name: 'legend', button: all[0].button, panel: card, own: false }], doc: p.doc, onChange: (n) => seen.push(n) });
  const openNow = () => [...all.filter((m) => !m.panel.hidden).map((m) => m.name), ...(card.hidden ? [] : ['legend'])]; const expanded = () => all.filter((m) => m.button.attrs['aria-expanded'] === 'true').map((m) => m.name); return { ...p, all, menus, openNow, expanded, chosen, sky, seen, card, x, by: Object.fromEntries(all.map((m) => [m.name, m])) };
}

describe('COS-V2-21: the menus', () => {
  it('one open at a time, with aria-expanded where it is true', () => { const p = smallMenus(); for (const m of p.all) { p.click(m.button); expect(p.openNow()).toEqual([m.name]); expect(p.expanded()).toEqual([m.name]); expect(p.menus.open).toBe(m.name); } p.click(p.all[3].button); expect(p.openNow()).toEqual([]); expect(p.expanded()).toEqual([]); });
  it('Esc closes only the menu and gives the focus back; the page does not hear it', () => { const p = smallMenus(); const heard = vi.fn(); p.doc.addEventListener('keydown', heard); p.click(p.by.explore.button); p.by.explore.items[1].focus(); p.key('Escape'); expect(p.openNow()).toEqual([]); expect(p.doc.activeElement.name).toBe('exploreButton'); expect(heard).not.toHaveBeenCalled(); p.key('Escape'); expect(heard).toHaveBeenCalledTimes(1); });
  it('a press outside closes it and is known as such; a press inside does not', () => {
    const p = smallMenus(); p.click(p.by.far.button); p.send(p.by.far.items[2], 'pointerdown'); expect(p.openNow()).toEqual(['far']); p.doc.activeElement = p.doc.body; const e = p.send(p.sky, 'pointerdown'); expect(p.openNow()).toEqual([]); expect(p.menus.dismissed(e)).toBe(true); p.send(p.sky, 'pointerup'); expect(p.doc.activeElement.name).toBe('farButton'); expect(p.menus.dismissed(p.send(p.sky, 'pointerdown'))).toBe(false);
  });
  it('choosing closes it first, with the focus on its button, then acts; what only sets something leaves it open', () => { const p = smallMenus(); p.click(p.by.watch.button); p.click(p.by.watch.items[0]); expect(p.openNow()).toEqual([]); expect(p.chosen.at(-1)).toEqual(['watch1', 'watchButton']); p.click(p.by.help.button); p.click(p.by.help.items[2]); expect(p.openNow()).toEqual(['help']); });
  it('an item that cannot be chosen now does not close it', () => { const p = smallMenus(); p.by.far.items[0].attrs['aria-disabled'] = 'true'; p.click(p.by.far.button); p.click(p.by.far.items[0]); expect(p.openNow()).toEqual(['far']); });
  it('the keyboard: Enter opens on the first item, the arrows go round, going on closes', () => {
    const p = smallMenus(); p.by.explore.button.focus(); p.send(p.by.explore.button, 'click', { detail: 0 }); expect(p.doc.activeElement.name).toBe('explore1'); p.key('ArrowDown'); expect(p.doc.activeElement.name).toBe('explore2'); p.key('ArrowUp'); p.key('ArrowUp'); expect(p.doc.activeElement.name).toBe('explore3'); p.key('ArrowDown'); expect(p.doc.activeElement.name).toBe('explore1'); expect(p.openNow()).toEqual(['explore']); p.by.far.button.focus(); expect(p.openNow()).toEqual([]); expect(p.doc.activeElement.name).toBe('farButton');
    p.click(p.by.help.button); p.key('ArrowDown'); expect(p.doc.activeElement.name).toBe('help1');
  });
  it('a card opened from Help takes its place and goes back to its button', () => { const p = smallMenus(); p.click(p.by.help.button); p.menus.show('legend', { focus: true }); expect(p.openNow()).toEqual(['legend']); expect(p.expanded()).toEqual([]); expect(p.doc.activeElement.name).toBe('x'); p.click(p.x); expect(p.openNow()).toEqual([]); expect(p.doc.activeElement.name).toBe('helpButton'); });
  it('the button of the depths and the megabytes, in words', () => { expect(farWords([true, false, false])).toBe('326 light-years'); expect(farWords([true, false, false], { short: true })).toBe('326 ly'); expect(farWords([true, true, true])).toBe('978 light-years'); expect(farWords([false, true, false])).toBe('326–652 light-years'); expect(farWords([true, false, true])).toBe('0–326, 652–978 light-years'); expect(farWords([false, false, false])).toBe('none'); expect(megabytes(0)).toBe(null); expect(megabytes(82_614)).toBe('0.1 MB'); expect(megabytes(4.02e6)).toBe('4.0 MB'); expect(megabytes(45.4e6)).toBe('45 MB'); });
});

describe('COS-V2-21: the first visit', () => {
  it('due until it was seen; only that is kept', () => { const kept = new Map(); const v = firstVisit(() => ({ getItem: (k) => kept.get(k) ?? null, setItem: (k, x) => { kept.set(k, x); } })); expect(v.due()).toBe(true); v.seen(); expect(v.due()).toBe(false); expect([...kept]).toEqual([[SEEN_KEY, '1']]); });
  it('a browser that keeps nothing: it comes again, and nothing breaks', () => { const v = firstVisit(() => { throw new Error('SecurityError'); }); expect(v.due()).toBe(true); expect(() => v.seen()).not.toThrow(); expect(v.due()).toBe(true); });
  it('its words, and never over a link to be filmed', () => { expect(`${FIRST.sharp} ${FIRST.soft}`).toBe('Sharp: well measured. Soft: less sure.'); for (const q of ['flight=tiers', 'view=x', 'constellation=ori', 'sky=earth', 'light=time']) expect(isFilmLink(new URLSearchParams(q)), q).toBe(true); for (const q of ['', 'opening=0', 'backend=webgl2']) expect(isFilmLink(new URLSearchParams(q)), q).toBe(false); });
});

describe('COS-V2-21: every command has a place', () => {
  const inside = (id) => { const from = html.indexOf(`id="${id}"`); expect(from, id).toBeGreaterThan(0); const tag = html.slice(html.lastIndexOf('<', from) + 1).match(/^\w+/)[0]; let depth = 0; for (const m of html.slice(from).matchAll(new RegExp(`<${tag}\\b|</${tag}>`, 'g'))) { if (m[0][1] === '/') { if (depth === 0) return html.slice(from, from + m.index); depth -= 1; } else depth += 1; } return ''; };
  it('Display, Help, Watch, Explore and How far hold what the page had', () => { const place = { cv2DisplayMenu: ['cv2Cinematic', 'cv2Exposure'], cv2HelpMenu: ['cv2More', 'cv2SourcesButton'], cv2WatchMenu: ['cv2GoLight', 'cv2GoOrion', 'cv2Sort', 'cv2GoTiers'], cv2ExploreMenu: ['cv2Constellations', 'cv2GoSky', 'cv2PlanetStars', 'cv2Whole'], cv2FarMenu: ['cv2Tiers', 'cv2Caption', 'cv2About'], cv2Places: ['cv2Back', 'cv2LookBack'], cv2Search: ['cv2SearchOpen', 'cv2SearchText'] }; for (const [menu, ids] of Object.entries(place)) { const part = inside(menu); expect([...part.matchAll(/ id="(cv2\w+)"/g)].map((m) => m[1]).filter((id) => ids.includes(id)), menu).toEqual(ids); } });
  it('at the start: the search and five buttons, the menus closed, no legend', () => { for (const id of ['cv2HelpMenu', 'cv2DisplayMenu', 'cv2WatchMenu', 'cv2ExploreMenu', 'cv2FarMenu', 'cv2Legend', 'cv2Sources', 'cv2First', 'cv2Back', 'cv2LookBack']) expect(html, id).toMatch(new RegExp(`id="${id}"[^>]* hidden`)); expect([...html.matchAll(/class="cv2-pill cv2-menu-button"/g)].length).toBe(5); });
  it('the journeys: the words of the mockup, pictures asked for only when the menu opens, under 120 kB', () => { const part = inside('cv2WatchMenu'); for (const s of ['See when the light left each star', 'A figure we drew, taken apart', 'Sorted by colour and brightness', 'Out to the edge of our data']) expect(part).toContain(s); expect(part).not.toMatch(/ src=/); const names = [...part.matchAll(/data-src="(\w+)"/g)].map((m) => m[1]); expect(names).toEqual(['light', 'orion', 'diagram', 'depth']); const files = names.map((n) => fs.readFileSync(at(`src/cosmos-v2/images/journey-${n}.webp`))); for (const f of files) expect(f.subarray(8, 12).toString()).toBe('WEBP'); expect(files.reduce((s, f) => s + f.length, 0)).toBeLessThan(120_000); });
  const built = ['cos-v2-16', 'cos-v2-19'].every((d) => fs.existsSync(at(`tmp/${d}/data/files.json`)));
  (built ? it : it.skip)('the numbers of Explore are those of the data', () => { const said = JSON.parse(fs.readFileSync(FACTS_FILE, 'utf8')); expect(said).toEqual(interfaceFacts()); expect(said.constellations).toBe(88); });
});

describe('COS-V2-21: a ring only means that a measurement is missing', () => {
  const files = ['app', 'engine'].flatMap((d) => fs.readdirSync(at(`src/cosmos-v2/${d}`)).filter((f) => f.endsWith('.js')).map((f) => `src/cosmos-v2/${d}/${f}`));
  it('in the whole of v2 one place alone strokes a circle around a star: the rings of picking.js', () => { const found = []; for (const f of files) for (const m of text(f).matchAll(/\.arc\(([^;]*?)\);\s*(?:ctx\.)?([^;]*)/g)) if (!/fill/.test(m[2])) found.push([f, m[1]]); expect(found.map(([f]) => f)).toEqual(['src/cosmos-v2/engine/picking.js']); });
  it('the light of a year and the diagram mark their stars with corners', () => { for (const f of ['light-mode', 'hr-mode']) { const s = text(`src/cosmos-v2/app/${f}.js`); expect(s, f).toMatch(/markFrames\(/); expect(s, f).toMatch(/corners\(ctx/); } });
  it('the legend says so', () => { const l = JSON.stringify(legendTexts({ dustMode: 'camera' })); expect(l).toMatch(/Ring: a measurement is missing/); expect(l).toMatch(/Four corners: the Sun, or the star you chose/); });
  it('what is not lit yet has no ring and answers no click', () => { const s = text('src/cosmos-v2/engine/picking.js'); expect(s).toMatch(/\.filter\(\(m\) => lit\(m\.k\)\)/); expect(s).toMatch(/hit && lit\(hit\.k\)/); });
  it('corners close together: smaller, or one frame, and never one over another', () => { let s = 7; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; for (let n = 0; n < 300; n += 1) { const points = Array.from({ length: 9 }, () => ({ x: 200 * rnd(), y: 200 * rnd() })); const f = markFrames(points); for (const p of points) expect(f.some((q) => Math.max(Math.abs(q.x - p.x), Math.abs(q.y - p.y)) <= q.half)).toBe(true); for (let i = 0; i < f.length; i += 1) { expect(f[i].half).toBeGreaterThanOrEqual(5 - 1e-9); for (let j = i + 1; j < f.length; j += 1) expect(Math.max(Math.abs(f[i].x - f[j].x), Math.abs(f[i].y - f[j].y))).toBeGreaterThanOrEqual(f[i].half + f[j].half - 1e-9); } } expect(markFrames([{ x: 50, y: 50 }])[0]).toMatchObject({ x: 50, y: 50, half: 9 }); });
});

describe('COS-V2-21: the frame of a year', () => {
  const fovDeg = 40; const screens = { desktop: { width: 1920, height: 1080, fovDeg, free: { left: 380, right: 1920, top: 80, bottom: 897 } }, laptop: { width: 1366, height: 768, fovDeg, free: { left: 380, right: 1366, top: 80, bottom: 585 } }, phone: { width: 390, height: 844, fovDeg, free: { left: 0, right: 390, top: 146, bottom: 700 } } };
  it('60 to 70 % of the free part, whole, in the middle of the screen', () => { for (const [n, s] of Object.entries(screens)) { const r = yearRadius(s); const f = s.free; const share = (2 * r) / Math.min(f.right - f.left, f.bottom - f.top); expect(share, n).toBeGreaterThanOrEqual(0.6); expect(share, n).toBeLessThanOrEqual(0.7); expect(s.width / 2 - r, n).toBeGreaterThanOrEqual(f.left); expect(s.width / 2 + r, n).toBeLessThanOrEqual(f.right); expect(s.height / 2 - r, n).toBeGreaterThanOrEqual(f.top); expect(s.height / 2 + r, n).toBeLessThanOrEqual(f.bottom); } });
  it('the same size on the screen for every year, from yesterday to the oldest', () => { for (const s of Object.values(screens)) { const px = (pc) => { const d = yearDistance(pc, s); return ((s.height / 2) / Math.tan((fovDeg * Math.PI) / 360) * pc) / Math.sqrt(d * d - pc * pc); }; const one = px(10); for (const pc of [1, 8, 12.9, 17.8, 100, 300]) expect(px(pc)).toBeCloseTo(one, 6); expect(one / yearRadius(s)).toBeCloseTo(1, 6); } expect(yearDistance(0, screens.desktop)).toBe(yearDistance(YEAR_VIEW.nearestPc, screens.desktop)); });
  it('the camera follows without jumps, never past its goal, also when the goal moves at every frame', () => {
    let m = { dist: 160, speed: 0 }; let n = 0; let last = m.dist; while (!m.there && n < 600) { m = followed(m, 60, 1 / 60); expect(m.dist).toBeLessThanOrEqual(last + 1e-9); expect(m.dist).toBeGreaterThanOrEqual(60 - 1e-9); expect(Math.abs(Math.log(m.dist / last))).toBeLessThan(0.05); last = m.dist; n += 1; } expect(m.there).toBe(true); expect(n / 60).toBeLessThan(2.5);
    m = { dist: 160, speed: 0 }; let speed = 0; for (let k = 0; k < 240; k += 1) { const goal = 100 * Math.exp(Math.sin(k / 20)); const next = followed(m, goal, 1 / 60); expect(Math.abs(Math.log(next.dist / m.dist))).toBeLessThan(0.1); expect(Math.abs(next.speed - speed)).toBeLessThan(1); speed = next.speed; m = next; }
    const one = followed({ dist: 160, speed: 0 }, 60, 1 / 30); let two = followed({ dist: 160, speed: 0 }, 60, 1 / 60); two = followed(two, 60, 1 / 60); expect(two.dist).toBeCloseTo(one.dist, 9);
  });
});

describe('COS-V2-21: a distance that is not sure is said in words', () => {
  it('over 5 %, or without an error; not for the well measured ones', () => { const d = (e) => ({ dist50: 100, dist16: 100 - e, dist84: 100 + e }); expect(uncertainWords(d(1), {})).toBe(null); expect(uncertainWords(d(12), {})).toMatch(/uncertain.*about 12 %.*drawn soft/); expect(uncertainWords({ dist50: 100, dist16: null, dist84: null }, {})).toMatch(/no error is given/); expect(uncertainWords({ atLeast: true }, {})).toMatch(/only its near end/); expect(uncertainWords(null, {})).toBe(null); });
  it('its panel shows it right under the name', () => { expect(text('src/cosmos-v2/app/star-panel.js')).toMatch(/cv2-unsure/); });
});
