// COS-V2-14: the search box of Living Cosmos v2 (a combobox: arrows, Enter, Esc; on a phone a round button opens it). It only finds and tells
// which star was picked: the panel opens, the camera does not move (main.js). NOT DEPLOYED.
import { lyOf } from './rings.js';

const DELAY_MS = 120; export const HINTS = Object.freeze(['Find a star: Sirius, Vega…', 'Find a star: Sirius', 'Find a star']);
/** root: the element with the button [data-open], the input and the list; find(text) -> promise of [{ k, title, matched }]; pick(item); onToggle(): its size changed. */
export function createSearchBox({ root, find, pick, onToggle = () => {} }) {
  const open = root.querySelector('[data-open]'); const input = root.querySelector('input'); const list = root.querySelector('[role="listbox"]'); const said = root.querySelector('[role="status"]');
  let items = []; let at = -1; let asked = 0; let timer = 0;
  const mark = (i) => { at = i; [...list.children].forEach((e, n) => { const on = n === i; e.setAttribute('aria-selected', String(on)); if (on) { input.setAttribute('aria-activedescendant', e.id); e.scrollIntoView({ block: 'nearest' }); } }); if (i < 0) input.removeAttribute('aria-activedescendant'); };
  const hide = () => { asked += 1; clearTimeout(timer); items = []; list.replaceChildren(); list.hidden = true; said.textContent = ''; input.setAttribute('aria-expanded', 'false'); mark(-1); onToggle(); };
  const fold = (back = false) => { hide(); root.classList.remove('cv2-open'); open.setAttribute('aria-expanded', 'false'); if (back && getComputedStyle(open).display !== 'none') open.focus(); };
  function choose(i) { const item = items[i]; if (!item) return; input.value = ''; fold(); input.blur(); pick(item); }
  async function look() {
    asked += 1; const mine = asked; const text = input.value.trim(); if (!text) { hide(); return; }
    let found = []; let words = ''; try { found = await find(text); if (!found.length) words = `No star “${text}” found. The names are those of stars within ${lyOf(100)} light-years and of the stars of the constellations; any star of the page, and any taken out for its doubtful distance, is found by its Gaia DR4 number.`; } catch (e) { words = `The search could not read its data: ${e.message}`; }
    if (mine !== asked) return; items = found; said.textContent = words || `${found.length} ${found.length === 1 ? 'star' : 'stars'}`; said.classList.toggle('cv2-search-none', Boolean(words));
    list.replaceChildren(...found.map((x, i) => { const e = document.createElement('li'); e.id = `cv2Found${i}`; e.setAttribute('role', 'option'); e.textContent = x.title; if (x.matched && x.matched !== x.title) { const s = document.createElement('small'); s.textContent = x.matched; e.append(s); } e.addEventListener('pointerdown', (ev) => ev.preventDefault()); e.addEventListener('click', () => choose(i)); return e; }));
    list.hidden = !found.length; input.setAttribute('aria-expanded', String(found.length > 0)); mark(found.length ? 0 : -1); onToggle();
  }
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(look, DELAY_MS); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (items.length) mark((at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length); }
    else if (e.key === 'Enter') { e.preventDefault(); clearTimeout(timer); const chosen = at; look().then(() => choose(Math.max(0, Math.min(chosen, items.length - 1)))); } else if (e.key === 'Escape') { e.stopPropagation(); if (!list.hidden || said.textContent) hide(); else fold(true); }
  });
  root.addEventListener('focusout', (e) => { if (!root.contains(e.relatedTarget)) fold(); });
  open.addEventListener('click', () => { root.classList.add('cv2-open'); open.setAttribute('aria-expanded', 'true'); onToggle(); input.focus(); input.select(); });
  // COS-V2-23: the words in the empty field, whole or the short ones: never cut. Measured again when the field changes its width (a phone: when it is opened).
  const ctx = document.createElement('canvas').getContext('2d');
  function fit() { const s = getComputedStyle(input); const room = input.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight); if (!(room > 0)) return; ctx.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`; input.placeholder = HINTS.find((t) => ctx.measureText(t).width + 2 <= room) ?? HINTS.at(-1); }
  new ResizeObserver(fit).observe(input); fit();
  return { get items() { return items; }, close: fold, async type(text) { input.value = text; await look(); return items; }, choose };
}
