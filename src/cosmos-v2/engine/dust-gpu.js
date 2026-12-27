// COS-V2-09: the dust on the GPU (three.js TSL), the same steps as dust-grid.js on the CPU. NOT DEPLOYED (the engine of Living Cosmos v2, COS-V2-10).
// - dustTexture: the grid (A0 per pc, half floats) as a 3D texture, linear filter, clamp-to-edge (as sampleGrid).
// - densityMesh: ?dustview=density, the dust drawn as a faint green haze (not light: a colour no star has), COS-V2-09b: inside the
//   sphere of the stars only (the radius of the tiles loaded), nothing drawn outside it.
// COS-V2-09b: the dust of every star is no longer marched in the vertex shader of every frame (4 vertices x every star x every frame),
// but in compute passes whose result is kept (createDustCompute), and only when needed:
//   - the Sun pass, once per star when its record arrives: A0 of the grid line Sun -> star (gDust.w);
//   - the camera pass, when the camera has moved by more than MOVE_VOXELS of a voxel or the stars drawn change: A0 of the grid line
//     camera -> star, then the differential correction (dust-grid.js correctedDust):
//       A_G = A_G(08b) + [A_G(grid, camera) - A_G(grid, Sun)], E the same, clipped at 0 (marked below), kept in gOut;
//   - the star materials read gOut (starNodes): nothing is integrated while the camera stands still.
// The steps of a line are proportional to its length inside the cube (STEP_VOXELS voxel each, at most STEPS, as stepsFor).
// Absorption only: a star is never brighter than with its dust taken away (A_G >= 0), the reddening moves the colour along the
// table of star colours.
import * as THREE from '../../../lib/three@0.185.1/build/three.webgpu.js';
import { LAW } from './dust.js';
import { GRID_HALF, STEPS, STEP_VOXELS } from './dust-grid.js';

const { Fn, If, float, int, uint, vec2, vec3, vec4, select, clamp, min, max, mix, abs, floor, ceil, length, normalize, exp, sqrt, dot, Loop,
  texture3DLevel, uniformArray, uniform, storage, instanceIndex, cameraPosition, positionWorld } = THREE.TSL;

/** The 3D texture of a grid (n, Uint16Array of half floats, x fastest). */
export function dustTexture(n, halfBits) {
  const t = new THREE.Data3DTexture(halfBits, n, n, n);
  t.format = THREE.RedFormat; t.type = THREE.HalfFloatType; t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter;
  t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.wrapR = THREE.ClampToEdgeWrapping;
  t.unpackAlignment = 1; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
}

const poly = (c, x, a) => float(c[0]).add(x.mul(c[1])).add(x.mul(x).mul(c[2])).add(x.mul(x).mul(x).mul(c[3])).add(a.mul(c[4])).add(a.mul(a).mul(c[5])).add(a.mul(a).mul(a).mul(c[6]))
  .add(a.mul(x).mul(c[7])).add(a.mul(x).mul(x).mul(c[8])).add(x.mul(a).mul(a).mul(c[9]));
const slope = (c, x, a) => float(c[1]).add(x.mul(2 * c[2])).add(x.mul(x).mul(3 * c[3])).add(a.mul(c[7])).add(a.mul(x).mul(2 * c[8])).add(a.mul(a).mul(c[9]));
/** dust.js kExt in TSL: the polynomial inside [xMin, xMax], its edge below, its tangent above. */
const kExtNode = (c, x, a) => poly(c, clamp(x, LAW.xMin, LAW.xMax), a).add(select(x.greaterThan(LAW.xMax), slope(c, float(LAW.xMax), a).mul(x.sub(LAW.xMax)), float(0)));
const kBoth = (band, x, a, top) => select(top, kExtNode(LAW.HRDTop[band], x, a), kExtNode(LAW.MainSequence[band], x, a));
const agNode = (x0, a0, top) => kBoth('kG', x0, a0, top).mul(a0);
const reddeningNode = (x0, a0, top) => kBoth('kBP', x0, a0, top).sub(kBoth('kRP', x0, a0, top)).mul(a0);

/**
 * The A0 of the segment a -> b through the texture (dust-grid.js integrateA0Path): clipped to the cube, in n equal parts, n
 * proportional to the clipped length (one per stepVoxels voxel, 1 .. maxSteps), the density in the middle of each. Inside an Fn.
 */
