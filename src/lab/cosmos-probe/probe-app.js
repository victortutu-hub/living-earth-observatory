// COS-V2-02: the WebGPU probe of Living Cosmos v2 (lab/cosmos-webgpu-probe.html, not linked from any page).
// The real stars of 100 pc (assets/cosmos/, read only) as streaks of uncertainty, and the frame times measured on WebGPU and on
// the same renderer forced to WebGL2. The stress copies are STRESS TEST, NOT DATA: they only measure the budget.
//
// Query: ?backend=webgpu|webgl2  ?auto=1 (measure every size, results on screen and in window.__probe)
//        ?view=overview|near|edge  ?count=<instances> (more than the real set: stress copies)  ?panel=0 (no text, for a capture)
//        ?frames=<measured frames per size>
// COS-V2-03: ?lod=1 | ?lod=0, the level-of-detail probe on the stars of 300 pc (probe-lod-app.js; its own query, data in tmp/).
import { createRequestRuntime } from '../../core/runtime/request-runtime.js';
import { createCosmosData } from '../../cosmos/cosmos-data.js';
import { createStarArrays, fillStarArrays } from '../../cosmos/cosmos-scene.js';
import { FOV_DEG, cameraPosition, direction, finalView } from '../../cosmos/cosmos-camera.js';
import { FRAME_60_MS, STRESS_COUNTS, STRESS_SHIFT_PC, budgetAt, frameStats, stressInstances } from '../../cosmos-v2/engine/math.js';
import { createStreakRenderer } from '../../cosmos-v2/engine/streaks.js';

const BASE = new URL('../../../assets/cosmos/', import.meta.url);
const NO_CACHE = Object.freeze({ get: async () => null, set: async (key, value, meta = {}) => ({ key, value, storedAt: Date.now(), ...meta }), touch: async () => null }); // as cosmos-app.js
const q = new URLSearchParams(location.search);
const backend = q.get('backend') === 'webgl2' ? 'webgl2' : 'webgpu';
const panel = q.get('panel') !== '0';
const FRAMES = Math.max(10, Number(q.get('frames')) || 90); const WARM = 15; const GPU_FRAMES = 30;

const $ = (id) => document.getElementById(id);
const state = { status: 'loading', backend, info: null, results: [], error: null, page: location.href };
window.__probe = state;
const lines = [];
const say = (text) => { lines.push(text); if (panel) $('probeResults').textContent = lines.join('\n'); };
if (!panel) $('probeResults').hidden = true;

/** The camera views: the page's own home view of 100 pc, near the Sun, and from 100 pc away looking at the Sun. */
export function views(aspect) {
  const home = finalView(aspect, 100);
  const unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
  return {
    overview: { position: cameraPosition(home), forward: direction(home.az, home.el).map((v) => -v), fovDeg: FOV_DEG },
    near: { position: [-1.2, -2.0, 0.5], forward: unit([1, 0.35, -0.08]), fovDeg: 60 },
    edge: { position: [0, -100, 18], forward: unit([0, 100, -18]), fovDeg: 60 },
  };
}

async function loadReal() {
  const runtime = createRequestRuntime({ cache: NO_CACHE });
  const get = async (key, file, responseType) => (await runtime.fetchResource({ key: `cosmos-probe:${key}`, url: new URL(file, BASE).href, responseType, ttl: 0, staleTtl: 0, timeout: 120_000, retries: 1 })).data;
  const meta = await get('meta', 'cosmos-meta.json', 'json');
  const bytes = await get('stars-100pc', 'stars-100pc.bin', 'arrayBuffer');
  const data = createCosmosData(meta, bytes);
  const n = data.starCount(); const arrays = createStarArrays(n); fillStarArrays(arrays, data, 0, n);
  const real = { count: n, position: data.positions, range: new Float32Array(n * 2), colour: new Uint8Array(n * 4), absG: arrays.absG, stress: false };
  const dist50 = data.columns.dist50; let withError = 0;
  for (let i = 0; i < n; i += 1) {
    real.range[i * 2] = arrays.dist16[i] / dist50[i]; real.range[i * 2 + 1] = arrays.dist84[i] / dist50[i];
    if (arrays.dist84[i] > arrays.dist16[i]) withError += 1;
    for (let c = 0; c < 3; c += 1) real.colour[i * 4 + c] = Math.round(255 * Math.min(1, arrays.colour[i * 3 + c]));
    real.colour[i * 4 + 3] = 255;
  }
  return { real, withError };
}

