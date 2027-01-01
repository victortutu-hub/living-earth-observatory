// COS-V2-16: the constellations on the page: the list, the card, the slider, the lines and names over the picture, and the stars that leave the background
// for their place while a figure is open. The geometry is constellations.js. Loaded, with its data, when first used and never at the start. NOT DEPLOYED.
import { createDataFiles } from './data-files.js';
import { ease } from './opening.js';
import { distanceOf } from '../engine/star-raw.js';
import { plain } from '../../cosmos/cosmos-names.js';
import { createNameSearch, theOne } from './names.js';
import { CONSTELLATIONS_FORMAT, DIM_FACTOR, PROPOSED, absGAt, depthPath, disagreeing, distanceWords, exitOf, factorWords, figureOf, middleOnScreen, onScreen, levelled, figureWords, freeArea, labelOrder, writtenName, movedPoints, nameEntry, placeNames, poseBetween, rawOf, segmentOnScreen, tiltedOrbit } from './constellations.js';

export const DEPTH_MS = 7000; export const EARTH_MS = 3500; const COME_S = 0.9; const CATCH_MS = 700; const AMBER = '255, 210, 122'; const INK = '238, 241, 255';
const el = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) if (k === 'class') e.className = v; else e.setAttribute(k, v); e.append(...kids); return e; };
const button = (text, go, attrs = {}) => { const b = el('button', { class: 'cv2-pill', type: 'button', ...attrs }, text); b.addEventListener('click', go); return b; };

/** The data, once: checked against the stars and the points the page has. app: see main.js. */
export function createFigureData({ base, read, levelsBuiltAt, points }) {
  let data = null; return () => {
    data ??= createDataFiles({ base, read }).json('constellations.json').then((d) => {
      if (d.format !== CONSTELLATIONS_FORMAT) throw new Error(`the constellations: format ${d.format}, expected ${CONSTELLATIONS_FORMAT}`); if (d.levelsBuiltAt !== levelsBuiltAt) throw new Error('the constellations were made for another set of stars');
      if (points && d.points !== points.absG.length) throw new Error('the constellations were made for another background'); return d;
    }); data.catch(() => { data = null; }); return data;
  };
}

/**
 * app: { load() -> data, matrix, points, r, putPoints(), size() -> { width, height, narrow }, fovDeg(), view(), toView(orbit), fly(flight), stop(), back(), reduced(), dirty(), say(text), choose(i), boxes() (measure
 * the controls again) }. Returns what main.js calls: see the end.
 */