export function segmentA0Path(tex, a, b, { maxSteps = STEPS, stepPc, half = GRID_HALF } = {}) {
  const d = b.sub(a);
  const safe = select(abs(d).lessThan(vec3(1e-9)), vec3(1e-9), d);
  const u = vec3(-half).sub(a).div(safe); const v = vec3(half).sub(a).div(safe);
  const lo = min(u, v); const hi = max(u, v);
  const t0 = max(max(max(lo.x, lo.y), lo.z), 0); const t1 = min(min(min(hi.x, hi.y), hi.z), 1);
  const span = max(t1.sub(t0), 0); const len = length(d).mul(span);
  const n = int(clamp(ceil(len.div(stepPc)), 1, maxSteps)).toVar(); const nf = float(n);
  const acc = float(0).toVar();
  Loop({ start: int(0), end: n, type: 'int', condition: '<' }, ({ i }) => {
    const t = t0.add(float(i).add(0.5).div(nf).mul(span));
    acc.addAssign(texture3DLevel(tex, a.add(d.mul(t)).add(half).div(2 * half), int(0)).r);
  });
  return acc.mul(len).div(nf);
}

/** The uniform array of the colour table (vec3 per entry). */
export const lutNode = (lut) => uniformArray(Array.from({ length: lut.count }, (_, b) => new THREE.Vector3(lut.rgb[b * 3], lut.rgb[b * 3 + 1], lut.rgb[b * 3 + 2])), 'vec3');
/** The colour of the table at BP-RP x (between the entries, held at the ends), as dust-grid.js colourAt. */
const colourAtNode = (lut, node, x) => {
  const f = clamp(x.sub(lut.min).div(lut.step), 0, lut.count - 1); const i = min(floor(f), lut.count - 2); const t = f.sub(i);
  const c0 = node.element(int(i)); const c1 = node.element(int(i).add(1));
  return c0.add(c1.sub(c0).mul(t));
};

/** The most ranges of stars one pass can take (the blocks of the tiles: 294 now); more are done in several passes. */
export const MAX_RANGES = 1024;
const RANGE_HALVINGS = 10; // log2(MAX_RANGES): the binary search of a thread's range

/**
 * COS-V2-09b: the dust of every star kept on the GPU. total: the stars of the arrays; grid: { n, half, size } (dust-grid.js);
 * texture: dustTexture; lut: colourTable. Per star (global index k, the order of the star arrays):
 *   gPos  vec4 (x, y, z, x0: the intrinsic BP-RP, or the typical one)          written by the CPU (setStars)
 *   gDust vec4 (DUST_CODE, A_G of 08b, E(BP-RP) of 08b, A0 grid Sun -> star)    x..z by the CPU, w by the Sun pass
 *   gOut  vec2 (A_G drawn - A_G of 08b, the BP-RP drawn)                         the camera pass
 * The passes run over lists of ranges [first, first + count) of the star arrays (a thread finds its star by a binary search).
 */
