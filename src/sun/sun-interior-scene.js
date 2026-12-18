// INS-02: the interior of the Sun, the three.js scene. Loaded only by sun-interior-controller.js, itself imported
// dynamically by sun-app.js when "Inside the Sun" is pressed (?interior=1 only): nothing of it is asked for when the page
// loads.
//
// What is drawn, and what it is:
//   * Shells 1-4 (core, radiative zone, tachocline, convection zone): COMPUTED. Radii from the model
//     (createSunInteriorModel(...).layers(), Model S + measured boundaries), smooth translucent surfaces with no texture,
//     grain, filament or noise. Each has a quarter cut away; the two faces of the cut show the radial temperature
//     profile of the JSON (interpolated by profileAt) as a continuous gradient: the only "texture" inside, and it is a
//     graph.
//   * Shells 5-9 (photosphere ... extended corona): OBSERVED layers, here only thin sober shells with their label and
//     the note "observed image · INS-03". No provisional texture: the real images come with INS-03.
//   * Colours: the chromaticity of a black body at the layer's temperature (Planck x CIE 1931), the brightness
//     compressed on a log scale so that 5 800 K and 15 MK are both visible. That colour scale is a STYLISATION.
//   * Spacing: the exploded shells are spread along an oblique axis, not to scale; outside 1 R the radii are
//     compressed on a log scale (displayRadius) so that the extended corona (up to 6 R) fits.
import * as THREE from '../../lib/three@0.185.1/build/three.module.js';

// ---- The colour scale (STYLISATION) ----------------------------------------------------------------------------------
export const INTERIOR_COLOUR = Object.freeze({
  provenance: 'STYLISATION',
  note: 'blackbody chromaticity (Planck spectrum x CIE 1931 2-degree colour matching functions, Wyman, Sloan & Shirley 2013 fit; XYZ -> linear sRGB D65), brightest channel = 1; brightness compressed on a log scale',
  tMinK: 3000,
  tMaxK: 1.6e7,
  brightness: Object.freeze([0.06, 1]),
  exponent: 3, // brightness = lo + (hi - lo) * u^3, u = log T between tMinK and tMaxK (contrast among the MK layers)
});

const C2_NM_K = 1.4387769e7; // second radiation constant, nm K
const lobe = (x, mu, s1, s2) => { const t = (x - mu) / (x < mu ? s1 : s2); return Math.exp(-0.5 * t * t); };
const cmf = (l) => [
  1.056 * lobe(l, 599.8, 37.9, 31.0) + 0.362 * lobe(l, 442.0, 16.0, 26.7) - 0.065 * lobe(l, 501.1, 20.4, 26.2),
  0.821 * lobe(l, 568.8, 46.9, 40.5) + 0.286 * lobe(l, 530.9, 16.3, 31.1),
  1.217 * lobe(l, 437.0, 11.8, 36.0) + 0.681 * lobe(l, 459.0, 26.0, 13.8),
];

/** Linear sRGB of a black body at T (K), the brightest channel = 1. Pure and deterministic. */
export function blackbodyChromaticity(tK) {
  const T = Math.max(1000, Number(tK) || 1000);
  let X = 0; let Y = 0; let Z = 0;
  for (let l = 380; l <= 780; l += 5) {
    const planck = 1 / (l ** 5 * Math.expm1(C2_NM_K / (l * T)));
    const [x, y, z] = cmf(l);
    X += planck * x; Y += planck * y; Z += planck * z;
  }
  const rgb = [
    3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z,
    -0.969266 * X + 1.8760108 * Y + 0.041556 * Z,
    0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z,
  ].map((v) => Math.max(0, v));
  const max = Math.max(...rgb) || 1;
  return { r: rgb[0] / max, g: rgb[1] / max, b: rgb[2] / max };
}

/** Brightness of the scale, from the log of T between tMinK and tMaxK (clamped). */
export function colourBrightness(tK) {
  const { tMinK, tMaxK, brightness: [lo, hi], exponent } = INTERIOR_COLOUR;
  const u = (Math.log10(Math.max(1, tK)) - Math.log10(tMinK)) / (Math.log10(tMaxK) - Math.log10(tMinK));
  return lo + (hi - lo) * Math.min(1, Math.max(0, u)) ** exponent;
}

