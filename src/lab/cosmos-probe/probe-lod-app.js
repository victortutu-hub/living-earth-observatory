// COS-V2-03: the level-of-detail mode of the WebGPU probe (lab/cosmos-webgpu-probe.html?lod=1, not linked from any page).
// The stars of Gaia DR4 within 300 pc from tmp/cos-v2-03/ (tools/cosmos-tiles-build.mjs; local probe data, not versioned):
// the cubes chosen by their size on screen within a budget of stars drawn one by one; the rest of each cube as its summed light.
//
// Query: ?lod=1 (level of detail) | ?lod=0 (every star as a streak)  ?budget=<stars, 1 500 000>  ?view=near|out150|outside
//        ?debug=1 (stars whole: cyan; fading: yellow; summed light: magenta)  ?auto=1 (light and times, both modes, every view)
//        ?path=1 (the approach from 700 pc to the Sun, PATH_STEPS frames: the light with and without LOD at every step)
//        ?backend=webgpu|webgl2  ?panel=0  ?frames=<measured frames>
// COS-V2-06: ?format=levels  the level format (tmp/cos-v2-06, engine/levels.js): the index first, then per cube in view ONE HTTP
//                            range (its light and its stars up to the level drawn; a later view asks only what is missing), at
//                            most 6 at a time. A server that does not answer a range with 206 is detected by the length of the
//                            answer: then whole packs are loaded, and that is said on the screen and in the console.
//            ?measure=1      (either format, with ?view=) one view from a cold start: the bytes and requests of the tiles, the
//                            time to the first complete frame, the frame times, a digest of the stars drawn (window.__probe.measure).
// COS-V2-07: ?certainty=1 (the default)  the stars soft after the certainty of their distance (engine/math.js certaintySpread:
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
//                            law the data tool used, engine/dust.js), and the summed light of the cubes without the dust (stored).
//                            From a viewpoint away from the Sun the dust is still that of the Sun-star line (the map gives no other).
//            ?aim=<l>,<b>    (with ?format=levels) from the place of the near view, looking towards galactic longitude l and latitude
//            ?fov=<deg>      b (degrees; the axes of the tiles: x to l = 0, y to l = 90, z to the north galactic pole), field fov (50).
// COS-V2-09 (?format=levels): the dust as a volume. With dust (the default) every star gets the extinction of the line from the CAMERA to
//                            it, through the grid of the Edenhofer et al. 2024 map (tmp/cos-v2-09/grid, tools/cosmos_dust/grid.py; the
//                            shader integrates it, engine/dust-gpu.js), at its intrinsic M_G0 and colour, reddened by the same Gaia law;
//                            the summed light of a cube the line to each octant. Nothing is added: the clouds show only by what they dim.
//            ?dustpath=sun   the drawing of COS-V2-08b (the stars as observed: the dust of the Sun-star line), for comparison.
//            ?dust=0         the dust taken away (COS-V2-08b).
//            COS-V2-09c: the camera line blends the correction of 09b (near the Sun) with the plain grid of 09 (from 10 pc), by the
//                            camera's distance from the Sun (engine/dust-grid.js methodWeight); on ?backend=webgl2 the dust is the
//                            Sun-star line of 08b (dustPlan: no grid, no density view; the legend says so), never an error.
//            ?dustview=density  the density of the dust as a faint green haze (no star has that colour), labelled on the screen
//                            "VISUALISATION: dust density (Edenhofer et al. 2024), not light"; off by default; with the camera line only.
//            ?measure=1&revisit=<n>  COS-V2-12b: n moves (REVISIT) with loads between them, then the dust of every star against the one computed from nothing.
//            ?view=outsideGC|outsideTaurus|oph150  the views of the dust captures (engine/dust-grid.js DUST_VIEWS).
//            ?measure=1      with the camera line, also the conservation: the light of the frame with and without the dust, on the
//                            GPU and as the CPU predicts it (window.__probe.measure.conservation).
// COS-V2-09b: the camera line is the light as observed (08b) + the change the grid gives for the line from the camera instead of the
//                            Sun (exactly 08b at the Sun), computed in compute passes only when the camera moves by more than
//                            MOVE_VOXELS of a voxel or the stars drawn change (WebGPU only); ?dustview=density inside the sphere of the
//                            stars only. ?measure=1&moving=1: also the frame times on a slow scripted orbit (window.__probe.measure.moving);
//                            with the camera line, the camera pass from the Sun read back (window.__probe.measure.sunExact).
// COS-V2-10: the engine (loading by levels, LOD, the math, the certainty, the selection, the dust) is in src/cosmos-v2/engine/, shared
// with the v2 app; this file keeps the probe's own query, views and measurements.
import { createRequestRuntime } from '../../core/runtime/request-runtime.js';
import { frameStats } from '../../cosmos-v2/engine/math.js';
import { readTiles } from '../../cosmos-v2/engine/tiles.js';
import { ABSORB_PER_FRAME, createLodRenderer } from '../../cosmos-v2/engine/lod.js';
import { UNRESOLVED_LIGHT } from '../../cosmos-v2/engine/lod-math.js';
import { drawnDigest } from '../../cosmos-v2/engine/levels.js';
import { DUST_VIEWS, GRID_SIZE, MOVE_VOXELS, STEPS } from '../../cosmos-v2/engine/dust-grid.js';
import { DENSITY_LABEL } from '../../cosmos-v2/engine/dust-gpu.js';
import { NO_CACHE, WARM_FRAMES as WARM, GPU_FRAMES, ORBIT_FRAMES, ORBIT_PC, coloursOf, drawnParts, LEGEND, dustLegend, dustPlan, frameTimes, getter, openLevels, orbitView } from '../../cosmos-v2/engine/session.js';
import { createPicking } from '../../cosmos-v2/engine/picking.js';