export function createDustCompute({ total, grid, texture, lut, maxSteps = STEPS, stepVoxels = STEP_VOXELS }) {
  const gPos = new THREE.StorageInstancedBufferAttribute(new Float32Array(total * 4), 4);
  const gDust = new THREE.StorageInstancedBufferAttribute(new Float32Array(total * 4), 4);
  const gOut = new THREE.StorageInstancedBufferAttribute(new Float32Array(total * 2), 2);
  const opts = { maxSteps, stepPc: stepVoxels * grid.size, half: grid.half };
  const lutU = lutNode(lut);
  const pass = (writesSun) => {
    const ranges = new THREE.StorageBufferAttribute(new Uint32Array(MAX_RANGES * 2), 2);
    const uCount = uniform(0, 'uint'); const uRanges = uniform(1, 'uint'); const uFrom = uniform(new THREE.Vector3());
    const uW = uniform(1); // COS-V2-09c: the weight of the correction (dust-grid.js methodWeight)
    const sRanges = storage(ranges, 'uvec2', MAX_RANGES).toReadOnly();
    const sPos = storage(gPos, 'vec4', total).toReadOnly(); const sDust = storage(gDust, 'vec4', total); const sOut = storage(gOut, 'vec2', total);
    const node = Fn(() => {
      const i = instanceIndex;
      If(i.lessThan(uCount), () => {
        // the range of thread i: the last r with ranges[r].x (the count of the threads before it) <= i
        const lo = uint(0).toVar(); const hi = uRanges.toVar();
        Loop(RANGE_HALVINGS, () => { const mid = lo.add(hi).div(uint(2)); If(sRanges.element(mid).x.lessThanEqual(i), () => { lo.assign(mid); }).Else(() => { hi.assign(mid); }); });
        const r = sRanges.element(lo); const k = r.y.add(i.sub(r.x));
        const p4 = sPos.element(k); const d4 = sDust.element(k); const code = d4.x;
        If(code.greaterThan(0.5), () => {
          // the same line integral in both passes (the Sun pass from uFrom = 0): with the camera at the Sun, the two are equal bit for bit
          const a0 = segmentA0Path(texture, uFrom, p4.xyz, opts);
          // COS-V2-09c: the Sun pass also writes the 08b values as the star's drawn dust, until a camera pass reaches it (spread over frames)
          if (writesSun) { sDust.element(k).assign(vec4(d4.xyz, a0)); sOut.element(k).assign(vec2(0, p4.w.add(d4.z))); return; }
          const x0 = p4.w; const a0s = d4.w; const top = code.greaterThan(1.5).and(code.lessThan(2.5)).or(code.greaterThan(3.5));
          // dust-grid.js correctedDust: w A_G(08b) + [A_G(camera) - w A_G(Sun)] (w = 1: the correction; w = 0: the grid alone)
          const agRaw = d4.y.mul(uW).add(agNode(x0, a0, top).sub(agNode(x0, a0s, top).mul(uW)));
          const eRaw = d4.z.mul(uW).add(reddeningNode(x0, a0, top).sub(reddeningNode(x0, a0s, top).mul(uW)));
          // CLIP (COS-V2-09b): a corrected A_G or E below 0 is drawn as 0 (no dust), never as light added; how many and by how much:
          // tools/cosmos-dust-camera-compare.mjs (docs/cosmos-dust-validation.md, COS-V2-09b).
          sOut.element(k).assign(vec2(max(agRaw, 0).sub(d4.y), x0.add(max(eRaw, 0))));
        }).Else(() => { sOut.element(k).assign(vec2(0, p4.w.add(d4.z))); });
      });
    })().compute(1);
    return { node, ranges, uCount, uRanges, uFrom, uW };
  };
  const sun = pass(true); const cam = pass(false);
  /** Runs a pass over [first, count] ranges (several dispatches when there are more than MAX_RANGES). Returns the threads. */
  function run(renderer, p, list) {
    let threads = 0;
    for (let a = 0; a < list.length; a += MAX_RANGES) {
      const part = list.slice(a, a + MAX_RANGES); const arr = p.ranges.array; let sum = 0;
      part.forEach(([first, count], r) => { arr[r * 2] = sum; arr[r * 2 + 1] = first; sum += count; });
      if (sum === 0) continue;
      // three builds a bounds check against node.count (instanceIndex >= count returns), so the count is set per dispatch
      p.ranges.needsUpdate = true; p.uCount.value = sum; p.uRanges.value = part.length; p.node.count = sum;
      renderer.compute(p.node, sum); threads += sum;
    }
    return threads;
  }
  // the vertex side: read-only views of the same buffers
  const rPos = storage(gPos, 'vec4', total).toReadOnly(); const rDust = storage(gDust, 'vec4', total).toReadOnly(); const rOut = storage(gOut, 'vec2', total).toReadOnly();
  return {
    gPos, gDust, gOut,
    /** The place of star k (global index node) for the materials. */
    positionNode: (k) => rPos.element(k).xyz,
    /**
     * The dust of star k as drawn: { ag (mag added to the magnitude of the stars as observed), rgb (the colour) }. on: uniform 0/1;
     * aColour: the colour attribute (as observed). On: A_G(drawn) - A_G(08b) and the colour of the BP-RP drawn, as a factor on the
     * observed colour (lut(x) / lut(x observed): 1 when nothing changed). Off (?dust=0 in the same scene): - A_G(08b), the intrinsic colour.
     */
    starNodes(k, on, aColour, share = null) { // COS-V2-15: share: how much of the camera line, over the Sun line of the record (null: all)
      const p4 = rPos.element(k); const d4 = rDust.element(k); const o2 = rOut.element(k);
      const code = d4.x; const has = code.greaterThan(0.5); const coloured = code.greaterThan(2.5); const isOn = on.greaterThan(0.5);
      const ag = select(has, select(isOn, share ? o2.x.mul(share) : o2.x, d4.y.negate()), float(0));
      const xObs = p4.w.add(d4.z); const xTo = select(isOn, share ? mix(xObs, o2.y, share) : o2.y, p4.w);
      const factor = colourAtNode(lut, lutU, xTo).div(max(colourAtNode(lut, lutU, xObs), vec3(1e-6)));
      return { ag, rgb: select(coloured, aColour.xyz.mul(factor), aColour.xyz) };
    },
    /** The Sun pass over the ranges [first, count] (stars whose records arrived). */
    runSun(renderer, list) { sun.uFrom.value.set(0, 0, 0); return run(renderer, sun, list); },
    /** The camera pass from `position` over the ranges drawn, the correction at weight w (COS-V2-09c). */
    runCamera(renderer, position, list, w = 1) { cam.uFrom.value.set(position[0], position[1], position[2]); cam.uW.value = w; return run(renderer, cam, list); },
    dispose() { /* the buffers go with the renderer */ },
  };
}

