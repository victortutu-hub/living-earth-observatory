// LOT 99 (FLY-01): the flight towards the Sun, static scene only (no motion yet). Loaded by portal-transition.js only
// for the Living Sun target and only with ?flight=1; without the flag nothing here is imported.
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
import { createHelioviewerClient, sunProxyBase, tilesForRect } from '../sun/helioviewer-client.js';
import { imageFrameFromHeader, imageRecordFromHeader } from '../sun/sun-imagery-geometry.js';
import { solarDiscGeometry } from '../sun/solar-disc-geometry.js';
import { drawImagery, imageryTransform } from '../sun/sun-imagery-draw.js';

export const EARTH_RADIUS_KM = 6378.137;
export const AU_KM = 149_597_870.7;
export const MOON_RADIUS_EARTH = 1737.4 / EARTH_RADIUS_KM;
export const SUN_RADIUS_KM = 696_000;
export const FLIGHT_FINAL_TIMEOUT_MS = 4000;
const GIBS_TILE_PX = 512; // GIBS_TILE_SIZE of src/earth/gibs-tiles.js (not imported here: no src/earth import in the flight)
const SUN_PLACE_DISTANCE = 2000; // Earth radii: the Sun is drawn at this distance with its true angular size

export const FLIGHT_PROVENANCE = Object.freeze({
  earthTexture: 'observed (NASA GIBS Blue Marble NG mosaic, the Atlas texture; not VIIRS)',
  earthOrientation: 'physical-model (Astronomy Engine GAST + J2000 precession/nutation; no polar motion)',
  sunDirection: 'physical-model (Astronomy Engine, aberration-corrected geocentric vector)',
  sunGlow: 'interpretive (glow around the true-size disc)',
  moonPosition: 'physical-model (Astronomy Engine GeoMoon)',
  moonTexture: 'observed (LROC WAC colour, NASA SVS)',
  moonOrientation: 'interpretive (near side turned to the Earth, no libration)',
  stars: 'reported (HYG v4.4 catalogue, J2000)',
  finalFrame: 'observed (SDO via Helioviewer, the image on the Living Sun page)',
});

/** The flag: Living Sun only, ?flight=1 only. */
export function flightEnabled(observatory, search = window.location.search) {
  return observatory?.id === 'living-sun' && new URLSearchParams(search).get('flight') === '1';
}

/** Development evidence: ?flightHold=earth,end keeps each listed frame until the window event 'lumi:flight-release'. */
export function flightHold(search = window.location.search) {
  return String(new URLSearchParams(search).get('flightHold') || '').split(',').filter((value) => value === 'earth' || value === 'end');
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
    moon: { x: moon.x * k, y: moon.y * k, z: moon.z * k },
    earth: earthLocalToEqj(A, time),
  };
}

/**
 * The Earth-frame camera: at `distance` Earth radii, the Sun-Earth-camera angle `phaseDeg` (the share of the visible
 * disc in daylight is (1 + cos phase) / 2: ~67 % at 70), the Earth `earthOffsetDeg` off the axis, the Sun further on the
 * same side (right on a wide screen, up on a tall one): the direction the flight will take. EARTH_FRAME_FOV: vertical
 * field of view (deg) for each.
 */
export const EARTH_FRAME_FOV = Object.freeze({ landscape: 44, portrait: 64 });
export function earthFrameCamera(sunDir, { distance = 4.5, phaseDeg = 70, earthOffsetDeg = 16, portrait = false } = {}) {
  const s = vec(sunDir).normalize();
  const w = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 0, 1), s);
  if (w.lengthSq() < 1e-8) w.set(1, 0, 0);
  w.normalize();
  const phase = phaseDeg * Math.PI / 180;
  const position = s.clone().multiplyScalar(Math.cos(phase)).addScaledVector(w, Math.sin(phase)).multiplyScalar(distance);
  const toEarth = position.clone().negate().normalize();
  const across = s.clone().addScaledVector(toEarth, -s.dot(toEarth)).normalize(); // towards the Sun, across the view
  const o = earthOffsetDeg * Math.PI / 180;
  const forward = toEarth.clone().multiplyScalar(Math.cos(o)).addScaledVector(across, Math.sin(o)).normalize();
  const side = across.clone().addScaledVector(forward, -across.dot(forward)).normalize();
  const up = portrait ? side : new THREE.Vector3().crossVectors(side, forward).normalize();
  return { position, target: position.clone().add(forward), up };
}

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

