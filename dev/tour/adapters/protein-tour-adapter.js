// LOT 58: Living Protein tour adapter, on the page's perfApi() (src/protein/protein-app.js, LOT 55).
// Presets = the lumi-protein-perf scenarios A-F, loaded and prepared with the same steps as
// createProteinPerfRunner() (load + prepare). LOT 59: pause / resume through the perfApi spin hooks.
import { PROTEIN_SCENARIOS } from '../../../src/protein/perf/protein-perf-schema.js';
import { proteinReady } from '../../../src/protein/perf/protein-perf-run.js';
import { READY_TIMEOUT_MS, settle, waitUntil } from './adapter-util.js';

export function createTourAdapter(api) {
  let spinBeforePause = null;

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
    applyPreset: (preset, { signal } = {}) => apply(PROTEIN_SCENARIOS.find((s) => s.id === preset.scenario), signal),
    setFrameProbe: (probe) => api.setFrameProbe(probe),
    setChrome: ({ mode, labels }) => api.setChrome(mode, { labels }), // LOT 60
    // A structure has no scene time: the caption uses the recording time, said as such.
    scene: () => ({ sceneTime: null, accession: api.accession(), modes: api.modes(), signals: api.signals(), view: api.view(), spinning: api.spinning(), chrome: api.chrome() }),
    pause() {
      if (spinBeforePause === null) { spinBeforePause = api.spinning(); api.setSpin(false); }
      return { ok: true, effect: ['slow-spin'] };
    },
    resume() {
      if (spinBeforePause !== null) { api.setSpin(spinBeforePause); spinBeforePause = null; }
      return { ok: true, effect: ['slow-spin'] };
    },
  });
}