export const DENSITY_COLOUR = Object.freeze([0.15, 1.0, 0.35]); // green: no star has this colour
export const DENSITY_LABEL = 'VISUALISATION: dust density (Edenhofer et al. 2024), not light';
/**
 * ?dustview=density: every pixel marches its ray through the dust (march steps); the A0 column C it crosses is shown as a haze of
 * strength `strength` (1 - exp(-C / scale)): a picture of where the dust is, added over the stars, never mixed into their light.
 * COS-V2-09b: only inside the sphere of the stars, radius `radius` (the radius of the tiles loaded: index.tiles.radiusPc), and the cube
 * of the grid: the drawn object is a sphere a little larger than that radius (its back faces), and a ray is marched only through
 * the exact sphere; a pixel whose ray misses it gets nothing, and nothing is drawn outside the sphere's outline.
 */
export function densityMesh(tex, { radius, half = GRID_HALF, march = 96, scale = 1.5, strength = 0.22 } = {}) {
  if (!(radius > 0)) throw new Error('densityMesh: the radius of the sphere of the stars is needed');
  const m = new THREE.NodeMaterial();
  m.side = THREE.BackSide; m.transparent = true; m.depthTest = false; m.depthWrite = false;
  m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneFactor; m.blendEquation = THREE.AddEquation;
  m.fragmentNode = Fn(() => {
    const a = cameraPosition; const dir = normalize(positionWorld.sub(a));
    // the sphere |a + t dir| = radius
    const bq = dot(a, dir); const disc = bq.mul(bq).sub(dot(a, a).sub(radius * radius)); const root = sqrt(max(disc, 0));
    const s0 = max(bq.negate().sub(root), 0); const s1 = bq.negate().add(root);
    // the cube of the grid
    const safe = select(abs(dir).lessThan(vec3(1e-9)), vec3(1e-9), dir);
    const u = vec3(-half).sub(a).div(safe); const v = vec3(half).sub(a).div(safe);
    const c0 = max(max(min(u, v).x, min(u, v).y), min(u, v).z); const c1 = min(min(max(u, v).x, max(u, v).y), max(u, v).z);
    const t0 = max(s0, c0); const t1 = min(s1, c1);
    const span = select(disc.greaterThan(0), max(t1.sub(t0), 0), float(0));
    const acc = float(0).toVar();
    Loop(march, ({ i }) => { const t = t0.add(float(i).add(0.5).div(march).mul(span)); acc.addAssign(texture3DLevel(tex, a.add(dir.mul(t)).add(half).div(2 * half), int(0)).r); });
    const column = acc.mul(span).div(march);
    return vec4(vec3(...DENSITY_COLOUR).mul(float(1).sub(exp(column.div(scale).negate())).mul(strength)), 1);
  })();
  // a sphere of 128 x 64 faces: its faces lie inside the exact sphere by at most 1 - cos(pi / 64) of the radius: drawn 0.2 % larger
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.002, 128, 64), m); mesh.frustumCulled = false; mesh.renderOrder = 5;
  return mesh;
}
