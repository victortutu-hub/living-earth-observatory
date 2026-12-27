// COS-V2-10: the depth strip of the v2 app (Main.dc.html "Depth"): one button per tier built, each switched on or off. Pure: the
// state of the buttons and the line under them. COS-V2-11: the line says where the glow of the background takes over. The 300 pc tier only on a wide screen (it draws millions of stars).
import { TIERS_PC } from '../engine/tiers.js';

/** On at the start: only the 100 pc tier. */
export const DEFAULT_ON = Object.freeze(TIERS_PC.map((_, i) => i === 0));
/** The tiers a narrow screen does not offer, and why (said by the button). */
export const DESKTOP_ONLY = Object.freeze({ 2: 'With the 300 pc tier the set holds 6.35 million stars: too many for a phone, so it is offered on a desktop only.' });

/** The buttons: { pc, label, on, available, note, reason }. */
export function tierButtons(on, { narrow = false } = {}) {
  return TIERS_PC.map((pc, i) => {
    const reason = narrow && DESKTOP_ONLY[i] ? DESKTOP_ONLY[i] : null;
    return { pc, label: `${pc} pc`, on: Boolean(on[i]) && !reason, available: !reason, note: reason ? 'desktop only' : null, reason };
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
  if (!lit.length) return 'No tier is on: the sky is only the glow of the background. Switch a tier on to see its stars one by one.';
  const shells = tiers.map((pc, i) => ({ from: i === 0 ? 0 : tiers[i - 1], to: pc, on: on[i] }));
  const gaps = shells.filter((s, i) => !s.on && i < tiers.indexOf(lit[lit.length - 1]));
  const deepest = lit[lit.length - 1];
  const gapWords = gaps.map((s) => (s.from === 0 ? `within ${s.to} pc` : `between ${s.from} and ${s.to} pc`)).join(' and ');
  const cap = (t) => `${t[0].toUpperCase()}${t.slice(1)}`;
  return `Beyond ${deepest} pc the stars are not drawn one by one: their light is the glow of the background.${gaps.length ? ` ${cap(gapWords)} too: that tier is off.` : ''}`;
}
