// INS-02: the interior of the Sun, the three.js scene. Loaded only by sun-interior-controller.js, itself imported
// dynamically by sun-app.js when "Inside the Sun" is pressed (?interior=1 only): nothing of it is asked for when the page
// loads.
//
// What is drawn, and what it is:
//   * Shells 1-4 (core, radiative zone, tachocline, convection zone): COMPUTED. Radii from the model
//     (createSunInteriorModel(...).layers(), Model S + measured boundaries), smooth translucent surfaces with no texture,
//     grain, filament or noise. Each is a thick layer r0..r1 with a quarter cut away; the two faces of the cut are solid
//     and opaque, coloured by the radial temperature profile of the JSON (profileAt) as a continuous gradient over the
//     whole thickness, with their r0 and r1 marked: the only "texture" inside, and it is a graph. The inner wall of
//     the layer is opaque, at the temperature of r0: no empty inside is seen through the cut.
//   * Shells 5-9 (photosphere ... extended corona): OBSERVED layers, here only thin sober shells with their label and
//     the note "observed image · INS-03". No provisional texture: the real images come with INS-03.
//   * Colours (INS-02b): a thermal scale on log10 T, dark red -> orange -> yellow -> white (thermalColour), used as it
//     is for the surfaces, the cut faces and the legend. That colour scale is a STYLISATION.
//   * Spacing: the exploded shells are spread along an oblique axis, not to scale; outside 1 R the radii are
//     compressed on a log scale (displayRadius) so that the extended corona (up to 6 R) fits.
import * as THREE from '../../lib/three@0.185.1/build/three.module.js';

