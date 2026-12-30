// COS-V2-03: the level-of-detail drawing of the probe (three.js WebGPURenderer + TSL; the same renderer forced to WebGL2 for
// the comparison). NOT DEPLOYED (the engine of Living Cosmos v2, COS-V2-10): not linked from any page.
//
// Every block of the tiles (tiles.js) is one instanced mesh over its own part of the star arrays, uploaded once. Each
// frame the CPU chooses (lod-math.js chooseLevels) how many stars of each cube are drawn as streaks: stars [0, K_j)
// whole, [K_j, K_j+1) at the weight f (the fade), the rest as their summed light, one soft gaussian per octant of the cube, its
// light exactly (1 - f) x the light of the stars from K_j on + f x the light of the stars from K_j+1 on. The near block (25 pc)
// is always drawn star by star. mode 'all': every star as a streak, no summed light (the reference).
import * as THREE from '../../../lib/three@0.185.1/build/three.webgpu.js';
import { PER_LEVEL, cameraFrame, chooseLevels, diffuseAt, dimming, screenLightOf, shareReached, starLightAt, summariseBlock } from './lod-math.js';
import { streakMaterial } from './streaks.js';
import { LINE_KEYS, agAt, colourAt, correctedDust, createDustSchedule, createLineCache, integrateA0Path, methodWeight, nearestColour, raySphere, reddeningAt } from './dust-grid.js';
import { createDustCompute, densityMesh, dustTexture } from './dust-gpu.js';
import { DUST_ATTR } from './levels.js';
import { TIERS_PC, allOn, cubeState, tierOfDistance } from './tiers.js';
import { SKY_STAR_PC } from './background.js';
import { EYE, FLUX_PER_LEVEL, diffuseFluxAt, fluxOfG, lumaOf, transmission } from './light.js';
import { fluxStarMaterial } from './star-flux.js';
import { createHdrPipeline } from './hdr.js';
import { createStarGroups } from './star-groups.js';
import { glide } from './glide.js';

const { Fn, float, vec2, vec3, vec4, uniform, select, positionGeometry, modelViewMatrix, cameraProjectionMatrix, varying, attribute, instanceIndex,
  exp, max, mix, dot, length, texture, uint, atan, asin, clamp, normalize, positionWorld, cameraPosition, fract, pow } = THREE.TSL;
const SUN = Object.freeze([0, 0, 0]);
/**
 * COS-V2-09c: the lines camera -> octant centre of the summed light integrated again in one frame, at most (the rest keep the line of
 * an earlier place of the camera until their turn: no frame does them all at once). The leaves take turns (the loop starts where the
 * last frame's work stopped), so every octant is redone within ceil(octants / ABSORB_PER_FRAME) frames.
 */
export const ABSORB_PER_FRAME = 64;
/**
 * COS-V2-09c: the stars of the camera pass computed in one frame, at most: a pass over more stars is spread over the next frames (the
 * stars not reached yet keep the values of the camera's last place; stars that never had one show 08b, written by the Sun pass).
 */
export const GPU_STARS_PER_FRAME = 393216;
/** COS-V2-14: the same for the grouped drawing (the app): fewer a frame, so that a moving camera keeps under 16.7 ms; every star of 2 million is reached in 8 frames. */
export const GPU_STARS_PER_FRAME_GROUPED = 262144;
/** COS-V2-14: where a pass goes on when the ranges changed: the place, in the stars of `ranges` taken in order, of the first star not before `star`. */
export function cursorAt(ranges, star) {
  let n = 0; for (const [first, count] of ranges) { if (star < first + count) return n + Math.max(0, star - first); n += count; }
  return 0;
}
/** The part [cursor, cursor + n) of the stars of the ranges ([first, count] each, taken in order, from the start again after the end). */
export function rangesPart(ranges, total, cursor, n) {
  const out = []; let left = n; let skip = cursor % total;
  let r = 0; while (r < ranges.length && skip >= ranges[r][1]) { skip -= ranges[r][1]; r += 1; }
  while (left > 0 && total > 0) {
    if (r >= ranges.length) { r = 0; skip = 0; }
    const [first, count] = ranges[r]; const take = Math.min(count - skip, left);
    if (take > 0) out.push([first + skip, take]);
    left -= take; skip = 0; r += 1;
  }
  return out;
}
const BLOB_REACH = 3; // a blob is drawn out to 3 sigma; its amplitude counts what lies beyond (exp(-4.5))
const BLOB_KEPT = 1 - Math.exp(-0.5 * BLOB_REACH * BLOB_REACH);
const BLOB_MIN_PX = 1; // a blob is never narrower than 1 px (its light is kept)
const NEAR_Z = 1e-3;
export const TILE_PX = 32; // screenLight: the light is also summed in squares of 32 x 32 pixels
export const DEBUG_TINT = Object.freeze({ whole: [0.25, 0.85, 1.0], fading: [1.0, 0.85, 0.2], summed: [1.0, 0.3, 0.75] });
/**
 * ?debug=1 (a diagnostic view, not a picture of the sky): the stars drawn whole cyan, fading yellow; WHERE light is summed, a
 * magenta mask of fixed strength (not how much: the summed light of faint stars is too faint to see); the edges of the cubes
 * that cross the galactic plane (a slice, so the edges do not pile up), from magenta (all summed) to green (all drawn as stars).
 */
export const DEBUG_MASK = 0.035;
const DEBUG_EDGE_WHOLE = [0.3, 1.0, 0.35];
const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
const BOX_LIGHT = 0.8;

/**
 * COS-V2-07: certainty — true: a star whose distance is uncertain is drawn soft and spread by its relative error (math.js
 * certaintySpread), not elongated; false: today's streaks (?certainty=0, for comparison).
 */
/**
 * COS-V2-09: dust (null: none, the stars as their attributes say) — { grid (dust-grid.js makeGrid, the same values as the
 * texture), halfBits (Uint16Array: the grid as half floats, the GPU copy), lut (colourTable), steps (the most steps of a line) }:
 * COS-V2-09b: the stars are as observed (the dust of the Sun-star line, 08b; stars.dustAttr: x0, DUST_CODE, A_G and E of 08b); every
 * star gets the differential correction of the line from the camera (dust-gpu.js createDustCompute: computed only when the
 * camera moves by more than MOVE_VOXELS of a voxel or the stars drawn change), and the summed light of a cube (observed) the same
 * correction on the line to the centre of each octant (diffuseAt absorb, kept until the camera moves), clipped at the light with the
 * dust taken away. setDustOn(false) draws the same stars without the dust (the conservation check). densityView: the haze of
 * ?dustview=density (dust-gpu.js densityMesh) inside the sphere of the stars (sphereRadius: the radius of the tiles loaded).
 * The camera line needs the WebGPU backend (compute passes).
 * COS-V2-10, shells (true: the app of v2; the probe never asks it, so its shader and its choice stay as they were): setShells(on) keeps
 * only the stars whose distance from the Sun is in a tier that is on (tiers.js), in the shader, and marks the cubes hidden or whole.
 * COS-V2-12, light: 'physical' (the app) — flux added linearly in an HDR image, then one conversion for the screen (light.js, star-flux.js, hdr.js);
 * 'compressed' (the lab probe only): the light of the probe since COS-V2-03, flux^0.65 star by star. hdr: 'auto' (half floats) | 'half' | 'float', the numbers of that image.
 * COS-V2-14, grouped (true: the app; the lab probe never asks it): the stars of every cube drawn by one command (star-groups.js), the same stars, weights and material.
 */
