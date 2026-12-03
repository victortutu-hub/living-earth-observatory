// LOT 67: the Moon scene of the tour (dev/ only): real kilometres, the instant of the run, one camera on the score clock.
// Two passes, each with its own depth range, share the camera: the Earth (in Living Earth scene units, with its own
// atmosphere, cloud and night-light materials), then the Moon (km, camera at the origin, so single precision is enough).
// Local assets only (documented exception to the shared request runtime: development assets, not data feeds).
// Owns its renderer, textures, targets and frame loop; dispose() ends them, and a load that ends later mounts nothing.
import * as THREE from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ATMOSPHERE, ATMOSPHERE_GLSL } from '../../../src/earth/atmosphere-physics.js';
import { makeAtmosphereMat, setAtmosphereMode } from '../../../src/earth/atmosphere.js';
import { createCloudFallbackTexture, makeCloudMat } from '../../../src/earth/cloud-shaders.js';
import { makeNightLightsMat } from '../../../src/earth/night-lights.js';
import { BUNDLED_BLUE_MARBLE } from '../../../src/earth/earth-textures.js';
import { EARTH_LOCAL_TEXTURES } from '../../../src/config/earth-local-textures.js';
import { MOON_COLOR_ASSET } from '../../../src/config/moon-color.js';
import { MOON_NORMAL_ASSET } from '../../../src/config/moon-normal.js';
import { createRealSky } from '../../../src/earth/real-sky.js';
import { loadAstronomyEngine } from '../../../src/earth/astronomy-runtime.js';
import { drawnHeight, loadMoonData, smooth } from './moon-data.js';
import { KM_PER_EARTH_UNIT, MOON_RADIUS_KM, moonSite, moonState } from './moon-ephemeris.js';
import { moonPose, MOON_TIMELINE } from './moon-camera.js';
import { earthFragment, EARTH_VERT, MOON_VERT, moonFragment, OUTPUT_FRAG, QUAD_VERT, shadowFragment } from './moon-shaders.js';
import { add, DEG, dot, length, lerp, rotate, scale } from './vec.js';

const ROOT = new URL('../../../', import.meta.url);
const ASSETS = new URL('../assets/moon/', import.meta.url);
const SUN_INTENSITY = 2.55; // the Living Earth sun light (src/earth/earth-app-bootstrap.js)
const SUN_COLOR = 0xffe6c9;
export const EXPOSURE = Object.freeze({ moon: 2.5, earth: 1 }); // one exposure for the whole frame, opened for the low Sun on the Moon
// The values of src/earth/scene-runtime.js (checked by tests); threshold in the values of the Living Earth frame.
export const EARTH_BLOOM = Object.freeze({ strength: 0.24, radius: 0.4, threshold: 0.55 });
export const EARTH_NIGHT_EXPOSURE = 1; // the exposure of Living Earth over the night side; the final pass here has 1.04
const SKY_GAIN = EARTH_NIGHT_EXPOSURE / 1.04;
const SHADOW_SIZE = 4096;
export const MOON_DRAWN_KM = 60000; // farther than this the Moon is out of the frame and not drawn
export const RELEASE = Object.freeze({ fromT: 7.3, everyDraws: 4 }); // LOT 69

const frames = () => new Promise((r) => requestAnimationFrame(r));