const ASSETS = new URL('../../../assets/cosmos/', import.meta.url);
const TILES = new URL('../../../tmp/cos-v2-03/', import.meta.url);
const LEVELS = new URL('../../../tmp/cos-v2-06/', import.meta.url);
const DUST_GRID = new URL('../../../tmp/cos-v2-09/grid/', import.meta.url);
export const DEFAULT_BUDGET = 1_500_000;
/** Light is also checked at smaller budgets, so the summed light is at work in every view (not only where the budget binds). */
export const LIGHT_BUDGETS = Object.freeze([DEFAULT_BUDGET, 500_000, 150_000]);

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

/** COS-V2-12b, ?revisit=<n>: near the Sun, away, and back, each view asking for stars not loaded yet. */
const REVISIT = Object.freeze(['near', { position: [1.5, 1, 0.2], forward: unit([-1, -0.4, 0.1]), fovDeg: 60 }, 'out150', 'outside', { position: [-3, 2, 1], forward: unit([0.1, 1, 0.5]), fovDeg: 50 }, 'near']);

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
/** A message that stays on the screen (even with ?panel=0) and in the console: the server does not answer ranges with 206. */
function warnOnScreen(text) {
  console.warn(`COS-V2-06: ${text}`);
  const el = document.createElement('div'); el.id = 'probeRangeWarning'; el.textContent = `NO HTTP RANGE (206): ${text}`;
  Object.assign(el.style, { position: 'fixed', left: '12px', bottom: '12px', right: '12px', padding: '8px 12px', font: '600 15px/1.3 system-ui, sans-serif', color: '#fecaca', background: 'rgba(127, 29, 29, 0.9)', border: '1px solid #f87171', zIndex: 10 });
  document.body.append(el);
}


