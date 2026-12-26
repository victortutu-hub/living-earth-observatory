// COS-V2-09: the dust on the GPU (three.js TSL), the same steps as probe-dust-grid.js on the CPU. LAB ONLY.
// - dustTexture: the grid (A0 per pc, half floats) as a 3D texture, linear filter, clamp-to-edge (as sampleGrid).
// - starDust: per star, the A0 of the line camera -> star (clipped to the cube, STEPS equal parts, the density in the middle of each),
//   then A_G and the reddened colour by the Gaia law at the star's intrinsic colour (i_dust: x = intrinsic BP-RP, y = DUST_CODE).
// - densityMaterial: ?dustview=density, the dust drawn as a faint green haze (not light: a colour no star has), on the back faces of
//   the cube, marched along every pixel's ray.
// Absorption only: the dust never adds light to a star (A_G >= 0); the reddening moves the colour along the table of star colours.
import * as THREE from '../../../lib/three@0.185.1/build/three.webgpu.js';
import { LAW } from './probe-dust.js';
import { GRID_HALF, STEPS } from './probe-dust-grid.js';

const { Fn, float, int, vec3, vec4, select, clamp, min, max, abs, floor, length, normalize, exp, Loop, texture3DLevel, uniformArray, cameraPosition, positionWorld } = THREE.TSL;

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
/** probe-dust.js kExt in TSL: the polynomial inside [xMin, xMax], its edge below, its tangent above. */
const kExtNode = (c, x, a) => poly(c, clamp(x, LAW.xMin, LAW.xMax), a).add(select(x.greaterThan(LAW.xMax), slope(c, float(LAW.xMax), a).mul(x.sub(LAW.xMax)), float(0)));
const kBoth = (band, x, a, top) => select(top, kExtNode(LAW.HRDTop[band], x, a), kExtNode(LAW.MainSequence[band], x, a));

/** The A0 of the segment a -> b through the texture (probe-dust-grid.js integrateA0). */
export function segmentA0(tex, a, b, steps = STEPS, half = GRID_HALF) {
  const d = b.sub(a);
  const safe = select(abs(d).lessThan(vec3(1e-9)), vec3(1e-9), d);
  const u = vec3(-half).sub(a).div(safe); const v = vec3(half).sub(a).div(safe);
  const lo = min(u, v); const hi = max(u, v);
  const t0 = max(max(max(lo.x, lo.y), lo.z), 0); const t1 = min(min(min(hi.x, hi.y), hi.z), 1);
  const span = max(t1.sub(t0), 0);
  const acc = float(0).toVar();
  Loop(steps, ({ i }) => {
    const t = t0.add(float(i).add(0.5).div(steps).mul(span));
    acc.addAssign(texture3DLevel(tex, a.add(d.mul(t)).add(half).div(2 * half), int(0)).r);
  });
  return acc.mul(length(d).mul(span)).div(steps);
}

/**
 * The dust of a star for the streak / point materials: { ag, rgb } nodes. dust: { texture, on (uniform 0/1), steps, lut (colourTable of
 * probe-dust-grid.js), aDust (vec2 attribute: intrinsic BP-RP, DUST_CODE) }; aPos: the star's place; aColour: its colour attribute (kept
 * for a star without BP-RP or without dust).
 */
export function starDust(dust, aPos, aColour) {
  const code = dust.aDust.y; const x0 = dust.aDust.x;
  const has = code.greaterThan(0.5); const top = code.greaterThan(1.5).and(code.lessThan(2.5)).or(code.greaterThan(3.5)); const coloured = code.greaterThan(2.5);
  const a0 = segmentA0(dust.texture, cameraPosition, aPos, dust.steps ?? STEPS).mul(dust.on).mul(select(has, float(1), float(0)));
  const ag = kBoth('kG', x0, a0, top).mul(a0);
  const obs = x0.add(kBoth('kBP', x0, a0, top).sub(kBoth('kRP', x0, a0, top)).mul(a0));
  const lut = dust.lutNode;
  const f = clamp(obs.sub(dust.lut.min).div(dust.lut.step), 0, dust.lut.count - 1); const i = min(floor(f), dust.lut.count - 2); const t = f.sub(i);
  const c0 = lut.element(int(i)); const c1 = lut.element(int(i).add(1));
  const rgb = select(coloured, c0.add(c1.sub(c0).mul(t)), aColour.xyz);
  return { ag, rgb };
}
/** The uniform array of the colour table (vec3 per entry) for starDust. */
export const lutNode = (lut) => uniformArray(Array.from({ length: lut.count }, (_, b) => new THREE.Vector3(lut.rgb[b * 3], lut.rgb[b * 3 + 1], lut.rgb[b * 3 + 2])), 'vec3');

export const DENSITY_COLOUR = Object.freeze([0.15, 1.0, 0.35]); // green: no star has this colour
export const DENSITY_LABEL = 'VISUALISATION: dust density (Edenhofer et al. 2024), not light';
/**
 * ?dustview=density: a box of the grid's size drawn from inside or outside (back faces), every pixel marching its ray through the cube
 * (march steps), the A0 column C it crosses shown as a haze of strength `strength` (1 - exp(-C / scale)): a picture of where the dust is,
 * added over the stars, never mixed into their light.
 */
export function densityMesh(tex, { half = GRID_HALF, march = 96, scale = 1.5, strength = 0.22 } = {}) {
  const m = new THREE.NodeMaterial();
  m.side = THREE.BackSide; m.transparent = true; m.depthTest = false; m.depthWrite = false;
  m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneFactor; m.blendEquation = THREE.AddEquation;
  m.fragmentNode = Fn(() => {
    const a = cameraPosition; const dir = normalize(positionWorld.sub(a));
    const far = length(positionWorld.sub(a)); // the back face: where the ray leaves the cube
    const safe = select(abs(dir).lessThan(vec3(1e-9)), vec3(1e-9), dir);
    const u = vec3(-half).sub(a).div(safe); const v = vec3(half).sub(a).div(safe);
    const lo = min(u, v); const t0 = max(max(max(lo.x, lo.y), lo.z), 0);
    const span = max(far.sub(t0), 0);
    const acc = float(0).toVar();
    Loop(march, ({ i }) => { const t = t0.add(float(i).add(0.5).div(march).mul(span)); acc.addAssign(texture3DLevel(tex, a.add(dir.mul(t)).add(half).div(2 * half), int(0)).r); });
    const column = acc.mul(span).div(march);
    return vec4(vec3(...DENSITY_COLOUR).mul(float(1).sub(exp(column.div(scale).negate())).mul(strength)), 1);
  })();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2 * half, 2 * half, 2 * half), m); mesh.frustumCulled = false; mesh.renderOrder = 5;
  return mesh;
}
