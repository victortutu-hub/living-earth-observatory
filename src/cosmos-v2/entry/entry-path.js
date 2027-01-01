// COS-V2-22: the entrance from the portal into Living Cosmos, the calculations. Pure: functions of time, no DOM, no three.js, no request, no clock of its own. NOT DEPLOYED.
// 0 to 2.45 s: the gates of the first page go away (step-back.js, on that page). From second 2 on the picture is that of the Cosmos page itself: the Sun alone, then "Light as time"
// (app/light-time.js, whose second 0 is second 2 here), then the opening view. Interpretive: the retreat is staged; the stars and their order are data.
import { createLightTime, smooth } from '../app/light-time.js';

/** Seconds. The phases of the approved mockup (docs/design/cosmos-v2/entry-living-cosmos-2026-12-30.jpg). COS-V2-23: everything of the first page but the gates is dark at `textsOut`, and the gates begin to get smaller at
 * `goes` (COS-V2-25: `skipOut`: "Skip" goes, before the commands come where it stands): before, they left their shape behind them, dark, in the lines and the light of a page that was still there, and passed over their own names. */
export const ENTRY = Object.freeze({ end: 9.6, away: 2.45, textsOut: 0.3, goes: 0.25, proteinOut: Object.freeze([0.35, 1.25]), sun: 2, shown: 0.3, grow: 3.05, grown: 7.55, skipOut: 8.8, controls: Object.freeze([9.1, 9.5]), here: Object.freeze([2.15, 2.6, 3.05, 3.45]) });
/** How much smaller the gates get: e^-depth, about a hundredth: the Earth becomes a point. */
const AWAY_DEPTH = 4.6;
const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** What is left of the first page at second t. scale: of the gates, around the middle of the screen; middle: how far the Earth has gone to the very middle; the rest: opacities. */
export function stepBack(t) {
  const u = clamp01((t - ENTRY.goes) / (ENTRY.away - ENTRY.goes)) ** 0.9; const s = u * u * (3 - 2 * u);
  return { scale: Math.exp(-AWAY_DEPTH * s), middle: smooth(1.2, 2, t), veil: smooth(0, ENTRY.textsOut, t), protein: 1 - smooth(...ENTRY.proteinOut, t), earth: 1 - smooth(ENTRY.sun, ENTRY.away, t), page: smooth(ENTRY.sun, ENTRY.sun + ENTRY.shown, t) };
}
/** Where a gate stands: its place { x, y } (px from the middle of the screen, at the start) -> { x, y, scale }. */
export const gateAt = (place, t, earth) => { const { scale, middle } = stepBack(t); const k = scale * (earth ? 1 - middle : 1); return { x: place.x * k, y: place.y * k, scale }; };

const scene = createLightTime({ maxPc: 100, stops: [] });
/** The share of "Light as time" (0 to 1) at second t: without slowings it lasts exactly what is left of the entrance. */
export const lightShare = (t) => { const s = clamp01((t - ENTRY.sun) / (scene.ms / 1000)); return s > 1 - 1e-9 ? 1 : s; };
/** What the page shows at second t, beside the scene: the mark of the Sun, "You are here", the commands. */
export const pageAt = (t) => ({ share: lightShare(t), sun: scene.at(lightShare(t)).sun, here: smooth(ENTRY.here[0], ENTRY.here[1], t) * (1 - smooth(ENTRY.here[2], ENTRY.here[3], t)), controls: smooth(...ENTRY.controls, t) });

/** The short one: the same path, played faster (as the flight to Living Sun after the first of the session): [seconds played, second of the path]. */
export const SHORT = Object.freeze([[0, 0], [0.6, 2], [0.75, 3.05], [1.45, 7.55], [2, 9.6]]);
export const shortTime = (played) => { const l = SHORT; for (let i = 1; i < l.length; i += 1) if (played < l[i][0]) { const [a, b] = [l[i - 1], l[i]]; return a[1] + ((b[1] - a[1]) * Math.max(0, played - a[0])) / (b[0] - a[0]); } return ENTRY.end; };
export const shortPlayed = (t) => { const l = SHORT; for (let i = 1; i < l.length; i += 1) if (t < l[i][1]) { const [a, b] = [l[i - 1], l[i]]; return a[0] + ((b[0] - a[0]) * Math.max(0, t - a[1])) / (b[1] - a[1]); } return l.at(-1)[0]; };

export const WAIT = Object.freeze({ signS: 0.2, saidS: 10, stepS: 0.1 });
/**
 * The time of the page's part. It stands still at `grow` until everything is there (allow()), however long that takes, and goes on from exactly there; a frame that comes late, or a tab
 * that was hidden, counts as stepS at most: the time never jumps. -> { t, waited (s, only while the tab was seen), waiting, done, step(seconds), allow() }
 */
export function createEntryClock({ short = false, from = ENTRY.sun } = {}) {
  let played = short ? shortPlayed(from) : from; let allowed = false; let waited = 0; let waiting = false; const at = () => (short ? shortTime(played) : Math.min(ENTRY.end, played)); const gate = short ? shortPlayed(ENTRY.grow) : ENTRY.grow;
  return {
    get t() { return at(); }, get waited() { return waited; }, get waiting() { return waiting; }, get done() { return at() >= ENTRY.end; }, allow() { allowed = true; },
    step(seconds) { const d = Math.min(WAIT.stepS, Math.max(0, seconds)); if (!allowed && played + d >= gate) { waited += Math.min(1, d + Math.max(0, seconds - d)); waiting = true; played = gate; return at(); } waiting = false; played += d; return at(); },
  };
}
const MB = (b) => (b / 1e6).toFixed(1);
/** What is said while it waits: { share (0 to 1) of what the start reads | null, sign, text (after 10 s) | null }. */
export function waitWords(waited, got, all) {
  return { sign: waited > WAIT.signS, share: all > 0 ? clamp01(got / all) : null, text: waited >= WAIT.saidS ? `The stars are still on their way${all > 0 ? `: ${MB(Math.min(got, all))} of ${MB(all)} MB` : ''}. The network is slow.` : null };
}

export const SESSION_KEY = 'living-cosmos:entry-seen';
/** The whole entrance once per session, then the short one; reduced motion: only the light changes. A storage that refuses: the whole one. ?entryMode=full|short|light forces one. */
export function entryMode({ storage = () => globalThis.sessionStorage, search = '', reduced = false } = {}) {
  const forced = new URLSearchParams(search).get('entryMode'); if (['full', 'short', 'light'].includes(forced)) return forced; if (reduced) return 'light';
  try { const s = storage(); if (s.getItem(SESSION_KEY)) return 'short'; s.setItem(SESSION_KEY, '1'); } catch (_) { /* nothing is kept: the whole one */ } return 'full';
}
/** ?entry=1&t=<seconds>: the second to draw, 0 to 9.6; null: nothing is filmed. */
export const filmedAt = (q) => (q.has('entry') && q.get('t') !== null && Number.isFinite(Number(q.get('t'))) ? Math.min(ENTRY.end, Math.max(0, Number(q.get('t')))) : null);

export const MESSAGE = 'living-cosmos';
