// COS-V2-19: the sky seen from another star, on the page: the panel, the slider "Earth — star", the look, the list of the brightest, our constellations from there,
// and the bright points of the background that go to their distance meanwhile. The calculations are sky.js (and v1's, through it). Loaded, with its data, when it
// is first opened and never at the start. NOT DEPLOYED.
import { SKY_VIEW, apparentMagnitude, createSkyLook, formatMagnitude } from '../../cosmos/cosmos-sky-view.js';
import { absGAt, figureOf, levelled, placeNames, poseBetween, segmentOnScreen, tiltedOrbit } from './constellations.js';
import { createDataFiles } from './data-files.js';
import { ease } from './opening.js';
import { lyWords } from './rings.js';
import { NAKED_EYE, SKY_DATA_FORMAT, besidePc, besideWords, brightest, constellationAt, cubeBound, eyeWords, EYE_NOTES, figuresFrom, figuresWords, hostError, keepNear, lookOf, placeOn, poseOf, rankFigures, skyWords, toIcrs, tooNear } from './sky.js';

export const ENTRY_MS = SKY_VIEW.entryMs; export const EARTH_MS = 3500; export const LEAVE_MS = 3500; export const SLIDE_MS = 6000; const COME_S = 0.9; const TURN_MS = 700; const INK = '238, 241, 255'; const FAR = 100;
const el = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) if (k === 'class') e.className = v; else e.setAttribute(k, v); e.append(...kids); return e; };
const button = (text, go, attrs = {}) => { const b = el('button', { class: 'cv2-pill', type: 'button', ...attrs }, text); b.addEventListener('click', go); return b; };

/** The data of the sky and of the stars with planets, once: checked against the stars and the points the page has. */
export function createSkyData({ base, read, levelsBuiltAt, points }) {
  let data = null; return () => {
    data ??= createDataFiles({ base, read }).json('sky.json').then((d) => {
      if (d.format !== SKY_DATA_FORMAT) throw new Error(`the data of the sky: format ${d.format}, expected ${SKY_DATA_FORMAT}`); if (d.levelsBuiltAt !== levelsBuiltAt) throw new Error('the data of the sky were made for another set of stars');
      if (points && d.points !== points.absG.length) throw new Error('the data of the sky were made for another background'); return d;
    }); data.catch(() => { data = null; }); return data;
  };
}

/**
 * app: { load() -> data, matrix, points, r, lv (session.js), arrived, putPoints(), free() (no other mode holds points of the background), size(), view(), toView(orbit), fly(flight), stop(), dirty(), say(text), boxes(),
 * figures() -> promise of constellation-mode.js, nameOf(k) -> promise, magnitudeOf(k) -> promise of the published G, starFlight(k, name, from) -> promise, here() -> { orbit, place }, tierOn(), depthPc(), sunAbsG, place(k) }.
 */
