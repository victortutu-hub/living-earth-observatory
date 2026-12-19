// INS-06: the textures of the computed shells, drawn (three.js; loaded with the scene only). Each is an overlay on a
// surface the scene already has (a cut face or the outer surface), darkening it along lines; which lines, how strong and
// how large comes from the registry (sun-interior-textures.js), and a texture that is not registered cannot be made.
// The core's emissivity is not an overlay: it is the brightness of the face's own vertex colours (the scene).
import * as THREE from '../../lib/three@0.185.1/build/three.module.js';
import { MAX_CELL_LAYERS, convectionLayers, streakSlide } from './sun-interior-textures.js';

const MAX_RINGS = 12;
const LATS = 19; // the latitudes of the HMI grid: 0..90, every 5 degrees
const VERTEX = `
  varying vec3 vPos; varying float vFacing;
  void main() {
    vPos = position;
    vFacing = abs(normalize(normalMatrix * normal).z);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const HEAD = `
  varying vec3 vPos; varying float vFacing;
  uniform float uOpacity; uniform vec3 uInk;
  const float TURN = 6.283185307179586;
  float hash12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  void ink(float a) { if (a * uOpacity < 0.004) discard; gl_FragColor = vec4(uInk, a * uOpacity); }`;
const TAIL = '\n#include <colorspace_fragment>\n}';

// Lines at the given radii, one pixel wide.
const RINGS = `${HEAD}
  uniform float uRings[${MAX_RINGS}]; uniform int uCount;
  void main() {
    float r = length(vPos); float px = max(fwidth(r), 1e-6); float a = 0.0;
    for (int i = 0; i < uCount; i++) a = max(a, 1.0 - smoothstep(0.35, 1.15, abs(r - uRings[i]) / px));
    ink(0.62 * a);${TAIL}`;

// Streaks on the parallels of the HMI grid, strength by latitude; on the cut face (uFace 1) their cross sections.
const STREAKS = `${HEAD}
  uniform float uStrength[${LATS}]; uniform float uSlide[${LATS}]; uniform float uMaxLat; uniform float uFace;
  void main() {
    float r = length(vPos);
    float lat = degrees(asin(clamp(vPos.y / r, -1.0, 1.0)));
    float row = floor(lat / 5.0 + 0.5);
    int k = int(min(abs(row), ${LATS - 1}.0));
    if (abs(row) * 5.0 > uMaxLat + 0.01) discard;
    float px = max(fwidth(lat), 1e-5);
    float line = 1.0 - smoothstep(0.45, 1.35, abs(lat - row * 5.0) / px);
    float dash = 1.0;
    if (uFace < 0.5) {
      float n = max(6.0, floor(34.0 * cos(radians(row * 5.0)) + 0.5));
      float c = (atan(vPos.z, -vPos.x) - uSlide[k]) / TURN * n;
      float id = mod(floor(c), n); float f = fract(c);
      float len = 0.55 + 0.35 * hash12(vec2(id, row + 40.0));
      dash = smoothstep(0.0, 0.08, f) * (1.0 - smoothstep(len - 0.12, len, f)) * smoothstep(0.05, 0.3, vFacing);
    }
    ink(0.95 * uStrength[k] * line * dash);${TAIL}`;

// Cells of a cut face: one jittered centre per cell, layer by layer; dark lanes where two centres are equally near.
const CELLS_FACE = `${HEAD}
  uniform float uR0[${MAX_CELL_LAYERS}]; uniform float uR1[${MAX_CELL_LAYERS}]; uniform int uCount; uniform float uTime; uniform float uSalt;
  void main() {
    vec2 q = vec2(length(vPos.xz), vPos.y); float r = length(q); float theta = atan(q.x, q.y);
    int j = uCount - 1;
    for (int i = 0; i < uCount; i++) if (r < uR1[i]) { j = i; break; }
    float f1 = 1e3; float f2 = 1e3;
    for (int dj = -1; dj <= 1; dj++) {
      int l = j + dj; if (l < 0 || l >= uCount) continue;
      float size = uR1[l] - uR0[l]; float n = max(3.0, floor(0.25 * TURN * (uR0[l] + uR1[l]) / size + 0.5));
      float ci = floor(2.0 * theta / TURN * n);
      for (int di = -2; di <= 2; di++) {
        float c = ci + float(di); if (c < 0.0 || c >= n) continue;
        vec2 id = vec2(c + uSalt, float(l) * 7.0 + 3.0);
        float a = TURN * hash12(id + 91.0) + uTime * (0.3 + 0.3 * hash12(id + 57.0));
        vec2 h = (vec2(hash12(id), hash12(id + 17.0)) - 0.5) * 0.6 + 0.16 * vec2(cos(a), sin(a));
        float rs = uR0[l] + size * (0.5 + h.x); float ts = 0.5 * TURN / n * (c + 0.5 + h.y);
        float d = distance(q, rs * vec2(sin(ts), cos(ts)));
        if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
      }
    }
    float px = 0.5 * (length(dFdx(vPos)) + length(dFdy(vPos)));
    ink(0.6 * (1.0 - smoothstep(0.5 * px, 1.3 * px + 0.14 * (uR1[j] - uR0[j]), f2 - f1)));${TAIL}`;

// Cells of the outer surface: the same on the sphere, all of one size (that of the outermost layer).
const CELLS_SURFACE = `${HEAD}
  uniform float uCell; uniform float uTime;
  void main() {
    vec3 p = vPos / uCell; vec3 b = floor(p); float f1 = 1e3; float f2 = 1e3;
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
      vec3 c = b + vec3(float(x), float(y), float(z)); vec2 id = vec2(c.x + 37.0 * c.z + 5000.0, c.y + 61.0 * c.z + 9000.0);
      float a = TURN * hash12(id + 91.0) + uTime * (0.3 + 0.3 * hash12(id + 57.0));
      vec3 h = 0.5 + (vec3(hash12(id), hash12(id + 17.0), hash12(id + 29.0)) - 0.5) * 0.7 + 0.14 * vec3(cos(a), sin(a), cos(a + 2.0));
      float d = distance(p, c + h);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
    }
    float px = 0.5 * (length(dFdx(p)) + length(dFdy(p)));
    ink(0.42 * (1.0 - smoothstep(0.3 * px, 0.9 * px + 0.16, f2 - f1)) * smoothstep(0.1, 0.5, vFacing));${TAIL}`;

const padded = (values, n) => Float32Array.from({ length: n }, (_, i) => values[i] ?? 0);

/**
 * @param {{ registry: ReturnType<typeof import('./sun-interior-textures.js').createTextureRegistry>,
 *   shells: Array<{ plan: object, index: number, faces: THREE.Mesh[], outer: THREE.Mesh }>,
 *   keep: Function, daysPerSecond?: number }} options
 */
export function createTextureOverlays({ registry, shells, keep, daysPerSecond = 0 }) {
  const { drive } = registry;
  const list = [];
  const shellOf = (id) => shells.find((sh) => sh.plan.id === registry.get(id).shell);
  function overlay(id, base, fragmentShader, uniforms, { renderOrder, side }) {
    const { shell, modes } = registry.get(id); // refuses what is not registered
    const material = keep(new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader, transparent: true, depthWrite: false, side,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2, // on the surface it draws on
      uniforms: { uOpacity: { value: 0 }, uInk: { value: new THREE.Color(0x2a0f08) }, ...uniforms },
    }));
    const mesh = new THREE.Mesh(base.geometry, material);
    mesh.renderOrder = renderOrder;
    mesh.visible = false;
    mesh.userData.texture = id;
    base.parent.add(mesh);
    list.push({ id, mesh, material, shell, modes });
  }
  const onFaces = (id, shader, make) => {
    const sh = shellOf(id);
    sh.faces.forEach((face, i) => overlay(id, face, shader, make(i), { renderOrder: sh.index + 0.2, side: THREE.DoubleSide }));
  };
  const onSurface = (id, shader, uniforms) => { const sh = shellOf(id); overlay(id, sh.outer, shader, uniforms, { renderOrder: 10.5 + sh.index, side: THREE.FrontSide }); };

  for (const id of ['isodensity-core', 'isodensity-radiative']) {
    const radii = drive.ringsOf(shellOf(id).plan).map((x) => x.r);
    onFaces(id, RINGS, () => ({ uRings: { value: padded(radii, MAX_RINGS) }, uCount: { value: Math.min(MAX_RINGS, radii.length) } }));
  }
  const slide = { value: new Float32Array(LATS) };
  const streaks = (face) => ({ uStrength: { value: padded(drive.shear.rows.map((r) => r.strength), LATS) }, uSlide: slide, uMaxLat: { value: drive.maxLatDeg }, uFace: { value: face } });
  onSurface('tachocline-shear', STREAKS, streaks(0));
  onFaces('tachocline-shear', STREAKS, () => streaks(1));
  const time = { value: 0 };
  const r0 = { value: new Float32Array(MAX_CELL_LAYERS) }; const r1 = { value: new Float32Array(MAX_CELL_LAYERS) };
  const count = { value: 0 }; const cell = { value: 1 };
  onFaces('convection-cells', CELLS_FACE, (i) => ({ uR0: r0, uR1: r1, uCount: count, uTime: time, uSalt: { value: 131 * i } }));
  onSurface('convection-cells', CELLS_SURFACE, { uCell: cell, uTime: time });
  let layers = [];

  return {
    list,
    get layers() { return layers; },
    /** The smallest cell drawn (R☉): the layers of cells from it. */
    setMinCell(minCell) {
      const { rInner, rOuter } = shellOf('convection-cells').plan;
      layers = convectionLayers(drive.cellSizeAt, rInner, rOuter, minCell);
      r0.value.set(padded(layers.map((l) => l.r0), MAX_CELL_LAYERS));
      r1.value.set(padded(layers.map((l) => l.r1), MAX_CELL_LAYERS));
      count.value = layers.length;
      cell.value = layers[layers.length - 1].size;
    },
    /** Seconds of the cells' stylised motion (never called where they are still). */
    setTime(seconds) { time.value = seconds; },
    /** "Rotation": the streaks slid by the difference of rotation across the layer. */
    setSlide(seconds) { drive.shear.rows.forEach((row, i) => { slide.value[i] = streakSlide(row.deltaNhz, seconds, daysPerSecond) % (2 * Math.PI); }); },
    /** Opacity of a shell's textures, in the current colour mode. */
    apply(shell, opacity, mode) {
      for (const o of list) {
        if (o.shell !== shell) continue;
        o.material.uniforms.uOpacity.value = opacity;
        o.mesh.visible = opacity > 0.001 && o.modes.includes(mode);
      }
    },
  };
}
