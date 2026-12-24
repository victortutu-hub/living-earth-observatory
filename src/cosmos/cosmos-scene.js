// COS-02: the three.js scene of Living Cosmos. What is drawn, and what it is:
//   * the stars: OBSERVED places (cosmos-data.js), one Points with its own shader. Colour: cosmos-colour.js (COMPUTED from the
//     measured colour index). Brightness: COMPUTED, the apparent G magnitude for the place of the CAMERA,
//     m = M_G + 5 log10(d / 10 pc), no extinction, then compressed (displayLight). The glow and the size are a STYLISATION:
//     sizes are not to scale. No twinkling, no diffraction spikes.
//   * the Sun: the origin, the only golden point (a marker, at least as bright as MARKER_LIGHT).
//   * the rings: 10, 25, 50, 100 pc around the Sun, in the galactic plane.
//   * the uncertainty: for each star a segment on the line Sun - star, from its 16 % to its 84 % distance.
//   * the Milky Way: OBSERVED, ESA's Gaia map (tools/build-cosmos-sky.mjs) on the sky around the camera, dimmed. It is the sky
//     seen from the Sun; within the limits of the camera (185 pc) the far Milky Way would look the same.
//   * the diagram (COS-03): the same points, taken by the shader from their place on screen in 3D to their place by colour and
//     M_G (cosmos-hr.js); there every star has the same small light, so that only their number makes a place bright.
//   * COS-04: on the diagram the colour is a continuous scale on the measured BP-RP (cosmos-colour.js, bpRpColour); the stars
//     with planets (REPORTED) get a thin golden ring, the others step back; while the camera flies to a star, what is far
//     before or behind it is a little out of focus (STYLISATION, desktop only), only for the stars bright enough to show it.
//   * COS-06, the sky from another star: the camera stands in a star, which is not drawn (uHostIndex); the brightness is the
//     same rule from there; the Sun is a star there, in its own colour, without the floor of its marker.
//   * COS-06c, in every view: the disc of a star stops growing at magnitude 0; a brighter one grows by a glare (STYLISATION,
//     "brightness above magnitude 0 shown as glare, not to scale"), whose area grows with the real flux, up to a limit.
//   * COS-06b, the stars in time: each star moved on the GPU along its velocity (aVelocity, pc per million years) for uTime million
//     years, PREDICTED (cosmos-motion.js); the stars dimmed (aStill, uStill): COS-06h, without a measured radial velocity, moved
//     across the sky only, at their distance of today (the direction of place + aVelocity x uTime); or not moved (aVelocity 0).
//     Without the motions (before the Time mode is first opened) the attributes are 0 and uTime 0: every pixel as before.
// The picture is added up in linear light (half float), with a moderate bloom on the desktop, then compressed to the screen.
import * as THREE from '../../lib/three@0.185.1/build/three.module.js';
import { RAMP, RAMP_STOPS, starColour } from './cosmos-colour.js';
import { FLIGHT, diagramReason } from './cosmos-hr.js';

export const RING_RADII_PC = Object.freeze([10, 25, 50, 100]);

// ---- Brightness (pure) ---------------------------------------------------------------------------------------------
/** Apparent G magnitude of a star of absolute magnitude absG seen from dPc parsecs (no extinction). */
export const apparentMagnitude = (absG, dPc) => absG + 5 * Math.log10(dPc / 10);

/**
 * The declared compression: light on screen = (flux / flux of a star of magnitude `zero`) ^ exponent, with
 * flux = 10^(-0.4 m). An exponent of 1 would be the real ratio; with 0.65, ten magnitudes (a factor 10 000 in flux) become a
 * factor 400. COS-02b: from the final view 1 % of the stars are brighter than magnitude 8.5 and half are fainter than 16.9;
 * the first lead the picture, those beyond magnitude ~10 are a fine dust, hardly visible (with 0.4 all looked alike).
 */
export const BRIGHTNESS = Object.freeze({ exponent: 0.65, zero: 5.2, unknown: 0.03 });
export const displayLight = (m) => 10 ** (-0.4 * BRIGHTNESS.exponent * (m - BRIGHTNESS.zero));

/** The light on screen of a star of absolute magnitude absG at dPc from the camera, as in the shader. */
export const starLight = (absG, dPc) => (absG >= 90 ? BRIGHTNESS.unknown : displayLight(apparentMagnitude(absG, dPc)));

/** Diameter (CSS px) of the drawn point with its glow, limited at both ends. STYLISATION. */
export const POINT_PX = Object.freeze({ min: 1, scale: 9, max: 54 });
/** The halo and the bloom: only above this light (about magnitude 6), full at `full`. Below: a plain point. */
export const HALO = Object.freeze({ from: 0.5, full: 6, peak: 1.5 }); // peak: the drawn peak of a star of light 1
/**
 * COS-06c: the disc (size, core, peak, halo) stops growing at magnitude 0; a star brighter than that grows by a glare around it,
 * whose area grows with the real flux: its radius is GLARE.px times the square root of the magnitudes above 0, so that its area
 * grows with the logarithm of the flux, up to GLARE.maxMag. STYLISATION, not to scale: the magnitudes written stay the real ones.
 */
