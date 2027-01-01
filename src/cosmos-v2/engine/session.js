// COS-V2-10: the session of the level format, shared by the lab probe (src/lab/cosmos-probe/probe-lod-app.js) and the v2 app
// (living-cosmos-v2.html, src/cosmos-v2/app/). Moved here from probe-lod-app.js unchanged in what it does: the index and the colours,
// the renderer, the loader of ranges, the dust plan and its legend, the measured frame times. NOT DEPLOYED (the engine of Living
// Cosmos v2, COS-V2-10). The places of the data are parameters (urls): the probe passes its own, the app those of its config.
import { createRequestRuntime } from '../../core/runtime/request-runtime.js';
import { relationTeff } from '../../cosmos/cosmos-data.js';
import { atTableEnd, starColour } from '../../cosmos/cosmos-colour.js';
import { frameStats } from './math.js';
import { starArrays, starTables } from './tiles.js';
import { createLodRenderer } from './lod.js';
import { paddedStars } from './star-groups.js';
import { levelsOf } from './lod-math.js';
import { FLUX_LIGHT_FORMAT, FLUX_PER_LEVEL, decodeFluxLight } from './light.js';
import { createLevelLoader, decodeLight, levelStarSink, planRanges, summaryOf, wantOf } from './levels.js';
import { createTierStars, cubeFile } from './tier-stars.js'; import { tiersOfCube } from './tiers.js';
import { createTurns } from './turns.js';
import { CAMERA_PATH_APPROXIMATE, CAMERA_PATH_ERROR_WORDS, GRID_FORMAT, GRID_HALF, GRID_SIZE, STEPS, colourTable, decodeGrid, makeGrid, typicalColourOf } from './dust-grid.js';

/** No cache: every answer is read again (as cosmos-app.js). */
export const NO_CACHE = Object.freeze({ get: async () => null, set: async (key, value, meta = {}) => ({ key, value, storedAt: Date.now(), ...meta }), touch: async () => null });
export const WARM_FRAMES = 10; export const GPU_FRAMES = 20;

/** COS-02: the colour from BP-RP only (the relation of cosmos-meta.json), neutral without it; COS-V2-04: the Hipparcos stars (no BP-RP) from their B-V, through relationBV, as the app does. COS-V2-17b: beyond an end of the table the colour of that end; grey only without a colour. */
export function coloursOf(cosmosMeta) {
  const points = cosmosMeta.temperature.relation.points; const pointsBV = cosmosMeta.temperature.relationBV.points;
  return { colourOf: (bpRp) => starColour(relationTeff(points, atTableEnd(points, bpRp))), colourOfBV: (bV) => starColour(relationTeff(pointsBV, atTableEnd(pointsBV, bV))) };
}
/** A getter over the shared request runtime (no cache): (key, url, responseType, fetchOptions) -> the data. */
export const getter = (runtime, prefix = 'cosmos-probe-lod') => async (key, url, responseType, fetchOptions = {}) => (await runtime.fetchResource({ key: `${prefix}:${key}`, url: url.href, responseType, ttl: 0, staleTtl: 0, timeout: 300_000, retries: 1, fetchOptions })).data;

/** What the last choice draws, as parts for drawnDigest: the near block whole, then every visible leaf (its first stars). */
export function drawnParts(stars, choice) {
  const parts = []; let i = 0;
  stars.blocks.forEach((b, index) => {
    if (b.kind === 'near') { parts.push({ block: index, first: b.first, count: b.count, j: 0, f: 0 }); return; }
    const c = choice.choice[i]; i += 1; if (!c.visible) return;
    const L = levelsOf(b.count); parts.push({ block: index, first: b.first, count: c.f > 0 ? L[c.j + 1] : L[c.j], j: c.j, f: c.f });
  });
  return parts;
}

/**
 * COS-V2-06: the level format. The index (and cosmos-meta.json for the colours), the renderer with empty arrays, then per view
 * the ranges its choice needs. Returns { index, stars, r, loader, show(view), sourceIdOf(k) }: show loads what the view draws and sets it.
 * urls: { assets, levels, dustGrid } (URL objects of folders); onNote(text): the server does not answer ranges with 206.
 * COS-V2-10: shells (true: the renderer can hide the stars outside the tiers that are on, lod.js setShells); the probe never asks it.
 * COS-V2-12: light 'physical' (the app): flux added linearly (light.js), the sums of flux of the cubes from urls.fluxLight (one
 * small file; the compressed sums of the packs are then not asked for); 'compressed': the light of the probe, which still draws the sums of the packs. hdr: lod.js.
 * COS-V2-14: grouped (the app): every cube drawn by one command (lod.js); the star arrays are then a little longer (star-groups.js paddedStars).
 * COS-V2-15: app (the app; the probe never gives it): { get, range(name, start, end), whole(name), known() -> 'range' | 'whole' | null (app/data-files.js), r (the renderer,
 *   made before any list has come), dust (emptyDust(): its grid comes later), tierStars (stars-100.json) }.
 */
