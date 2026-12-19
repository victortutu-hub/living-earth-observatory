// INS-06: the direction of the first entry into "Inside the Sun" (~4 s). Pure: no DOM, no three.js.
//
// The camera moves slowly towards the disc, the core lights up first, then the shells open one after another from the
// inside out, with equal delays; a light depth of field (desktop only) follows the shell that opens. At t = 0 it is the
// page's own disc and at t = 1 the exploded view, exactly as without it: only the way between them is directed. The short
// entry and the way back do not use it. All of it is staging: nothing here is a measurement.

export const ease = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u < 0.5 ? 4 * u * u * u : 1 - ((-2 * u + 2) ** 3) / 2);
export const clamp01 = (u) => Math.min(1, Math.max(0, u));
const smooth = (a, b, x) => { const u = clamp01((x - a) / (b - a)); return u * u * (3 - 2 * u); };

/** Shares of the entry: the core lights up, then shell i opens from openFrom + i x delay, each for openFor. */
export const ENTRY = Object.freeze({ lightFrom: 0.03, lightTo: 0.2, openFrom: 0.2, openFor: 0.4, pullFor: 0.4, dolly: 0.14 });

/** The equal delay between two neighbouring shells (share of the entry). */
export const entryDelay = (count) => (count <= 1 ? 0 : (1 - ENTRY.openFrom - ENTRY.openFor) / (count - 1));

/** Progress 0..1 of shell i (0 = the core) at the entry's t: the core first, the outermost last. */
export const directedProgress = (t, index, count) => (t >= 1 ? 1 : ease(clamp01((t - ENTRY.openFrom - index * entryDelay(count)) / ENTRY.openFor)));

/** The light of the core, 0..1: full before any shell opens. */
export const ignition = (t) => smooth(ENTRY.lightFrom, ENTRY.lightTo, t);

/**
 * Opacity 0..1 of shell i: the core as it lights up, the disc's own shell there from the start (thin while the core
 * lights up behind it), the others as they open. `fade` is the scene's fade over the page.
 */
export function directedAppear(t, index, count, discIndex, fade) {
  const u = directedProgress(t, index, count);
  if (index === 0) return fade * ignition(t);
  if (index === discIndex) return fade * (1 - 0.8 * ignition(t) * (1 - u));
  return fade * clamp01(u * 1.6);
}

/**
 * The camera of the directed entry, from the plain one: poseAt(te) is the plain pose at te (0 the disc .. 1 the row).
 * First a slow dolly in, scaled about the disc's centre (which stays where it is on screen), then the pull back, done
 * when the core has arrived: no opened shell ever leaves the frame.
 */
export function directedPose(t, poseAt) {
  const te = t >= 1 ? 1 : clamp01((t - ENTRY.openFrom) / ENTRY.pullFor);
  const pose = poseAt(te);
  const gain = 1 + ENTRY.dolly * smooth(0, ENTRY.lightTo, t) * (1 - ease(te));
  return gain === 1 ? pose : { x: pose.x / gain, y: pose.y / gain, k: pose.k * gain };
}

/** Depth of field: how out of focus shell i is (0..1): the focus follows the opening shells, none at either end. */
export function entryBlur(t, index, count) {
  const amount = smooth(ENTRY.openFrom, 0.32, t) * (1 - smooth(0.82, 0.97, t));
  if (amount <= 0) return 0;
  const focus = (t - ENTRY.openFrom - ENTRY.openFor * 0.4) / (entryDelay(count) || 1);
  const at = Math.min(count - 1, Math.max(0, focus));
  return amount * Math.min(0.85, 0.2 * Math.abs(index - at));
}

/** Depth of field stays only while its measured GPU cost (median, ms per frame) is below this. */
export const DOF_BUDGET_MS = 2;
export const DOF_SAMPLES = 10;
/** The verdict on the samples (ms): null while there are too few of them. Pure. */
export function dofVerdict(samples) {
  if (samples.length < DOF_SAMPLES) return null;
  const sorted = samples.slice().sort((a, b) => a - b);
  const ms = sorted[Math.floor(sorted.length / 2)];
  return { ms, keep: ms < DOF_BUDGET_MS };
}
