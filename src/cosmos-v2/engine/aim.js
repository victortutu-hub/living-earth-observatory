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
    get ready() { return done; }, /** A few ms of it; true when it is there. */ step: (ms = 3) => done || go(clock() + ms),
    /** The star meant at a place of the screen (the list is finished first). */
    at(x, y, options) { if (!done) go(Infinity); return starMeant(list, x, y, options); },
  };
}
