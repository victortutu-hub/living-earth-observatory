// COS-V2-23: which star a press means. The mouse and the finger miss by a little: of the stars near the press, the one that is near it, bright and has a name wins (select.js pickStar took
// the brightest one within 8 px, wherever it stood). The stars that can be meant are listed once for a view that stands still, a little in each frame; a press before that finishes the list. Pure but for the clock. NOT DEPLOYED.
import { PICK_MAX_MAG, apparentMag, missingOf, projectPoint } from './select.js';

/** reach: how far from the press a star may be (px; a finger: a circle of 44); mag: what a magnitude fainter costs (px); named: what a name is worth (px), less than the distance between two stars one can tell apart. */
export const AIM = Object.freeze({ mouse: Object.freeze({ reach: 12, mag: 2, named: 6 }), finger: Object.freeze({ reach: 22, mag: 3, named: 10 }) });
/**
 * The star meant at (x, y), or null. list: [{ k, x, y, mag, ring (a measurement is missing: it has a ring to aim at) }]; named(k) -> whether the page knows a name for it. A star with a ring is taken
 * when it is the nearest of all, as before.
 */
export function starMeant(list, x, y, { rule = AIM.mouse, named = () => false, maxMag = PICK_MAX_MAG } = {}) {
  let best = null; let ring = null; let nearest = Infinity;
  for (const s of list) {
    const d = Math.hypot(s.x - x, s.y - y); if (d > rule.reach) continue; if (s.ring && (!ring || d < ring.d)) ring = { s, d }; if (s.mag > maxMag) continue; if (d < nearest) nearest = d;
    const cost = d + rule.mag * s.mag - (named(s.k) ? rule.named : 0); if (!best || cost < best.cost) best = { s, cost };
  }
  return ring && ring.d <= nearest ? ring.s : best?.s ?? null;
}
/**
 * COS-V2-24: when a finger opens a star at once: alone under it, or brighter than every other by `clear` magnitudes (2.5: ten times) and within `near` px. Chosen on 12,000 simulated presses
 * (docs/cosmos-v2-star-panel.md): a smaller difference, or a bright star farther from the finger, opened another star than the one meant far more often.
 */
export const DIRECT = Object.freeze({ clear: 2.5, near: 10 }); export const OFFER_MOST = 9;
/** What a finger at (x, y) means: { open: star }, { offer: [stars, the likeliest first] } or null; the same order as starMeant: near, bright, with a name. */
export function fingerMeant(list, x, y, { rule = AIM.finger, named = () => false, maxMag = PICK_MAX_MAG, lit = () => true } = {}) {
  const near = list.filter((s) => Math.hypot(s.x - x, s.y - y) <= rule.reach && lit(s.k)).map((s) => ({ s, d: Math.hypot(s.x - x, s.y - y) })); const seen = near.filter((c) => c.s.mag <= maxMag); const nearest = Math.min(...seen.map((c) => c.d)); // Infinity when none is seen
  const ring = near.filter((c) => c.s.ring && c.d <= nearest).sort((a, b) => a.d - b.d)[0] ?? null; const all = ring && !seen.includes(ring) ? [ring, ...seen] : seen; if (!all.length) return null; if (all.length === 1) return { open: all[0].s };
  const [first, second] = all.slice().sort((a, b) => a.s.mag - b.s.mag); if (second.s.mag - first.s.mag >= DIRECT.clear && first.d <= DIRECT.near) return { open: first.s };
  const cost = (c) => (c === ring ? -Infinity : c.d + rule.mag * c.s.mag - (named(c.s.k) ? rule.named : 0)); return { offer: all.sort((a, b) => cost(a) - cost(b)).slice(0, OFFER_MOST).map((c) => c.s) };
}
/** stars: the arrays of the stars; frame() -> { ranges, vp, width, height, eye } of the picture as it is now. */
export function createAim({ stars, frame, clock = () => performance.now() }) {
  let list = []; let way = null; let done = false;
  function go(until) {
    way ??= { ...frame(), part: 0, k: null }; const { ranges, vp, width, height, eye } = way; const p = stars.position;
    for (; way.part < ranges.length; way.part += 1, way.k = null) {
      const r = ranges[way.part]; way.k ??= r.first; const end = r.first + r.count;
      while (way.k < end) {
        const stop = Math.min(end, way.k + 2048);
        for (let k = way.k; k < stop; k += 1) {
          const mag = apparentMag(stars, k, eye); const ring = missingOf(stars, k).length > 0; if (mag > PICK_MAX_MAG && !ring) continue;
          const s = projectPoint(vp, p[k * 3], p[k * 3 + 1], p[k * 3 + 2], width, height); if (s && s.x > -30 && s.x < width + 30 && s.y > -30 && s.y < height + 30) list.push({ k, x: s.x, y: s.y, mag, ring });
        }
        way.k = stop; if (clock() > until && (way.k < end || way.part < ranges.length - 1)) return false;
      }
    }
    done = true; return true;
  }
  return {
    /** The picture changed: the list is made again. */
    stale() { if (way || done) { list = []; way = null; done = false; } },
    get ready() { return done; }, /** COS-V2-24: the whole list, finished. */ all() { if (!done) go(Infinity); return list; }, /** A few ms of it; true when it is there. */ step: (ms = 3) => done || go(clock() + ms),
    /** The star meant at a place of the screen (the list is finished first). */
    at(x, y, options) { if (!done) go(Infinity); return starMeant(list, x, y, options); },
    /** COS-V2-24: what a finger means there. */ finger(x, y, options) { if (!done) go(Infinity); return fingerMeant(list, x, y, options); },
  };
}