export function createSkyMode(app) {
  const { matrix, r, lv } = app; let data = null; let cur = null; let saved = null; let look = null; let turning = null; let turn = 0;
  let want = false; let share = 0; let taken = null; let counts = { placed: 0, stay: 0 }; let far = []; // the points at their distance: [{ p, k, name, at, absG, g }]; far: those left at infinity
  let figs = null; let figuresOn = false; let figuresAt = null; let ranked = null; let figsAt = null; let list = []; let listFor = 0; let listTimer = 0; let names = new Map(); let sunIn = null; let besideNow = [];

  // ---- The elements.
  const title = el('h2'); const eyeText = el('p', { class: 'cv2-eye' }); const words = el('div', { class: 'cv2-figure-main' }); const figuresBox = el('div'); const rows = el('ol', { class: 'cv2-sky-list' }); const listNote = el('p', { class: 'cv2-figure-note' }); const listBox = el('details', {}, el('summary', {}, 'Brightest in this sky'), rows, listNote); const more = el('details', {}, el('summary', {}, 'More'), el('div'));
  const card = el('section', { id: 'cv2Sky', 'aria-label': 'The sky from another star', hidden: '' }, title, eyeText, words, figuresBox, listBox, more); for (const d of [listBox, more]) d.addEventListener('toggle', () => app.boxes());
  const slider = el('input', { type: 'range', min: '0', max: '1000', step: '1', value: '1000', 'aria-label': 'From Earth to the star' }); const end = el('span'); const label = el('label', {}, el('span', {}, 'Earth'), slider, end);
  const lines = button('Show our constellations from here', () => showFigures(!figuresOn), { 'aria-pressed': 'false' }); const eyeButton = button('As the eye sees it', () => setEye(!eyeOn), { 'aria-pressed': 'true' }); const toSun = button('Look toward the Sun', () => turnTo(app.view().position.map((v) => -v)));
  const bar = el('nav', { id: 'cv2SkyBar', 'aria-label': 'The sky from another star', hidden: '' }, label, el('div', {}, eyeButton, lines, toSun, button('Back', () => back(), { 'aria-label': 'Back to the view before' }))); document.body.append(card, bar);

  // COS-V2-21: on a narrow screen shorter words, so the buttons stand in one row (from Earth) or in two of two; the whole words stay for a screen reader
  function sayLines() { const { narrow } = app.size(); const words = figuresOn ? 'Hide the constellations' : 'Show our constellations from here'; lines.textContent = narrow ? 'Constellations' : words; lines.setAttribute('aria-label', words); toSun.textContent = narrow ? 'Toward the Sun' : 'Look toward the Sun'; }

  // ---- COS-V2-20: as the eye sees it: on when a sky opens, off by its button; it comes and goes softly with the points.
  let eyeOn = true; let eye = 0; let seen = null;
  function putEye(v) { eye = v; r.setEye(ease(v)); app.dirty(); }
  function sayEye() { eyeText.textContent = eyeWords(eyeOn, seen); eyeButton.setAttribute('aria-pressed', String(eyeOn)); }
  function setEye(on) { eyeOn = on; sayEye(); app.boxes(); app.dirty(); }

  const ready = async () => { data ??= await app.load(); await r.prepareMoved(data.stars.p.length); return data; };

  // ---- The bright points. One mode at a time holds points of the background: what another has taken goes back first (app.free).
  /** weight: of every point of the background with the tiers on. Which go to their distance, and what is counted. */
  function retake(weight) {
    if (!want && share === 0) { if (taken) { taken = null; r.setMovedStars(null); } return; }
    const { dir, absG, colour } = app.points; const s = data.stars; const go = []; far = []; counts = { placed: 0, stay: 0 }; taken = new Set();
    for (let i = 0; i < s.p.length; i += 1) {
      const p = s.p[i]; if (weight[p] !== 1) continue; const g = absG[p] + 10; const bright = g < data.brightG; const d = [dir[3 * p], dir[3 * p + 1], dir[3 * p + 2]]; const pc = s.d50[i]; if (pc === null) { if (bright) counts.stay += 1; far.push({ p, k: s.k[i], name: s.name[i], dir: d, g }); continue; } if (bright) counts.placed += 1;
      go.push({ p, k: s.k[i], name: s.name[i], g, dir: d, at: d.map((v) => v * pc), stored: absG[p], absG: absGAt(absG[p], pc), range: [s.d16[i] / pc, s.d84[i] / pc], colour: [0, 1, 2].map((c) => colour[4 * p + c] / 255) }); taken.add(p);
    }
    placed = go; figsAt = null; figuresAt = null; ranked = null; r.setMovedStars(go);
  }
  let placed = [];
  const setShare = (v) => { share = v; r.setMovedShare(ease(v)); };
  function frame(now, seconds) {
    let busy = false; const step = app.reduced() ? 1 : Math.min(0.05, seconds) / COME_S;
    if (want && !taken) { if (app.free()) { setShare(0); app.putPoints(); say(); busy = true; } else busy = true; } else if (want && share < 1) { setShare(Math.min(1, share + step)); busy = true; }
    else if (!want && taken) { setShare(Math.max(0, share - step)); if (share === 0) app.putPoints(); busy = true; }
    const eyeTo = cur && want && eyeOn ? 1 : 0; if (eye !== eyeTo) { putEye(eyeTo ? Math.min(1, eye + step) : Math.max(0, eye - step)); busy = true; }
    if (turning && cur) { const t = Math.min(1, (now - turning.t0) / TURN_MS); const e = ease(t); look.set({ az: turning.from.az + turning.turn * e, el: turning.from.el + (turning.to.el - turning.from.el) * e }); put(); if (t >= 1) turning = null; busy = true; }
    return busy;
  }

  // ---- The camera: it stands on the line from the Sun to the host and only turns and zooms.
  const poseAt = (u, l = look) => poseOf(matrix, l, placeOn(cur.at, u)); const orbitOf = (pose) => tiltedOrbit(pose, 1);
  /** What is hidden near the camera: the host and the Sun, each as bright as it would be there; at the ends exactly none of the one the camera stands in. */
  function hide(u) { const d = Math.hypot(...cur.at); if (cur.k === null) { r.setHost(null); r.setSunKeep(0); return; } r.setHost(cur.k, u >= 1 ? 0 : u <= 0 ? 1 : keepNear(apparentMagnitude(cur.absG, d * (1 - u))), cur.near); r.setSunKeep(u >= 1 ? 1 : u <= 0 ? 0 : keepNear(apparentMagnitude(app.sunAbsG, d * u))); }
  /** While the camera goes away from the host `me` (null: from no star): it comes back as it is seen fainter; most: at least this share (1 at the end of the way). */
  function leaving(me, position, least = 0) { const g = (absG, at) => { const d = Math.hypot(...position.map((v, i) => v - at[i])); return d > 0 ? keepNear(apparentMagnitude(absG, d)) : 0; }; r.setHost(me.k, me.k === null ? 1 : Math.max(least, g(me.absG, me.at)), me.near); r.setSunKeep(Math.max(least, me.k === null || me.u < 1 ? g(app.sunAbsG, [0, 0, 0]) : 1)); }
  const show = () => { r.setHost(null); r.setSunKeep(1); };
  function setU(u) { if (cur.u !== u) { figuresAt = null; ranked = null; } cur.u = u; slider.value = String(Math.round(1000 * u)); slider.setAttribute('aria-valuetext', u <= 0 ? 'from Earth' : u >= 1 ? `from ${cur.name}` : `${Math.round(100 * u)} % of the way to ${cur.name}`); }
  function put() { hide(cur.u); app.toView(orbitOf(poseAt(cur.u))); }
  /** Turns to a direction (galactic): where a star or the Sun is. */
  function turnTo(dir) { if (!cur || !(Math.hypot(...dir) > 0)) return; const to = lookOf(matrix, dir); if (app.reduced()) { look.set(to); put(); return; } const all = 2 * Math.PI; let da = (to.az - look.az) % all; if (da > Math.PI) da -= all; if (da < -Math.PI) da += all; turning = { t0: performance.now(), from: { az: look.az, el: look.el }, to, turn: da }; app.dirty(); }
  slider.addEventListener('input', () => { if (!cur) return; app.stop(); if (!cur) return; setU(Number(slider.value) / 1000); put(); say(); seen = null; sayEye(); later(); });
  // the hand: a drag turns, the wheel and two fingers zoom
  const fingers = new Map(); let pinch = null; let dragged = false;
  /** Returns 'click' when a press ended where it began. */
  function pointer(e) {
    if (!cur) return null; const { height } = app.size();
    if (e.type === 'wheel') { look.zoom(Math.exp(e.deltaY * 0.001)); turning = null; put(); return null; }
    if (e.type === 'pointerdown') { fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (fingers.size === 1) dragged = false; pinch = null; return null; }
    const f = fingers.get(e.pointerId); if (!f) return null; if (e.type !== 'pointermove') { fingers.delete(e.pointerId); pinch = null; return e.type === 'pointerup' && !dragged && !fingers.size ? 'click' : null; }
    const dx = e.clientX - f.x; const dy = e.clientY - f.y; if (!dragged && fingers.size === 1 && Math.hypot(dx, dy) < 4) return null; dragged = true; turning = null; f.x = e.clientX; f.y = e.clientY;
    if (fingers.size > 1) { const [a, b] = [...fingers.values()]; const d = Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)); if (pinch) look.zoom(pinch / d); pinch = d; put(); return null; }
    const perPx = (2 * Math.tan((look.fovDeg * Math.PI) / 360)) / height; look.turn((dx * perPx) / Math.max(0.2, Math.cos(look.el)), dy * perPx); put(); return null;
  }

  // ---- Opening, the flights, closing.
  async function hostOf(host) {
    if (host === 'sun') return { k: null, name: 'the Sun', at: [0, 0, 0], absG: app.sunAbsG, error: 0 }; await lv.loadStar(host); const s = lv.stars; const at = app.place(host); const range = [s.range[2 * host], s.range[2 * host + 1]];
    return { k: host, name: await app.nameOf(host), at, absG: s.absG[host] > 90 ? 99 : s.absG[host], error: hostError(range), near: { at, pc: besidePc(Math.hypot(...at), hostError(range)) } };
  }
  /**
   * Opens the sky of star k ('sun': of the Earth). still: nothing flies (a filmed frame). The camera flies to the star as from its panel, then into it, turning
   * to the Sun. The view of before is kept for Back.
   */
  async function open(host, { still = false } = {}) {
    turn += 1; const mine = turn; await ready(); await app.arrived; const h = await hostOf(host); if (mine !== turn) return null; const before = cur ? null : app.here(); const old = cur; const from = app.view();
    const l = createSkyLook({ ...lookOf(matrix, h.k === null ? from.forward : h.at.map((v) => -v)), fovDeg: SKY_VIEW.fovDeg }); const target = poseOf(matrix, l, h.at); let first = null; if (!still && h.k !== null && !app.at(h.k)) { first = await app.starFlight(h.k, h.name, from); if (mine !== turn) return null; }
    const me = { ...h, u: null }; const start = () => { if (before) saved = before; look = l; turning = null; fingers.clear(); cur = me; want = true; figuresAt = null; list = []; label.hidden = h.k === null; end.textContent = h.name; setU(1); toSun.hidden = h.k === null; bar.classList.toggle('cv2-two', h.k !== null); sayLines(); say(); card.hidden = false; bar.hidden = false; listBox.open = !app.size().narrow; document.body.classList.add('cv2-sky-on'); eyeOn = true; seen = null; sayEye(); app.boxes(); app.dirty(); };
    if (still) { start(); app.putPoints(); setShare(1); putEye(1); say(); if (cur) hide(1); return me; }
    const a = first ? first.ms / (first.ms + ENTRY_MS) : 0; const last = first ? first.pose(1) : from; const ms = first ? first.ms + ENTRY_MS : h.k === null ? EARTH_MS : ENTRY_MS; let begun = false; const hostSunKeep = h.k === null ? 0 : 1;
    const f = { name: 'sky', place: 'sky', own: true, title: h.k === null ? 'The sky from Earth' : `To the sky of ${h.name}`, ms, tiers: null, cut: false, finishes: false, rings: null, target: h.at, end: orbitOf(target), pose: (t) => (t >= 1 ? target : t <= a ? (first ? first.pose(a > 0 ? t / a : 0) : from) : poseBetween(last, target, ease((t - a) / (1 - a)))),
      moved(t) { if (!begun && t >= a) { begun = true; start(); } if (!begun) { if (old) leaving(old, first.pose(t / a).position); return; } const e = Math.min(1, Math.max(0, (t - a) / (1 - a))); r.setHost(h.k, 1 - ease(2 * e), h.near); r.setSunKeep(hostSunKeep ? 1 : 1 - ease(2 * e)); if (t >= 1) { hide(1); later(0); } } };
    return app.fly(f);
  }
  /** Back to the view before: exactly the camera it was. */
  function back() {
    if (!cur) return null; const me = cur; const to = saved; const from = app.view(); const last = to.pose; close(); leaving(me, from.position);
    return app.fly({ name: 'skyback', place: to.place, own: true, title: 'Back to the view before', ms: LEAVE_MS, tiers: null, cut: false, finishes: false, rings: null, target: to.orbit.at, end: to.orbit, pose: (t) => (t >= 1 ? last : poseBetween(from, last, ease(t))), moved(t) { if (t >= 1) show(); else leaving(me, poseBetween(from, last, ease(t)).position, ease(Math.max(0, 2 * t - 1))); } });
  }
  /** Leaves the sky where the camera is. atOnce: the points of the background too (a filmed frame). */
  function close({ atOnce = false } = {}) {
    turn += 1; if (cur) { cur = null; card.hidden = true; bar.hidden = true; document.body.classList.remove('cv2-sky-on'); app.boxes(); } want = false; turning = null; saved = null; clearTimeout(listTimer); listFor += 1; show(); showFigures(false); if (atOnce && taken) { setShare(0); app.putPoints(); } if (atOnce) putEye(0); app.dirty();
  }

  // ---- The words.
  function say() {
    if (!cur) return; const host = cur.k === null ? null : { name: cur.name, distPc: Math.hypot(...cur.at), error: cur.error }; const at = placeOn(cur.at, cur.u); const d = Math.hypot(...at); const sunG = cur.k === null || cur.u <= 0 ? null : r.sunFrom(at); sunIn = sunG !== null && sunG < NAKED_EYE ? data.names[constellationAt(toIcrs(matrix, at.map((v) => -v)), data.borders)] ?? null : null;
    title.textContent = cur.k === null || cur.u <= 0 ? 'The sky from Earth' : cur.u >= 1 ? `The sky from ${cur.name}` : `${lyWords(d)} from the Sun`; const all = skyWords({ host, u: cur.u, sunG, sunIn, ...counts, depthPc: app.depthPc(), webgpu: r.backend === 'webgpu' && r.dustOn }); all.push(...EYE_NOTES.map((text) => ({ text, tone: 'note' }))); const p = (x) => el('p', x.tone ? { class: `cv2-figure-${x.tone}` } : {}, x.text); const first = (x) => x.tone === 'lead' || x.tone === 'warn' || x.text.startsWith('The Sun is');
    words.replaceChildren(...all.filter(first).map(p)); more.lastChild.replaceChildren(...all.filter((x) => !first(x)).map(p)); figuresBox.replaceChildren(...(figuresOn && cur.u > 0 && cur.k !== null && ranked ? figuresWords(ranked).map(p) : [])); app.boxes();
  }

  // ---- Our constellations from here: the lines between where the stars are in this sky, whatever their distance.
  async function showFigures(on) {
    figuresOn = on; lines.setAttribute('aria-pressed', String(on)); sayLines(); if (!on) { figuresBox.replaceChildren(); app.dirty(); return; }
    try { const m = await app.figures(); await m.ready(); const all = m.data().constellations.map((c) => figureOf(m.data(), c, matrix)); await lv.loadStars(all.flatMap((f) => f.stars.map((s) => s.star.k)).filter((k) => k !== null)); /* a star not loaded has no place yet */ figs = all; figsAt = null; if (!cur || !figuresOn) return; figuresAt = null; whereFigures(true); say(); app.dirty(); } catch (e) { figuresOn = false; lines.setAttribute('aria-pressed', 'false'); app.say(`The constellations could not be shown: ${e.message}.`); }
  }
  /** The figures from where the camera is now. A star of the depths stands where the depths draw it, one of the background where retake put it, else at infinity. */
  function whereFigures(compare = false) {
    if (!cur || !figs) return []; if (figuresAt && (ranked || !compare || cur.k === null || !(cur.u > 0))) return figuresAt; const at = placeOn(cur.at, cur.u);
    if (!figsAt) { const byP = new Map(placed.map((x) => [x.p, x.at])); figsAt = figs.map((f) => ({ abbr: f.abbr, name: f.name, edges: f.edges, stars: f.stars.map((s) => { const k = s.star.k; const own = (s.star.p ?? []).map((p) => byP.get(p)).find(Boolean); return { dir: s.dir, at: k !== null && app.shows(k) ? app.place(k) : own ?? null, k }; }) })); }
    const list = figsAt; for (const f of list) for (const s of f.stars) s.host = s.k !== null && s.k === cur.k && cur.u >= 1;
    figuresAt = figuresFrom(list, at, { compare }).map((f, i) => ({ ...f, edges: list[i].edges })); ranked = compare && cur.u > 0 && cur.k !== null ? rankFigures(figuresAt) : null; return figuresAt;
  }

  // ---- The ten brightest: every star that could be among them is looked at, the cubes that are not loaded that far first (cubeBound).
  function later(ms = 220) { clearTimeout(listTimer); listTimer = setTimeout(() => { fill().catch((e) => app.say(`The list of the brightest stars could not be made: ${e.message}.`)); }, ms); }
  const STEP = 0.1; // the magnitudes of the level set are rounded to 0.1 (half of it either way); those of the brightest stars are exact (COS-V2-20)
  const exact = new Map(); const published = (k) => { if (!exact.has(k)) { const p = app.magnitudeOf(k); p.catch(() => exact.delete(k)); exact.set(k, p); } return exact.get(k); };
  const absGOfLight = (l) => 10.2 - Math.log10(l) / 0.26; // lod-math.js: kept per cube: 10^(-0.26 (M_G - 10.2)) of the brightest star from each level on
  async function brightestNow() {
    const me = cur; const u = me.u; const at = placeOn(me.at, u); const s = lv.stars; const { blocks } = lv.index; const starBlocks = s.blocks; let looked = 0;
    for (let round = 0; round < 12; round += 1) {
      const out = []; let limit = Infinity; looked = 0; const offer = (x) => { out.push(x); if (out.length >= 400) { out.sort((a, b) => a.g - b.g); out.length = 60; limit = out[59].g; } };
      for (let b = 0; b < blocks.length; b += 1) {
        const { first } = starBlocks[b]; const n = lv.loadedOf(b); const c = blocks[b]; const dn = Math.hypot(...at.map((v, i) => Math.max(0, Math.abs(v - c.center[i]) - c.half)));
        for (let i = 0; i < n; i += 1) { const k = first + i; const m = s.absG[k]; if (m > 90 || k === me.k) { continue; } if (i >= (c.protected ?? 0) && dn > 0 && apparentMagnitude(m, dn) > Math.min(limit, 9)) break; looked += 1; const d = Math.hypot(s.position[3 * k] - at[0], s.position[3 * k + 1] - at[1], s.position[3 * k + 2] - at[2]); const g = d > 0 ? apparentMagnitude(m, d) : -99; /* the same place as the camera: left to tooNear */ if (g < limit && g < 9 && app.shows(k)) offer({ kind: 'star', k, g, d, at: [0, 1, 2].map((q) => s.position[3 * k + q]) }); }
      }
      if (me.k !== null && u < 1) { const d = Math.hypot(...me.at.map((v, i) => v - at[i])); out.push({ kind: 'star', k: me.k, g: apparentMagnitude(me.absG, d), d, at: me.at, name: me.name }); }
      const beside = []; const first60 = []; for (const x of out.sort((a, b) => a.g - b.g).slice(0, 60)) { const pc = Math.hypot(...x.at); let close = false; if (u >= 1 && x.d < me.near?.pc) close = true; else if (u > 0 && x.k !== me.k && x.d < 0.1 * pc) { await lv.loadStar(x.k); close = tooNear(x.d, { pc: Math.hypot(...at), error: me.error }, { pc, error: hostError([s.range[2 * x.k], s.range[2 * x.k + 1]]) }); } (close ? beside : first60).push(x); }
      const near = await Promise.all(first60.slice(0, 2 * SKY_VIEW.listSize).map(async (x) => { const earth = await published(x.k) ?? apparentMagnitude(s.absG[x.k], Math.hypot(...x.at)); return { ...x, g: earth + 5 * Math.log10(x.d / Math.hypot(...x.at)) + (u > 0 ? r.dustFrom(x.k, at) : 0), earth }; }));
      const moved = placed.map((x) => { const d = Math.hypot(...x.at.map((v, i) => v - at[i])); return { kind: 'moved', k: x.k, name: x.name, g: apparentMagnitude(x.absG, d), d, at: x.at, earth: x.g }; }); const left = far.map((x) => ({ kind: 'far', k: x.k, name: x.name, g: x.g, d: null, dir: x.dir, earth: x.g })); const sun = me.k !== null && u > 0 ? [{ kind: 'sun', name: 'the Sun', g: r.sunFrom(at) ?? apparentMagnitude(app.sunAbsG, Math.hypot(...at)), d: Math.hypot(...at), at: [0, 0, 0], earth: null }] : [];
      const top = brightest([...near, ...moved, ...left, ...sun]); const last = top.length === SKY_VIEW.listSize ? top.at(-1).g : Infinity; const wants = new Map();
      blocks.forEach((c, b) => { const n = lv.loadedOf(b); if (n >= c.count || !app.reaches(c)) return; let j = 0; while (j < c.levels.length - 1 && c.levels[j + 1] <= n) j += 1; if (c.brightest[j] > 0 && cubeBound(at, c.center, c.half, absGOfLight(c.brightest[j])) < last + STEP) wants.set(b, { stars: c.levels[Math.min(c.levels.length - 1, j + 2)], light: false }); });
      if (!wants.size) return { top, beside: beside.filter((x) => x.g < last), at, u, looked, rounds: round + 1 }; await lv.ensure(wants);
    }
    throw new Error('the stars around this place did not all come');
  }
  /** COS-V2-20: how many stars are brighter than the limit of the eye in this sky (the Sun too, not the host): those of the depths, whose cubes are loaded that far first, and the bright points. */
  async function countSeen(me, u) {
    const at = placeOn(me.at, u); const s = lv.stars; const { blocks } = lv.index; for (let round = 0; ; round += 1) {
      const wants = new Map(); blocks.forEach((c, b) => { const n = lv.loadedOf(b); if (n >= c.count || !app.reaches(c)) return; let j = 0; while (j < c.levels.length - 1 && c.levels[j + 1] <= n) j += 1; if (c.brightest[j] > 0 && cubeBound(at, c.center, c.half, absGOfLight(c.brightest[j])) < NAKED_EYE + STEP) wants.set(b, { stars: c.levels[Math.min(c.levels.length - 1, j + 2)], light: false }); });
      if (!wants.size) break; if (round > 20) throw new Error('the stars around this place did not all come'); await lv.ensure(wants); if (cur !== me || cur.u !== u) return null;
    }
    let n = 0; blocks.forEach((c, b) => { const { first } = s.blocks[b]; const loaded = lv.loadedOf(b); const dn = Math.hypot(...at.map((v, i) => Math.max(0, Math.abs(v - c.center[i]) - c.half))); for (let i = 0; i < loaded; i += 1) { const k = first + i; const m = s.absG[k]; if (m > 90 || k === me.k) continue; if (i >= (c.protected ?? 0) && dn > 0 && apparentMagnitude(m, dn) > NAKED_EYE + STEP) break; const d = Math.hypot(s.position[3 * k] - at[0], s.position[3 * k + 1] - at[1], s.position[3 * k + 2] - at[2]); if (d > (u >= 1 ? me.near?.pc ?? 0 : 0) && apparentMagnitude(m, d) < NAKED_EYE + 0.5 && app.shows(k) && apparentMagnitude(m, d) + (u > 0 ? r.dustFrom(k, at) : 0) < NAKED_EYE) n += 1; } });
    for (const x of placed) if (apparentMagnitude(x.absG, Math.hypot(...x.at.map((v, i) => v - at[i]))) < NAKED_EYE) n += 1; for (const x of far) if (x.g < NAKED_EYE) n += 1; if (me.k !== null && u > 0 && (r.sunFrom(at) ?? 99) < NAKED_EYE) n += 1; return n;
  }
  async function fill() {
    if (!cur || !taken || share < 1) { if (cur) later(300); return null; } if (figuresOn && !ranked) { whereFigures(true); say(); } listFor += 1; const mine = listFor; const me = cur; const got = await brightestNow(); if (mine !== listFor || cur !== me) return null;
    const named = await Promise.all(got.top.map(async (x) => ({ ...x, name: x.name ?? await app.nameOf(x.k) }))); if (mine !== listFor || cur !== me) return null; list = named; besideNow = await Promise.all(got.beside.map((x) => app.nameOf(x.k))); if (mine !== listFor || cur !== me) return null; const infinite = list.some((x) => x.kind === 'far');
    rows.replaceChildren(...list.map((x) => { const b = el('button', { type: 'button', class: 'cv2-figure-item' }); b.append(el('span', {}, `${x.name === 'the Sun' ? 'The Sun' : x.name}${x.kind === 'far' ? ' *' : ''}`), el('small', {}, `G ${formatMagnitude(x.g)}${x.earth === null ? '' : ` · from Earth ${formatMagnitude(x.earth)}`}`)); b.addEventListener('click', () => { if (cur) turnTo(x.dir ?? x.at.map((v, i) => v - placeOn(cur.at, cur.u)[i])); }); return el('li', {}, b); }));
    listNote.textContent = `G magnitudes; smaller is brighter.${infinite ? ' * its distance is not known well enough: the magnitude is the one from Earth.' : ''}${besideWords(besideNow, me.name)}`; app.boxes(); app.dirty(); const n = await countSeen(me, me.u); if (n !== null && mine === listFor && cur === me) { seen = n; sayEye(); app.boxes(); } return got;
  }

  // ---- Over the picture: names and lines, never light.
  function draw(ctx, { vp, width, height, obstacles, labels, position, sun }) {
    if (!cur) return []; const seen = (d) => { const e = position.map((v, i) => v + d[i] * FAR); const s = segmentOnScreen(vp, e, e, width, height); return s && s[0] > 0 && s[0] < width && s[1] > 0 && s[1] < height ? { x: s[0], y: s[1] } : null; }; ctx.save(); ctx.font = '12px Inter, system-ui, sans-serif'; const taken2 = [];
    const items = []; const add = (key, text, p) => { if (p) items.push({ key, text, ...p, w: Math.ceil(ctx.measureText(text).width * 1.04) + 16, h: 20 }); }; const dirTo = (x) => { const v = x.map((c, i) => c - position[i]); const n = Math.hypot(...v); return n > 1e-9 ? v.map((c) => c / n) : null; };
    if (cur.k !== null && cur.u < 1) { const d = dirTo(cur.at); add('host', cur.name, d && seen(d)); } for (const x of list.slice(0, 6)) if (x.kind !== 'sun' && x.k !== cur.k) { const d = x.dir ?? dirTo(x.at); add(`${x.kind}${x.k}${x.name}`, x.name, d && seen(d)); }
    const boxes = placeNames({ items: items.map((x) => ({ ...x, key: x.key })), points: [], obstacles: [...obstacles, ...(sun ? [{ x: sun.x - 14, y: sun.y - 14, w: 170, h: 42 }] : [])], width, height, before: names }); names = new Map(boxes.map((b) => [b.key, b.side]));
    for (const b of boxes) { const e = el('div', { class: 'cv2-ring-label' }, items.find((x) => x.key === b.key).text); Object.assign(e.style, { left: `${b.box.x}px`, top: `${b.box.y}px`, width: `${b.box.w}px` }); labels.push(e); taken2.push(b.box); }
    let shown = []; if (figuresOn && figs) {
      ctx.setLineDash([11, 6]); ctx.lineWidth = 1.5; ctx.strokeStyle = `rgba(${INK}, 0.6)`; ctx.beginPath(); const mids = [];
      for (const f of whereFigures()) {
        const p = f.dirs.map((d) => d && position.map((v, i) => v + d[i] * FAR)); let any = false; for (const [a, b] of f.edges) { if (!p[a] || !p[b]) continue; const s = segmentOnScreen(vp, p[a], p[b], width, height, 0.05 * FAR); if (!s) continue; const n = Math.hypot(s[2] - s[0], s[3] - s[1]); if (n < 14 || Math.min(s[0], s[2]) > width || Math.max(s[0], s[2]) < 0 || Math.min(s[1], s[3]) > height || Math.max(s[1], s[3]) < 0) continue; const [dx, dy] = [(6 * (s[2] - s[0])) / n, (6 * (s[3] - s[1])) / n]; ctx.moveTo(s[0] + dx, s[1] + dy); ctx.lineTo(s[2] - dx, s[3] - dy); any = true; }
        if (!any) continue; const l = f.dirs.filter(Boolean); const m = l.reduce((q, d) => q.map((c, i) => c + d[i]), [0, 0, 0]); const n = Math.hypot(...m); const at = n > 0 ? seen(m.map((c) => c / n)) : null; if (at) mids.push({ name: f.name, ...at });
      }
      ctx.stroke(); ctx.setLineDash([]); shown = mids; const all = [...obstacles, ...taken2]; mids.sort((a, b) => Math.hypot(a.x - width / 2, a.y - height / 2) - Math.hypot(b.x - width / 2, b.y - height / 2));
      for (const m of mids) { const w = Math.ceil(ctx.measureText(m.name).width * 1.15) + 12; const box = { x: Math.round(m.x - w / 2), y: Math.round(m.y - 9), w, h: 18 }; if (box.x < 4 || box.y < 4 || box.x + w > width - 4 || box.y + 18 > height - 4 || all.some((o) => box.x < o.x + o.w + 4 && o.x < box.x + w + 4 && box.y < o.y + o.h + 3 && o.y < box.y + 21)) continue; all.push(box); const e = el('div', { class: 'cv2-sky-name' }, m.name); Object.assign(e.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${w}px` }); labels.push(e); }
    }
    ctx.restore(); return shown.map((m) => m.name);
  }

  return {
    ready, open, close, back, frame, draw, retake, pointer, levelled, tilted: tiltedOrbit, orbitOf, get taken() { return taken; }, get on() { return Boolean(cur); }, get busy() { return Boolean(turning) || eye !== (cur && want && eyeOn ? 1 : 0) || (want ? !taken || share < 1 : Boolean(taken)); }, resized() { if (cur) { sayLines(); listBox.open = !app.size().narrow; put(); } },
    /** The way of the slider as a flight, for a filmed frame. */
    slide() { const me = cur; return { name: 'sky', place: 'sky', own: true, title: me.k === null ? 'The sky from Earth' : `Earth — ${me.name}`, ms: SLIDE_MS, tiers: null, cut: false, finishes: false, rings: null, target: me.at, end: orbitOf(poseAt(1)), pose: (u) => poseAt(u), moved(u) { setU(u); hide(u); figuresAt = null; say(); } }; },
    set(u) { slider.value = String(1000 * u); slider.dispatchEvent(new Event('input')); }, figures: showFigures, eye: setEye, ranked: () => { whereFigures(true); return ranked && Object.fromEntries(Object.entries(ranked).map(([k, v]) => [k, Array.isArray(v) ? v.map((f) => ({ abbr: f.abbr, name: f.name, change: f.change })) : v])); }, changes: () => whereFigures(true).map((f) => ({ abbr: f.abbr, change: f.change })), list: () => list, fill, turnTo, look: () => ({ az: look.az, el: look.el, fovDeg: look.fovDeg }), setLook(l) { look.set(l); put(); }, zoom(f) { look.zoom(f); put(); },
    placedAt: () => placed.map((x) => ({ p: x.p, name: x.name, at: x.at, g: x.g })), state: () => (cur ? { k: cur.k, name: cur.name, u: cur.u, error: cur.error, sunIn, sun: r.sunMagnitude, ...counts, share, moved: taken?.size ?? 0, constellations: figuresOn, eye: { on: eyeOn, share: eye, seen }, list: list.map(({ name, g, earth, kind }) => ({ name, g, earth, kind })), beside: besideNow, words: card.textContent } : null),
  };
}
