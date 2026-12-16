// LOT 99 (FLY-01): the flight towards the Sun. Loaded by portal-transition.js only for the Living Sun target.
// LOT 103 (FLY-05): on by default on the Atlas -> Living Sun route; ?flight=0 turns it off (debugging); reduced motion and
// no WebGL keep the golden transition (no flight). Skip (button, Esc, tap) goes straight to the handover. The full flight
// once per session (sessionStorage), then the short version (~2 s, the last approach only). Failures (WebGL lost, an
// error, the page's image not there within 10 s of the start) hand over to the golden transition at once.
// LOT 103b: a watchdog (watchdogVerdict, sun-flight-path.js): no first frame within 1.5 s of the click, or no frame for
// more than 2 s with the tab visible -> the same path as the failures. A hidden tab is not a failure (resumed on return).
// A skip takes the ENTERING text away at once (onSkip: no fade over the page's drawing).
// LOT 100b (FLY-02): the motion, ~8 s, path in sun-flight-path.js: the Earth (north up, nearly full, the Sun behind the
// camera) -> retreat (the Earth and the Moon in the frame) -> turn towards the real direction of the Sun (exposure
// adapting) -> crossing on a logarithmic scale -> arrival on the page's disc (centre, radius), crossfade into its drawing.
// The ENTERING text goes when the turn starts (onTextOut). Reduced motion: the Earth frame, then the page's drawing.
// LOT 101 (FLY-03): the moments overlap (sun-flight-path.js), 8.0 s of motion + 0.3 s of crossfade; from 40 px wide the
// disc carries the page's SDO image (the same drawing without grid and labels, cut around the disc, on a camera-facing
// square), the white of the Sun having gone to the image's mean colour while it was still a point.
// LOT 102 (FLY-04): a HUD over the flight: a provenance line per moment in a corner clear of the arriving disc, the real
// distance left to the Sun and the light time to the Earth during the approach, the Earth-Sun distance at arrival, the
// planets marked (computed) only within 5 deg of the direction of travel. Texts and geometry: sun-flight-path.js.
//   * Earth frame (while ENTERING is shown): a light globe with the Atlas Earth texture (GIBS Blue Marble mosaic, the
//     same request keys as the Atlas card: a cache hit), lit from the Sun's real direction at the scene time, the Moon at
//     its real position, the HYG stars. Scene: J2000 equatorial (EQJ), unit = one Earth radius, Astronomy Engine.
//   * Final frame (once the page has its first view): the disc of the first SDO image exactly where the page draws it,
//     with the page's own drawing code (src/sun/sun-imagery-draw.js), header, tiles, P and Fit layout.
// Scene time: "now" (the Atlas controller gives the transition no time); the final frame uses the observation time of
// the image on the page, as the page does. Provenance per element in FLIGHT_PROVENANCE.
// Requests: the Earth tiles through the shared data broker; the Sun header/tiles through the Living Sun Helioviewer
// client (request runtime + persistent cache); the Moon map and the HYG stars are static assets (asset exception:
// canvas-utils loadImage, sky-assets request runtime). One owner: the Atlas transition, which disposes it.
import * as THREE from '../../lib/three@0.185.1/build/three.module.js';
import * as Astronomy from '../../lib/astronomy-engine@2.1.19/esm/astronomy.js';
import { dataBroker } from '../core/data-broker.js';
import { createSkyLayer, loadSkyLayer } from '../core/sky/sky-layer.js';
import { STAR_PSF_SIGMA_PX, equatorialTexelSolidAngle, screenPixelSolidAngle } from '../core/sky/sky-photometry.js';
import { SKY_MAP_ASSET } from '../config/sky-map.js';
import { SKY_STARS_ASSET } from '../config/sky-stars.js';
import { MOON_COLOR_ASSET } from '../config/moon-color.js';
import { OBSERVATORY_REGISTRY } from '../config/observatory-registry.js';
import { GATEWAY_DATA_SOURCES } from './gateway-config.js';
import { planGibsMosaic } from './assets/earth-texture-loader.js';
import { createCanvas, blobToImageSource, loadImage } from './assets/canvas-utils.js';
import { SUN_INSTRUMENTS, createHelioviewerClient, sunProxyBase, tilesForRect } from '../sun/helioviewer-client.js';
import { imageFrameFromHeader, imageRecordFromHeader } from '../sun/sun-imagery-geometry.js';
import { solarDiscGeometry } from '../sun/solar-disc-geometry.js';
import { drawImagery, imageryTransform } from '../sun/sun-imagery-draw.js';
import {
  FLIGHT_SETTLE_MS, FLIGHT_TEXT_OUT_MS, FLIGHT_TIMELINE, FLIGHT_TOTAL_MS, HUD_PLANET_CLEAR_RADII, flightPlan, flightPose, guessTarget,
  FLIGHT_SHORT, FLIGHT_SHORT_RATE, FLIGHT_WATCHDOG, HUD_COMPACT_MAX_WIDTH, watchdogVerdict, hudCorner, hudRows, hudRowsText, planetLabelPlacement, planetsAhead,
  projectedRadius, rectMeetsCircle,
} from './sun-flight-path.js';

export const EARTH_RADIUS_KM = 6378.137;
export const AU_KM = 149_597_870.7;
export const MOON_RADIUS_EARTH = 1737.4 / EARTH_RADIUS_KM;
export const SUN_RADIUS_KM = 696_000;
/** LOT 103: the page's image must be on the flight within this long of its start, else the golden transition. */
export const FLIGHT_IMAGE_DEADLINE_MS = 10_000;
export const FLIGHT_SESSION_KEY = 'lumi:sun-flight:full-seen';
const GIBS_TILE_PX = 512; // GIBS_TILE_SIZE of src/earth/gibs-tiles.js (not imported here: no src/earth import in the flight)
/**
 * LOT 101: the disc by its projected radius (px): the blinding white goes to the mean colour of the page's SDO image
 * between TINT_FROM and IMAGE_FROM (still a point), the image itself takes over up to IMAGE_FULL: from a disc 40 px wide
 * it carries the real image, and no uniform disc changes colour.
 */
export const FLIGHT_SUN_PX = Object.freeze({ tintFrom: 4, imageFrom: 12, imageFull: 20 });
const APPROACH_FIELD_RADII = 1.8; // the approach texture: the image out to 1.8 solar radii (the detector's corners)
export const FLIGHT_CORRECTION_MS = 600; // the page's disc told after the crossing started: the camera eases onto it

export const FLIGHT_PROVENANCE = Object.freeze({
  earthTexture: 'observed (NASA GIBS Blue Marble NG mosaic, the Atlas texture; not VIIRS)',
  earthOrientation: 'physical-model (Astronomy Engine GAST + J2000 precession/nutation; no polar motion)',
  sunDirection: 'physical-model (Astronomy Engine, aberration-corrected geocentric vector)',
  sunGlow: 'interpretive (glow around the true-size disc)',
  sunDisc: 'physical-model position and size (true distance); interpretive surface (plain limb darkening, its colour going to the mean of the page image) while it is a point',
  sunApproachImage: 'observed (the SDO image of the Living Sun page, same drawing without grid and labels) on the disc from 40 px wide',
  moonPosition: 'physical-model (Astronomy Engine GeoMoon)',
  moonTexture: 'observed (LROC WAC colour, NASA SVS)',
  moonOrientation: 'interpretive (near side turned to the Earth, no libration)',
  stars: 'reported (HYG v4.4 catalogue, J2000)',
  finalFrame: 'observed (SDO via Helioviewer, the image on the Living Sun page)',
  flightPath: 'interpretive (stylisation: camera path and timing between real positions, distance compressed on a log scale; scene time fixed, no motion of the bodies)',
  exposure: 'interpretive (exposure adapting to the Sun in the frame: the stars and the Earth light fade with it)',
  // LOT 102 (FLY-04), LOT 103 (FLY-05)
  distanceCounter: 'physical-model (computed: the camera\'s real distance to the Sun\'s centre and light time to the Earth\'s centre, from the Astronomy Engine positions at the scene time, in step with the camera on the path)',
  planets: 'physical-model (computed: Astronomy Engine geocentric positions at the scene time; marked only within 5 deg of the direction of travel; the dot size is interpretive)',
  provenanceLine: 'interpretive (the HUD itself: short tags per moment, OBSERVED / COMPUTED / STYLISATION, in the style of the page)',
  shortVersion: 'interpretive (after the first full flight of the session: the last approach only, the same path played faster)',
});

