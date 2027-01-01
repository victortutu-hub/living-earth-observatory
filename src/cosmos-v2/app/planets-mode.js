// COS-V2-19: "Stars with planets" on the page: those stars keep their light and everything else is dimmed, as for a constellation (constellation-mode.js: the same
// factor, by the same second image), with a list to search. Loaded when it is first opened. NOT DEPLOYED.
import { DIM_FACTOR, factorWords } from './constellations.js';
import { ease } from './opening.js';
import { ORDERS, findHosts, hostLine, hostsOf, planetsWords } from './planets.js';
import { lyOf } from './rings.js';

const COME_S = 0.9; const MOST_ROWS = 200;
const el = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) if (k === 'class') e.className = v; else e.setAttribute(k, v); e.append(...kids); return e; };
const button = (text, go, attrs = {}) => { const b = el('button', { class: 'cv2-pill', type: 'button', ...attrs }, text); b.addEventListener('click', go); return b; };

/** app: { load() -> the data of sky-mode.js, r, lv, free(), reduced(), dirty(), say(text), boxes(), choose(k), near() (whether the stars within 100 pc are switched on), size() }. */
export function createPlanetsMode(app) {
  const { r } = app; let hosts = null; let words = null; let on = false; let held = false; let dark = 0; let dimOn = true; let order = 'distance'; let opener = null;
  const count = el('p', { class: 'cv2-figure-lead' }); const source = el('p'); const note = el('p', { class: 'cv2-figure-note' }); const off = el('p', { class: 'cv2-figure-warn', hidden: '' }, `The stars within ${lyOf(100)} light-years are switched off: switch them on in “How far” to see them.`);
  const dimText = el('span'); const dimButton = button('', () => { dimOn = !dimOn; showDim(); app.dirty(); }); const dim = el('div', { class: 'cv2-figure-dim' }, dimText, dimButton);
  const card = el('section', { id: 'cv2Planets', 'aria-label': 'Stars with planets', hidden: '' }, el('h2', {}, 'Stars with planets'), dim, count, source, note, off, el('div', { class: 'cv2-planets-row' }, button('Find one', () => list()), button('Close', () => close(), { 'aria-label': 'Close the stars with planets' })));
  const text = el('input', { type: 'text', 'aria-label': 'Find a star with planets', placeholder: 'Find a star with planets', autocomplete: 'off', spellcheck: 'false' }); const orders = el('div', { class: 'cv2-figure-first', role: 'group', 'aria-label': 'Order' }, ...Object.entries(ORDERS).map(([k, t]) => button(t, () => { order = k; fill(); }, { 'data-order': k }))); const all = el('ul'); const none = el('p', { role: 'status' });
  const box = el('section', { id: 'cv2PlanetsList', role: 'dialog', 'aria-label': 'Stars with planets', hidden: '' }, el('div', { class: 'cv2-figure-top' }, text, button('×', () => unlist(true), { class: 'cv2-pill cv2-round', 'aria-label': 'Close the list' })), orders, none, all); document.body.append(card, box);

  async function ready() { if (hosts) return; const { planets } = await app.load(); await r.prepareFigure(); hosts = hostsOf(planets.stars); words = planetsWords({ hosts, source: planets.source, date: planets.date }); count.textContent = words.count; source.textContent = words.source; note.textContent = words.note ?? ''; note.hidden = !words.note; }
  function fill() {
    const found = findHosts(hosts, text.value, order); for (const b of orders.children) b.setAttribute('aria-pressed', String(b.dataset.order === order));
    all.replaceChildren(...found.slice(0, MOST_ROWS).map((h) => { const b = button('', () => { unlist(); app.choose(h.k).catch((e) => app.say(`${h.name} could not be opened: ${e.message}.`)); }, { class: 'cv2-figure-item' }); b.append(el('span', {}, h.name), el('small', {}, hostLine(h))); return el('li', {}, b); }));
    none.textContent = !found.length ? `No star with planets called “${text.value.trim()}” in this list.` : found.length > MOST_ROWS ? `${found.length.toLocaleString('en-US')} stars; the first ${MOST_ROWS} are shown.` : `${found.length} star${found.length === 1 ? '' : 's'}.`;
  }
  function list() { if (!box.hidden) { unlist(true); return; } opener = document.activeElement; text.value = ''; fill(); box.hidden = false; app.boxes(); text.focus(); }
  function unlist(back = false) { if (box.hidden) return; box.hidden = true; app.boxes(); if (back) opener?.focus?.(); }
  text.addEventListener('input', fill); text.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); all.querySelector('button')?.click(); } }); box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); unlist(true); } });

  function setDark(v) { dark = v; r.setFigureKeep(v > 0 ? DIM_FACTOR ** -ease(v) : 1); showDim(); }
  function showDim() { const keep = r.figureKeep; dimText.textContent = keep < 1 ? `Other stars dimmed ×${factorWords(keep)}` : 'Other stars at their own light'; dimButton.textContent = dimOn ? 'Do not dim' : 'Dim them'; }
  function frame(now, seconds) {
    const step = app.reduced() ? 1 : Math.min(0.05, seconds) / COME_S; if (on && !held) { if (!app.free()) return true; r.setFigureStars([], hosts.map((h) => h.k), { whole: true }); held = true; }
    if (!held) return false; const to = on && dimOn ? 1 : 0; if (dark !== to) { setDark(to ? Math.min(1, dark + step) : Math.max(0, dark - step)); return true; }
    if (!on) { held = false; r.setFigureStars(null); card.hidden = true; document.body.classList.remove('cv2-planets-on'); app.boxes(); return true; } return false;
  }
  async function open() {
    await ready(); await app.arrived; if (app.near()) await app.lv.loadStars(hosts.map((x) => x.k));
    on = true; showDim(); off.hidden = app.near(); card.hidden = false; document.body.classList.add('cv2-planets-on'); app.boxes(); app.dirty(); return hosts.length;
  }
  /** The card goes with the last of the dimming: as long as the sky is dimmed, the page says so. atOnce: a filmed frame. */
  function close({ atOnce = false } = {}) { unlist(); if (!on && !held) return; on = false; if (atOnce && held) { setDark(0); frame(0, 0); } if (!held) { card.hidden = true; document.body.classList.remove('cv2-planets-on'); } app.boxes(); app.dirty(); }
  return { ready, open, close, list, unlist, frame, get on() { return on; }, get held() { return held; }, get listed() { return !box.hidden; }, get busy() { return on ? !held || dark !== (dimOn ? 1 : 0) : held; }, tiersChanged() { off.hidden = app.near(); }, hosts: () => hosts, words: () => words, still() { on = true; frame(0, 0); setDark(1); },
    state: () => (on || held ? { hosts: hosts.length, dim: { on: dimOn, factor: 1 / r.figureKeep, words: dimText.textContent }, order, words: card.textContent } : null) };
}