export function createConstellationMode(app) {
  const north = app.matrix.map((r) => r[2]); let data = null; let cur = null; let shift = { fig: null, next: null, share: 0 }; let taken = null; let names = new Map(); let catching = null; let search = null; let dimOn = true; let dark = 0; let lifted = 0;
  // ---- The elements.
  const title = el('h2'); const main = el('div', { class: 'cv2-figure-main' }); const more = el('details', {}, el('summary', {}, 'More'), el('div')); const far = el('p', { class: 'cv2-figure-far', hidden: '' }, 'The Milky Way behind is the one seen from the Sun, wherever the camera is. Amber: where each star may be, 68 % interval.');
  const dimText = el('span'); const dimButton = button('', () => { dimOn = !dimOn; showDim(); app.dirty(); }); const dim = el('div', { class: 'cv2-figure-dim' }, dimText, dimButton);
  const card = el('section', { id: 'cv2Figure', 'aria-label': 'Constellation', hidden: '' }, title, dim, main, more, far); more.addEventListener('toggle', () => app.boxes());
  const slider = el('input', { type: 'range', min: '0', max: '1000', step: '1', value: '0', 'aria-label': 'From Earth to the side' }); const earth = button('From Earth', () => app.fly(depthFlight(0))); const depth = button('See it in depth', () => app.fly(depthFlight(1)));
  const bar = el('nav', { id: 'cv2FigureBar', 'aria-label': 'Constellation view', hidden: '' }, el('label', {}, el('span', {}, 'Earth'), slider, el('span', {}, 'side')), el('div', {}, earth, depth, button('Constellations', () => list()), button('See these stars in the diagram', () => app.diagram()), button('Close', () => close(), { 'aria-label': 'Close the constellation' })));
  const text = el('input', { type: 'text', 'aria-label': 'Find a constellation', placeholder: 'Find a constellation', autocomplete: 'off', spellcheck: 'false' }); const first = el('div', { class: 'cv2-figure-first' }); const all = el('ul'); const none = el('p', { role: 'status' });
  const box = el('section', { id: 'cv2FigureList', role: 'dialog', 'aria-label': 'Constellations', hidden: '' }, el('div', { class: 'cv2-figure-top' }, text, button('×', () => unlist(true), { class: 'cv2-pill cv2-round', 'aria-label': 'Close the list' })), first, none, all); document.body.append(card, bar, box); let opener = null;

  // ---- The list.
  function fill() {
    const q = plain(text.value); const item = (c) => button('', () => { unlist(); open(c.abbr).catch((e) => app.say(`${c.name} could not be opened: ${e.message}.`)); }, { class: 'cv2-figure-item', 'data-abbr': c.abbr });
    const line = (c) => { const b = item(c); b.append(el('span', {}, c.name), el('small', {}, c.english)); return b; }; const found = data.constellations.filter((c) => !q || [c.name, c.english, c.abbr].some((n) => ` ${plain(n)}`.includes(` ${q}`)));
    first.hidden = Boolean(q); first.replaceChildren(...PROPOSED.map((a) => { const c = data.constellations.find((x) => x.abbr === a); const b = item(c); b.className = 'cv2-pill'; b.append(c.name); return b; })); all.replaceChildren(...found.map((c) => el('li', {}, line(c)))); none.textContent = found.length ? '' : `No constellation “${text.value.trim()}”.`; none.hidden = found.length > 0;
  }
  async function list() { if (!box.hidden) { unlist(true); return; } opener = document.activeElement; await ready(); text.value = ''; fill(); box.hidden = false; app.boxes(); text.focus(); }
  function unlist(back = false) { if (box.hidden) return; box.hidden = true; app.boxes(); if (back) opener?.focus?.(); }
  text.addEventListener('input', fill); text.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); all.querySelector('button')?.click(); } }); box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); unlist(true); } });
  const ready = async () => { data ??= await app.load(); return data; };

  // ---- The card, the free part of the screen and the way of the camera.
  function show(fig) {
    title.replaceChildren(fig.name, ' ', el('small', {}, fig.english)); const words = figureWords(fig, data); const p = (x) => el('p', x.tone ? { class: `cv2-figure-${x.tone}` } : {}, x.text); const first3 = (x, i) => i < 3 || x.main; const rest = words.filter((x, i) => !first3(x, i)); main.replaceChildren(...words.filter(first3).map(p)); more.lastChild.replaceChildren(...rest.map(p)); more.hidden = !rest.length; showDim(); more.open = !app.size().narrow;
    card.hidden = false; bar.hidden = false; document.body.classList.add('cv2-figure-on'); app.boxes();
  }
  function pathOf(fig) {
    far.hidden = false; /* the card at its full height */ const { width: w, height: h } = app.size(); const wide = w > h; const c = card.getBoundingClientRect(); const b = bar.getBoundingClientRect(); const roomy = w >= 900;
    const free = freeArea(wide ? { x0: c.right + (roomy ? 60 : 16), x1: w - (roomy ? 130 : 40), y0: roomy ? 160 : 60, y1: Math.max(h * 0.6, b.top - (roomy ? 40 : 10)) } : { x0: 44, x1: w - 44, y0: Math.min(h * 0.5, c.bottom + 34), y1: Math.max(h * 0.62, b.top - 60) }, w, h); return depthPath(fig, { north, free, wide, fovDeg: app.fovDeg() });
  }
  const reachOf = (pose) => Math.max(0.5, Math.hypot(...pose.position.map((v, i) => v - cur.pivot[i]))); const orbitOf = (pose) => tiltedOrbit(pose, reachOf(pose));
  function put(u) { cur.u = u; slider.value = String(Math.round(1000 * u)); slider.setAttribute('aria-valuetext', u <= 0 ? 'from Earth' : u >= 1 ? 'from the side' : `${Math.round(100 * u)} % of the way to the side`); }
  /** The flight along the way to u (0: from Earth, 1: the side), from wherever the camera is. */
  function depthFlight(to, { from = app.view(), ms = null, u0 = cur.u, on = cur.onPath } = {}) {
    catching = null; const me = cur; const at = (t) => { const w = on ? 1 : ease(to === u0 ? t : t / 0.5); return poseBetween(from, me.path.at(u0 + (to - u0) * ease(t)), w); }; const last = me.path.at(to);
    return { name: 'figure', place: 'figure', title: to > 0 ? `${me.fig.name} in depth` : `${me.fig.name} as seen from Earth`, ms: ms ?? (to === u0 && !on ? EARTH_MS : DEPTH_MS), tiers: null, cut: false, finishes: false, rings: null, target: me.pivot, end: orbitOf(last), pose: (t) => (t >= 1 ? last : t <= 0 ? (on ? me.path.at(u0) : from) : at(t)),
      moved(t) { if (cur !== me) return; put(u0 + (to - u0) * ease(t)); me.onPath = on || t >= 0.5; if (to === u0 && t < 1) me.onPath = on; } };
  }

  // ---- The stars that change place. One figure at a time: the light of the old one goes back to infinity before the next leaves it.
  // COS-V2-16b: the dimming of everything else. dark: 0 none, 1 the whole factor; it goes by equal ratios. The words come from the value the image is drawn with.
  function setDark(v) { dark = v; app.r.setFigureKeep(v > 0 && lifted < 1 ? DIM_FACTOR ** (-ease(v) * (1 - lifted)) : 1); showDim(); }
  function showDim() { const { figureKeep: keep } = app.r; dimText.textContent = keep < 1 ? `Other stars dimmed ×${factorWords(keep)}` : 'Other stars at their own light'; dimButton.textContent = dimOn ? 'Do not dim' : 'Dim them'; }
  /** weight: of every point of the background with the tiers on. Which points the figure takes, and their stars at their place. */
  function retake(weight) {
    if (!shift.fig) { if (taken) { taken = null; app.r.setFigureStars(null); } return; } const { dir, absG, colour } = app.points; const l = movedPoints(shift.fig, weight); taken = new Set(l.map((x) => x.p));
    const ks = shift.fig.stars.filter((s) => s.star.k !== null).map((s) => s.star.k); app.r.setFigureStars(l.map(({ s, p }) => { const d = [dir[3 * p], dir[3 * p + 1], dir[3 * p + 2]]; const { dist16, dist50, dist84, open } = s.interval; const range = s.star.pr ? [dist16 / dist50, dist84 / dist50] : [1 / (1 + s.star.e / s.star.plx), open ? 1 : 1 / (1 - s.star.e / s.star.plx)]; if (Math.hypot(...d.map((v, i) => v - s.dir[i])) > 6e-5) throw new Error(`${s.name}: the background has another star there`); return { dir: d, at: d.map((v) => v * s.distPc), stored: absG[p], absG: absGAt(absG[p], s.distPc), range, colour: [0, 1, 2].map((i) => colour[4 * p + i] / 255) }; }), ks);
  }
  const setShare = (v) => { shift.share = v; app.r.setFigureShare(ease(v)); };
  const swap = (fig) => { shift.fig = fig; setShare(0); app.putPoints(); if (!fig) leave(); };
  /** Frame by frame; returns whether something still moves. */
  function frame(now, seconds) {
    let busy = false; const step = app.reduced() ? 1 : Math.min(0.05, seconds) / COME_S;
    if (shift.fig !== shift.next) { if (shift.fig && shift.share > 0) setShare(Math.max(0, shift.share - step)); if (dark > 0) setDark(Math.max(0, dark - step)); if ((!shift.fig || (shift.share === 0 && dark === 0)) && (!shift.next || shift.fig || (app.free?.() ?? true))) swap(shift.next); busy = true; }
    else { if (shift.fig && shift.share < 1) { setShare(Math.min(1, shift.share + step)); busy = true; } const to = shift.fig && dimOn ? 1 : 0; if (dark !== to) { setDark(to ? Math.min(1, dark + step) : Math.max(0, dark - step)); busy = true; } }
    if (catching && cur) { const t = Math.min(1, (now - catching.t0) / CATCH_MS); app.toView(orbitOf(poseBetween(catching.from, cur.path.at(cur.u), ease(t)))); if (t >= 1) { catching = null; cur.onPath = true; } busy = true; } return busy;
  }
  slider.addEventListener('input', () => { if (!cur) return; const from = app.view(); app.stop(); const u = Number(slider.value) / 1000; put(u); if (cur.onPath || app.reduced()) { cur.onPath = true; app.toView(orbitOf(cur.path.at(u))); } else catching ??= { from, t0: performance.now() }; });

  /** Opens a constellation: its stars leave the background, the camera goes to the Sun (still: nothing flies, for a filmed frame). */
  async function open(abbr, { still = false } = {}) {
    await ready(); await app.r.prepareFigure(); await app.arrived; const c = data.constellations.find((x) => x.abbr.toLowerCase() === String(abbr).toLowerCase()); if (!c) throw new Error(`no constellation “${abbr}”; the page takes the three letters of the IAU, for example Ori`);
    const from = app.view(); const fig = figureOf(data, c, app.matrix); unlist(); show(fig); const path = pathOf(fig); const reach = Math.max(...fig.stars.filter((s) => !fig.outside.includes(s)).map((s) => s.distPc)); cur = { fig, path, u: 0, onPath: false, pivot: path.way.a.map((v) => (v * reach) / 2) }; names = new Map(); put(0); shift.next = fig;
    if (still) { swap(fig); setShare(1); setDark(dimOn ? 1 : 0); return cur; } app.dirty(); return app.fly(depthFlight(0, { from, u0: 0, on: false }));
  }
  function close({ camera = true } = {}) { if (!cur) return; cur = null; catching = null; shift.next = null; unlist(); bar.hidden = true; if (!shift.fig) leave(); app.boxes(); app.dirty(); if (camera) app.back(); }
  /** The card goes when the last of the dimming has gone: as long as the sky is dimmed, the page says so. */
  function leave() { if (cur) return; card.hidden = true; document.body.classList.remove('cv2-figure-on'); app.boxes(); }

  // ---- Over the picture: annotations, never light. Dashed and pale: a convention; amber: the interval of a distance (as for any chosen star).
  let drawn = { exits: [], marked: [] };
  function draw(ctx, { vp, width, height, obstacles, controls = obstacles, labels, chosen = null, position }) {
    if (!cur) return []; const f = cur.fig; const a = shift.fig === f ? ease(shift.share) : 0; const seg = (p, q) => segmentOnScreen(vp, p, q, width, height); const line = (s, gap = 0) => { if (!s) return; const [x0, y0, x1, y1] = s; const n = Math.hypot(x1 - x0, y1 - y0); if (n <= 2 * gap + 1) return; const [dx, dy] = [((x1 - x0) / n) * gap, ((y1 - y0) / n) * gap]; ctx.moveTo(x0 + dx, y0 + dy); ctx.lineTo(x1 - dx, y1 - dy); };
    const away = Math.hypot(...position); far.hidden = away < 1; ctx.save(); ctx.lineWidth = 1;
    if (away > 0.05) { ctx.strokeStyle = `rgba(${INK}, ${0.11 * a})`; ctx.beginPath(); for (const s of f.stars) line(seg([0, 0, 0], s.at), 0); ctx.stroke(); }
    // the lines of the figure: 2 px, long dashes, bright; to the Sun: a hairline, whole, faint. A star outside the picture: its line ends inside, with a small arrow and the name
    const spot = (s) => { const p = seg(s.at, s.at); return p && { x: p[0], y: p[1] }; }; const exits = new Map(); const arrows = [];
    ctx.setLineDash([11, 6]); ctx.lineWidth = 2; ctx.strokeStyle = `rgba(${INK}, ${0.85 * a})`; ctx.beginPath();
    for (const [i, j] of f.edges) {
      const [p, q] = [f.stars[i], f.stars[j]]; const s = seg(p.at, q.at); if (!s) continue; const [pin, qin] = [p, q].map((x) => onScreen(spot(x), width, height)); if (pin && qin) { line(s, 7); continue; }
      const mid = pin || qin ? null : middleOnScreen(s, width, height); if (!pin && !qin && !mid) continue; const from = pin ? [s[0], s[1]] : qin ? [s[2], s[3]] : [mid.x, mid.y];
      for (const [star, inside, x, y] of [[p, pin, s[0], s[1]], [q, qin, s[2], s[3]]]) { if (inside) continue; const e = exitOf([...from, x, y], { width, height, obstacles: controls }); if (!e) { line([...from, x, y], 7); continue; } line([...from, e.x, e.y], 0); arrows.push(e); if (!exits.has(star)) exits.set(star, e); }
    }
    ctx.stroke(); ctx.setLineDash([]); ctx.beginPath(); for (const { x, y, dx, dy } of arrows) { ctx.moveTo(x - 7 * dx - 5 * dy, y - 7 * dy + 5 * dx); ctx.lineTo(x, y); ctx.lineTo(x - 7 * dx + 5 * dy, y - 7 * dy - 5 * dx); } ctx.stroke(); ctx.lineWidth = 1;
    if (away > 0.05) for (const s of f.stars) { ctx.strokeStyle = `rgba(${AMBER}, ${0.8 * a})`; ctx.lineWidth = 1.5; const { dist16, dist84, open: noEnd } = s.interval; ctx.beginPath(); if (noEnd) { ctx.setLineDash([3, 6]); line(seg(s.at, s.dir.map((v) => v * Math.max(4 * dist16, 2 * f.reach)))); } else line(seg(s.dir.map((v) => v * dist16), s.dir.map((v) => v * dist84))); ctx.stroke(); ctx.setLineDash([]); }
    // the two catalogues disagree: two short strokes past the far end of the interval
    const marked = []; if (away > 0.05) for (const s of disagreeing(f)) { const e = seg(s.at, s.dir.map((v) => v * (s.interval.dist84 ?? s.distPc))); const o = spot(s); const sun = seg([0, 0, 0], s.at); if (!e || !sun || !onScreen(o, width, height)) continue; const n = Math.hypot(sun[2] - sun[0], sun[3] - sun[1]); if (n < 1) continue; const [dx, dy] = [(sun[2] - sun[0]) / n, (sun[3] - sun[1]) / n]; const far = Math.max(10, Math.hypot(e[2] - o.x, e[3] - o.y) + 5);
      ctx.strokeStyle = `rgba(${AMBER}, ${0.95 * a})`; ctx.lineWidth = 1.5; ctx.beginPath(); for (const k of [0, 4]) { const [x, y] = [o.x + dx * (far + k), o.y + dy * (far + k)]; const [hx, hy] = [-dy * 5 + dx * 2, dx * 5 + dy * 2]; ctx.moveTo(x - hx, y - hy); ctx.lineTo(x + hx, y + hy); } ctx.stroke(); marked.push(s.name); }
    drawn = { exits: [...exits.keys()].map((s) => s.name), marked };
    ctx.restore(); const points = f.stars.map((s) => { const p = seg(s.at, s.at); return p && { s, x: p[0], y: p[1] }; }).filter(Boolean); const at = new Map(points.map((p) => [p.s, p])); for (const [s, e] of exits) at.set(s, { s, x: e.x, y: e.y }); ctx.font = '12px Inter, system-ui, sans-serif';
    const items = [...new Set([...f.stars.filter((s) => s.i === chosen), ...exits.keys(), ...labelOrder(f)])].filter((s) => at.has(s)).map((s) => ({ key: s, words: distanceWords(s, { short: app.size().narrow }), ...at.get(s), w: 0, h: 20 })); for (const p of items) p.w = Math.ceil(ctx.measureText(`${p.key.name} · ${p.words}`).width * 1.04) + 16; const placed = placeNames({ items, points, obstacles, width, height, before: names }); names = new Map(placed.map((p) => [p.key, p.side]));
    for (const p of placed) { const e = el('div', { class: 'cv2-ring-label' }); e.append(el('b', {}, p.key.name), ` · ${distanceWords(p.key, { short: app.size().narrow })}`); Object.assign(e.style, { left: `${p.box.x}px`, top: `${p.box.y}px`, width: `${p.box.w}px`, opacity: a.toFixed(3) }); labels.push(e); } return placed.map((p) => ({ name: p.key.name, i: p.key.i, box: p.box }));
  }
  const entry = (i) => nameEntry(data.stars[i]); const byK = (k) => (data ? data.stars.findIndex((s) => s.k === k) : -1);
  return {
    ready, list, unlist, open, close, frame, draw, retake, get taken() { return taken; }, get on() { return cur?.fig ?? null; }, get listed() { return !box.hidden; },
    get busy() { return Boolean(catching) || shift.fig !== shift.next || (Boolean(shift.fig) && (shift.share < 1 || dark !== (dimOn ? 1 : 0))); },
    /** COS-V2-16b: the dimming on or off, as the button does it. */
    dim(on) { if (on !== dimOn) dimButton.click(); return on; },
    /** COS-V2-17: on the diagram nothing is dimmed: v 0 (the dimming as it is) to 1 (none). */
    lift(v) { if (v === lifted) return; lifted = v; setDark(dark); }, starAt: (i) => figureOf(data, { lines: [[i]] }, app.matrix).stars[0].at, valuesOf: (i) => { const s = data.stars[i]; return { g: s.g, bpRp: s.bpRp, distance: distanceOf(rawOf(s)), ag: null }; },
    /** The colour a star of the figure has as a point of the sky (linear, 0..1), or null for one of the depths. */
    drawnColour: (s) => { const p = s.star.p?.[0]; return p === undefined || !app.points ? null : [0, 1, 2].map((i) => app.points.colour[4 * p + i] / 255); },
    /** COS-V2-17b: the M_G star s of the figure is drawn with at its place, when it is one of the points of the background; else null (the depths draw it). */
    skyAbsG: (s) => { const p = (s.star.p ?? []).find((x) => taken?.has(x)); return p === undefined ? null : absGAt(app.points.absG[p], s.distPc); },
    /** The visitor turned the view by hand: it is off the way until the slider or a button brings it back. */
    turned() { if (cur) { cur.onPath = false; catching = null; } }, flight: (to = 1, opt = {}) => depthFlight(to, opt), orbitOf: (pose) => orbitOf(pose),
    resized() { if (!cur) return; more.open = !app.size().narrow; cur.path = pathOf(cur.fig); names = new Map(); if (cur.onPath) app.toView(orbitOf(cur.path.at(cur.u))); else app.toView({ ...orbitOf(app.view()) }); },
    /** The star of the open figure at a place of the screen (its number in the data), or null. */
    hit(vp, x, y, width, height, px = 12) { if (!cur) return null; let best = null; for (const s of cur.fig.stars) { const p = segmentOnScreen(vp, s.at, s.at, width, height); if (!p) continue; const d = Math.hypot(p[0] - x, p[1] - y); if (d <= px && (!best || d < best.d)) best = { i: s.i, d }; } return best?.i ?? null; },
    /** Where star i is drawn now: at its place while its figure is open, else null (in the background, at infinity). */
    placeOf: (i) => (shift.fig && shift.fig === cur?.fig ? cur.fig.stars.find((s) => s.i === i) ?? null : null),
    star: (i) => data.stars[i], entry, byK, levelled, tilted: tiltedOrbit, directionOf: (i) => figureOf(data, { lines: [[i]] }, app.matrix).stars[0].dir,
    /** The star this name says (names.js theOne), or null. */
    named(words) { search ??= createNameSearch(data.stars.map((s, i) => ({ i, g: s.g, title: writtenName(s), names: [s.name, ...s.also, ...(s.hip ? [`HIP ${s.hip}`] : [])] }))); return theOne(search, words)?.i ?? null; }, data: () => data, figureOf: (i) => data.constellations.find((c) => c.lines.some((l) => l.includes(i))),
    state: () => (cur ? { abbr: cur.fig.abbr, u: cur.u, onPath: cur.onPath, share: shift.share, moved: taken?.size ?? 0, stars: cur.fig.stars.length, outside: cur.fig.outside.map((s) => s.name), dim: { on: dimOn, factor: 1 / app.r.figureKeep, words: dimText.textContent }, ...drawn } : null), slide(u) { slider.value = String(1000 * u); slider.dispatchEvent(new Event('input')); }, path: () => cur?.path ?? null,
  };
}