/**
 * @param {{ host: HTMLElement, date?: Date, A?: object, search?: string }} options host: #loadingScreen
 */
export function createSunFlight({ host, date = new Date(), A = Astronomy, search = window.location.search } = {}) {
  const controller = new AbortController();
  const signal = controller.signal;
  let disposed = false;
  const bitmaps = [];
  let client = null;
  let releaseListener = null;

  const root = document.createElement('div');
  root.className = 'sun-flight';
  root.dataset.flightPhase = 'earth';
  root.setAttribute('aria-hidden', 'true');
  // Under the ENTERING text (negative z inside the overlay's stacking context), over its background.
  root.style.cssText = 'position:absolute;inset:0;z-index:-1;pointer-events:none;overflow:hidden;';
  const glCanvas = document.createElement('canvas');
  glCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;';
  root.append(glCanvas);

  // ---- Earth frame
  const eph = flightEphemeris(A, date);
  root.dataset.sceneTime = date.toISOString();
  const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping; // the observed texture at its own brightness where the Sun is overhead
  renderer.setClearColor(0x02050d, 1);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.01, SUN_PLACE_DISTANCE * 1.5);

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
  scene.add(light, light.target, new THREE.AmbientLight(0x8aa4c8, 0.025));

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

  const sunRadius = SUN_PLACE_DISTANCE * Math.tan(eph.sunAngularRadius);
  const sunGeometry = new THREE.CircleGeometry(sunRadius, 64);
  const sunMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.7, 3.2), toneMapped: true });
  const sunDisc = new THREE.Mesh(sunGeometry, sunMaterial);
  sunDisc.position.copy(sunDir).multiplyScalar(SUN_PLACE_DISTANCE);
  sunDisc.lookAt(0, 0, 0);
  const glowTexture = sunGlowTexture();
  const glowMaterial = new THREE.SpriteMaterial({ map: glowTexture, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  const glow = new THREE.Sprite(glowMaterial);
  glow.position.copy(sunDisc.position);
  glow.scale.setScalar(sunRadius * 18);
  scene.add(sunDisc, glow);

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
      sky.starMaterial.uniforms.uFluxToPixels.value = (sceneScale * texelSolidAngle) / screenPixelSolidAngle(cam.fov, bufferSize.y);
    },
  });

  const parts = { earth: 'loading', moon: 'loading', stars: 'loading' };
  const publish = () => {
    Object.entries(parts).forEach(([key, value]) => { root.dataset[`flight${key[0].toUpperCase()}${key.slice(1)}`] = value; });
    root.dataset.flightEarthReady = String(Object.values(parts).every((value) => value !== 'loading'));
  };

  function render() {
    if (disposed || root.dataset.flightPhase !== 'earth') return;
    const width = root.clientWidth || window.innerWidth;
    const height = root.clientHeight || window.innerHeight;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.fov = height > width ? EARTH_FRAME_FOV.portrait : EARTH_FRAME_FOV.landscape;
    const view = earthFrameCamera(eph.sunDir, { portrait: height > width });
    camera.position.copy(view.position);
    camera.up.copy(view.up);
    camera.lookAt(view.target);
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  }
  const onResize = () => render();
  window.addEventListener('resize', onResize, { signal });

  loadAtlasEarthMap(signal).then((map) => {
    if (disposed) return;
    const texture = new THREE.CanvasTexture(map);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    earthMaterial.map = texture; earthMaterial.color.set(0xffffff); earthMaterial.needsUpdate = true;
    parts.earth = 'ready';
  }).catch((error) => { if (!disposed) { parts.earth = 'fallback'; console.warn('[Sun flight] Atlas Earth texture unavailable: plain globe (fallback).', error); } })
    .finally(() => { if (!disposed) { publish(); render(); } });

  loadImage(new URL(MOON_COLOR_ASSET.file, document.baseURI).href, { signal, timeout: 20_000 }).then((image) => {
    if (disposed) return;
    const texture = new THREE.Texture(image);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    moonMaterial.map = texture; moonMaterial.color.set(0xffffff); moonMaterial.needsUpdate = true;
    parts.moon = 'ready';
  }).catch((error) => { if (!disposed) { parts.moon = 'fallback'; console.warn('[Sun flight] Moon map unavailable: grey Moon (fallback).', error); } })
    .finally(() => { if (!disposed) { publish(); render(); } });

  loadSkyLayer({
    layer: sky, mapAsset: SKY_MAP_ASSET, starsAsset: SKY_STARS_ASSET, zeroPoint: SKY_MAP_ASSET.calibration.zeroPoint,
    baseURI: document.baseURI, signal, isDisposed: () => disposed,
    zstd: () => Promise.reject(new Error('Milky Way map not used by the flight')), // point stars only
  }).then((loaded) => { if (!disposed) parts.stars = loaded.stars ? `ready:${loaded.starCount}` : 'unavailable'; })
    .catch((error) => { if (!disposed) { parts.stars = 'unavailable'; console.warn('[Sun flight] Stars unavailable.', error); } })
    .finally(() => { if (!disposed) { publish(); render(); } });

  host.prepend(root); // after the renderer: without WebGL nothing is left in the overlay
  publish();
  render();

  // ---- holds (development evidence only)
  const hold = flightHold(search);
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
    wrap.style.cssText = 'position:absolute;inset:0;';
    wrap.style.backgroundColor = pageStyle.backgroundColor;
    wrap.style.backgroundImage = pageStyle.backgroundImage;
    const canvas = document.createElement('canvas');
    canvas.className = 'sun-flight-final';
    const left = frameRect.left + frameElement.clientLeft + stageRect.left;
    const top = frameRect.top + frameElement.clientTop + stageRect.top;
    canvas.style.cssText = `position:absolute;left:${left}px;top:${top}px;width:${stage.clientWidth}px;height:${stage.clientHeight}px;display:block;`;
    canvas.style.backgroundColor = doc.defaultView.getComputedStyle(stage).backgroundColor; // the stage's own black
    wrap.append(canvas);
    wrap.style.visibility = 'hidden'; // laid out (the tiles are chosen from its size), not shown before it is drawn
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
    wrap.style.visibility = 'visible';
    Object.assign(canvas.dataset, { imageId, tileScale: String(tileScale), pAngleDeg: pAngleDeg.toFixed(3), tiles: String(tiles.size), observedAt: frame.observedAt });
    return { ok: true };
  }

  return Object.freeze({
    root,
    /** The page has its first view: the final frame (or the reason there is none). Never throws; bounded in time. */
    async showFinal(frameElement) {
      await waitRelease('earth');
      if (disposed) return;
      const finalController = new AbortController();
      const abort = () => finalController.abort();
      signal.addEventListener('abort', abort, { once: true });
      const timer = window.setTimeout(() => finalController.abort(new DOMException('flight final frame timeout', 'TimeoutError')), FLIGHT_FINAL_TIMEOUT_MS);
      let outcome;
      try {
        outcome = frameElement ? await buildFinal(frameElement, finalController.signal) : { ok: false, reason: 'no-frame' };
      } catch (error) {
        outcome = { ok: false, reason: finalController.signal.aborted ? 'timeout-or-aborted' : (error?.message || String(error)) };
      } finally {
        window.clearTimeout(timer);
        signal.removeEventListener('abort', abort);
      }
      if (disposed) return;
      root.dataset.flightPhase = outcome.ok ? 'final' : 'final-skipped';
      if (!outcome.ok) { root.dataset.flightFinalReason = outcome.reason; console.info(`[Sun flight] No final frame: ${outcome.reason}.`); }
      if (outcome.ok) glCanvas.style.visibility = 'hidden';
      await waitRelease('end');
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      controller.abort(new DOMException('Sun flight disposed', 'AbortError'));
      releaseListener?.();
      client?.dispose();
      bitmaps.splice(0).forEach((bitmap) => bitmap.close?.());
      sky.dispose();
      earthMaterial.map?.dispose(); moonMaterial.map?.dispose(); glowTexture.dispose();
      [earthGeometry, moonGeometry, sunGeometry].forEach((g) => g.dispose());
      [earthMaterial, moonMaterial, sunMaterial, glowMaterial].forEach((m) => m.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
      root.remove();
    },
  });
}
