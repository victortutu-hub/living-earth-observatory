// COS-V2-20: "Light as time" on the page: the clock of the scene, the bar (the words, Skip, Stop, the slider "Now — the oldest year", "Pick a year"), the card with the stars of a year and
// what is drawn over the picture. What is there at each moment is light-time.js; which stars are lit is decided in the engine (lod.js setReach), by their distance alone, each with the
// light it always has. The exposure is that of the finished view, held (app.base). Loaded when it is first opened. NOT DEPLOYED.
import { outlineOf } from './whole-sphere.js';
import { chooseStops, createLightTime, edgeOf, edgeWords, errorWords, followed, markFrames, radiusOfYear, starsOfYear, stillAt, yearDistance } from './light-time.js';
import { lightLeftYear, lyOf, yearWords } from './rings.js';

export const WORDS = Object.freeze({ title: 'Light as time', said: 'The light reaching the Sun today left these stars in this year.', staged: 'Staged: light in time' });
const EDGE = 'rgba(255, 226, 170, 0.55)'; const MOST_ROWS = 12; const CANDIDATES = 120; const SEGMENTS = 360;
const el = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) if (k === 'class') e.className = v; else e.setAttribute(k, v); e.append(...kids); return e; };
const button = (text, go, attrs = {}) => { const b = el('button', { class: 'cv2-pill', type: 'button', ...attrs }, text); b.addEventListener('click', go); return b; };

/**
 * app: { r, now (Date), names() -> promise of the rows of names.js, load(ks) -> promise, base({ still }) -> promise (the camera at the opening view of the depths switched on, everything
 * loaded, its exposure held, under the picture of before), uncover() (that picture goes), maxPc(), place(k), project(p) -> { x, y } | null, size(), reduced(), dirty(), boxes(), say(text),
 * choose(k), whole(on) (the marks of the finished view), camera: { dist(), set(pc) } (how far from the Sun it stands), home() (it goes back to the view of the scene) }.
 */
