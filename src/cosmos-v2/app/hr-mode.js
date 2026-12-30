// COS-V2-17: the diagram of colour and brightness on the page: its data, the flight there and back, the slider, the axes, the names, the counts, the hand on it. The
// numbers are engine/diagram.js (and v1's cosmos-hr.js), the light engine/diagram-stars.js. Read, with its data, when first opened and never at the start. NOT DEPLOYED.
import { HOME, axisTicks, toData, toScreen } from '../../cosmos/cosmos-hr.js';
import { relationTeff } from '../../cosmos/cosmos-data.js';
import { DIAGRAM_FORMAT, KIND, LARGEST, MAP, absGOf, closerFrame, countWords, createWay, equalFlux, firstFrame, heightInterval, keptFrame, movedFrame, standsAt, sumCounts, wayLook } from '../engine/diagram.js';
import { createDiagramStars } from '../engine/diagram-stars.js';
import { BYTE, COLOUR_RULE, decodeCoord, decodeLinear, decodeRelErr, encodeLinear } from '../engine/tiles.js';
import { intrinsicOf } from '../engine/dust.js';
import { TIERS_PC } from '../engine/tiers.js';
import { createTurns } from '../engine/turns.js';
import { createDataFiles } from './data-files.js';
import { ease } from './opening.js';
import { labelOrder, placeNames } from './constellations.js';

const INK = '238, 241, 255'; const AMBER = '255, 210, 122'; const n = (v) => v.toLocaleString('en-US'); const minus = (t) => t.replace('-', '−');
const el = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) if (k === 'class') e.className = v; else e.setAttribute(k, v); e.append(...kids); return e; };
const button = (text, go, attrs = {}) => { const b = el('button', { class: 'cv2-pill', type: 'button', ...attrs }, text); b.addEventListener('click', go); return b; };
export const EQUAL_LABEL = 'In the diagram every star has the same light';
/** Names we give to parts of the diagram, drawn as conventions (dashed): a loop [BP-RP, M_G] and the place of its name. They classify no star. */
export const PARTS = Object.freeze([
  { text: 'Giants', at: [2.15, -0.6], loop: [[0.95, 2.4], [0.9, 0.2], [1.3, -1.6], [2.0, -1.4], [1.85, 0.4], [1.4, 2.6]] },
  { text: 'Main sequence', at: [0.15, 6.6], loop: [[-0.35, -0.6], [0.15, -0.3], [0.9, 3.2], [1.85, 6.8], [1.8, 9.3], [0.85, 6.8], [0.1, 3.4]] },
  { text: 'Red dwarfs', at: [3.7, 8.6], loop: [[1.9, 7.0], [2.6, 8.2], [3.6, 11.0], [4.9, 14.6], [4.7, 17.2], [3.7, 14.8], [2.5, 11.8], [1.85, 9.6]] },
  { text: 'White dwarfs', at: [-0.45, 14.6], loop: [[-0.65, 9.4], [0, 9.8], [0.9, 12.2], [1.9, 14.3], [1.8, 16.6], [0.8, 15.4], [-0.2, 12.8], [-0.7, 11.2]] },
]);
const TEMPERATURES = [3000, 3500, 4000, 5000, 6000, 7000, 8000, 10000, 20000];
const CSS = `
#cv2Hr, #cv2HrBar { position: fixed; box-sizing: border-box; background: rgba(5, 6, 14, 0.72); z-index: 9; } #cv2Hr[hidden], #cv2HrBar[hidden], #cv2Hr [hidden], #cv2HrBar [hidden] { display: none; }
#cv2Hr { left: 40px; top: 124px; width: 340px; max-height: calc(100vh - 160px); overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: rgba(238, 241, 255, 0.3) transparent; padding: 14px 18px; border-radius: 14px; font-size: 13px; line-height: 19px; color: #c3c9e4; } #cv2Hr h2 { margin: 0 0 6px; font-size: 22px; line-height: 28px; font-weight: 300; color: #eef1ff; } #cv2Hr p { margin: 0 0 6px; } #cv2Hr .cv2-hr-lead { color: #eef1ff; } #cv2Hr .cv2-hr-note { font-size: 12px; line-height: 17px; color: #a4abcc; } #cv2Hr summary { min-height: 28px; cursor: pointer; color: #d8dcf0; } #cv2Hr .cv2-hr-star { padding-left: 10px; border-left: 2px solid rgba(${AMBER}, 0.8); }
#cv2HrBar { left: 50%; bottom: 34px; transform: translateX(-50%); max-width: calc(100vw - 24px); padding: 8px 12px; display: flex; flex-direction: column; align-items: center; gap: 6px; border-radius: 26px; } #cv2HrBar > div { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; } #cv2HrBar label { width: 100%; max-width: 440px; display: flex; align-items: center; gap: 12px; font-size: 13px; color: #d8dcf0; } #cv2HrBar input { flex: 1; min-width: 0; height: 28px; margin: 0; accent-color: #eef1ff; } .cv2-hr-dust { display: inline-flex; } .cv2-hr-dust .cv2-pill:first-child { border-radius: 22px 0 0 22px; } .cv2-hr-dust .cv2-pill:last-child { border-radius: 0 22px 22px 0; border-left: 0; }
.cv2-hr :is(#cv2Lede, #cv2Light, #cv2Legend, #cv2Depth, #cv2Sheet, #cv2Cloud, #cv2Figure, #cv2FigureBar, #cv2FigureList) { display: none !important; } #cv2RingLabels .cv2-hr-tick { position: absolute; font-size: 12px; line-height: 16px; color: #b9bfdc; white-space: nowrap; font-variant-numeric: tabular-nums; } #cv2RingLabels .cv2-hr-axis { position: absolute; font-size: 13px; line-height: 18px; color: #eef1ff; white-space: nowrap; } #cv2RingLabels .cv2-hr-part { position: absolute; padding: 1px 9px; border: 1px dashed rgba(${INK}, 0.45); border-radius: 6px; font-size: 13px; line-height: 18px; font-style: italic; color: #d8dcf0; background: rgba(5, 6, 14, 0.5); white-space: nowrap; transform: translate(-50%, -50%); }
@media (min-width: 900px) { body:has(#cv2Prism[open]) :is(#cv2Hr, #cv2HrBar) { visibility: hidden; } }
@media (max-width: 899px) { .cv2-hr #cv2Head { display: none; } #cv2Hr { left: 12px; right: 12px; top: 72px; width: auto; max-height: 34vh; padding: 9px 14px; font-size: 12px; line-height: 17px; } #cv2Hr h2 { font-size: 16px; line-height: 20px; margin-bottom: 3px; } #cv2HrBar { bottom: 12px; width: calc(100% - 24px); padding: 8px 6px; } #cv2HrBar label { box-sizing: border-box; padding: 0 8px; } #cv2HrBar .cv2-pill { padding: 0 10px; font-size: 12px; white-space: nowrap; } #cv2HrBar > div { gap: 5px; } .cv2-hr #cv2Look { top: auto; bottom: 124px; } }
@media (max-width: 899px) and (max-height: 500px) { #cv2Hr { right: auto; width: 236px; top: 10px; max-height: calc(100vh - 100px); } #cv2HrBar { bottom: 6px; flex-direction: row; width: auto; } #cv2HrBar label { width: 170px; } #cv2HrBar > div { flex-wrap: nowrap; } }`;

