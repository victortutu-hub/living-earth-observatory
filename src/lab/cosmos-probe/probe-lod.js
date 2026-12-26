// COS-V2-03: the level-of-detail drawing of the probe (three.js WebGPURenderer + TSL; the same renderer forced to WebGL2 for
// the comparison). LAB ONLY: not linked from any page.
//
// Every block of the tiles (probe-tiles.js) is one instanced mesh over its own part of the star arrays, uploaded once. Each
// frame the CPU chooses (probe-lod-math.js chooseLevels) how many stars of each cube are drawn as streaks: stars [0, K_j)
// whole, [K_j, K_j+1) at the weight f (the fade), the rest as their summed light, one soft gaussian per octant of the cube, its
// light exactly (1 - f) x the light of the stars from K_j on + f x the light of the stars from K_j+1 on. The near block (25 pc)
// is always drawn star by star. mode 'all': every star as a streak, no summed light (the reference).
import * as THREE from '../../../lib/three@0.185.1/build/three.webgpu.js';
import { PER_LEVEL, cameraFrame, chooseLevels, diffuseAt, dimming, screenLightOf, starLightAt, summariseBlock } from './probe-lod-math.js';
import { streakMaterial } from './probe-streaks.js';
import { STEPS, agAt, colourAt, integrateA0, nearestColour, reddeningAt } from './probe-dust-grid.js';
import { densityMesh, dustTexture, lutNode } from './probe-dust-gpu.js';

const { Fn, float, vec2, vec3, vec4, uniform, select, positionGeometry, modelViewMatrix, cameraProjectionMatrix, varying, attribute, instanceIndex,
  exp, max, dot } = THREE.TSL;
const BLOB_REACH = 3; // a blob is drawn out to 3 sigma; its amplitude counts what lies beyond (exp(-4.5))
const BLOB_KEPT = 1 - Math.exp(-0.5 * BLOB_REACH * BLOB_REACH);
const BLOB_MIN_PX = 1; // a blob is never narrower than 1 px (its light is kept)
const NEAR_Z = 1e-3;
export const TILE_PX = 32; // screenLight: the light is also summed in squares of 32 x 32 pixels
export const DEBUG_TINT = Object.freeze({ whole: [0.25, 0.85, 1.0], fading: [1.0, 0.85, 0.2], summed: [1.0, 0.3, 0.75] });
/**
 * ?debug=1 (a diagnostic view, not a picture of the sky): the stars drawn whole cyan, fading yellow; WHERE light is summed, a
 * magenta mask of fixed strength (not how much: the summed light of faint stars is too faint to see); the edges of the cubes
 * that cross the galactic plane (a slice, so the edges do not pile up), from magenta (all summed) to green (all drawn as stars).
 */
export const DEBUG_MASK = 0.035;
const DEBUG_EDGE_WHOLE = [0.3, 1.0, 0.35];
const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
const BOX_LIGHT = 0.8;

/**
 * COS-V2-07: certainty — true: a star whose distance is uncertain is drawn soft and spread by its relative error (probe-math.js
 * certaintySpread), not elongated; false: today's streaks (?certainty=0, for comparison).
 */
/**
 * COS-V2-09: dust (null: none, the stars as their attributes say) — { grid (probe-dust-grid.js makeGrid, the same values as the
 * texture), halfBits (Uint16Array: the grid as half floats, the GPU copy), lut (colourTable), steps }: every star gets the A_G of the
 * line from the camera to it (i_dust: intrinsic BP-RP, DUST_CODE) and the summed light of a cube the A_G of the line to the centre of
 * each octant (diffuseAt absorb); setDustOn(false) draws the same stars without it (the conservation check). densityView: the haze of
 * ?dustview=density (probe-dust-gpu.js densityMesh).
 */