// ---- The colour scale (STYLISATION) ----------------------------------------------------------------------------------
// INS-02b: a thermal scale on log10 T (dark red -> red -> orange -> yellow -> white), defined by control points (T, sRGB)
// interpolated in OKLab (Ottosson 2020), not in RGB. Its CIELAB L* rises strictly with T, never below ~28: no layer
// comes out nearly black, 5 772 K is clearly orange and the core nearly white. The blackbody chromaticity of INS-02 is
// gone (above ~100 kK it made every MK layer the same blue-white).
export const INTERIOR_COLOUR = Object.freeze({
  provenance: 'STYLISATION',
  note: 'thermal colour scale on log10 T, control points interpolated in OKLab; colour = temperature (log scale), not an emission colour',
  tMinK: 3000,
  tMaxK: 1.6e7,
  stops: Object.freeze([
    [3000, '#7f1d12'], [4300, '#b4261a'], [5772, '#e8731c'], [12000, '#f59a2a'],
    [60000, '#fbbf3a'], [400000, '#fdd96a'], [3e6, '#feeeb0'], [1.6e7, '#fffdf6'],
  ].map((p) => Object.freeze(p))),
});

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const hexRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
function srgbToOklab([r, g, b]) {
  const [R, G, B] = [r, g, b].map(toLinear);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function oklabToSrgb([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((v) => toGamma(Math.min(1, Math.max(0, v))));
}
const STOPS_LAB = INTERIOR_COLOUR.stops.map(([t, hex]) => [Math.log10(t), srgbToOklab(hexRgb(hex))]);

/** Position of T on the scale, 0 (tMinK) .. 1 (tMaxK), log10, clamped: the legend's axis. */
export function scalePosition(tK) {
  const u = (Math.log10(Math.max(1, tK)) - Math.log10(INTERIOR_COLOUR.tMinK)) / (Math.log10(INTERIOR_COLOUR.tMaxK) - Math.log10(INTERIOR_COLOUR.tMinK));
  return Math.min(1, Math.max(0, u));
}

/** The colour of a temperature (STYLISATION): sRGB { r, g, b } in 0..1. Pure and deterministic. */
export function thermalColour(tK) {
  const x = Math.min(STOPS_LAB.at(-1)[0], Math.max(STOPS_LAB[0][0], Math.log10(Math.max(1, Number(tK) || 1))));
  let i = 0;
  while (i < STOPS_LAB.length - 2 && x > STOPS_LAB[i + 1][0]) i += 1;
  const [x0, p] = STOPS_LAB[i]; const [x1, q] = STOPS_LAB[i + 1];
  const u = (x - x0) / (x1 - x0);
  const [r, g, b] = oklabToSrgb(p.map((v, k) => v + (q[k] - v) * u));
  return { r, g, b, provenance: INTERIOR_COLOUR.provenance };
}

/** The legend: its ticks (K) and n colours across the bar, from thermalColour (one source with the shells). */
export const LEGEND_TICKS = Object.freeze([[5e3, '5 kK'], [5e4, '50 kK'], [1e6, '1 MK'], [1e7, '10 MK']].map((p) => Object.freeze(p)));
export const LEGEND_TEXT = 'colour = temperature (log scale) · stylisation';
export function legendColours(n) {
  const lo = Math.log10(INTERIOR_COLOUR.tMinK); const hi = Math.log10(INTERIOR_COLOUR.tMaxK);
  return Array.from({ length: n }, (_, i) => { const tK = 10 ** (lo + ((hi - lo) * i) / Math.max(1, n - 1)); return { tK, ...thermalColour(tK) }; });
}

// ---- Geometry of the shells (from the model) -------------------------------------------------------------------------
/** Display radius (R): true inside, log-compressed outside 1 R (spacing not to scale). */
export function displayRadius(r) {
  return r <= 1 ? r : 1 + 0.2 * Math.log(r);
}

const kmOrMk = (t) => (t >= 1e6 ? `${(t / 1e6).toFixed(1)} MK` : `${String(Math.round(t)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} K`);
/** '15.7 MK', '7.1 → 2.2 MK', '5 772 K', '~50 000 K', 'white light'. */
export function formatTemperature(shell) {
  const t = shell.temperatureK;
  const approx = /approximate/.test(shell.temperatureNote || '') ? '~' : '';
  if (t === null || t === undefined) return 'white light';
  if (Array.isArray(t)) {
    const [a, b] = t;
    return a >= 1e6 && b >= 1e6 ? `${(a / 1e6).toFixed(1)} → ${(b / 1e6).toFixed(1)} MK` : `${kmOrMk(a)} → ${kmOrMk(b)}`;
  }
  return `${approx}${kmOrMk(t)}`;
}

const trim = (v) => String(Number(v.toFixed(3)));
/** 'a–b R☉' from the shell's inner and outer radii, or 'r R☉' for a surface. */
export function formatRadius(shell) {
  return shell.rInner === shell.rOuter ? `${trim(shell.rOuter)} R☉` : `${trim(shell.rInner)}–${trim(shell.rOuter)} R☉`;
}

/**
 * The shells as the scene draws them, in the model's order, radii from the model only.
 * @param {ReturnType<ReturnType<typeof import('./sun-interior-model.js').createSunInteriorModel>['layers']>} layers
 */
export function shellPlan(layers) {
  return layers.map((s) => Object.freeze({
    id: s.id, name: s.name, rInner: s.rInner, rOuter: s.rOuter, provenance: s.provenance, source: s.source,
    temperatureK: s.temperatureK, temperatureNote: s.temperatureNote,
    dInner: displayRadius(s.rInner), dOuter: displayRadius(s.rOuter),
    computed: s.provenance === 'COMPUTED',
    label: { name: s.name, radius: formatRadius(s), temperature: formatTemperature(s), tag: s.provenance },
  }));
}

/** The oblique axis of the explosion on screen (right-up), world units = display R: 45 deg by default. */
export const EXPLODE_AXIS = Object.freeze({ x: Math.SQRT1_2, y: Math.SQRT1_2 });
/** The axis for a box: along its diagonal (right-up), between 25 and 80 deg (wide screens flatter, phones steeper). */
export function explodeAxis({ width, height }) {
  const a = Math.min(80, Math.max(25, (Math.atan2(height, width) * 180) / Math.PI)) * (Math.PI / 180);
  return { x: Math.cos(a), y: Math.sin(a) };
}
export const EXPLODE_GAP = 0.22; // display R between neighbouring shells

/** Index of the photosphere (r = 1): the shell that is the observed disc at the start. */
export const discShellIndex = (plan) => Math.max(0, plan.findIndex((s) => s.rInner >= 1 && s.rOuter <= 1 + 1e-9));

/**
 * Where each shell goes in the exploded view: a row along EXPLODE_AXIS in the model's order, the photosphere (the
 * observed disc) on the origin, the shells inside it towards left-down, the ones outside it towards right-up.
 * @returns {{ along: number[], min: {x, y}, max: {x, y} }} along: signed distance of each centre on the axis
 */
export function explodeLayout(plan, axis = EXPLODE_AXIS) {
  const along = [];
  let x = 0;
  plan.forEach((s, i) => {
    x += (i === 0 ? 0 : plan[i - 1].dOuter + EXPLODE_GAP) + s.dOuter;
    along.push(x);
  });
  const origin = along[discShellIndex(plan)];
  const centred = along.map((a) => a - origin);
  const pts = centred.flatMap((a, i) => [a * axis.x - plan[i].dOuter, a * axis.x + plan[i].dOuter]);
  const ys = centred.flatMap((a, i) => [a * axis.y - plan[i].dOuter, a * axis.y + plan[i].dOuter]);
  return { along: centred, axis, min: { x: Math.min(...pts), y: Math.min(...ys) }, max: { x: Math.max(...pts), y: Math.max(...ys) } };
}

const ease = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u < 0.5 ? 4 * u * u * u : 1 - ((-2 * u + 2) ** 3) / 2);
const clamp01 = (u) => Math.min(1, Math.max(0, u));

/** Fade of the scene over the page (0 at t = 0: the page alone, untouched). */
export const sceneFade = (t) => ease(clamp01(t / 0.22));

/**
 * Progress of shell i at the explosion's t: the outer shells leave first, the core last.
 * @returns {number} eased 0..1
 */
export function shellProgress(t, index, count) {
  const stagger = 0.42;
  const order = count <= 1 ? 0 : (count - 1 - index) / (count - 1); // outer (last index) 0, core 1
  const start = order * stagger;
  return ease(clamp01((t - start) / (1 - stagger)));
}

/**
 * The camera at the explosion's t: { x, y } the world point at the centre of the viewport, k the CSS px per display R.
 * t = 0: the photosphere shell (at the origin) exactly on the page's disc (cx, cy, r). t = 1: the whole row in view,
 * clear of the HUD (top) and of the controls (bottom).
 */
export function cameraPose(t, disc, viewport, layout, { top = 64, bottom = 64, left = 24, right = 24 } = {}) {
  const { width: W, height: H } = viewport;
  const k0 = disc.r;
  const c0 = { x: (W / 2 - disc.cx) / k0, y: (disc.cy - H / 2) / k0 };
  const spanX = layout.max.x - layout.min.x; const spanY = layout.max.y - layout.min.y;
  const k1 = Math.min(Math.max(40, W - left - right) / spanX, Math.max(40, H - top - bottom) / spanY);
  const mid = { x: (layout.min.x + layout.max.x) / 2, y: (layout.min.y + layout.max.y) / 2 };
  const c1 = { x: mid.x - (left - right) / 2 / k1, y: mid.y + (bottom - top) / 2 / k1 };
  const e = ease(clamp01(t));
  if (e === 0) return { x: c0.x, y: c0.y, k: k0 };
  return { x: c0.x + (c1.x - c0.x) * e, y: c0.y + (c1.y - c0.y) * e, k: Math.exp(Math.log(k0) + (Math.log(k1) - Math.log(k0)) * e) };
}

/** Screen position (CSS px) of a world point under a camera pose. */
export const toScreen = (pose, viewport, wx, wy) => ({ x: viewport.width / 2 + (wx - pose.x) * pose.k, y: viewport.height / 2 - (wy - pose.y) * pose.k });

// ---- The three.js scene ----------------------------------------------------------------------------------------------
const SHELL_VERTEX = `
  varying vec3 vNormalView;
  void main() {
    vNormalView = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const SHELL_FRAGMENT = `
  uniform vec3 uColour;
  uniform float uOpacity;
  varying vec3 vNormalView;
  void main() {
    float facing = abs(normalize(vNormalView).z);
    float rim = pow(1.0 - facing, 1.6);
    // INS-02b: the colour of the scale as it is (no darkening); only the opacity follows the rim.
    gl_FragColor = vec4(uColour, uOpacity * (0.35 + 0.65 * rim));
    #include <colorspace_fragment>
  }`;

const QUAD_VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const BRIGHT_FRAGMENT = `
  uniform sampler2D tMap; uniform float uThreshold; varying vec2 vUv;
  void main() { vec4 c = texture2D(tMap, vUv); float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c.rgb * smoothstep(uThreshold, uThreshold + 0.35, l), 1.0); }`;
const BLUR_FRAGMENT = `
  uniform sampler2D tMap; uniform vec2 uStep; varying vec2 vUv;
  void main() {
    vec3 s = texture2D(tMap, vUv).rgb * 0.227027;
    s += (texture2D(tMap, vUv + uStep * 1.3846).rgb + texture2D(tMap, vUv - uStep * 1.3846).rgb) * 0.316216;
    s += (texture2D(tMap, vUv + uStep * 3.2308).rgb + texture2D(tMap, vUv - uStep * 3.2308).rgb) * 0.070270;
    gl_FragColor = vec4(s, 1.0);
  }`;
const COMPOSITE_FRAGMENT = `
  uniform sampler2D tScene; uniform sampler2D tBloom; uniform float uStrength; varying vec2 vUv;
  void main() {
    vec4 s = texture2D(tScene, vUv); vec3 b = texture2D(tBloom, vUv).rgb * uStrength;
    gl_FragColor = vec4(s.rgb + b, clamp(s.a + max(b.r, max(b.g, b.b)), 0.0, 1.0));
    #include <colorspace_fragment>
  }`;

/** Moderate bloom: bright pass + two separable blurs at half size, added over the scene. */
function createBloom(renderer, width, height) {
  const opts = { type: THREE.HalfFloatType, depthBuffer: true };
  const sceneTarget = new THREE.WebGLRenderTarget(1, 1, opts);
  const a = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  const b = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const material = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader: QUAD_VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false });
  const bright = material(BRIGHT_FRAGMENT, { tMap: { value: null }, uThreshold: { value: 0.9 } }); // INS-02b: only the near-white core glows
  const blur = material(BLUR_FRAGMENT, { tMap: { value: null }, uStep: { value: new THREE.Vector2() } });
  const composite = material(COMPOSITE_FRAGMENT, { tScene: { value: null }, tBloom: { value: null }, uStrength: { value: 0.35 } });
  composite.transparent = true;
  composite.blending = THREE.NoBlending;
  const pass = (mat, target) => { quad.material = mat; renderer.setRenderTarget(target); renderer.render(quadScene, quadCamera); };
  const bloom = {
    setSize(w, h) {
      const dpr = renderer.getPixelRatio();
      sceneTarget.setSize(Math.max(1, Math.round(w * dpr)), Math.max(1, Math.round(h * dpr)));
      const hw = Math.max(1, Math.round(w * dpr / 2)); const hh = Math.max(1, Math.round(h * dpr / 2));
      a.setSize(hw, hh); b.setSize(hw, hh);
    },
    render(scene, camera) {
      renderer.setRenderTarget(sceneTarget);
      renderer.clear();
      renderer.render(scene, camera);
      bright.uniforms.tMap.value = sceneTarget.texture; pass(bright, a);
      for (let i = 0; i < 2; i += 1) {
        blur.uniforms.tMap.value = a.texture; blur.uniforms.uStep.value.set((1 + i) / a.width, 0); pass(blur, b);
        blur.uniforms.tMap.value = b.texture; blur.uniforms.uStep.value.set(0, (1 + i) / a.height); pass(blur, a);
      }
      composite.uniforms.tScene.value = sceneTarget.texture; composite.uniforms.tBloom.value = a.texture;
      renderer.setRenderTarget(null);
      renderer.clear();
      pass(composite, null);
    },
    dispose() {
      sceneTarget.dispose(); a.dispose(); b.dispose(); quad.geometry.dispose(); bright.dispose(); blur.dispose(); composite.dispose();
    },
  };
  bloom.setSize(width, height);
  return bloom;
}

// The wedge cut away faces the viewer: three's sphere parameter phi, the gap between PHI_CUT_FROM and PHI_CUT_TO.
const PHI_CUT_FROM = Math.PI / 2;
const PHI_CUT_TO = Math.PI;
// The cut seen as an open book in the exploded view: the gap's bisector turned to the viewer, seen a little from above.
const BASE_TILT = new THREE.Euler(0.35, -Math.PI / 4, 0, 'XYZ');

/**
 * Ring radii of a cut face, r0 .. r1 (R): 64 uniform steps, the profile's own points, and more steps wherever the
 * temperature changes fast (a step is halved until log10 T changes by at most 0.02 across it).
 * @param {(r: number) => number} tempAt T (K) at r
 */
export function cutFaceRings(rInner, rOuter, profileRadii, tempAt) {
  const set = new Set();
  for (let i = 0; i <= 64; i += 1) set.add(rInner + ((rOuter - rInner) * i) / 64);
  profileRadii.forEach((r) => { if (r > rInner && r < rOuter) set.add(r); });
  const base = [...set].sort((p, q) => p - q);
  const rings = [base[0]];
  for (let i = 1; i < base.length; i += 1) {
    const split = (p, q, depth) => {
      if (depth < 8 && Math.abs(Math.log10(tempAt(q)) - Math.log10(tempAt(p))) > 0.02) { const m = (p + q) / 2; split(p, m, depth + 1); split(m, q, depth + 1); } else rings.push(q);
    };
    split(base[i - 1], base[i], 0);
  }
  return rings;
}

/**
 * One face of the cut, solid: the half annulus r0..r1 (at the core, r0 = 0: a half disc) in the meridian plane at
 * sphere angle phi, M steps in theta (pole to pole). Pure: { positions, index, rings, M }.
 */
export function cutFaceGrid(rings, phi, M = 48) {
  const positions = []; const index = [];
  rings.forEach((r) => {
    for (let j = 0; j <= M; j += 1) {
      const theta = (Math.PI * j) / M;
      positions.push(-r * Math.cos(phi) * Math.sin(theta), r * Math.cos(theta), r * Math.sin(phi) * Math.sin(theta));
    }
  });
  for (let i = 0; i < rings.length - 1; i += 1) {
    for (let j = 0; j < M; j += 1) {
      const p = i * (M + 1) + j; const q = p + M + 1;
      index.push(p, q, p + 1, p + 1, q, q + 1);
    }
  }
  return { positions, index, rings, M };
}

function cutFaceGeometry(rings, phi, colourOf) {
  const grid = cutFaceGrid(rings, phi);
  const colours = [];
  rings.forEach((r) => { const c = colourOf(r); for (let j = 0; j <= grid.M; j += 1) colours.push(c.r, c.g, c.b); });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(grid.positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  g.setIndex(grid.index);
  return g;
}

/** The outline of a face (its r0 and r1 arcs, its two edges along the axis), as line segments: the slice reads as a slice. */
export function cutFaceOutline(grid) {
  const { positions, rings, M } = grid;
  const at = (i, j) => positions.slice(3 * (i * (M + 1) + j), 3 * (i * (M + 1) + j) + 3);
  const out = [];
  const last = rings.length - 1;
  for (const i of rings[0] > 0 ? [0, last] : [last]) for (let j = 0; j < M; j += 1) out.push(...at(i, j), ...at(i, j + 1));
  for (const j of [0, M]) for (let i = 0; i < last; i += 1) out.push(...at(i, j), ...at(i + 1, j));
  return out;
}

/** The two faces of the cut (sphere angles) and the point of a face where its r0 / r1 marks go (on its equator). */
export const CUT_FACES = Object.freeze([PHI_CUT_FROM, PHI_CUT_TO]);
export const faceMarkPoint = (r, phi) => ({ x: -r * Math.cos(phi), y: 0, z: r * Math.sin(phi) });

/**
 * @param {{ host: HTMLElement, model: ReturnType<typeof import('./sun-interior-model.js').createSunInteriorModel>,
 *   profileRadii: number[], disc: { cx: number, cy: number, r: number, pDeg: number }, bloom: boolean }} options
 */
export function createSunInteriorScene({ host, model, profileRadii, disc, bloom: wantBloom = true }) {
  const plan = shellPlan(model.layers());
  let layout = null;
  const canvas = document.createElement('canvas');
  canvas.className = 'sun-interior-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;';
  host.append(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  renderer.autoClear = true;
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -100, 100);
  camera.position.z = 50;

  const disposables = [];
  const keep = (x) => { disposables.push(x); return x; };
  const tempAt = (r) => { const p = model.profileAt(Math.min(1, Math.max(0, r))); return p ? p.T : INTERIOR_COLOUR.tMinK; };
  const colourAt = (r) => { const c = thermalColour(tempAt(r)); return new THREE.Color().setRGB(c.r, c.g, c.b, THREE.SRGBColorSpace); };
  const observedColour = new THREE.Color().setRGB(0.62, 0.68, 0.74, THREE.SRGBColorSpace); // neutral placeholder (INS-03)

  const shells = plan.map((s, i) => {
    const pivot = new THREE.Group(); // placed along the axis
    const body = new THREE.Group(); // turned (P, tilt, the user's rotation)
    pivot.add(body);
    scene.add(pivot);
    const surfaceColour = s.computed ? colourAt(s.rOuter >= 1 ? 1 : s.rOuter) : observedColour;
    const material = keep(new THREE.ShaderMaterial({
      vertexShader: SHELL_VERTEX, fragmentShader: SHELL_FRAGMENT,
      uniforms: { uColour: { value: surfaceColour }, uOpacity: { value: 0 } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    const sphere = (radius) => keep(new THREE.SphereGeometry(radius, 72, 36, PHI_CUT_TO, 2 * Math.PI - (PHI_CUT_TO - PHI_CUT_FROM)));
    // The outer surface: translucent, the colour of the temperature at r1. Observed shells: their outer surface only.
    const outer = new THREE.Mesh(sphere(s.dOuter), material);
    outer.renderOrder = 10 + i;
    body.add(outer);
    const faces = [];
    let faceMaterial = null;
    let wallMaterial = null;
    let edgeMaterial = null;
    if (s.computed) {
      // The two faces of the cut, solid and opaque, r0..r1, coloured by the profile.
      faceMaterial = keep(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: true }));
      const rings = cutFaceRings(s.rInner, s.rOuter, profileRadii, tempAt);
      edgeMaterial = keep(new THREE.LineBasicMaterial({ color: 0x03060d, transparent: true, opacity: 0, depthWrite: false }));
      for (const phi of CUT_FACES) {
        const mesh = new THREE.Mesh(keep(cutFaceGeometry(rings, phi, colourAt)), faceMaterial);
        mesh.renderOrder = i;
        body.add(mesh);
        faces.push(mesh);
        // A thin dark outline on the face (the colours themselves are the scale's, not darkened).
        const outline = keep(new THREE.BufferGeometry());
        outline.setAttribute('position', new THREE.Float32BufferAttribute(cutFaceOutline(cutFaceGrid(rings, phi)), 3));
        const lines = new THREE.LineSegments(outline, edgeMaterial);
        lines.renderOrder = i;
        body.add(lines);
      }
      // The inner wall (r0), opaque at T(r0): the empty inside of the layer is never seen through the cut.
      if (s.dInner > 0.002) {
        wallMaterial = keep(new THREE.MeshBasicMaterial({ color: colourAt(s.rInner), transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: true }));
        const wall = new THREE.Mesh(sphere(s.dInner), wallMaterial);
        wall.renderOrder = i;
        body.add(wall);
      }
    }
    return { plan: s, pivot, body, material, faceMaterial, wallMaterial, edgeMaterial, faces, index: i };
  });

  const discIndex = discShellIndex(plan);
  const roll = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), ((disc.pDeg || 0) * Math.PI) / 180);
  const tilt = new THREE.Quaternion().setFromEuler(BASE_TILT);
  const identity = new THREE.Quaternion();
  const user = new THREE.Quaternion();
  const work = new THREE.Quaternion();
  let viewport = { width: host.clientWidth || window.innerWidth, height: host.clientHeight || window.innerHeight };
  let bloom = null;
  let progress = 0;
  let userZoom = 1;
  let relaxFrom = null;
  let margins = { top: 64, bottom: 64, left: 24, right: 24 };
  let pose = null;
  let currentDisc = disc;

  /** The row along the diagonal of the free box (the viewport less the margins). */
  function relayout() {
    layout = explodeLayout(plan, explodeAxis({ width: viewport.width - margins.left - margins.right, height: viewport.height - margins.top - margins.bottom }));
    pose = cameraPose(progress, currentDisc, viewport, layout, margins);
  }
  function setSize(width, height) {
    viewport = { width, height };
    relayout();
    renderer.setSize(width, height, false);
    bloom?.setSize(width, height);
  }
  if (wantBloom) {
    try { bloom = createBloom(renderer, viewport.width, viewport.height); } catch (_) { bloom = null; }
  }
  setSize(viewport.width, viewport.height);

  function apply() {
    const t = progress;
    const fade = sceneFade(t);
    pose = cameraPose(t, currentDisc, viewport, layout, margins);
    const k = pose.k * userZoom;
    camera.left = -viewport.width / 2 / k; camera.right = viewport.width / 2 / k;
    camera.top = viewport.height / 2 / k; camera.bottom = -viewport.height / 2 / k;
    camera.position.x = pose.x; camera.position.y = pose.y;
    camera.updateProjectionMatrix();
    shells.forEach((sh) => {
      const u = shellProgress(t, sh.index, shells.length);
      const a = layout.along[sh.index] - layout.along[discIndex];
      // At t = 0 every shell is centred on the disc; the row is reached as u goes to 1.
      const along = layout.along[discIndex] + a * u;
      sh.pivot.position.set(along * layout.axis.x, along * layout.axis.y, 0);
      work.copy(identity).slerp(tilt, ease(clamp01(t / 0.6)));
      sh.body.quaternion.copy(roll).multiply(work).multiply(user);
      // The inner shells appear as the outer ones leave (an inner shell is hidden inside the disc at the start).
      const appear = sh.index === discIndex || !sh.plan.computed ? fade : fade * clamp01(u * 1.6 + 0.15);
      sh.material.uniforms.uOpacity.value = (sh.plan.computed ? 0.5 : 0.32) * appear;
      if (sh.faceMaterial) sh.faceMaterial.opacity = appear;
      if (sh.wallMaterial) sh.wallMaterial.opacity = appear;
      if (sh.edgeMaterial) sh.edgeMaterial.opacity = 0.55 * appear;
      sh.pivot.visible = appear > 0.001;
    });
  }

  return {
    canvas,
    plan,
    get layout() { return layout; },
    /** Room kept free in the exploded view (CSS px): the HUD at the top, the buttons at the bottom. */
    setMargins(next) { margins = { ...margins, ...next }; relayout(); },
    setProgress(t) { progress = clamp01(t); },
    get progress() { return progress; },
    setDisc(next) { currentDisc = next; roll.setFromAxisAngle(new THREE.Vector3(0, 0, 1), ((next.pDeg || 0) * Math.PI) / 180); },
    /** The user's rotation (radians, slow): yaw about the screen's vertical, pitch about its horizontal. */
    rotateBy(dx, dy) {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(dy, dx, 0, 'XYZ'));
      user.premultiply(q).normalize();
    },
    zoomBy(factor) { userZoom = Math.min(2.5, Math.max(0.75, userZoom * factor)); },
    /** The way back: the user's rotation and zoom as they were when it started (s = 1) blended to none (s = 0). */
    relax(s) {
      if (!relaxFrom) relaxFrom = { user: user.clone(), zoom: userZoom };
      user.copy(identity).slerp(relaxFrom.user, clamp01(s));
      userZoom = 1 + (relaxFrom.zoom - 1) * clamp01(s);
    },
    get userZoom() { return userZoom; },
    resize(width, height) { setSize(width, height); },
    /** Screen boxes of the shells (CSS px) for the labels: { x, y (centre), r }. */
    shellsOnScreen() {
      const k = pose.k * userZoom;
      const zoomed = { ...pose, k };
      return shells.map((sh) => {
        const at = toScreen(zoomed, viewport, sh.pivot.position.x, sh.pivot.position.y);
        return { id: sh.plan.id, x: at.x, y: at.y, r: sh.plan.dOuter * k, visible: sh.pivot.visible, axis: layout.axis };
      });
    },
    /** The r0 / r1 marks of the cut faces of the computed shells, on screen (CSS px): { id, face, r, outer, x, y }. */
    faceMarks() {
      scene.updateMatrixWorld();
      camera.updateMatrixWorld();
      const v = new THREE.Vector3();
      const out = [];
      shells.forEach((sh) => {
        if (!sh.plan.computed || !sh.pivot.visible) return;
        CUT_FACES.forEach((phi, face) => {
          for (const r of [sh.plan.rInner, sh.plan.rOuter]) {
            const p = faceMarkPoint(displayRadius(r), phi);
            v.set(p.x, p.y, p.z);
            sh.body.localToWorld(v);
            v.project(camera);
            out.push({ id: sh.plan.id, face, r, outer: r === sh.plan.rOuter, x: ((v.x + 1) / 2) * viewport.width, y: ((1 - v.y) / 2) * viewport.height });
          }
        });
      });
      return out;
    },
    /** The photosphere shell on screen: at t = 0 it is the page's disc (cx, cy, r). */
    discOnScreen() {
      const at = toScreen(pose, viewport, shells[discIndex].pivot.position.x, shells[discIndex].pivot.position.y);
      return { cx: at.x, cy: at.y, r: shells[discIndex].plan.dOuter * pose.k };
    },
    render() {
      apply();
      if (bloom) bloom.render(scene, camera);
      else renderer.render(scene, camera);
      return true;
    },
    get bloom() { return Boolean(bloom); },
    dispose() {
      bloom?.dispose();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      renderer.forceContextLoss?.();
      canvas.remove();
    },
  };
}