export const DISC_MAG = 0;
export const DISC_LIGHT = displayLight(DISC_MAG);
export const GLARE = Object.freeze({ px: 40, maxMag: 8, peak: 0.4 });
/** How many magnitudes a light is brighter than magnitude 0; 0 for a fainter one. */
export const magnitudesOver = (light) => Math.max(0, Math.log10(light / DISC_LIGHT) / (0.4 * BRIGHTNESS.exponent));
/** The radius of the glare (CSS px); 0 for a star fainter than magnitude 0. */
export const glarePx = (light) => GLARE.px * Math.sqrt(Math.min(magnitudesOver(light), GLARE.maxMag));
export const pointSize = (light) => Math.min(POINT_PX.max, Math.max(POINT_PX.min, POINT_PX.scale * Math.sqrt(Math.min(light, DISC_LIGHT))));

/**
 * The light one star puts on the screen before the tone mapping (sum over its pixels, one CSS px each), by the formulas of
 * STAR_VERTEX and STAR_FRAGMENT, outside the diagram, without blur and bloom. To compare stars; the page draws with the shaders.
 */
export function drawnLight(light) {
  const disc = Math.min(light, DISC_LIGHT);
  const size = Math.min(POINT_PX.max, Math.max(POINT_PX.min, POINT_PX.scale * Math.sqrt(disc)));
  const core = Math.min(0.6 + Math.sqrt(disc), 6); const base = Math.max(0.5 * size, 2.2 * core);
  const peak = Math.min(disc * HALO.peak, 5); const t = Math.min(1, Math.max(0, (disc - HALO.from) / (HALO.full - HALO.from))); const halo = 0.07 * t * t * (3 - 2 * t);
  const glare = glarePx(light); const radius = Math.max(base, glare); let sum = 0;
  for (let y = -Math.ceil(radius); y <= Math.ceil(radius); y += 1) for (let x = -Math.ceil(radius); x <= Math.ceil(radius); x += 1) {
    const px = Math.hypot(x, y); if (px > radius) continue;
    if (px <= base) { const rb = px / base; const fade = 1 - rb; const s = Math.min(1, fade / 0.3); sum += peak * (Math.exp(-((px / core) ** 2)) * s * s * (3 - 2 * s) + halo * fade ** 3); }
    if (glare > 0) sum += GLARE.peak * Math.max(0, 1 - px / glare) ** 3;
  }
  return sum;
}
const NO_MAGNITUDE = 99; // the three stars without a G magnitude: a fixed faint light (BRIGHTNESS.unknown); also for a missing BP-RP
const MARKER_LIGHT = 3;
export const NO_CAP = 1e30; // COS-06: the light cap when there is none (every view but the sky from a star)

// ---- What the stars give to the scene (pure) ------------------------------------------------------------------------
export function createStarArrays(count) {
  return { count, colour: new Float32Array(count * 3), absG: new Float32Array(count), bpRp: new Float32Array(count), reason: new Uint8Array(count), dist16: new Float32Array(count), dist84: new Float32Array(count) };
}
export function fillStarArrays(arrays, data, from, to) {
  for (let i = from; i < to; i += 1) {
    const star = data.starAt(i);
    arrays.colour.set(starColour(star.colorTeff), i * 3);
    arrays.absG[i] = star.absG ?? NO_MAGNITUDE;
    arrays.bpRp[i] = star.bpRp ?? NO_MAGNITUDE; arrays.reason[i] = diagramReason(star);
    arrays.dist16[i] = star.dist16 ?? star.dist50; // no published error: no segment
    arrays.dist84[i] = star.dist84 ?? star.dist50;
  }
}

/** Stars within each ring, counted on the data (sorted by distance). null for a ring beyond the set that is loaded. */
export function countWithinRings(dist50, setRadiusPc) {
  return RING_RADII_PC.map((r) => {
    if (r > setRadiusPc) return null;
    let a = 0; let b = dist50.length;
    while (a < b) { const mid = (a + b) >> 1; if (dist50[mid] <= r) a = mid + 1; else b = mid; }
    return a;
  });
}

/** The segment of each star's distance, 16 % .. 84 %, on its own line from the Sun. */
export function uncertaintySegments(positions, { dist16, dist84 }, count) {
  const out = new Float32Array(count * 6);
  for (let i = 0; i < count; i += 1) {
    const x = positions[i * 3]; const y = positions[i * 3 + 1]; const z = positions[i * 3 + 2]; const d = Math.hypot(x, y, z);
    const a = dist16[i] / d; const b = dist84[i] / d;
    out[i * 6] = x * a; out[i * 6 + 1] = y * a; out[i * 6 + 2] = z * a; out[i * 6 + 3] = x * b; out[i * 6 + 4] = y * b; out[i * 6 + 5] = z * b;
  }
  return out;
}