export async function createLodRenderer({ canvas, backend, dpr, width, height, debug = false, certainty = false, dust = null, densityView = false }) {
  if (backend === 'webgpu' && !navigator.gpu) throw new Error('WebGPU is not available in this browser');
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, alpha: false, forceWebGL: backend === 'webgl2', trackTimestamp: true, powerPreference: 'high-performance' });
  await renderer.init();
  const actual = renderer.backend.isWebGPUBackend ? 'webgpu' : 'webgl2';
  if (actual !== backend) { renderer.dispose(); throw new Error(`asked for ${backend}, the renderer gave ${actual}`); }
  renderer.setPixelRatio(dpr); renderer.setSize(width, height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(0x000000, 1);
  const bufferW = Math.round(width * dpr); const bufferH = Math.round(height * dpr);

  const camera = new THREE.PerspectiveCamera(45, width / height, 1e-4, 5000);
  camera.up.set(0, 0, 1);
  const scene = new THREE.Scene();
  const uViewport = uniform(new THREE.Vector2(bufferW, bufferH));
  const uDpr = uniform(dpr);
  const uFocal = uniform(1); // px of the drawing buffer per unit of tan

  // ---- The streaks: one material for every block; the block's level and fade are uniforms of the object.
  const uKFull = uniform(0).onObjectUpdate(({ object }) => object.userData.kFull);
  const uFade = uniform(1).onObjectUpdate(({ object }) => object.userData.fade);
  const whole = float(instanceIndex).lessThan(uKFull);
  // COS-V2-09: the dust grid as a 3D texture, the colour table, the switch (1: the dust drawn).
  const uDustOn = uniform(1); let dustOn = Boolean(dust);
  const dustTex = dust ? dustTexture(dust.grid.n, dust.halfBits) : null;
  const dustNode = dust ? { texture: dustTex, on: uDustOn, steps: dust.steps ?? STEPS, lut: dust.lut, lutNode: lutNode(dust.lut), aDust: attribute('i_dust', 'vec2') } : null;
  const starMaterial = streakMaterial({
    position: attribute('i_position', 'vec3'), range: attribute('i_range', 'vec2'), colour: attribute('i_colour', 'vec4'), absG: attribute('i_absG', 'float'),
    viewport: uViewport, dpr: uDpr, weight: select(whole, float(1), uFade),
    debugTint: debug ? select(whole, vec3(...DEBUG_TINT.whole), vec3(...DEBUG_TINT.fading)) : null,
    certainty, dust: dustNode,
  });
  const STAR_ATTRS = dust ? [['i_position', 3], ['i_range', 2], ['i_colour', 4], ['i_absG', 1], ['i_dust', 2]] : [['i_position', 3], ['i_range', 2], ['i_colour', 4], ['i_absG', 1]];
  /** The A_G and reddening of a summed light: the line camera -> the octant's centre, at the colour of its light (nearestColour). */
  const absorbAt = (cam) => (x, y, z, r, g, b) => {
    const a0 = integrateA0(dust.grid, cam, [x, y, z], dust.steps ?? STEPS); if (!(a0 > 0)) return { tau: 1, f: [1, 1, 1] };
    const x0 = nearestColour(dust.lut, [r, g, b]); if (x0 === null) return { tau: 1, f: [1, 1, 1] };
    const c0 = colourAt(dust.lut, x0); const c1 = colourAt(dust.lut, x0 + reddeningAt(x0, a0, false));
    return { tau: dimming(agAt(x0, a0, false)), f: c0.map((v, k) => (v > 0 ? c1[k] / v : 1)) };
  };
  if (densityView && dust) scene.add(densityMesh(dustTex));
  const quadPos = new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3); const quadIndex = new THREE.Uint16BufferAttribute([0, 1, 2, 0, 2, 3], 1);

  // ---- The summed light: one camera-facing gaussian per octant of a cube.
  const vU = varying(vec2(0), 'vU'); const vAmp = varying(vec3(0), 'vAmp');
  const blobMaterial = new THREE.NodeMaterial();
  blobMaterial.transparent = true; blobMaterial.depthTest = false; blobMaterial.depthWrite = false;
  blobMaterial.blending = THREE.CustomBlending; blobMaterial.blendSrc = THREE.OneFactor; blobMaterial.blendDst = THREE.OneFactor; blobMaterial.blendEquation = THREE.AddEquation;
  const bCenter = attribute('b_center', 'vec3'); const bLight = attribute('b_light', 'vec3'); const bSigma = attribute('b_sigma', 'float');
  blobMaterial.vertexNode = Fn(() => {
    const eye = modelViewMatrix.mul(vec4(bCenter, 1)); const depth = eye.z.negate();
    const clip = cameraProjectionMatrix.mul(eye);
    const s = max(bSigma.mul(uFocal).div(max(depth, NEAR_Z)), BLOB_MIN_PX * dpr); // px
    const u = positionGeometry.xy.mul(BLOB_REACH); vU.assign(u);
    // amplitude: light / (2 pi s^2 x the share inside 3 sigma), so the light summed over the pixels is the light given.
    vAmp.assign(bLight.div(s.mul(s).mul(2 * Math.PI * BLOB_KEPT)));
    const ndc = clip.xy.div(clip.w).add(u.mul(s).mul(2).div(uViewport));
    return select(depth.lessThan(NEAR_Z), vec4(2, 2, 2, 1), vec4(ndc, 0, 1));
  })();
  const tintBlob = debug ? (a) => vec3(...DEBUG_TINT.summed).mul(select(dot(a, vec3(1)).greaterThan(0), float(DEBUG_MASK), float(0))) : (a) => a;
  blobMaterial.fragmentNode = Fn(() => {
    const r2 = dot(vU, vU);
    return vec4(tintBlob(vAmp).mul(exp(r2.mul(-0.5))).mul(select(r2.greaterThan(BLOB_REACH * BLOB_REACH), float(0), float(1))), 1);
  })();

  let blocks = []; let leaves = []; let near = null; let blobGeometry = null; let blobMesh = null; let blobArrays = null; let full = null;
  let totalStars = 0;

  /**
   * The stars: readTiles(...) of probe-tiles.js. Builds one mesh per block and the sums of every leaf (a few seconds).
   * COS-V2-06 (the level format, loaded by ranges): summaries — per block index, the summaries made from the stored light (then
   * nothing is summed here); reference: false — no mesh of every star (mode 'all' is then refused: not every star is loaded);
   * loaded — per block index, how many of its stars are in the arrays (setLoaded / refresh as more arrive).
   */
  let starsRef = null;
  function setTiles(stars, { summaries = null, reference = true, loaded = null } = {}) {
    totalStars = stars.count; starsRef = stars;
    // The reference (mode 'all'): every star in one mesh, one draw, as COS-V2-02 (its own copy of the arrays on the GPU).
    const allBlock = { first: 0, count: stars.count };
    const meshOf = (b, index) => {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', quadPos); g.setIndex(quadIndex);
      const part = (arr, size) => arr.subarray(b.first * size, (b.first + b.count) * size);
      g.setAttribute('i_position', new THREE.InstancedBufferAttribute(part(stars.position, 3), 3));
      g.setAttribute('i_range', new THREE.InstancedBufferAttribute(part(stars.range, 2), 2));
      g.setAttribute('i_colour', new THREE.InstancedBufferAttribute(part(stars.colour, 4), 4, true));
      g.setAttribute('i_absG', new THREE.InstancedBufferAttribute(part(stars.absG, 1), 1));
      if (dust) { if (!stars.dustAttr) throw new Error('dust: the stars carry no i_dust (levelStarSink camera)'); g.setAttribute('i_dust', new THREE.InstancedBufferAttribute(part(stars.dustAttr, 2), 2)); }
      g.instanceCount = b.count;
      const mesh = new THREE.Mesh(g, starMaterial); mesh.frustumCulled = false; mesh.userData = { kFull: b.count, fade: 1 };
      scene.add(mesh);
      return { ...b, index, mesh, geometry: g, loaded: loaded ? loaded[index] ?? 0 : b.count };
    };
    full = reference ? meshOf(allBlock, -1) : null; if (full) full.mesh.visible = false;
    blocks = stars.blocks.map(meshOf);
    near = blocks.find((b) => b.kind === 'near') ?? null;
    leaves = blocks.filter((b) => b.kind === 'leaf').map((b) => ({ block: b, half: b.half, count: b.count, protected: b.protected ?? 0, summary: summaries ? summaries[b.index] : summariseBlock(stars, b.first, b.count, b.center) }));
    const cap = leaves.length * 8;
    blobArrays = { center: new Float32Array(cap * 3), light: new Float32Array(cap * 3), sigma: new Float32Array(cap) };
    blobGeometry = new THREE.InstancedBufferGeometry();
    blobGeometry.setAttribute('position', quadPos); blobGeometry.setIndex(quadIndex);
    for (const [name, arr, size] of [['b_center', blobArrays.center, 3], ['b_light', blobArrays.light, 3], ['b_sigma', blobArrays.sigma, 1]]) {
      const a = new THREE.InstancedBufferAttribute(arr, size); a.setUsage(THREE.DynamicDrawUsage); blobGeometry.setAttribute(name, a);
    }
    blobGeometry.instanceCount = 0;
    blobMesh = new THREE.Mesh(blobGeometry, blobMaterial); blobMesh.frustumCulled = false; blobMesh.renderOrder = -1;
    scene.add(blobMesh);
    if (debug) {
      const p = new Float32Array(leaves.length * 24 * 3); let v = 0;
      for (const leaf of leaves) {
        const [cx, cy, cz] = leaf.summary.center; const h = leaf.half;
        const corner = (k) => [cx + (k & 1 ? h : -h), cy + (k & 2 ? h : -h), cz + (k & 4 ? h : -h)];
        for (const [a, b] of EDGES) { p.set(corner(a), v); p.set(corner(b), v + 3); v += 6; }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      const colours = new THREE.BufferAttribute(new Float32Array(p.length), 3); colours.setUsage(THREE.DynamicDrawUsage); g.setAttribute('color', colours);
      const m = new THREE.LineBasicNodeMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending });
      boxes = new THREE.LineSegments(g, m); boxes.frustumCulled = false; scene.add(boxes);
    }
  }
  let boxes = null;
  function paintBoxes(choice) {
    if (!boxes) return;
    const col = boxes.geometry.getAttribute('color'); const a = col.array;
    leaves.forEach((leaf, i) => {
      const c = choice ? choice[i] : { visible: false }; const share = c.visible ? Math.min(1, c.c / leaf.count) : 0;
      const slice = Math.abs(leaf.summary.center[2]) < leaf.half;
      const rgb = c.visible && slice ? DEBUG_TINT.summed.map((s, k) => BOX_LIGHT * (s + (DEBUG_EDGE_WHOLE[k] - s) * share)) : [0, 0, 0];
      for (let v = 0; v < 24; v += 1) a.set(rgb, (i * 24 + v) * 3);
    });
    col.needsUpdate = true;
  }

  let view = null; let lastChoice = null;
  const outA = new Float64Array(56); const outB = new Float64Array(56);

  /**
   * Sets the drawing for the current camera. mode 'lod': the choice of chooseLevels within budget; 'all': every star, no
   * summed light. Returns what was chosen (stars, instances, blobs, light summed on the CPU).
   */
  function update(mode, budget) {
    if (mode === 'all') {
      if (!full) throw new Error("mode 'all' needs every star, and they are not all loaded (the level format loads what a view draws)");
      for (const b of blocks) b.mesh.visible = false;
      full.mesh.visible = true; blobGeometry.instanceCount = 0; lastChoice = { mode, stars: totalStars, instances: totalStars, blobs: 0 };
      paintBoxes(null);
      return lastChoice;
    }
    if (full) full.mesh.visible = false;
    const frame = cameraFrame(view, width / height, bufferH);
    const choice = chooseLevels(leaves, frame, { budget, nearCount: near ? near.count : 0 });
    // COS-V2-06: a star the choice draws but that is not loaded yet is not drawn, and is counted (missing: must be 0 once loaded).
    let missing = 0; let lightMissing = 0;
    if (near) { const n = Math.min(near.count, near.loaded); missing += near.count - n; near.mesh.visible = n > 0; near.geometry.instanceCount = n; near.mesh.userData.kFull = n; near.mesh.userData.fade = 1; }
    let blobs = 0; const summed = [0, 0, 0]; const pos = view.position; const absorb = dust && dustOn ? absorbAt(pos) : null;
    for (let i = 0; i < leaves.length; i += 1) {
      const leaf = leaves[i]; const c = choice.choice[i]; const { mesh, geometry } = leaf.block; const L = leaf.summary.levels;
      if (!c.visible) { mesh.visible = false; continue; }
      const wanted = c.f > 0 ? L[c.j + 1] : L[c.j]; const count = Math.min(wanted, leaf.block.loaded); missing += wanted - count;
      mesh.visible = count > 0; geometry.instanceCount = count; mesh.userData.kFull = L[c.j]; mesh.userData.fade = c.f;
      if (L[c.j] >= leaf.count) continue; // every star drawn
      if (Number.isNaN(leaf.summary.sums[c.j * PER_LEVEL])) { lightMissing += 1; continue; } // COS-V2-06: its light is not loaded (counted)
      diffuseAt(leaf.summary, c.j, pos, dpr, outA, 1 - c.f, absorb);
      if (c.f > 0) diffuseAt(leaf.summary, c.j + 1, pos, dpr, outB, c.f, absorb); else outB.fill(0);
      for (let o = 0; o < 8; o += 1) {
        const p = o * 7; const la = outA[p] + outA[p + 1] + outA[p + 2]; const lb = outB[p] + outB[p + 1] + outB[p + 2]; const lt = la + lb;
        if (!(lt > 0)) continue;
        const wa = la / lt; const wb = lb / lt;
        for (let k = 0; k < 3; k += 1) {
          blobArrays.light[blobs * 3 + k] = outA[p + k] + outB[p + k]; summed[k] += outA[p + k] + outB[p + k];
          blobArrays.center[blobs * 3 + k] = wa * outA[p + 3 + k] + wb * outB[p + 3 + k];
        }
        blobArrays.sigma[blobs] = Math.sqrt(wa * outA[p + 6] ** 2 + wb * outB[p + 6] ** 2);
        blobs += 1;
      }
    }
    blobGeometry.instanceCount = blobs; paintBoxes(choice.choice);
    for (const name of ['b_center', 'b_light', 'b_sigma']) { const a = blobGeometry.getAttribute(name); a.clearUpdateRanges(); a.addUpdateRange(0, blobs * a.itemSize); a.needsUpdate = true; }
    lastChoice = { mode, kappa: choice.kappa, stars: choice.stars, instances: choice.instances, mandatory: choice.mandatory, overBudget: choice.overBudget, blobs, summedLight: summed, choice: choice.choice, missing, lightMissing };
    return lastChoice;
  }

  /** COS-V2-06: stars [from, to) of block `index` arrived in the arrays: upload that part, and they may be drawn. */
  function refresh(index, from, to) {
    const b = blocks[index]; if (!b) throw new Error(`refresh: no block ${index}`);
    for (const [name, size] of STAR_ATTRS) { const a = b.geometry.getAttribute(name); a.addUpdateRange(from * size, (to - from) * size); a.needsUpdate = true; }
    b.loaded = Math.max(b.loaded, to);
  }

  /**
   * The stars of the leaves that went into the summed light although nearer than `pc` to the Sun (the 25 pc rule: 0), and
   * (COS-V2-04) those of them not from Gaia, the protected stars at the start of their block (must be 0 too).
   */
  function summedNearerThan(stars, pc) {
    let found = 0; let summedStars = 0; let protectedSummed = 0;
    if (!lastChoice?.choice) return { found, summedStars, protectedSummed };
    leaves.forEach((leaf, i) => {
      const c = lastChoice.choice[i]; if (!c.visible) return;
      const L = leaf.summary.levels; const from = leaf.block.first + L[c.j]; const to = leaf.block.first + leaf.count;
      for (let k = from; k < to; k += 1) {
        summedStars += 1; if (k - leaf.block.first < leaf.protected) protectedSummed += 1;
        if (Math.hypot(stars.position[k * 3], stars.position[k * 3 + 1], stars.position[k * 3 + 2]) < pc) found += 1;
      }
    });
    return { found, summedStars, protectedSummed };
  }

  // COS-V2-07: the chosen star's streak, a line along the Sun-star direction from its 16th to its 84th distance percentile.
  let selection = null;
  function setSelection(points) {
    if (selection) { scene.remove(selection); selection.geometry.dispose(); selection.material.dispose(); selection = null; }
    if (!points) return;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...points.near, ...points.far], 3));
    const m = new THREE.LineBasicNodeMaterial({ color: 0xffd27a, transparent: true, depthTest: false, depthWrite: false });
    selection = new THREE.Line(g, m); selection.frustumCulled = false; selection.renderOrder = 10; scene.add(selection);
  }

  let floatTarget = null;
  const floatType = () => {
    if (actual === 'webgpu') return renderer.backend.device.features.has('float32-blendable') ? THREE.FloatType : THREE.HalfFloatType;
    return renderer.backend.gl.getExtension('EXT_float_blend') ? THREE.FloatType : THREE.HalfFloatType;
  };

  /**
   * COS-V2-09, the conservation check: the light of the frame as the CPU predicts it from the same model (probe-lod-math.js
   * screenLightOf for every star drawn whose centre is on the screen, with its weight; the summed light of every blob whose centre is
   * on the screen), with or without the dust as set now (setDustOn). Linear rgb summed over r + g + b, as screenLight.
   */
  function predictLight() {
    const vp = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements; const cam = view.position;
    const onScreen = (x, y, z) => { const w = vp[3] * x + vp[7] * y + vp[11] * z + vp[15]; if (w < 1e-4) return false; const nx = (vp[0] * x + vp[4] * y + vp[8] * z + vp[12]) / w; const ny = (vp[1] * x + vp[5] * y + vp[9] * z + vp[13]) / w; return nx >= -1 && nx <= 1 && ny >= -1 && ny <= 1; };
    const s = starsRef; let starLight = 0; let counted = 0; const rgb = [0, 0, 0];
    for (const b of blocks) {
      if (!b.mesh.visible || !(b.geometry.instanceCount > 0)) continue;
      const kFull = b.mesh.userData.kFull; const fade = b.mesh.userData.fade;
      for (let i = 0; i < b.geometry.instanceCount; i += 1) {
        const k = b.first + i; const absG = s.absG[k]; if (absG > 90) continue; // no magnitude: no light (certainty drawing)
        const x = s.position[k * 3]; const y = s.position[k * 3 + 1]; const z = s.position[k * 3 + 2]; if (!onScreen(x, y, z)) continue;
        let ag = 0; rgb[0] = s.colour[k * 4] / 255; rgb[1] = s.colour[k * 4 + 1] / 255; rgb[2] = s.colour[k * 4 + 2] / 255;
        if (dust) {
          const x0 = s.dustAttr[k * 2]; const code = s.dustAttr[k * 2 + 1]; const top = code === 2 || code === 4;
          const a0 = code > 0 && dustOn ? integrateA0(dust.grid, cam, [x, y, z], dust.steps ?? STEPS) : 0;
          ag = agAt(x0, a0, top); if (code >= 3) colourAt(dust.lut, x0 + reddeningAt(x0, a0, top), rgb);
        }
        const w = i < kFull ? 1 : fade; const l = w * screenLightOf(starLightAt(absG + ag, Math.hypot(x - cam[0], y - cam[1], z - cam[2])), dpr);
        starLight += l * (rgb[0] + rgb[1] + rgb[2]); counted += 1;
      }
    }
    let blobLight = 0; const n = blobGeometry ? blobGeometry.instanceCount : 0;
    for (let i = 0; i < n; i += 1) if (onScreen(blobArrays.center[i * 3], blobArrays.center[i * 3 + 1], blobArrays.center[i * 3 + 2])) blobLight += blobArrays.light[i * 3] + blobArrays.light[i * 3 + 1] + blobArrays.light[i * 3 + 2];
    return { stars: starLight, blobs: blobLight, total: starLight + blobLight, starsCounted: counted };
  }

  return {
    backend: actual,
    setTiles,
    update,
    refresh,
    predictLight,
    /** COS-V2-09: the dust drawn (true) or not (false: the same stars at their intrinsic light and colour); call update() after. */
    setDustOn(on) { dustOn = Boolean(dust) && on; uDustOn.value = dustOn ? 1 : 0; },
    get dustOn() { return dustOn; },
    summedNearerThan,
    setSelection,
    certainty,
    /** COS-V2-07, to pick a star: the parts of the star arrays drawn now (first, count), and the camera's view-projection (column-major). */
    drawnRanges() {
      const list = [];
      if (full?.mesh.visible) list.push({ first: 0, count: totalStars });
      for (const b of blocks) if (b.mesh.visible && b.geometry.instanceCount > 0) list.push({ first: b.first, count: b.geometry.instanceCount, block: b.index });
      return list;
    },
    viewProjection() { return new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements.slice(); },
    get leafCount() { return leaves.length; },
    setCamera(v) {
      view = v; camera.fov = v.fovDeg; camera.aspect = width / height; camera.position.fromArray(v.position);
      camera.lookAt(v.position[0] + v.forward[0], v.position[1] + v.forward[1], v.position[2] + v.forward[2]); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
      uFocal.value = bufferH / (2 * Math.tan((v.fovDeg * Math.PI) / 360));
    },
    render() { renderer.render(scene, camera); },
    async finish() {
      if (actual === 'webgpu') { await renderer.backend.device.queue.onSubmittedWorkDone(); return; }
      const gl = renderer.backend.gl; gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    },
    async compile() { await renderer.compileAsync(scene, camera); },
    async gpuMs() { try { const ms = await renderer.resolveTimestampsAsync(THREE.TimestampQuery.RENDER); return Number.isFinite(ms) && ms > 0 ? ms : null; } catch (_) { return null; } },
    /** The light of the frame summed over its pixels (linear, before any output conversion), drawn into a float target. */
    async screenLight() {
      if (!floatTarget) floatTarget = new THREE.RenderTarget(bufferW, bufferH, { type: floatType(), format: THREE.RGBAFormat, depthBuffer: false, colorSpace: THREE.LinearSRGBColorSpace });
      renderer.setRenderTarget(floatTarget); renderer.setClearColor(0x000000, 1); renderer.clear(); renderer.render(scene, camera);
      const px = await renderer.readRenderTargetPixelsAsync(floatTarget, 0, 0, bufferW, bufferH);
      renderer.setRenderTarget(null);
      const half = floatTarget.texture.type === THREE.HalfFloatType;
      const value = half ? (v) => THREE.DataUtils.fromHalfFloat(v) : (v) => v;
      const sum = [0, 0, 0]; let max = 0;
      // Also the light of every square of TILE_PX x TILE_PX pixels: to compare two frames place by place, not only in total.
      const tw = Math.ceil(bufferW / TILE_PX); const tiles = new Float64Array(tw * Math.ceil(bufferH / TILE_PX));
      for (let i = 0; i < px.length; i += 4) {
        let l = 0; for (let c = 0; c < 3; c += 1) { const v = value(px[i + c]); sum[c] += v; l += v; if (v > max) max = v; }
        const p = i / 4; tiles[Math.floor(Math.floor(p / bufferW) / TILE_PX) * tw + Math.floor((p % bufferW) / TILE_PX)] += l;
      }
      return { rgb: sum, total: sum[0] + sum[1] + sum[2], max, type: half ? 'half-float' : 'float32', tiles };
    },
    get info() {
      let adapter = null;
      if (actual === 'webgpu') { const a = renderer.backend.device.adapterInfo; adapter = a ? `${a.vendor} ${a.architecture} ${a.description}`.trim() : null; }
      else { const gl = renderer.backend.gl; const ext = gl.getExtension('WEBGL_debug_renderer_info'); adapter = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); }
      return { backend: actual, drawingBuffer: [bufferW, bufferH], dpr, adapter, blocks: blocks.length, leaves: leaves.length, drawCallsLodMax: blocks.length + 1, drawCallsAll: 1, floatTarget: floatType() === THREE.FloatType ? 'float32' : 'half-float',
        timestamps: actual === 'webgpu' ? renderer.backend.device.features.has('timestamp-query') : Boolean(renderer.backend.gl.getExtension('EXT_disjoint_timer_query_webgl2')) };
    },
  };
}
