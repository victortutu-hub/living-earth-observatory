// COS-V2-24: what a finger that covers several stars is asked: two or three names beside it, each with its star marked by the four corners and the same number. A touch on a name opens that star; one
// outside, Esc or a move of the view closes the list. Not a dialog: the sky behind stays as it is. The mouse never sees it. NOT DEPLOYED.
import { lyWords } from './rings.js';
import { corners } from './sun-mark.js';

export const ROW_PX = 48; export const LIST_W_PX = 264; export const CLEAR_PX = 34; // a target of 44 px at least; how far from the middle of the press the list stays: more than a fingertip
/** What a star is called in the list: its name, else the end of its Gaia number, else its Hipparcos number. */
export function shortName({ name = null, sourceId = null, hip = null }) { if (name) return name; if (sourceId) return `Gaia …${String(sourceId).slice(-6)}`; return hip ? `HIP ${hip}` : 'Star without a name'; }
/**
 * Where a list of w x h goes for a press at (x, y): over the finger, else under it, else beside it; whole on the screen and clear of the press. taken: [{ x, y, w, h }], what it had better not cover.
 * Returns { x, y, side }.
 */
export function placeList({ x, y, w, h, width, height, taken = [], clear = CLEAR_PX, edge = 8 }) {
  const inX = (v) => Math.max(edge, Math.min(width - edge - w, v)); const inY = (v) => Math.max(edge, Math.min(height - edge - h, v));
  const ways = [['over', inX(x - w / 2), y - clear - h], ['under', inX(x - w / 2), y + clear], ['left', x - clear - w, inY(y - h / 2)], ['right', x + clear, inY(y - h / 2)]].map(([side, a, b]) => ({ side, x: Math.round(a), y: Math.round(b) }));
  const whole = ways.filter((p) => p.x >= edge && p.y >= edge && p.x + w <= width - edge && p.y + h <= height - edge);
  const covers = (p) => taken.reduce((s, b) => s + Math.max(0, Math.min(p.x + w, b.x + b.w) - Math.max(p.x, b.x)) * Math.max(0, Math.min(p.y + h, b.y + b.h) - Math.max(p.y, b.y)), 0);
  if (whole.length) return whole.reduce((best, p) => (covers(p) < covers(best) ? p : best)); return { side: 'none', x: inX(x - w / 2), y: inY(y < height / 2 ? y + clear : y - clear - h) };
}
/** The corners and the numbers of the stars of the list: smaller corners where two stand close, each number on the side away from the others. */
export function marksOf(stars) {
  const mid = ['x', 'y'].map((a) => stars.reduce((s, p) => s + p[a], 0) / stars.length);
  return stars.map((s, i) => { const near = Math.min(...stars.filter((o) => o !== s).map((o) => Math.hypot(o.x - s.x, o.y - s.y)), 28); const half = Math.max(5, Math.min(11, near / 2 - 1)); let [dx, dy] = [s.x - mid[0], s.y - mid[1]]; const n = Math.hypot(dx, dy); if (n < 1) [dx, dy] = [Math.cos(i * 2.1 - 1.57), Math.sin(i * 2.1 - 1.57)]; else { dx /= n; dy /= n; } const out = half + 11; return { x: s.x, y: s.y, half, label: String(i + 1), lx: s.x + dx * out, ly: s.y + dy * out }; });
}

/**
 * app: { root (where the list is put), canvas, size() -> { width, height }, taken() -> boxes, about(k) -> { pc, hip }, nameOf(k) -> promise, sourceIdOf(k) -> promise, choose(k), draw() (the overlay again), doc }.
 * Returns { open, show(stars, at), close({ focus }), dismissed(event): whether this press only closed the list, draw(ctx), state }.
 */
