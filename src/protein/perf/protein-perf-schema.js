// LOT 55: the Living Protein performance report (schema "lumi-protein-perf/1") and its validator, on the shared checks
// of src/core/perf/perf-harness.js (the Living Earth lumi-earth-perf/3 model): per frames scenario the three modes of
// the GPU timer (low mode = the render, phase collision, vsync waits), the controlled render as the headline, the CPU
// time of the render call per frame, an approximate memory figure, the page visibility / focus; the model load times
// (cold = the first model of the page load, warm = the same model loaded again in the session); every Living Protein
// layout check, run on the real page state, once per drawer section (on a phone the drawer is opened on each section).
import { HEADLESS_NOTE, isCount, isNum, isStats, validateBaseReport, validateGpuModesScenario } from '../../core/perf/perf-harness.js';

export const PROTEIN_PERF_SCHEMA = 'lumi-protein-perf/1';
export { HEADLESS_NOTE };

export const PROTEIN_SCENARIOS = Object.freeze([
  Object.freeze({ id: 'A', label: 'p53 (P04637), pLDDT colours, the page’s own slow spin', kind: 'frames', accession: 'P04637', mode: null }),
  Object.freeze({ id: 'B', label: 'Hemoglobin α (P69905), pLDDT colours', kind: 'frames', accession: 'P69905', mode: null }),
  Object.freeze({ id: 'C', label: 'Lysozyme C (P61626), pLDDT colours', kind: 'frames', accession: 'P61626', mode: null }),
  Object.freeze({ id: 'D', label: 'Carbonic anhydrase 2 (P00918), pLDDT colours', kind: 'frames', accession: 'P00918', mode: null }),
  Object.freeze({ id: 'E', label: 'p53, PAE map open + PAE relative mode (first UniProt annotation)', kind: 'frames', accession: 'P04637', mode: 'pae' }),
  Object.freeze({ id: 'F', label: 'p53, observed mode (residues never seen in a PDB structure dimmed)', kind: 'frames', accession: 'P04637', mode: 'observed' }),
]);

export const PROTEIN_RUN_TIMING = Object.freeze({ warmupMs: 3000, measureMs: 10000 });

/** The drawer sections opened one at a time for the layout checks (details element of each card). */
export const PROTEIN_LAYOUT_STATES = Object.freeze([
  Object.freeze({ id: 'default', label: 'as loaded', open: null }),
  Object.freeze({ id: 'subject', label: 'subject card open (model guide open)', open: ['proteinSummaryDetails', 'proteinStoryDetails'] }),
  Object.freeze({ id: 'confidence', label: 'confidence card open (pLDDT + experimental context)', open: ['proteinDataDetails'] }),
  Object.freeze({ id: 'pae', label: 'PAE card open (map)', open: ['paeDetails'] }),
]);

/** Every check of src/protein/protein-layout-checks.js (runProteinLayoutChecks), in its order. */
export const PROTEIN_LAYOUT_CHECK_IDS = Object.freeze([
  'panels-no-overlap', 'header-clear', 'molecule-free-area', 'no-horizontal-scroll', 'obstacles-clear', 'declarations-visible', 'bar-labels-whole', 'bar-contrast',
]);

export const MODEL_SOURCES = Object.freeze(['network', 'cache', 'stale-cache']);
const isSource = (v) => v === null || MODEL_SOURCES.includes(v);
const numOrNull = (v) => v === null || isNum(v);

/** The headline of a scenario: the controlled render and the low mode of the in-window timer; null without GPU figures. */
export function proteinGpuHeadline(s) {
  if (!s?.valid) return null;
  return { kind: 'controlled', controlledRenderMs: s.controlledRenderMs?.p50Ms ?? null, lowModeP50Ms: s.gpuModes?.lowModeP50Ms ?? null, totalGpuMs: s.totalGpuMs?.controlledMs ?? null, rawP50Ms: s.gpu?.p50Ms ?? null };
}

