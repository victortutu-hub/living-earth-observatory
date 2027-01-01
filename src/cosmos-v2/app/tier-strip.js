// COS-V2-10: the depth strip of the v2 app (Main.dc.html "Depth"): one button per tier built, each switched on or off. Pure: the
// state of the buttons and the line under them. COS-V2-11: the line says where the glow of the background takes over. The 300 pc tier only on a wide screen (it draws millions of stars).
// COS-V2-23: the menu "How far": light-years first (computed from the parsecs, rings.js lyOf), the parsecs small under them.
// COS-V2-25: a choice says how far: 978 light-years is every star out to there, never one depth without those before it. Only a link (?tiers=) can still leave one out, and the page then says so.
import { TIERS_PC } from '../engine/tiers.js';
import { lyOf } from './rings.js';

/** On at the start: only the 100 pc tier. */
export const DEFAULT_ON = Object.freeze(TIERS_PC.map((_, i) => i === 0));
/** The tiers a narrow screen does not offer, and why (said by the button). */
export const DESKTOP_ONLY = Object.freeze({ 2: `The stars out to ${lyOf(300)} light-years (300 pc) are millions: too many for a phone, so they are offered on a desktop only.` });

/** How far the stars go without a gap: the last depth on when all those before it are on too; else -1. */
export const reachOf = (on) => { const last = on.lastIndexOf(true); return on.slice(0, last + 1).every(Boolean) ? last : -1; };
/** The buttons: { pc, label, small (its parsecs, and what the last one is), on, chosen (the stars go exactly to there), pending (asked for, still loading: wanted), available, note, reason }. */
export function tierButtons(on, { narrow = false, wanted = null } = {}) {
  return TIERS_PC.map((pc, i) => {
    const reason = narrow && DESKTOP_ONLY[i] ? DESKTOP_ONLY[i] : null;
    return { pc, label: `${lyOf(pc)} light-years`, small: `${pc} pc${i === TIERS_PC.length - 1 && !reason ? ' · the edge of our data' : ''}`, on: Boolean(on[i]) && !reason, chosen: reachOf(on) === i && !reason, pending: wanted !== null && reachOf(wanted) === i && !reason, available: !reason, note: reason ? 'desktop only' : null, reason };
  });
}
/** The stars out to depth i: it and every depth before it, none after (a depth not offered is refused; the answer says why). Returns { on, refused }. */
export function chooseReach(on, i, { narrow = false } = {}) {
  if (narrow && DESKTOP_ONLY[i]) return { on: on.slice(), refused: DESKTOP_ONLY[i] };
  return { on: on.map((_, n) => n <= i), refused: null };
}
/** The tiers on, made valid for the screen (a narrow screen never has the 300 pc tier on). */
export function forScreen(on, { narrow = false } = {}) { return on.map((v, i) => Boolean(v) && !(narrow && DESKTOP_ONLY[i])); }
/** Where depths are, in words: "between 326 and 652 light-years and between 652 and 978 light-years". */
export const layerWords = (which, tiers = TIERS_PC) => tiers.flatMap((pc, i) => (!which[i] ? [] : [i === 0 ? `within ${lyOf(pc)} light-years` : `between ${lyOf(tiers[i - 1])} and ${lyOf(pc)} light-years`])).join(' and ');
/** The line under the strip: where the stars stop, and the gaps. */
export function stripCaption(on, tiers = TIERS_PC) {
  const lit = tiers.filter((_, i) => on[i]);
  if (!lit.length) return 'No depth is on: the sky is only the glow of the background. Switch one on to see its stars one by one.';
  const deepest = lit[lit.length - 1]; const gapWords = layerWords(tiers.map((pc, i) => !on[i] && pc < deepest), tiers);
  const cap = (t) => `${t[0].toUpperCase()}${t.slice(1)}`;
  return `Beyond ${lyOf(deepest)} light-years (${deepest} pc) the stars are not drawn one by one: their light is the glow of the background.${gapWords ? ` ${cap(gapWords)} too: that depth is off.` : ''}`;
}