export async function createLodRenderer({ canvas, backend, dpr, width, height, debug = false, certainty = false, dust = null, densityView = false, sphereRadius = null, shells = false, light = 'compressed', hdr = 'auto', timestamps = true, grouped = false }) {
  const physical = light === 'physical';
  if (grouped && !physical) throw new Error('the grouped drawing is written for the physical light');
  if (physical && (!certainty || debug || densityView)) throw new Error('the physical light is drawn with the certainty of the stars, without the diagnostic views');
  if (backend === 'webgpu' && !navigator.gpu) throw new Error('WebGPU is not available in this browser');
  if (dust && backend !== 'webgpu') throw new Error('the dust of the camera line is computed in compute passes: it needs ?backend=webgpu (use ?dustpath=sun or ?dust=0 with webgl2)');
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, alpha: false, forceWebGL: backend === 'webgl2', trackTimestamp: timestamps, powerPreference: 'high-performance' });
  await renderer.init(); let ended = false; let onLost = null; renderer.onDeviceLost = (e) => { if (!ended) onLost?.(new Error(e?.message || e?.reason || 'the device was lost')); }; // COS-V2-22
  const actual = renderer.backend.isWebGPUBackend ? 'webgpu' : 'webgl2';
  if (actual !== backend) { renderer.dispose(); throw new Error(`asked for ${backend}, the renderer gave ${actual}`); }
  renderer.setPixelRatio(dpr); renderer.setSize(width, height, false);
  renderer.outputColorSpace = physical ? THREE.LinearSRGBColorSpace : THREE.SRGBColorSpace; // physical: hdr.js writes the sRGB values itself
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(0x000000, 1);
  let bufferW = Math.round(width * dpr); let bufferH = Math.round(height * dpr);

  const camera = new THREE.PerspectiveCamera(45, width / height, 1e-4, 5000);
  camera.up.set(0, 0, 1);
  const scene = new THREE.Scene();
  const uViewport = uniform(new THREE.Vector2(bufferW, bufferH));
  const uDpr = uniform(dpr);
  const uFocal = uniform(1); // px of the drawing buffer per unit of tan

  // ---- The streaks: one material for every block; the block's level and fade are uniforms of the object.
  const uKFull = uniform(0).onObjectUpdate(({ object }) => object.userData.kFull);
  const uFade = uniform(1).onObjectUpdate(({ object }) => object.userData.fade);
  const whole = float(instanceIndex).lessThan(uKFull);
  // COS-V2-09: the dust grid as a 3D texture, the switch (1: the dust drawn). COS-V2-09b: the global index of a star (its block's first
  // star + the instance) to read what the compute passes kept for it.
  const uDustOn = uniform(1); let dustOn = Boolean(dust);
  // COS-V2-15: the grid may come after the first pictures (dust.pending): until then every star has the dust of the Sun-star line (08b, in its record),
  // then the camera line comes in by its share, 0 to 1 (setDustShare); at 1 the numbers are those of COS-V2-09c, bit for bit.
  let dustPending = Boolean(dust?.pending); let dustShare = dustPending ? 0 : 1; const uDustShare = uniform(dustShare);
  // COS-V2-15: the share of the finished picture (background.js map of the tiers on, its points, the stars and their summed light) against the first one (all the light in a small map).
  const uSkyShare = uniform(1);
  // COS-V2-17: what the flight to the diagram takes out of the sky (diagram-stars.js; 1: nothing): uField everything that stays behind, uHanded the stars that leave (those within 100 pc, the Sun, the figure).
  const uField = uniform(1); const uHanded = uniform(1);
  // COS-V2-19: the star the camera stands in (its number; NO_HOST: none) and the light it keeps: beside a star its light is all there would be to see.
  const NO_HOST = 0xffffffff; const uHost = uniform(NO_HOST, 'uint'); const uHostKeep = uniform(1); const uHostAt = uniform(new THREE.Vector3()); const uHostNear = uniform(0); const hostKeep = (k, pos) => select(k.equal(uHost).or(length(pos.sub(uHostAt)).lessThan(uHostNear)), uHostKeep, float(1)); // uHostNear (pc): what stands closer to it goes with it, how far it is not being known
  // COS-V2-20: uEye the view as the eye sees it (light.js EYE), uDim what it leaves of the light that is no single star (the sky map and the summed light of the cubes); "Light as time": uReach how far
  // from the Sun its light has come (pc: a star beyond is not lit, one within has all its light), uBehind the share of the background (the map and its points).
  const uEye = uniform(0); const uDim = uniform(1); const uReach = uniform(1e9); const uBehind = uniform(1);
  const uFirst = uniform(0, 'uint').onObjectUpdate(({ object }) => object.userData.first ?? 0);
  const dustTex = dust ? dustTexture(dust.grid.n, dust.halfBits) : null;
  const maxSteps = dust?.steps;
  let dustGpu = null; let starMaterial = null; let groups = null; let groupMesh = null;
  // COS-V2-10: which tiers are on (1 / 0, one per tier of TIERS_PC), for the shader's test of every star's distance from the Sun.
  const uTierOn = shells ? TIERS_PC.map(() => uniform(1)) : null;
  const tierKeep = (pos) => {
    const d = length(pos); let keep = uTierOn[TIERS_PC.length - 1];
    if (physical) keep = keep.mul(uField); for (let i = TIERS_PC.length - 2; i >= 0; i -= 1) keep = select(d.lessThan(TIERS_PC[i]), physical ? uTierOn[i].mul(i === 0 ? uHanded : uField) : uTierOn[i], keep);
    return physical ? keep.mul(select(d.lessThanEqual(uReach), float(1), float(0))) : keep;
  };
  const PER = physical ? FLUX_PER_LEVEL : PER_LEVEL; const diffuse = physical ? diffuseFluxAt : diffuseAt; const dim = physical ? transmission : dimming;
  const amount = physical ? (o, p) => lumaOf(o[p], o[p + 1], o[p + 2]) : (o, p) => o[p] + o[p + 1] + o[p + 2];
  const post = physical ? createHdrPipeline({ renderer, width: bufferW, height: bufferH, type: hdr }) : null;
  const overlay = physical ? new THREE.Scene() : null; // drawn over the finished image: annotations, never light
  const makeStarMaterial = () => {
    const k = groups ? groups.k : instanceIndex.add(uFirst);
    const position = dustGpu ? dustGpu.positionNode(k) : groups ? groups.position : attribute('i_position', 'vec3');
    if (groups) return fluxStarMaterial({ position, range: groups.range, colour: groups.colour, absG: groups.absG, viewport: uViewport, dpr: uDpr, weight: (shells ? groups.weight.mul(tierKeep(position)) : groups.weight).mul(uSkyShare).mul(hostKeep(k, position)), eye: uEye, exposure: post.uExposure, store: post.uStore, dust: dustGpu ? { nodes: (aColour) => dustGpu.starNodes(k, uDustOn, aColour, uDustShare) } : null });
    const weight = shells ? select(whole, float(1), uFade).mul(tierKeep(position)) : select(whole, float(1), uFade);
    if (physical) return fluxStarMaterial({ position, range: attribute('i_range', 'vec2'), colour: attribute('i_colour', 'vec4'), absG: attribute('i_absG', 'float'), viewport: uViewport, dpr: uDpr, weight, exposure: post.uExposure, store: post.uStore, dust: dustGpu ? { nodes: (aColour) => dustGpu.starNodes(k, uDustOn, aColour) } : null });
    return streakMaterial({
      position, range: attribute('i_range', 'vec2'), colour: attribute('i_colour', 'vec4'), absG: attribute('i_absG', 'float'),
      viewport: uViewport, dpr: uDpr, weight,
      debugTint: debug ? select(whole, vec3(...DEBUG_TINT.whole), vec3(...DEBUG_TINT.fading)) : null,
      certainty, dust: dustGpu ? { nodes: (aColour) => dustGpu.starNodes(k, uDustOn, aColour) } : null,
    });
  };
  // with dust the place of a star is read from the dust buffers (gPos), not from a per-block attribute
  const STAR_ATTRS = dust ? [['i_range', 2], ['i_colour', 4], ['i_absG', 1]] : [['i_position', 3], ['i_range', 2], ['i_colour', 4], ['i_absG', 1]];
  // ---- COS-V2-09b: when the dust is computed again (dust-grid.js createDustSchedule; schedule.camera: the place of the camera
  // pass, null before the first). sunPending: ranges of stars whose records arrived, their Sun line not computed yet.
  const schedule = dust ? createDustSchedule(dust.grid) : null; let sunPending = [];
  const dustStats = { cameraPasses: 0, cameraDispatches: 0, sunPasses: 0, cameraThreads: 0, sunThreads: 0, blobsClipped: 0, blobsBrightened: 0 };
  // COS-V2-09c: the camera pass under way: { camera, w, ranges, total, cursor, left } (left: stars still to do for this camera place)
  let camJob = null;
  /**
   * The summed light of an octant (COS-V2-09b, COS-V2-09c). Per (leaf, level, octant) key:
   *   lines   the A0 of the grid line dust camera -> octant centre and Sun -> octant centre (dust-grid.js createLineCache):
   *           after a move the camera lines are integrated again at most ABSORB_PER_FRAME a frame (stale meanwhile: counted)
   * diff (the correction, on the observed light): dA = A_G(grid, camera) - A_G(grid, Sun), dE the same, at the colour of the observed
   *   light: light x dimming(dA) (above 1 when the camera's line holds less dust), colour x colourAt(x + dE) / colourAt(x);
   * grid (the plain grid of COS-V2-09, on the light with the dust taken away): A_G(grid, camera) and E(grid, camera), at its colour.
   * The light drawn is w x diff (clipped, below) + (1 - w) x grid, w = methodWeight(dust camera).
   */
  let absorbCursor = 0;
  const lines = dust ? createLineCache((from, to) => integrateA0Path(dust.grid, from, to, maxSteps), ABSORB_PER_FRAME) : null;
  const absorbDiff = new Array(dust ? LINE_KEYS : 0); const absorbGrid = new Array(dust ? LINE_KEYS : 0);
  const absorbOf = (cache, leafIndex, j, kind) => (x, y, z, r, g, b, o) => {
    const key = (leafIndex * 64 + j) * 8 + o;
    const a0c = lines.camera(key, schedule.camera, x, y, z, leafIndex);
    const a0s = kind === 'diff' ? lines.sun(key, x, y, z, leafIndex) : 0;
    const hit = cache[key];
    if (hit && hit.a0c === a0c && hit.a0s === a0s && hit.r === r && hit.g === g && hit.b === b) return hit.res;
    let res = { tau: 1, f: [1, 1, 1] };
    const x0 = nearestColour(dust.lut, [r, g, b]);
    if (x0 !== null) {
      const dA = agAt(x0, a0c, false) - agAt(x0, a0s, false); const dE = reddeningAt(x0, a0c, false) - reddeningAt(x0, a0s, false);
      const c0 = colourAt(dust.lut, x0); const c1 = colourAt(dust.lut, x0 + dE);
      res = { tau: dim(dA), f: c0.map((v, k) => (v > 0 ? c1[k] / v : 1)) };
    }
    cache[key] = { a0c, a0s, r, g, b, res }; return res;
  };
  // the summed light of a leaf as drawn, kept while the camera is exactly where it was and its lines are those of the current camera
  // place (a still camera does no blob work once every line is redone): key leaf, value { px, py, pz, j, f, dpr, w, gen, a, b, ... }
  const blobCache = new Map();
  let passesTimed = 0; // the compute passes counted at the last gpuComputeMs()
  // which octants of a leaf are held at their light with the dust taken away (the CLIP below), decided again when its lines change
  // (or the leaf's level changes): key leaf, value { j, two, mask }
  const clipCache = new Map();
  const densityObj = densityView && dust ? densityMesh(dustTex, { radius: sphereRadius, half: dust.grid.half }) : null;
  if (densityObj) scene.add(densityObj);
  /** Runs the passes that are due (before a frame is drawn). */
  function flushDust(all = false) {
    if (!dustGpu) return; // while the grid is on its way the Sun pass gives every star the dust of its record (the integral through an empty grid is not used)
    if (sunPending.length) { dustStats.sunThreads += dustGpu.runSun(renderer, sunPending); dustStats.sunPasses += 1; sunPending = []; schedule.force();
      // COS-V2-12, 12b: three writes a new buffer whole and keeps the ranges asked for it; the next upload would then write them again, with
      // the Sun line of those stars back at 0 (their dust counted twice near the Sun). They are up by now: forgotten (checkDustFresh;
      // docs/cosmos-dust-validation.md, COS-V2-12b: what the defect touched).
      for (const attr of [dustGpu.gPos, dustGpu.gDust]) attr.clearUpdateRanges();
    }
    if (dustPending) return;
    if (schedule.take()) {
      const ranges = schedule.ranges; const total = ranges.reduce((a, r) => a + r[1], 0);
      // the same stars as the pass under way: go on from where it is (so every star is reached in turn while the camera keeps moving)
      const same = camJob && camJob.ranges === ranges;
      // COS-V2-14: while the camera moves the ranges change at every frame: the pass goes on from the star it had reached, else the last stars
      // would keep the dust of an old place for as long as the camera moves
      const cursor = same ? camJob.cursor : grouped && camJob?.next !== undefined ? cursorAt(ranges, camJob.next) : 0;
      camJob = { camera: schedule.camera.slice(), w: methodWeight(schedule.camera), ranges, total, cursor, left: total };
      dustStats.cameraPasses += 1;
    }
    while (camJob && camJob.left > 0) {
      const n = Math.min(camJob.left, all ? camJob.left : grouped ? GPU_STARS_PER_FRAME_GROUPED : GPU_STARS_PER_FRAME);
      const part = rangesPart(camJob.ranges, camJob.total, camJob.cursor, n); const end = part[part.length - 1]; if (end) camJob.next = end[0] + end[1];
      dustStats.cameraThreads += dustGpu.runCamera(renderer, camJob.camera, part, camJob.w);
      dustStats.cameraDispatches += 1; camJob.cursor = (camJob.cursor + n) % camJob.total; camJob.left -= n;
      if (!all) break;
    }
  }
  /** Copies stars [from, to) of the arrays into the dust buffers (place and intrinsic colour; code, A_G and E of 08b). */
  function putDustStars(stars, from, to) {
    const pos = dustGpu.gPos.array; const d = dustGpu.gDust.array; const a = stars.dustAttr;
    for (let k = from; k < to; k += 1) {
      pos[4 * k] = stars.position[3 * k]; pos[4 * k + 1] = stars.position[3 * k + 1]; pos[4 * k + 2] = stars.position[3 * k + 2]; pos[4 * k + 3] = a[DUST_ATTR * k];
      d[4 * k] = a[DUST_ATTR * k + 1]; d[4 * k + 1] = a[DUST_ATTR * k + 2]; d[4 * k + 2] = a[DUST_ATTR * k + 3]; d[4 * k + 3] = 0;
    }
    for (const attr of [dustGpu.gPos, dustGpu.gDust]) { attr.addUpdateRange(from * 4, (to - from) * 4); attr.needsUpdate = true; }
    sunPending.push([from, to - from]);
  }
  const quadPos = new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3); const quadIndex = new THREE.Uint16BufferAttribute([0, 1, 2, 0, 2, 3], 1);

  // ---- The summed light: one camera-facing gaussian per octant of a cube.
  const vU = varying(vec2(0), 'vU'); const vAmp = varying(vec3(0), 'vAmp');
  const blobMaterial = new THREE.NodeMaterial();
  blobMaterial.transparent = true; blobMaterial.depthTest = false; blobMaterial.depthWrite = false;
  blobMaterial.blending = THREE.CustomBlending; blobMaterial.blendSrc = THREE.OneFactor; blobMaterial.blendDst = THREE.OneFactor; blobMaterial.blendEquation = THREE.AddEquation;
  const bCenter = attribute('b_center', 'vec3'); const bLight = attribute('b_light', 'vec3'); const bSigma = attribute('b_sigma', 'float');
  blobMaterial.vertexNode = Fn(() => {
    const eye = modelViewMatrix.mul(vec4(bCenter, 1)); const depth = eye.z.negate();
    const clip = cameraProjectionMatrix.mul(eye);
    const s = max(bSigma.mul(uFocal).div(max(depth, NEAR_Z)), BLOB_MIN_PX * dpr); // px
    const u = positionGeometry.xy.mul(BLOB_REACH); vU.assign(u);
    // amplitude: light / (2 pi s^2 x the share inside 3 sigma), so the light summed over the pixels is the light given.
    vAmp.assign(bLight.div(s.mul(s).mul(2 * Math.PI * BLOB_KEPT)).mul(physical ? post.uStore.mul(uSkyShare).mul(uField).mul(uDim) : 1));
    const ndc = clip.xy.div(clip.w).add(u.mul(s).mul(2).div(uViewport));
    return select(depth.lessThan(NEAR_Z), vec4(2, 2, 2, 1), vec4(ndc, 0, 1));
  })();
  const tintBlob = debug ? (a) => vec3(...DEBUG_TINT.summed).mul(select(dot(a, vec3(1)).greaterThan(0), float(DEBUG_MASK), float(0))) : (a) => a;
  blobMaterial.fragmentNode = Fn(() => {
    const r2 = dot(vU, vU);
    return vec4(tintBlob(vAmp).mul(exp(r2.mul(-0.5))).mul(select(r2.greaterThan(BLOB_REACH * BLOB_REACH), float(0), float(1))), 1);
  })();

  // ---- COS-V2-11: the background of the sky (background.js), light from infinity seen in a direction only.
  // Drawn in the physical light only (the app). The faint light: an equirectangular map in galactic longitude and latitude (RGBA half
  // floats: the flux of the cell times its colour), on a sphere around the camera; a pixel gets the light of its cell times its solid angle over the cell's
  // (equal for every HEALPix cell): (2 tan(fov / 2) / height in CSS px)^2 cos^3(angle off the axis) / cellSr, independent of dpr.
  const uPixSr = uniform(1); const uForward = uniform(new THREE.Vector3(1, 0, 0)); const uSkyOn = uniform(1);
  let view = null; let lastChoice = null;
  let sky = null; let skyStars = null; // sky: [{ tex, node, uCellSr }] x 2: the first, small map and the finished one (COS-V2-15)
  /** COS-V2-15: which: 1 the finished map of the tiers on, 0 the first one, shown while the finished one is on its way (setSkyShare). */
  function setSkyMap({ data, w, h, cellSr }, which = 1) {
    const texOf = (d, a, b) => {
      const tex = new THREE.DataTexture(d, a, b, THREE.RGBAFormat, THREE.HalfFloatType);
      // linear between texels: the edges of the cells (13.7') are softened for the eye; the light of an area is kept on average
      tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false; tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.colorSpace = THREE.NoColorSpace; tex.needsUpdate = true; return tex;
    };
    if (!sky) {
      const m = new THREE.NodeMaterial(); m.side = THREE.BackSide; m.transparent = true; m.depthTest = false; m.depthWrite = false;
      m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneFactor; m.blendEquation = THREE.AddEquation;
      const maps = [0, 1].map(() => { const tex = texOf(new Uint16Array(4), 1, 1); return { tex, node: texture(tex), uCellSr: uniform(1) }; });
      m.fragmentNode = Fn(() => {
        const dir = normalize(positionWorld.sub(cameraPosition));
        const uv = vec2(fract(atan(dir.y, dir.x).div(2 * Math.PI)), asin(clamp(dir.z, -1, 1)).div(Math.PI).add(0.5));
        const c = max(dot(dir, uForward), 0); const light = maps.map((x) => x.node.sample(uv).level(0).xyz.div(x.uCellSr));
        return vec4(mix(light[0], light[1], uSkyShare).mul(uPixSr.mul(pow(c, 3))).mul(uSkyOn).mul(uField).mul(uDim).mul(uBehind).mul(post.uStore), 1);
      })();
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(SKY_STAR_PC * 2, 64, 32), m); mesh.frustumCulled = false; mesh.renderOrder = -3;
      if (view) mesh.position.fromArray(view.position); scene.add(mesh); sky = { maps, mesh };
    }
    const x = sky.maps[which]; x.uCellSr.value = cellSr;
    if (x.tex.image.width === w && x.tex.image.height === h) { x.tex.image.data.set(data); x.tex.needsUpdate = true; } else { const old = x.tex; x.tex = texOf(data, w, h); x.node.value = x.tex; old.dispose(); }
  }
  // The bright stars: points at SKY_STAR_PC from the camera in their direction, drawn by the material of the stars (their M_G is
  // G - 5 log10(SKY_STAR_PC / 10): the light of their G wherever the camera is), as plain points (no certainty spread).
  // COS-V2-15: n: the points there are now, of the absG.length there will be; before, after: the weight of each in the first picture and in the finished one.
  function setSkyStars({ dir, absG, colour, before = null, after, n = absG.length }) {
    const all = absG.length;
    if (!skyStars) {
      const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', quadPos); g.setIndex(quadIndex);
      // COS-V2-14: not dynamic attributes: three writes those again every frame (1.9 MB here), needsUpdate is enough
      const put = (name, arr, size, normal = false) => { const a = new THREE.InstancedBufferAttribute(arr, size, normal); g.setAttribute(name, a); return a; };
      const kept = [put('s_dir', dir, 3), put('s_colour', colour, 4, true), put('s_absG', absG, 1)]; const weights = put('s_weight', new Float32Array(2 * all), 2);
      const w2 = attribute('s_weight', 'vec2');
      const skyArgs = { position: attribute('s_dir', 'vec3').mul(SKY_STAR_PC).add(cameraPosition), range: vec2(1, 1), colour: attribute('s_colour', 'vec4'), absG: attribute('s_absG', 'float'), viewport: uViewport, dpr: uDpr, weight: mix(w2.x, w2.y, uSkyShare).mul(uSkyOn).mul(uField).mul(uBehind), eye: uEye };
      const mesh = new THREE.Mesh(g, fluxStarMaterial({ ...skyArgs, exposure: post.uExposure, store: post.uStore })); mesh.frustumCulled = false; mesh.renderOrder = -2; scene.add(mesh);
      skyStars = { all, geometry: g, mesh, kept, weights, n: 0 };
    }
    if (skyStars.all !== all) throw new Error('the bright points: another number of them');
    if (n !== skyStars.n) { if (skyStars.n > 0) { [dir, colour, absG].forEach((arr, i) => { if (skyStars.kept[i].array !== arr) skyStars.kept[i].array.set(arr); skyStars.kept[i].needsUpdate = true; }); } skyStars.n = n; skyStars.geometry.instanceCount = n; }
    const w = skyStars.weights.array; for (let i = 0; i < n; i += 1) { w[2 * i] = before ? before[i] : after[i]; w[2 * i + 1] = after[i]; } skyStars.weights.clearUpdateRanges(); skyStars.weights.needsUpdate = true; skyWhole = true;
  }
  /** COS-V2-16b: the weights of a few points: [[p, before, after]]. skyWhole: all of them are on their way to the GPU already (until the next image). */
  let skyWhole = false;
  function setSkyWeights(list) { if (!skyStars || !list.length) return; const a = skyStars.weights; if (list.length > 512 && !skyWhole) { a.clearUpdateRanges(); skyWhole = true; } // COS-V2-19: thousands of them: written whole, once
    for (const [p, before, after] of list) { a.array[2 * p] = before; a.array[2 * p + 1] = after; if (!skyWhole) a.addUpdateRange(2 * p, 2); } a.needsUpdate = true; }

  /**
   * COS-V2-16: the stars of an open constellation that were points of the background, drawn at their distance. list: [{ dir, at, stored (the M_G of the point in setSkyStars), absG (M_G at that distance, as
   * observed from the Sun: its dust is already in it), range (dist16 / dist50, dist84 / dist50), colour (0..1) }] or null. Every star is there twice, at
   * infinity (as the background had it) with the weight 1 - share and at its place with the weight share (setFigureShare), so from the Sun the light is the
   * same at every share. The caller takes the same points out of the background (setSkyStars).
   * COS-V2-16b: one mesh, kept, its numbers written again for the next figure: a new material for each one was compiled while the page waited (100 to 160 ms on
   * WebGL2); prepareFigure() makes it before the first use, without holding the page. ks: the stars of the figure that are stars of the tiers. With setFigureKeep
   * (below 1) the stars of the figure are drawn a second time, alone, by the same materials, into the focus of hdr.js.
   */
  const FIGURE_MOST = 64; const TIERS_MOST = 2048; let figure = null; let figureGpu = null; const uFigure = uniform(0); const focusScene = physical ? new THREE.Scene() : null;
  const geometryOf = (n, sizes) => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', quadPos); g.setIndex(quadIndex); g.instanceCount = 1; for (const [name, size] of Object.entries(sizes)) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(n * size), size)); return g; };
  const addMesh = (geometry, m, to) => { const mesh = new THREE.Mesh(geometry, m); mesh.frustumCulled = false; to.add(mesh); return mesh; };
  /** The points that go from infinity to their place, `most` of them: their numbers and their material; share: a uniform, 0 at infinity, 1 at their place. */
  function movedPoints(most, share) {
    const g = geometryOf(2 * most, { f_at: 4, f_absG: 1, f_range: 2, f_colour: 4 }); g.getAttribute('f_absG').array.fill(99); const at = attribute('f_at', 'vec4'); const inf = at.w.greaterThan(0.5);
    const material = fluxStarMaterial({ position: select(inf, at.xyz.mul(SKY_STAR_PC).add(cameraPosition), at.xyz), range: attribute('f_range', 'vec2'), colour: attribute('f_colour', 'vec4'), absG: attribute('f_absG', 'float'), viewport: uViewport, dpr: uDpr, weight: select(inf, float(1).sub(share), share).mul(uHanded), eye: uEye, exposure: post.uExposure, store: post.uStore });
    const put = (name, size, n, of) => { const a = g.getAttribute(name); for (let i = 0; i < 2 * n; i += 1) a.array.set(of(i % n, i < n), i * size); a.needsUpdate = true; };
    return { geometry: g, material, set(list) {
      const n = list.length; if (n > most) throw new Error(`more than ${most} stars that change place`); g.instanceCount = 2 * n;
      put('f_at', 4, n, (i, far) => (far ? [...list[i].dir, 1] : [...list[i].at, 0])); put('f_absG', 1, n, (i, far) => [far ? list[i].stored : list[i].absG]); put('f_range', 2, n, (i, far) => (far ? [1, 1] : list[i].range)); put('f_colour', 4, n, (i, far) => [...list[i].colour, far ? 0 : 1]);
    } };
  }
  function makeFigure() {
    if (figureGpu) return figureGpu; const { geometry: g, material, set } = movedPoints(FIGURE_MOST, uFigure);
    const meshOf = addMesh; const mesh = meshOf(g, material, scene); const own = meshOf(g, material, focusScene); let tiers = null;
    if (groups) { // the stars of the tiers, found by their number, with the weight they have in the picture (tierWeights)
      const t = geometryOf(TIERS_MOST, { t_star: 2 }); const s = attribute('t_star', 'vec2'); const x = groups.at(uint(s.x)); const position = dustGpu ? dustGpu.positionNode(x.k) : x.position;
      tiers = { list: [], geometry: t, mesh: meshOf(t, fluxStarMaterial({ position, range: x.range, colour: x.colour, absG: x.absG, viewport: uViewport, dpr: uDpr, weight: (shells ? s.y.mul(tierKeep(position)) : s.y).mul(uSkyShare), exposure: post.uExposure, store: post.uStore, dust: dustGpu ? { nodes: (aColour) => dustGpu.starNodes(x.k, uDustOn, aColour, uDustShare) } : null }), focusScene) };
    }
    figureGpu = { geometry: g, set, mesh, own, tiers }; return figureGpu;
  }
  let figureReady = null;
  /** Everything a constellation is drawn with, made and compiled before the first is opened. */
  function prepareFigure() {
    figureReady ??= (async () => {
      const f = makeFigure(); if (!groups) return; await post.prepareFocus(); const done = []; renderer.setRenderTarget(post.target); // the same kind of image as the focus
      try { done.push(renderer.compileAsync(f.mesh, camera, scene)); for (const m of [f.own, f.tiers.mesh]) done.push(renderer.compileAsync(m, camera, focusScene)); } finally { renderer.setRenderTarget(null); } await Promise.all(done);
    })(); figureReady.catch(() => { figureReady = null; }); return figureReady;
  }
  /** The weight each star of the figure has in the picture now: 1, the fade of its cube, or 0 (its light is in the summed light). */
  function tierWeights() {
    const { list, geometry } = figureGpu.tiers; const a = geometry.getAttribute('t_star'); let changed = false;
    list.forEach(({ k, block }, i) => { const n = k - block.first; const w = figure?.whole ? (n < block.loaded ? 1 : 0) : !block.mesh.visible || n >= block.geometry.instanceCount ? 0 : n < block.mesh.userData.kFull ? 1 : block.mesh.userData.fade; if (a.array[2 * i + 1] !== Math.fround(w)) { a.array[2 * i + 1] = w; changed = true; } }); if (changed) a.needsUpdate = true;
  }
  /** whole (COS-V2-19): the stars ks count whole even where part of them is in the summed light of their cube: what the dimming leaves of that sum and the star drawn alone add up to its light. */
  function setFigureStars(list, ks = [], { whole = false } = {}) {
    if (!list?.length && !ks.length) { figure = null; if (figureGpu) { figureGpu.mesh.visible = false; figureGpu.own.visible = false; if (figureGpu.tiers) { figureGpu.tiers.list = []; figureGpu.tiers.mesh.visible = false; } } return; }
    const n = list.length; if (n > FIGURE_MOST || ks.length > TIERS_MOST) throw new Error(`a figure of more than ${n > FIGURE_MOST ? FIGURE_MOST : TIERS_MOST} stars`); const { set, mesh, own, tiers } = makeFigure(); set(list); mesh.visible = n > 0; own.visible = n > 0; figure = { mesh, n, whole };
    if (tiers) { tiers.list = ks.map((k) => ({ k, block: blocks.find((b) => k >= b.first && k < b.first + b.count) })); tiers.geometry.instanceCount = ks.length; tiers.mesh.visible = ks.length > 0; const a = tiers.geometry.getAttribute('t_star'); ks.forEach((k, i) => { a.array[2 * i] = k; a.array[2 * i + 1] = 0; }); a.needsUpdate = true; }
  }

  /**
   * COS-V2-19: the bright points of the background at their distance, for the sky seen from another star: as the stars of a figure, but thousands and without
   * the second image. list: as in setFigureStars, or null. most: how many there may be, ever (the buffers are made once). prepareMoved(): compiled before the first use.
   */
  let moved = null; const uMoved = uniform(0);
  function makeMoved(most) { if (!moved) { const p = movedPoints(most, uMoved); moved = { ...p, mesh: addMesh(p.geometry, p.material, scene), n: 0 }; moved.mesh.visible = false; } return moved; }
  async function prepareMoved(most) { const m = makeMoved(most); if (m.ready) return; renderer.setRenderTarget(post.target); let done; m.mesh.visible = true; try { done = renderer.compileAsync(m.mesh, camera, scene); } finally { renderer.setRenderTarget(null); m.mesh.visible = m.n > 0; } await done; m.ready = true; }
  function setMovedStars(list) { if (!moved) { if (!list?.length) return; throw new Error('prepareMoved first'); } moved.n = list?.length ?? 0; moved.mesh.visible = moved.n > 0; if (moved.n) moved.set(list); }
  /** The extinction A_G to add to star k (as observed from the Sun) when it is seen from `at`, by the same integrals as the image; 0 where the camera's line is not drawn. */
  function dustFrom(k, at) {
    if (!dust || !dustOn || dustPending) return 0; const o = k * DUST_ATTR; const [x0, code, ag, e] = [0, 1, 2, 3].map((i) => starsRef.dustAttr[o + i]); if (!(code > 0)) return 0; const p = [0, 1, 2].map((i) => starsRef.position[3 * k + i]);
    return correctedDust(ag, e, x0, integrateA0Path(dust.grid, at, p, maxSteps), integrateA0Path(dust.grid, SUN, p, maxSteps), code === 2 || code === 4, methodWeight(at)).ag - ag;
  }

  let blocks = []; let leaves = []; let near = null; let blobGeometry = null; let blobMesh = null; let blobArrays = null; let full = null;
  let totalStars = 0;

  /**
   * The stars: readTiles(...) of tiles.js. Builds one mesh per block and the sums of every leaf (a few seconds).
   * COS-V2-06 (the level format, loaded by ranges): summaries — per block index, the summaries made from the stored light (then
   * nothing is summed here); reference: false — no mesh of every star (mode 'all' is then refused: not every star is loaded);
   * loaded — per block index, how many of its stars are in the arrays (setLoaded / refresh as more arrive).
   */
  let starsRef = null;
  function setTiles(stars, { summaries = null, reference = true, loaded = null } = {}) {
    totalStars = stars.count; starsRef = stars;
    if (dust) {
      if (!stars.dustAttr) throw new Error('dust: the stars carry no dustAttr (levelStarSink camera)');
      dustGpu = createDustCompute({ total: stars.count, grid: dust.grid, texture: dustTex, lut: dust.lut, maxSteps });
    }
    if (grouped) {
      if (reference) throw new Error('the grouped drawing has no reference mesh');
      groups = createStarGroups({ webgpu: actual === 'webgpu', stars, parts: stars.blocks.length, position: !dustGpu });
    }
    starMaterial = makeStarMaterial();
    if (groups) { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', quadPos); g.setIndex(quadIndex); g.instanceCount = 0; groupMesh = new THREE.Mesh(g, starMaterial); groupMesh.frustumCulled = false; groupMesh.visible = false; scene.add(groupMesh); }
    // The reference (mode 'all'): every star in one mesh, one draw, as COS-V2-02 (its own copy of the arrays on the GPU).
    const allBlock = { first: 0, count: stars.count };
    const meshOf = (b, index) => {
      // COS-V2-14: grouped, a cube has no mesh of its own, only what of it is drawn (groupMesh draws them all)
      if (groups) return { ...b, index, mesh: { visible: false, userData: { kFull: b.count, fade: 1, first: b.first } }, geometry: { instanceCount: b.count }, loaded: loaded ? loaded[index] ?? 0 : b.count };
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', quadPos); g.setIndex(quadIndex);
      const part = (arr, size) => arr.subarray(b.first * size, (b.first + b.count) * size);
      if (!dust) g.setAttribute('i_position', new THREE.InstancedBufferAttribute(part(stars.position, 3), 3));
      g.setAttribute('i_range', new THREE.InstancedBufferAttribute(part(stars.range, 2), 2));
      g.setAttribute('i_colour', new THREE.InstancedBufferAttribute(part(stars.colour, 4), 4, true));
      g.setAttribute('i_absG', new THREE.InstancedBufferAttribute(part(stars.absG, 1), 1));
      g.instanceCount = b.count;
      const mesh = new THREE.Mesh(g, starMaterial); mesh.frustumCulled = false; mesh.userData = { kFull: b.count, fade: 1, first: b.first };
      scene.add(mesh);
      return { ...b, index, mesh, geometry: g, loaded: loaded ? loaded[index] ?? 0 : b.count };
    };
    full = reference ? meshOf(allBlock, -1) : null; if (full) full.mesh.visible = false;
    blocks = stars.blocks.map(meshOf);
    if (dustGpu) for (const b of blocks) if (b.loaded > 0) putDustStars(stars, b.first, b.first + b.loaded);
    near = blocks.find((b) => b.kind === 'near') ?? null;
    leaves = blocks.filter((b) => b.kind === 'leaf').map((b) => ({ block: b, half: b.half, count: b.count, protected: b.protected ?? 0, summary: summaries ? summaries[b.index] : summariseBlock(stars, b.first, b.count, b.center) }));
    const cap = leaves.length * 8;
    blobArrays = { center: new Float32Array(cap * 3), light: new Float32Array(cap * 3), sigma: new Float32Array(cap) };
    blobGeometry = new THREE.InstancedBufferGeometry();
    blobGeometry.setAttribute('position', quadPos); blobGeometry.setIndex(quadIndex);
    for (const [name, arr, size] of [['b_center', blobArrays.center, 3], ['b_light', blobArrays.light, 3], ['b_sigma', blobArrays.sigma, 1]]) {
      const a = new THREE.InstancedBufferAttribute(arr, size); a.setUsage(THREE.DynamicDrawUsage); blobGeometry.setAttribute(name, a);
    }
    blobGeometry.instanceCount = 0;
    blobMesh = new THREE.Mesh(blobGeometry, blobMaterial); blobMesh.frustumCulled = false; blobMesh.renderOrder = -1;
    scene.add(blobMesh);
    if (debug) {
      const p = new Float32Array(leaves.length * 24 * 3); let v = 0;
      for (const leaf of leaves) {
        const [cx, cy, cz] = leaf.summary.center; const h = leaf.half;
        const corner = (k) => [cx + (k & 1 ? h : -h), cy + (k & 2 ? h : -h), cz + (k & 4 ? h : -h)];
        for (const [a, b] of EDGES) { p.set(corner(a), v); p.set(corner(b), v + 3); v += 6; }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      const colours = new THREE.BufferAttribute(new Float32Array(p.length), 3); colours.setUsage(THREE.DynamicDrawUsage); g.setAttribute('color', colours);
      const m = new THREE.LineBasicNodeMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending });
      boxes = new THREE.LineSegments(g, m); boxes.frustumCulled = false; scene.add(boxes);
    }
  }
  let boxes = null;
  function paintBoxes(choice) {
    if (!boxes) return;
    const col = boxes.geometry.getAttribute('color'); const a = col.array;
    leaves.forEach((leaf, i) => {
      const c = choice ? choice[i] : { visible: false }; const share = c.visible ? Math.min(1, c.c / leaf.count) : 0;
      const slice = Math.abs(leaf.summary.center[2]) < leaf.half;
      const rgb = c.visible && slice ? DEBUG_TINT.summed.map((s, k) => BOX_LIGHT * (s + (DEBUG_EDGE_WHOLE[k] - s) * share)) : [0, 0, 0];
      for (let v = 0; v < 24; v += 1) a.set(rgb, (i * 24 + v) * 3);
    });
    col.needsUpdate = true;
  }

  // COS-V2-10: the tiers that are on, and the blocks cut by an edge between a tier on and one off (their stars are tested one by one)
  let tierOn = TIERS_PC.map(() => true); let nearHidden = false; let cutBlocks = new Set();
  function setShells(on) {
    if (!shells) throw new Error('setShells: the renderer was made without shells');
    tierOn = TIERS_PC.map((_, i) => Boolean(on[i])); tierOn.forEach((v, i) => { uTierOn[i].value = v ? 1 : 0; });
    cutBlocks = new Set();
    for (const leaf of leaves) {
      const s = cubeState(leaf.summary.center, leaf.half, tierOn); leaf.hidden = s === 'hidden'; leaf.whole = s === 'whole';
      if (leaf.whole) cutBlocks.add(leaf.block.index);
    }
    nearHidden = Boolean(near) && cubeState(near.center, near.half, tierOn) === 'hidden';
    if (near && !nearHidden && cubeState(near.center, near.half, tierOn) === 'whole') cutBlocks.add(near.index);
    blobCache.clear(); clipCache.clear();
  }
  /** The stars of [first, first + count) inside the tiers that are on, as runs of consecutive stars. */
  const TIERS_SQ = TIERS_PC.map((pc) => pc * pc); // COS-V2-17b: by the square of the distance (Math.hypot held a frame of a million stars for 30 to 100 ms)
  const inTiersOn = (k) => { const p = starsRef.position; const x = p[k * 3]; const y = p[k * 3 + 1]; const z = p[k * 3 + 2]; return tierOn[tierOfDistance(x * x + y * y + z * z, TIERS_SQ)]; };
  function keptRuns(first, count, block) {
    const out = []; let start = -1;
    for (let k = first; k < first + count; k += 1) {
      const keep = inTiersOn(k);
      if (keep && start < 0) start = k;
      if (!keep && start >= 0) { out.push({ first: start, count: k - start, block }); start = -1; }
    }
    if (start >= 0) out.push({ first: start, count: first + count - start, block });
    return out;
  }
  /**
   * COS-V2-20: how much of an octant of a cube the sphere of radius R around the Sun holds (lod-math.js shareReached, over the distances of REACH_GRID^3 places spread evenly in it, in order):
   * its summed light comes in by that share, which only grows with R and never jumps. The cubes are few there (the stars near the Sun are drawn one by one).
   */
  let reach = Infinity; const REACH_GRID = 6; const octantPlaces = new Map();
  function octantShare(i, o) {
    if (reach === Infinity) return 1; const key = i * 8 + o; let list = octantPlaces.get(key);
    if (!list) { const { center } = leaves[i].summary; const h = leaves[i].half; const at = (axis, n) => center[axis] + ((o >> axis) & 1 ? 1 : -1) * h * ((n + 0.5) / REACH_GRID); list = new Float64Array(REACH_GRID ** 3); let n = 0; for (let a = 0; a < REACH_GRID; a += 1) for (let b = 0; b < REACH_GRID; b += 1) for (let c = 0; c < REACH_GRID; c += 1) { list[n] = Math.hypot(at(0, a), at(1, b), at(2, c)); n += 1; } list.sort(); octantPlaces.set(key, list); }
    return shareReached(list, reach);
  }
  /** "Light as time": R (pc) and the share of the background; (Infinity, 1): everything, exactly the picture without it. */
  function setReach(R, behind = 1) { reach = R; uReach.value = R === Infinity ? 1e9 : R; uBehind.value = behind; }
  const outA = new Float64Array(56); const outB = new Float64Array(56); const outRA = new Float64Array(56); const outRB = new Float64Array(56);
  const outGA = new Float64Array(56); const outGB = new Float64Array(56);
  /** COS-V2-09c: out = w out + (1 - w) grid, per octant: the light linearly, the centre and the spread weighted by the light. */
  function blendInto(out, grid, w) {
    for (let o = 0; o < 8; o += 1) {
      const p = o * 7; const ld = w * amount(out, p); const lg = (1 - w) * amount(grid, p); const lt = ld + lg;
      const sd = out[p + 6]; const sg = grid[p + 6];
      for (let k = 0; k < 3; k += 1) {
        out[p + k] = w * out[p + k] + (1 - w) * grid[p + k];
        if (lt > 0) out[p + 3 + k] = (ld * out[p + 3 + k] + lg * grid[p + 3 + k]) / lt;
      }
      if (lt > 0) out[p + 6] = Math.sqrt((ld * sd * sd + lg * sg * sg) / lt);
    }
  }

  /**
   * Sets the drawing for the current camera. mode 'lod': the choice of chooseLevels within budget; 'all': every star, no
   * summed light. Returns what was chosen (stars, instances, blobs, light summed on the CPU).
   */
  let shown = null; let lastFrame = 0; // COS-V2-14: the level every cube is drawn at (glide.js)
  /** COS-V2-14: what a view would draw (chooseLevels), nothing drawn or changed: for the loading ahead of the camera. */
  function plan(v, budget, { on = null } = {}) {
    if (!on || on.every((x, i) => x === tierOn[i])) return chooseLevels(leaves, cameraFrame(v, width / height, bufferH), { budget, nearCount: near && !nearHidden ? near.count : 0 });
    // COS-V2-15: with other tiers on than those drawn (what must be there before they are switched)
    const other = leaves.map((leaf) => { const s = cubeState(leaf.summary.center, leaf.half, on); return { ...leaf, hidden: s === 'hidden', whole: s === 'whole' }; });
    return chooseLevels(other, cameraFrame(v, width / height, bufferH), { budget, nearCount: near && cubeState(near.center, near.half, on) !== 'hidden' ? near.count : 0 });
  }
  /** COS-V2-15: a cube drawn whole (one the edge of a tier cuts, or the near one) whose stars have just come: they come in over FRESH_S, not at once. Returns its share. */
  const FRESH_S = 0.3; let freshStep = 1; let fresh = false;
  const freshOf = (b, visible) => { if (b.share === undefined || b.share >= 1) return 1; b.share = visible ? Math.min(1, b.share + freshStep) : 1; if (b.share < 1) fresh = true; return b.share; };
  /** gliding (the app's frames, grouped only): the levels change over time, never at once (glide.js); else the choice is drawn as it is. */
  function update(mode, budget, { gliding = false } = {}) {
    if (mode === 'all') {
      if (!full) throw new Error("mode 'all' needs every star, and they are not all loaded (the level format loads what a view draws)");
      for (const b of blocks) b.mesh.visible = false;
      full.mesh.visible = true; blobGeometry.instanceCount = 0; lastChoice = { mode, stars: totalStars, instances: totalStars, blobs: 0 };
      paintBoxes(null);
      return lastChoice;
    }
    if (full) full.mesh.visible = false;
    const frame = cameraFrame(view, width / height, bufferH);
    const wantedChoice = chooseLevels(leaves, frame, { budget, nearCount: near && !nearHidden ? near.count : 0 }); let choice = wantedChoice;
    if (grouped) {
      if (shown?.length !== leaves.length) shown = new Float64Array(leaves.length).fill(Number.NaN);
      const now = performance.now(); const g = glide({ shown, choice: choice.choice, leaves, summable: (i, m) => !Number.isNaN(leaves[i].summary.sums[m * PER]), seconds: (now - lastFrame) / 1000, snap: !gliding, nearCount: near && !nearHidden ? near.count : 0 });
      freshStep = gliding ? Math.min(0.04, Math.max(0, (now - lastFrame) / 1000)) / FRESH_S : 1; fresh = false; lastFrame = now; choice = { ...choice, ...g };
    }
    // COS-V2-06: a star the choice draws but that is not loaded yet is not drawn, and is counted (missing: must be 0 once loaded).
    let missing = 0; let lightMissing = 0;
    if (near && nearHidden) { near.mesh.visible = false; near.geometry.instanceCount = 0; }
    else if (near) { const n = Math.min(near.count, near.loaded); missing += near.count - n; near.mesh.visible = n > 0; near.geometry.instanceCount = n; const s = freshOf(near, true); near.mesh.userData.kFull = s < 1 ? 0 : n; near.mesh.userData.fade = s; }
    let blobs = 0; const summed = [0, 0, 0]; const pos = view.position;
    // COS-V2-09b: the drawn stars (ranges of the arrays) and the camera place decide whether the dust is computed again.
    let blobsClipped = 0; let blobsBrightened = 0;
    const corrected = dust && dustOn && dustShare > 0; // COS-V2-15: before the grid is there the summed light is as observed (the dust of the Sun line)
    if (dust && !dustPending) {
      if (schedule.move(pos, dustOn)) lines.moved(); // COS-V2-09c: nothing is thrown away; the lines are redone in turns
      lines.beginFrame();
    }
    const w = corrected && schedule.camera ? methodWeight(schedule.camera) : 1;
    const nl = leaves.length; const start = corrected && nl ? absorbCursor % nl : 0; let stopped = -1;
    for (let step = 0; step < nl; step += 1) {
      const i = (start + step) % nl;
      if (corrected && stopped < 0 && lines.budget <= 0) stopped = i; // where the next frame starts its work
      const leaf = leaves[i]; const c = choice.choice[i]; const { mesh, geometry } = leaf.block; const L = leaf.summary.levels;
      if (!c.visible) { mesh.visible = false; freshOf(leaf.block, false); continue; }
      const drawn = c.f > 0 ? L[c.j + 1] : L[c.j]; const count = Math.min(drawn, leaf.block.loaded); const asked = wantedChoice.choice[i]; const wanted = grouped ? (asked.f > 0 ? L[asked.j + 1] : L[asked.j]) : drawn; missing += Math.max(0, wanted - (grouped ? leaf.block.loaded : count)); // COS-V2-14: missing: asked for, not there yet (their light is in the sum)
      mesh.visible = count > 0; geometry.instanceCount = count; mesh.userData.kFull = L[c.j]; mesh.userData.fade = c.f;
      if (L[c.j] >= leaf.count) { const s = freshOf(leaf.block, true); if (s < 1) { mesh.userData.kFull = 0; mesh.userData.fade = s; } continue; } // every star drawn
      leaf.block.share = 1; // drawn in part: its stars came out of its summed light (glide.js), so nothing is left to bring in when it is whole
      if (Number.isNaN(leaf.summary.sums[c.j * PER])) { lightMissing += 1; continue; } // COS-V2-06: its light is not loaded (counted)
      // the summed light: observed (08b) with the camera's dust, or (dust off) the light with the dust taken away
      if (dust && leaf.removed?.sums !== leaf.summary.sumsRemoved) leaf.removed = { sums: leaf.summary.sumsRemoved, center: leaf.summary.center };
      const removed = dust ? leaf.removed : null;
      if (!corrected) {
        const src = dust && !dustOn ? removed : leaf.summary;
        diffuse(src, c.j, pos, dpr, outA, 1 - c.f); if (c.f > 0) diffuse(src, c.j + 1, pos, dpr, outB, c.f); else outB.fill(0);
      } else {
        const kept = blobCache.get(i);
        if (kept && dustShare === 1 && kept.px === pos[0] && kept.py === pos[1] && kept.pz === pos[2] && kept.j === c.j && kept.f === c.f && kept.dpr === dpr && kept.w === w && kept.gen === lines.gen) {
          outA.set(kept.a); outB.set(kept.b); blobsClipped += kept.clipped; blobsBrightened += kept.brightened;
        } else {
          const clipped0 = blobsClipped; const brightened0 = blobsBrightened; const two = c.f > 0;
          if (w > 0) {
            diffuse(leaf.summary, c.j, pos, dpr, outA, 1 - c.f, absorbOf(absorbDiff, i, c.j, 'diff'));
            if (two) diffuse(leaf.summary, c.j + 1, pos, dpr, outB, c.f, absorbOf(absorbDiff, i, c.j + 1, 'diff')); else outB.fill(0);
            // CLIP (COS-V2-09b): an octant made brighter by the correction (less dust on the camera's line than on the Sun's) is held at
            // its light with the dust taken away: never more light than the stars have. Counted (blobsClipped). The decision is taken
            // again when the leaf's lines change, and kept while they stay; between, the removed light is computed only when needed.
            let held = clipCache.get(i);
            if (!held || held.j !== c.j || held.two !== two || lines.touched.has(i)) {
              diffuse(removed, c.j, pos, dpr, outRA, 1 - c.f); if (two) diffuse(removed, c.j + 1, pos, dpr, outRB, c.f); else outRB.fill(0);
              let mask = 0;
              for (let o = 0; o < 8; o += 1) {
                const p = o * 7; const l = amount(outA, p) + amount(outB, p);
                const lr = amount(outRA, p) + amount(outRB, p);
                if (l > lr && lr >= 0) mask |= 1 << o;
              }
              held = { j: c.j, two, mask }; clipCache.set(i, held);
            } else if (held.mask) {
              diffuse(removed, c.j, pos, dpr, outRA, 1 - c.f); if (two) diffuse(removed, c.j + 1, pos, dpr, outRB, c.f); else outRB.fill(0);
            }
            for (let o = 0; o < 8; o += 1) {
              const p = o * 7;
              const before = (absorbDiff[((i * 64 + c.j) * 8) + o]?.res.tau ?? 1); if (before > 1) blobsBrightened += 1;
              if (held.mask & (1 << o)) { for (let q = 0; q < 7; q += 1) { outA[p + q] = outRA[p + q]; outB[p + q] = outRB[p + q]; } blobsClipped += 1; }
            }
          }
          if (w < 1) {
            // COS-V2-09c: the plain grid (COS-V2-09) on the light with the dust taken away, blended in with weight 1 - w
            diffuse(removed, c.j, pos, dpr, outGA, 1 - c.f, absorbOf(absorbGrid, i, c.j, 'grid'));
            if (two) diffuse(removed, c.j + 1, pos, dpr, outGB, c.f, absorbOf(absorbGrid, i, c.j + 1, 'grid')); else outGB.fill(0);
            if (w > 0) { blendInto(outA, outGA, w); blendInto(outB, outGB, w); } else { outA.set(outGA); outB.set(outGB); }
          }
          if (dustShare < 1) { // COS-V2-15: the camera line comes in over the Sun line
            diffuse(leaf.summary, c.j, pos, dpr, outGA, 1 - c.f); if (two) diffuse(leaf.summary, c.j + 1, pos, dpr, outGB, c.f); else outGB.fill(0);
            blendInto(outA, outGA, dustShare); blendInto(outB, outGB, dustShare); blobCache.delete(i);
          }
          if (dustShare < 1 || lines.staleLeaves.has(i)) blobCache.delete(i); // drawn with an older line: done again next frame (its turn may come)
          else {
            const to = kept ?? { a: new Float64Array(56), b: new Float64Array(56) }; to.a.set(outA); to.b.set(outB); // COS-V2-14: the arrays used again, no garbage while moving
            Object.assign(to, { px: pos[0], py: pos[1], pz: pos[2], j: c.j, f: c.f, dpr, w, gen: lines.gen, clipped: blobsClipped - clipped0, brightened: blobsBrightened - brightened0 }); if (!kept) blobCache.set(i, to);
          }
        }
      }
      for (let o = 0; o < 8; o += 1) {
        const p = o * 7; const la = amount(outA, p); const lb = amount(outB, p); const lt = la + lb;
        if (!(lt > 0)) continue;
        const wa = la / lt; const wb = lb / lt; const lit = octantShare(i, o); if (!(lit > 0)) continue;
        for (let k = 0; k < 3; k += 1) {
          const l = (outA[p + k] + outB[p + k]) * lit; blobArrays.light[blobs * 3 + k] = l; summed[k] += l;
          blobArrays.center[blobs * 3 + k] = wa * outA[p + 3 + k] + wb * outB[p + 3 + k];
        }
        blobArrays.sigma[blobs] = Math.sqrt(wa * outA[p + 6] ** 2 + wb * outB[p + 6] ** 2);
        blobs += 1;
      }
    }
    if (corrected) absorbCursor = stopped >= 0 ? stopped : start;
    if (groups) drawParts();
    blobGeometry.instanceCount = blobs; paintBoxes(choice.choice);
    for (const name of ['b_center', 'b_light', 'b_sigma']) { const a = blobGeometry.getAttribute(name); a.clearUpdateRanges(); a.addUpdateRange(0, blobs * a.itemSize); a.needsUpdate = true; }
    if (dust) {
      // the stars drawn now, as ranges of the arrays: when they change, the camera pass runs again (for the stars that came in)
      const list = []; for (const b of blocks) if (b.mesh.visible && b.geometry.instanceCount > 0) list.push([b.first, b.geometry.instanceCount]);
      schedule.drawn(list, dustOn);
      dustStats.blobsClipped = blobsClipped; dustStats.blobsBrightened = blobsBrightened; dustStats.weight = w;
      dustStats.absorbRefreshed = lines.stats.refreshed; dustStats.absorbStale = lines.stats.stale; dustStats.absorbFirst = lines.stats.first;
    }
    lastChoice = { mode, kappa: choice.kappa, stars: choice.stars, instances: choice.instances, mandatory: choice.mandatory, overBudget: choice.overBudget, blobs, summedLight: summed, choice: choice.choice, missing, lightMissing, blobsClipped, gliding: (choice.gliding ?? false) || fresh };
    return lastChoice;
  }

  /** COS-V2-14: the drawn part of every cube, as the one command of the grouped drawing. */
  const partsNow = () => blocks.filter((b) => b.mesh.visible && b.geometry.instanceCount > 0).map((b) => ({ first: b.first, count: b.geometry.instanceCount, kFull: Math.min(b.geometry.instanceCount, b.mesh.userData.kFull), fade: b.mesh.userData.fade }));
  function drawParts() {
    const n = groups.set(partsNow());
    groupMesh.geometry.instanceCount = n; groupMesh.visible = n > 0;
  }

  /** COS-V2-06: stars [from, to) of block `index` arrived in the arrays: upload that part, and they may be drawn. */
  function refresh(index, from, to) {
    const b = blocks[index]; if (!b) throw new Error(`refresh: no block ${index}`);
    if (groups) groups.changed(b.first + from, b.first + to);
    else for (const [name, size] of STAR_ATTRS) { const a = b.geometry.getAttribute(name); a.addUpdateRange(from * size, (to - from) * size); a.needsUpdate = true; }
    if (dustGpu) putDustStars(starsRef, b.first + from, b.first + to); // COS-V2-09b: their Sun line is computed before the next frame
    if (grouped && b.loaded === 0 && lastChoice) b.share = 0;
    b.loaded = Math.max(b.loaded, to);
  }
  /** COS-V2-15: how many of the first stars of a cube are really there (a cube that held only its stars of one tier, when another is switched on). */
  function setLoaded(index, n) { blocks[index].loaded = n; }
  /** COS-V2-15: the grid came (half floats and the same numbers for the page): the Sun line of the stars that are there, then the camera line. */
  function dustArrived(half, data) {
    if (!dustPending) return; dust.halfBits.set(half); dust.grid.data.set(data); dustTex.needsUpdate = true; dustPending = false; lines.moved(); schedule.forget(); blobCache.clear(); clipCache.clear();
    if (dustGpu) sunPending = blocks.filter((b) => b.loaded > 0).map((b) => [b.first, b.loaded]);
  }
  function setDustShare(v) { dustShare = v; uDustShare.value = v; if (view) placeSun(); }

  /**
   * The stars of the leaves that went into the summed light although nearer than `pc` to the Sun (the 25 pc rule: 0), and
   * (COS-V2-04) those of them not from Gaia, the protected stars at the start of their block (must be 0 too).
   */
  function summedNearerThan(stars, pc) {
    let found = 0; let summedStars = 0; let protectedSummed = 0;
    if (!lastChoice?.choice) return { found, summedStars, protectedSummed };
    leaves.forEach((leaf, i) => {
      const c = lastChoice.choice[i]; if (!c.visible) return;
      const L = leaf.summary.levels; const from = leaf.block.first + L[c.j]; const to = leaf.block.first + leaf.count;
      for (let k = from; k < to; k += 1) {
        summedStars += 1; if (k - leaf.block.first < leaf.protected) protectedSummed += 1;
        if (Math.hypot(stars.position[k * 3], stars.position[k * 3 + 1], stars.position[k * 3 + 2]) < pc) found += 1;
      }
    });
    return { found, summedStars, protectedSummed };
  }

  // COS-V2-14: the Sun as a star: the light of its G magnitude at the camera, by the material of the stars, dimmed by the dust between the two (on
  // WebGPU; the grid's line, as the summed light). Not drawn within SUN_NEAR_PC of it: the camera of the Sun's own place is the eye, not a picture of it.
  const SUN_NEAR_PC = 1e-3; let sunStar = null; let sunKeep = 1; /* COS-V2-19: on the way out from the Sun its light comes in */ const uSunWeight = uniform(0); const uSunAg = uniform(0); const uSunColour = uniform(new THREE.Vector3(1, 1, 1));
  function setSunStar({ absG, bpRp, colour }) {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', quadPos); g.setIndex(quadIndex); g.instanceCount = 1;
    const mesh = new THREE.Mesh(g, fluxStarMaterial({ position: vec3(0, 0, 0), range: vec2(1, 1), colour: vec4(uSunColour, 0), absG: float(absG).add(uSunAg), viewport: uViewport, dpr: uDpr, weight: uSunWeight.mul(uHanded), eye: uEye, exposure: post.uExposure, store: post.uStore }));
    mesh.frustumCulled = false; scene.add(mesh); sunStar = { mesh, absG, bpRp, colour, g: null }; placeSun();
  }
  /** The G magnitude of the Sun from the camera (with the dust between them), or null too near it. */
  function placeSun() {
    if (!sunStar || !view) return; const d = Math.hypot(...view.position); uSunWeight.value = d < SUN_NEAR_PC ? 0 : sunKeep; if (d < SUN_NEAR_PC) { sunStar.g = null; return; }
    const a0 = dust && dustOn && dustShare > 0 ? dustShare * integrateA0Path(dust.grid, view.position, SUN, maxSteps) : 0; const ag = agAt(sunStar.bpRp, a0, false); uSunAg.value = ag; let c = sunStar.colour;
    if (a0 > 0) { const from = colourAt(dust.lut, sunStar.bpRp); const to = colourAt(dust.lut, sunStar.bpRp + reddeningAt(sunStar.bpRp, a0, false)); c = c.map((v, i) => (from[i] > 0 ? (v * to[i]) / from[i] : v)); }
    uSunColour.value.set(...c); sunStar.g = sunStar.absG + 5 * Math.log10(d) - 5 + ag;
  }

  // COS-V2-07: the chosen star's streak, a line along the Sun-star direction from its 16th to its 84th distance percentile.
  let selection = null;
  function setSelection(points) {
    const host = physical ? overlay : scene;
    if (selection) { host.remove(selection); selection.geometry.dispose(); selection.material.dispose(); selection = null; }
    if (!points) return;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...points.near, ...points.far], 3));
    const m = new THREE.LineBasicNodeMaterial({ color: physical ? new THREE.Color().setHex(0xffd27a, THREE.LinearSRGBColorSpace) : 0xffd27a, transparent: true, depthTest: false, depthWrite: false });
    selection = new THREE.Line(g, m); selection.frustumCulled = false; selection.renderOrder = 10; host.add(selection);
  }

  // ---- COS-V2-12: the HDR image, and what the checks measure in it (before the exposure and the tone curve).
  function drawHdr() { const hidden = hideStars(); post.begin(); renderer.setRenderTarget(post.target); renderer.render(scene, camera); skyWhole = false; const focus = post.focus; if (focus && figureGpu?.tiers) { tierWeights(); renderer.setRenderTarget(focus); renderer.render(focusScene, camera); } renderer.setRenderTarget(null); for (const m of hidden) m.visible = true; }
  let starsOn = true; let presentOn = true;
  /** The stars of the tiers and their summed light drawn or not (for the checks: the background alone, the time without them). */
  function setStarsOn(on) { starsOn = on; }
  function hideStars() { const kept = []; if (starsOn) return kept; for (const m of [...(groups ? [groupMesh] : blocks.map((b) => b.mesh)), blobMesh, sunStar?.mesh, figure?.mesh, moved?.n ? moved.mesh : null]) if (m?.visible) { kept.push(m); m.visible = false; } return kept; }
  /** The luminance of the image summed over its pixels / dpr^2: the flux drawn (light.js units); how many pixels are not finite. */
  async function hdrLight() {
    flushDust(true); drawHdr();
    const px = await post.read(); let flux = 0; let top = 0; let bad = 0; const rgb = [0, 0, 0];
    for (let i = 0; i < px.length; i += 4) { const l = lumaOf(px[i], px[i + 1], px[i + 2]); if (!Number.isFinite(l)) { bad += 1; continue; } flux += l; if (l > top) top = l; for (let c = 0; c < 3; c += 1) rgb[c] += px[i + c]; }
    return { rgb: rgb.map((v) => v / (dpr * dpr)), flux: flux / (dpr * dpr), max: top, bad, type: post.type };
  }
  /** Star k alone, by the material, the dust and the target of the image: the flux measured, the flux its data give (observed: the dust of the Sun line, exact with the camera at the Sun). */
  async function measureStar(k) {
    const s = starsRef; const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', quadPos); g.setIndex(quadIndex);
    if (groups) g.instanceCount = groups.set([{ first: k, count: 1, kFull: 1, fade: 1 }]);
    const part = (arr, size) => arr.slice(k * size, (k + 1) * size);
    if (!groups) {
    if (!dust) g.setAttribute('i_position', new THREE.InstancedBufferAttribute(part(s.position, 3), 3));
    g.setAttribute('i_range', new THREE.InstancedBufferAttribute(part(s.range, 2), 2)); g.setAttribute('i_colour', new THREE.InstancedBufferAttribute(part(s.colour, 4), 4, true)); g.setAttribute('i_absG', new THREE.InstancedBufferAttribute(part(s.absG, 1), 1)); g.instanceCount = 1;
    }
    const mesh = new THREE.Mesh(g, starMaterial); mesh.frustumCulled = false; mesh.userData = { kFull: 1, fade: 1, first: k };
    flushDust(true); const shown = scene.children.filter((m) => m.visible); for (const m of shown) m.visible = false; scene.add(mesh);
    drawHdr(); const px = await post.read(); scene.remove(mesh); g.dispose(); for (const m of shown) m.visible = true; if (groups) drawParts();
    let flux = 0; let pixels = 0; for (let i = 0; i < px.length; i += 4) { const l = lumaOf(px[i], px[i + 1], px[i + 2]); flux += l; if (l > 0) pixels += 1; }
    const d = Math.hypot(...[0, 1, 2].map((i) => s.position[k * 3 + i] - view.position[i])); const g0 = s.absG[k] + 5 * Math.log10(d) - 5;
    return { k, g: g0, expected: fluxOfG(g0), measured: flux / (dpr * dpr), pixels };
  }

  let floatTarget = null;
  const floatType = () => {
    if (actual === 'webgpu') return renderer.backend.device.features.has('float32-blendable') ? THREE.FloatType : THREE.HalfFloatType;
    return renderer.backend.gl.getExtension('EXT_float_blend') ? THREE.FloatType : THREE.HalfFloatType;
  };

  /**
   * COS-V2-09, the conservation check: the light of the frame as the CPU predicts it from the same model (lod-math.js
   * screenLightOf for every star drawn whose centre is on the screen, with its weight; the summed light of every blob whose centre is
   * on the screen), with or without the dust as set now (setDustOn). Linear rgb summed over r + g + b, as screenLight.
   * COS-V2-09b: a star's dust by the CPU's own steps (integrateA0Path from the dust camera and from the Sun, correctedDust), not read
   * from the GPU: the check stays independent of the compute passes.
   */
  function predictLight() {
    const vp = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements; const cam = view.position;
    const onScreen = (x, y, z) => { const w = vp[3] * x + vp[7] * y + vp[11] * z + vp[15]; if (w < 1e-4) return false; const nx = (vp[0] * x + vp[4] * y + vp[8] * z + vp[12]) / w; const ny = (vp[1] * x + vp[5] * y + vp[9] * z + vp[13]) / w; return nx >= -1 && nx <= 1 && ny >= -1 && ny <= 1; };
    const s = starsRef; let starLight = 0; let counted = 0; const rgb = [0, 0, 0];
    for (const b of blocks) {
      if (!b.mesh.visible || !(b.geometry.instanceCount > 0)) continue;
      const kFull = b.mesh.userData.kFull; const fade = b.mesh.userData.fade;
      for (let i = 0; i < b.geometry.instanceCount; i += 1) {
        const k = b.first + i; const absG = s.absG[k]; if (absG > 90) continue; // no magnitude: no light (certainty drawing)
        const x = s.position[k * 3]; const y = s.position[k * 3 + 1]; const z = s.position[k * 3 + 2]; if (!onScreen(x, y, z)) continue;
        let ag = 0; rgb[0] = s.colour[k * 4] / 255; rgb[1] = s.colour[k * 4 + 1] / 255; rgb[2] = s.colour[k * 4 + 2] / 255;
        if (dust) {
          const o = k * DUST_ATTR; const x0 = s.dustAttr[o]; const code = s.dustAttr[o + 1]; const ag08 = s.dustAttr[o + 2]; const e08 = s.dustAttr[o + 3];
          if (code > 0) {
            const top = code === 2 || code === 4; let xTo = x0;
            if (dustOn) { const r = correctedDust(ag08, e08, x0, integrateA0Path(dust.grid, schedule.camera, [x, y, z], maxSteps), integrateA0Path(dust.grid, SUN, [x, y, z], maxSteps), top, methodWeight(schedule.camera)); ag = r.ag - ag08; xTo = x0 + r.e; } else ag = -ag08;
            if (code >= 3) { const from = colourAt(dust.lut, x0 + e08); const to = colourAt(dust.lut, xTo); for (let q = 0; q < 3; q += 1) rgb[q] *= to[q] / Math.max(from[q], 1e-6); }
          }
        }
        const w = i < kFull ? 1 : fade; const l = w * screenLightOf(starLightAt(absG + ag, Math.hypot(x - cam[0], y - cam[1], z - cam[2])), dpr);
        starLight += l * (rgb[0] + rgb[1] + rgb[2]); counted += 1;
      }
    }
    let blobLight = 0; const n = blobGeometry ? blobGeometry.instanceCount : 0;
    for (let i = 0; i < n; i += 1) if (onScreen(blobArrays.center[i * 3], blobArrays.center[i * 3 + 1], blobArrays.center[i * 3 + 2])) blobLight += blobArrays.light[i * 3] + blobArrays.light[i * 3 + 1] + blobArrays.light[i * 3 + 2];
    return { stars: starLight, blobs: blobLight, total: starLight + blobLight, starsCounted: counted };
  }

  const turnChannel = new MessageChannel(); let turning = null; // COS-V2-14: one for every wait of frameDone (a new one each time held the page up to be cleaned away)
  const turn = () => { turning ??= new Promise((r) => { turnChannel.port1.onmessage = () => { turning = null; r(); }; turnChannel.port2.postMessage(0); }); return turning; }; // COS-V2-16b: more than one wait at a time: they share it
  return {
    backend: actual,
    setTiles,
    update,
    plan,
    setSunStar,
    get sunMagnitude() { return sunStar?.g ?? null; },
    /** COS-V2-19: the magnitude of the Sun seen from a place, by the same dust as the image; null beside it. */
    sunFrom(at) { const d = Math.hypot(...at); if (!sunStar || d < SUN_NEAR_PC) return null; const a0 = dust && dustOn && dustShare > 0 ? dustShare * integrateA0Path(dust.grid, at, SUN, maxSteps) : 0; return sunStar.absG + 5 * Math.log10(d) - 5 + agAt(sunStar.bpRp, a0, false); },
    /** COS-V2-14: the parts of the cubes drawn now ({ first, count, kFull, fade }), for the count of the stars that appear at once. */
    get drawnParts() { return partsNow(); },
    /** COS-V2-14: the next choice computes its dust from the exact place of the camera, not from the last place within a quarter of a voxel. */
    renewDust() { schedule?.forget(); },
    setShells,
    /** COS-V2-10: the tiers on (booleans), the near block hidden (its tier off), the blocks drawn whole because a tier edge cuts them. */
    get tiersOn() { return tierOn.slice(); },
    get nearHidden() { return nearHidden; },
    get cutBlocks() { return [...cutBlocks]; },
    refresh,
    predictLight,
    /** COS-V2-09: the dust drawn (true) or not (false: the same stars at their intrinsic light and colour); call update() after. */
    setDustOn(on) { dustOn = Boolean(dust) && on; uDustOn.value = dustOn ? 1 : 0; },
    get dustOn() { return dustOn; },
    summedNearerThan,
    setSelection,
    certainty,
    /** COS-V2-07, to pick a star: the parts of the star arrays drawn now (first, count), and the camera's view-projection (column-major). */
    drawnRanges() {
      const list = [];
      if (full?.mesh.visible) list.push({ first: 0, count: totalStars });
      for (const b of blocks) {
        if (!(b.mesh.visible && b.geometry.instanceCount > 0)) continue;
        // COS-V2-10: a block cut by the edge of a tier gives only its stars inside the tiers that are on (the others are not drawn)
        if (shells && cutBlocks.has(b.index)) list.push(...keptRuns(b.first, b.geometry.instanceCount, b.index));
        else list.push({ first: b.first, count: b.geometry.instanceCount, block: b.index });
      }
      return list;
    },
    /** COS-V2-17b: the same parts, those cut by the edge of a tier whole (cut: true, their stars to be asked by inTiersOn): for the few stars that are looked for. */
    drawnBlocks() {
      const list = full?.mesh.visible ? [{ first: 0, count: totalStars, cut: false }] : [];
      for (const b of blocks) if (b.mesh.visible && b.geometry.instanceCount > 0) list.push({ first: b.first, count: b.geometry.instanceCount, block: b.index, cut: Boolean(shells) && cutBlocks.has(b.index) });
      return list;
    },
    inTiersOn,
    viewProjection() { return new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements.slice(); },
    get leafCount() { return leaves.length; },
    setCamera(v) {
      view = v; camera.fov = v.fovDeg; camera.aspect = width / height; camera.position.fromArray(v.position); if (v.up) camera.up.fromArray(v.up); else camera.up.set(0, 0, 1); // COS-V2-16: a view may have its own up (a constellation as seen from Earth)
      camera.lookAt(v.position[0] + v.forward[0], v.position[1] + v.forward[1], v.position[2] + v.forward[2]); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
      uFocal.value = bufferH / (2 * Math.tan((v.fovDeg * Math.PI) / 360));
      const t = 2 * Math.tan((v.fovDeg * Math.PI) / 360) / height; uPixSr.value = t * t; uForward.value.fromArray(v.forward).normalize();
      if (sky) sky.mesh.position.fromArray(v.position); // the sky is around the camera
      placeSun();
    },
    /** COS-V2-11: the background (background.js): the faint map (half floats, w x h RGBA) and the bright stars; on / off. */
    setSkyMap,
    setSkyStars, setSkyWeights,
    /** COS-V2-16b: the light the other stars and the background keep while a figure is open (1: all of it); returns the value in use (1 where the figure cannot be drawn alone: ?grouped=0). */
    prepareFigure, setFigureKeep: (v) => (groups && figureGpu ? post.setKeep(v) : 1), get figureKeep() { return post?.keep ?? 1; },
    setFigureStars, setFigureShare(v) { uFigure.value = v; }, get figureStars() { return figure ? { n: figure.n, share: uFigure.value } : null; },
    /** COS-V2-15: 0 the first picture (setSkyMap which 0, the weights `before`, no star of the tiers), 1 the finished one. */
    setSkyShare(v) { uSkyShare.value = v; }, get skyShare() { return uSkyShare.value; },
    // ---- COS-V2-19, the sky from another star
    prepareMoved, setMovedStars, setMovedShare(v) { uMoved.value = v; }, get movedStars() { return moved?.n ? { n: moved.n, share: uMoved.value } : null; }, dustFrom,
    /** The star the camera stands in (null: none) and the share of its light that is drawn; and of the Sun's. */
    // ---- COS-V2-20
    setReach, get reach() { return { R: reach, behind: uBehind.value }; },
    /** The view as the eye sees it: 0 off, 1 on (between: on its way). */
    setEye(v) { uEye.value = v; uDim.value = 1 + (EYE.background - 1) * v; post.setBias(EYE.ev * v); }, get eye() { return uEye.value; },
    setHost(k, keep = 0, near = null) { uHost.value = k ?? NO_HOST; uHostNear.value = near?.pc ?? 0; if (near) uHostAt.value.set(...near.at); uHostKeep.value = k === null ? 1 : keep; }, get host() { return uHost.value === NO_HOST ? null : { k: uHost.value, keep: uHostKeep.value }; }, setSunKeep(v) { sunKeep = v; if (view) placeSun(); }, get sunKeep() { return sunKeep; },
    setLoaded, dustArrived, setDustShare, get dustPending() { return dustPending; }, get dustShare() { return dustShare; },
    setSkyOn(on) { uSkyOn.value = on ? 1 : 0; for (const m of [sky?.mesh, skyStars?.mesh]) if (m) m.visible = on; },
    /** COS-V2-17: what the flight to the diagram is drawn with (diagram-stars.js), and what of the sky stays behind. */
    get stage() { return { THREE, scene, focusScene, camera, renderer, post, uViewport, uDpr, quad: { position: quadPos, index: quadIndex }, starAg: dustGpu ? (k) => dustGpu.starNodes(k, uDustOn, vec4(1), uDustShare).ag : null }; }, setSkyLeft(field, handed) { uField.value = field; uHanded.value = handed; setStarsOn(field > 0 || handed > 0); for (const m of [sky?.mesh, skyStars?.mesh]) if (m) m.visible = field > 0 && uSkyOn.value === 1; }, get skyLeft() { return [uField.value, uHanded.value]; },
    /** COS-V2-12b, for the times only: the conversion for the screen (and the glow) left out. */
    setPresentOn(on) { presentOn = on; },
    get skyOn() { return uSkyOn.value === 1; },
    /** COS-V2-11: a new size of the canvas (CSS px), without a new renderer: the drawing buffer, the viewport, the camera. */
    resize(w, h) {
      width = w; height = h; renderer.setSize(w, h, false); bufferW = Math.round(w * dpr); bufferH = Math.round(h * dpr);
      uViewport.value.set(bufferW, bufferH); post?.resize(bufferW, bufferH); if (floatTarget) { floatTarget.dispose(); floatTarget = null; }
      if (view) this.setCamera(view);
    },
    get size() { return { width, height, bufferW, bufferH }; },
    render() {
      flushDust(); if (!physical) { renderer.render(scene, camera); return; }
      drawHdr(); if (presentOn) post.present(); if (selection && uField.value === 1) { renderer.autoClear = false; renderer.render(overlay, camera); renderer.autoClear = true; }
    },
    /** COS-V2-12: the HDR image and its conversion (null for the probe): hdr.js. */
    get post() { return post; },
    light,
    setStarsOn,
    hdrLight,
    measureStar,
    /** COS-V2-12b: resolves when the GPU has done the work submitted so far, without holding the page up (the time of a frame of the app). */
    async frameDone() {
      if (actual === 'webgpu') { await renderer.backend.device.queue.onSubmittedWorkDone(); return; }
      const gl = renderer.backend.gl; const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
      try { while (gl.clientWaitSync(s, 0, 0) === gl.TIMEOUT_EXPIRED) await turn(); } finally { gl.deleteSync(s); }
    },
    /** COS-V2-09c: whether the camera pass of the dust is done for the camera's place (false while spread over frames). */
    get dustSettled() { return !camJob || camJob.left === 0; },
    /**
     * COS-V2-09b, ?dustview=density: the light of the haze (the frame with it minus the frame without it, the same stars) in every square
     * of TILE_PX px. A square whose corners and centre all look past the sphere of the stars (1 % margin; both ways up) must get none.
     */
    async densityOutside() {
      if (!densityObj) return null;
      densityObj.visible = false; const off = await this.screenLight(); densityObj.visible = true; const on = await this.screenLight();
      const inv = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert(); const o = camera.position.toArray();
      const hits = (px, py) => { const v = new THREE.Vector3((px / bufferW) * 2 - 1, (py / bufferH) * 2 - 1, 0.5).applyMatrix4(inv).sub(camera.position).normalize(); return raySphere(o, v.toArray(), sphereRadius * 1.01) !== null; };
      const tw = Math.ceil(bufferW / TILE_PX); const th = Math.ceil(bufferH / TILE_PX);
      let outside = 0; let outsideLit = 0; let hazeOutside = 0; let hazeInside = 0;
      for (let ty = 0; ty < th; ty += 1) for (let tx = 0; tx < tw; tx += 1) {
        const xs = [tx * TILE_PX, Math.min(bufferW, (tx + 1) * TILE_PX), (tx + 0.5) * TILE_PX]; const ys = [ty * TILE_PX, Math.min(bufferH, (ty + 1) * TILE_PX), (ty + 0.5) * TILE_PX];
        let any = false; for (const x of xs) for (const y of ys) if (hits(x, y) || hits(x, bufferH - y)) any = true;
        const haze = on.tiles[ty * tw + tx] - off.tiles[ty * tw + tx];
        if (any) { hazeInside += haze; continue; }
        outside += 1; hazeOutside += haze; if (Math.abs(haze) > 0) outsideLit += 1;
      }
      return { radius: sphereRadius, tiles: tw * th, outside, outsideLit, hazeOutside, hazeInside };
    },
    /** COS-V2-09b: the passes of the dust so far, the octants of summed light clipped in the last choice. */
    get dustStats() { return { ...dustStats, dustCamera: schedule?.camera ?? null }; },
    /** COS-V2-09b: GPU time of the compute passes since the last call (ms), or null. */
    // three keeps the last compute time when no pass ran since: a frame without a pass is 0
    async gpuComputeMs() {
      if (!timestamps) return null;
      const n = dustStats.cameraDispatches + dustStats.sunPasses; const ran = n !== passesTimed; passesTimed = n;
      try { const ms = await renderer.resolveTimestampsAsync(THREE.TimestampQuery.COMPUTE); if (!ran) return 0; return Number.isFinite(ms) && ms >= 0 ? ms : null; } catch (_) { return null; }
    },
    /**
     * COS-V2-09b, the test of the correction on the GPU: the camera pass from the Sun itself over the stars drawn, read back. Every star
     * with dust must keep exactly its 08b values: A_G drawn - A_G of 08b = 0 and the BP-RP drawn = x0 + E of 08b (float32), bit for
     * bit. Then the dust of the current camera is computed again. Returns { stars, agNotZero, colourNotEqual }.
     */
    async checkSunExact() {
      if (!dustGpu) return null;
      flushDust(true); dustGpu.runCamera(renderer, SUN, schedule.ranges);
      const out = new Float32Array(await renderer.getArrayBufferAsync(dustGpu.gOut)); const d = dustGpu.gDust.array; const pos = dustGpu.gPos.array;
      let stars = 0; let agNotZero = 0; let colourNotEqual = 0; let worstAg = 0;
      for (const [first, count] of schedule.ranges) {
        for (let k = first; k < first + count; k += 1) {
          if (!(d[4 * k] > 0.5)) continue; stars += 1;
          if (out[2 * k] !== 0) { agNotZero += 1; worstAg = Math.max(worstAg, Math.abs(out[2 * k])); }
          if (out[2 * k + 1] !== Math.fround(pos[4 * k + 3] + d[4 * k + 2])) colourNotEqual += 1;
        }
      }
      schedule.force(); flushDust(true);
      return { stars, agNotZero, worstAg, colourNotEqual };
    },
    /**
     * COS-V2-12b: the dust kept on the GPU against the dust computed from nothing. Read back as it is after the moves and the loads so far;
     * then the Sun line of every star loaded is set to 0 and both passes run again; read back again. staleSun, staleDrawn: the stars whose
     * numbers differ (any bit); worstAg: the largest difference of the A_G drawn (mag). cpu: every cpuStep-th star drawn against the CPU's
     * own integral (integrateA0Path, correctedDust), the largest difference of the A_G. Must be 0, 0, 0 and small.
     */
    async checkDustFresh(cpuStep = 997) {
      if (!dustGpu) return null;
      flushDust(true); const read = async (a) => new Float32Array(await renderer.getArrayBufferAsync(a));
      const sun0 = await read(dustGpu.gDust); const out0 = await read(dustGpu.gOut);
      dustGpu.gDust.needsUpdate = true; dustGpu.gPos.needsUpdate = true; sunPending = blocks.filter((b) => b.loaded > 0).map((b) => [b.first, b.loaded]); flushDust(true);
      const sun1 = await read(dustGpu.gDust); const out1 = await read(dustGpu.gOut); const pos = dustGpu.gPos.array; const cam = schedule.camera; const w = methodWeight(cam);
      let loaded = 0; let staleSun = 0; let drawn = 0; let staleDrawn = 0; let worstAg = 0; let cpuStars = 0; let cpuWorst = 0;
      for (const b of blocks) for (let k = b.first; k < b.first + b.loaded; k += 1) { if (!(sun1[4 * k] > 0.5)) continue; loaded += 1; if (sun0[4 * k + 3] !== sun1[4 * k + 3]) staleSun += 1; }
      for (const [first, count] of schedule.ranges) for (let k = first; k < first + count; k += 1) {
        const code = sun1[4 * k]; if (!(code > 0.5)) continue; drawn += 1;
        if (out0[2 * k] !== out1[2 * k] || out0[2 * k + 1] !== out1[2 * k + 1]) { staleDrawn += 1; worstAg = Math.max(worstAg, Math.abs(out0[2 * k] - out1[2 * k])); }
        if (k % cpuStep) continue;
        const p = [pos[4 * k], pos[4 * k + 1], pos[4 * k + 2]]; const r = correctedDust(sun1[4 * k + 1], sun1[4 * k + 2], pos[4 * k + 3], integrateA0Path(dust.grid, cam, p, maxSteps), integrateA0Path(dust.grid, SUN, p, maxSteps), code === 2 || code === 4, w);
        cpuStars += 1; cpuWorst = Math.max(cpuWorst, Math.abs(r.ag - sun1[4 * k + 1] - out0[2 * k]));
      }
      return { camera: cam.slice(), weight: w, loaded, staleSun, drawn, staleDrawn, worstAg, cpuStars, cpuWorst };
    },
    async finish() {
      if (actual === 'webgpu') { await renderer.backend.device.queue.onSubmittedWorkDone(); return; }
      const gl = renderer.backend.gl; gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    },
    set onLost(f) { onLost = f; },
    /** COS-V2-22: everything it holds on the graphics card is given back; nothing may be drawn after it. */
    dispose() { if (ended) return; ended = true; const { device, gl } = renderer.backend; try { renderer.dispose(); } finally { device?.destroy?.(); gl?.getExtension?.('WEBGL_lose_context')?.loseContext(); } },
    async compile() { flushDust(true); if (physical) renderer.setRenderTarget(post.target); await renderer.compileAsync(scene, camera); if (physical) renderer.setRenderTarget(null); },
    async gpuMs() { if (!timestamps) return null; try { const ms = await renderer.resolveTimestampsAsync(THREE.TimestampQuery.RENDER); return Number.isFinite(ms) && ms > 0 ? ms : null; } catch (_) { return null; } },
    /** The light of the frame summed over its pixels (linear, before any output conversion), drawn into a float target. */
    async screenLight() {
      if (!floatTarget) floatTarget = new THREE.RenderTarget(bufferW, bufferH, { type: floatType(), format: THREE.RGBAFormat, depthBuffer: false, colorSpace: THREE.LinearSRGBColorSpace });
      flushDust(true); renderer.setRenderTarget(floatTarget); renderer.setClearColor(0x000000, 1); renderer.clear(); renderer.render(scene, camera);
      const px = await renderer.readRenderTargetPixelsAsync(floatTarget, 0, 0, bufferW, bufferH);
      renderer.setRenderTarget(null);
      const half = floatTarget.texture.type === THREE.HalfFloatType;
      const value = half ? (v) => THREE.DataUtils.fromHalfFloat(v) : (v) => v;
      const sum = [0, 0, 0]; let max = 0;
      // Also the light of every square of TILE_PX x TILE_PX pixels: to compare two frames place by place, not only in total.
      const tw = Math.ceil(bufferW / TILE_PX); const tiles = new Float64Array(tw * Math.ceil(bufferH / TILE_PX));
      for (let i = 0; i < px.length; i += 4) {
        let l = 0; for (let c = 0; c < 3; c += 1) { const v = value(px[i + c]); sum[c] += v; l += v; if (v > max) max = v; }
        const p = i / 4; tiles[Math.floor(Math.floor(p / bufferW) / TILE_PX) * tw + Math.floor((p % bufferW) / TILE_PX)] += l;
      }
      return { rgb: sum, total: sum[0] + sum[1] + sum[2], max, type: half ? 'half-float' : 'float32', tiles };
    },
    get info() {
      let adapter = null;
      if (actual === 'webgpu') { const a = renderer.backend.device.adapterInfo; adapter = a ? `${a.vendor} ${a.architecture} ${a.description}`.trim() : null; }
      else { const gl = renderer.backend.gl; const ext = gl.getExtension('WEBGL_debug_renderer_info'); adapter = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); }
      return { backend: actual, drawingBuffer: [bufferW, bufferH], dpr, adapter, blocks: blocks.length, leaves: leaves.length, starDraws: groups ? Number(groupMesh.visible) : blocks.filter((b) => b.mesh.visible).length, drawCallsLodMax: blocks.length + 1, drawCallsAll: 1, floatTarget: floatType() === THREE.FloatType ? 'float32' : 'half-float',
        timestamps: actual === 'webgpu' ? renderer.backend.device.features.has('timestamp-query') : Boolean(renderer.backend.gl.getExtension('EXT_disjoint_timer_query_webgl2')) };
    },
  };
}
