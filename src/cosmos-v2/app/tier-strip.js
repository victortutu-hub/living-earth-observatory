// COS-V2-10: the depth strip of the v2 app (Main.dc.html "Depth"): one button per tier built, each switched on or off. Pure: the
// state of the buttons and the line under them. COS-V2-11: the line says where the glow of the background takes over. The 300 pc tier only on a wide screen (it draws millions of stars).
// COS-V2-23: the menu "How far": light-years first (computed from the parsecs, rings.js lyOf), the parsecs small under them.
import { TIERS_PC } from '../engine/tiers.js';
import { lyOf } from './rings.js';

/** On at the start: only the 100 pc tier. */
export const DEFAULT_ON = Object.freeze(TIERS_PC.map((_, i) => i === 0));
/** The tiers a narrow screen does not offer, and why (said by the button). */
export const DESKTOP_ONLY = Object.freeze({ 2: `The stars out to ${lyOf(300)} light-years (300 pc) are millions: too many for a phone, so they are offered on a desktop only.` });

/** The buttons: { pc, label, small (its parsecs, and what the last one is), on, available, note, reason }. */
export function tierButtons(on, { narrow = false } = {}) {
  return TIERS_PC.map((pc, i) => {
    const reason = narrow && DESKTOP_ONLY[i] ? DESKTOP_ONLY[i] : null;
    return { pc, label: `${lyOf(pc)} light-years`, small: `${pc} pc${i === TIERS_PC.length - 1 && !reason ? ' · the edge of our data' : ''}`, on: Boolean(on[i]) && !reason, available: !reason, note: reason ? 'desktop only' : null, reason };
  });
}
/** Switches tier i (a tier not offered stays off; the answer says why). Returns { on, refused }. */
export function toggleTier(on, i, { narrow = false } = {}) {
  if (narrow && DESKTOP_ONLY[i]) return { on: on.slice(), refused: DESKTOP_ONLY[i] };
  const next = on.slice(); next[i] = !next[i]; return { on: next, refused: null };
}
/** The tiers on, made valid for the screen (a narrow screen never has the 300 pc tier on). */
export function forScreen(on, { narrow = false } = {}) { return on.map((v, i) => Boolean(v) && !(narrow && DESKTOP_ONLY[i])); }
/** The line under the strip: where the stars stop, and the gaps. */
export function stripCaption(on, tiers = TIERS_PC) {
  const lit = tiers.filter((_, i) => on[i]);
  if (!lit.length) return 'No depth is on: the sky is only the glow of the background. Switch one on to see its stars one by one.';
  const shells = tiers.map((pc, i) => ({ from: i === 0 ? 0 : tiers[i - 1], to: pc, on: on[i] }));
  const gaps = shells.filter((s, i) => !s.on && i < tiers.indexOf(lit[lit.length - 1]));
  const deepest = lit[lit.length - 1];
  const gapWords = gaps.map((s) => (s.from === 0 ? `within ${lyOf(s.to)} light-years` : `between ${lyOf(s.from)} and ${lyOf(s.to)} light-years`)).join(' and ');
  const cap = (t) => `${t[0].toUpperCase()}${t.slice(1)}`;
  return `Beyond ${lyOf(deepest)} light-years (${deepest} pc) the stars are not drawn one by one: their light is the glow of the background.${gaps.length ? ` ${cap(gapWords)} too: that depth is off.` : ''}`;
}