async function measure(r, stars, view) {
  r.setStars(stars); r.setCamera(view); await r.compile();
  for (let k = 0; k < WARM; k += 1) { r.render(); await r.finish(); }
  await r.gpuMs(); // drop what the warm-up left
  const wall = [];
  for (let k = 0; k < FRAMES; k += 1) { const t0 = performance.now(); r.render(); await r.finish(); wall.push(performance.now() - t0); }
  await r.gpuMs();
  const gpu = [];
  for (let k = 0; k < GPU_FRAMES; k += 1) { r.render(); await r.finish(); const ms = await r.gpuMs(); if (ms !== null) gpu.push(ms); }
  return { count: stars.count, stress: stars.stress, wall: frameStats(wall), gpu: frameStats(gpu) };
}

const fmt = (s) => (s ? `${s.median.toFixed(2)} / ${s.p95.toFixed(2)}` : '–');

async function main() {
  if (q.has('lod')) { await (await import('./probe-lod-app.js')).runLod({ q, say, state, $ }); return; }
  const canvas = $('probeStage');
  const width = innerWidth; const height = innerHeight; const dpr = Math.min(Math.round((devicePixelRatio || 1) * 100) / 100, 2);
  say(`COS-V2-02 WebGPU probe · ${backend} · ${width}x${height} CSS px, DPR ${dpr}`);
  say(navigator.userAgent);
  const { real, withError } = await loadReal();
  say(`real set: ${real.count.toLocaleString('en-US')} stars of 100 pc (${withError.toLocaleString('en-US')} with a published parallax error: a streak; the others a point)`);
  const r = await createStreakRenderer({ canvas, backend, dpr, width, height });
  state.info = r.info; say(`renderer: ${r.backend}; adapter ${JSON.stringify(r.info.adapter)}; GPU timestamps ${r.info.timestamps ? 'yes' : 'no'}`);
  const all = views(width / height);
  if (q.get('auto') === '1') {
    say(`frame = render + wait for the GPU, ${FRAMES} frames per size after ${WARM} warm-up; ms median / p95. Stress copies: STRESS TEST, NOT DATA (real stars repeated, moved up to ${STRESS_SHIFT_PC} pc).`);
    state.status = 'measuring';
    for (const total of [real.count, ...STRESS_COUNTS]) {
      const stars = total === real.count ? real : stressInstances(real, total);
      const row = await measure(r, stars, all.overview); state.results.push(row);
      say(`${row.count.toLocaleString('en-US').padStart(11)}${row.stress ? ' (stress test, not data)' : ' (real)'}  frame ${fmt(row.wall)} ms   GPU ${fmt(row.gpu)} ms`);
    }
    const wallBudget = budgetAt(state.results.map((x) => ({ count: x.count, ms: x.wall?.median })));
    const gpuBudget = budgetAt(state.results.map((x) => ({ count: x.count, ms: x.gpu?.median })));
    state.budget = { frameMs: FRAME_60_MS, wall: wallBudget, gpu: gpuBudget };
    say(`budget at 60 frames/s (${FRAME_60_MS.toFixed(1)} ms): frame ${wallBudget ? `${wallBudget.count.toLocaleString('en-US')} stars${wallBudget.note ? ` (${wallBudget.note})` : ''}` : 'below the real set'}; GPU ${gpuBudget ? `${gpuBudget.count.toLocaleString('en-US')} stars${gpuBudget.note ? ` (${gpuBudget.note})` : ''}` : 'no timestamps'}`);
    r.setStars(real); r.setCamera(all.overview); r.render();
    state.status = 'done';
    return;
  }
  const count = Math.max(real.count, Number(q.get('count')) || real.count);
  const stars = count > real.count ? stressInstances(real, count) : real;
  if (stars.stress) $('probeStress').hidden = false;
  r.setStars(stars); r.setCamera(all[q.get('view')] ?? all.overview); await r.compile(); r.render(); await r.finish();
  state.status = 'drawn'; state.drawn = { count, view: q.get('view') ?? 'overview', stress: stars.stress };
  say(`drawn: ${count.toLocaleString('en-US')} instances, view ${state.drawn.view}${stars.stress ? ' — STRESS TEST, NOT DATA' : ''}`);
}

main().catch((err) => { state.status = 'error'; state.error = String(err?.stack || err); say(`ERROR: ${err?.message || err}`); });
