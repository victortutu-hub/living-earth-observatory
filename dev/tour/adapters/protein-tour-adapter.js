// LOT 58: Living Protein tour adapter, on the page's perfApi() (src/protein/protein-app.js, LOT 55).
// Presets = the lumi-protein-perf scenarios A-F, loaded and prepared with the same steps as
// createProteinPerfRunner() (load + prepare). LOT 59: pause / resume through the perfApi spin hooks.
import { PROTEIN_SCENARIOS } from '../../../src/protein/perf/protein-perf-schema.js';
import { proteinReady } from '../../../src/protein/perf/protein-perf-run.js';
import { colourModeAt, P53_CONFIDENCE, pdbeStatus, turnView } from './protein-tour-helpers.js';
import { READY_TIMEOUT_MS, settle, waitUntil } from './adapter-util.js';

export function createTourAdapter(api, { win = globalThis } = {}) {
  let spinBeforePause = null;
  let turn = null; // LOT 62 p53-confidence: { base, region, t, at, frame, mode }
  let dissolve = null; // { node, timer }

  function stopDissolve() { if (dissolve) { win.clearTimeout(dissolve.timer); dissolve.node.remove(); dissolve = null; } }
  /** Changes the colours behind a still copy of the last picture that fades out (no mixed colours are computed). */
  function dissolveTo(change) {
    stopDissolve();
    const source = api.webglContext().canvas;
    const r = source.getBoundingClientRect();
    const node = win.document.createElement('canvas');
    node.width = source.width; node.height = source.height;
    node.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;pointer-events:none;opacity:1;transition:opacity ${P53_CONFIDENCE.dissolveSec}s linear`;
    api.renderOnce(); // the drawing buffer is readable only in the task that drew it
    node.getContext('2d').drawImage(source, 0, 0);
    source.after(node);
    change();
    void node.offsetWidth;
    node.style.opacity = '0';
    dissolve = { node, timer: win.setTimeout(stopDissolve, P53_CONFIDENCE.dissolveSec * 1000 + 100) };
  }
  function stopTurn() { if (turn?.frame) win.cancelAnimationFrame(turn.frame); if (turn) turn.frame = null; }
  function drawTurn() { const v = turnView(turn.base, turn.t, { ...P53_CONFIDENCE, distance: win.innerWidth < win.innerHeight ? P53_CONFIDENCE.portraitDistance : P53_CONFIDENCE.distance }); api.setView(v.target, v.camera); }
  function runTurn() {
    if (turn.frame) return;
    const step = () => {
      const now = win.performance.now();
      turn.t += (now - turn.at) / 1000;
      turn.at = now;
      drawTurn();
      const mode = colourModeAt(turn.t);
      if (mode !== turn.mode) { turn.mode = mode; dissolveTo(() => api.setPaeRegion(mode === 'pae' ? turn.region : null)); }
      turn.frame = win.requestAnimationFrame(step);
    };
    turn.frame = win.requestAnimationFrame(step);
  }
  async function confidence(signal) {
    const result = await apply(PROTEIN_SCENARIOS.find((s) => s.id === 'A'), signal);
    if (!result.ok) return result;
    const region = api.paeRegion();
    if (!region) return { ok: false, error: `PAE relative mode unavailable (PAE ${api.signals().pae}, UniProt ${api.signals().uniprot})` };
    api.setSpin(false); // the turn is on the score clock
    turn = { base: api.view(), region, t: 0, at: win.performance.now(), frame: null, mode: 'plddt' };
    drawTurn(); // held until the cue
    await settle(10, signal);
    return { ok: true };
  }

  async function apply(scenario, signal) {
    api.setPaeRegion(null); api.setObservedMode(false);
    const pending = api.accession() === scenario.accession ? null : Promise.resolve(api.loadProtein(scenario.accession)).catch(() => {});
    const ok = await waitUntil(() => api.accession() === scenario.accession && proteinReady(api.signals()), READY_TIMEOUT_MS, signal);
    await pending;
    const signals = api.signals();
    if (!ok) return { ok: false, error: `${scenario.accession}: model and its data not settled within ${READY_TIMEOUT_MS / 1000} s (${JSON.stringify(signals)})` };
    if (signals.model !== 'loaded') return { ok: false, error: `${scenario.accession}: AlphaFold model unavailable (fallback trace shown)` };
    if (scenario.mode === 'pae') {
      const node = document.getElementById('paeDetails'); if (node) node.open = true;
      const region = api.paeRegion();
      if (!region) return { ok: false, error: `PAE relative mode unavailable (PAE ${signals.pae}, UniProt ${signals.uniprot})` };
      api.setPaeRegion(region);
    }
    if (scenario.mode === 'observed') {
      if (signals.experimental !== 'loaded') return { ok: false, error: `observed mode unavailable (PDBe experimental context ${signals.experimental})` };
      api.setObservedMode(true);
    }
    await settle(10, signal);
    return { ok: true };
  }

  return Object.freeze({
    applyPreset: (preset, { signal } = {}) => (stopTurn(), stopDissolve(), turn = null, preset.scenario === null) ? confidence(signal) : apply(PROTEIN_SCENARIOS.find((s) => s.id === preset.scenario), signal),
    setFrameProbe: (probe) => api.setFrameProbe(probe),
    setChrome: ({ mode, labels }) => api.setChrome(mode, { labels }), // LOT 60
    cue(t) { if (turn) { turn.t = t; turn.at = win.performance.now(); runTurn(); } },
    sourceStatus: () => ({ pdbe: pdbeStatus(api.experimental?.() ?? null, api.signals().experimental) }),
    // A structure has no scene time: the caption uses the recording time, said as such.
    scene: () => ({ sceneTime: null, accession: api.accession(), modes: api.modes(), signals: api.signals(), view: api.view(), spinning: api.spinning(), chrome: api.chrome() }),
    pause() {
      if (spinBeforePause === null) { spinBeforePause = api.spinning(); api.setSpin(false); }
      stopTurn();
      return { ok: true, effect: ['slow-spin'] };
    },
    resume() {
      if (turn) { turn.at = win.performance.now(); runTurn(); }
      if (spinBeforePause !== null) { api.setSpin(spinBeforePause); spinBeforePause = null; }
      return { ok: true, effect: ['slow-spin'] };
    },
    dispose() { stopTurn(); stopDissolve(); },
  });
}