/** The data, once: { meta, stars, map, heights: the M_G of the stars, in order }. COS-V2-17b: read in slices (turns.js): at once it held the page for 150 to 200 ms. */
export function createDiagramData({ base, read, levelsBuiltAt, index, colours, bVOf }) {
  let data = null; return () => {
    let turns = null; data ??= (async () => {
      const files = createDataFiles({ base, read }); const [meta, body, map] = await Promise.all([files.json('diagram.json'), files.whole('diagram-stars.bin'), files.whole('diagram-map.bin')]); if (meta.format !== DIAGRAM_FORMAT) throw new Error(`the diagram: format ${meta.format}, expected ${DIAGRAM_FORMAT}`); if (meta.levelsBuiltAt !== levelsBuiltAt) throw new Error('the diagram was made for another set of stars');
      turns = createTurns(); const N = meta.stars; const b = new Uint8Array(body); if (b.length !== meta.bits + 15 * N) throw new Error('the stars of the diagram are not whole'); const plane = (i, k) => b[meta.bits + 2 * i * N + k] | (b[meta.bits + (2 * i + 1) * N + k] << 8); const spanX = LARGEST.x[1] - LARGEST.x[0]; const spanY = LARGEST.y[1] - LARGEST.y[0];
      const stars = { count: N, k: new Uint32Array(N), position: new Float32Array(3 * N), place: new Float32Array(4 * N), colour: new Uint8Array(4 * N), low: new Float32Array(2 * N), sky: new Float32Array(3 * N) }; const table = new Map(); const bytesOf = (c) => c.map((v) => Math.round(255 * Math.min(1, Math.max(0, v))));
      const colourOfX = (x) => { const q = Math.min(254, Math.max(0, Math.round((x - BYTE.bpRp.min) / BYTE.bpRp.step))); let c = table.get(q); if (!c) { c = bytesOf(colours.colourOf(BYTE.bpRp.min + q * BYTE.bpRp.step)); table.set(q, c); } return c; };
      const firsts = []; let first = 0; for (const x of index.blocks) { firsts.push(first); first += x.count; } let at = 0; let bit = 0;
      for (const [bi, kept] of meta.blocks) { const { center, half, count } = index.blocks[bi]; const from = at; for (let i = 0; i < count; i += 1) { if ((i & 1023) === 0 && turns.over) await turns.pause();
        if (!(b[bit + (i >> 3)] & (1 << (i & 7)))) continue; const k = firsts[bi] + i; stars.k[at] = k; for (let a = 0; a < 3; a += 1) stars.position[3 * at + a] = decodeCoord(plane(a, at), center[a], half); stars.place[4 * at] = LARGEST.x[0] + (plane(3, at) / 65535) * spanX; stars.place[4 * at + 1] = LARGEST.y[0] + (plane(4, at) / 65535) * spanY; stars.place[4 * at + 2] = LARGEST.x[0] + (plane(5, at) / 65535) * spanX; stars.place[4 * at + 3] = LARGEST.y[0] + (plane(6, at) / 65535) * spanY;
        const bV = bVOf(k); stars.colour.set(bV === null ? colourOfX(stars.place[4 * at]) : bytesOf(colours.colourOfBV(bV)), 4 * at); const e = decodeRelErr(b[meta.bits + 14 * N + at]); stars.low[2 * at] = e === null ? 1 : 1 / (1 + e); stars.low[2 * at + 1] = e === null ? 0 : 1; stars.sky.set([decodeLinear(encodeLinear(stars.place[4 * at + 1], BYTE.absG), BYTE.absG), k, 1], 3 * at); at += 1; } if (at - from !== kept) throw new Error('the stars of the diagram do not match their cubes'); bit += Math.ceil(count / 8); }
      const often = new Uint32Array(65536); for (let i = 0; i < N; i += 1) often[plane(4, i)] += 1; const heights = new Float32Array(N); for (let q = 0, i = 0; q < 65536; q += 1) { heights.fill(LARGEST.y[0] + (q / 65535) * spanY, i, i + often[q]); i += often[q]; }
      return { meta, stars, map: new Uint16Array(map), heights };
    })().finally(() => turns?.end()); data.catch(() => { data = null; }); return data;
  };
}