/** The colour of a temperature: linear sRGB { r, g, b } = chromaticity x brightness (STYLISATION). */
export function blackbodyColour(tK) {
  const chroma = blackbodyChromaticity(tK);
  const brightness = colourBrightness(tK);
  return { r: chroma.r * brightness, g: chroma.g * brightness, b: chroma.b * brightness, chroma, brightness, provenance: INTERIOR_COLOUR.provenance };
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
    vec3 c = uColour * (0.7 + 0.6 * rim);
    gl_FragColor = vec4(c, uOpacity * (0.28 + 0.72 * rim));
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
  const bright = material(BRIGHT_FRAGMENT, { tMap: { value: null }, uThreshold: { value: 0.55 } });
  const blur = material(BLUR_FRAGMENT, { tMap: { value: null }, uStep: { value: new THREE.Vector2() } });
  const composite = material(COMPOSITE_FRAGMENT, { tScene: { value: null }, tBloom: { value: null }, uStrength: { value: 0.55 } });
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

/** One face of the cut: the half annulus rInner..rOuter at sphere angle phi, coloured by the radial profile. */
function cutFaceGeometry(rings, phi, colourAt) {
  const M = 48;
  const positions = []; const colours = []; const index = [];
  rings.forEach((r) => {
    const c = colourAt(r);
    for (let j = 0; j <= M; j += 1) {
      const theta = (Math.PI * j) / M;
      positions.push(-r * Math.cos(phi) * Math.sin(theta), r * Math.cos(theta), r * Math.sin(phi) * Math.sin(theta));
      colours.push(c.r, c.g, c.b);
    }
  });
  for (let i = 0; i < rings.length - 1; i += 1) {
    for (let j = 0; j < M; j += 1) {
      const p = i * (M + 1) + j; const q = p + M + 1;
      index.push(p, q, p + 1, p + 1, q, q + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  g.setIndex(index);
  return g;
}

/** Ring radii of a cut face: uniform steps plus the profile's own points (the steep drop under the surface). */
function ringRadii(rInner, rOuter, profileRadii) {
  const set = new Set();
  for (let i = 0; i <= 64; i += 1) set.add(rInner + ((rOuter - rInner) * i) / 64);
  profileRadii.forEach((r) => { if (r > rInner && r < rOuter) set.add(r); });
  return [...set].sort((p, q) => p - q);
}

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
  const colourAt = (r) => {
    const p = model.profileAt(Math.min(1, Math.max(0, r)));
    const c = blackbodyColour(p ? p.T : INTERIOR_COLOUR.tMinK);
    return new THREE.Color().setRGB(c.r, c.g, c.b, THREE.LinearSRGBColorSpace);
  };
  const observedColour = new THREE.Color().setRGB(0.42, 0.5, 0.58, THREE.LinearSRGBColorSpace);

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
    // The outer surface, and the inner one when the shell has a thickness worth drawing (a hollow shell).
    const surfaces = [s.dOuter, ...(s.dInner > 0.002 && s.dOuter - s.dInner > 0.002 ? [s.dInner] : [])].map((radius) => {
      const g = keep(new THREE.SphereGeometry(radius, 72, 36, PHI_CUT_TO, 2 * Math.PI - (PHI_CUT_TO - PHI_CUT_FROM)));
      const mesh = new THREE.Mesh(g, material);
      mesh.renderOrder = 10 + i;
      body.add(mesh);
      return mesh;
    });
    const faces = [];
    let faceMaterial = null;
    if (s.computed) {
      faceMaterial = keep(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: true }));
      const rings = ringRadii(s.rInner, s.rOuter, profileRadii);
      for (const phi of [PHI_CUT_FROM, PHI_CUT_TO]) {
        const mesh = new THREE.Mesh(keep(cutFaceGeometry(rings, phi, colourAt)), faceMaterial);
        mesh.renderOrder = i;
        body.add(mesh);
        faces.push(mesh);
      }
    }
    return { plan: s, pivot, body, material, faceMaterial, surfaces, faces, index: i };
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