/** COS-V2-07: the legend of the certainty drawing (from JS: the page is not changed), bottom left; stays with ?panel=0. */
/** COS-V2-09, ?dustview=density: the label of the haze, always on the screen (top centre), so it is never taken for light. */
function showDensityLabel() {
  const el = document.createElement('div'); el.id = 'probeDensityLabel'; el.textContent = DENSITY_LABEL;
  Object.assign(el.style, { position: 'fixed', left: '50%', top: '12px', transform: 'translateX(-50%)', padding: '6px 14px', font: '600 15px/1.3 system-ui, sans-serif', color: '#0b1a10', background: 'rgb(38, 255, 89)', borderRadius: '6px', zIndex: 10, pointerEvents: 'none' });
  document.body.append(el);
}
function showLegend(certainty, dust = null) {
  const el = document.createElement('div'); el.id = 'probeLegend';
  const dustLine = dust === null ? '' : `<div style="color:#9ca3af;margin-top:4px">${dustLegend(dust)}</div>`;
  Object.assign(el.style, { position: 'fixed', left: '12px', bottom: '12px', padding: '8px 12px', font: '13px/1.5 system-ui, sans-serif', color: '#e5e7eb', background: 'rgba(10, 12, 20, 0.8)', border: '1px solid #374151', borderRadius: '6px', zIndex: 9, pointerEvents: 'none' });
  if (!certainty) { el.innerHTML = `<div>certainty=0: every star a streak of its 68 % distance interval (the drawing before COS-V2-07)</div>${dustLine}`; document.body.append(el); return; }
  const svg = (body) => `<svg width="14" height="14" viewBox="0 0 14 14" style="vertical-align:-2px;margin-right:6px">${body}</svg>`;
  el.innerHTML = `<div>${svg('<circle cx="7" cy="7" r="2.2" fill="#fff"/>')}${LEGEND.sharp}</div>`
    + `<div>${svg('<defs><radialGradient id="probeSoft"><stop offset="0" stop-color="#fff" stop-opacity="0.7"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><circle cx="7" cy="7" r="6.5" fill="url(#probeSoft)"/>')}${LEGEND.soft}</div>`
    + `<div>${svg('<circle cx="7" cy="7" r="5.5" fill="none" stroke="#ebeef5" stroke-width="1.5"/>')}${LEGEND.ring}</div>`
    + `<div style="color:#9ca3af;margin-top:4px">${LEGEND.click}</div>` + dustLine;
  document.body.append(el);
}

/**
 * COS-V2-07: click picking (engine/picking.js createPicking, COS-V2-10); the probe's runner drives it through window.__probe*.
 */
function enablePicking(opts) {
  const p = createPicking(opts);
  window.__probeSelect = p.select; window.__probeLookAt = p.lookAt; window.__probeFindDiffuse = p.findDiffuse; window.__probeFindDust = p.findDust;
  window.__probeKeyOf = p.keyOf; window.__probeEmptySpot = p.emptySpot;
  return p;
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
      const lv = await openLevels({ urls: { assets: ASSETS, levels: LEVELS, dustGrid: DUST_GRID }, onNote: (text) => { state.rangeFallback = text; say(`WARNING: ${text}`); warnOnScreen(text); }, canvas, backend, dpr, width, height, debug: q.get('debug') === '1', certainty, budget, state, say, dust, dustPath, densityView });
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
      if (Number(q.get('revisit')) > 0 && levelShow && dustMode === 'camera') {
        // COS-V2-12b: moves with loads between them, then, once (the check writes the buffers again), the dust of every star against the one
        // computed from nothing
        for (const v of REVISIT.slice(0, Number(q.get('revisit')))) { await levelShow(typeof v === 'string' ? viewOf(v) : v); r.render(); await r.finish(); }
        const x = await r.checkDustFresh(); m.revisit = x; say(`dust after a move to ${x.camera.map((p) => p.toFixed(1))}: ${x.staleSun} of ${x.loaded} stars loaded and ${x.staleDrawn} of ${x.drawn} drawn differ from the dust computed from nothing (worst ${x.worstAg.toFixed(3)} mag); against the CPU ${x.cpuWorst.toExponential(1)} mag`);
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