/**
 * LOT 103: which version plays: the full flight once per session, then the short one. ?flightMode=full|short forces one
 * (development evidence). The full one marks the session. A storage that refuses: the full flight, unmarked.
 */
export function flightSessionMode(storage = globalThis.sessionStorage, search = window.location.search) {
  const forced = new URLSearchParams(search).get('flightMode');
  if (forced === 'full' || forced === 'short') return forced;
  try {
    if (storage?.getItem(FLIGHT_SESSION_KEY)) return 'short';
    storage?.setItem(FLIGHT_SESSION_KEY, '1');
  } catch { /* private mode or a full storage: the full flight */ }
  return 'full';
}

/** The planets the flight may pass near, Astronomy Engine bodies. */
export const FLIGHT_PLANETS = Object.freeze(['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune']);

/** Geocentric planets at a time, EQJ, in Earth radii (aberration-corrected, as the Sun). */
export function flightPlanets(A, time) {
  const k = AU_KM / EARTH_RADIUS_KM;
  return FLIGHT_PLANETS.map((name) => {
    const v = A.GeoVector(A.Body[name], time, true);
    return { name, position: { x: v.x * k, y: v.y * k, z: v.z * k } };
  });
}

/** The page's instrument as the provenance line names it: 'SDO AIA 171 Å', 'SDO HMI Continuum'; null when unknown. */
export function channelLabel(key) {
  const item = SUN_INSTRUMENTS.find((entry) => entry.key === key);
  return item ? `${item.instrument.split('/')[0]} ${item.label}` : null;
}

/** LOT 103: Living Sun only, on unless ?flight=0 (the caller also checks reduced motion and WebGL). */
export function flightEnabled(observatory, search = window.location.search) {
  return observatory?.id === 'living-sun' && new URLSearchParams(search).get('flight') !== '0';
}

/** Development evidence: ?flightHold=earth,end keeps each listed frame until the window event 'lumi:flight-release'. */
export function flightHold(search = window.location.search) {
  return String(new URLSearchParams(search).get('flightHold') || '').split(',').filter((value) => value === 'earth' || value === 'end');
}

/** Development evidence: ?flightStep=N (ms) plays the path only on the window event 'lumi:flight-step', N ms each. */
export function flightStep(search = window.location.search) {
  const value = Number(new URLSearchParams(search).get('flightStep'));
  return Number.isFinite(value) && value > 0 ? Math.min(1000, value) : 0;
}

const vec = (v) => new THREE.Vector3(v.x, v.y, v.z);

/**
 * Columns: the images, in EQJ, of the local axes of a THREE.SphereGeometry Earth (local x = lon 0, local y = north,
 * local z = lon 90 W) at a time. Earth-fixed -> true equator of date by GAST, then -> J2000 by Astronomy Engine.
 * @returns {number[][]} [xAxis, yAxis, zAxis] as [x, y, z] arrays
 */
export function earthLocalToEqj(A, time) {
  const gast = A.SiderealTime(time) * 15 * Math.PI / 180;
  const rot = A.Rotation_EQD_EQJ(time);
  const c = Math.cos(gast); const s = Math.sin(gast);
  const toEqj = ([X, Y, Z]) => { // Earth-fixed -> EQD (about Z by GAST) -> EQJ
    const v = A.RotateVector(rot, new A.Vector(c * X - s * Y, s * X + c * Y, Z, time));
    return [v.x, v.y, v.z];
  };
  return [toEqj([1, 0, 0]), toEqj([0, 0, 1]), toEqj([0, -1, 0])];
}

/** Geocentric Sun and Moon at a time, EQJ: unit Sun direction, its angular radius, the Moon in Earth radii. */
export function flightEphemeris(A, date) {
  const time = A.MakeTime(date);
  const sun = A.GeoVector(A.Body.Sun, time, true);
  const sunKm = Math.hypot(sun.x, sun.y, sun.z) * AU_KM;
  const moon = A.GeoMoon(time);
  const k = AU_KM / EARTH_RADIUS_KM;
  const n = Math.hypot(sun.x, sun.y, sun.z);
  return {
    time,
    sunDir: { x: sun.x / n, y: sun.y / n, z: sun.z / n },
    sunAngularRadius: Math.asin(SUN_RADIUS_KM / sunKm),
    sunDistance: sunKm / EARTH_RADIUS_KM,
    moon: { x: moon.x * k, y: moon.y * k, z: moon.z * k },
    earth: earthLocalToEqj(A, time),
  };
}

/** Vertical field of view (deg) of the flight camera, wide and tall screens. */
export const EARTH_FRAME_FOV = Object.freeze({ landscape: 44, portrait: 64 });