export function createLightMode(app) {
  const { r, now } = app; let on = false; let turn = 0; let rows = []; let maxPc = 100; let scene = null; let playing = null; let look = stillAt(100, 100); let withStops = true; let stops = []; let year = null; let found = null; let edgeAt = 0; let opener = null;
  let goal = null; let speed = 0; let entering = false; let framed = false; // COS-V2-22: the entrance from the first page plays it; COS-V2-21: the distance the camera goes to for a year; whether a year has moved it

  // ---- The elements.
  const slider = el('input', { type: 'range', min: '0', step: '1', 'aria-label': 'How long ago the light left, in years' }); const oldest = el('span'); const label = el('label', {}, el('span', {}, 'Now'), slider, oldest);
  const field = el('input', { type: 'number', step: '1', inputmode: 'numeric', placeholder: 'Pick a year', 'aria-label': 'Pick a year' }); const form = el('form', { class: 'cv2-light-year', novalidate: '' }, field, el('button', { class: 'cv2-pill', type: 'submit' }, 'Go'));
  const skip = button('Skip', () => finish()); const halt = button('Stop', () => stop()); const again = button('Play again', () => play()); const shut = button('Close', () => leave(), { 'aria-label': 'Close Light as time' });
  const said = el('p', { class: 'cv2-light-said' }, WORDS.said); const bar = el('nav', { id: 'cv2LightBar', 'aria-label': WORDS.title, hidden: '' }, said, el('p', { class: 'cv2-light-staged' }, WORDS.staged), label, el('div', {}, skip, halt, form, again, shut));
  const head = el('h2'); const words = el('p', { role: 'status' }); const list = el('ul', { class: 'cv2-sky-list' }); const note = el('p', { class: 'cv2-figure-note' }); const count = el('summary'); const listBox = el('details', {}, count, list, note); listBox.addEventListener('toggle', () => app.boxes()); const card = el('section', { id: 'cv2LightCard', 'aria-label': 'The stars of a year', hidden: '' }, head, words, listBox); document.body.append(card, bar);

  // ---- The picture.
  function show(next) { look = next; r.setReach(next.R, next.behind); r.setSunKeep(next.sun); said.style.opacity = playing ? next.words.toFixed(3) : '1'; app.dirty(); }
  /** COS-V2-22: a moment of the entrance (the share of the scene): only its words are there, and once they are gone the bar goes, so the labels of the rings find the places they have in the opening view. */
  function at(share) { const next = scene.at(share); show(next); bar.style.opacity = next.words.toFixed(3); if (next.behind > 0 && next.words === 0) { if (!bar.hidden) { bar.hidden = true; app.anew(); } if (share > 0.93 && !marked) { marked = true; app.whole(true); } } }
  let marked = false;
  /** COS-V2-22: the scene for the entrance: no slowings, no names, no controls. False: nobody wants it any more. */
  async function enter({ still = false, wanted = () => true } = {}) { turn += 1; maxPc = app.maxPc(); if (await app.base({ still, wanted }) === false) return false; stops = []; scene = createLightTime({ maxPc, stops }); on = true; entering = true; marked = false; opener = null; year = null; found = null; framed = false; goal = null; speed = 0; app.whole(false); for (const e of [skip, halt, label, form, again, shut, card]) e.hidden = true; bar.hidden = false; at(0); app.anew(); return true; }
  const yearNow = () => now.getUTCFullYear(); const oldestYear = () => lightLeftYear(maxPc, now);
  /** The controls for what is going on: the scene, or the slider and the card. */
  function controls() {
    const run = Boolean(playing); for (const e of [skip, halt]) e.hidden = !run; for (const e of [label, form, again, shut, card]) e.hidden = run; document.body.classList.toggle('cv2-light-playing', run); slider.max = String(yearNow() - oldestYear()); oldest.textContent = yearWords(oldestYear()); field.min = String(oldestYear()); field.max = String(yearNow()); app.boxes();
  }
  /** The card for a year: the stars with a name whose light left then, and how sure the year is. */
  function tellYear(y, beforeEdge = null) {
    year = y; slider.value = String(yearNow() - y); slider.setAttribute('aria-valuetext', yearWords(y)); found = starsOfYear(rows, y, { now, maxPc }); const { stars, nearest } = found; const line = (x, more = '') => { const b = button('', () => { app.choose(x.row.k).catch((e) => app.say(`${x.row.title} could not be opened: ${e.message}.`)); }, { class: 'cv2-figure-item' }); b.append(el('span', {}, x.row.title), el('small', {}, `${more}${errorWords(x.error)}`)); return el('li', {}, b); };
    head.textContent = `Light that left in ${yearWords(y)}`; const past = beforeEdge === null ? '' : `The light of ${yearWords(beforeEdge)} left stars farther than the ${lyOf(maxPc)} light-years shown here: this is the oldest year. `;
    words.textContent = `${past}${stars.length ? '' : nearest ? 'No star with a name: the light of none here left in this year.' : 'No star with a name here.'}`; words.hidden = !words.textContent; count.textContent = stars.length ? `${stars.length} star${stars.length > 1 ? 's' : ''} with a name${stars.length > MOST_ROWS ? `, the brightest ${MOST_ROWS}` : ''}` : 'The nearest in time'; listBox.hidden = !stars.length && !nearest;
    list.replaceChildren(...(stars.length ? stars.slice(0, MOST_ROWS).map((x) => line(x)) : nearest ? [line(nearest, `${yearWords(nearest.year)} `)] : [])); note.textContent = 'The year is the best estimate; ± is half the 68 % interval of the distance, in light-years.'; app.boxes();
    const marked = stars.length ? stars.slice(0, MOST_ROWS) : nearest ? [nearest] : []; const mine = turn; app.load(marked.map((x) => x.row.k)).then(() => { if (mine === turn && on) app.dirty(); }, () => {});
  }
  /** COS-V2-21: the part of the screen the card and the controls leave free. */
  function freePart() {
    const { width, height } = app.size(); const box = (e) => { const b = e?.getBoundingClientRect(); return b && b.width > 0 ? b : null; }; const free = { left: 0, right: width, top: Math.max(0, box(document.getElementById('cv2Top'))?.bottom ?? 0), bottom: box(bar)?.top ?? height }; const c = box(card);
    if (c) { if (c.right < width / 2) { free.left = c.right; if (height <= 500) free.top = 0; } else free.top = Math.max(free.top, c.bottom); } return free;
  }
  /** The camera goes near enough for the sphere of the year; atOnce: a new shape of the screen, or no motion wanted. A year chosen again takes the camera back from the hand. */
  function frameYear({ atOnce = false } = {}) { framed = true; byHand = false; goal = yearDistance(look.radius, { ...app.size(), free: freePart() }); if (atOnce || app.reduced()) { app.camera.set(goal); goal = null; speed = 0; } app.dirty(); }
  /** Goes to a year by hand: exactly the stars whose light left in it or later are lit. */
  function setYear(y, opt) {
    if (!on) return; playing = null; const oldestY = oldestYear(); const to = Math.min(yearNow(), Math.max(oldestY, Math.round(y))); show(stillAt(to <= oldestY ? maxPc : to >= yearNow() ? 0 : radiusOfYear(to, now), maxPc)); controls(); tellYear(to, y < oldestY ? Math.round(y) : null); frameYear(opt); app.whole(look.R === Infinity);
  }
  slider.addEventListener('input', () => setYear(yearNow() - Number(slider.value)));
  form.addEventListener('submit', (e) => { e.preventDefault(); if (field.value.trim() !== '' && Number.isFinite(Number(field.value))) setYear(Number(field.value)); }); field.addEventListener('change', () => { if (field.value.trim() !== '' && Number.isFinite(Number(field.value))) setYear(Number(field.value)); });

  // ---- The scene.
  /** At its end, or where it is stopped: the slider takes over. */
  function rest(R) { const lit = R >= maxPc; playing = null; show(stillAt(R, maxPc)); controls(); tellYear(lit ? oldestYear() : edgeOf(R, now).year); app.whole(lit); if (document.activeElement === document.body) slider.focus({ preventScroll: true }); }
  const finish = () => { if (on) rest(maxPc); };
  function stop() { if (playing) rest(look.radius); }
  /** The scene is made for its own view: after a year has moved the camera, first back there. */
  async function play() {
    if (!on) return; goal = null; speed = 0; if (framed) { framed = false; const mine = turn; await app.base({ still: false }); if (mine !== turn || !on) return; app.uncover(); } run();
  }
  function run() { if (app.reduced()) { finish(); return; } playing = { t: 0 }; year = null; found = null; app.whole(false); show(scene.at(0)); controls(); skip.focus({ preventScroll: true }); }
  function frame(_, seconds) {
    if (on && goal !== null) { const next = followed({ dist: app.camera.dist(), speed }, goal, Math.min(0.05, seconds)); speed = next.speed; if (next.there) goal = null; app.camera.set(next.dist); return true; } if (!on || !playing) return false; playing.t = Math.min(1, playing.t + (1000 * Math.min(0.05, seconds)) / scene.ms); if (playing.t >= 1) finish(); else show(scene.at(playing.t)); return true;
  }
  /** Everything the scene needs, before anything changes on the screen; then the view it is made for. */
  async function prepare(still) {
    maxPc = app.maxPc(); rows = await app.names(); const some = rows.filter((x) => x.iau && x.k !== null && x.g !== null && x.d && x.d[1] < maxPc).sort((a, b) => a.g - b.g).slice(0, CANDIDATES); await app.load(some.map((x) => x.k)); await app.base({ still });
    stops = chooseStops(some, { maxPc, inFrame: (x) => app.project(app.place(x.k)) }); scene = createLightTime({ maxPc, stops: withStops ? stops : [] });
  }
  /** still: a filmed frame: nothing plays. slow: with the slowings at the known stars. */
  async function open({ still = false, slow = true } = {}) {
    turn += 1; const mine = turn; withStops = slow; opener = document.activeElement; await prepare(still); if (mine !== turn) return null; on = true; year = null; found = null; framed = false; goal = null; speed = 0; listBox.open = !app.size().narrow; bar.hidden = false; document.body.classList.add('cv2-light-on'); if (still) { playing = { t: 0, still: true }; show(scene.at(0)); controls(); playing = null; return scene; }
    run(); app.uncover(); return scene;
  }
  /** Closed by the visitor: the camera goes back to the view of the scene, unless the hand has it. */
  function leave() { const back = on && framed && !byHand; close(); if (back) app.home(); }
  let byHand = false;
  function close() { turn += 1; if (!on) return; on = false; entering = false; bar.style.opacity = ''; playing = null; goal = null; speed = 0; r.setReach(Infinity, 1); r.setSunKeep(1); look = stillAt(maxPc, maxPc); card.hidden = true; bar.hidden = true; document.body.classList.remove('cv2-light-on', 'cv2-light-playing'); app.boxes(); app.whole(true); app.dirty(); if (opener?.isConnected) opener.focus?.({ preventScroll: true }); }
  /** Another shape of the screen: another view, so another exposure; the scene goes to its end, a year stays. */
  async function resized() { if (!on) return; if (entering) { await app.base({ still: false }); show(look); app.uncover(); return; } const mine = turn; const y = playing ? null : year; playing = null; await prepare(false); if (mine !== turn) return; listBox.open = !app.size().narrow; if (y === null) { framed = false; finish(); } else setYear(y, { atOnce: true }); app.uncover(); }

  // ---- Over the picture: the edge of the sphere with its year, the names; never light.
  function draw(ctx, { vp, project, position, width, height, obstacles, labels, corners, chosen = null }) {
    const alpha = look.words; const taken = obstacles.slice(); const free = (b) => b.x > 4 && b.y > 4 && b.x + b.w < width - 4 && b.y + b.h < height - 4 && !taken.some((o) => b.x < o.x + o.w + 4 && o.x < b.x + b.w + 4 && b.y < o.y + o.h + 4 && o.y < b.y + b.h + 4);
    const put = (html, box, a, cls = 'cv2-ring-label') => { const e = el('div', { class: cls }, ...html); Object.assign(e.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, opacity: a.toFixed(3) }); labels.push(e); taken.push(box); }; ctx.font = '12px Inter, system-ui, sans-serif'; const wide = (t) => Math.ceil(ctx.measureText(t).width * 1.06) + 16;
    // the names first, beside their stars: a star is named only once it is lit
    const names = []; for (const s of look.stops) if (s.alpha > 0) names.push({ row: s.stop.row, alpha: s.alpha, strong: true }); if (year !== null && found && !playing) for (const x of found.stars.length ? found.stars.slice(0, MOST_ROWS) : found.nearest && found.nearest.row.d[1] <= look.radius ? [found.nearest] : []) names.push({ row: x.row, alpha: 1 });
    // COS-V2-21: four corners, as for a chosen star (which has its own); a ring only ever means that a measurement is missing. The names keep clear of all the corners.
    const at = names.filter((n) => n.row.k !== chosen).map((n) => ({ ...n, ...project(vp, app.place(n.row.k)) })).filter((n) => n.x > -20 && n.x < width + 20 && n.y > -20 && n.y < height + 20); const frames = markFrames(at); for (const f of frames) { corners(ctx, f.x, f.y, `rgba(255, 226, 170, ${0.85 * f.alpha})`, f.half, 0.45 * f.half); taken.push({ x: f.x - f.half + 3, y: f.y - f.half + 3, w: 2 * f.half - 6, h: 2 * f.half - 6 }); }
    const shown = []; for (const n of at) { const { half } = frames.find((f) => Math.max(Math.abs(f.x - n.x), Math.abs(f.y - n.y)) <= f.half); const text = n.strong ? `${n.row.title} · ${yearWords(lightLeftYear(n.row.d[1], now))}` : n.row.title; const w = wide(text); const o = half + 4; const box = [[o, -10], [-o - w, -10], [-w / 2, o], [-w / 2, -o - 20], [o, o], [o, -o - 20], [-o - w, o], [-o - w, -o - 20], [-w / 2, o + 24], [-w / 2, -o - 44]].map(([x, y]) => ({ x: Math.round(n.x + x), y: Math.round(n.y + y), w, h: 20 })).find(free); if (!box) continue; put([text], box, n.alpha); shown.push(text); }
    if (!(alpha > 0) || !(look.radius > 0)) return shown; const ring = outlineOf(position, look.radius, SEGMENTS).map((p) => project(vp, p)); ctx.save(); ctx.globalAlpha = alpha; ctx.strokeStyle = EDGE; ctx.lineWidth = 1.6; ctx.beginPath(); let pen = false; for (const p of ring) { if (!p) { pen = false; continue; } if (pen) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); pen = true; } ctx.stroke(); ctx.restore();
    // the year stands at the point of the edge nearest to the place it had (down and to the right, as in the mockup) where there is room for it
    const e = edgeWords(look.radius, now); const w = wide(`${e.year} · ${e.text}`); const n = ring.length; if (!n) return shown; const middle = project(vp, [0, 0, 0]); const want = 0.62; if (!edgeAt || !ring[edgeAt]) edgeAt = ring.reduce((best, p, i) => { if (!p || !middle) return best; const off = Math.abs(Math.atan2(p.y - middle.y, p.x - middle.x) - want); return off < best[1] ? [i, off] : best; }, [1, Infinity])[0];
    for (let k = 0; k < n; k += 1) { const i = (edgeAt + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 3 + 3 * n) % n; const p = ring[i]; if (!p || k * 1.5 > n) continue; const out = middle && p.x < middle.x ? [-w - 10, 10, -w - 50] : [10, -w - 10, 50]; const box = out.map((x) => ({ x: Math.round(p.x + x), y: Math.round(p.y - 10), w, h: 20 })).find(free); if (!box) continue; put([el('b', {}, e.year), ` · ${e.text}`], box, alpha); break; }
    return shown;
  }
  const state = () => (on ? { playing: playing?.t ?? null, ms: scene.ms, maxPc, year, frames: { goal, free: freePart() }, edge: edgeOf(look.radius, now), look: { ...look, R: look.R === Infinity ? 'all' : look.R, stops: look.stops.map((s) => [s.stop.row.title, s.alpha]) }, stops: stops.map((s) => ({ title: s.row.title, g: s.row.g, pc: s.pc, year: lightLeftYear(s.pc, now), t: scene.whenAt(s.pc), x: s.p.x, y: s.p.y })), stars: found?.stars.map((x) => ({ title: x.row.title, year: x.year, error: x.error })) ?? [], nearest: found?.nearest ? { title: found.nearest.row.title, year: found.nearest.year, error: found.nearest.error } : null, card: card.textContent, bar: bar.textContent } : null);
  return { open, enter, at, anew: app.anew, play, stop, finish, close, leave, frame, /** The hand has taken the camera: it is not pulled back until another year is chosen. */ turned() { byHand = true; goal = null; speed = 0; }, get busy() { return goal !== null; }, draw, setYear, resized, state, get on() { return on; }, get playing() { return Boolean(playing) || entering; }, get whole() { return look.R === Infinity && look.behind === 1; }, get look() { return look; }, /** The picture of the moment t of the scene (0..1), for a filmed frame. */ still(t) { playing = { t, still: true }; show(scene.at(t)); playing = null; bar.hidden = t >= 1; /* the last picture is the opening view and nothing else */ return scene; } };
}
