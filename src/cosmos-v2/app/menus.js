// COS-V2-21: the menus of the page (View, Journeys, Explore, Depth, and the two cards View opens): one open at a time, closed by Esc, by a press outside, by
// going on to another control and by choosing something ([data-closes]); the focus goes back to the button that opened it. And the row a first visit sees. NOT DEPLOYED.
import { TIERS_PC } from '../engine/tiers.js';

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

/** What the button of the depths says: how far the stars go, and where the depths on do not follow each other, which they are. */
export function depthWords(on, tiers = TIERS_PC) {
  const parts = []; tiers.forEach((pc, i) => { if (!on[i]) return; const from = i ? tiers[i - 1] : 0; const last = parts.at(-1); if (last?.to === from) last.to = pc; else parts.push({ from, to: pc }); });
  return !parts.length ? 'none' : parts.length === 1 && parts[0].from === 0 ? `${parts[0].to} pc` : `${parts.map((p) => `${p.from}–${p.to}`).join(', ')} pc`;
}
/** Megabytes in words; null when there is nothing worth saying (under 50 kB). */
export const megabytes = (bytes) => (bytes < 50_000 ? null : `${bytes < 9_950_000 ? (bytes / 1e6).toFixed(1) : Math.round(bytes / 1e6)} MB`);

export const SEEN_KEY = 'living-cosmos:signs-seen';
/** The row of the first visit: only that it was seen is remembered. A browser that keeps nothing shows it again. */
export function firstVisit(storage = () => globalThis.localStorage) {
  return { due() { try { return storage().getItem(SEEN_KEY) !== '1'; } catch (_) { return true; } }, seen() { try { storage().setItem(SEEN_KEY, '1'); } catch (_) { /* it comes again next time */ } } };
}
/** A link made to be filmed: nothing that is not asked for comes over it. */
export const isFilmLink = (q) => ['flight', 'view', 'constellation', 'sky', 'light', 't'].some((k) => q.has(k));
