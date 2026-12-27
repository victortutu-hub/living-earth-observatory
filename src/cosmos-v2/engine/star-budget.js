// COS-V2-12b: how many stars are drawn one by one, from the measured time of a frame. Pure (no DOM, no three.js). NOT DEPLOYED.
//
// The rest of the stars are drawn as summed light (lod-math.js), so the number changes the sharpness of the faintest stars, not the light.
// Only frames of a still view with nothing loading are timed (start of the frame to the GPU done). After WINDOW of them:
//   the slow frames (90th percentile) above HIGH ms: 10 % fewer stars, not under min;
//   below LOW ms: 10 % more, not over max, and never after it went down in this view (no going up and down);
//   between them, or at a limit: settled, nothing changes until reset() (another view, other tiers, another size).
// A step of 10 % moves the edge between points and summed light through the fade of the levels: no star appears or goes at once.
export const TIMING = Object.freeze({ high: 15.2, low: 11, window: 12, step: 0.1 });
export function createStarBudget({ max, min, timing = TIMING }) {
  let budget = max; let times = []; let lowered = false; let settled = false; let slow = null; let steps = 0;
  const at = (n) => { steps += 1; budget = n; return n; };
  return {
    /** One timed frame (ms). canShrink: false when fewer would change nothing (what must be drawn whole is already more). Returns the new number of stars, or null when it stays. */
    sample(ms, canShrink = true) {
      if (settled) return null; times.push(ms); if (times.length < timing.window) return null;
      times.sort((a, b) => a - b); slow = times[Math.floor(0.9 * (times.length - 1))]; times = [];
      if (slow > timing.high) { if (budget > min && canShrink) { lowered = true; return at(Math.max(min, Math.round(budget * (1 - timing.step)))); } }
      else if (slow < timing.low && budget < max && !lowered) return at(Math.min(max, Math.round(budget * (1 + timing.step))));
      settled = true; return null;
    },
    /** Another view: found again, starting from the number in use. */
    reset() { times = []; lowered = false; settled = false; },
    get settled() { return settled; },
    get state() { return { budget, settled, slowMs: slow, steps, lowered }; },
  };
}

/**
 * COS-V2-15: the number of stars while the camera moves: a moving frame costs more than a still one (the dust of the new place, the summed light), so
 * it has its own number, from the moving frames alone. At rest the number is that of the still view again; both ways glide.js brings the stars in and
 * out of the summed light over a fraction of a second, so none comes or goes at once and the light stays (docs/cosmos-v2-loading.md).
 * After `window` frames: the slow ones (90th percentile) above `high` ms: fewer, by how much too slow they are; below `low`: 5 % more.
 * The first number of a page: START of the still one, until frames were timed. It is kept from one movement to the next.
 */
export const MOVING = Object.freeze({ high: 15.2, low: 13.2, window: 8, start: 0.6, least: 0.7 });
export function createMovingBudget({ min, timing = MOVING }) {
  let share = timing.start; let times = []; let slow = null; let frames = 0;
  return {
    /** The number for a moving frame, when the still view has `still`. */
    of: (still) => Math.max(Math.min(min, still), Math.round(still * share)),
    /** One timed moving frame (ms). */
    sample(ms, still) {
      frames += 1; times.push(ms); if (times.length < timing.window) return; times.sort((a, b) => a - b); slow = times[Math.floor(0.9 * (times.length - 1))]; times = [];
      if (slow > timing.high) share = Math.max(min / Math.max(min, still), share * Math.max(timing.least, timing.high / slow)); else if (slow < timing.low) share = Math.min(1, share * 1.05);
    },
    get state() { return { share, slowMs: slow, frames }; },
  };
}