function validateLayout(layout, headless, need) {
  need(layout && Array.isArray(layout.checks) && layout.checks.length > 0, 'layout.checks missing');
  for (const c of layout?.checks || []) need(typeof c.id === 'string' && typeof c.pass === 'boolean' && 'value' in c, `layout check ${c?.id ?? '?'}: id, pass and value required`);
  need(typeof layout?.allPass === 'boolean' && layout.allPass === (layout.checks || []).every((c) => c.pass), 'layout.allPass must equal every check passing');
  need(typeof layout?.mobileLayout === 'boolean', 'layout.mobileLayout must be boolean');
  need(Array.isArray(layout?.viewport) && layout.viewport.length === 2 && layout.viewport.every(isNum), 'layout.viewport must be [w, h]');
  const states = Array.isArray(layout?.states) ? layout.states : [];
  need(states.map((s) => s.id).join(',') === PROTEIN_LAYOUT_STATES.map((s) => s.id).join(','), `layout.states must be ${PROTEIN_LAYOUT_STATES.map((s) => s.id).join(', ')} in order`);
  for (const state of states) {
    const ids = (state.checks || []).map((c) => c.id);
    need(PROTEIN_LAYOUT_CHECK_IDS.every((id) => ids.includes(id)), `layout state ${state.id}: every protein layout check required (${PROTEIN_LAYOUT_CHECK_IDS.join(', ')})`);
    need(typeof state.allPass === 'boolean' && state.allPass === (state.checks || []).every((c) => c.pass), `layout state ${state.id}: allPass must equal every check passing`);
    for (const c of state.checks || []) need(layout.checks.some((f) => f.id === `${state.id}/${c.id}` && f.pass === c.pass), `layout state ${state.id}: ${c.id} missing from layout.checks`);
  }
  need(layout?.checks?.length === states.reduce((n, s) => n + (s.checks || []).length, 0), 'layout.checks must list the checks of every state, nothing else');
  if (headless) need(layout?.note === HEADLESS_NOTE, 'a headless layout check must carry the headless note');
}

function validateProteinScenario(s, need) {
  const expected = PROTEIN_SCENARIOS.find((x) => x.id === s.id);
  need(s.protein === expected?.accession, `${s.id}: protein must be ${expected?.accession}`);
  need(s.model && numOrNull(s.model.shownMs) && numOrNull(s.model.readyMs) && isSource(s.model.source), `${s.id}: model { shownMs, readyMs, source } required`);
  need(s.modes && (s.modes.paeRelative === null || typeof s.modes.paeRelative === 'object') && typeof s.modes.observed === 'boolean', `${s.id}: modes { paeRelative, observed } required`);
  if (expected?.mode === 'pae') need(s.modes?.paeRelative && isNum(s.modes.paeRelative.start) && s.modes.observed === false, `${s.id}: the PAE relative mode must be on`);
  if (expected?.mode === 'observed') need(s.modes?.observed === true && s.modes.paeRelative === null, `${s.id}: the observed mode must be on`);
  if (expected?.mode === null) need(s.modes?.observed === false && s.modes?.paeRelative === null, `${s.id}: pLDDT colours expected (no mode on)`);
  need(s.cpuFrameMs === null || isStats(s.cpuFrameMs), `${s.id}: cpuFrameMs must be statistics or null`);
  need(typeof s.cpuNote === 'string', `${s.id}: cpuNote required`);
  const m = s.sceneMemory;
  need(m && isCount(m.geometries) && isCount(m.textures) && isCount(m.attributeBytes) && isCount(m.indexBytes), `${s.id}: sceneMemory { geometries, textures, attributeBytes, indexBytes } required`);
  need(typeof s.pageVisible === 'boolean' && typeof s.pageFocused === 'boolean', `${s.id}: pageVisible and pageFocused must be boolean`);
  validateGpuModesScenario(s, need);
}

/** @returns {string[]} problems (empty = valid) */
export function validateProteinPerfReport(report) {
  return validateBaseReport(report, {
    schema: PROTEIN_PERF_SCHEMA, vsyncFieldsFrom: PROTEIN_PERF_SCHEMA, scenarios: PROTEIN_SCENARIOS, timing: PROTEIN_RUN_TIMING,
    extra: (r, need) => {
      need(typeof r.page?.origin === 'string' && /^https?:\/\//.test(r.page.origin), 'page.origin missing');
      need(r.device?.browser && typeof r.device.browser.name === 'string' && (r.device.browser.version === null || typeof r.device.browser.version === 'string'), 'device.browser { name, version } missing');
      need(r.device && (r.device.angleBackend === null || typeof r.device.angleBackend === 'string'), 'device.angleBackend must be a string or null');
      need(typeof r.environment?.pageVisible === 'boolean' && typeof r.environment?.pageFocused === 'boolean', 'environment.pageVisible and environment.pageFocused must be boolean');
      const p = r.pageLoad || {};
      need(numOrNull(p.firstModelShownMs) && isSource(p.firstModelSource ?? null), 'pageLoad.firstModelShownMs (number or null) and firstModelSource required');
      const load = r.modelLoad || {};
      for (const key of ['cold', 'warm']) need(load[key] && numOrNull(load[key].shownMs) && isSource(load[key].source) && typeof load[key].note === 'string', `modelLoad.${key} { shownMs, source, note } required`);
      validateLayout(r.layout, r.environment?.headless, need);
      need(Array.isArray(r.headline) && r.headline.length === (r.scenarios || []).length, 'headline must list every scenario');
      for (const s of r.scenarios || []) if (s.valid) validateProteinScenario(s, need);
    },
  });
}