// ---- Shaders --------------------------------------------------------------------------------------------------------
const f = (v) => (Number.isInteger(v) ? `${v}.0` : String(v));
export const STAR_VERTEX = `
  attribute vec3 aColour; attribute float aAbsG; attribute float aLate; attribute float aBpRp;
  attribute vec3 aVelocity; attribute float aStill; uniform float uTime; uniform float uStill; // COS-06b: the motion; 0 without it
  uniform float uDpr; uniform float uReveal; uniform float uFloor; uniform float uOpacity;
  uniform float uFlight; uniform vec4 uMap; uniform vec4 uFrame; uniform vec2 uPoint; // the diagram: t, (BP-RP, M_G) -> clip space, its edges, (peak, core px)
  uniform vec3 uRamp[${RAMP_STOPS.length}]; uniform float uRampOn; uniform float uDim; uniform vec2 uFocus; // uFocus: the distance in focus (pc), the blur far from it (CSS px)
  uniform float uMaxLight; uniform int uHostIndex; uniform float uHostFade; // COS-06: an optional light cap; the star the camera stands in
  uniform float uMaxPoint; // COS-06c: the largest point this GPU draws (px)
  varying vec3 vColour; varying float vPeak; varying float vRadius; varying float vCore; varying float vHalo; varying float vBase; varying float vGlare; varying float vGlarePeak;
  const float LOG10 = 0.30102999566; const float FLIGHT_SPREAD = ${f(FLIGHT.spread)}; const float FLIGHT_FADE = ${f(FLIGHT.fade)};
  void main() {
    vec3 place = position + aVelocity * uTime; // COS-06b: the place after uTime million years
    if (aStill > 0.0 && uTime != 0.0) place = normalize(place) * length(position); // COS-06h: across the sky only, the distance of today
    vec4 eye = modelViewMatrix * vec4(place, 1.0);
    gl_Position = projectionMatrix * eye;
    float m = aAbsG + 5.0 * LOG10 * log2(max(length(eye.xyz), 1e-6) / 10.0);
    float light = exp2((-0.4 * ${f(BRIGHTNESS.exponent)} / LOG10) * (m - ${f(BRIGHTNESS.zero)}));
    if (aAbsG > 90.0) light = ${f(BRIGHTNESS.unknown)};
    light = max(light, uFloor);
    light = min(light, uMaxLight); // nothing changes while uMaxLight is NO_CAP (always, in the page)
    float over = max(0.0, log2(light / ${f(DISC_LIGHT)}) * (LOG10 / ${f(0.4 * BRIGHTNESS.exponent)})); // COS-06c: magnitudes above 0
    light = min(light, ${f(DISC_LIGHT)}); // the disc stops at magnitude 0; above it, the glare
    float size = clamp(${f(POINT_PX.scale)} * sqrt(light), ${f(POINT_PX.min)}, ${f(POINT_PX.max)});
    vCore = uDpr * min(0.6 + sqrt(light), 6.0); // 0.6: a point 1 px wide at half its light
    vRadius = max(0.5 * size * uDpr, 2.2 * vCore); // room for the soft edge, so that a faint star does not flicker between pixels
    vPeak = min(light * ${f(HALO.peak)}, 5.0) * uOpacity * uDim * mix(1.0, uReveal, aLate);
    vHalo = 0.07 * smoothstep(${f(HALO.from)}, ${f(HALO.full)}, light);
    vGlare = min(uDpr * ${f(GLARE.px)} * sqrt(min(over, ${f(GLARE.maxMag)})), 0.5 * uMaxPoint);
    vGlarePeak = ${f(GLARE.peak)} * uOpacity * uDim * mix(1.0, uReveal, aLate);
    float still = mix(1.0, uStill, aStill); vPeak *= still; vGlarePeak *= still; // COS-06b: a star that is not moved, dimmed or hidden
    vColour = aColour;
    if (uFocus.y > 0.0) { // out of focus: the same light on a wider point
      float blur = uDpr * uFocus.y * min(abs(1.0 - uFocus.x / max(length(eye.xyz), 1e-6)), 2.0) * smoothstep(0.02, 0.2, light);
      float wide = sqrt(vCore * vCore + blur * blur);
      vPeak *= vCore * vCore / (wide * wide); vCore = wide; vRadius = max(vRadius, 2.2 * vCore);
    }
    if (uFlight > 0.0) { // at 0 nothing here is touched: the 3D view comes back to the same pixel
      float t = clamp(uFlight * (1.0 + FLIGHT_SPREAD) - FLIGHT_SPREAD * clamp((m - ${f(FLIGHT.firstMag)}) / ${f(FLIGHT.lastMag - FLIGHT.firstMag)}, 0.0, 1.0), 0.0, 1.0); // the brightest first
      float e = t * t * t * (t * (6.0 * t - 15.0) + 10.0);
      bool seen = gl_Position.w > 0.0; // a star behind the camera has no place on screen: it comes in at its place on the diagram
      vec2 to = vec2(aBpRp, aAbsG) * uMap.xy + uMap.zw;
      vec2 from = seen ? clamp(gl_Position.xy / gl_Position.w, -3.0, 3.0) : to;
      float shown;
      if (max(aBpRp, aAbsG) > 90.0) { to = from; shown = seen ? 1.0 - smoothstep(0.0, FLIGHT_FADE, uFlight) : 0.0; } // not on the diagram
      else {
        vec2 inside = step(uFrame.xy, to) * step(to, uFrame.zw);
        shown = mix(1.0, inside.x * inside.y, smoothstep(0.6, 1.0, e)) * (seen ? 1.0 : e);
      }
      gl_Position = vec4(mix(from, to, e), 0.0, 1.0);
      vCore = mix(vCore, uPoint.y * uDpr, e);
      vRadius = mix(vRadius, 2.2 * uPoint.y * uDpr, e);
      vPeak = mix(vPeak, uPoint.x * mix(1.0, uReveal, aLate), e) * shown;
      vHalo *= 1.0 - e; vGlarePeak *= (1.0 - e) * shown; // no glare on the diagram
      if (uRampOn > 0.0 && aBpRp < 90.0) {
        float u = clamp((aBpRp - ${f(RAMP.from)}) / ${f(RAMP.step)}, 0.0, ${f(RAMP_STOPS.length - 1)}); int i = int(min(floor(u), ${f(RAMP_STOPS.length - 2)}));
        vColour = mix(aColour, mix(uRamp[i], uRamp[i + 1], u - float(i)), e);
      }
    }
    if (gl_VertexID == uHostIndex) { vPeak *= 1.0 - uHostFade; vGlarePeak *= 1.0 - uHostFade; } // COS-06: the star the camera stands in is not drawn; -1 elsewhere
    vBase = vRadius; vRadius = max(vRadius, vGlare); // COS-06c: the point grows only for the glare
    gl_PointSize = 2.0 * vRadius;
  }`;