/** The depths that are on, in words. */
export function depthsSaid(on) { const last = on.lastIndexOf(true); if (last < 0) return 'No depth is on'; return on.slice(0, last + 1).every(Boolean) ? `Within ${TIERS_PC[last]} pc` : on.map((v, i) => (v ? `${i ? TIERS_PC[i - 1] : 0} to ${TIERS_PC[i]} pc` : null)).filter(Boolean).join(' and '); }

/** How rare the stars of a figure are: { stars (on the diagram), median (their M_G), rare: how many are more luminous than 999 of 1,000 stars within 100 pc, limit (that M_G) }. */
export function rarityOf(heights, sorted) { const own = [...heights].sort((a, b) => a - b); const limit = sorted[Math.floor(sorted.length / 1000)]; return { stars: own.length, median: own.length ? (own[(own.length - 1) >> 1] + own[own.length >> 1]) / 2 : null, rare: own.filter((v) => v < limit).length, limit }; }

/**
 * app: { load() -> data, r, sun: { bpRp, absG, colour, source, .. }, relation (points of BP-RP and temperature), colours, on() -> tiers, size() -> { width, height, narrow }, view(), figures() -> constellation-mode or null, chosen() -> the chosen star or null,
 * choose(k), chooseFigure(i), hold(), dissolve(), reduced(), dirty(), boxes(), say(text), away() (what else is open is closed), entered(), left(), skyRemoved (?dust=0),
 * sky (COS-V2-17b): { eye() -> where the camera is (pc), sunG() -> the magnitude the Sun is drawn with or null, absG(k) -> the M_G star k is drawn with, shows(k) -> its depth is on } }.
 */
