// COS-V2-21, COS-V2-23: the menus of the page (Display and Help; Watch, Explore and How far; and the two cards Help opens): one open at a time, closed by Esc, by a press outside, by
// going on to another control and by choosing something ([data-closes]); the focus goes back to the button that opened it. And the hint a first visit sees. NOT DEPLOYED.
import { TIERS_PC } from '../engine/tiers.js';
import { lyOf } from './rings.js';

const REACH = 'button:not([disabled]), a[href], input, [tabindex="0"]';
/**
 * items: [{ name, button, panel, own }]; own false: the panel is opened from inside another menu, whose button it goes back to. onChange(name | null): what is open now.
 * Returns { open (its name or null), show(name, { focus }), close({ focus }), dismissed(event): whether this press only closed a menu }.
 */
export function createMenus({ items, doc = document, onChange = () => {} }) {
  let open = null; let dismissed = null; const inside = (e, m) => m.panel.contains(e.target) || m.button.contains(e.target);
  const reach = (m) => [...m.panel.querySelectorAll(REACH)].filter((e) => e.getClientRects().length > 0);
  function close({ focus = false } = {}) {
    if (!open) return; const was = open; open = null; was.panel.hidden = true; if (was.own !== false) was.button.setAttribute('aria-expanded', 'false'); if (focus) was.button.focus({ preventScroll: true }); onChange(null);
  }
  function show(name, { focus = false } = {}) {
    const next = items.find((m) => m.name === name); if (open === next) return; close(); open = next; next.panel.hidden = false; next.panel.scrollTop = 0; if (next.own !== false) next.button.setAttribute('aria-expanded', 'true'); onChange(name); if (focus) reach(next)[0]?.focus({ preventScroll: true });
  }
  for (const m of items) {
    if (m.own !== false) { m.button.addEventListener('click', (e) => { if (open === m) close({ focus: true }); else show(m.name, { focus: e.detail === 0 }); }); m.button.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' && open === m) { e.preventDefault(); reach(m)[0]?.focus(); } }); } // detail 0: by the keyboard
    m.panel.addEventListener('click', (e) => { const x = e.target.closest?.('[data-closes]'); if (x && x.getAttribute('aria-disabled') !== 'true') close({ focus: true }); }, { capture: true }); // before what was chosen acts: it may take the focus further
    m.panel.addEventListener('keydown', (e) => { if (!['ArrowDown', 'ArrowUp'].includes(e.key) || e.target.type === 'range') return; const l = reach(m); const at = l.indexOf(e.target); if (at < 0 || l.length < 2) return; e.preventDefault(); l[(at + (e.key === 'ArrowDown' ? 1 : l.length - 1)) % l.length].focus(); });
  }
  doc.addEventListener('keydown', (e) => { if (e.key !== 'Escape' || !open) return; e.preventDefault(); e.stopImmediatePropagation(); close({ focus: true }); }, { capture: true });
  doc.addEventListener('pointerdown', (e) => {
    dismissed = null; if (!open || inside(e, open) || items.some((m) => m.button.contains(e.target))) return; dismissed = e; const { button } = open; close();
    doc.addEventListener('pointerup', () => { if (doc.activeElement === doc.body) button.focus({ preventScroll: true }); }, { once: true }); // a press on the sky leaves no focus of its own
  }, { capture: true });
  doc.addEventListener('focusin', (e) => { if (open && !inside(e, open)) close(); });
  return { get open() { return open?.name ?? null; }, show, close, dismissed: (e) => dismissed !== null && dismissed === e };
}

/** What the button "How far" says: how far the stars go, in light-years, and where the depths on do not follow each other, which they are. short (a phone): "326 ly". */
export function farWords(on, { short = false, tiers = TIERS_PC } = {}) { const unit = short ? 'ly' : 'light-years';
  const parts = []; tiers.forEach((pc, i) => { if (!on[i]) return; const from = i ? tiers[i - 1] : 0; const last = parts.at(-1); if (last?.to === from) last.to = pc; else parts.push({ from, to: pc }); });
  return !parts.length ? 'none' : parts.length === 1 && parts[0].from === 0 ? `${lyOf(parts[0].to)} ${unit}` : `${parts.map((p) => `${lyOf(p.from)}–${lyOf(p.to)}`).join(', ')} ${unit}`;
}
/** "See it from outside": every star the page places within the depths on is in the sphere, one by one or in the summed light; with a depth between them off, or none on, that sentence would not be true. */
export function sphereWords(on) {
  const last = on.lastIndexOf(true); if (last < 0) return 'No depth is on: there is no star to see'; return on.slice(0, last + 1).every(Boolean) ? 'Every star here, as one sphere' : 'Every star of the depths that are on, seen from outside';
}
/** Megabytes in words; null when there is nothing worth saying (under 50 kB). */
export const megabytes = (bytes) => (bytes < 50_000 ? null : `${bytes < 9_950_000 ? (bytes / 1e6).toFixed(1) : Math.round(bytes / 1e6)} MB`);

/** COS-V2-23: two things said once: how to begin (until a first star is opened, or its button), and what a sharp and a soft star mean (beside the first star opened). */
export const HINT_KEY = 'living-cosmos:hint-done'; export const SEEN_KEY = 'living-cosmos:signs-seen';
/** Only that it was seen is remembered. A browser that keeps nothing shows it again. */
export function firstVisit(storage = () => globalThis.localStorage, key = SEEN_KEY) {
  return { due() { try { return storage().getItem(key) !== '1'; } catch (_) { return true; } }, seen() { try { storage().setItem(key, '1'); } catch (_) { /* it comes again next time */ } } };
}
/** The hint of the first visit: what is still to be tried (turned: the view was turned already). */
export const hintWords = ({ touch = false, turned = false } = {}) => [...(turned ? [] : ['Drag to look around.']), `${touch ? 'Tap' : 'Click'} a star to see what we know about it.`];
/** A link made to be filmed: nothing that is not asked for comes over it. */
export const isFilmLink = (q) => ['flight', 'view', 'constellation', 'sky', 'light', 't'].some((k) => q.has(k));