// COS-06c: without a glare (vRadius == vBase, vGlare == 0) every pixel is the one drawn before: rb == r, nothing is added.
export const STAR_FRAGMENT = `
  varying vec3 vColour; varying float vPeak; varying float vRadius; varying float vCore; varying float vHalo; varying float vBase; varying float vGlare; varying float vGlarePeak;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0) discard;
    float rb = r * (vRadius / vBase); // on the scale of the disc
    vec3 c = vec3(0.0);
    if (rb <= 1.0) { float core = exp(-pow(rb * vBase / vCore, 2.0)); float fade = 1.0 - rb; c = vColour * vPeak * (core * smoothstep(0.0, 0.3, fade) + vHalo * fade * fade * fade); }
    if (vGlare > 0.0) { float g = max(0.0, 1.0 - r * vRadius / vGlare); c += vColour * (vGlarePeak * g * g * g); }
    gl_FragColor = vec4(c, 1.0);
  }`;
/** The stars with planets: the star itself, never fainter than a small point, and a ring that grows as the camera nears. STYLISATION. */
const HOST_VERTEX = `
  attribute vec3 aColour; attribute float aAbsG; uniform float uDpr; uniform float uShown;
  attribute vec3 aVelocity; attribute float aStill; uniform float uTime; // COS-06b; COS-06h: aStill, as for the stars
  varying vec3 vColour; varying float vPeak; varying float vRadius; varying float vCore; varying float vRing; varying float vRingLight;
  void main() {
    vec3 place = position + aVelocity * uTime; if (aStill > 0.0 && uTime != 0.0) place = normalize(place) * length(position);
    vec4 eye = modelViewMatrix * vec4(place, 1.0); gl_Position = projectionMatrix * eye;
    float d = max(length(eye.xyz), 1e-6); float m = aAbsG + 5.0 * 0.30102999566 * log2(d / 10.0);
    float light = max(exp2((-0.4 * ${f(BRIGHTNESS.exponent)} / 0.30102999566) * (m - ${f(BRIGHTNESS.zero)})), 0.12);
    vCore = uDpr * min(0.6 + sqrt(light), 6.0); float near = exp(-d / 45.0);
    vRing = uDpr * max(4.5 + 5.5 * near, 1.5 * vCore / uDpr + 3.0); vRingLight = uShown * mix(0.4, 1.0, near); vRadius = vRing + 2.0 * uDpr;
    vPeak = uShown * min(light * ${f(HALO.peak)}, 5.0); vColour = aColour; gl_PointSize = 2.0 * vRadius;
  }`;
const HOST_FRAGMENT = `
  uniform float uDpr; uniform vec3 uGold;
  varying vec3 vColour; varying float vPeak; varying float vRadius; varying float vCore; varying float vRing; varying float vRingLight;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0 * vRadius; float w = 0.75 * uDpr;
    float ring = 1.0 - smoothstep(0.35 * w, 1.15 * w, abs(r - vRing));
    gl_FragColor = vec4(vColour * vPeak * exp(-pow(r / vCore, 2.0)) + uGold * ring * vRingLight, 1.0);
  }`;