export async function createHrMode(app) {
  const data = await app.load(); const { r } = app; const { meta, stars, heights } = data; const turns = createTurns(); let drawing;
  try { await turns.pause(true); drawing = await createDiagramStars({ stage: r.stage, stars, map: data.map, colourAt: (x) => app.colours.colourOf(Math.min(6.5, Math.max(-0.59, x))), turns }); await drawing.prepare(turns); await turns.pause(true); } finally { turns.end(); } document.head.append(el('style', {}, CSS));
  const byK = new Map(meta.computed.map((c) => [c[0], c]));
  const way = createWay(); let on = false; let frame = firstFrame(); let rect = null; let removed = app.skyRemoved ? 1 : 0; let removedTo = removed; let last = 0; let exposure = 1; let singles = []; let chosenPlace = null; let leaving = null; let names = new Map(); let jump = null;
  // ---- The elements.
  const live = el('p', { class: 'cv2-hr-lead', role: 'status' }, `${EQUAL_LABEL}.`); const shown = el('p'); const starBox = el('p', { class: 'cv2-hr-star', hidden: '' }); const figureBox = el('div', { hidden: '' }); const fainter = el('p'); const rest = el('div'); const more = el('details', {}, el('summary', {}, 'More'), rest); more.addEventListener('toggle', () => layout());
  const card = el('section', { id: 'cv2Hr', 'aria-label': 'Diagram of colour and brightness', hidden: '' }, el('h2', {}, 'Colour and brightness'), live, starBox, figureBox, shown, fainter, more);
  const slider = el('input', { type: 'range', min: '0', max: '1000', step: '1', value: '0', 'aria-label': 'From the sky to the diagram' }); const back = button('Back to the sky', () => go(0)); const there = button('To the diagram', () => go(1)); const stopButton = button('Stop', () => stop()); const measured = button('As measured', () => dust(0), { 'aria-pressed': 'true' }); const without = button('Dust removed', () => dust(1), { 'aria-pressed': 'false' }); const whole = button('Whole diagram', () => { move(first()); });
  const bar = el('nav', { id: 'cv2HrBar', 'aria-label': 'Sky and diagram', hidden: '' }, el('label', {}, el('span', {}, 'Sky'), slider, el('span', {}, 'diagram')), el('div', {}, back, there, stopButton, el('span', { class: 'cv2-hr-dust', role: 'group', 'aria-label': 'Interstellar dust' }, measured, without), whole)); document.body.append(card, bar);
  slider.addEventListener('input', () => { if (!on) return; jump = null; way.set(Number(slider.value) / 1000); apply(); app.dirty(); if (way.t === 0) leave(); });

  // ---- Where the stars are.
  const indexOf = (k) => { let a = 0; let b = stars.count - 1; while (a <= b) { const m = (a + b) >> 1; if (stars.k[m] === k) return m; if (stars.k[m] < k) a = m + 1; else b = m - 1; } return -1; };
  const placeAt = (i) => [0, 1, 2, 3].map((a) => stars.place[4 * i + a]); const positionAt = (i) => [0, 1, 2].map((a) => stars.position[3 * i + a]); const figurePlace = (i) => { const f = meta.figures[i]; return f.length < 3 ? null : [f[1], f[2], f[3] ?? f[1], f[4] ?? f[2]]; };
  /** The chosen star: { position, place, alone, kind, dustKnown } or { why }. c: main.js chosenStar; c.values: { g, bpRp, distance (star-raw.js distanceOf), ag }. */
  function placeOfChosen(c) {
    if (c.i !== undefined) { const p = figurePlace(c.i); const f = app.figures()?.placeOf(c.i); return p ? { position: f?.at ?? app.figures().starAt(c.i), place: p, alone: true, kind: meta.figures[c.i][0], dustKnown: meta.figures[c.i].length > 3 } : { why: whyNot(meta.figures[c.i][0]) }; }
    const i = indexOf(c.k); if (i >= 0) return { position: positionAt(i), place: placeAt(i), alone: false, kind: byK.has(c.k) ? KIND.computed : KIND.measured, dustKnown: true }; const m = byK.get(c.k); if (m) return { position: c.position, place: m.slice(2), alone: true, kind: KIND.computed, dustKnown: true };
    const v = c.values; const s = standsAt({ g: v.g, bpRp: v.bpRp, absG: v.g === null || !v.distance ? null : absGOf(v.g, v.distance.dist50) }); if (s.x === null) return { why: whyNot(s.kind) }; const ag = v.ag ?? 0; return { position: c.position, place: [s.x, s.y, intrinsicOf(s.x, ag, s.y).x0, s.y - ag], alone: true, kind: s.kind, dustKnown: v.ag !== null };
  }
  // ---- COS-V2-17b: the light a star has in the picture of the sky, where its way begins: [M_G it is drawn with, its number for the dust of the camera's line or -1, 1 when it is drawn].
  const eyeDistance = (p) => Math.max(1e-9, Math.hypot(...p.map((v, i) => v - app.sky.eye()[i]))); const asFromSun = (g, position) => [g + 5 - 5 * Math.log10(eyeDistance(position)), -1, 1]; // a point of the background: as bright as seen from the Sun, wherever the camera is
  function skyOfSun() { const g = app.sky.sunG(); return g === null ? [app.sun.absG, -1, 0] : asFromSun(g, [0, 0, 0]); }
  /** The stars of the 100 pc set: the M_G of their record, a step of 0.1; where it is not here yet, the same step of the exact one. */
  function skyOfAll() { const y = app.skyRemoved ? 3 : 1; drawing.setSky((i) => { const v = stars.place[4 * i + y]; const own = app.sky.absG(stars.k[i]); return own !== null && Math.abs(own - v) < 0.12 ? own : decodeLinear(encodeLinear(v, BYTE.absG), BYTE.absG); }); }
  function skyOfFigure(s, f, position) { const v = f.skyAbsG(s); if (v !== null) return [v, -1, 1]; const { k } = s.star; const m = k === null ? null : app.sky.absG(k); return m !== null && app.sky.shows(k) ? [m, k, 1] : asFromSun(s.star.g, position); }
  /** The chosen star, not in the figure: in its depth, or a point of the background (at infinity) when that depth is off or it is in none. */
  function skyOfChosen(c, position) { if (c.i === undefined && app.sky.shows(c.k)) { const m = app.sky.absG(c.k); if (m !== null) return { position, sky: [m, c.k, 1] }; } const { g } = c.values ?? app.figures().valuesOf(c.i); const p = c.dir ? c.dir.map((v, i) => v * 1000 + app.sky.eye()[i]) : position; return { position: p, sky: g === null ? [99, -1, 0] : asFromSun(g, p) }; }
  const whyNot = (kind) => ({ [KIND.noColour]: 'no BP−RP colour of it is in the data, nor one that can be converted', [KIND.tooBright]: 'it is too bright for Gaia’s colour, and no other of its colours can be converted', [KIND.noMagnitude]: 'its brightness is not in the data', [KIND.offFrame]: 'its measured colour is beyond the largest frame' })[kind];
  /** The single stars that fly beside those of the 100 pc set: the Sun, the chosen one, the figure. */
  function gather() {
    const list = [{ key: 'sun', position: [0, 0, 0], place: [app.sun.bpRp, app.sun.absG, app.sun.bpRp, app.sun.absG], colour: app.sun.colour, low: 1, known: true, alone: true, sky: skyOfSun() }]; const f = app.figures(); const fig = f?.on ?? null; figure = null; const c = app.chosen(); chosenPlace = c ? placeOfChosen(c) : null;
    if (fig) { figure = { fig, points: new Map(), missing: [], unknown: 0 }; for (const s of fig.stars) { const p = figurePlace(s.i); if (p && meta.figures[s.i].length < 5) figure.unknown += 1; if (!p) { figure.missing.push(s); continue; } const i = s.star.k === null ? -1 : indexOf(s.star.k); figure.points.set(s, { position: i >= 0 ? positionAt(i) : s.at, place: i >= 0 ? placeAt(i) : p }); const e = s.star.e / s.star.plx; const drawn = f.drawnColour(s); list.push({ key: `f${s.i}`, ...figure.points.get(s), colour: drawn ?? app.colours.colourOf(p[0]), low: 1 / (1 + e), known: true, alone: i < 0, figure: true, sky: skyOfFigure(s, f, figure.points.get(s).position) }); } }
    if (chosenPlace?.place && chosenPlace.alone && !(fig && fig.stars.some((s) => s.i === c.i || (c.k !== undefined && s.star.k === c.k)))) { Object.assign(chosenPlace, skyOfChosen(c, chosenPlace.position)); list.push({ key: 'chosen', position: chosenPlace.position, sky: chosenPlace.sky, place: chosenPlace.place, colour: app.colours.colourOf(Math.min(5, Math.max(-0.4, chosenPlace.place[0]))), low: 1, known: true, alone: true }); }
    singles = list; drawing.setExtra(list); words();
  }
  let figure = null;
  const counts = () => sumCounts(meta.depths.filter((_, i) => app.on()[i])); const first = () => firstFrame(figure ? [...figure.points.values()].map((p) => p.place[1]) : []);

  // ---- The words, all from the data.
  function words() {
    const tiers = app.on(); const c = counts(); const w = countWords(c); shown.textContent = `${depthsSaid(tiers)}: ${w.shown}`;
    const v = meta.fainter.find((x) => x.pc === 25); const have = v.stars - v.noMagnitude; fainter.textContent = `Within 25 pc, ${n(v.fainter)} of ${n(have)} stars (${((100 * v.fainter) / have).toFixed(0)} %) are fainter than the Sun. Some of the faintest are missing even there, so the real share is a little higher; farther out more are missing, so we give none.`;
    const p = (text, note = true) => el('p', note ? { class: 'cv2-hr-note' } : {}, text); const far = tiers[1] || tiers[2]; const { outside } = c; const isFirst = frame.y[0] === HOME.y[0] && frame.y[1] === HOME.y[1] && frame.x[0] === HOME.x[0] && frame.x[1] === HOME.x[1];
    rest.replaceChildren(p(w.missing, false), ...(w.unsure ? [p(w.unsure, false)] : []), ...(outside && isFirst ? [p(w.outside, false)] : []), ...(far ? [p(`Beyond 100 pc the stars are not drawn one by one: their number in each small box is counted from all ${n(sumCounts(meta.depths.filter((_, i) => i > 0 && tiers[i])).shown)} of them and drawn with the same light. They appear at the end; only those within 100 pc fly.`)] : []),
      p('Which stars: those whose parallax is at least 5 times its error and whose distance is not doubtful. Faint stars far away do not pass, so the lower part thins out with distance: that is the selection, not the sky.'), p('As measured: with the dust between us and each star, as in the sky seen from the Sun. Dust removed: with our dust map (Edenhofer et al. 2024) taken away; it moves the stars up and to the left.'),
      p('Diamonds: a computed colour. For stars too bright for Gaia, or missing from it, BP−RP is worked out from the V−I of Hipparcos with the relation of the Gaia DR4 documentation.'), p(`Our table of star colours goes from BP−RP ${minus(String(COLOUR_RULE.bpRp[0]))} to ${COLOUR_RULE.bpRp[1]}. Stars bluer or redder than it are drawn with the colour of its end; their place is measured.`), p('The dashed regions are conventions: they give names to parts of the diagram, they do not classify stars. The temperatures on top are approximate, for ordinary stars.'), p(`The Sun: BP−RP ${app.sun.bpRp} ± ${app.sun.bpRpError ?? 0.018}, M_G ${app.sun.absG} ± ${app.sun.absGError ?? 0.006} (${app.sun.words}).`));
    const ch = app.chosen(); starBox.hidden = !ch; if (ch) { const q = chosenPlace; if (!q?.place) starBox.textContent = `${ch.name} is not on the diagram: ${q?.why}.`; else { const [x, y] = removedTo ? [q.place[2], q.place[3]] : q.place; const h = interval(ch); starBox.textContent = `${ch.name}: BP−RP ${minus(x.toFixed(2))}${q.kind === KIND.computed ? ' (computed)' : ''}, M_G ${minus(y.toFixed(2))}.${h ? ` Its distance puts it ${h.bright === null ? `at M_G ${minus(h.faint.toFixed(2))} or brighter` : h.faint - h.bright < 0.01 ? 'there within 0.01 mag' : `between ${minus(h.bright.toFixed(2))} and ${minus(h.faint.toFixed(2))} (68 %)`}.` : ''} The error of its colour is not in our data.${removedTo && !q.dustKnown ? ' Its dust is not known here: it stays where it was measured.' : ''}`; } }
    figureBox.hidden = !figure; if (figure) { const q = rarityOf([...figure.points.values()].map((x) => x.place[1]), heights); const most = q.rare > q.stars / 2; figureBox.replaceChildren(el('p', { class: 'cv2-hr-lead' }, `${figure.fig.name}: ${q.rare} of its ${q.stars} stars here are more luminous than 999 of 1,000 stars within 100 pc${most ? ': it is made mostly of rare, very luminous stars, seen from far away' : ''}.`), el('p', {}, `${removedTo && figure.unknown ? `The dust before ${figure.unknown} of them is not known here: they stay where they were measured. ` : ''}Half of them are brighter than M_G ${minus(q.median.toFixed(1))}; the Sun has ${app.sun.absG.toFixed(1)}. Those farther than the depths shown are added here and are not in the counts below.${figure.missing.length ? ` Not here: ${figure.missing.map((s) => `${s.name} (${whyNot(meta.figures[s.i][0])})`).join('; ')}.` : ''}`)); }
    measured.setAttribute('aria-pressed', String(!removedTo)); without.setAttribute('aria-pressed', String(Boolean(removedTo)));
  }
  /** The heights of the chosen star at the ends of its distance; without the dust when that is what is shown. */
  function interval(c) { const v = c.values ?? (c.i !== undefined ? app.figures().valuesOf(c.i) : null); if (!v) return null; const h = heightInterval(v.g, v.distance); if (!h) return null; const down = chosenPlace?.place ? (chosenPlace.place[1] - chosenPlace.place[3]) * removedTo : 0; return { faint: h.faint - down, bright: h.bright === null ? null : h.bright - down }; }

  // ---- The picture.
  function layout() {
    if (!on) return; const { width: w, height: h, narrow } = app.size(); if (narrow !== (fainter.parentNode === more)) (narrow ? more : card).insertBefore(fainter, narrow ? rest : more); const b = bar.getBoundingClientRect(); const below = !narrow && b.left < 392; card.style.maxHeight = below ? `${Math.max(120, Math.floor(b.top - 124 - 12))}px` : ''; /* the bar is beside the card, or under it */ const c = card.getBoundingClientRect(); const turned = narrow && h <= 500; const roomy = w >= 900;
    const left = roomy ? c.right + 90 : turned ? c.right + 54 : 48; const top = roomy ? 150 : turned ? 92 : c.bottom + 52; const right = roomy ? w - 60 : w - 16; const bottom = Math.min(h - 40, b.top - (narrow ? 42 : 56)); rect = { left, top, width: Math.max(120, right - left), height: Math.max(90, bottom - top) }; apply(); app.boxes(); app.dirty();
  }
  let rowNow = '';
  function apply() {
    if (!rect) return; const { width: w, height: h } = app.size(); const { t } = way; const look = wayLook(t); const c = counts(); const pxPerBox = ((rect.width / (frame.x[1] - frame.x[0])) * (LARGEST.x[1] - LARGEST.x[0]) / MAP.w) * ((rect.height / (frame.y[1] - frame.y[0])) * (LARGEST.y[1] - LARGEST.y[0]) / MAP.h);
    drawing.set({ t, frame, ndc: [(2 * rect.left) / w - 1, 1 - (2 * rect.top) / h, (2 * rect.width) / w, (2 * rect.height) / h], removed: ease(removed), skyRemoved: app.skyRemoved ? 1 : 0, equal: equalFlux(c.shown, frame, exposure), on: app.on(), pxPerBox }); r.setSkyLeft(t <= 0 ? 1 : look.field, t <= 0 ? 1 : 1 - look.hand); app.figures()?.lift(t <= 0 ? 0 : 1 - look.field);
    if (document.activeElement !== slider || way.moving) slider.value = String(Math.round(1000 * t)); slider.setAttribute('aria-valuetext', t <= 0 ? 'the sky' : t >= 1 ? 'the diagram' : `${Math.round(100 * t)} % of the way to the diagram`); stopButton.hidden = !way.moving; there.hidden = way.moving || t >= 1; back.hidden = way.moving; const f = first(); const same = ['x', 'y'].every((k) => [0, 1].every((i) => Math.abs(f[k][i] - frame[k][i]) < 1e-9)); whole.hidden = t < 1 || same; const row = [stopButton, there, back, whole].map((b) => Number(b.hidden)).join(''); if (row !== rowNow) { rowNow = row; layout(); } // the bar may be a line higher or lower
  }
  /** Frame by frame, as long as it is on; returns whether something moved. */
  function step(now, seconds) {
    if (!on) return false; let busy = false; if (removed !== removedTo) { removed = app.reduced() ? removedTo : removedTo > removed ? Math.min(1, removed + Math.min(0.05, seconds) / 1.4) : Math.max(0, removed - Math.min(0.05, seconds) / 1.4); busy = true; }
    const { moving } = way; if (way.frame(now)) busy = true; if (busy || last !== way.t) { last = way.t; apply(); } if (moving && !way.moving && way.t === 0) leave(); else if (moving && !way.moving) app.dirty(); return busy;
  }
  async function enter() { if (on) return; app.entered(); exposure = r.post.state.exposure; r.post.hold(exposure); on = true; document.body.classList.add('cv2-hr'); card.hidden = false; bar.hidden = false; more.open = false; skyOfAll(); gather(); frame = first(); names = new Map(); words(); layout(); apply(); }
  /** Back in the sky: everything as it was before. */
  function leave() { if (!on) return; way.set(0); apply(); on = false; removed = removedTo; r.setSkyLeft(1, 1); app.figures()?.lift(0); card.hidden = true; bar.hidden = true; document.body.classList.remove('cv2-hr'); app.boxes(); app.left(); const l = leaving; leaving = null; l?.(); }
  async function go(to) {
    if (to > 0) await enter(); else if (!on) return; if (app.reduced()) { const mine = {}; jump = mine; app.hold(); way.set(to); apply(); if (to === 0) leave(); await app.dissolve(); if (jump === mine) jump = null; app.dirty(); return; }
    way.to(to); apply(); app.dirty(); stopButton.focus?.({ preventScroll: true });
  }
  function stop() { if (!way.moving) return; way.stop(); apply(); there.focus({ preventScroll: true }); app.dirty(); if (way.t === 0) leave(); }
  function dust(v) { removedTo = v; words(); app.dirty(); }

  // ---- Over the picture: annotations, never light.
  const screenOf = (position, place, drawn = true) => drawing.at(position, place, { ...app.size(), skyRemoved: app.skyRemoved ? 1 : 0, drawn });
  function draw(ctx, { labels, obstacles, corners }) {
    const { width, height, narrow } = app.size(); const look = wayLook(way.t); const a = look.axes; const div = (cls, text, x, y, style = {}) => { const e = el('div', { class: cls }, text); Object.assign(e.style, { left: `${x}px`, top: `${y}px`, ...style }); labels.push(e); return e; }; ctx.save(); const to = (x, y) => toScreen(x, y, frame, rect); const { left: L, top: T, width: W, height: H } = rect; const inRect = (p) => p.x >= L - 0.5 && p.x <= L + W + 0.5 && p.y >= T - 0.5 && p.y <= T + H + 0.5;
    const names2 = a > 0.5 ? [{ x: 0, y: 0, w: width, h: T - 2 }, { x: 0, y: 0, w: L - 2, h: height }] : []; // where no name of a star may go
    if (a > 0.004) {
      const o = a.toFixed(3); ctx.strokeStyle = `rgba(${INK}, ${0.5 * a})`; ctx.lineWidth = 1; ctx.strokeRect(L + 0.5, T + 0.5, W, H); ctx.beginPath(); for (const { value, text } of axisTicks(frame.x, Math.max(3, Math.round(W / 90)))) { const { x } = to(value, 0); ctx.moveTo(x, T + H); ctx.lineTo(x, T + H + 5); div('cv2-hr-tick', text, x, T + H + 7, { transform: 'translateX(-50%)', opacity: o }); } for (const { value, text } of axisTicks(frame.y, Math.max(3, Math.round(H / 60)))) { const { y } = to(0, value); ctx.moveTo(L - 5, y); ctx.lineTo(L, y); div('cv2-hr-tick', text, L - 9, y, { transform: 'translate(-100%, -50%)', opacity: o }); }
      let free = -1e9; for (const K of TEMPERATURES.slice().reverse()) { const x = colourAtTemperature(app.relation, K); if (x === null) continue; const p = to(x, 0); if (p.x < L || p.x > L + W || p.x < free) continue; free = p.x + (narrow ? 50 : 62); ctx.moveTo(p.x, T - 5); ctx.lineTo(p.x, T); div('cv2-hr-tick', `≈ ${n(K)} K`, p.x, T - 22, { transform: 'translateX(-50%)', opacity: o }); } ctx.stroke();
      div('cv2-hr-axis', narrow ? 'Colour BP−RP, blue to red' : 'Colour BP−RP (mag): blue on the left, red on the right', L + W / 2, T + H + 23, { transform: 'translateX(-50%)', opacity: o }); if (!narrow) div('cv2-hr-axis', 'Absolute magnitude M_G: luminous stars at the top', L - 48, T + H / 2, { transform: 'translate(-50%, -50%) rotate(-90deg)', opacity: o }); if (!narrow) div('cv2-hr-tick', 'approximate temperature of an ordinary star', L + W, T - 40, { transform: 'translateX(-100%)', opacity: o });
      ctx.beginPath(); ctx.rect(L, T, W, H); ctx.clip(); ctx.setLineDash([5, 6]); ctx.strokeStyle = `rgba(${INK}, ${0.55 * a})`; for (const part of PARTS) { const p = part.loop.map(([x, y]) => to(x, y)); ctx.beginPath(); p.forEach((v, i) => { const b = p[(i + 1) % p.length]; const m = [(v.x + b.x) / 2, (v.y + b.y) / 2]; if (i === 0) { const z = p[p.length - 1]; ctx.moveTo((z.x + v.x) / 2, (z.y + v.y) / 2); } ctx.quadraticCurveTo(v.x, v.y, ...m); }); ctx.stroke(); const q = to(...part.at); if (!inRect(q)) continue; ctx.font = 'italic 13px Inter, system-ui, sans-serif'; const w = ctx.measureText(part.text).width / 2 + 14; q.x = Math.min(L + W - w, Math.max(L + w, q.x)); names2.push({ x: q.x - w, y: q.y - 12, w: 2 * w, h: 24 }); div('cv2-hr-part', part.text, q.x, q.y, { opacity: o }); } ctx.setLineDash([]);
      ctx.strokeStyle = `rgba(${INK}, ${0.7 * a})`; ctx.beginPath(); const s = 3.5; for (const [, tier, x, y, x0, y0] of meta.computed) { if (!app.on()[tier]) continue; const u = ease(removed); const p = to(x + (x0 - x) * u, y + (y0 - y) * u); if (!inRect(p)) continue; ctx.moveTo(p.x, p.y - s); ctx.lineTo(p.x + s, p.y); ctx.lineTo(p.x, p.y + s); ctx.lineTo(p.x - s, p.y); ctx.closePath(); } ctx.stroke(); ctx.restore(); ctx.save();
    }
    drawn = { figure: [], names: [], sun: null, chosen: null };
    if (figure) { // the lines go with the stars; the names at the end, and the first ones on the way
      const at = new Map([...figure.points].map(([s, p]) => [s, screenOf(p.position, p.place)]).filter(([, p]) => p)); ctx.setLineDash([11, 6]); ctx.lineWidth = 1.5; ctx.strokeStyle = `rgba(${INK}, ${0.85 - 0.35 * a})`; ctx.beginPath(); for (const [i, j] of figure.fig.edges) { const [p, q] = [at.get(figure.fig.stars[i]), at.get(figure.fig.stars[j])]; if (!p || !q) continue; const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < 15 || d > 6 * width) continue; const [dx, dy] = [((q.x - p.x) / d) * 7, ((q.y - p.y) / d) * 7]; ctx.moveTo(p.x + dx, p.y + dy); ctx.lineTo(q.x - dx, q.y - dy); } ctx.stroke(); ctx.setLineDash([]); ctx.strokeStyle = `rgba(${INK}, 0.9)`; ctx.lineWidth = 1.2; ctx.beginPath(); for (const p of at.values()) { ctx.moveTo(p.x + 6, p.y); ctx.arc(p.x, p.y, 6, 0, 2 * Math.PI); } ctx.stroke();
      ctx.font = '12px Inter, system-ui, sans-serif'; const points = [...at].map(([s, p]) => ({ s, ...p })); const items = labelOrder(figure.fig).filter((s) => at.has(s)).map((s) => ({ key: s, ...at.get(s), w: Math.ceil(ctx.measureText(s.name).width * 1.04) + 16, h: 20 })); const placed = placeNames({ items, points, obstacles: [...obstacles, ...names2], width, height, before: names }); names = new Map(placed.map((p) => [p.key, p.side])); for (const p of placed) { const e = el('div', { class: 'cv2-ring-label' }, el('b', {}, p.key.name)); Object.assign(e.style, { left: `${p.box.x}px`, top: `${p.box.y}px`, width: `${p.box.w}px` }); labels.push(e); drawn.names.push(p.key.name); } drawn.figure = points.map((p) => ({ name: p.s.name, x: p.x, y: p.y }));
    }
    const sun = screenOf([0, 0, 0], singles[0].place, singles[0].sky[2] === 1); const mark = (p, colour, text, below) => { if (!p || p.shown < 0.004 || p.x < -14 || p.x > width + 14) return; if (a > 0.99 && !inRect(p)) return; ctx.globalAlpha = p.shown; corners(ctx, p.x, p.y, colour); ctx.globalAlpha = 1; const e = el('div', { class: 'cv2-sun-label' }, text); Object.assign(e.style, { left: `${Math.max(4, Math.round(p.x + 18))}px`, top: `${Math.round(p.y + (below ? 8 : -10))}px`, opacity: p.shown.toFixed(3) }); labels.push(e); };
    mark(sun, 'rgba(255, 244, 224, 0.9)', 'Sun', true); drawn.sun = sun; const c = app.chosen(); if (c && chosenPlace?.place) { const p = screenOf(chosenPlace.position, chosenPlace.place); const h = a > 0.004 ? interval(c) : null; if (h && p && inRect(p)) { const y0 = Math.max(T, h.bright === null ? T : to(0, h.bright).y); const y1 = Math.min(T + H, to(0, h.faint).y); ctx.strokeStyle = `rgba(${AMBER}, ${0.95 * a})`; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(p.x, y0); ctx.lineTo(p.x, y1); for (const y of [...(h.bright === null ? [] : [y0]), y1]) { ctx.moveTo(p.x - 4, y); ctx.lineTo(p.x + 4, y); } ctx.stroke(); } if (!drawn.names.includes(c.name)) mark(p, `rgba(${INK}, 0.95)`, c.name, false); else if (p) corners(ctx, p.x, p.y, `rgba(${INK}, 0.95)`); drawn.chosen = p; }
    ctx.restore();
  }
  let drawn = { figure: [], names: [], sun: null, chosen: null };

  // ---- The hand: a drag moves the diagram, the wheel or two fingers bring it nearer, a click chooses the nearest star.
  const down = new Map(); let gone = false; let two = null; const holds = (e) => rect && e.clientX >= rect.left && e.clientX <= rect.left + rect.width && e.clientY >= rect.top && e.clientY <= rect.top + rect.height; const move = (f) => { frame = f; names = new Map(); words(); apply(); app.dirty(); };
  const pinch = () => { const [p, q] = [...down.values()]; return { d: Math.max(20, Math.hypot(p.x - q.x, p.y - q.y)), x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }; };
  function pointer(e) {
    if (e.type === 'wheel') { if (way.moving) stop(); else if (way.t >= 1 && holds(e)) move(closerFrame(frame, Math.exp(e.deltaY * 0.0012), e.clientX, e.clientY, rect)); return; }
    if (e.type === 'pointerdown') { down.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY }); if (down.size === 1) gone = false; two = down.size === 2 ? pinch() : null; return; }
    const p = down.get(e.pointerId); if (!p) return;
    if (e.type === 'pointermove') { const [dx, dy] = [e.clientX - p.x, e.clientY - p.y]; if (!gone && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) < 4) return; gone = true; p.x = e.clientX; p.y = e.clientY; if (way.moving) { stop(); return; } if (way.t < 1) return; if (two && down.size === 2) { const q = pinch(); move(closerFrame(movedFrame(frame, q.x - two.x, q.y - two.y, rect), two.d / q.d, q.x, q.y, rect)); two = q; } else if (down.size === 1) move(movedFrame(frame, dx, dy, rect)); return; }
    down.delete(e.pointerId); two = null; if (e.type === 'pointerup' && !gone && way.t >= 1) pick(e.clientX, e.clientY);
  }
  /** The star nearest to a place of the screen, within 12 px: { i } of a constellation, { k } of the 100 pc set, or null. */
  function nearest(px, py, reach = 12) {
    let best = reach * reach; let hit = null; if (figure) for (const [s, p] of figure.points) { const q = screenOf(p.position, p.place); const d = q ? (q.x - px) ** 2 + (q.y - py) ** 2 : 1e9; if (d <= best) { best = d; hit = { i: s.i }; } } if (hit || !app.on()[0]) return hit;
    const u = ease(removed); const sx = rect.width / (frame.x[1] - frame.x[0]); const sy = rect.height / (frame.y[1] - frame.y[0]); const at = toData(px, py, frame, rect); for (let i = 0; i < stars.count; i += 1) { const q = 4 * i; const dx = (stars.place[q] + (stars.place[q + 2] - stars.place[q]) * u - at.bpRp) * sx; if (dx > reach || dx < -reach) continue; const dy = (stars.place[q + 1] + (stars.place[q + 3] - stars.place[q + 1]) * u - at.absG) * sy; const d = dx * dx + dy * dy; if (d < best) { best = d; hit = { k: stars.k[i] }; } } return hit;
  }
  const pick = (x, y) => { const h = nearest(x, y); if (!h) return null; return h.i !== undefined ? app.chooseFigure(h.i) : app.choose(h.k); };
  return {
    get on() { return on; }, get t() { return way.t; }, get moving() { return on && (way.moving || removed !== removedTo); }, get flying() { return on && way.moving; }, go, stop, draw, frame: step, pointer, pick, nearest, dust,
    /** Esc: stops the flight; at rest, back to the sky. */
    escape() { if (way.moving) stop(); else go(0); },
    /** What the page does next needs the sky: there at once. */
    leave, changed() { if (!on) return; gather(); layout(); apply(); }, resized() { if (!on) return; names = new Map(); layout(); apply(); },
    /** A still picture of the moment t, for a capture (nothing moves). */
    async still(t, { dustRemoved = false } = {}) { removedTo = dustRemoved ? 1 : 0; removed = removedTo; await enter(); words(); way.set(t); layout(); apply(); },
    zoom(factor, x = rect.left + rect.width / 2, y = rect.top + rect.height / 2) { move(closerFrame(frame, factor, x, y, rect)); }, show(f) { move(keptFrame(f)); },
    state: () => ({ on, t: way.t, target: way.target, removed, frame, rect, exposure, counts: counts(), drawn, words: [...card.querySelectorAll('p')].map((x) => x.textContent), equal: equalFlux(counts().shown, frame, exposure), single: singles.length }), data, drawing, screenOf, indexOf, placeAt, positionAt,
  };
}
/** The BP-RP of an ordinary star of temperature K, from the relation the page uses, or null outside it. */
export function colourAtTemperature(points, K) { for (let i = 1; i < points.length; i += 1) { const [x0, t0] = points[i - 1]; const [x1, t1] = points[i]; if ((t0 - K) * (t1 - K) <= 0 && t0 !== t1) { const x = x0 + ((Math.log(K) - Math.log(t0)) / (Math.log(t1) - Math.log(t0))) * (x1 - x0); return Math.abs((relationTeff(points, x) ?? K) / K - 1) < 0.02 ? x : null; } } return null; }
