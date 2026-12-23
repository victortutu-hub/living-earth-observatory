// INS-02: the interior of the Sun, the three.js scene. Loaded only by sun-interior-controller.js, itself imported
// dynamically by sun-app.js when "Inside the Sun" is pressed (INS-07: on by default): nothing of it is asked for when the page
// loads.
//
// What is drawn, and what it is:
//   * Shells 1-4 (core, radiative zone, tachocline, convection zone): COMPUTED. Radii from the model
//     (createSunInteriorModel(...).layers(), Model S + measured boundaries), smooth translucent surfaces with no texture,
//     grain, filament or noise. Each is a thick layer r0..r1 with a quarter cut away; the two faces of the cut are solid
//     and opaque, coloured by the radial temperature profile of the JSON (profileAt) as a continuous gradient over the
//     whole thickness, with their r0 and r1 marked: the only "texture" inside, and it is a graph. The inner wall of
//     the layer is opaque, at the temperature of r0: no empty inside is seen through the cut.
//   * Shells 5-9 (photosphere ... extended corona): OBSERVED. INS-03: each wears the real image of its instrument, laid
//     on in the way that does not lie (sun-interior-projection.js): 5 and 6 on the hemisphere facing the Earth by the
//     inverse orthographic projection, the far hemisphere empty and dark; 7 and 8 the same for the disc, the corona
//     beyond the limb as a flat ring facing the camera; 9 (LASCO C2) only a flat ring, its occulter empty. They are
//     surfaces: no cut. Until an image is there (or if it never comes) the shell stays plain and neutral.
//   * INS-03: the cut of 1-4 seen as an orange with a slice missing (both faces in view, one ~12 % darker, the edge
//     where they meet drawn); one r0 / r1 mark per edge, a value shared with the next shell only on the outer one.
//   * Colours (INS-02b): a thermal scale on log10 T, dark red -> orange -> yellow -> white (thermalColour), used as it
//     is for the surfaces, the cut faces and the legend. That colour scale is a STYLISATION.
//   * Spacing: the exploded shells are spread along an oblique axis, not to scale; outside 1 R the radii are
//     compressed on a log scale (displayRadius) so that the extended corona (up to 6 R) fits.
//   * INS-04, "To scale" (setScaleMix, 0 exploded .. 1 to scale): every shell back on one centre at its true radius (the
//     model's, the images' own geometry beyond the limb), the quarter cut of 1-4 kept; the observed spheres give way to
//     their limb in the plane of the sky (5 a line at 1 R, 6 its 0.003 R annulus, 7 / 8 their off-limb image on one half
//     each, 9 its ring at true size), so the interior stays in view through the cut. The view zooms out to 6 R.
//   * INS-05, "Rotation" (setColourMode('rotation')): the cut faces of 1-4 coloured by Ω(r, latitude) from the model's
//     rotationAt on the separate rotation scale (sun-interior-rotation.js), grey where it is not resolved (the whole core);
//     every thermal colour (faces, outer surfaces, inner walls) gives way to neutral grey meanwhile. A few meridians on the
//     outside of the convection zone turn at the measured rate of their latitude (setRotationTime), speeded up by the
//     declared factor, and shear as differential rotation does. Geometry, layout and the way back are untouched.
//   * INS-04: the far side of 5-8 very dark and neutral (its "far side · not observed" note is placed by the controller,
//     farSides()); the off-limb ring of 171 / 193 fades out over its last band instead of ending on a hard edge.
//   * INS-06: the computed shells get textures, each driven by a quantity of the JSON and registered with its tag and
//     sentence (sun-interior-textures.js; drawn by sun-interior-overlays.js): the core's brightness (dL/dV), lines of equal
//     density (1-2), shear streaks (3), convection cells α H_p (4). The first entry is directed (sun-interior-direction.js).
import * as THREE from '../../lib/three@0.185.1/build/three.module.js';
import { OBSERVED_SHELLS, discUv } from './sun-interior-projection.js?v=ins07';
import { NOT_RESOLVED, meridianLongitude, rotationColourAt } from './sun-interior-rotation.js?v=ins07';
import { clamp01, directedAppear, directedPose, directedProgress, dofVerdict, ease, entryBlur } from './sun-interior-direction.js?v=ins07';
import { MIN_CELL_PX, coreBrightness } from './sun-interior-textures.js?v=ins07';
import { createTextureOverlays } from './sun-interior-overlays.js?v=ins07';