function surfaceGeometry({ bbox, cols, rows, height, origin, skirtKm = 0 }) {
  const n = (cols + 1) * (rows + 1); const pos = new Float32Array(n * 3); const ll = new Float32Array(n * 2);
  for (let j = 0, k = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++, k++) {
      const lon = lerp(bbox.west, bbox.east, i / cols); const lat = lerp(bbox.north, bbox.south, j / rows);
      const edge = skirtKm && (i === 0 || j === 0 || i === cols || j === rows) ? skirtKm : 0;
      const r = MOON_RADIUS_KM + height(lon, lat) / 1000 - edge; const c = Math.cos(lat * DEG);
      pos[k * 3] = r * c * Math.cos(lon * DEG) - origin[0]; pos[k * 3 + 1] = r * c * Math.sin(lon * DEG) - origin[1]; pos[k * 3 + 2] = r * Math.sin(lat * DEG) - origin[2];
      ll[k * 2] = lon; ll[k * 2 + 1] = lat;
    }
  }
  const index = new Uint32Array(cols * rows * 6);
  for (let j = 0, k = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++, k += 6) {
      const a = j * (cols + 1) + i; const d = a + cols + 1;
      index[k] = a; index[k + 1] = d; index[k + 2] = a + 1; index[k + 3] = a + 1; index[k + 4] = d; index[k + 5] = d + 1;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('lonLat', new THREE.BufferAttribute(ll, 2)); g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

function nearRay(material, from, to) {
  if (!material.fragmentShader.includes(from)) throw new Error('Earth material changed: ray origin not found');
  material.fragmentShader = material.fragmentShader.replace(from, to);
}

export async function createMoonScene({ mount, win = window }) {
  let disposed = false; let raf = null; let probe = null;
  const owned = []; const own = (x) => { owned.push(x); return x; };
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(win.devicePixelRatio, 2)); renderer.autoClear = false; renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // the output pass writes sRGB itself
  mount.append(renderer.domElement);
  const aniso = renderer.capabilities.getMaxAnisotropy();
  const camera = new THREE.PerspectiveCamera(45, 1, 1, 1000);
  const target = own(new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }));
  let bloomOnResize = null;
  function resize() {
    renderer.setSize(win.innerWidth, win.innerHeight);
    const s = renderer.getDrawingBufferSize(new THREE.Vector2()); target.setSize(s.x, s.y); bloomOnResize?.(s.x, s.y);
    camera.aspect = win.innerWidth / win.innerHeight;
  }
  let releaseTimer = null;
  /** LOT 69: the page is covered and will be removed: the frame loop stops and the rest is given back in a few steps. */
  function release() {
    if (disposed || releaseTimer !== null) return;
    win.cancelAnimationFrame(raf); raf = null; playing = null;
    const left = [...owned]; const steps = 9; const size = Math.ceil(left.length / steps); // LOT 70: smaller steps, the canvas before the context
    const step = (i) => {
      for (const x of left.slice(i * size, (i + 1) * size)) { x.image?.close?.(); x.dispose?.(); }
      if (i === steps) renderer.setSize(1, 1);
      if (i > steps) { renderer.dispose(); renderer.forceContextLoss(); } else releaseTimer = win.setTimeout(step, 250, i + 1);
    };
    releaseTimer = win.setTimeout(step, 250, 0);
  }
  const dispose = () => {
    if (disposed) return;
    if (releaseTimer !== null) win.clearTimeout(releaseTimer);
    disposed = true;
    if (raf !== null) win.cancelAnimationFrame(raf);
    raf = null;
    win.removeEventListener('resize', resize);
    for (const x of owned) { x.image?.close?.(); x.dispose?.(); }
    renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove();
  };
  win.addEventListener('resize', resize); resize();
  const ended = () => { if (disposed) throw new Error('Moon scene disposed while loading'); };

  async function loadTexture(url, { colorSpace = THREE.NoColorSpace, wrap = false } = {}) {
    const r = await fetch(url); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    const bitmap = await win.createImageBitmap(await r.blob(), { imageOrientation: 'flipY', colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const t = own(new THREE.Texture(bitmap)); t.flipY = false; t.colorSpace = colorSpace; t.anisotropy = aniso; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
    if (wrap) t.wrapS = THREE.RepeatWrapping;
    t.needsUpdate = true;
    return t;
  }

  let A; let data; let tex;
  try {
    if (!renderer.getContext().getExtension('EXT_color_buffer_float')) throw new Error('float render targets unavailable');
    const rootUrl = (p) => new URL(p, ROOT);
    data = await loadMoonData(ASSETS); ended();
    const [engine, global, normal, albedo, day, clouds, lights] = await Promise.all([
      loadAstronomyEngine(), loadTexture(rootUrl(MOON_COLOR_ASSET.file), { wrap: true }), loadTexture(rootUrl(MOON_NORMAL_ASSET.file), { wrap: true }),
      loadTexture(new URL(data.manifest.layers.albedo.file, ASSETS)), loadTexture(rootUrl(BUNDLED_BLUE_MARBLE), { colorSpace: THREE.SRGBColorSpace, wrap: true }),
      loadTexture(rootUrl(EARTH_LOCAL_TEXTURES.clouds.file), { wrap: true }), loadTexture(rootUrl(EARTH_LOCAL_TEXTURES.nightLights.file), { colorSpace: THREE.SRGBColorSpace, wrap: true }),
    ]);
    ended();
    if (!engine) throw new Error('Astronomy Engine not loaded');
    A = engine; tex = { global, normal, albedo, day, clouds, lights };
  } catch (error) { dispose(); throw error; }

  // Relief as textures: heights for the shadow pass, slopes (with mipmaps) for the shading. Row 0 south, as the uv.
  function heightTexture(g) {
    const flipped = new Float32Array(g.heights.length);
    for (let y = 0; y < g.height; y++) flipped.set(g.heights.subarray(y * g.width, (y + 1) * g.width), (g.height - 1 - y) * g.width);
    const t = own(new THREE.DataTexture(flipped, g.width, g.height, THREE.RedFormat, THREE.FloatType)); t.needsUpdate = true; return t;
  }
  function slopeTexture(g) {
    const out = new Uint16Array(g.width * g.height * 2); const b = g.bbox; const h = g.heights; const dy = (((b.north - b.south) / g.height) * DEG) * MOON_RADIUS_KM * 1000;
    for (let y = 0; y < g.height; y++) {
      const lat = b.north - ((y + 0.5) * (b.north - b.south)) / g.height; const dx = (((b.east - b.west) / g.width) * DEG) * MOON_RADIUS_KM * 1000 * Math.cos(lat * DEG);
      const yn = Math.max(0, y - 1); const ys = Math.min(g.height - 1, y + 1); const row = (g.height - 1 - y) * g.width;
      for (let x = 0; x < g.width; x++) {
        const xw = Math.max(0, x - 1); const xe = Math.min(g.width - 1, x + 1);
        out[(row + x) * 2] = THREE.DataUtils.toHalfFloat((h[y * g.width + xe] - h[y * g.width + xw]) / ((xe - xw) * dx));
        out[(row + x) * 2 + 1] = THREE.DataUtils.toHalfFloat((h[yn * g.width + x] - h[ys * g.width + x]) / ((ys - yn) * dy));
      }
    }
    const t = own(new THREE.DataTexture(out, g.width, g.height, THREE.RGFormat, THREE.HalfFloatType)); t.generateMipmaps = true; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = aniso; t.needsUpdate = true; return t;
  }
  tex.patchHeight = heightTexture(data.patch); tex.regionHeight = heightTexture(data.around); tex.slope = slopeTexture(data.patch); tex.regionSlope = slopeTexture(data.around);
  const shadowTarget = (w, h) => own(new THREE.WebGLRenderTarget(w, h, { type: THREE.UnsignedByteType, format: THREE.RedFormat, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: aniso }));
  const patchShadow = shadowTarget(SHADOW_SIZE, Math.round((SHADOW_SIZE * data.patch.height) / data.patch.width));
  const regionShadow = shadowTarget(data.around.width * 2, data.around.height * 2);

  const quad = own(new THREE.PlaneGeometry(2, 2)); const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const pass = (material) => { const scene = new THREE.Scene(); const m = new THREE.Mesh(quad, own(material)); m.frustumCulled = false; scene.add(m); return { scene, u: material.uniforms }; };
  const boxes = { patch: data.patch.bbox, region: data.around.bbox };
  const shadowPass = (box, usePatch) => pass(new THREE.ShaderMaterial({
    vertexShader: QUAD_VERT, fragmentShader: shadowFragment({ box, ...boxes }), depthTest: false, depthWrite: false,
    uniforms: { tPatch: { value: tex.patchHeight }, tRegion: { value: tex.regionHeight }, uPatchSize: { value: new THREE.Vector2(data.patch.width, data.patch.height) }, uRegionSize: { value: new THREE.Vector2(data.around.width, data.around.height) }, uSunB: { value: new THREE.Vector3() }, uStep: { value: usePatch ? 118 : 1895 }, uUsePatch: { value: usePatch ? 1 : 0 }, uSoft: { value: usePatch ? 0 : 0.05 } },
  }));
  const shadows = [[shadowPass(boxes.patch, true), patchShadow, 8], [shadowPass(boxes.region, false), regionShadow, 2]];
  const output = pass(new THREE.ShaderMaterial({ vertexShader: QUAD_VERT, fragmentShader: OUTPUT_FRAG, depthTest: false, depthWrite: false, uniforms: { tScene: { value: target.texture }, uExposure: { value: 1 } } }));

  // The Moon.
  const moonScene = new THREE.Scene(); const moonGroup = new THREE.Group(); moonScene.add(moonGroup);
  const shared = { tGlobal: { value: tex.global }, tGlobalNormal: { value: tex.normal }, tAlbedo: { value: tex.albedo }, tSlope: { value: tex.slope }, tRegionSlope: { value: tex.regionSlope }, tPatchShadow: { value: patchShadow.texture }, tRegionShadow: { value: regionShadow.texture }, uSunB: { value: new THREE.Vector3(1, 0, 0) }, uIrradiance: { value: SUN_INTENSITY } };
  const fragment = moonFragment({ ...boxes, tone: data.region.tone, albedo: data.manifest.layers.albedo.encoding });
  const bodies = [];
  function addMoon(geometry, origin, hole) {
    const m = own(new THREE.ShaderMaterial({ vertexShader: MOON_VERT, fragmentShader: fragment, uniforms: { ...shared, uCamB: { value: new THREE.Vector3() }, uHole: { value: hole ? new THREE.Vector4(hole.west, hole.south, hole.east, hole.north) : new THREE.Vector4(1e9, 1e9, -1e9, -1e9) } } }));
    const mesh = new THREE.Mesh(own(geometry), m); mesh.frustumCulled = false; mesh.position.set(...origin); moonGroup.add(mesh); bodies.push({ origin, u: m.uniforms });
  }
  const centre = (b) => { const lat = ((b.north + b.south) / 2) * DEG; const lon = ((b.east + b.west) / 2) * DEG; return scale([Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)], MOON_RADIUS_KM); };
  const inset = (b, d) => ({ west: b.west + d, east: b.east - d, south: b.south + d, north: b.north - d });
  const height = (lon, lat) => drawnHeight(data, lon, lat);
  addMoon(surfaceGeometry({ bbox: boxes.patch, cols: 792, rows: 768, height, origin: centre(boxes.patch), skirtKm: 1.5 }), centre(boxes.patch), null); await frames(); ended();
  addMoon(surfaceGeometry({ bbox: boxes.region, cols: 592, rows: 528, height, origin: centre(boxes.region), skirtKm: 1.5 }), centre(boxes.region), inset(boxes.patch, 0.15)); await frames(); ended();
  addMoon(surfaceGeometry({ bbox: { west: 0, east: 360, south: -90, north: 90 }, cols: 720, rows: 360, height: () => 0, origin: [0, 0, 0] }), [0, 0, 0], inset(boxes.region, 0.3));

  // The Earth, in Living Earth units and axes.
  const earthScene = new THREE.Scene(); const sun = new THREE.Color(SUN_COLOR).multiplyScalar(SUN_INTENSITY);
  const sphere = (r, w, h, m) => { const mesh = new THREE.Mesh(own(new THREE.SphereGeometry(r, w, h)), own(m)); mesh.frustumCulled = false; earthScene.add(mesh); return m; };
  const earthMat = sphere(2, 256, 128, new THREE.ShaderMaterial({ vertexShader: EARTH_VERT, fragmentShader: earthFragment(ATMOSPHERE_GLSL), uniforms: { tDay: { value: tex.day }, uSunDir: { value: new THREE.Vector3() }, uSun: { value: new THREE.Vector3(sun.r, sun.g, sun.b) }, uHaze: { value: ATMOSPHERE.haze } } }));
  const lightsMat = sphere(2.025, 160, 96, makeNightLightsMat({ THREE, texture: tex.lights }));
  const cloudMat = sphere(2.03, 160, 96, makeCloudMat({ THREE, texture: tex.clouds, opacity: 0.42, fallbackTexture: own(createCloudFallbackTexture(THREE)), lumaAlpha: true }));
  // From the Moon the ray origin is ~120 Earth radii away: single precision is lost. The same rays, started close to the Earth.
  const atmosphereMat = makeAtmosphereMat(THREE);
  nearRay(atmosphereMat, 'vec3 ro = uCamPos * M_PER_UNIT;', '');
  nearRay(atmosphereMat, 'vec3 rd = normalize(vWorldPos - uCamPos);', 'vec3 rd = normalize(vWorldPos - uCamPos); vec3 ro = (vWorldPos - rd * 6.0) * M_PER_UNIT;');
  nearRay(lightsMat, 'atmoViewTransmittance(vWorldPos, cameraPosition,', 'atmoViewTransmittance(vWorldPos, vWorldPos + normalize(cameraPosition - vWorldPos) * 3.0,');
  setAtmosphereMode(atmosphereMat, 'physical'); sphere(2.075, 128, 80, atmosphereMat);

  // LOT 70: the real sky of Living Earth itself (src/earth/real-sky.js): same Milky Way map, star catalogue, orientation (both scenes
  // have the same axes), point size and scene values. The exposure of this frame changes; the sky is divided by it, so that its
  // brightness on screen is that of Living Earth from the first frame to the last (declared there: +19 stops).
  let skyDate = new Date(0);
  const sky = own(createRealSky({ THREE, scene: earthScene, getDate: () => skyDate, baseURI: ROOT.href }));
  // The bloom of Living Earth at night (src/earth/scene-runtime.js: its glow around the bright stars and the sunlit clouds), drawn before the Moon.
  const bloom = own(new UnrealBloomPass(new THREE.Vector2(target.width, target.height), EARTH_BLOOM.strength, EARTH_BLOOM.radius, EARTH_BLOOM.threshold));
  bloomOnResize = (w, h) => bloom.setSize(w / 2, h / 2); // half resolution, as there
  bloomOnResize(target.width, target.height);
  const skyScale = sky.background.material.uniforms.uScale; const skySceneScale = skyScale.value;
  const starsBefore = sky.stars.onBeforeRender; let skyExposure = 1;
  sky.stars.onBeforeRender = (...args) => { starsBefore(...args); sky.stars.material.uniforms.uFluxToPixels.value *= SKY_GAIN / skyExposure; };
  for (const t0 = win.performance.now(); sky.snapshot().status === 'loading' && win.performance.now() - t0 < 40000;) { await frames(); ended(); }

  let state = null; let site = null; let T = 0; let playing = null; let lastDraw = null;
  const matrix = new THREE.Matrix4();

  // LOT 69: what only the Moon needs (its relief, textures, shadows) is given back one item at a time while the page still draws at
  // full rate and the Moon is out of the frame; removing the page then frees little at once. (Covered, Edge gives the page ~1 frame/s.)
  const moonOnly = [patchShadow, regionShadow, tex.patchHeight, tex.regionHeight, tex.slope, tex.regionSlope, tex.global, tex.normal, tex.albedo, ...moonGroup.children.map((m) => m.geometry)];
  let released = 0; let draws = 0;
  function releaseStep() {
    if (released < moonOnly.length && T >= RELEASE.fromT && playing && ++draws % RELEASE.everyDraws === 0) moonOnly[released++].dispose();
  }
  /** Back to a time when the Moon is in the frame: three.js uploads the rest again, the shadows are drawn again. */
  function restore() { if (!released || T >= RELEASE.fromT) return; released = 0; computeShadows().catch((error) => { if (!disposed) throw error; }); }

  async function computeShadows() {
    for (const [p, rt, tiles] of shadows) {
      p.u.uSunB.value.set(...state.moonSunBody);
      rt.scissorTest = true; rt.texture.generateMipmaps = false;
      for (let j = 0; j < tiles; j++) {
        for (let i = 0; i < tiles; i++) {
          const x0 = Math.floor((rt.width * i) / tiles); const x1 = Math.floor((rt.width * (i + 1)) / tiles); const y0 = Math.floor((rt.height * j) / tiles); const y1 = Math.floor((rt.height * (j + 1)) / tiles);
          rt.scissor.set(x0, y0, x1 - x0, y1 - y0);
          if (j === tiles - 1 && i === tiles - 1) rt.texture.generateMipmaps = true; // once, after the last tile
          renderer.setRenderTarget(rt); renderer.render(p.scene, quadCamera); renderer.setRenderTarget(null);
        }
        await frames(); ended();
      }
    }
  }

  function draw() {
    const pose = moonPose(state, T, win.innerHeight > win.innerWidth);
    const exposure = Math.exp(lerp(Math.log(EXPOSURE.moon), Math.log(EXPOSURE.earth), smooth(pose.q / 0.85)));
    skyExposure = exposure; skyScale.value = (skySceneScale * SKY_GAIN) / exposure;
    camera.fov = pose.fov; camera.quaternion.set(...pose.quaternion);
    renderer.setRenderTarget(target); renderer.setClearColor(0x000000, 1); renderer.clear(true, true, false);
    const e = scale(pose.position, 1 / KM_PER_EARTH_UNIT);
    const d = Math.max(0, dot(rotate(pose.quaternion, [0, 0, -1]), scale(e, -1))); // the Earth's depth along the view axis (it may be off the middle)
    camera.position.set(...e); camera.near = Math.max(0.05, d - 2.6); camera.far = Math.max(d, 1) + 2.6; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    for (const m of [earthMat, lightsMat, cloudMat, atmosphereMat]) m.uniforms.uSunDir.value.set(...state.earthSunDir);
    atmosphereMat.uniforms.uCamPos.value.set(...e);
    renderer.render(earthScene, camera);
    bloom.threshold = EARTH_BLOOM.threshold / exposure;
    bloom.render(renderer, null, target, 0, false); renderer.setRenderTarget(target);
    const rel = add(state.moonKm, pose.position, -1); const away = length(rel);
    if (away < MOON_DRAWN_KM) {
      camera.position.set(0, 0, 0); camera.near = Math.max(2, (away - MOON_RADIUS_KM - 12) * 0.35); camera.far = away + MOON_RADIUS_KM + 20; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
      const [x, y, z] = state.body;
      matrix.set(x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, 0, 0, 0, 1);
      moonGroup.quaternion.setFromRotationMatrix(matrix); moonGroup.position.set(...rel);
      const cam = state.toBody(scale(rel, -1));
      for (const b of bodies) b.u.uCamB.value.set(...add(cam, b.origin, -1));
      shared.uSunB.value.set(...state.moonSunBody);
      renderer.clear(false, true, false);
      renderer.render(moonScene, camera);
    }
    renderer.setRenderTarget(null);
    output.u.uExposure.value = exposure; renderer.render(output.scene, quadCamera);
    lastDraw = { T, phase: pose.phase, position: pose.position, quaternion: pose.quaternion, fov: pose.fov, exposure, moonDistanceKm: away };
  }

  function loop() {
    raf = win.requestAnimationFrame(loop);
    if (playing) { const now = win.performance.now(); T = Math.min(MOON_TIMELINE.end, T + (now - playing.at) / 1000); playing.at = now; }
    if (!state) return;
    probe?.before?.(); draw(); probe?.after?.();
    releaseStep();
  }
  raf = win.requestAnimationFrame(loop);

  return Object.freeze({
    /** Sets the instant (a Date): ephemeris and cast shadows. */
    async setTime(date) { const next = moonState(A, date); state = next; skyDate = date; site = moonSite(next); await computeShadows(); draw(); },
    get date() { return state?.date ?? null; },
    /** Holds the camera at T (seconds of the tour). */
    hold(t) { T = t; playing = null; restore(); },
    /** Plays from T on the score clock: a small difference is absorbed, a larger one is set. */
    play(t) { if (!playing || Math.abs(t - T) > 0.05) T = t; else T += (t - T) * 0.3; playing = { at: win.performance.now() }; },
    pause() { playing = null; },
    get T() { return T; },
    site: () => site && { sunAlt: site.sun.alt, sunAz: site.sun.az, earthAlt: site.earth.alt, earthAz: site.earth.az, earthLit: site.earthLit, earthDiameterDeg: site.earthDiameterDeg },
    lastDraw: () => lastDraw,
    sky: () => sky.snapshot(),
    setFrameProbe(p) { probe = p; },
    webglContext: () => renderer.getContext(),
    release,
    dispose,
  });
}