function sunGlowTexture() {
  const canvas = createCanvas(128);
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,244,214,1)');
  g.addColorStop(0.12, 'rgba(255,220,150,0.55)');
  g.addColorStop(0.4, 'rgba(255,170,60,0.12)');
  g.addColorStop(1, 'rgba(255,140,30,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** The Atlas Earth texture: the gateway's GIBS mosaic, tile for tile with the Atlas card's keys and policy (cache hits). */
async function loadAtlasEarthMap(signal) {
  const spec = GATEWAY_DATA_SOURCES.earthTexture;
  const policy = OBSERVATORY_REGISTRY.find((item) => item.id === 'living-earth')?.gateway?.resources?.primary || {};
  const { coverage, tiles } = planGibsMosaic(spec);
  const crop = createCanvas(coverage.width, coverage.height);
  const ctx = crop.getContext('2d');
  const keyPrefix = policy.key || 'nasa-gibs-bmng-wmts';
  await Promise.all(tiles.map(async (tile) => {
    const result = await dataBroker.fetchBlobResource(`${keyPrefix}-z${spec.z}-${tile.y}-${tile.x}`, tile.url, {
      ttl: policy.ttl ?? 24 * 60 * 60_000, staleTtl: policy.staleTtl ?? 30 * 24 * 60 * 60_000,
      timeout: policy.timeout ?? 15_000, retries: policy.retries ?? 1, backoffBase: 650, signal,
    });
    const image = await blobToImageSource(result.data, { signal });
    ctx.drawImage(image, tile.x * GIBS_TILE_PX, tile.y * GIBS_TILE_PX, GIBS_TILE_PX, GIBS_TILE_PX);
    image.close?.();
  }));
  const map = createCanvas(spec.width, spec.height);
  map.getContext('2d').drawImage(crop, 0, 0, map.width, map.height);
  crop.width = 0; crop.height = 0;
  return map;
}

/** LOT 103: the HUD tags, as the page's .sun-tag (styles/sun.css): uppercase, 1 px border, cyan observed, dotted computed. */
export const HUD_TAG_STYLE = Object.freeze({
  observed: { color: '#67e8f9', border: '1px solid rgba(103,232,249,0.4)' },
  computed: { color: '#c4d4e2', border: '1px dotted rgba(155,176,196,0.8)' },
  stylisation: { color: '#d8cdfd', border: '1px dashed rgba(196,181,253,0.7)' },
});
export const HUD_BOX = Object.freeze({ background: [3, 6, 13], alpha: 0.86, ink: '#e3eef6' });

/**
 * @param {{ host: HTMLElement, date?: Date, A?: object, search?: string, mode?: 'full'|'short', onTextOut?: () => void,
 *   onSkip?: () => void, startedAt?: number }} options
 *   host: #loadingScreen; onTextOut: called once when the ENTERING text should go (the turn starts, the short version's
 *   start, a skip), never with reduced motion. onSkip (LOT 103b): a skip, the text goes at once. startedAt: the click
 *   (performance.now(); the watchdog counts from it). mode: flightSessionMode() unless given.
 */
export function createSunFlight({ host, date = new Date(), A = Astronomy, search = window.location.search, mode = null, onTextOut = () => {}, onSkip = () => {}, startedAt: clickedAt = null } = {}) {
  const controller = new AbortController();
  const signal = controller.signal;
  let disposed = false;
  const bitmaps = [];
  let client = null;
  let releaseListener = null;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  const stepMs = flightStep(search);
  const version = mode === 'full' || mode === 'short' ? mode : flightSessionMode(globalThis.sessionStorage, search);
  const short = version === 'short';

  const root = document.createElement('div');
  root.className = 'sun-flight';
  root.dataset.flightPhase = 'earth';
  root.dataset.flightVersion = version;
  // Under the ENTERING text (negative z inside the overlay's stacking context), over its background.
  root.style.cssText = 'position:absolute;inset:0;z-index:-1;pointer-events:none;overflow:hidden;';
  // LOT 103, short version: nothing shown until the page's disc is known (then the last approach, onto it).
  if (short) root.style.visibility = 'hidden';
  const glCanvas = document.createElement('canvas');
  glCanvas.setAttribute('aria-hidden', 'true');
  glCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;';
  root.append(glCanvas);
  // LOT 102 (FLY-04), LOT 103 (FLY-05): the HUD, over the WebGL canvas and the final frame: a compact box in a corner
  // clear of the Sun's disc at arrival (short tags + one row of figures, light text on a nearly opaque dark box: contrast
  // >= 4.5 over any frame, white included), and the planet markers.
  const hud = document.createElement('div');
  hud.className = 'sun-flight-hud';
  hud.setAttribute('aria-hidden', 'true');
  hud.style.cssText = 'position:absolute;inset:0;z-index:2;pointer-events:none;';
  const hudFont = '500 11px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';
  const hudBox = document.createElement('div');
  hudBox.className = 'sun-flight-provenance';
  hudBox.style.cssText = 'position:absolute;left:12px;bottom:12px;box-sizing:border-box;max-width:calc(100% - 24px);padding:4px 7px;border-radius:4px;'
    + `background:rgba(${HUD_BOX.background.join(',')},${HUD_BOX.alpha});color:${HUD_BOX.ink};font:${hudFont};letter-spacing:0.01em;`;
  const planetLayer = document.createElement('div');
  planetLayer.className = 'sun-flight-planets';
  planetLayer.style.cssText = 'position:absolute;inset:0;';
  hud.append(planetLayer, hudBox);
  // LOT 103: Skip, visible all along (top right: clear of the arriving disc on both screens), Esc and a tap do the same.
  const skipButton = document.createElement('button');
  skipButton.type = 'button';
  skipButton.className = 'sun-flight-skip';
  skipButton.textContent = 'Skip ›';
  skipButton.setAttribute('aria-label', 'Skip the flight to the Sun');
  skipButton.style.cssText = 'position:absolute;top:12px;right:12px;z-index:3;pointer-events:auto;cursor:pointer;padding:5px 10px;border-radius:4px;'
    + `border:1px solid rgba(227,238,246,0.35);background:rgba(${HUD_BOX.background.join(',')},${HUD_BOX.alpha});color:${HUD_BOX.ink};`
    + `font:${hudFont};letter-spacing:0.08em;text-transform:uppercase;`;
  root.append(hud, skipButton);
  const planetMarks = new Map();

  // ---- Scene
  const eph = flightEphemeris(A, date);
  const planets = flightPlanets(A, eph.time);
  root.dataset.sceneTime = date.toISOString();
  root.dataset.flightEarthSunKm = (eph.sunDistance * EARTH_RADIUS_KM).toFixed(1);
  const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping; // the observed texture at its own brightness where the Sun is overhead
  renderer.setClearColor(0x02050d, 1);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 40_000);

  const earthGeometry = new THREE.SphereGeometry(1, 128, 64);
  const earthMaterial = new THREE.MeshLambertMaterial({ color: 0x0b2236 });
  const earth = new THREE.Mesh(earthGeometry, earthMaterial);
  earth.name = 'flight-earth';
  earth.matrixAutoUpdate = false;
  const [ex, ey, ez] = eph.earth.map((c) => new THREE.Vector3(...c));
  earth.matrix.makeBasis(ex, ey, ez);
  scene.add(earth);

  const sunDir = vec(eph.sunDir);
  const light = new THREE.DirectionalLight(0xffffff, Math.PI); // Lambert: albedo/pi x pi x cos = the map's value x cos
  light.position.copy(sunDir).multiplyScalar(10);
  const ambient = new THREE.AmbientLight(0x8aa4c8, 0.025);
  scene.add(light, light.target, ambient);

  const moonGeometry = new THREE.SphereGeometry(MOON_RADIUS_EARTH, 64, 32);
  const moonMaterial = new THREE.MeshLambertMaterial({ color: 0x777777 });
  const moon = new THREE.Mesh(moonGeometry, moonMaterial);
  moon.name = 'flight-moon';
  moon.matrixAutoUpdate = false;
  const moonPos = vec(eph.moon);
  const mx = moonPos.clone().negate().normalize();
  const my = new THREE.Vector3(0, 0, 1).addScaledVector(mx, -mx.z).normalize();
  const mz = new THREE.Vector3().crossVectors(mx, my);
  moon.matrix.makeBasis(mx, my, mz).setPosition(moonPos);
  scene.add(moon);

  // LOT 100b: the Sun at its real distance and size (the crossing needs them; FLY-01 placed it at 2000 Earth radii).
  const sunRadius = SUN_RADIUS_KM / EARTH_RADIUS_KM;
  const sunGeometry = new THREE.SphereGeometry(sunRadius, 96, 48);
  // Limb darkening (visible light, linear law u = 0.6, interpretive) times the exposure: blinding far away (the stars
  // fade), the disc readable near it, the page's image taking over at arrival.
  const sunMaterial = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(1, 0.93, 0.8) }, uBrightness: { value: 1 } },
    vertexShader: 'varying vec3 vN; varying vec3 vV;\nvoid main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = -p.xyz; gl_Position = projectionMatrix * p; }',
    fragmentShader: 'uniform vec3 uColor; uniform float uBrightness; varying vec3 vN; varying vec3 vV;\nvoid main() { float mu = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0); gl_FragColor = vec4(uColor * uBrightness * (1.0 - 0.6 * (1.0 - mu)), 1.0);\n#include <colorspace_fragment>\n}',
  });
  const SUN_SURFACE_BRIGHTNESS = 18; // x exposure: blinding far away (stars fade), ~1 near the Sun
  const SUN_WARM = new THREE.Color(1, 0.93, 0.8);
  // LOT 101: the page's SDO image on the disc during the approach: a camera-facing square at the Sun, drawn over it
  // (additive: the image's black adds nothing), sized so its disc is the projected sphere's. The same pixels as the page's
  // drawing (drawImagery, without grid and labels), cut around the disc.
  const billboardGeometry = new THREE.PlaneGeometry(2, 2);
  let billboard = null;
  let approach = null; // { meanLinear: THREE.Color, fieldRatio }
  const sunBall = new THREE.Mesh(sunGeometry, sunMaterial);
  sunBall.name = 'flight-sun';
  sunBall.position.copy(sunDir).multiplyScalar(eph.sunDistance);
  const glowTexture = sunGlowTexture();
  const glowMaterial = new THREE.SpriteMaterial({ map: glowTexture, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  const glow = new THREE.Sprite(glowMaterial);
  glow.position.copy(sunBall.position);
  scene.add(sunBall, glow);

  let exposure = 1;
  const skyMatrix = new THREE.Matrix3(); // identity: the scene is EQJ, the catalogue is ICRS/J2000
  const bufferSize = new THREE.Vector2();
  const sceneScale = SKY_MAP_ASSET.exposure.sceneScale;
  const texelSolidAngle = equatorialTexelSolidAngle(SKY_MAP_ASSET.background.width, SKY_MAP_ASSET.background.height);
  const sky = createSkyLayer({
    THREE, scene, name: 'flight-sky', skyMatrix,
    background: { uniforms: { uScale: { value: sceneScale } } },
    stars: { uniforms: { uFluxToPixels: { value: 0 }, uSigma: { value: STAR_PSF_SIGMA_PX } } },
    onBeforeStars: (r, cam) => {
      r.getDrawingBufferSize(bufferSize);
      sky.starMaterial.uniforms.uSigma.value = STAR_PSF_SIGMA_PX * r.getPixelRatio();
      // LOT 100b: the exposure adapts to the Sun in the frame: the stars fade with it (interpretive).
      sky.starMaterial.uniforms.uFluxToPixels.value = exposure * (sceneScale * texelSolidAngle) / screenPixelSolidAngle(cam.fov, bufferSize.y);
    },
  });

  const parts = { earth: 'loading', moon: 'loading', stars: 'loading' };
  const publish = () => {
    Object.entries(parts).forEach(([key, value]) => { root.dataset[`flight${key[0].toUpperCase()}${key.slice(1)}`] = value; });
    root.dataset.flightEarthReady = String(Object.values(parts).every((value) => value !== 'loading'));
  };

  // ---- Timeline (LOT 100b). clock: ms of the path played (holds excluded); see flight-path.js for the moments.
  const hold = flightHold(search);
  let clock = 0;
  let last = 0;
  let raf = 0;
  let plan = null;
  let planKey = '';
  let travel = null; // fixed when the crossing starts
  let target = null; // the page's disc, once the final frame is drawn (viewport px)
  let targetAt = null; // clock when it became known (after the crossing started: a correction)
  let finalFailed = false;
  let finalWrap = null;
  let pageBackground = null;
  let sunChannel = null; // LOT 102: the page's instrument ('SDO AIA 171 Å') and the image's observation time
  let sunObservedAt = null;
  let hudCornerName = null; // the corner of the provenance box, kept while clear of the arriving disc
  let hudKey = ''; // the rows last drawn
  // LOT 103b: a narrow screen (another font, wider digits): level 1 = a smaller size once a row breaks; level 2 = also the
  // STYLISATION tag alone (no detail) where it shares a row, once more than 2 lines remain. Never back: no flicker.
  let hudLevel = 0;
  // LOT 103: the short version waits (hidden, clock held) for the page's disc, then plays the last approach onto it.
  let waiting = short;
  if (short) clock = FLIGHT_SHORT.fromMs;
  let skipped = false;
  let finalController = null; // the final frame being made (a skip or a failure aborts it)
  // LOT 103: the cost of a frame (render + HUD) and of the HUD alone, ms (evidence: dataset flightPerf).
  const perf = { frames: 0, renderSum: 0, renderMax: 0, hudSum: 0, hudMax: 0 };
  let textOut = false;
  let finished = false;
  let finish = null;
  const arrived = new Promise((resolve) => { finish = resolve; });
  const startedAt = performance.now();
  // LOT 103b: the watchdog's references (performance.now() ms): from the click; moved to the tab's return and to the
  // short version's start (nothing is drawn before).
  let watchSince = Number.isFinite(clickedAt) ? clickedAt : startedAt;
  let firstFrameAt = null;
  let lastFrameAt = null;
  let watchdog = 0;
  const size = () => ({ width: root.clientWidth || window.innerWidth, height: root.clientHeight || window.innerHeight });

  function currentPlan(width, height) {
    const fovDeg = height > width ? EARTH_FRAME_FOV.portrait : EARTH_FRAME_FOV.landscape;
    const key = `${width}x${height}`;
    if (key !== planKey) {
      planKey = key;
      plan = flightPlan({ sunDir: eph.sunDir, sunDistance: eph.sunDistance, sunRadius, moon: eph.moon, moonRadius: MOON_RADIUS_EARTH, north: ey }, { fovDeg, aspect: width / height });
    }
    return plan;
  }

  /** The state of the flight at the current clock: the pose and the share of the page's drawing shown. */
  function state(width, height) {
    const p = currentPlan(width, height);
    if (!travel && clock >= FLIGHT_TIMELINE.approachStart) { // the approach's end is chosen when it starts
      travel = target || guessTarget(width, height);
      root.dataset.flightTravel = target ? 'page' : 'guess';
    }
    let correction = null;
    let fade = 0;
    const fadeMs = FLIGHT_TOTAL_MS - FLIGHT_SETTLE_MS;
    if (travel && clock >= FLIGHT_SETTLE_MS) {
      if (travel === target) fade = (clock - FLIGHT_SETTLE_MS) / fadeMs;
      else if (target) {
        const from = Math.max(FLIGHT_SETTLE_MS, targetAt ?? FLIGHT_SETTLE_MS);
        const k = (clock - from) / FLIGHT_CORRECTION_MS;
        correction = { to: target, k: k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k) };
        fade = (clock - from - FLIGHT_CORRECTION_MS) / fadeMs;
      }
    }
    const pose = flightPose(p, clock, { width, height, travel: travel || guessTarget(width, height), correction });
    return { pose, fade: Math.min(1, Math.max(0, fade)) };
  }

  const scratch = new THREE.Vector3();
  function render() {
    if (disposed || finished || waiting) return;
    const frameStart = performance.now();
    const { width, height } = size();
    renderer.setSize(width, height, false);
    const { pose, fade } = state(width, height);
    camera.aspect = width / height;
    camera.fov = height > width ? EARTH_FRAME_FOV.portrait : EARTH_FRAME_FOV.landscape;
    camera.position.copy(pose.position);
    camera.up.copy(pose.up);
    camera.lookAt(pose.look);
    if (pose.viewOffset.x || pose.viewOffset.y) camera.setViewOffset(width, height, pose.viewOffset.x, pose.viewOffset.y, width, height);
    else camera.clearViewOffset();
    // Near and far from the bodies around the camera (from the Earth's surface to the Sun's).
    const dEarth = pose.position.length() - 1;
    const dMoon = scratch.copy(moonPos).sub(pose.position).length() - MOON_RADIUS_EARTH;
    const dSun = scratch.copy(sunBall.position).sub(pose.position).length();
    camera.near = Math.max(0.05, 0.5 * Math.min(dEarth, dMoon, dSun - sunRadius));
    camera.far = 1.5 * (Math.max(pose.position.length(), dSun) + sunRadius + eph.sunDistance);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(); // the projections below (evidence) need this frame's orientation
    exposure = pose.exposure;
    light.intensity = Math.PI * exposure;
    ambient.intensity = 0.025 * exposure;
    // LOT 101: the disc's look by its projected radius rPx (FLIGHT_SUN_PX): from the blinding warm white to the mean colour
    // of the page's image at its own brightness while it is still a point (tinted in over 300 ms of clock if the image came
    // late), then the image itself (the sphere goes black under it and still hides the stars).
    const rPx = projectedRadius(sunRadius, dSun, height, camera.fov);
    const ramp = (x) => { const u = Math.min(1, Math.max(0, x)); return u * u * (3 - 2 * u); };
    const between = (a, b) => ramp(Math.log(rPx / a) / Math.log(b / a));
    const w = Math.min(1, Math.max(0, Math.log(rPx / FLIGHT_SUN_PX.tintFrom) / Math.log(FLIGHT_SUN_PX.imageFrom / FLIGHT_SUN_PX.tintFrom))); // linear in log r: the gentlest steps
    const tint = approach ? ramp((clock - (targetAt ?? 0)) / 300) : 0;
    const imageShare = approach && billboard ? between(FLIGHT_SUN_PX.imageFrom, FLIGHT_SUN_PX.imageFull) : 0;
    const hue = SUN_WARM.clone();
    if (approach) hue.lerp(approach.disc, w * tint);
    sunMaterial.uniforms.uColor.value.copy(hue);
    sunMaterial.uniforms.uBrightness.value = Math.exp((1 - w) * Math.log(SUN_SURFACE_BRIGHTNESS * exposure)) * (1 - imageShare);
    if (billboard) {
      billboard.visible = imageShare > 0;
      billboard.material.opacity = imageShare;
      billboard.quaternion.copy(camera.quaternion);
      billboard.scale.setScalar(dSun * Math.tan(Math.asin(Math.min(1, sunRadius / dSun))) * approach.fieldRatio);
    }
    root.dataset.flightImage = imageShare.toFixed(3);
    root.dataset.flightSunPx = rPx.toFixed(1);
    const sunOnScreen = scratch.copy(sunBall.position).project(camera);
    const sunX = (sunOnScreen.x + 1) / 2 * width; const sunY = (1 - sunOnScreen.y) / 2 * height;
    root.dataset.flightSunAt = `${sunX.toFixed(1)} ${sunY.toFixed(1)}`;
    // The glow shrinks to the limb as the Sun comes near (interpretive): 18 solar radii far away, ~1.6 at arrival; it
    // goes with the blinding white (w): a bright halo round a disc at the image's brightness would read as a ring, and
    // the page has none.
    const close = Math.min(1, Math.max(0, Math.log(plan.dStart / dSun) / Math.log(plan.dStart / (sunRadius * 4))));
    glow.scale.setScalar(sunRadius * 2 * Math.exp((1 - close) * Math.log(18) + close * Math.log(1.6)));
    glowMaterial.opacity = 1 - w;
    renderer.render(scene, camera);
    lastFrameAt = performance.now();
    if (firstFrameAt === null) { firstFrameAt = lastFrameAt; root.dataset.flightFirstFrameMs = String(Math.round(firstFrameAt - watchSince)); }
    root.dataset.flightSeen = seenBodies(width, height, rPx, glowMaterial.opacity);
    const hudStart = performance.now();
    updateHud(width, height, pose, imageShare, { cx: sunOnScreen.z < 1 ? sunX : NaN, cy: sunY, r: rPx }, fade);
    const hudMs = performance.now() - hudStart;
    if (finalWrap) finalWrap.style.opacity = String(fade);
    Object.assign(root.dataset, { flightMoment: pose.moment, flightT: String(Math.round(clock)) });
    if (!textOut && !reduced && clock >= FLIGHT_TEXT_OUT_MS) textGoes();
    const frameMs = performance.now() - frameStart;
    perf.frames += 1; perf.renderSum += frameMs; perf.hudSum += hudMs;
    perf.renderMax = Math.max(perf.renderMax, frameMs); perf.hudMax = Math.max(perf.hudMax, hudMs);
    if (perf.frames % 10 === 0) publishPerf();
    if (fade >= 1) end(true);
  }
  function publishPerf() {
    root.dataset.flightPerf = JSON.stringify({ frames: perf.frames, renderAvg: +(perf.renderSum / Math.max(1, perf.frames)).toFixed(3), renderMax: +perf.renderMax.toFixed(2), hudAvg: +(perf.hudSum / Math.max(1, perf.frames)).toFixed(3), hudMax: +perf.hudMax.toFixed(2) });
  }
  function textGoes() {
    if (textOut) return;
    textOut = true;
    root.dataset.flightTextOut = String(Math.round(clock));
    onTextOut();
  }

  // ---- LOT 102 (FLY-04), LOT 103 (FLY-05): the HUD at the current clock: short tags in the page's style, one row of figures.
  const tagCss = (kind) => `display:inline-block;margin-right:5px;padding:0 4px;font-size:${hudLevel ? 9 : 9.5}px;line-height:14px;letter-spacing:0.08em;text-transform:uppercase;color:${HUD_TAG_STYLE[kind].color};border:${HUD_TAG_STYLE[kind].border};`;
  function drawRows(rows, compact) {
    hudBox.replaceChildren(...rows.map((row) => {
      const line = document.createElement('div');
      line.className = 'sun-flight-hud-row';
      line.style.cssText = `display:flex;flex-wrap:wrap;align-items:center;column-gap:${compact ? 7 : 10}px;`;
      line.append(...row.map((chip) => {
        const item = document.createElement('span');
        item.style.cssText = 'white-space:nowrap;';
        const tag = document.createElement('span');
        tag.className = 'sun-flight-tag';
        tag.dataset.kind = chip.kind;
        tag.textContent = chip.kind;
        tag.style.cssText = tagCss(chip.kind);
        item.append(tag, hudLevel >= 2 && chip.kind === 'stylisation' && row.length > 1 ? '' : chip.text);
        return item;
      }));
      return line;
    }));
  }
  const planetAt = new THREE.Vector3();
  function updateHud(width, height, pose, imageShare, sunDisc, fade) {
    const { stage, rows } = hudRows(clock, {
      imageShare, channel: sunChannel, observedAt: sunObservedAt, compact: width < HUD_COMPACT_MAX_WIDTH,
      cameraSunKm: pose.sunDistance * EARTH_RADIUS_KM, cameraEarthKm: pose.position.length() * EARTH_RADIUS_KM,
    });
    const text = hudRowsText(rows);
    const compact = width < HUD_COMPACT_MAX_WIDTH;
    if (text !== hudKey) { hudKey = text; drawRows(rows, compact); }
    // LOT 103b: rendered lines (a row is one line ~16 px high; a broken one twice that). More lines than rows: level 1;
    // still more than 2: level 2 (see hudLevel). The measured lines are the evidence.
    const countLines = () => [...hudBox.children].reduce((sum, line) => sum + Math.max(1, Math.round(line.offsetHeight / 16)), 0);
    let lines = countLines();
    if (hudLevel === 0 && lines > rows.length) { hudLevel = 1; hudBox.style.fontSize = '10px'; drawRows(rows, compact); lines = countLines(); }
    if (hudLevel === 1 && lines > 2) { hudLevel = 2; drawRows(rows, compact); lines = countLines(); }
    const rootRect = root.getBoundingClientRect();
    const skipRect = skipButton.getBoundingClientRect();
    const skipBox = { left: skipRect.left - rootRect.left - 8, top: skipRect.top - rootRect.top - 8, right: skipRect.right - rootRect.left + 8, bottom: skipRect.bottom - rootRect.top + 8 };
    // The corner: clear of where the disc arrives (the page's, else the guess) and of Skip; it stays put while it is clear.
    const placed = hudCorner({ w: hudBox.offsetWidth, h: hudBox.offsetHeight }, { width, height }, target || travel || guessTarget(width, height), { prefer: hudCornerName, obstacles: [skipBox] });
    hudCornerName = placed.corner;
    const [vertical, horizontal] = placed.corner.split('-');
    Object.assign(hudBox.style, { top: vertical === 'top' ? '12px' : 'auto', bottom: vertical === 'bottom' ? '12px' : 'auto', left: horizontal === 'left' ? '12px' : 'auto', right: horizontal === 'right' ? '12px' : 'auto' });
    // Evidence: the box against the disc of THIS frame (not only the arrival one).
    const boxRect = hudBox.getBoundingClientRect();
    const rect = { left: boxRect.left - rootRect.left, top: boxRect.top - rootRect.top, right: boxRect.right - rootRect.left, bottom: boxRect.bottom - rootRect.top };
    const overSun = Number.isFinite(sunDisc.cx) && rectMeetsCircle(rect, sunDisc);
    Object.assign(root.dataset, {
      flightHud: stage, flightHudCorner: placed.corner, flightHudOverSun: String(overSun),
      flightHudRect: [rect.left, rect.top, rect.right, rect.bottom].map((v) => v.toFixed(1)).join(' '),
      flightHudText: text, flightHudRows: String(rows.length),
      flightHudLines: String(lines), flightHudLevel: String(hudLevel),
    });
    // The planets within HUD_PLANET_MAX_DEG of the direction of travel, during the approach, not on or behind the disc.
    const shown = new Map();
    if (clock >= FLIGHT_TIMELINE.approachStart && fade < 1) {
      for (const ahead of planetsAhead(plan, pose.position, planets)) {
        if (ahead.hiddenBySun) continue;
        // Its direction, brought inside the frustum (the outer planets lie far beyond the far plane): the same screen point.
        const p = planetAt.copy(planets.find((item) => item.name === ahead.name).position).sub(camera.position)
          .setLength(Math.min(ahead.distance, camera.far * 0.5)).add(camera.position).project(camera);
        const x = (p.x + 1) / 2 * width; const y = (1 - p.y) / 2 * height;
        if (p.z >= 1 || x < 0 || x > width || y < 0 || y > height) continue;
        if (Number.isFinite(sunDisc.cx) && Math.hypot(x - sunDisc.cx, y - sunDisc.cy) < sunDisc.r * HUD_PLANET_CLEAR_RADII + 4) continue;
        if (x > rect.left - 8 && x < rect.right + 8 && y > rect.top - 12 && y < rect.bottom + 12) continue; // never under the box
        shown.set(ahead.name, { x, y, angleDeg: ahead.angleDeg });
      }
    }
    for (const [name, mark] of planetMarks) if (!shown.has(name)) { mark.remove(); planetMarks.delete(name); }
    for (const [name, at] of shown) {
      let mark = planetMarks.get(name);
      if (!mark) {
        mark = document.createElement('div');
        mark.className = 'sun-flight-planet';
        mark.dataset.planet = name;
        mark.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;';
        const dot = document.createElement('span');
        dot.style.cssText = 'position:absolute;left:-2.5px;top:-2.5px;width:5px;height:5px;border-radius:50%;background:#f4f7fb;box-shadow:0 0 0 1px rgba(3,6,13,0.9);';
        const label = document.createElement('span');
        label.textContent = `${name} · computed`;
        label.style.cssText = 'position:absolute;left:7px;top:-9px;white-space:nowrap;padding:1px 5px;border-radius:3px;background:rgba(3,6,13,0.86);color:#e3eef6;font:500 11px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;';
        mark.append(dot, label);
        planetLayer.append(mark);
        planetMarks.set(name, mark);
      }
      mark.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
      // The label away from the Sun, on the screen, never over the disc nor the provenance box (planetLabelPlacement).
      const label = mark.lastChild;
      const placed = planetLabelPlacement(at, { w: label.offsetWidth, h: label.offsetHeight }, { width, height }, sunDisc, [rect]);
      Object.assign(label.style, { left: `${placed.left.toFixed(1)}px`, top: `${placed.top.toFixed(1)}px` });
      // No clear place for its name: no marker in this frame (an unnamed dot would say nothing).
      mark.style.visibility = placed.clear ? 'visible' : 'hidden';
      mark.dataset.labelSide = placed.clear ? placed.side : 'none';
      if (!placed.clear) shown.delete(name);
    }
    planetLayer.style.opacity = String(1 - fade);
    root.dataset.flightPlanets = [...shown].map(([name, at]) => `${name}:${at.angleDeg.toFixed(2)}:${at.x.toFixed(0)},${at.y.toFixed(0)}`).join(' ');
  }

  /** Evidence (LOT 101): the bodies in the frame (projected radius >= 0.75 px; the Sun with its glow while it shows). */
  const seenAt = new THREE.Vector3();
  function seenBodies(width, height, sunPx, glowShare) {
    const fovRad = camera.fov * Math.PI / 360;
    const inFrame = (centre, radius, minPx, extraPx = 0) => {
      const d = centre.distanceTo(camera.position);
      const r = Math.tan(Math.asin(Math.min(1, radius / d))) * (height / 2) / Math.tan(fovRad) + extraPx;
      const p = seenAt.copy(centre).project(camera);
      const x = (p.x + 1) / 2 * width; const y = (1 - p.y) / 2 * height;
      return p.z < 1 && r >= minPx && x > -r && x < width + r && y > -r && y < height + r;
    };
    return [
      inFrame(seenAt.set(0, 0, 0).clone(), 1, 0.75) ? 'earth' : '',
      inFrame(moonPos, MOON_RADIUS_EARTH, 0.75) ? 'moon' : '',
      inFrame(sunBall.position, sunRadius, 0, glowShare > 0.05 ? Math.max(sunPx * 5, 4) : 0) ? 'sun' : '',
    ].filter(Boolean).join(' ');
  }

  function end(shownFinal) {
    if (finished) return;
    finished = true;
    window.clearInterval(watchdog);
    window.cancelAnimationFrame(raf);
    raf = 0;
    skipButton.hidden = true;
    publishPerf();
    root.dataset.flightPhase = shownFinal ? 'final' : 'final-skipped';
    root.dataset.flightArrivedMs = String(Math.round(performance.now() - startedAt));
    if (shownFinal) {
      if (finalWrap && pageBackground) Object.assign(finalWrap.style, { backgroundColor: pageBackground.color, backgroundImage: pageBackground.image });
      glCanvas.style.visibility = 'hidden';
    }
    if (shownFinal && clock >= FLIGHT_SETTLE_MS) { // evidence: where the flight put the Sun (not after reduced motion)
      const sunAt = sunBall.position.clone().project(camera);
      const { width, height } = size();
      root.dataset.flightSun = JSON.stringify({ cx: +((sunAt.x + 1) / 2 * width).toFixed(2), cy: +((1 - sunAt.y) / 2 * height).toFixed(2), r: +projectedSunRadius(height).toFixed(2) });
    }
    finish();
  }
  /**
   * LOT 103: a failure (WebGL lost, an error, the page's image not there in time): the flight goes at once and the golden
   * transition (the overlay, its text if still there) carries the handover.
   */
  function fail(reason, error = null) {
    if (finished || disposed) return;
    finalFailed = true;
    root.dataset.flightFailed = reason;
    root.dataset.flightFinalReason = reason;
    root.style.visibility = 'hidden';
    finalController?.abort(new DOMException(`flight ${reason}`, 'AbortError'));
    if (error) console.warn(`[Sun flight] ${reason}: golden transition.`, error);
    else console.info(`[Sun flight] ${reason}: golden transition.`);
    end(false);
  }
  /**
   * LOT 103: Skip (button, Esc, tap): straight to the handover. The page's drawing if it is ready (the flight's final
   * frame, no motion), else the golden transition; the ENTERING text goes either way.
   */
  function skip(how) {
    if (finished || disposed || skipped) return;
    skipped = true;
    root.dataset.flightSkipped = how;
    root.dataset.flightSkippedAt = String(Math.round(performance.now() - startedAt));
    skipButton.hidden = true;
    hud.style.visibility = 'hidden'; // the HUD of the skipped moment never stays over the page's drawing
    if (!reduced) textGoes();
    onSkip(); // LOT 103b: the ENTERING text at once (no 350 ms fade over the drawing)
    if (finalWrap && target) {
      waiting = false;
      finalWrap.style.opacity = '1';
      end(true);
      return;
    }
    root.style.visibility = 'hidden';
    finalController?.abort(new DOMException('flight skipped', 'AbortError'));
    end(false);
  }
  /** Renders, a throw handing over to the golden transition (an error never leaves a frozen frame on the screen). */
  function safeRender() {
    try { render(); } catch (error) { fail('error', error); }
  }
  function projectedSunRadius(height) {
    const d = sunBall.position.distanceTo(camera.position);
    return Math.tan(Math.asin(sunRadius / d)) * (height / 2) / Math.tan(camera.fov * Math.PI / 360);
  }

  /** Advances the clock (real time, or one step per 'lumi:flight-step' in step mode), stopping at the holds. */
  function advance(ms) {
    if (waiting) return; // the short version: held until the page's disc is known
    let next = clock + ms * (short ? FLIGHT_SHORT_RATE : 1);
    if (!short && hold.includes('earth') && !released.has('earth') && next >= FLIGHT_TIMELINE.earthMs - 1) { next = Math.min(next, FLIGHT_TIMELINE.earthMs - 1); holdAt('earth'); }
    if (reduced) next = 0; // reduced motion: the Earth frame, then the page's drawing at once (FLY-01)
    // Waiting for the page's disc: the crossing settles on the guess, the clock waits there.
    if (travel && travel !== target && !target && !finalFailed) next = Math.min(next, FLIGHT_SETTLE_MS);
    clock = Math.max(clock, next);
  }
  function loop(now) {
    raf = 0;
    if (disposed || finished) return;
    if (last) advance(Math.min(100, now - last)); // a long frame (a hidden tab) does not jump the path
    last = now;
    safeRender();
    if (!finished) raf = window.requestAnimationFrame(loop);
  }
  const onStep = () => { if (!disposed && !finished) { advance(stepMs); safeRender(); } };
  const released = new Set();
  function holdAt(phase) {
    if (root.dataset.flightHeld === phase) return;
    root.dataset.flightHeld = phase;
    const done = () => { window.removeEventListener('lumi:flight-release', done); releaseListener = null; delete root.dataset.flightHeld; released.add(phase); };
    releaseListener = done;
    window.addEventListener('lumi:flight-release', done);
  }

  const onResize = () => safeRender();
  window.addEventListener('resize', onResize, { signal });
  if (stepMs) window.addEventListener('lumi:flight-step', onStep, { signal });
  // LOT 103: Skip by the button, by Esc (captured: nothing else of the page acts on it while the flight runs), by a tap.
  skipButton.addEventListener('click', (event) => { event.stopPropagation(); skip('button'); }, { signal });
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || finished || disposed) return;
    event.stopPropagation(); event.preventDefault();
    skip('escape');
  }, { signal, capture: true });
  host.addEventListener('pointerdown', (event) => { if (event.target !== skipButton) skip('tap'); }, { signal });
  glCanvas.addEventListener('webglcontextlost', (event) => { event.preventDefault(); fail('webgl-lost'); }, { signal });

  // The short version never shows the Earth and the Moon: their maps are not asked for.
  if (short) { parts.earth = 'not-needed'; parts.moon = 'not-needed'; } else loadAtlasEarthMap(signal).then((map) => {
    if (disposed) return;
    const texture = new THREE.CanvasTexture(map);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    earthMaterial.map = texture; earthMaterial.color.set(0xffffff); earthMaterial.needsUpdate = true;
    parts.earth = 'ready';
  }).catch((error) => { if (!disposed) { parts.earth = 'fallback'; console.warn('[Sun flight] Atlas Earth texture unavailable: plain globe (fallback).', error); } })
    .finally(() => { if (!disposed) { publish(); safeRender(); } });

  if (!short) loadImage(new URL(MOON_COLOR_ASSET.file, document.baseURI).href, { signal, timeout: 20_000 }).then((image) => {
    if (disposed) return;
    const texture = new THREE.Texture(image);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    moonMaterial.map = texture; moonMaterial.color.set(0xffffff); moonMaterial.needsUpdate = true;
    parts.moon = 'ready';
  }).catch((error) => { if (!disposed) { parts.moon = 'fallback'; console.warn('[Sun flight] Moon map unavailable: grey Moon (fallback).', error); } })
    .finally(() => { if (!disposed) { publish(); safeRender(); } });

  loadSkyLayer({
    layer: sky, mapAsset: SKY_MAP_ASSET, starsAsset: SKY_STARS_ASSET, zeroPoint: SKY_MAP_ASSET.calibration.zeroPoint,
    baseURI: document.baseURI, signal, isDisposed: () => disposed,
    zstd: () => Promise.reject(new Error('Milky Way map not used by the flight')), // point stars only
  }).then((loaded) => { if (!disposed) parts.stars = loaded.stars ? `ready:${loaded.starCount}` : 'unavailable'; })
    .catch((error) => { if (!disposed) { parts.stars = 'unavailable'; console.warn('[Sun flight] Stars unavailable.', error); } })
    .finally(() => { if (!disposed) { publish(); safeRender(); } });

  host.prepend(root); // after the renderer: without WebGL nothing is left in the overlay
  publish();
  safeRender();
  if (!stepMs) raf = window.requestAnimationFrame(loop);
  // LOT 103b: the watchdog (not in step mode: frames come only with the steps there).
  function watch() {
    if (finished || disposed) return;
    const verdict = watchdogVerdict({ now: performance.now(), since: watchSince, firstFrameAt, lastFrameAt, visible: document.visibilityState === 'visible', paused: waiting });
    if (verdict) fail(`watchdog-${verdict}`);
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') watchSince = performance.now(); }, { signal });
  if (!stepMs) {
    watchdog = window.setInterval(watch, FLIGHT_WATCHDOG.checkMs);
    signal.addEventListener('abort', () => window.clearInterval(watchdog), { once: true });
    watch(); // the module may come later than the limit after the click
  }
  // LOT 103: the page's image must be on the flight within FLIGHT_IMAGE_DEADLINE_MS of the start (also when the page
  // never reaches showFinal): else the golden transition.
  const deadline = window.setTimeout(() => { if (!target) fail('image-timeout'); }, FLIGHT_IMAGE_DEADLINE_MS);
  signal.addEventListener('abort', () => window.clearTimeout(deadline), { once: true });

  function waitRelease(phase) {
    if (!hold.includes(phase) || disposed) return Promise.resolve();
    root.dataset.flightHeld = phase;
    return new Promise((resolve) => {
      const done = () => { window.removeEventListener('lumi:flight-release', done); releaseListener = null; delete root.dataset.flightHeld; resolve(); };
      releaseListener = done;
      window.addEventListener('lumi:flight-release', done);
      signal.addEventListener('abort', done, { once: true });
    });
  }

  // ---- Final frame
  /** Resolves when the page shows its first image or its geometry (or the signal ends the wait). */
  function settledStage(stage, finalSignal) {
    const settled = () => ['image', 'geometry'].includes(stage.dataset.shown);
    if (settled() || finalSignal.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      const observer = new stage.ownerDocument.defaultView.MutationObserver(() => { if (settled()) done(); });
      const done = () => { observer.disconnect(); finalSignal.removeEventListener('abort', done); resolve(); };
      observer.observe(stage, { attributes: true, attributeFilter: ['data-shown'] });
      finalSignal.addEventListener('abort', done, { once: true });
    });
  }

  /**
   * LOT 101: the image alone (drawImagery without grid and labels, same place and size as the final canvas, so the same
   * pixels), cut to a square around the disc out to APPROACH_FIELD_RADII; and the mean colour of its disc (linear).
   */
  function approachTexture(finalCanvas, wrap, options) {
    const drawn = document.createElement('canvas');
    drawn.style.cssText = finalCanvas.style.cssText;
    drawn.style.visibility = 'hidden';
    wrap.append(drawn);
    drawImagery(drawn, { ...options, showGrid: false, labels: false });
    const scale = drawn.width / Math.max(1, drawn.clientWidth);
    drawn.remove();
    const cx = Number(drawn.dataset.discCx) * scale; const cy = Number(drawn.dataset.discCy) * scale; const r = Number(drawn.dataset.discR) * scale;
    const half = Math.min(2048, Math.ceil(r * APPROACH_FIELD_RADII));
    const out = createCanvas(2 * half);
    const ctx = out.getContext('2d', { willReadFrequently: true });
    const sx = Math.max(0, cx - half); const sy = Math.max(0, cy - half);
    const ex = Math.min(drawn.width, cx + half); const ey = Math.min(drawn.height, cy + half);
    if (ex > sx && ey > sy) ctx.drawImage(drawn, sx, sy, ex - sx, ey - sy, sx - (cx - half), sy - (cy - half), ex - sx, ey - sy);
    drawn.width = 0; drawn.height = 0;
    // Mean of the disc, in linear light (the sphere's colour must have the image's brightness when the image takes over).
    const data = ctx.getImageData(0, 0, 2 * half, 2 * half).data;
    const lin = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const sum = [0, 0, 0]; let count = 0;
    const step = Math.max(1, Math.floor(r / 120));
    for (let y = -r * 0.95; y <= r * 0.95; y += step) {
      for (let x = -r * 0.95; x <= r * 0.95; x += step) {
        if (x * x + y * y > r * r * 0.9025) continue;
        const i = (Math.round(half + y) * 2 * half + Math.round(half + x)) * 4;
        sum[0] += lin(data[i]); sum[1] += lin(data[i + 1]); sum[2] += lin(data[i + 2]); count += 1;
      }
    }
    // /0.8: the sphere's limb darkening (mean 1 - 0.6/3 of its centre)
    const disc = new THREE.Color(sum[0] / count / 0.8, sum[1] / count / 0.8, sum[2] / count / 0.8);
    return { canvas: out, fieldRatio: half / r, disc };
  }

  async function buildFinal(frameElement, finalSignal) {
    const doc = frameElement.contentDocument;
    const stage = doc?.getElementById('sunStage');
    if (!stage) return { ok: false, reason: 'no-stage' };
    await settledStage(stage, finalSignal); // the curtain may have stopped waiting (firstViewMaxMs): the flight waits on
    if (stage.dataset.shown !== 'image') return { ok: false, reason: `page-shows-${stage.dataset.shown || 'nothing'}` };
    const imageId = stage.dataset.imageId;
    const tileScale = Number(stage.dataset.tileScale);
    if (!imageId || !Number.isFinite(tileScale)) return { ok: false, reason: 'no-image-id' };
    const [zoom, cx, cy] = String(stage.dataset.view || '1 0 0').split(' ').map(Number);
    const view = { zoom: Number.isFinite(zoom) ? zoom : 1, centre: { x: cx || 0, y: cy || 0 } };
    const rotateP = doc.querySelector('input[name="sunOrientation"]:checked')?.value !== 'solar';
    const showGrid = doc.getElementById('sunGrid')?.checked ?? true;
    const frameRect = frameElement.getBoundingClientRect();
    const stageRect = stage.getBoundingClientRect();
    const local = (node) => {
      const r = node?.getBoundingClientRect();
      if (!r) return null;
      const dx = stageRect.left; const dy = stageRect.top;
      return { left: r.left - dx, right: r.right - dx, top: r.top - dy, bottom: r.bottom - dy, width: r.width, height: r.height };
    };
    const layoutOptions = { panelRect: local(doc.getElementById('sunPanel')), headerRect: local(doc.querySelector('.sun-header')), footerRect: local(doc.querySelector('.sun-provenance')) };

    client = createHelioviewerClient({ base: sunProxyBase(window.location) });
    const head = await client.imageHeader(imageId, { signal: finalSignal });
    if (!head.data) return { ok: false, reason: head.proxyError || 'no-header' };
    const image = imageRecordFromHeader(imageId, head.data);
    const frame = imageFrameFromHeader(image, head.data);
    if (!frame.ok) return { ok: false, reason: frame.reason };
    const pAngleDeg = solarDiscGeometry(A, new Date(frame.observedAt)).pAngleDeg;

    const wrap = document.createElement('div');
    const pageStyle = doc.defaultView.getComputedStyle(doc.body);
    wrap.style.cssText = 'position:absolute;inset:0;opacity:0;'; // laid out (the tiles are chosen from its size); faded in at arrival
    // The page's background only once the flight has arrived: under a translucent wrap an opaque background blacks out
    // the WebGL canvas in Chromium (seen in LOT 100b at 9 % opacity), so the crossfade has none.
    pageBackground = { color: pageStyle.backgroundColor, image: pageStyle.backgroundImage };
    const canvas = document.createElement('canvas');
    canvas.className = 'sun-flight-final';
    const left = frameRect.left + frameElement.clientLeft + stageRect.left;
    const top = frameRect.top + frameElement.clientTop + stageRect.top;
    canvas.style.cssText = `position:absolute;left:${left}px;top:${top}px;width:${stage.clientWidth}px;height:${stage.clientHeight}px;display:block;`;
    canvas.style.backgroundColor = doc.defaultView.getComputedStyle(stage).backgroundColor; // the stage's own black
    wrap.append(canvas);
    root.append(wrap);

    const t = imageryTransform(canvas, { view, layoutOptions, pAngleDeg, rotateP }).t;
    const wanted = tilesForRect(t.frameRect(0, 0, canvas.clientWidth, canvas.clientHeight), tileScale);
    const tiles = new Map();
    await Promise.all(wanted.map(async ({ x, y }) => {
      const result = await client.tile(imageId, x, y, tileScale, { signal: finalSignal });
      const bitmap = await createImageBitmap(result.blob);
      if (disposed || finalSignal.aborted) { bitmap.close?.(); return; }
      bitmaps.push(bitmap);
      tiles.set(`${imageId}:${tileScale}:${x}:${y}`, { imageId, scale: tileScale, x, y, bitmap, state: result.state });
    }));
    if (disposed || finalSignal.aborted) return { ok: false, reason: 'aborted' };
    drawImagery(canvas, { view, layoutOptions, frame, tiles, image, showGrid, pAngleDeg, rotateP });
    const approachImage = approachTexture(canvas, wrap, { view, layoutOptions, frame, tiles, image, pAngleDeg, rotateP });
    Object.assign(canvas.dataset, { imageId, tileScale: String(tileScale), pAngleDeg: pAngleDeg.toFixed(3), tiles: String(tiles.size), observedAt: frame.observedAt });
    const rootRect = root.getBoundingClientRect();
    return {
      ok: true, wrap, approach: approachImage, channel: channelLabel(stage.dataset.instrument), observedAt: frame.observedAt,
      target: { cx: left - rootRect.left + Number(canvas.dataset.discCx), cy: top - rootRect.top + Number(canvas.dataset.discCy), r: Number(canvas.dataset.discR) },
    };
  }

  return Object.freeze({
    root,
    /** The page has its first view: its drawing is made (hidden), the flight arrives on it. Never throws; bounded in time. */
    async showFinal(frameElement) {
      if (disposed) return;
      if (!finished) { // a skip or a failure before: nothing more to make
        const made = new AbortController();
        finalController = made;
        const abort = () => made.abort();
        signal.addEventListener('abort', abort, { once: true });
        // LOT 103: the image within FLIGHT_IMAGE_DEADLINE_MS of the flight's start (was 4 s from this call).
        const left = Math.max(0, FLIGHT_IMAGE_DEADLINE_MS - (performance.now() - startedAt));
        const timer = window.setTimeout(() => made.abort(new DOMException('flight final frame timeout', 'TimeoutError')), left);
        let outcome;
        try {
          outcome = frameElement ? await buildFinal(frameElement, made.signal) : { ok: false, reason: 'no-frame' };
        } catch (error) {
          outcome = { ok: false, reason: made.signal.aborted ? 'timeout-or-aborted' : (error?.message || String(error)) };
        } finally {
          window.clearTimeout(timer);
          signal.removeEventListener('abort', abort);
          if (finalController === made) finalController = null;
        }
        if (disposed) return;
        if (finished) { if (outcome.ok) outcome.wrap.remove(); } // skipped or failed meanwhile
        else if (outcome.ok) {
          finalWrap = outcome.wrap;
          target = outcome.target;
          sunChannel = outcome.channel;
          sunObservedAt = outcome.observedAt;
          root.dataset.flightChannel = sunChannel || '';
          if (outcome.approach) {
            const texture = new THREE.CanvasTexture(outcome.approach.canvas);
            texture.colorSpace = THREE.SRGBColorSpace;
            const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, toneMapped: false });
            billboard = new THREE.Mesh(billboardGeometry, material);
            billboard.name = 'flight-sun-image';
            billboard.renderOrder = 10;
            billboard.visible = false;
            billboard.position.copy(sunBall.position);
            scene.add(billboard);
            approach = { disc: outcome.approach.disc, fieldRatio: outcome.approach.fieldRatio };
            root.dataset.flightImageMean = outcome.approach.disc.toArray().map((v) => v.toFixed(4)).join(' ');
          }
          targetAt = clock;
          root.dataset.flightTarget = JSON.stringify({ cx: +target.cx.toFixed(2), cy: +target.cy.toFixed(2), r: +target.r.toFixed(2) });
          if (waiting) { // the short version: now the last approach, onto the page's disc
            waiting = false;
            watchSince = performance.now(); // LOT 103b: the first frame of the short version is due from now
            root.style.visibility = '';
            root.dataset.flightShortStartMs = String(Math.round(performance.now() - startedAt));
          }
          if (reduced) { // not reached from the Atlas (LOT 103: no flight with reduced motion); kept for direct callers
            // after render(), which sets the wrap's opacity from the clock (0 here)
            safeRender(); finalWrap.style.opacity = '1'; end(true);
          }
        } else fail(`final-${outcome.reason}`);
      }
      if (stepMs || reduced) safeRender();
      await arrived;
      await waitRelease('end');
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      controller.abort(new DOMException('Sun flight disposed', 'AbortError'));
      window.cancelAnimationFrame(raf);
      releaseListener?.();
      finish();
      client?.dispose();
      bitmaps.splice(0).forEach((bitmap) => bitmap.close?.());
      sky.dispose();
      earthMaterial.map?.dispose(); moonMaterial.map?.dispose(); glowTexture.dispose();
      [earthGeometry, moonGeometry, sunGeometry, billboardGeometry].forEach((g) => g.dispose());
      if (billboard) { billboard.material.map?.dispose(); billboard.material.dispose(); }
      [earthMaterial, moonMaterial, sunMaterial, glowMaterial].forEach((m) => m.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
      root.remove();
    },
  });
}
