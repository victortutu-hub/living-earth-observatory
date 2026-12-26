// COS-V2-03: the level-of-detail mode of the WebGPU probe (lab/cosmos-webgpu-probe.html?lod=1, not linked from any page).
// The stars of Gaia DR4 within 300 pc from tmp/cos-v2-03/ (tools/cosmos-tiles-build.mjs; local probe data, not versioned):
// the cubes chosen by their size on screen within a budget of stars drawn one by one; the rest of each cube as its summed light.
//
// Query: ?lod=1 (level of detail) | ?lod=0 (every star as a streak)  ?budget=<stars, 1 500 000>  ?view=near|out150|outside
//        ?debug=1 (stars whole: cyan; fading: yellow; summed light: magenta)  ?auto=1 (light and times, both modes, every view)
//        ?path=1 (the approach from 700 pc to the Sun, PATH_STEPS frames: the light with and without LOD at every step)
//        ?backend=webgpu|webgl2  ?panel=0  ?frames=<measured frames>
// COS-V2-06: ?format=levels  the level format (tmp/cos-v2-06, probe-levels.js): the index first, then per cube in view ONE HTTP
//                            range (its light and its stars up to the level drawn; a later view asks only what is missing), at
//                            most 6 at a time. A server that does not answer a range with 206 is detected by the length of the
//                            answer: then whole packs are loaded, and that is said on the screen and in the console.
//            ?measure=1      (either format, with ?view=) one view from a cold start: the bytes and requests of the tiles, the
//                            time to the first complete frame, the frame times, a digest of the stars drawn (window.__probe.measure).
// COS-V2-07: ?certainty=1 (the default)  the stars soft after the certainty of their distance (probe-math.js certaintySpread:
//                            sharp below 5 % relative error, softer up to 20 %), round, never stretched; the stars whose
//                            uncertainty is unknown marked by a ring drawn over the image (COS-V2-07b: an annotation, not
//                            light); COS-V2-07c: the ring means "a measurement is missing" (the magnitude or the error of the
//                            distance; a star without magnitude gets no light at all, no fixed stand-in), the panel of the
//                            star says which; a legend (?legend=0 hides it). A click on a star shows its
//                            streak (dist16 .. dist84 on the Sun-star line) and what it is; a click in empty space hides it.
//                            window.__probeSelect('auto' | { x, y } | { k } | null) does the same for the runner.
//            ?certainty=0    today's drawing: every star a streak of its 68 % interval (for comparison).
// COS-V2-08b (?format=levels, format /4): ?dust=1 (the default)  the stars as Gaia observed them: their M_G and colour already hold
//                            the interstellar dust between the Sun and the star, so this is the drawing of before, now with the
//                            dust of every star known (its panel: A_G, Edenhofer et al. 2024 3D map, and its flags in words).
//            ?dust=0         the dust taken away: every star at its intrinsic M_G0 = M_G - A_G and intrinsic colour (the same Gaia
//                            law the data tool used, probe-dust.js), and the summed light of the cubes without the dust (stored).
//                            From a viewpoint away from the Sun the dust is still that of the Sun-star line (the map gives no other).
//            ?aim=<l>,<b>    (with ?format=levels) from the place of the near view, looking towards galactic longitude l and latitude
//            ?fov=<deg>      b (degrees; the axes of the tiles: x to l = 0, y to l = 90, z to the north galactic pole), field fov (50).
// COS-V2-09 (?format=levels): the dust as a volume. With dust (the default) every star gets the extinction of the line from the CAMERA to
//                            it, through the grid of the Edenhofer et al. 2024 map (tmp/cos-v2-09/grid, tools/cosmos_dust/grid.py; the
//                            shader integrates it, probe-dust-gpu.js), at its intrinsic M_G0 and colour, reddened by the same Gaia law;
//                            the summed light of a cube the line to each octant. Nothing is added: the clouds show only by what they dim.
//            ?dustpath=sun   the drawing of COS-V2-08b (the stars as observed: the dust of the Sun-star line), for comparison.
//            ?dust=0         the dust taken away (COS-V2-08b).
//            COS-V2-09c: the camera line blends the correction of 09b (near the Sun) with the plain grid of 09 (from 10 pc), by the
//                            camera's distance from the Sun (probe-dust-grid.js methodWeight); on ?backend=webgl2 the dust is the
//                            Sun-star line of 08b (dustPlan: no grid, no density view; the legend says so), never an error.
//            ?dustview=density  the density of the dust as a faint green haze (no star has that colour), labelled on the screen
//                            "VISUALISATION: dust density (Edenhofer et al. 2024), not light"; off by default; with the camera line only.
//            ?view=outsideGC|outsideTaurus|oph150  the views of the dust captures (probe-dust-grid.js DUST_VIEWS).
//            ?measure=1      with the camera line, also the conservation: the light of the frame with and without the dust, on the
//                            GPU and as the CPU predicts it (window.__probe.measure.conservation).
// COS-V2-09b: the camera line is the light as observed (08b) + the change the grid gives for the line from the camera instead of the
//                            Sun (exactly 08b at the Sun), computed in compute passes only when the camera moves by more than
//                            MOVE_VOXELS of a voxel or the stars drawn change (WebGPU only); ?dustview=density inside the sphere of the
//                            stars only. ?measure=1&moving=1: also the frame times on a slow scripted orbit (window.__probe.measure.moving);
//                            with the camera line, the camera pass from the Sun read back (window.__probe.measure.sunExact).
import { createRequestRuntime } from '../../core/runtime/request-runtime.js';
import { relationTeff } from '../../cosmos/cosmos-data.js';
import { starColour } from '../../cosmos/cosmos-colour.js';
import { frameStats } from './probe-math.js';
import { readTiles, starArrays, starTables } from './probe-tiles.js';
import { ABSORB_PER_FRAME, createLodRenderer } from './probe-lod.js';
import { UNRESOLVED_LIGHT, levelsOf } from './probe-lod-math.js';
import { createLevelLoader, decodeLight, drawnDigest, levelStarSink, summaryOf, wantOf } from './probe-levels.js';
import { CAMERA_PATH_APPROXIMATE, CAMERA_PATH_ERROR_WORDS, DUST_VIEWS, GRID_FORMAT, GRID_HALF, GRID_SIZE, MOVE_VOXELS, STEPS, colourTable, decodeGrid, makeGrid, typicalColourOf } from './probe-dust-grid.js';
import { DENSITY_LABEL } from './probe-dust-gpu.js';
import { PICK_MAX_MAG, PICK_RADIUS_PX, RING_ANNOTATION, apparentMag, brightestDiffuse, brightestWithDust, describeStar, missingOf, ringMarks, longestStreak, pickStar, projectPoint, starFacts } from './probe-select.js';

