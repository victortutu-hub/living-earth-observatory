// COS-V2-03: the level-of-detail mode of the WebGPU probe (lab/cosmos-webgpu-probe.html?lod=1, not linked from any page).
// The stars of Gaia DR4 within 300 pc from tmp/cos-v2-03/ (tools/cosmos-tiles-build.mjs; local probe data, not versioned):
// the cubes chosen by their size on screen within a budget of stars drawn one by one; the rest of each cube as its summed light.
//
// Query: ?lod=1 (level of detail) | ?lod=0 (every star as a streak)  ?budget=<stars, 1 500 000>  ?view=near|out150|outside
//        ?debug=1 (stars whole: cyan; fading: yellow; summed light: magenta)  ?auto=1 (light and times, both modes, every view)
//        ?path=1 (the approach from 700 pc to the Sun, PATH_STEPS frames: the light with and without LOD at every step)
//        ?backend=webgpu|webgl2  ?panel=0  ?frames=<measured frames>
import { createRequestRuntime } from '../../core/runtime/request-runtime.js';
import { relationTeff } from '../../cosmos/cosmos-data.js';
import { starColour } from '../../cosmos/cosmos-colour.js';
import { frameStats } from './probe-math.js';
import { readTiles } from './probe-tiles.js';
import { createLodRenderer } from './probe-lod.js';
import { UNRESOLVED_LIGHT } from './probe-lod-math.js';

const ASSETS = new URL('../../../assets/cosmos/', import.meta.url);
const TILES = new URL('../../../tmp/cos-v2-03/', import.meta.url);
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

/** The approach of ?path=1: from the outside view to 2.4 pc from the Sun, looking at it, PATH_STEPS distances in geometric steps. */
export function pathViews(steps = PATH_STEPS) {
  const from = LOD_VIEWS.outside.position; const fwd = LOD_VIEWS.outside.forward; const d0 = Math.hypot(...from); const d1 = 2.4;
  return Array.from({ length: steps }, (_, k) => { const d = d0 * (d1 / d0) ** (k / (steps - 1)); return { distancePc: d, view: { position: from.map((v) => (v * d) / d0), forward: fwd, fovDeg: 60 } }; });
}

async function loadTiles() {
  const runtime = createRequestRuntime({ cache: NO_CACHE });
  const get = async (key, url, responseType) => (await runtime.fetchResource({ key: `cosmos-probe-lod:${key}`, url: url.href, responseType, ttl: 0, staleTtl: 0, timeout: 300_000, retries: 1 })).data;
  const cosmosMeta = await get('meta', new URL('cosmos-meta.json', ASSETS), 'json');
  const meta = await get('tiles-json', new URL('tiles.json', TILES), 'json');
  const bin = await get('tiles-bin', new URL('tiles.bin', TILES), 'arrayBuffer');
  const points = cosmosMeta.temperature.relation.points; const pointsBV = cosmosMeta.temperature.relationBV.points;
  // COS-02: the colour from BP-RP only (the relation of cosmos-meta.json), neutral without it; COS-V2-04: the Hipparcos stars
  // (no BP-RP) from their B-V, through relationBV, as the app does.
  return { meta, stars: readTiles(meta, bin, (bpRp) => starColour(relationTeff(points, bpRp)), (bV) => starColour(relationTeff(pointsBV, bV))) };
}

export async function runLod({ q, say, state, $ }) {
  const backend = q.get('backend') === 'webgl2' ? 'webgl2' : 'webgpu';
  const mode = q.get('lod') === '0' ? 'all' : 'lod';
  const budget = Math.max(1000, Number(q.get('budget')) || DEFAULT_BUDGET);
  const FRAMES = Math.max(10, Number(q.get('frames')) || 90);
  const canvas = $('probeStage');
  const width = innerWidth; const height = innerHeight; const dpr = Math.min(Math.round((devicePixelRatio || 1) * 100) / 100, 2);
  Object.assign(state, { task: 'COS-V2-03', mode, budget });
  say(`COS-V2-03 level-of-detail probe · ${backend} · ${width}x${height} CSS px, DPR ${dpr} · ${mode === 'lod' ? `LOD on, budget ${budget.toLocaleString('en-US')} stars` : 'LOD off: every star'}`);
  say('LOCAL PROBE DATA (tmp/cos-v2-03, not versioned): Gaia DR4 within 300 pc, parallax_over_error >= 5, and the stars of the app not from Gaia (Hipparcos, GCNS missing list, Kervella)');
  const t0 = performance.now();
  const { meta, stars } = await loadTiles();
  const tLoad = performance.now();
  const r = await createLodRenderer({ canvas, backend, dpr, width, height, debug: q.get('debug') === '1' });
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
  const viewName = LOD_VIEWS[q.get('view')] ? q.get('view') : 'near';
  const c = choose(mode, LOD_VIEWS[viewName]); await r.compile(); r.render(); await r.finish();
  state.status = 'drawn'; state.drawn = { view: viewName, mode, stars: c.stars, instances: c.instances, blobs: c.blobs, overBudget: c.overBudget ?? false };
  say(`drawn: view ${viewName}, ${describe(c)}`);
}