export async function openLevels({ urls, keyPrefix = 'cosmos-probe-lod', canvas, backend, dpr, width, height, debug, certainty, budget, state, say, onNote, dust = true, dustPath = 'sun', densityView = false, shells = false, light = 'compressed', hdr = 'auto', timestamps = true, grouped = false, app = null }) {
  const get = app?.get ?? getter(createRequestRuntime({ cache: NO_CACHE }), keyPrefix);
  const [cosmosMeta, index] = await Promise.all([get('meta', new URL('cosmos-meta.json', urls.assets), 'json'), get('levels-index', new URL('index.json', urls.levels), 'json')]);
  const { colourOf, colourOfBV } = coloursOf(cosmosMeta);
  if (!index.dust) say('WARNING: these tiles carry no dust (built without tmp/cos-v2-08b/extinction): ?dust=0 draws them as observed');
  // COS-V2-09: the camera line (the default with dust): the grid, the stars at their intrinsic values, the dust of each line on the GPU.
  const camera = dust && dustPath === 'camera';
  let dustGpu = null;
  if (camera && app) { dustGpu = app.dust; dustGpu.lut = colourTable(colourOf); } else if (camera) {
    const gridMeta = await get('dust-grid-json', new URL(`grid-${GRID_SIZE}.json`, urls.dustGrid), 'json');
    if (gridMeta.format !== GRID_FORMAT) throw new Error(`dust grid: format ${gridMeta.format}, expected ${GRID_FORMAT}`);
    const bytes = await get('dust-grid', new URL(gridMeta.encodings.f16.file, urls.dustGrid), 'arrayBuffer');
    dustGpu = { grid: makeGrid(gridMeta.n, decodeGrid(gridMeta, 'f16', bytes), gridMeta.half), halfBits: new Uint16Array(bytes), lut: colourTable(colourOf), steps: STEPS, meta: gridMeta };
    state.dustGrid = { n: gridMeta.n, voxelPc: gridMeta.voxelPc, bytes: bytes.byteLength, steps: STEPS };
  }
  const typical = camera ? typicalColourOf(cosmosMeta.temperature.relation.points) : null;
  // COS-V2-09b: with the camera line the stars stay as observed (08b); the correction of the camera line is computed on the GPU
  const out = starArrays(grouped ? paddedStars(index.counts.stars) : index.counts.stars); const sink = levelStarSink(index, out, starTables(colourOf), colourOfBV, { dust, camera: camera ? { typical } : null });
  const blocks = index.blocks.map((b, i) => ({ kind: b.kind, center: b.center, half: b.half, depth: b.depth, count: b.count, first: sink.firsts[i], protected: b.protected ?? 0 }));
  const stars = { count: index.counts.stars, ...out, blocks, dustRemoved: !dust };
  const summaries = index.blocks.map((b) => (b.kind === 'leaf' ? summaryOf(b) : null));
  const r = app?.r ?? await createLodRenderer({ canvas, backend, dpr, width, height, debug, certainty, dust: dustGpu, densityView, sphereRadius: index.tiles?.radiusPc ?? null, shells, light, hdr, timestamps, grouped });
  const physical = light === 'physical'; let unsummed = []; let lit = null;
  /** The sums of flux of the cubes (once). COS-V2-15: the app asks for them when a tier beyond the first is switched on: the first has no cube that is summed. */
  const loadLight = () => { lit ??= (async () => {
    const fm = await get('flux-light-json', new URL('flux-light.json', urls.fluxLight), 'json');
    if (fm.format !== FLUX_LIGHT_FORMAT || fm.perLevel !== FLUX_PER_LEVEL) throw new Error(`flux light: format ${fm.format}, expected ${FLUX_LIGHT_FORMAT}`);
    if (fm.levelsBuiltAt !== index.builtAt) throw new Error(`flux light: made for the level set of ${fm.levelsBuiltAt}, this one is of ${index.builtAt} (run tools/cosmos-v2/build-flux-light.mjs)`);
    const buf = await get('flux-light', new URL(fm.file, urls.fluxLight), 'arrayBuffer');
    index.blocks.forEach((b, i) => { if (b.kind !== 'leaf') return; summaries[i].sums = decodeFluxLight(buf, fm.blocks[i], b.levels.length, dust ? 'observed' : 'dustRemoved'); if (camera) summaries[i].sumsRemoved = decodeFluxLight(buf, fm.blocks[i], b.levels.length, 'dustRemoved'); });
    // the few stars (224) that must never go into the summed light (protected): there from the first loading on, or they would appear at once
    unsummed = index.blocks.flatMap((b, i) => { if (b.kind !== 'leaf') return []; let m = 0; while (Number.isNaN(summaries[i].sums[m * FLUX_PER_LEVEL])) m += 1; return b.levels[m] > 0 ? [[i, { stars: b.levels[m], light: false }]] : []; });
  })(); lit.catch(() => { lit = null; }); return lit; };
  if (physical && !app) await loadLight();
  r.setTiles(stars, { summaries, reference: false, loaded: index.blocks.map(() => 0) });
  const fetchRange = app?.range ?? ((file, start, end) => get(`levels:${file}:${start}-${end}`, new URL(file, urls.levels), 'arrayBuffer', { headers: { Range: `bytes=${start}-${end - 1}` }, cache: 'no-store' }));
  const fetchWhole = (file) => get(`levels:${file}:whole`, new URL(file, urls.levels), 'arrayBuffer', app ? {} : { cache: 'no-store' });
  const turns = createTurns({ ms: 6 }); // COS-V2-17b: for as long as the page is there
  const loader = createLevelLoader({
    index, fetchRange, fetchWhole, known: app?.known, room: app ? () => turns.pause() : null,
    onLight: (b, bytes) => {
      if (physical) return;
      const blk = index.blocks[b];
      summaries[b].sums = decodeLight(bytes, blk.levels.length, blk.lightFrom, dust ? 'observed' : 'dustRemoved');
      // COS-V2-09b: the camera line corrects the observed summed light and clips it at the light with the dust taken away
      if (camera) summaries[b].sumsRemoved = decodeLight(bytes, blk.levels.length, blk.lightFrom, 'dustRemoved');
    },
    onRecords: (b, from, bytes) => { const { count } = sink.put(b, from, bytes); r.refresh(b, from, from + count); },
    onNote,
  });
  const nearIndex = index.blocks.findIndex((b) => b.kind === 'near');
  const leafIndex = []; index.blocks.forEach((b, i) => { if (b.kind === 'leaf') leafIndex.push(i); });
  // ---- COS-V2-15: with only the first tier on, a cube brings only its stars inside it (stars-100: a third of the bytes of the cubes its edge cuts).
  const tierStars = app?.tierStars ? createTierStars({ meta: app.tierStars, index, whole: app.whole, put: (b, bits, records) => { const { count } = sink.putSome(b, bits, records, loader.have[b].stars); r.refresh(b, 0, count); } }) : null;
  const onlyFirst = (on) => tierStars !== null && on[0] && !on.slice(1).some(Boolean);
  async function ensure(wants) {
    if (!onlyFirst(r.tiersOn)) return loader.ensure(wants);
    const before = loader.stats.requests + tierStars.stats.requests; const part = []; const rest = new Map(); for (const [b, w] of wants) if (loader.have[b].stars < index.blocks[b].count && tierStars.holds(b)) part.push(b); else rest.set(b, w);
    await tierStars.ensure(part); if (rest.size) await loader.ensure(rest); return { requests: loader.stats.requests + tierStars.stats.requests - before };
  }
  /** Loads what `view` draws within the budget, then sets the drawing. Returns the choice (missing stars and light must be 0). */
  function wantsOf(view, stars) {
    r.setCamera(view); return wantsFor(r.update('lod', stars)); // the choice needs only the index
  }
  function wantsFor(first, nearHidden = r.nearHidden) {
    const wants = new Map(); if (nearIndex >= 0 && !nearHidden) wants.set(nearIndex, { stars: index.blocks[nearIndex].count, light: false });
    first.choice.forEach((c, i) => { const b = index.blocks[leafIndex[i]]; const w = wantOf(c, b.levels, b.count); if (physical) w.light = false; if (w.stars > 0 || w.light) wants.set(leafIndex[i], w); });
    return wants;
  }
  /** COS-V2-12b: loads what `view` will draw while the camera stays at `now` (a camera on its way there). */
  async function ahead(view, now, stars = budget) { const wants = wantsOf(view, stars); r.setCamera(now); r.update('lod', stars); await ensure(wants); }
  /** COS-V2-14: loads what the camera will draw at all these places (a flight), without moving it; the most any of them asks of every cube. */
  async function aheadAll(views, stars = budget) {
    const wants = new Map(unsummed);
    for (const v of views) for (const [b, w] of wantsFor(r.plan(v, stars))) { const old = wants.get(b); if (!old || w.stars > old.stars) wants.set(b, w); }
    return ensure(wants);
  }
  /**
   * COS-V2-15: what must be there before other tiers are switched on: the summed light, and, of the cubes in the view that hold only their stars of the
   * first tier, the stars the new choice draws. Then setTiers(on), at once: nothing that was drawn goes away.
   */
  async function readyFor(on, view, stars = budget) {
    if (!tierStars || onlyFirst(on)) return; await loadLight();
    const wants = new Map([...wantsFor(r.plan(view, stars, { on }), !on[0])].filter(([b]) => tierStars.held.has(b))); for (const [b, w] of unsummed) if (tierStars.held.has(b) && !wants.has(b)) wants.set(b, w); await loader.ensure(wants);
  }
  /** COS-V2-25: what these places draw with those tiers on, the most any of them asks of every cube. */
  function wantsAt(views, on, stars) {
    const wants = new Map(onlyFirst(on) ? [] : unsummed); for (const v of views) for (const [b, w] of wantsFor(r.plan(v, stars, { on }), !on[0])) { const old = wants.get(b); if (!old || w.stars > old.stars) wants.set(b, w); } return wants;
  }
  const byFile = (b) => tierStars.holds(b) && loader.have[b].stars < index.blocks[b].count;
  /** COS-V2-21: how many bytes the stars of these places would still bring with those tiers on (the ranges of the packs, from the index; nothing is asked for). */
  function costOf(views, on, stars = budget) {
    const wants = wantsAt(views, on, stars); if (onlyFirst(on)) for (const b of [...wants.keys()]) if (byFile(b)) wants.delete(b);
    return planRanges(index.blocks, loader.have, wants).reduce((s, x) => s + x.end - x.start, 0);
  }
  /** COS-V2-25: the files of the first tier alone (stars-100) these places would read, by name; none with another tier on. */
  const filesOf = (views, on, stars = budget) => (onlyFirst(on) ? [...wantsAt(views, on, stars).keys()].filter((b) => byFile(b) && !tierStars.held.has(b)).map(cubeFile) : []);
  /**
   * COS-V2-25: everything these places draw with those tiers on, here before they are switched on: a depth is never half there. still() false: nothing more is asked for.
   * The first tier alone has files of its own, which take the place of what is drawn: they come after it (aheadAll).
   */
  async function allFor(on, views, stars = budget, still = () => true) {
    if (onlyFirst(on)) return; try { await loadLight(); } catch (e) { throw Object.assign(new Error(e.message, { cause: e }), { light: true }); } if (still()) try { await loader.ensure(wantsAt(views, on, stars), { still, most: 12 }); } catch (e) { throw Object.assign(e, { missing: e.blocks && !e.none ? tiersOf(e.blocks, on) : missingOf(views, on, stars) }); }
  }
  const tiersOf = (list, on) => { const out = on.map(() => false); for (const b of list) for (const i of tiersOfCube(index.blocks[b].center, index.blocks[b].half)) if (on[i]) out[i] = true; return out; };
  /** COS-V2-25: the tiers with stars these places draw that are not here (booleans). */
  function missingOf(views, on, stars = budget) {
    return tiersOf([...wantsAt(views, on, stars)].filter(([b, w]) => loadedOf(b) < w.stars).map(([b]) => b), on);
  }
  function setTiers(on) {
    r.setShells(on); if (!tierStars || onlyFirst(on)) return;
    for (const b of tierStars.held) r.setLoaded(b, loader.have[b].stars); tierStars.forget();
  }
  /** COS-V2-14: loads the whole cube of star k; returns its stars as [first, end). */
  async function loadCubeOf(k) { let b = blocks.length - 1; while (blocks[b].first > k) b -= 1; await loader.ensure(new Map([[b, { stars: blocks[b].count, light: false }]])); return [blocks[b].first, blocks[b].first + blocks[b].count]; }
  async function show(view, stars = budget) {
    const loaded = await ensure(wantsOf(view, stars));
    const c = r.update('lod', stars);
    return { ...c, requests: loaded.requests };
  }
  /** COS-V2-13: loads star k whatever the view draws (a star asked for by its name). */
  async function loadStar(k) { let b = blocks.length - 1; while (blocks[b].first > k) b -= 1; await loader.ensure(new Map([[b, { stars: b === nearIndex ? index.blocks[b].count : k - blocks[b].first + 1, light: false }]])); }
  /** COS-V2-19: the same for many stars at once, whatever holds their cubes now; nothing is asked for what is there. */
  async function loadStars(ks) { const wants = new Map(); for (const k of ks) { let b = blocks.length - 1; while (blocks[b].first > k) b -= 1; const n = b === nearIndex ? index.blocks[b].count : k - blocks[b].first + 1; if (loadedOf(b) < n) wants.set(b, { stars: Math.max(n, wants.get(b)?.stars ?? 0), light: false }); } if (wants.size) await ensure(wants); }
  /** COS-V2-07: the Gaia DR4 source_id of star k, one range of 8 bytes of tiles-check.bin (only once ranges are known to work). */
  async function sourceIdOf(k) {
    if (app ? app.known() !== 'range' : loader.mode !== 'range') return null;
    const buf = await fetchRange('tiles-check.bin', k * 8, k * 8 + 8);
    if (buf.byteLength !== 8) return null;
    const id = new DataView(buf).getBigInt64(0, true); return id === 0n ? null : id.toString();
  }
  /** COS-V2-19: how many of the first stars of cube b are there (all, for a cube that holds its stars of the only tier on). */
  const loadedOf = (b) => (tierStars?.held.has(b) ? index.blocks[b].count : loader.have[b].stars);
  return { index, stars, r, loader, tierStars, ensure, loadedOf, show, ahead, aheadAll, costOf, filesOf, allFor, missingOf, loadStar, loadStars, loadCubeOf, sourceIdOf, loadLight, readyFor, setTiers, sun: { ...cosmosMeta.sun, colour: colourOf(cosmosMeta.sun.bpRp) } };
}
/** COS-V2-15: the dust of the camera line before its grid has come: an empty grid of the same size (lod.js dust.pending). */
export const emptyDust = () => ({ grid: makeGrid(GRID_SIZE, new Float32Array(GRID_SIZE ** 3), GRID_HALF), halfBits: new Uint16Array(GRID_SIZE ** 3), lut: null, steps: STEPS, pending: true });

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
/** COS-V2-07: the words of the legend of the certainty drawing (the probe and the app show the same). */
export const LEGEND = Object.freeze({
  sharp: 'sharp = distance measured to better than 5 %', soft: 'soft = less certain', ring: 'ring = a measurement is missing (click to see which)',
  click: 'click a star: its distance interval as a streak towards Earth',
});
/** COS-V2-09: the dust line of the legend for a mode ('camera' | 'sun' | 'sunWebgl2' | 'off'). */
export function dustLegend(mode) {
  if (mode === 'camera') return `dust: along the line from the camera to each star (Edenhofer et al. 2024, ${(2 * GRID_HALF / GRID_SIZE).toFixed(1)} pc grid${CAMERA_PATH_APPROXIMATE ? `; an approximation of the map: ${CAMERA_PATH_ERROR_WORDS}` : ''}; ?dustpath=sun: as seen from the Sun; ?dust=0: taken away)`;
  if (mode === 'sun') return 'dust: as seen from the Sun (away from the Sun an approximation; ?dust=0: taken away)';
  if (mode === 'sunWebgl2') return 'dust as seen from the Sun (WebGL2): each star dimmed and reddened by the dust between the Sun and it (Edenhofer et al. 2024); away from the Sun an approximation; ?dust=0: taken away';
  return 'dust TAKEN AWAY: intrinsic brightness and colour (Edenhofer et al. 2024)';
}

/** Frame times of the current drawing: render + wait for the GPU, as ?auto=1. COS-V2-09b: also the GPU time of the compute passes. */
export async function frameTimes(r, update, frames) {
  r.render(); await r.finish();
  for (let k = 0; k < WARM_FRAMES; k += 1) { update(); r.render(); await r.finish(); }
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