// ---- The colour scale (STYLISATION) ----------------------------------------------------------------------------------
// INS-02b: a thermal scale on log10 T, interpolated in OKLab. INS-04: moved unchanged to sun-interior-colour.js (pure, no
// three.js: the 2D diagram uses it too) and re-exported here as before.
import { INTERIOR_COLOUR, thermalColour } from './sun-interior-colour.js?v=ins07';
export { INTERIOR_COLOUR, LEGEND_TEXT, LEGEND_TICKS, legendColours, scalePosition, thermalColour } from './sun-interior-colour.js?v=ins07';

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
    // INS-03: the room a shell takes in the row. Shells 7 and 8 carry their image beyond the limb in its own scale
    // (to the edge of the picture, beyond the outer radius of the model): never compressed radially.
    dExtent: OBSERVED_SHELLS[s.id]?.mode === 'sphere+ring' ? Math.max(displayRadius(s.rOuter), s.rOuter) : displayRadius(s.rOuter),
    computed: s.provenance === 'COMPUTED',
    cut: s.provenance === 'COMPUTED', // INS-03: only the computed layers are cut; the observed ones are surfaces
    observed: OBSERVED_SHELLS[s.id]?.mode || null,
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
  const ext = (s) => s.dExtent ?? s.dOuter;
  plan.forEach((s, i) => {
    x += (i === 0 ? 0 : ext(plan[i - 1]) + EXPLODE_GAP) + ext(s);
    along.push(x);
  });
  const origin = along[discShellIndex(plan)];
  const centred = along.map((a) => a - origin);
  const pts = centred.flatMap((a, i) => [a * axis.x - ext(plan[i]), a * axis.x + ext(plan[i])]);
  const ys = centred.flatMap((a, i) => [a * axis.y - ext(plan[i]), a * axis.y + ext(plan[i])]);
  return { along: centred, axis, min: { x: Math.min(...pts), y: Math.min(...ys) }, max: { x: Math.max(...pts), y: Math.max(...ys) } };
}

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
const GLOW_STEPS = 16;
const SHELL_FRAGMENT = `
  uniform vec3 uColour;
  uniform float uOpacity;
  uniform float uGlow; uniform float uLight[${GLOW_STEPS + 1}];
  varying vec3 vNormalView;
  void main() {
    float facing = abs(normalize(vNormalView).z);
    float rim = pow(1.0 - facing, 1.6);
    // INS-02b: the colour of the scale as it is (no darkening); only the opacity follows the rim.
    float alpha = uOpacity * (0.35 + 0.65 * rim); vec3 colour = uColour;
    if (uGlow > 0.0) { // INS-06b, the core: it shines, by the light at the depth the line of sight reaches
      float at = sqrt(max(0.0, 1.0 - facing * facing)) * ${GLOW_STEPS}.0; int i = int(min(at, ${GLOW_STEPS - 1}.0));
      colour *= mix(uLight[i], uLight[i + 1], at - float(i)); alpha = max(alpha, uGlow);
    }
    gl_FragColor = vec4(colour, alpha);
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
// INS-06, depth of field: the scene softened at half size (colour and alpha), mixed in by the composite where out of focus.
const DOF_SHELLS = 9;
const SOFT_FRAGMENT = `
  uniform sampler2D tMap; uniform vec2 uStep; varying vec2 vUv;
  void main() {
    vec4 s = texture2D(tMap, vUv) * 0.227027;
    s += (texture2D(tMap, vUv + uStep * 1.3846) + texture2D(tMap, vUv - uStep * 1.3846)) * 0.316216;
    s += (texture2D(tMap, vUv + uStep * 3.2308) + texture2D(tMap, vUv - uStep * 3.2308)) * 0.070270;
    gl_FragColor = s;
  }`;
const COMPOSITE_FRAGMENT = `
  uniform sampler2D tScene; uniform sampler2D tBloom; uniform float uStrength; varying vec2 vUv;
  uniform sampler2D tSoft; uniform bool uDof; uniform vec4 uShells[${DOF_SHELLS}];
  void main() {
    vec4 s = texture2D(tScene, vUv);
    if (uDof) { // INS-06: the blur of the nearest shell (x, y, r in px, w its blur)
      float best = 1e9; float blur = 0.0;
      for (int i = 0; i < ${DOF_SHELLS}; i++) { float d = distance(gl_FragCoord.xy, uShells[i].xy) - uShells[i].z; if (d < best) { best = d; blur = uShells[i].w; } }
      s = mix(s, texture2D(tSoft, vUv), blur);
    }
    vec3 b = texture2D(tBloom, vUv).rgb * uStrength;
    gl_FragColor = vec4(s.rgb + b, clamp(s.a + max(b.r, max(b.g, b.b)), 0.0, 1.0));
    #include <colorspace_fragment>
  }`;

/**
 * INS-06: the GPU time of the depth of field's passes, measured (EXT_disjoint_timer_query_webgl2). It stays on only while
 * the median is under DOF_BUDGET_MS; where the time cannot be measured it is never on.
 */
function createDofMeter(renderer) {
  const gl = renderer.getContext();
  const ext = gl.getExtension?.('EXT_disjoint_timer_query_webgl2') || null;
  const state = { on: Boolean(ext), ms: null, samples: 0, reason: ext ? 'measuring' : 'GPU time not measurable' };
  const samples = [];
  const pending = [];
  let open = null;
  return {
    state,
    begin() {
      while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
        const q = pending.shift();
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) samples.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
        gl.deleteQuery(q);
      }
      if (samples.length > 120) samples.splice(0, samples.length - 120);
      const verdict = dofVerdict(samples);
      state.samples = samples.length;
      if (verdict) { state.ms = verdict.ms; state.reason = verdict.keep ? 'within budget' : 'over budget'; if (!verdict.keep) state.on = false; }
      if (pending.length < 8) { open = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, open); }
    },
    end() { if (open) { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push(open); open = null; } },
    dispose() { pending.splice(0).forEach((q) => gl.deleteQuery(q)); },
  };
}

/** Moderate bloom: bright pass + two separable blurs at half size, added over the scene. */
function createBloom(renderer, width, height) {
  const opts = { type: THREE.HalfFloatType, depthBuffer: true, samples: 4 }; // INS-06: thin lines and edges antialiased, as without bloom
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
  const composite = material(COMPOSITE_FRAGMENT, { tScene: { value: null }, tBloom: { value: null }, uStrength: { value: 0.35 },
    tSoft: { value: null }, uDof: { value: false }, uShells: { value: Array.from({ length: DOF_SHELLS }, () => new THREE.Vector4()) } });
  const soft = material(SOFT_FRAGMENT, { tMap: { value: null }, uStep: { value: new THREE.Vector2() } });
  soft.blending = THREE.NoBlending;
  const c = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  const d = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  const dof = createDofMeter(renderer);
  composite.transparent = true;
  composite.blending = THREE.NoBlending;
  const pass = (mat, target) => { quad.material = mat; renderer.setRenderTarget(target); renderer.render(quadScene, quadCamera); };
  const bloom = {
    setSize(w, h) {
      const dpr = renderer.getPixelRatio();
      sceneTarget.setSize(Math.max(1, Math.round(w * dpr)), Math.max(1, Math.round(h * dpr)));
      const hw = Math.max(1, Math.round(w * dpr / 2)); const hh = Math.max(1, Math.round(h * dpr / 2));
      a.setSize(hw, hh); b.setSize(hw, hh); c.setSize(hw, hh); d.setSize(hw, hh);
    },
    get dof() { return dof.state; },
    /** shells: null, or [x, y, r, blur] per shell in device px from the bottom left (the depth of field of the entry). */
    render(scene, camera, shells = null) {
      renderer.setRenderTarget(sceneTarget);
      renderer.clear();
      renderer.render(scene, camera);
      bright.uniforms.tMap.value = sceneTarget.texture; pass(bright, a);
      for (let i = 0; i < 2; i += 1) {
        blur.uniforms.tMap.value = a.texture; blur.uniforms.uStep.value.set((1 + i) / a.width, 0); pass(blur, b);
        blur.uniforms.tMap.value = b.texture; blur.uniforms.uStep.value.set(0, (1 + i) / a.height); pass(blur, a);
      }
      const focus = Boolean(shells) && dof.state.on;
      if (focus) {
        dof.begin();
        for (let i = 0; i < 2; i += 1) {
          soft.uniforms.tMap.value = i ? c.texture : sceneTarget.texture; soft.uniforms.uStep.value.set((1 + i) / c.width, 0); pass(soft, d);
          soft.uniforms.tMap.value = d.texture; soft.uniforms.uStep.value.set(0, (1 + i) / c.height); pass(soft, c);
        }
        dof.end();
        composite.uniforms.tSoft.value = c.texture;
        shells.forEach((v, i) => composite.uniforms.uShells.value[i]?.set(...v));
      }
      composite.uniforms.uDof.value = focus;
      composite.uniforms.tScene.value = sceneTarget.texture; composite.uniforms.tBloom.value = a.texture;
      renderer.setRenderTarget(null);
      renderer.clear();
      pass(composite, null);
    },
    dispose() {
      sceneTarget.dispose(); a.dispose(); b.dispose(); quad.geometry.dispose(); bright.dispose(); blur.dispose(); composite.dispose(); soft.dispose(); c.dispose(); d.dispose(); dof.dispose();
    },
  };
  bloom.setSize(width, height);
  return bloom;
}

// The wedge cut away faces the viewer: three's sphere parameter phi, the gap between PHI_CUT_FROM and PHI_CUT_TO.
const PHI_CUT_FROM = Math.PI / 2;
const PHI_CUT_TO = Math.PI;
// INS-03: the computed shells as an orange with a slice missing: seen from above, the gap's bisector turned ~17 deg
// off the viewer, so both faces show (one nearly facing, the other at ~60 deg), neither from the front nor in profile.
export const COMPUTED_TILT = Object.freeze({ x: 0.45, y: -Math.PI / 4 + 0.3 });
// The observed shells turned a little: the Earth-facing image, its limb and part of the empty far side in view.
export const OBSERVED_TILT = Object.freeze({ x: 0.18, y: -0.5 });
/** One face of the cut is drawn this much darker than the other (light shading: they read as two faces). */
export const FACE_SHADE = Object.freeze([0.88, 1]);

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

function cutFaceGeometry(rings, phi, colourOf, shade = 1, rotationOf = null, lightOf = () => 1) {
  const grid = cutFaceGrid(rings, phi);
  const colours = [];
  rings.forEach((r) => { const c = colourOf(r).multiplyScalar(lightOf(r)); for (let j = 0; j <= grid.M; j += 1) colours.push(c.r * shade, c.g * shade, c.b * shade); });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(grid.positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  g.setIndex(grid.index);
  // INS-05: the same vertices coloured by Ω(r, latitude) (theta from the north pole: latitude = 90° - theta).
  g.userData.temperature = new Float32Array(colours);
  if (rotationOf) {
    const rot = [];
    rings.forEach((r) => { for (let j = 0; j <= grid.M; j += 1) { const c = rotationOf(r, 90 - (180 * j) / grid.M); rot.push(c.r * shade, c.g * shade, c.b * shade); } });
    g.userData.rotation = new Float32Array(rot);
  }
  return g;
}

/** INS-05: the vertex colour (scene's linear space) of the rotation at (r, latitude), grey where not resolved. Pure. */
export function rotationFaceColour(model, scale, r, latDeg) {
  return scale ? rotationColourAt(model, scale, r, latDeg) : NOT_RESOLVED;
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

/**
 * INS-03: the r0 / r1 marks: one per edge of each computed shell; a radius shared by two neighbours (the outer edge of
 * the tachocline is the inner one of the convection zone) is marked once, on the outer shell. { id, r, outer }.
 */
export function tickPlan(plan) {
  const computed = plan.filter((s) => s.computed);
  const owner = new Map();
  computed.forEach((s) => [s.rInner, s.rOuter].forEach((r) => owner.set(r, Math.max(owner.get(r) ?? -Infinity, s.id))));
  return computed.flatMap((s) => [[s.rInner, false], [s.rOuter, true]].filter(([r]) => owner.get(r) === s.id).map(([r, outer]) => ({ id: s.id, r, outer })));
}
/** The face that carries the marks (the one nearly facing the viewer) and the one drawn darker. */
export const MARK_FACE = 1;

/** The edge where the two faces meet (along the axis, r0..r1 above and below the centre), as line segments. */
export function cutEdgeSegments(rInner, rOuter) {
  return rInner > 0 ? [0, rInner, 0, 0, rOuter, 0, 0, -rInner, 0, 0, -rOuter, 0] : [0, -rOuter, 0, 0, rOuter, 0];
}

const RING_VERTEX = 'uniform float uUnits; varying vec2 vUv; varying vec2 vR; void main() { vUv = uv; vR = position.xy / uUnits; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const RING_FRAGMENT = `
  uniform sampler2D tMap; uniform float uOpacity; uniform float uInner; uniform float uOuter; uniform float uFeather; uniform float uSide;
  varying vec2 vUv; varying vec2 vR;
  void main() {
    float d = length(vR);
    if (d < uInner || d > uOuter) discard;
    if (uSide * vR.x < 0.0) discard; // INS-04, to scale: 171 on one half, 193 on the other
    // INS-04: the last band inside the outer edge fades out (smoothstep, as the page's corona edge): no hard rim.
    float edge = uFeather > 0.0 ? 1.0 - smoothstep(uOuter - uFeather, uOuter, d) : 1.0;
    gl_FragColor = vec4(texture2D(tMap, vUv).rgb, uOpacity * edge);
    #include <colorspace_fragment>
  }`;
/** INS-04: the band (solar radii) over which the off-limb ring of 171 / 193 fades out at its outer edge. */
export const OFF_LIMB_FEATHER = 0.08;
/** INS-04, to scale: 171 shows its off-limb image on the west half (+x), 193 on the east half (-x). */
export const TO_SCALE_SIDE = Object.freeze({ 7: 1, 8: -1 });
/** INS-04: the far side of the observed spheres: a very dark neutral grey (sRGB), and its opacity. */
export const FAR_SIDE_GREY = 0.1;
export const FAR_SIDE_OPACITY = 0.8;

/** The box the to-scale view must show: the outermost true radius, all round. */
export function scaleLayout(plan) {
  const R = Math.max(...plan.map((s) => s.rOuter));
  return { along: plan.map(() => 0), axis: EXPLODE_AXIS, min: { x: -R, y: -R }, max: { x: R, y: R } };
}
/** Camera pose between the exploded (s = 0) and the to-scale (s = 1) poses: centre linear, scale logarithmic. */
export function blendPose(a, b, s) {
  if (s <= 0) return a;
  if (s >= 1) return b;
  return { x: a.x + (b.x - a.x) * s, y: a.y + (b.y - a.y) * s, k: Math.exp(Math.log(a.k) + (Math.log(b.k) - Math.log(a.k)) * s) };
}

/** The two faces of the cut (sphere angles) and the point of a face where its r0 / r1 marks go (on its equator). */
export const CUT_FACES = Object.freeze([PHI_CUT_FROM, PHI_CUT_TO]);
export const faceMarkPoint = (r, phi) => ({ x: -r * Math.cos(phi), y: 0, z: r * Math.sin(phi) });

/**
 * @param {{ host: HTMLElement, model: ReturnType<typeof import('./sun-interior-model.js').createSunInteriorModel>,
 *   profileRadii: number[], disc: { cx: number, cy: number, r: number, pDeg: number }, bloom: boolean }} options
 */
export function createSunInteriorScene({ host, model, profileRadii, disc, bloom: wantBloom = true, rotation = null, textures = null }) {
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
  const observedColour = new THREE.Color().setRGB(0.62, 0.68, 0.74, THREE.SRGBColorSpace); // plain, neutral: no image (yet)
  const farColour = new THREE.Color().setRGB(FAR_SIDE_GREY, FAR_SIDE_GREY, FAR_SIDE_GREY, THREE.SRGBColorSpace); // the far side: not observed (INS-04: neutral, very dark)
  const shellMaterial = (colour) => keep(new THREE.ShaderMaterial({
    vertexShader: SHELL_VERTEX, fragmentShader: SHELL_FRAGMENT,
    uniforms: { uColour: { value: colour }, uOpacity: { value: 0 }, uGlow: { value: 0 }, uLight: { value: new Float32Array(GLOW_STEPS + 1).fill(1) } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  }));

  const shells = plan.map((s, i) => {
    const pivot = new THREE.Group(); // placed along the axis
    const body = new THREE.Group(); // turned (P, tilt, the user's rotation)
    const flat = new THREE.Group(); // the plane of the sky (rings): turned by P only, always facing the camera
    pivot.add(body, flat);
    scene.add(pivot);
    const sh = { plan: s, pivot, body, flat, index: i, faces: [] };
    if (s.computed) {
      // The outer surface: translucent, the colour of the temperature at r1, a quarter cut away.
      sh.material = shellMaterial(colourAt(s.rOuter >= 1 ? 1 : s.rOuter));
      const sphere = (radius) => keep(new THREE.SphereGeometry(radius, 72, 36, PHI_CUT_TO, 2 * Math.PI - (PHI_CUT_TO - PHI_CUT_FROM)));
      const outer = new THREE.Mesh(sphere(s.dOuter), sh.material);
      outer.renderOrder = 10 + i;
      body.add(outer);
      sh.outer = outer;
      // The two faces of the cut, solid and opaque, r0..r1, coloured by the profile; one a little darker.
      sh.faceMaterial = keep(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: true }));
      const rings = cutFaceRings(s.rInner, s.rOuter, profileRadii, tempAt);
      // INS-06: the core as bright as the energy released there (dL/dV), never below its thermal colour (INS-06b).
      const lightOf = textures && s.id === textures.get('core-emissivity').shell ? (r) => coreBrightness(textures.drive.emissivity, r) : undefined;
      if (lightOf) { sh.glows = true; sh.material.uniforms.uLight.value.forEach((_, n, all) => { all[n] = lightOf((s.rOuter * n) / GLOW_STEPS); }); }
      sh.edgeMaterial = keep(new THREE.LineBasicMaterial({ color: 0x03060d, transparent: true, opacity: 0, depthWrite: false }));
      const rotationOf = rotation ? (r, lat) => { const c = rotationFaceColour(model, rotation.scale, r, lat); return new THREE.Color().setRGB(c.r, c.g, c.b, THREE.SRGBColorSpace); } : null;
      CUT_FACES.forEach((phi, face) => {
        const mesh = new THREE.Mesh(keep(cutFaceGeometry(rings, phi, colourAt, FACE_SHADE[face], rotationOf, lightOf)), sh.faceMaterial);
        mesh.renderOrder = i;
        body.add(mesh);
        sh.faces.push(mesh);
        // A thin dark outline on the face.
        const outline = keep(new THREE.BufferGeometry());
        outline.setAttribute('position', new THREE.Float32BufferAttribute(cutFaceOutline(cutFaceGrid(rings, phi)), 3));
        const lines = new THREE.LineSegments(outline, sh.edgeMaterial);
        lines.renderOrder = i;
        body.add(lines);
      });
      // The edge where the two faces meet, drawn dark over the light faces.
      sh.axisMaterial = keep(new THREE.LineBasicMaterial({ color: 0x1b2230, transparent: true, opacity: 0, depthWrite: false, depthTest: false })); // on the faces' own edge: never hidden by them
      const axis = keep(new THREE.BufferGeometry());
      axis.setAttribute('position', new THREE.Float32BufferAttribute(cutEdgeSegments(s.dInner, s.dOuter), 3));
      const axisLines = new THREE.LineSegments(axis, sh.axisMaterial);
      axisLines.renderOrder = 20 + i;
      body.add(axisLines);
      // The inner wall (r0), opaque at T(r0): the empty inside of the layer is never seen through the cut.
      if (s.dInner > 0.002) {
        sh.wallMaterial = keep(new THREE.MeshBasicMaterial({ color: colourAt(s.rInner), transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: true }));
        sh.wallTemperature = sh.wallMaterial.color.clone();
        const wall = new THREE.Mesh(sphere(s.dInner), sh.wallMaterial);
        wall.renderOrder = i;
        body.add(wall);
      }
      return sh;
    }
    // Observed: no cut. Shells 5-8: a whole sphere, the hemisphere facing the Earth (z >= 0) apart, for the image; the
    // far one dark. Shell 9: no sphere at all, only the flat ring.
    sh.material = shellMaterial(observedColour);
    if (s.observed !== 'ring') {
      sh.sphereRadius = s.observed === 'sphere+ring' ? 1 : s.dOuter; // 7 / 8: the disc at 1 R, its own scale beyond
      sh.backMaterial = shellMaterial(farColour);
      const back = new THREE.Mesh(keep(new THREE.SphereGeometry(sh.sphereRadius, 64, 48, Math.PI, Math.PI)), sh.backMaterial);
      back.renderOrder = 10 + i;
      sh.front = new THREE.Mesh(keep(new THREE.SphereGeometry(sh.sphereRadius, 64, 48, 0, Math.PI)), sh.material);
      sh.front.renderOrder = 11 + i;
      body.add(back, sh.front);
      // INS-04, to scale: the limb in the plane of the sky. 5: a line at its radius; 6: its true annulus and a line at its
      // outer edge (thinner than a pixel at that scale: that is the point); 7 / 8: a faint annulus until their image comes.
      if (s.observed === 'sphere') {
        sh.limbMaterial = keep(new THREE.LineBasicMaterial({ color: 0xe3eef6, transparent: true, opacity: 0, depthWrite: false, depthTest: false }));
        const circle = keep(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 193 }, (_, n) => new THREE.Vector3(Math.cos((n / 192) * 2 * Math.PI) * s.rOuter, Math.sin((n / 192) * 2 * Math.PI) * s.rOuter, 0))));
        sh.limb = new THREE.Line(circle, sh.limbMaterial);
        sh.limb.renderOrder = 40 + i;
        sh.limb.visible = false;
        flat.add(sh.limb);
      }
      if (s.rOuter > s.rInner) {
        sh.scaleRingMaterial = keep(new THREE.MeshBasicMaterial({ color: observedColour, transparent: true, opacity: 0, depthWrite: false, depthTest: false, side: THREE.DoubleSide }));
        sh.scaleRing = new THREE.Mesh(keep(new THREE.RingGeometry(s.rInner, s.rOuter, 192, 1)), sh.scaleRingMaterial);
        sh.scaleRing.renderOrder = 29 + i;
        sh.scaleRing.visible = false;
        flat.add(sh.scaleRing);
      }
    } else {
      sh.plainRingMaterial = keep(new THREE.MeshBasicMaterial({ color: observedColour, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
      const units = s.dExtent / s.rOuter;
      sh.plainRing = new THREE.Mesh(keep(new THREE.RingGeometry(s.rInner * units, s.rOuter * units, 96, 1)), sh.plainRingMaterial);
      sh.plainRing.renderOrder = 30 + i;
      flat.add(sh.plainRing);
    }
    return sh;
  });

  const overlays = textures ? createTextureOverlays({ registry: textures, shells: shells.filter((sh) => sh.plan.computed), keep, daysPerSecond: rotation?.speedup.daysPerSecond || 0 }) : null;
  let directed = false; // INS-06: the directed first entry

  // INS-05: the meridians on the outside of the convection zone (the computed shell whose outer radius is 1).
  const czShell = shells.find((sh) => sh.plan.computed && sh.plan.rOuter >= 1);
  let colourMode = 'temperature';
  let rotationSeconds = 0;
  const neutral = new THREE.Color().setRGB(0.55, 0.56, 0.58, THREE.SRGBColorSpace);
  shells.forEach((sh) => { if (sh.plan.computed) sh.surfaceTemperature = sh.material.uniforms.uColour.value.clone(); });
  let meridians = null;
  if (rotation && czShell) {
    const { phi0, lats } = rotation.meridians;
    const segments = phi0.length * (lats.length - 1);
    const buffer = new Float32Array(segments * 6);
    const geometry = keep(new THREE.BufferGeometry());
    geometry.setAttribute('position', new THREE.BufferAttribute(buffer, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setDrawRange(0, 0);
    const material = keep(new THREE.LineBasicMaterial({ color: 0xf2f6fa, transparent: true, opacity: 0, depthWrite: false }));
    const lines = new THREE.LineSegments(geometry, material);
    lines.renderOrder = 25 + czShell.index;
    lines.frustumCulled = false;
    lines.visible = false;
    czShell.body.add(lines);
    meridians = { lines, geometry, buffer, material, radius: czShell.plan.dOuter * 1.004, r: czShell.plan.rOuter };
  }
  const local = new THREE.Vector3();
  const inCut = (phi) => { const a = ((phi % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI); return a > PHI_CUT_FROM && a < PHI_CUT_TO; };
  /** INS-05: the meridians at the current rotation time, on the hemisphere facing the viewer, never across the cut. */
  function updateMeridians() {
    if (!meridians) return;
    const { phi0, lats } = rotation.meridians;
    const N = rotation.speedup.daysPerSecond;
    const R = meridians.radius;
    const q = czShell.body.quaternion;
    let n = 0;
    const point = (lat, phi) => { const th = ((90 - lat) * Math.PI) / 180; return [-R * Math.cos(phi) * Math.sin(th), R * Math.cos(th), R * Math.sin(phi) * Math.sin(th)]; };
    const facing = (x, y, z) => local.set(x, y, z).applyQuaternion(q).z > 0;
    for (const p0 of phi0) {
      let prev = null;
      for (const lat of lats) {
        const phi = meridianLongitude(model, meridians.r, lat, p0, rotationSeconds, N);
        const cur = phi === null || inCut(phi) ? null : point(lat, phi);
        if (prev && cur && facing(...prev) && facing(...cur)) { meridians.buffer.set(prev, n * 6); meridians.buffer.set(cur, n * 6 + 3); n += 1; }
        prev = cur;
      }
    }
    meridians.geometry.setDrawRange(0, n * 2);
    meridians.geometry.attributes.position.needsUpdate = true;
  }
  function applyColourMode() {
    const rot = colourMode === 'rotation';
    shells.forEach((sh) => {
      if (!sh.plan.computed) return;
      sh.faces.forEach((mesh) => {
        const src = rot ? mesh.geometry.userData.rotation : mesh.geometry.userData.temperature;
        if (!src) return;
        mesh.geometry.attributes.color.array.set(src);
        mesh.geometry.attributes.color.needsUpdate = true;
      });
      sh.material.uniforms.uColour.value.copy(rot ? neutral : sh.surfaceTemperature);
      if (sh.wallMaterial) sh.wallMaterial.color.copy(rot ? neutral : sh.wallTemperature);
    });
  }

  const discIndex = discShellIndex(plan);
  const ticks = tickPlan(plan);
  const roll = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), ((disc.pDeg || 0) * Math.PI) / 180);
  const tiltComputed = new THREE.Quaternion().setFromEuler(new THREE.Euler(COMPUTED_TILT.x, COMPUTED_TILT.y, 0, 'XYZ'));
  const tiltObserved = new THREE.Quaternion().setFromEuler(new THREE.Euler(OBSERVED_TILT.x, OBSERVED_TILT.y, 0, 'XYZ'));
  const identity = new THREE.Quaternion();
  const user = new THREE.Quaternion();
  const work = new THREE.Quaternion();
  let viewport = { width: host.clientWidth || window.innerWidth, height: host.clientHeight || window.innerHeight };
  let bloom = null;
  let progress = 0;
  let userZoom = 1;
  let relaxFrom = null;
  let margins = { top: 64, bottom: 64, left: 24, right: 24 };
  let scaleMargins = null; // INS-04: the room kept free in the to-scale view (its labels); the exploded margins if null
  let scaleMix = 0; // INS-04: 0 exploded .. 1 to scale
  const toScale = scaleLayout(plan);
  let pose = null;
  let currentDisc = disc;
  const plainPose = (t) => blendPose(cameraPose(t, currentDisc, viewport, layout, margins), cameraPose(t, currentDisc, viewport, toScale, scaleMargins || margins), scaleMix);
  const poseAt = (t) => (directed ? directedPose(t, plainPose) : plainPose(t));

  /** The row along the diagonal of the free box (the viewport less the margins). */
  function relayout() {
    layout = explodeLayout(plan, explodeAxis({ width: viewport.width - margins.left - margins.right, height: viewport.height - margins.top - margins.bottom }));
    pose = poseAt(progress);
    // INS-06: the smallest cell, MIN_CELL_PX on screen in the smaller of the two open views.
    overlays?.setMinCell(MIN_CELL_PX / Math.min(cameraPose(1, currentDisc, viewport, layout, margins).k, cameraPose(1, currentDisc, viewport, toScale, scaleMargins || margins).k));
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
  overlays?.setEncoded(!bloom);
  setSize(viewport.width, viewport.height);

  function apply() {
    const t = progress;
    const fade = sceneFade(t);
    pose = poseAt(t);
    const s = scaleMix;
    const k = pose.k * userZoom;
    camera.left = -viewport.width / 2 / k; camera.right = viewport.width / 2 / k;
    camera.top = viewport.height / 2 / k; camera.bottom = -viewport.height / 2 / k;
    camera.position.x = pose.x; camera.position.y = pose.y;
    camera.updateProjectionMatrix();
    shells.forEach((sh) => {
      const u = directed ? directedProgress(t, sh.index, shells.length) : shellProgress(t, sh.index, shells.length);
      const a = layout.along[sh.index] - layout.along[discIndex];
      // At t = 0 every shell is centred on the disc; the row is reached as u goes to 1.
      const along = (layout.along[discIndex] + a * u) * (1 - s); // INS-04: to scale, every shell on one centre
      sh.pivot.position.set(along * layout.axis.x, along * layout.axis.y, 0);
      // INS-04: shell 9's ring is drawn compressed (display radii); to scale it grows to its true size.
      if (sh.plan.observed === 'ring') sh.flat.scale.setScalar(1 + (sh.plan.rOuter / sh.plan.dExtent - 1) * s);
      work.copy(identity).slerp(sh.plan.computed ? tiltComputed : tiltObserved, ease(clamp01(t / 0.6)));
      sh.body.quaternion.copy(roll).multiply(work).multiply(user);
      sh.flat.quaternion.copy(roll); // the plane of the sky: facing the camera, turned by P only
      // The inner shells appear as the outer ones leave (an inner shell is hidden inside the disc at the start).
      const appear = directed ? directedAppear(t, sh.index, shells.length, discIndex, fade) : sh.index === discIndex || !sh.plan.computed ? fade : fade * clamp01(u * 1.6 + 0.15);
      // INS-04: to scale, the observed spheres give way to their limb in the plane of the sky (the cut stays in view).
      const sphere = sh.plan.computed ? appear : appear * (1 - s);
      sh.material.uniforms.uOpacity.value = (sh.plan.computed ? 0.5 : 0.32) * sphere;
      if (sh.glows) sh.material.uniforms.uGlow.value = colourMode === 'temperature' ? appear : 0;
      if (sh.backMaterial) sh.backMaterial.uniforms.uOpacity.value = FAR_SIDE_OPACITY * sphere;
      if (sh.imageMaterial) sh.imageMaterial.opacity = sphere;
      if (sh.front) sh.front.visible = sphere > 0.001;
      if (sh.limb) { sh.limbMaterial.opacity = 0.9 * appear * s; sh.limb.visible = s > 0.001; }
      if (sh.scaleRing) {
        sh.scaleRingMaterial.opacity = (sh.ringMaterial ? 0 : sh.plan.observed === 'sphere' ? 0.9 : 0.18) * appear * s;
        sh.scaleRing.visible = s > 0.001 && !sh.ringMaterial;
      }
      if (sh.ringMaterial) {
        sh.ringMaterial.uniforms.uOpacity.value = appear;
        sh.ringMaterial.uniforms.uSide.value = s > 0.5 ? (TO_SCALE_SIDE[sh.plan.id] || 0) : 0;
      }
      if (sh.plainRingMaterial) sh.plainRingMaterial.opacity = 0.2 * appear;
      if (sh.faceMaterial) sh.faceMaterial.opacity = appear;
      if (sh.wallMaterial) sh.wallMaterial.opacity = appear;
      if (sh.edgeMaterial) sh.edgeMaterial.opacity = 0.55 * appear;
      if (sh.axisMaterial) sh.axisMaterial.opacity = 0.9 * appear;
      if (meridians && sh === czShell) { meridians.material.opacity = 0.75 * appear; meridians.lines.visible = colourMode === 'rotation' && appear > 0.001; }
      if (sh.plan.computed) overlays?.apply(sh.plan.id, appear, colourMode);
      sh.pivot.visible = appear > 0.001;
    });
  }

  /** INS-06: the shells for the depth of field (device px from the bottom left) and how out of focus each is. */
  function focusShells() {
    if (!directed || progress <= 0 || progress >= 1) return null;
    const dpr = renderer.getPixelRatio();
    const zoomed = { ...pose, k: pose.k * userZoom };
    const out = shells.map((sh) => {
      const at = toScreen(zoomed, viewport, sh.pivot.position.x, sh.pivot.position.y);
      return [at.x * dpr, (viewport.height - at.y) * dpr, sh.pivot.visible ? (sh.plan.dExtent ?? sh.plan.dOuter) * zoomed.k * dpr : -1e6, entryBlur(progress, sh.index, shells.length)];
    });
    return out.some((v) => v[3] > 0.001) ? out : null;
  }

  return {
    canvas,
    plan,
    get layout() { return layout; },
    /** Room kept free in the exploded view (CSS px): the HUD at the top, the buttons at the bottom. */
    setMargins(next) { const { toScale: room, ...rest } = next; margins = { ...margins, ...rest }; if (room !== undefined) scaleMargins = room; relayout(); },
    /** INS-04: 0 the exploded row .. 1 every shell to scale on one centre (the controller animates it). */
    setScaleMix(value) { scaleMix = clamp01(value); },
    get scaleMix() { return scaleMix; },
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
        const ext = sh.plan.dExtent ?? sh.plan.dOuter;
        const box = { id: sh.plan.id, x: at.x, y: at.y, r: (ext + (sh.plan.rOuter - ext) * scaleMix) * k, visible: sh.pivot.visible, axis: layout.axis };
        if (scaleMix >= 0.5) box.rIn = sh.plan.rInner * k; // to scale: the shells share a centre, a click is on an annulus
        return box;
      });
    },
    /** The r0 / r1 marks of the cut faces of the computed shells, on screen (CSS px): { id, face, r, outer, x, y }. */
    faceMarks() {
      scene.updateMatrixWorld();
      camera.updateMatrixWorld();
      const v = new THREE.Vector3();
      const out = [];
      for (const tick of ticks) {
        const sh = shells.find((x) => x.plan.id === tick.id);
        if (!sh?.pivot.visible) continue;
        const p = faceMarkPoint(displayRadius(tick.r), CUT_FACES[MARK_FACE]);
        v.set(p.x, p.y, p.z);
        sh.body.localToWorld(v);
        v.project(camera);
        out.push({ id: tick.id, face: MARK_FACE, r: tick.r, outer: tick.outer, x: ((v.x + 1) / 2) * viewport.width, y: ((1 - v.y) / 2) * viewport.height });
      }
      return out;
    },
    /**
     * INS-04: where the far side of each observed sphere shows (the crescent beyond its image, at its limb), on screen:
     * { id, x, y, nx, ny, width } (CSS px; n the outward direction on screen, width the crescent's width). Only while the
     * spheres are drawn (not to scale).
     */
    farSides() {
      const out = [];
      if (scaleMix >= 0.5) return out;
      const k = pose.k * userZoom;
      const zoomed = { ...pose, k };
      const w = new THREE.Vector3();
      for (const sh of shells) {
        if (!sh.backMaterial || !sh.pivot.visible) continue;
        w.set(0, 0, -1).applyQuaternion(sh.body.quaternion); // the centre of the far hemisphere
        const n = Math.hypot(w.x, w.y);
        if (n < 1e-3) continue;
        const R = sh.sphereRadius;
        const at = toScreen(zoomed, viewport, sh.pivot.position.x + (w.x / n) * R, sh.pivot.position.y + (w.y / n) * R);
        out.push({ id: sh.plan.id, x: at.x, y: at.y, nx: w.x / n, ny: -w.y / n, width: R * k * n * n / (1 + Math.abs(w.z)) });
      }
      return out;
    },
    /**
     * INS-03: the picture of an observed shell (sun-interior-observed.js load()): laid on its shell as the projection
     * says. Anything but a ready picture leaves the shell plain. @returns {boolean} drawn
     */
    setObserved(id, result) {
      const sh = shells.find((x) => x.plan.id === id);
      if (!sh?.plan.observed || result?.status !== 'ready' || !result.canvas || !result.geo) return false;
      const texture = keep(new THREE.CanvasTexture(result.canvas));
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.generateMipmaps = false;
      texture.minFilter = THREE.LinearFilter;
      const geo = result.geo;
      if (sh.front) {
        // Inverse orthographic projection: the vertex (x, y, z >= 0) of the hemisphere facing the Earth shows the pixel
        // of the disc at (x, y) (solar radii, west, north), from the image's own header geometry.
        const position = sh.front.geometry.getAttribute('position');
        const uv = sh.front.geometry.getAttribute('uv');
        for (let n = 0; n < position.count; n += 1) {
          const [a, b] = discUv(position.getX(n) / sh.sphereRadius, position.getY(n) / sh.sphereRadius, geo);
          uv.setXY(n, a, b);
        }
        uv.needsUpdate = true;
        sh.imageMaterial = keep(new THREE.MeshBasicMaterial({ map: texture, transparent: true, opacity: 0, depthWrite: true }));
        sh.front.material = sh.imageMaterial;
      }
      if (sh.plan.observed !== 'sphere') {
        // The plane of the sky: the picture as a flat square facing the camera, the Sun's centre on the shell's centre;
        // shells 7 / 8 show only what lies beyond the limb (the disc is on the sphere), 9 the C2 ring outside its occulter.
        const ring = sh.plan.observed === 'ring';
        const units = ring ? (sh.plan.dExtent / sh.plan.rOuter) : 1; // display units per solar radius
        const half = geo.size / 2 / geo.r;
        const plane = keep(new THREE.PlaneGeometry(2 * half * units, 2 * half * units));
        plane.translate(((geo.size / 2 - geo.cx) / geo.r) * units, (-(geo.size / 2 - geo.cy) / geo.r) * units, 0);
        const offset = Math.hypot(geo.size / 2 - geo.cx, geo.size / 2 - geo.cy) / geo.r;
        sh.ringMaterial = keep(new THREE.ShaderMaterial({
          vertexShader: RING_VERTEX, fragmentShader: RING_FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide,
          uniforms: { tMap: { value: texture }, uOpacity: { value: 0 }, uUnits: { value: units }, uInner: { value: ring ? sh.plan.rInner : 1 }, uOuter: { value: Math.min(sh.plan.rOuter, half - offset) },
            uFeather: { value: ring ? 0 : OFF_LIMB_FEATHER }, uSide: { value: 0 } },
        }));
        const mesh = new THREE.Mesh(plane, sh.ringMaterial);
        mesh.renderOrder = 30 + sh.index;
        sh.flat.add(mesh);
        if (sh.plainRing) sh.plainRing.visible = false;
      }
      return true;
    },
    /** The photosphere shell on screen: at t = 0 it is the page's disc (cx, cy, r). */
    discOnScreen() {
      const at = toScreen(pose, viewport, shells[discIndex].pivot.position.x, shells[discIndex].pivot.position.y);
      return { cx: at.x, cy: at.y, r: shells[discIndex].plan.dOuter * pose.k };
    },
    render() {
      apply();
      if (colourMode === 'rotation') updateMeridians();
      if (bloom) bloom.render(scene, camera, focusShells());
      else renderer.render(scene, camera);
      return true;
    },
    get bloom() { return Boolean(bloom); },
    /** INS-06: the directed first entry (the controller ends it when the view is open: both agree at t = 1). */
    setDirected(value) { directed = Boolean(value); },
    /** INS-06: seconds of the cells' stylised motion (not called where they are still). */
    setTextureTime(seconds) { overlays?.setTime(seconds); },
    /** INS-06: { on, ms, samples, reason } of the depth of field, or null without it. */
    get dof() { return bloom ? bloom.dof : null; },
    /** INS-06: the layers of cells as drawn (sizes in R☉, enlarged or not). */
    get cellLayers() { return overlays?.layers || []; },
    /** INS-05: 'temperature' (the thermal scale) or 'rotation' (Ω on its own scale): colours only. */
    setColourMode(mode) { const next = mode === 'rotation' && rotation ? 'rotation' : 'temperature'; if (next !== colourMode) { colourMode = next; applyColourMode(); } },
    get colourMode() { return colourMode; },
    /** INS-05: seconds of screen time since "Rotation" was chosen (the meridians' clock). */
    setRotationTime(seconds) { rotationSeconds = seconds; overlays?.setSlide(seconds); },
    /** INS-05: screen points (CSS px) on the cut faces where the rotation is not resolved: the core, the radiative zone
     *  below the lowest resolved radius, the polar cap of the convection zone. { id, x, y } */
    notResolvedPoints() {
      if (colourMode !== 'rotation' || !rotation) return [];
      scene.updateMatrixWorld();
      camera.updateMatrixWorld();
      const v = new THREE.Vector3();
      const minR = rotation.minR; const maxLat = rotation.maxLatDeg;
      const out = [];
      for (const sh of shells) {
        if (!sh.plan.computed || !sh.pivot.visible) continue;
        const { rInner, rOuter } = sh.plan;
        let r = null; let lat = 0;
        if (rOuter <= minR) r = (rInner + rOuter) / 2;
        else if (rInner < minR) r = (rInner + minR) / 2;
        else if (rOuter - rInner > 0.1) { r = (rInner + rOuter) / 2; lat = (maxLat + 90) / 2; }
        if (r === null) continue;
        const th = ((90 - lat) * Math.PI) / 180;
        const phi = CUT_FACES[MARK_FACE];
        v.set(-r * Math.cos(phi) * Math.sin(th), r * Math.cos(th), r * Math.sin(phi) * Math.sin(th));
        sh.body.localToWorld(v);
        v.project(camera);
        out.push({ id: sh.plan.id, x: ((v.x + 1) / 2) * viewport.width, y: ((1 - v.y) / 2) * viewport.height, lat, r });
      }
      return out;
    },
    dispose() {
      bloom?.dispose();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      renderer.forceContextLoss?.();
      canvas.remove();
    },
  };
}