const ASSETS = new URL('../../../assets/cosmos/', import.meta.url);
const TILES = new URL('../../../tmp/cos-v2-03/', import.meta.url);
const LEVELS = new URL('../../../tmp/cos-v2-06/', import.meta.url);
const DUST_GRID = new URL('../../../tmp/cos-v2-09/grid/', import.meta.url);
const NO_CACHE = Object.freeze({ get: async () => null, set: async (key, value, meta = {}) => ({ key, value, storedAt: Date.now(), ...meta }), touch: async () => null }); // as cosmos-app.js
export const DEFAULT_BUDGET = 1_500_000;
/** Light is also checked at smaller budgets, so the summed light is at work in every view (not only where the budget binds). */
export const LIGHT_BUDGETS = Object.freeze([DEFAULT_BUDGET, 500_000, 150_000]);
const WARM = 10; const GPU_FRAMES = 20;

export const PATH_STEPS = 60;
/** The share of the light that is in another place (squares of 32 px): sum |a - b| / 2 / sum b. */
export function misplacedShare(a, b) { let d = 0; let s = 0; for (let i = 0; i < b.length; i += 1) { d += Math.abs(a[i] - b[i]); s += b[i]; } return d / 2 / s; }
const unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
/** The three views: near the Sun; from 150 pc looking outwards; from outside the sphere of 300 pc, looking at the Sun. */
export const LOD_VIEWS = Object.freeze({
  near: Object.freeze({ position: [-1.2, -2.0, 0.5], forward: unit([1, 0.35, -0.08]), fovDeg: 60 }),
  out150: Object.freeze({ position: [106.07, 106.07, 0], forward: unit([1, 1, 0]), fovDeg: 60 }),
  outside: Object.freeze({ position: [0, -700, 120], forward: unit([0, 700, -120]), fovDeg: 60 }),
});

/** COS-V2-08b, ?aim=l,b: the near view's place, looking towards galactic (l, b) in degrees, field fovDeg. */
export function aimView(l, b, fovDeg = 50) {
  const r = Math.PI / 180;
  return { position: LOD_VIEWS.near.position, forward: unit([Math.cos(b * r) * Math.cos(l * r), Math.cos(b * r) * Math.sin(l * r), Math.sin(b * r)]), fovDeg };
}

/** The approach of ?path=1: from the outside view to 2.4 pc from the Sun, looking at it, PATH_STEPS distances in geometric steps. */
export function pathViews(steps = PATH_STEPS) {
  const from = LOD_VIEWS.outside.position; const fwd = LOD_VIEWS.outside.forward; const d0 = Math.hypot(...from); const d1 = 2.4;
  return Array.from({ length: steps }, (_, k) => { const d = d0 * (d1 / d0) ** (k / (steps - 1)); return { distancePc: d, view: { position: from.map((v) => (v * d) / d0), forward: fwd, fovDeg: 60 } }; });
}

/** COS-02: the colour from BP-RP only (the relation of cosmos-meta.json), neutral without it; COS-V2-04: the Hipparcos stars (no BP-RP) from their B-V, through relationBV, as the app does. */
function coloursOf(cosmosMeta) {
  const points = cosmosMeta.temperature.relation.points; const pointsBV = cosmosMeta.temperature.relationBV.points;
  return { colourOf: (bpRp) => starColour(relationTeff(points, bpRp)), colourOfBV: (bV) => starColour(relationTeff(pointsBV, bV)) };
}
const getter = (runtime) => async (key, url, responseType, fetchOptions = {}) => (await runtime.fetchResource({ key: `cosmos-probe-lod:${key}`, url: url.href, responseType, ttl: 0, staleTtl: 0, timeout: 300_000, retries: 1, fetchOptions })).data;

async function loadTiles() {
  const get = getter(createRequestRuntime({ cache: NO_CACHE }));
  const cosmosMeta = await get('meta', new URL('cosmos-meta.json', ASSETS), 'json');
  const meta = await get('tiles-json', new URL('tiles.json', TILES), 'json');
  const bin = await get('tiles-bin', new URL('tiles.bin', TILES), 'arrayBuffer');
  const { colourOf, colourOfBV } = coloursOf(cosmosMeta);
  return { meta, stars: readTiles(meta, bin, colourOf, colourOfBV) };
}