export function createFingerChoice(app) {
  const doc = app.doc ?? document; let now = null; let dismissed = null; let turn = 0; const known = new Map();
  const make = (tag, attrs = {}, text = '') => { const e = doc.createElement(tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text) e.textContent = text; return e; };
  function close({ focus = false } = {}) { if (!now) return; const was = now; now = null; turn += 1; was.box.remove(); if (focus) { if (!app.canvas.hasAttribute('tabindex')) app.canvas.setAttribute('tabindex', '-1'); /* else it takes no focus */ app.canvas.focus({ preventScroll: true }); } app.draw(); }
  function page(from) {
    const { all, at, box } = now; const stars = all.slice(from, from + 3); const rest = all.length - from - stars.length; now.stars = stars; now.from = from; box.replaceChildren(); const mine = (turn += 1);
    box.setAttribute('aria-label', `${stars.length === 1 ? 'One more star' : `${stars.length} stars`} under your finger. Choose one.`);
    stars.forEach((s, i) => {
      const { pc, hip } = app.about(s.k); const b = make('button', { type: 'button', class: 'cv2-choice' }); const name = make('span', { class: 'cv2-choice-name' }); const far = lyWords(pc, { short: true }); const say = (row) => { name.textContent = shortName(row); b.setAttribute('aria-label', `${name.textContent}, ${lyWords(pc)} away`); };
      b.append(make('span', { class: 'cv2-choice-number', 'aria-hidden': 'true' }, String(i + 1)), name, make('small', {}, far)); b.addEventListener('click', () => { close(); app.choose(s.k); }); say(known.get(s.k) ?? { hip }); box.append(b);
      if (!known.has(s.k)) (async () => { const n = await app.nameOf(s.k).catch(() => null); const row = { name: n, hip, sourceId: n || hip ? null : await app.sourceIdOf(s.k).catch(() => null) }; if (row.name || row.hip || row.sourceId) known.set(s.k, row); if (mine === turn) say(row); })();
    });
    if (rest > 0 || from > 0) { const more = make('button', { type: 'button', class: 'cv2-choice cv2-choice-more' }, rest > 0 ? 'More stars here' : 'Back to the first ones'); more.addEventListener('click', () => { page(rest > 0 ? from + 3 : 0); }); box.append(more); }
    const { width, height } = app.size(); const h = 10 + ROW_PX * box.children.length; const p = placeList({ ...at, w: LIST_W_PX, h, width, height, taken: app.taken() }); box.style.left = `${p.x}px`; box.style.top = `${p.y}px`; now.place = { ...p, w: LIST_W_PX, h }; box.children[0].focus({ preventScroll: true }); app.draw();
    setTimeout(() => { if (now?.box === box && !box.contains(doc.activeElement)) box.children[0].focus({ preventScroll: true }); }, 60); // the browser's own mouse events after a touch take the focus away
  }
  function show(all, at) {
    close(); const box = make('div', { id: 'cv2Choice', role: 'group' }); box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close({ focus: true }); } });
    app.root.append(box); now = { all, at, box, stars: [], from: 0 }; page(0);
  }
  doc.addEventListener('pointerdown', (e) => { dismissed = null; if (!now || now.box.contains(e.target)) return; dismissed = e; close(); }, { capture: true });
  function draw(ctx) {
    if (!now) return; ctx.font = '600 13px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const m of marksOf(now.stars)) { corners(ctx, m.x, m.y, 'rgba(255, 210, 122, 0.95)', m.half, 0.5 * m.half); ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(5, 6, 14, 0.9)'; ctx.strokeText(m.label, m.lx, m.ly); ctx.fillStyle = '#ffd27a'; ctx.fillText(m.label, m.lx, m.ly); }
    ctx.lineWidth = 1; ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
  }
  return { get open() { return now !== null; }, show, close, draw, dismissed: (e) => dismissed !== null && dismissed === e, get state() { return now ? { at: now.at, from: now.from, all: now.all.map((s) => s.k), stars: now.stars.map((s) => ({ k: s.k, x: s.x, y: s.y })), rows: [...now.box.children].map((e) => e.textContent), place: now.place } : null; } };
}
