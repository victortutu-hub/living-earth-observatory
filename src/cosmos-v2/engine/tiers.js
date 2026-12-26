// COS-V2-10: the depth tiers of Living Cosmos v2 as shells around the Sun (Tier.dc.html: the 200 pc tier holds the stars "between 100
// and 200 pc"), each switched on or off. Pure (no DOM, no three.js). NOT DEPLOYED (the engine of Living Cosmos v2, COS-V2-10).
//
// The tiers are drawn from ONE built set (the level format of tools/cosmos-tiles-build.mjs, 300 pc): a star is drawn only when its
// distance from the Sun is in a tier that is on (the star shader, lod.js setShells). A cube of the octree is
//   - 'hidden'  when it lies only in tiers that are off: not chosen, not loaded, no summed light;
//   - 'normal'  when it lies only in tiers that are on: the level of detail as always (its summed light is all inside them);
//   - 'whole'   when it crosses the edge between a tier that is on and one that is off: its summed light cannot be split by distance
//               (the light is stored per level of the whole cube), so it is never summed: every star of it is loaded and drawn one by
//               one, and the shader keeps those inside the tiers that are on. Exact; it costs stars, counted by the app.
/** The outer radius of each tier (pc). The last tier holds everything beyond the one before it (the data end at its radius). */
export const TIERS_PC = Object.freeze([100, 200, 300]);

/** The tier of a distance from the Sun: 0 below 100 pc, 1 below 200 pc, 2 beyond (the last tier is open). */
export function tierOfDistance(d, tiers = TIERS_PC) {
  for (let i = 0; i < tiers.length - 1; i += 1) if (d < tiers[i]) return i;
  return tiers.length - 1;
}
/** The nearest and the farthest distance from the Sun of the points of a cube (centre, half side). */
export function cubeDistances(center, half) {
  let near = 0; let far = 0;
  for (let a = 0; a < 3; a += 1) {
    const lo = center[a] - half; const hi = center[a] + half;
    const n = Math.max(lo, 0, -hi); near += n * n;
    const f = Math.max(Math.abs(lo), Math.abs(hi)); far += f * f;
  }
  return [Math.sqrt(near), Math.sqrt(far)];
}
/** The tiers a cube touches (indices, in order). */
export function tiersOfCube(center, half, tiers = TIERS_PC) {
  const [near, far] = cubeDistances(center, half); const out = [];
  for (let i = 0; i < tiers.length; i += 1) {
    const lo = i === 0 ? 0 : tiers[i - 1]; const hi = i === tiers.length - 1 ? Infinity : tiers[i];
    if (near < hi && far >= lo) out.push(i);
  }
  return out;
}
/** 'hidden' | 'normal' | 'whole' for a cube, given which tiers are on (booleans, one per tier). */
export function cubeState(center, half, on, tiers = TIERS_PC) {
  const touched = tiersOfCube(center, half, tiers);
  const lit = touched.filter((i) => on[i]).length;
  if (lit === 0) return 'hidden';
  return lit === touched.length ? 'normal' : 'whole';
}
/** True when every tier is on: the drawing is exactly that of the full set (the probe's). */
export const allOn = (on) => on.every(Boolean);