/** The tile requests of this page so far (Resource Timing): count, bytes on the wire (headers too) and bodies. */
function tileNetwork() {
  const list = performance.getEntriesByType('resource').filter((e) => /\/tmp\/cos-v2-0[36]\//.test(e.name));
  return { requests: list.length, transferBytes: list.reduce((s, e) => s + e.transferSize, 0), bodyBytes: list.reduce((s, e) => s + e.encodedBodySize, 0) };
}
/** What the last choice draws, as parts for drawnDigest: the near block whole, then every visible leaf (its first stars). */
function drawnParts(stars, choice) {
  const parts = []; let i = 0;
  stars.blocks.forEach((b, index) => {
    if (b.kind === 'near') { parts.push({ block: index, first: b.first, count: b.count, j: 0, f: 0 }); return; }
    const c = choice.choice[i]; i += 1; if (!c.visible) return;
    const L = levelsOf(b.count); parts.push({ block: index, first: b.first, count: c.f > 0 ? L[c.j + 1] : L[c.j], j: c.j, f: c.f });
  });
  return parts;
}
/** A message that stays on the screen (even with ?panel=0) and in the console: the server does not answer ranges with 206. */
function warnOnScreen(text) {
  console.warn(`COS-V2-06: ${text}`);
  const el = document.createElement('div'); el.id = 'probeRangeWarning'; el.textContent = `NO HTTP RANGE (206): ${text}`;
  Object.assign(el.style, { position: 'fixed', left: '12px', bottom: '12px', right: '12px', padding: '8px 12px', font: '600 15px/1.3 system-ui, sans-serif', color: '#fecaca', background: 'rgba(127, 29, 29, 0.9)', border: '1px solid #f87171', zIndex: 10 });
  document.body.append(el);
}

/**
 * COS-V2-06: the level format. The index (and cosmos-meta.json for the colours), the renderer with empty arrays, then per view
 * the ranges its choice needs. Returns { index, stars, r, loader, show(view) }: show loads what the view draws and sets it.
 */
async function openLevels({ canvas, backend, dpr, width, height, debug, certainty, budget, state, say, dust = true, dustPath = 'sun', densityView = false }) {
  const runtime = createRequestRuntime({ cache: NO_CACHE }); const get = getter(runtime);
  const cosmosMeta = await get('meta', new URL('cosmos-meta.json', ASSETS), 'json');
  const index = await get('levels-index', new URL('index.json', LEVELS), 'json');
  const { colourOf, colourOfBV } = coloursOf(cosmosMeta);
  if (!index.dust) say('WARNING: these tiles carry no dust (built without tmp/cos-v2-08b/extinction): ?dust=0 draws them as observed');
  // COS-V2-09: the camera line (the default with dust): the grid, the stars at their intrinsic values, the dust of each line on the GPU.
  const camera = dust && dustPath === 'camera';
  let dustGpu = null;
  if (camera) {
    const gridMeta = await get('dust-grid-json', new URL(`grid-${GRID_SIZE}.json`, DUST_GRID), 'json');
    if (gridMeta.format !== GRID_FORMAT) throw new Error(`dust grid: format ${gridMeta.format}, expected ${GRID_FORMAT}`);
    const bytes = await get('dust-grid', new URL(gridMeta.encodings.f16.file, DUST_GRID), 'arrayBuffer');
    dustGpu = { grid: makeGrid(gridMeta.n, decodeGrid(gridMeta, 'f16', bytes), gridMeta.half), halfBits: new Uint16Array(bytes), lut: colourTable(colourOf), steps: STEPS, meta: gridMeta };
    state.dustGrid = { n: gridMeta.n, voxelPc: gridMeta.voxelPc, bytes: bytes.byteLength, steps: STEPS };
  }
  const typical = camera ? typicalColourOf(cosmosMeta.temperature.relation.points) : null;
  // COS-V2-09b: with the camera line the stars stay as observed (08b); the correction of the camera line is computed on the GPU
  const out = starArrays(index.counts.stars); const sink = levelStarSink(index, out, starTables(colourOf), colourOfBV, { dust, camera: camera ? { typical } : null });
  const blocks = index.blocks.map((b, i) => ({ kind: b.kind, center: b.center, half: b.half, depth: b.depth, count: b.count, first: sink.firsts[i], protected: b.protected ?? 0 }));
  const stars = { count: index.counts.stars, ...out, blocks, dustRemoved: !dust };
  const summaries = index.blocks.map((b) => (b.kind === 'leaf' ? summaryOf(b) : null));
  const r = await createLodRenderer({ canvas, backend, dpr, width, height, debug, certainty, dust: dustGpu, densityView, sphereRadius: index.tiles?.radiusPc ?? null });
  r.setTiles(stars, { summaries, reference: false, loaded: index.blocks.map(() => 0) });
  const fetchRange = (file, start, end) => get(`levels:${file}:${start}-${end}`, new URL(file, LEVELS), 'arrayBuffer', { headers: { Range: `bytes=${start}-${end - 1}` }, cache: 'no-store' });
  const fetchWhole = (file) => get(`levels:${file}:whole`, new URL(file, LEVELS), 'arrayBuffer', { cache: 'no-store' });
  const loader = createLevelLoader({
    index, fetchRange, fetchWhole,
    onLight: (b, bytes) => {
      const blk = index.blocks[b];
      summaries[b].sums = decodeLight(bytes, blk.levels.length, blk.lightFrom, dust ? 'observed' : 'dustRemoved');
      // COS-V2-09b: the camera line corrects the observed summed light and clips it at the light with the dust taken away
      if (camera) summaries[b].sumsRemoved = decodeLight(bytes, blk.levels.length, blk.lightFrom, 'dustRemoved');
    },
    onRecords: (b, from, bytes) => { const { count } = sink.put(b, from, bytes); r.refresh(b, from, from + count); },
    onNote: (text) => { state.rangeFallback = text; say(`WARNING: ${text}`); warnOnScreen(text); },
  });
  const nearIndex = index.blocks.findIndex((b) => b.kind === 'near');
  const leafIndex = []; index.blocks.forEach((b, i) => { if (b.kind === 'leaf') leafIndex.push(i); });
  /** Loads what `view` draws within the budget, then sets the drawing. Returns the choice (missing stars and light must be 0). */
  async function show(view) {
    r.setCamera(view); const first = r.update('lod', budget); // the choice needs only the index
    const wants = new Map(); if (nearIndex >= 0) wants.set(nearIndex, { stars: index.blocks[nearIndex].count, light: false });
    first.choice.forEach((c, i) => { const b = index.blocks[leafIndex[i]]; const w = wantOf(c, b.levels, b.count); if (w.stars > 0 || w.light) wants.set(leafIndex[i], w); });
    const loaded = await loader.ensure(wants);
    const c = r.update('lod', budget);
    return { ...c, requests: loaded.requests };
  }
  /** COS-V2-07: the Gaia DR4 source_id of star k, one range of 8 bytes of tiles-check.bin (only once ranges are known to work). */
  async function sourceIdOf(k) {
    if (loader.mode !== 'range') return null;
    const buf = await fetchRange('tiles-check.bin', k * 8, k * 8 + 8);
    if (buf.byteLength !== 8) return null;
    const id = new DataView(buf).getBigInt64(0, true); return id === 0n ? null : id.toString();
  }
  return { index, stars, r, loader, show, sourceIdOf };
}

/** COS-V2-07: the legend of the certainty drawing (from JS: the page is not changed), bottom left; stays with ?panel=0. */
/** COS-V2-09, ?dustview=density: the label of the haze, always on the screen (top centre), so it is never taken for light. */
function showDensityLabel() {
  const el = document.createElement('div'); el.id = 'probeDensityLabel'; el.textContent = DENSITY_LABEL;
  Object.assign(el.style, { position: 'fixed', left: '50%', top: '12px', transform: 'translateX(-50%)', padding: '6px 14px', font: '600 15px/1.3 system-ui, sans-serif', color: '#0b1a10', background: 'rgb(38, 255, 89)', borderRadius: '6px', zIndex: 10, pointerEvents: 'none' });
  document.body.append(el);
}
/**
 * COS-V2-09c: what the dust parameters draw on a backend. The camera line needs compute passes (WebGPU): on WebGL2 the dust is the
 * Sun-star line of COS-V2-08b (every star as observed; no grid, no density view), said in the legend, never an error.
 * Returns { dustMode: 'camera' | 'sun' | 'sunWebgl2' | 'off', dustPath: 'camera' | 'sun', densityView, note }.
 */
export function dustPlan(backend, { dust, dustPath, densityView }) {
  if (!dust || dustPath === 'sun') {
    if (densityView) throw new Error('?dustview=density draws the grid of the camera line: not with ?dust=0 or ?dustpath=sun');
    return { dustMode: dust ? 'sun' : 'off', dustPath, densityView: false, note: null };
  }
  if (backend !== 'webgpu') {
    return { dustMode: 'sunWebgl2', dustPath: 'sun', densityView: false,
      note: `the dust of the camera line needs WebGPU (compute passes): on ${backend} the dust is that of the Sun-star line (08b)${densityView ? '; ?dustview=density is not drawn' : ''}` };
  }
  return { dustMode: 'camera', dustPath: 'camera', densityView, note: null };
}
/** COS-V2-09: the dust line of the legend for a mode ('camera' | 'sun' | 'sunWebgl2' | 'off'). */
export function dustLegend(mode) {
  if (mode === 'camera') return `dust: along the line from the camera to each star (Edenhofer et al. 2024, ${(2 * GRID_HALF / GRID_SIZE).toFixed(1)} pc grid${CAMERA_PATH_APPROXIMATE ? `; an approximation of the map: ${CAMERA_PATH_ERROR_WORDS}` : ''}; ?dustpath=sun: as seen from the Sun; ?dust=0: taken away)`;
  if (mode === 'sun') return 'dust: as seen from the Sun (away from the Sun an approximation; ?dust=0: taken away)';
  if (mode === 'sunWebgl2') return 'dust as seen from the Sun (WebGL2): each star dimmed and reddened by the dust between the Sun and it (Edenhofer et al. 2024); away from the Sun an approximation; ?dust=0: taken away';
  return 'dust TAKEN AWAY: intrinsic brightness and colour (Edenhofer et al. 2024)';
}
function showLegend(certainty, dust = null) {
  const el = document.createElement('div'); el.id = 'probeLegend';
  const dustLine = dust === null ? '' : `<div style="color:#9ca3af;margin-top:4px">${dustLegend(dust)}</div>`;
  Object.assign(el.style, { position: 'fixed', left: '12px', bottom: '12px', padding: '8px 12px', font: '13px/1.5 system-ui, sans-serif', color: '#e5e7eb', background: 'rgba(10, 12, 20, 0.8)', border: '1px solid #374151', borderRadius: '6px', zIndex: 9, pointerEvents: 'none' });
  if (!certainty) { el.innerHTML = `<div>certainty=0: every star a streak of its 68 % distance interval (the drawing before COS-V2-07)</div>${dustLine}`; document.body.append(el); return; }
  const svg = (body) => `<svg width="14" height="14" viewBox="0 0 14 14" style="vertical-align:-2px;margin-right:6px">${body}</svg>`;
  el.innerHTML = `<div>${svg('<circle cx="7" cy="7" r="2.2" fill="#fff"/>')}sharp = distance measured to better than 5 %</div>`
    + `<div>${svg('<defs><radialGradient id="probeSoft"><stop offset="0" stop-color="#fff" stop-opacity="0.7"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><circle cx="7" cy="7" r="6.5" fill="url(#probeSoft)"/>')}soft = less certain</div>`
    + `<div>${svg('<circle cx="7" cy="7" r="5.5" fill="none" stroke="#ebeef5" stroke-width="1.5"/>')}ring = a measurement is missing (click to see which)</div>`
    + '<div style="color:#9ca3af;margin-top:4px">click a star: its distance interval as a streak towards Earth</div>' + dustLine;
  document.body.append(el);
}

/**
 * COS-V2-07: click picking on the drawn stars. A click on a star (the brightest within PICK_RADIUS_PX, not fainter than PICK_MAX_MAG) sets its streak and the box (bottom right)
 * with its name or ID; a click in empty space hides both. window.__probeSelect does the same for the runner.
 */
function enablePicking({ r, stars, canvas, width, height, view: firstView, nonGaia, sourceIdOf, state, show = null, certainty = false, incomplete = [] }) {
  const incompleteOf = (entry) => (entry ? (incomplete ?? []).find((x) => x.name === entry.key || x.name === entry.mainId) ?? null : null);
  let view = firstView;
  // COS-V2-07b: the rings of the stars whose uncertainty is unknown, an annotation on a 2D layer over the image (never light).
  const layer = document.createElement('canvas'); layer.id = 'probeAnnotations';
  const ratio = window.devicePixelRatio || 1; layer.width = Math.round(width * ratio); layer.height = Math.round(height * ratio);
  Object.assign(layer.style, { position: 'fixed', left: '0', top: '0', width: `${width}px`, height: `${height}px`, pointerEvents: 'none', zIndex: 8 });
  document.body.append(layer);
  function drawRings() {
    const ctx = layer.getContext('2d'); ctx.setTransform(ratio, 0, 0, ratio, 0, 0); ctx.clearRect(0, 0, width, height);
    if (!certainty) { state.rings = []; return; }
    const marks = ringMarks({ stars, ranges: r.drawnRanges(), vp: r.viewProjection(), width, height, nonGaia });
    ctx.strokeStyle = RING_ANNOTATION.colour; ctx.lineWidth = RING_ANNOTATION.lineWidthPx;
    for (const m of marks) { ctx.beginPath(); ctx.arc(m.x, m.y, RING_ANNOTATION.radiusPx, 0, 2 * Math.PI); ctx.stroke(); }
    state.rings = marks;
  }
  drawRings();
  const box = document.createElement('div'); box.id = 'probeSelection';
  Object.assign(box.style, { position: 'fixed', right: '12px', bottom: '12px', maxWidth: '560px', padding: '8px 12px', font: '13px/1.45 system-ui, sans-serif', color: '#fde68a', background: 'rgba(10, 12, 20, 0.85)', border: '1px solid #b45309', borderRadius: '6px', zIndex: 9, display: 'none', pointerEvents: 'none' });
  document.body.append(box);
  const byPlace = new Map(); for (const e of nonGaia ?? []) byPlace.set(`${e.block}:${e.index}`, e);
  const blockOf = (k) => { let b = -1; stars.blocks.forEach((bl, i) => { if (k >= bl.first && k < bl.first + bl.count) b = i; }); return b; };
  const frame = () => ({ stars, ranges: r.drawnRanges(), vp: r.viewProjection(), width, height, eye: view.position });
  let token = 0;
  async function choose(k) {
    token += 1; const mine = token;
    if (k === null || k === undefined) { r.setSelection(null); box.style.display = 'none'; r.render(); state.selection = null; return null; }
    const facts = starFacts(stars, k); const b = blockOf(k); const entry = byPlace.get(`${b}:${k - stars.blocks[b].first}`) ?? null;
    r.setSelection(facts.streak ? { near: facts.streak.near, far: facts.streak.far } : null); r.render();
    let lines = describeStar(facts, { nonGaia: entry, incomplete: incompleteOf(entry) }); box.textContent = ''; box.style.display = 'block';
    const paint = () => { box.replaceChildren(...lines.map((t, i) => Object.assign(document.createElement('div'), { textContent: t, style: i === 0 ? 'font-weight:600' : '' }))); };
    paint();
    const sourceId = !entry && sourceIdOf ? await sourceIdOf(k) : null;
    if (mine !== token) return null; // another choice came meanwhile
    if (sourceId) { lines = describeStar(facts, { sourceId }); paint(); }
    let streakPx = null; const { vp } = frame(); const at = projectPoint(vp, ...facts.position, width, height);
    if (facts.streak) { const a = projectPoint(vp, ...facts.streak.near, width, height); const c = projectPoint(vp, ...facts.streak.far, width, height); if (a && c) streakPx = Math.hypot(c.x - a.x, c.y - a.y); }
    state.selection = { k, block: b, nonGaia: entry?.key ?? null, sourceId, known: facts.known, distPc: facts.distPc, relErr: facts.relErr, streak: facts.streak, streakPx, screen: at ? { x: at.x, y: at.y } : null, lines };
    return state.selection;
  }
  canvas.addEventListener('click', (ev) => { const hit = pickStar({ ...frame(), x: ev.clientX, y: ev.clientY }); choose(hit ? hit.k : null); });
  window.__probeSelect = async (arg) => {
    if (arg === null) return choose(null);
    if (arg === 'auto') { const best = longestStreak(frame()); return best ? choose(best.k) : null; }
    if (typeof arg?.k === 'number') return choose(arg.k);
    const hit = pickStar({ ...frame(), x: arg.x, y: arg.y }); return choose(hit ? hit.k : null);
  };
  /**
   * For the runner (level format): turns the camera from where it is towards star k (field fovDeg), loads what that view draws
   * and draws it; the choice is kept. To look at one star closely (the ring of a star whose uncertainty is unknown).
   */
  window.__probeLookAt = async (k, fovDeg = 3) => {
    if (!show) throw new Error('__probeLookAt needs the level format');
    const p = [stars.position[k * 3], stars.position[k * 3 + 1], stars.position[k * 3 + 2]]; const d = p.map((v, i) => v - view.position[i]);
    view = { position: view.position, forward: unit(d), fovDeg }; await show(view);
    if (state.selection?.k !== undefined) await choose(state.selection.k); else r.render();
    drawRings();
    const at = projectPoint(r.viewProjection(), ...p, width, height); return at ? { x: at.x, y: at.y } : null;
  };
  /** For the captures: the brightest drawn star with a large known uncertainty and a clear colour (probe-select.js brightestDiffuse). */
  window.__probeFindDiffuse = (opts = {}) => brightestDiffuse({ ...frame(), ...opts });
  /** COS-V2-08b, for the captures: the brightest drawn star whose dust matches (probe-select.js brightestWithDust: minAg, flag). */
  window.__probeFindDust = (opts = {}) => brightestWithDust({ ...frame(), ...opts });
  /** For the runner: star k of a star not from Gaia (its key), when it is drawn now; null otherwise (not loaded or not in view). */
  window.__probeKeyOf = (key) => {
    const e = (nonGaia ?? []).find((x) => x.key === key); if (!e) return null;
    const k = stars.blocks[e.block].first + e.index;
    return r.drawnRanges().some((p) => k >= p.first && k < p.first + p.count) ? k : null;
  };
  /** For the runner: a point of the screen with no clickable star (PICK_MAX_MAG) within PICK_RADIUS_PX (a click there clears), or null. */
  window.__probeEmptySpot = () => {
    const { ranges, vp } = frame(); const cell = PICK_RADIUS_PX; const cw = Math.ceil(width / cell); const ch = Math.ceil(height / cell);
    const used = new Uint8Array(cw * ch);
    for (const part of ranges) for (let k = part.first; k < part.first + part.count; k += 1) {
      if (apparentMag(stars, k, view.position) > PICK_MAX_MAG && missingOf(stars, k).length === 0) continue; // ring stars answer clicks too
      const p = projectPoint(vp, stars.position[k * 3], stars.position[k * 3 + 1], stars.position[k * 3 + 2], width, height);
      if (p && p.x >= 0 && p.x < width && p.y >= 0 && p.y < height) used[Math.floor(p.y / cell) * cw + Math.floor(p.x / cell)] = 1;
    }
    for (let y = 2; y < ch - 2; y += 1) for (let x = 2; x < cw - 2; x += 1) {
      let free = true; for (let dy = -1; dy <= 1 && free; dy += 1) for (let dx = -1; dx <= 1; dx += 1) if (used[(y + dy) * cw + x + dx]) { free = false; break; }
      if (free) return { x: Math.round((x + 0.5) * cell), y: Math.round((y + 0.5) * cell) };
    }
    return null;
  };
}

/** Frame times of the current drawing: render + wait for the GPU, as ?auto=1. COS-V2-09b: also the GPU time of the compute passes. */
async function frameTimes(r, update, frames) {
  r.render(); await r.finish();
  for (let k = 0; k < WARM; k += 1) { update(); r.render(); await r.finish(); }
  await r.gpuMs(); await r.gpuComputeMs?.();
  const wall = []; const cpu = []; const enc = [];
  for (let k = 0; k < frames; k += 1) {
    const a = performance.now(); update(); const b = performance.now(); r.render(); const c = performance.now(); await r.finish();
    wall.push(performance.now() - a); cpu.push(b - a); enc.push(c - b); // enc: the JavaScript of render() (three's encoding, the compute passes)
  }
  await r.gpuMs(); await r.gpuComputeMs?.();
  const gpu = []; const compute = [];
  for (let k = 0; k < GPU_FRAMES; k += 1) {
    update(); r.render(); await r.finish(); const ms = await r.gpuMs(); if (ms !== null) gpu.push(ms);
    if (r.gpuComputeMs) { const cs = await r.gpuComputeMs(); compute.push(cs ?? 0); }
  }
  return { wall: frameStats(wall), cpuChoice: frameStats(cpu), cpuRender: frameStats(enc), gpu: frameStats(gpu), gpuCompute: compute.length ? frameStats(compute) : null };
}
/** COS-V2-09b, ?moving=1: the slow orbit of the moving measurement. */
export const ORBIT_PC = 5; export const ORBIT_FRAMES = 240;
export function orbitView(view, step) {
  const a = (2 * Math.PI * step) / ORBIT_FRAMES;
  return { ...view, position: [view.position[0] + ORBIT_PC * Math.cos(a), view.position[1] + ORBIT_PC * Math.sin(a), view.position[2]] };
}

export async function runLod({ q, say, state, $ }) {
  const backend = q.get('backend') === 'webgl2' ? 'webgl2' : 'webgpu';
  const mode = q.get('lod') === '0' ? 'all' : 'lod';
  const budget = Math.max(1000, Number(q.get('budget')) || DEFAULT_BUDGET);
  const FRAMES = Math.max(10, Number(q.get('frames')) || 90);
  const canvas = $('probeStage');
  const width = innerWidth; const height = innerHeight; const dpr = Math.min(Math.round((devicePixelRatio || 1) * 100) / 100, 2);
  const format = q.get('format') === 'levels' ? 'levels' : 'planes';
  const measure = q.get('measure') === '1';
  const aim = (q.get('aim') ?? '').split(',').map(Number);
  const aimed = aim.length === 2 && aim.every(Number.isFinite) ? aimView(aim[0], aim[1], Number(q.get('fov')) || 50) : null;
  const viewName = aimed ? `aim ${aim[0]},${aim[1]}` : LOD_VIEWS[q.get('view')] || DUST_VIEWS[q.get('view')] ? q.get('view') : 'near';
  const viewOf = (name) => (aimed && name === viewName ? aimed : LOD_VIEWS[name] ?? DUST_VIEWS[name]);
  const certainty = q.get('certainty') !== '0';
  const dust = q.get('dust') !== '0';
  // COS-V2-09: ?dustpath=sun (the drawing of COS-V2-08b) | camera (the default); ?dustview=density (the haze, with the camera line).
  // COS-V2-09c: on WebGL2 the camera line falls back to the Sun line (dustPlan), said in the legend and the log.
  const plan = dustPlan(backend, { dust, dustPath: q.get('dustpath') === 'sun' ? 'sun' : 'camera', densityView: q.get('dustview') === 'density' });
  const { dustMode, dustPath, densityView } = plan;
  if (plan.note) { say(`NOTE: ${plan.note}`); state.dustNote = plan.note; }
  if (q.get('legend') !== '0') showLegend(certainty, format === 'levels' ? dustMode : null);
  if (densityView) showDensityLabel();
  performance.setResourceTimingBufferSize?.(100_000);
  if (format === 'levels' || measure) {
    // COS-V2-06: the level format (and, for the comparison, the same measurement on format /2).
    Object.assign(state, { task: 'COS-V2-06', mode: 'lod', budget, format, certainty, dust });
    if (aimed && format !== 'levels') throw new Error('?aim= needs ?format=levels');
    if (mode === 'all' || q.get('auto') === '1' || q.get('path') === '1') throw new Error('?format=levels / ?measure=1 draw one view with LOD: ?lod=0, ?auto=1 and ?path=1 need every star (format /2)');
    say(`COS-V2-06 probe · ${backend} · ${width}x${height} CSS px, DPR ${dpr} · format ${format === 'levels' ? 'levels (ranges)' : '/2 (whole file)'} · view ${viewName} · budget ${budget.toLocaleString('en-US')}`);
    say(`LOCAL PROBE DATA (${format === 'levels' ? 'tmp/cos-v2-06' : 'tmp/cos-v2-03'}, not versioned): Gaia DR4 within 300 pc, parallax_over_error >= 5, and the stars of the app not from Gaia`);
    let r; let stars; let c; let loader = null; let nonGaia = null; let sourceIdOf = null; let levelShow = null; let levelIncomplete = [];
    if (format === 'levels') {
      say({ camera: `dust: as observed (08b, the Sun-star line) + the change the ${GRID_SIZE}^3 grid of the Edenhofer et al. 2024 map gives for the line from the camera (one step per voxel, at most ${STEPS}; computed again when the camera moves by more than ${MOVE_VOXELS} voxel; the summed light: the line to each octant)`,
        sun: 'dust: as observed (?dustpath=sun: the M_G and colour of every star hold the dust between the Sun and the star)',
        sunWebgl2: 'dust: as observed (WebGL2: the M_G and colour of every star hold the dust between the Sun and the star, 08b)',
        off: 'dust: TAKEN AWAY (?dust=0): intrinsic M_G0 = M_G - A_G and intrinsic colour, Edenhofer et al. 2024 3D map' }[dustMode]);
      state.dustMode = dustMode; state.densityView = densityView;
      const lv = await openLevels({ canvas, backend, dpr, width, height, debug: q.get('debug') === '1', certainty, budget, state, say, dust, dustPath, densityView });
      ({ r, stars, loader, sourceIdOf } = lv); nonGaia = lv.index.nonGaia; levelShow = lv.show; levelIncomplete = lv.index.nonGaiaChain?.incomplete ?? []; c = await lv.show(viewOf(viewName));
    } else {
      const loaded = await loadTiles(); stars = loaded.stars; nonGaia = loaded.meta.nonGaia;
      r = await createLodRenderer({ canvas, backend, dpr, width, height, debug: q.get('debug') === '1', certainty });
      r.setTiles(stars, { reference: false }); r.setCamera(viewOf(viewName)); c = r.update('lod', budget);
    }
    await r.compile(); r.render(); await r.finish();
    const firstFrameMs = performance.now(); // since the navigation started
    const net = tileNetwork(); const digest = drawnDigest(stars, drawnParts(stars, c));
    const m = { format, view: viewName, budget, firstFrameMs, network: net, loader: loader ? { mode: loader.mode, ...loader.stats } : null, rangeFallback: state.rangeFallback ?? null,
      drawn: { stars: c.stars, instances: c.instances, blobs: c.blobs, summedLight: c.summedLight, missing: c.missing, lightMissing: c.lightMissing, overBudget: c.overBudget }, digest };
    state.measure = m; state.info = r.info;
    say(`first complete frame at ${firstFrameMs.toFixed(0)} ms after navigation; tiles: ${net.requests} requests, ${net.transferBytes.toLocaleString('en-US')} bytes on the wire (${net.bodyBytes.toLocaleString('en-US')} of bodies)${loader ? `; loader: ${loader.mode}, ${loader.stats.requests} requests` : ''}`);
    say(`drawn: ${Math.round(c.stars).toLocaleString('en-US')} stars, ${c.instances.toLocaleString('en-US')} instances, ${c.blobs} light blobs; missing stars ${c.missing}, cubes without their light ${c.lightMissing}; digest ${digest.digest} (${digest.stars.toLocaleString('en-US')} stars)`);
    if (measure) {
      state.status = 'measuring';
      // COS-V2-07: the light of the frame summed over its pixels, to compare ?certainty=1 with ?certainty=0.
      m.certainty = certainty; const light = await r.screenLight(); m.light = { total: light.total, rgb: light.rgb, max: light.max, target: light.type };
      say(`light of the frame (certainty ${certainty ? 1 : 0}): ${light.total.toFixed(2)} (${light.type} target)`);
      if (dustMode === 'camera' && !densityView) {
        // COS-V2-09, the conservation: the frame with the dust and without it (the same stars, the switch only), on the GPU and as the
        // CPU predicts it from the same model: absorption only, so (with dust) = (without dust) x the transmission of the frame.
        const light = async (on) => { r.setDustOn(on); r.update('lod', budget); const g = await r.screenLight(); return { gpu: g.total, cpu: r.predictLight() }; };
        const on = await light(true); const off = await light(false); r.setDustOn(true); r.update('lod', budget);
        m.conservation = { gpuWith: on.gpu, gpuWithout: off.gpu, gpuTransmission: on.gpu / off.gpu, cpuWith: on.cpu, cpuWithout: off.cpu, cpuTransmission: on.cpu.total / off.cpu.total,
          transmissionDiffPercent: 100 * (on.gpu / off.gpu / (on.cpu.total / off.cpu.total) - 1), gpuOverCpuWith: on.gpu / on.cpu.total, gpuOverCpuWithout: off.gpu / off.cpu.total };
        say(`conservation: transmission of the frame GPU ${m.conservation.gpuTransmission.toFixed(4)}, CPU ${m.conservation.cpuTransmission.toFixed(4)} (${m.conservation.transmissionDiffPercent.toFixed(2)} %)`);
        m.conservation.blobsClipped = r.dustStats.blobsClipped;
        // COS-V2-09b: the camera pass from the Sun must give 08b exactly (read back from the GPU)
        m.sunExact = await r.checkSunExact();
        say(`camera at the Sun: ${m.sunExact.stars} stars with dust, A_G not equal to 08b: ${m.sunExact.agNotZero}, colour not equal: ${m.sunExact.colourNotEqual}`);
      }
      if (densityView) {
        // COS-V2-09b: the haze only inside the sphere of the stars: its light in the squares of the screen that look past the sphere
        m.densityOutside = await r.densityOutside();
        say(`density view: ${m.densityOutside.outside} squares look past the sphere of ${m.densityOutside.radius} pc, ${m.densityOutside.outsideLit} of them lit by the haze (light ${m.densityOutside.hazeOutside}); haze inside: ${m.densityOutside.hazeInside.toFixed(1)}`);
      }
      const f = (s) => (s ? `${s.median.toFixed(2)} / ${s.p95.toFixed(2)}` : '–');
      const view0 = viewOf(viewName); const passes = () => r.dustStats?.cameraPasses ?? 0;
      const p0 = passes(); m.frames = await frameTimes(r, () => r.update('lod', budget), FRAMES); m.frames.cameraPasses = passes() - p0;
      say(`still: frame ${f(m.frames.wall)} ms (choice on the CPU ${f(m.frames.cpuChoice)}), GPU ${f(m.frames.gpu)} ms, compute ${f(m.frames.gpuCompute)} ms, camera passes ${m.frames.cameraPasses}`);
      if (q.get('moving') === '1') {
        // COS-V2-09b: a slow scripted orbit (ORBIT_PC around the view's place, one turn in ORBIT_FRAMES frames, the same direction of view)
        let step = 0; const p1 = passes(); let staleMax = 0; let framesStale = 0;
        m.moving = await frameTimes(r, () => {
          step += 1; r.setCamera(orbitView(view0, step)); r.update('lod', budget);
          const st = r.dustStats; if (st?.absorbStale > 0) { framesStale += 1; staleMax = Math.max(staleMax, st.absorbStale); } // COS-V2-09c
        }, FRAMES);
        if (r.dustStats) m.dustAbsorb = { perFrame: ABSORB_PER_FRAME, staleMax, framesStale, weight: r.dustStats.weight ?? null };
        m.moving.cameraPasses = passes() - p1; m.moving.orbit = { radiusPc: ORBIT_PC, framesPerTurn: ORBIT_FRAMES, pcPerFrame: (2 * Math.PI * ORBIT_PC) / ORBIT_FRAMES };
        say(`moving: frame ${f(m.moving.wall)} ms (choice on the CPU ${f(m.moving.cpuChoice)}), GPU ${f(m.moving.gpu)} ms, compute ${f(m.moving.gpuCompute)} ms, camera passes ${m.moving.cameraPasses}`);
        r.setCamera(view0); r.update('lod', budget);
      }
      state.status = 'done';
    } else {
      state.status = 'drawn'; state.drawn = { view: viewName, mode: 'lod', format, certainty, dust, dustMode, densityView, stars: c.stars, instances: c.instances, blobs: c.blobs, overBudget: c.overBudget ?? false, missing: c.missing, lightMissing: c.lightMissing };
      enablePicking({ r, stars, canvas, width, height, view: viewOf(viewName), nonGaia, sourceIdOf, state, show: levelShow, certainty, incomplete: levelIncomplete });
    }
    return;
  }
  Object.assign(state, { task: 'COS-V2-03', mode, budget });
  say(`COS-V2-03 level-of-detail probe · ${backend} · ${width}x${height} CSS px, DPR ${dpr} · ${mode === 'lod' ? `LOD on, budget ${budget.toLocaleString('en-US')} stars` : 'LOD off: every star'}`);
  say('LOCAL PROBE DATA (tmp/cos-v2-03, not versioned): Gaia DR4 within 300 pc, parallax_over_error >= 5, and the stars of the app not from Gaia (Hipparcos, GCNS missing list, Kervella)');
  const t0 = performance.now();
  const { meta, stars } = await loadTiles();
  const tLoad = performance.now();
  const r = await createLodRenderer({ canvas, backend, dpr, width, height, debug: q.get('debug') === '1', certainty });
  r.setTiles(stars);
  const tReady = performance.now();
  state.info = { ...r.info, stars: stars.count, near: meta.counts.near, nonGaia: meta.counts.nonGaia ?? 0, unresolvedLight: UNRESOLVED_LIGHT, loadMs: tLoad - t0, prepareMs: tReady - tLoad };
  say(`stars: ${stars.count.toLocaleString('en-US')} in ${meta.counts.blocks} blocks (${meta.counts.near} within 25 pc, always stars); load ${(tLoad - t0).toFixed(0)} ms, sums ${(tReady - tLoad).toFixed(0)} ms`);
  say(`renderer: ${r.backend}; adapter ${JSON.stringify(r.info.adapter)}; light measured in a ${r.info.floatTarget} target`);

  const choose = (m, view, b = budget) => { r.setCamera(view); return r.update(m, b); };
  const describe = (c) => (c.mode === 'all' ? `every star (${c.stars.toLocaleString('en-US')})` : `${Math.round(c.stars).toLocaleString('en-US')} stars (${c.instances.toLocaleString('en-US')} instances, mandatory ${Math.round(c.mandatory).toLocaleString('en-US')}${c.overBudget ? ', OVER BUDGET' : ''}), ${c.blobs} light blobs`);

  if (q.get('path') === '1') {
    // From outside the sphere to the Sun, looking at it: distances in geometric steps, 700 pc .. 2.4 pc.
    state.status = 'measuring'; state.path = [];
    choose('all', LOD_VIEWS.outside); await r.compile();
    const steps = pathViews();
    for (let k = 0; k < PATH_STEPS; k += 1) {
      const { distancePc: d, view } = steps[k];
      const all = (choose('all', view), await r.screenLight()); const lod = choose('lod', view); const l = await r.screenLight();
      const row = { k, distancePc: d, all: all.total, lod: l.total, ratio: l.total / all.total, misplacedPercent: 100 * misplacedShare(l.tiles, all.tiles), stars: lod.stars, instances: lod.instances, blobs: lod.blobs, summedPercent: (100 * (lod.summedLight[0] + lod.summedLight[1] + lod.summedLight[2])) / l.total };
      if (k > 0) { const p = state.path[k - 1]; row.ratioStepPercent = 100 * (row.ratio / p.ratio - 1); row.allStepPercent = 100 * (row.all / p.all - 1); row.lodStepPercent = 100 * (row.lod / p.lod - 1); }
      state.path.push(row);
      say(`${d.toFixed(1).padStart(6)} pc: LOD/all ${row.ratio.toFixed(5)}, misplaced ${row.misplacedPercent.toFixed(2)} %, summed ${row.summedPercent.toFixed(1)} %, ${Math.round(row.stars)} stars, ${row.blobs} blobs`);
    }
    state.status = 'done';
    return;
  }
  if (q.get('auto') === '1') {
    state.status = 'measuring'; state.views = {};
    for (const [name, view] of Object.entries(LOD_VIEWS)) {
      const entry = {}; state.views[name] = entry;
      choose('all', view); await r.compile();
      const all = await r.screenLight();
      entry.lightByBudget = [];
      for (const b of [...new Set([budget, ...LIGHT_BUDGETS])]) {
        const lod = choose('lod', view, b); await r.compile(); const lodLight = await r.screenLight(); const near25 = r.summedNearerThan(stars, 25);
        const row = { budget: b, all: all.total, lod: lodLight.total, diffPercent: (100 * (lodLight.total - all.total)) / all.total, misplacedPercent: 100 * misplacedShare(lodLight.tiles, all.tiles), summedShareOfLodPercent: (100 * (lod.summedLight[0] + lod.summedLight[1] + lod.summedLight[2])) / lodLight.total,
          allRgb: all.rgb, lodRgb: lodLight.rgb, cpuSummed: lod.summedLight, target: all.type, maxPixel: [all.max, lodLight.max], near25,
          choice: { stars: lod.stars, instances: lod.instances, mandatory: lod.mandatory, overBudget: lod.overBudget, blobs: lod.blobs, kappa: lod.kappa } };
        entry.lightByBudget.push(row);
        if (b === budget) { entry.light = row; entry.near25 = near25; entry.choice = row.choice; }
        say(`${name} budget ${b.toLocaleString('en-US')}: light LOD ${lodLight.total.toFixed(1)} vs all ${all.total.toFixed(1)}: ${row.diffPercent >= 0 ? '+' : ''}${row.diffPercent.toFixed(2)} % (summed light ${row.summedShareOfLodPercent.toFixed(1)} % of the frame); ${describe(lod)}; summed stars nearer than 25 pc: ${near25.found} of ${near25.summedStars.toLocaleString('en-US')}; summed stars not from Gaia: ${near25.protectedSummed}`);
      }
      for (const m of ['lod', 'all']) {
        choose(m, view); r.render(); await r.finish();
        for (let k = 0; k < WARM; k += 1) { r.update(m, budget); r.render(); await r.finish(); }
        await r.gpuMs();
        const wall = []; const cpu = [];
        for (let k = 0; k < FRAMES; k += 1) {
          const a = performance.now(); r.update(m, budget); const b = performance.now(); r.render(); await r.finish();
          wall.push(performance.now() - a); cpu.push(b - a);
        }
        await r.gpuMs();
        const gpu = [];
        for (let k = 0; k < GPU_FRAMES; k += 1) { r.update(m, budget); r.render(); await r.finish(); const ms = await r.gpuMs(); if (ms !== null) gpu.push(ms); }
        entry[m] = { wall: frameStats(wall), cpuChoice: frameStats(cpu), gpu: frameStats(gpu) };
        const f = (s) => (s ? `${s.median.toFixed(2)} / ${s.p95.toFixed(2)}` : '–');
        say(`  ${m === 'lod' ? 'LOD on ' : 'LOD off'}: frame ${f(entry[m].wall)} ms (choice on the CPU ${f(entry[m].cpuChoice)}), GPU ${f(entry[m].gpu)} ms`);
      }
    }
    choose(mode, LOD_VIEWS.near); r.render();
    state.status = 'done';
    return;
  }
  const c = choose(mode, LOD_VIEWS[viewName]); await r.compile(); r.render(); await r.finish();
  state.status = 'drawn'; state.drawn = { view: viewName, mode, certainty, stars: c.stars, instances: c.instances, blobs: c.blobs, overBudget: c.overBudget ?? false };
  say(`drawn: view ${viewName}, ${describe(c)}`);
  enablePicking({ r, stars, canvas, width, height, view: LOD_VIEWS[viewName], nonGaia: meta.nonGaia, sourceIdOf: null, state, certainty, incomplete: meta.nonGaiaChain?.incomplete ?? [] });
}