const QUAD_VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const SKY_FRAGMENT = `
  uniform sampler2D tMap; uniform mat4 uUnproject; uniform float uLight; varying vec2 vUv;
  void main() {
    vec4 p = uUnproject * vec4(vUv * 2.0 - 1.0, 0.5, 1.0);
    vec3 d = normalize(p.xyz);
    vec2 map = vec2(0.5 - atan(d.y, d.x) / 6.28318530718, 0.5 + asin(clamp(d.z, -1.0, 1.0)) / 3.14159265359); // longitude grows to the left
    gl_FragColor = vec4(texture2D(tMap, map).rgb * uLight, 1.0);
  }`;
const BRIGHT_FRAGMENT = `
  uniform sampler2D tMap; varying vec2 vUv;
  void main() { vec3 c = texture2D(tMap, vUv).rgb; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(${f(HALO.from * HALO.peak)}, ${f(HALO.from * HALO.peak * 2)}, l), 1.0); }`; // the bloom starts where the halo does
const BLUR_FRAGMENT = `
  uniform sampler2D tMap; uniform vec2 uStep; varying vec2 vUv;
  void main() {
    vec3 s = texture2D(tMap, vUv).rgb * 0.227027;
    s += (texture2D(tMap, vUv + uStep * 1.3846).rgb + texture2D(tMap, vUv - uStep * 1.3846).rgb) * 0.316216;
    s += (texture2D(tMap, vUv + uStep * 3.2308).rgb + texture2D(tMap, vUv - uStep * 3.2308).rgb) * 0.070270;
    gl_FragColor = vec4(s, 1.0);
  }`;
const FINAL_FRAGMENT = `
  uniform sampler2D tScene; uniform sampler2D tTight; uniform sampler2D tWide; uniform vec2 uBloom; uniform vec3 uGround; varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tScene, vUv).rgb + uBloom.x * texture2D(tTight, vUv).rgb + uBloom.y * texture2D(tWide, vUv).rgb;
    float l = max(c.r, max(c.g, c.b));
    c *= l > 1e-5 ? (1.0 - exp(-l)) / l : 1.0; // the highlights compressed, the hue kept
    gl_FragColor = vec4(c + uGround, 1.0);
    #include <colorspace_fragment>
    gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0; // dither: no bands
  }`;

const SKY_LIGHT = 0.07; // the map dimmed, so that the stars of the neighbourhood stand out
const RING_LOOK = [[0.95, false], [0.85, false], [0.8, true], [0.7, true]]; // opacity, dashed

/**
 * @param {{ canvas: HTMLCanvasElement, width: number, height: number, dpr: number, bloom: boolean, sun: { bpRp: number, absG: number } }} options
 * Throws when WebGL is not available.
 */
export function createCosmosScene({ canvas, width, height, dpr, bloom, sun: solar }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(dpr);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.autoClear = false;
  const owned = new Set();
  const own = (x) => { owned.add(x); return x; };
  const drop = (x) => { if (x) { owned.delete(x); x.dispose(); } };

  const camera = new THREE.PerspectiveCamera(45, width / height, 1e-5, 2000);
  camera.up.set(0, 0, 1);
  const scene = new THREE.Scene();
  const add = (object, order) => { object.renderOrder = order; object.frustumCulled = false; scene.add(object); return object; };

  // The stars.
  const gl = renderer.getContext(); const maxPoint = Number(gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)?.[1]) || 64; // COS-06c: the glare stays within it
  const starMaterial = () => own(new THREE.ShaderMaterial({
    vertexShader: STAR_VERTEX, fragmentShader: STAR_FRAGMENT, transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    uniforms: { uDpr: { value: dpr }, uReveal: { value: 1 }, uFloor: { value: 0 }, uOpacity: { value: 1 },
      uFlight: { value: 0 }, uMap: { value: new THREE.Vector4() }, uFrame: { value: new THREE.Vector4(-1, -1, 1, 1) }, uPoint: { value: new THREE.Vector2(1, 1) },
      uRamp: { value: RAMP_STOPS.map((c) => new THREE.Vector3(...c)) }, uRampOn: { value: 1 }, uDim: { value: 1 }, uFocus: { value: new THREE.Vector2(1, 0) },
      uMaxLight: { value: NO_CAP }, uHostIndex: { value: -1 }, uHostFade: { value: 0 }, uMaxPoint: { value: maxPoint }, uTime: { value: 0 }, uStill: { value: 1 } },
  }));
  const NO_MOTION = { aVelocity: [0, 0, 0], aStill: [0] }; // COS-06b: what a geometry without the motions gives to the shaders
  const withDefaults = (material) => { material.defaultAttributeValues = { ...material.defaultAttributeValues, ...NO_MOTION }; return material; };
  const pointGeometry = (positions, colour, absG, bpRp, late) => {
    const g = own(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setAttribute('aColour', new THREE.BufferAttribute(colour, 3));
    g.setAttribute('aAbsG', new THREE.BufferAttribute(absG, 1));
    g.setAttribute('aBpRp', new THREE.BufferAttribute(bpRp, 1));
    g.setAttribute('aLate', new THREE.BufferAttribute(late, 1, true));
    return g;
  };
  const stars = add(new THREE.Points(pointGeometry(new Float32Array(0), new Float32Array(0), new Float32Array(0), new Float32Array(0), new Uint8Array(0)), withDefaults(starMaterial())), 3);
  const gold = new THREE.Color('#fbbf24');
  const sun = add(new THREE.Points(pointGeometry(new Float32Array(3), new Float32Array([gold.r, gold.g, gold.b]), new Float32Array([solar.absG]), new Float32Array([solar.bpRp]), new Uint8Array(1)), withDefaults(starMaterial())), 4);
  sun.material.uniforms.uFloor.value = MARKER_LIGHT; sun.material.uniforms.uPoint.value.set(5, 3.5); sun.material.uniforms.uRampOn.value = 0; // golden and large on the diagram too

  // The stars with planets.
  const hosts = add(new THREE.Points(own(new THREE.BufferGeometry()), own(new THREE.ShaderMaterial({
    vertexShader: HOST_VERTEX, fragmentShader: HOST_FRAGMENT, transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: { uDpr: { value: dpr }, uShown: { value: 0 }, uGold: { value: gold }, uTime: { value: 0 } },
  }))), 4);
  withDefaults(hosts.material);
  let motion = null; // COS-06b: { velocity, still } of the set, once the Time mode has asked for them
  hosts.visible = false;

  // The rings, in the galactic plane.
  const rings = RING_RADII_PC.map((r, i) => {
    const [opacity, dashed] = RING_LOOK[i];
    const points = Array.from({ length: 361 }, (_, k) => new THREE.Vector3(r * Math.cos((k * Math.PI) / 180), r * Math.sin((k * Math.PI) / 180), 0));
    const options = { color: 0x6366f1, transparent: true, opacity, depthTest: false, depthWrite: false };
    const line = add(new THREE.Line(own(new THREE.BufferGeometry().setFromPoints(points)), own(dashed ? new THREE.LineDashedMaterial({ ...options, dashSize: r * 0.02, gapSize: r * 0.015 }) : new THREE.LineBasicMaterial(options))), 5); // over the stars
    if (dashed) line.computeLineDistances();
    return { line, opacity };
  });

  // The uncertainty of the distances.
  const segments = add(new THREE.LineSegments(own(new THREE.BufferGeometry()), own(new THREE.LineBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false }))), 1);
  segments.visible = false; let segmentsOpacity = 0.3;

  // Full-screen passes: the sky, the bloom, the last one.
  const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(own(new THREE.PlaneGeometry(2, 2)));
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene(); quadScene.add(quad);
  const passMaterial = (fragmentShader, uniforms) => own(new THREE.ShaderMaterial({ vertexShader: QUAD_VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending }));
  const sky = passMaterial(SKY_FRAGMENT, { tMap: { value: null }, uUnproject: { value: new THREE.Matrix4() }, uLight: { value: 0 } });
  const skyMesh = add(new THREE.Mesh(quad.geometry, sky), 0);
  const bright = passMaterial(BRIGHT_FRAGMENT, { tMap: { value: null } });
  const blur = passMaterial(BLUR_FRAGMENT, { tMap: { value: null }, uStep: { value: new THREE.Vector2() } });
  const final = passMaterial(FINAL_FRAGMENT, { tScene: { value: null }, tTight: { value: null }, tWide: { value: null }, uBloom: { value: new THREE.Vector2(...(bloom ? [0.3, 0.35] : [0, 0])) }, uGround: { value: new THREE.Color('#05060e') } });
  const type = renderer.getContext().getExtension('EXT_color_buffer_float') || renderer.getContext().getExtension('EXT_color_buffer_half_float') ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const target = (samples = 0) => own(new THREE.WebGLRenderTarget(1, 1, { type, depthBuffer: false, samples }));
  const main = target(4);
  const glow = bloom ? [[target(), target()], [target(), target()]] : []; // half and an eighth of the size: a tight and a wide glow
  const pass = (material, to) => { quad.material = material; renderer.setRenderTarget(to); renderer.render(quadScene, quadCamera); };

  let size = { width, height };
  let skyTexture = null; let skyShown = 0; let sunAs = `0|${[gold.r, gold.g, gold.b]}`;
  const unproject = new THREE.Matrix4(); const turn = new THREE.Matrix4(); const work = new THREE.Vector3();
  function resize(w, h) {
    size = { width: w, height: h };
    renderer.setSize(w, h, false);
    const W = Math.max(1, Math.round(w * dpr)); const H = Math.max(1, Math.round(h * dpr));
    main.setSize(W, H);
    glow.forEach((pair, i) => pair.forEach((t) => t.setSize(Math.max(1, W >> (1 + 2 * i)), Math.max(1, H >> (1 + 2 * i)))));
  }
  resize(width, height);
  /** The motions on the geometry of the stars, when they cover its stars (the sets share their first indices). */
  function attachMotion() {
    const g = stars.geometry; const n = g.getAttribute('position').count;
    if (!motion || motion.still.length < n) { g.deleteAttribute('aVelocity'); g.deleteAttribute('aStill'); return; }
    g.setAttribute('aVelocity', new THREE.BufferAttribute(motion.velocity.subarray(0, n * 3), 3));
    g.setAttribute('aStill', new THREE.BufferAttribute(motion.still.subarray(0, n), 1, true));
  }

  return {
    /** The stars of a set. Those from `lateFrom` on (not there before) come in with setReveal. */
    setStars(positions, arrays, lateFrom = arrays.count) {
      const late = new Uint8Array(arrays.count).fill(255, lateFrom);
      const old = stars.geometry;
      stars.geometry = pointGeometry(positions, arrays.colour, arrays.absG, arrays.bpRp, late);
      drop(old); attachMotion();
    },
    /** COS-06b: the motions of the stars (velocity: pc per million years, 3 per star; still: 255 for a star dimmed, COS-06h: moved across the sky only, or not moved), or null. */
    setMotion(next) { motion = next; attachMotion(); },
    /** COS-06b: the time (million years from the epoch of the catalogue) and the light of the stars that are not moved (1: as the others). */
    setTime(tMyr, stillLight = 1) { stars.material.uniforms.uTime.value = tMyr; hosts.material.uniforms.uTime.value = tMyr; stars.material.uniforms.uStill.value = stillLight; },
    /** The stars with planets (cosmos-app.js gives their places, colours and magnitudes). */
    setHosts({ positions, colour, absG, velocity = null, still = null }) {
      const old = hosts.geometry; const g = own(new THREE.BufferGeometry());
      g.setAttribute('position', new THREE.BufferAttribute(positions, 3)); g.setAttribute('aColour', new THREE.BufferAttribute(colour, 3)); g.setAttribute('aAbsG', new THREE.BufferAttribute(absG, 1));
      if (velocity) g.setAttribute('aVelocity', new THREE.BufferAttribute(velocity, 3));
      if (still) g.setAttribute('aStill', new THREE.BufferAttribute(still, 1)); // COS-06h: 1 for a star dimmed (across the sky only, or not moved)
      hosts.geometry = g; drop(old);
    },
    /** 0: all the stars .. 1: those with planets ringed, the others at an eighth of their light. */
    setHostsShown(v) { hosts.material.uniforms.uShown.value = v; hosts.visible = v > 0.001 && Boolean(hosts.geometry.getAttribute('position')); stars.material.uniforms.uDim.value = 1 - 0.875 * v; },
    /** The distance in focus (pc) and the blur (CSS px) far from it; 0: everything sharp. */
    setFocus(distance, blur) { stars.material.uniforms.uFocus.value.set(distance, blur); },
    setReveal(v) { stars.material.uniforms.uReveal.value = v; },
    setSegments(positions) {
      segmentsOpacity = positions?.length > 6 * 50000 ? 0.05 : 0.3; // hundreds of thousands add up
      const old = segments.geometry;
      segments.geometry = own(new THREE.BufferGeometry());
      if (positions) segments.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      drop(old);
    },
    setSegmentsShown(v) { segments.material.opacity = segmentsOpacity * v; segments.visible = v > 0.001 && Boolean(segments.geometry.getAttribute('position')); },
    /** The flight to the diagram: t 0 (the 3D view) .. 1, the frame in the data, its rectangle on the page (CSS px), the light of a star. */
    setDiagram({ t, frame, rect, point }) {
      const left = (2 * rect.left) / size.width - 1; const right = (2 * (rect.left + rect.width)) / size.width - 1;
      const top = 1 - (2 * rect.top) / size.height; const bottom = 1 - (2 * (rect.top + rect.height)) / size.height;
      const kx = (right - left) / (frame.x[1] - frame.x[0]); const ky = (bottom - top) / (frame.y[1] - frame.y[0]);
      for (const { uniforms } of [stars.material, sun.material]) {
        uniforms.uFlight.value = t; uniforms.uFrame.value.set(left, bottom, right, top);
        uniforms.uMap.value.set(kx, ky, left - frame.x[0] * kx, top - frame.y[0] * ky);
      }
      stars.material.uniforms.uPoint.value.set(point.peak, point.core);
      if (bloom) final.uniforms.uBloom.value.set(0.3 * (1 - t), 0.35 * (1 - t)); // no glow on the diagram: a bright place is a full place
    },
    /** The Gaia map, decoded with its first row at the bottom (imageOrientation: 'flipY'). */
    setSky(bitmap) {
      skyTexture = own(new THREE.Texture(bitmap));
      skyTexture.flipY = false; skyTexture.colorSpace = THREE.SRGBColorSpace; skyTexture.generateMipmaps = false;
      skyTexture.minFilter = THREE.LinearFilter; skyTexture.wrapS = THREE.RepeatWrapping; skyTexture.needsUpdate = true;
      sky.uniforms.tMap.value = skyTexture;
      renderer.initTexture(skyTexture);
    },
    setSkyShown(v) { skyShown = v; },
    /** shown: 0..1 for each ring. */
    setRings(shown) { rings.forEach(({ line, opacity }, i) => { line.material.opacity = opacity * shown[i]; line.visible = shown[i] > 0.001; }); },
    setSun(shown) { sun.material.uniforms.uOpacity.value = shown; sun.visible = shown > 0.001; },
    /** COS-06: the star the camera stands in (its index in the set, -1: none) and how much it is hidden (0..1). */
    setHostStar(index, fade) { stars.material.uniforms.uHostIndex.value = index ?? -1; stars.material.uniforms.uHostFade.value = index === null || index < 0 ? 0 : fade; },
    /** No star is drawn brighter than this light (null: no cap). COS-06c: the page no longer uses it (the glare replaced the cap). */
    setLightCap(light) { for (const { uniforms } of [stars.material, sun.material]) uniforms.uMaxLight.value = light ?? NO_CAP; },
    /**
     * COS-06: the Sun as a star (its colour, no marker floor), or null for the golden marker. COS-06c: amount 0..1 goes from the
     * marker to the star, so that the entry into a star's sky changes it gradually.
     */
    setSunAsStar(colour, amount = 1) {
      const k = colour ? Math.min(1, Math.max(0, amount)) : 0; const to = colour ?? [gold.r, gold.g, gold.b];
      const key = `${k}|${to}`; if (key === sunAs) return; sunAs = key; // once per change, not once per frame
      const attribute = sun.geometry.getAttribute('aColour'); attribute.array.set([gold.r + (to[0] - gold.r) * k, gold.g + (to[1] - gold.g) * k, gold.b + (to[2] - gold.b) * k]); attribute.needsUpdate = true;
      sun.material.uniforms.uFloor.value = MARKER_LIGHT * (1 - k);
    },
    /** shiftY: how far below the middle of the screen the look points (CSS px). */
    setCamera({ position, forward, fovDeg, shiftY = 0 }) {
      camera.fov = fovDeg; camera.aspect = size.width / size.height;
      camera.position.fromArray(position);
      camera.lookAt(work.set(position[0] + forward[0], position[1] + forward[1], position[2] + forward[2]));
      camera.setViewOffset(size.width, size.height, 0, -shiftY, size.width, size.height);
      camera.updateMatrixWorld();
    },
    resize,
    /** A place on screen (CSS px), or null behind the camera. */
    project(x, y, z) {
      work.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
      if (work.z >= 0) return null;
      work.applyMatrix4(camera.projectionMatrix);
      return { x: ((work.x + 1) / 2) * size.width, y: ((1 - work.y) / 2) * size.height };
    },
    render() {
      renderer.setRenderTarget(main);
      renderer.setClearColor(0x000000, 1);
      renderer.clear();
      skyMesh.visible = Boolean(skyTexture) && skyShown > 0.001;
      if (skyMesh.visible) {
        turn.extractRotation(camera.matrixWorld);
        sky.uniforms.uUnproject.value.copy(unproject.multiplyMatrices(turn, camera.projectionMatrixInverse));
        sky.uniforms.uLight.value = SKY_LIGHT * skyShown;
      }
      renderer.render(scene, camera);
      glow.forEach(([a, b], i) => {
        bright.uniforms.tMap.value = main.texture;
        if (i === 0) pass(bright, a); else { blur.uniforms.tMap.value = glow[i - 1][0].texture; blur.uniforms.uStep.value.set(1 / glow[i - 1][0].width, 0); pass(blur, a); }
        for (let k = 0; k < 2; k += 1) {
          blur.uniforms.tMap.value = a.texture; blur.uniforms.uStep.value.set((1 + k) / a.width, 0); pass(blur, b);
          blur.uniforms.tMap.value = b.texture; blur.uniforms.uStep.value.set(0, (1 + k) / a.height); pass(blur, a);
        }
      });
      if (glow.length) { final.uniforms.tTight.value = glow[0][0].texture; final.uniforms.tWide.value = glow[1][0].texture; }
      final.uniforms.tScene.value = main.texture;
      pass(final, null);
    },
    get info() { return { points: stars.geometry.getAttribute('position').count, bloom: glow.length > 0, halfFloat: type === THREE.HalfFloatType }; },
    /** Waits for the GPU: only to measure. */
    finish() { const gl = renderer.getContext(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); },
    dispose() { owned.forEach((x) => x.dispose()); owned.clear(); renderer.dispose(); renderer.forceContextLoss(); },
  };
}
