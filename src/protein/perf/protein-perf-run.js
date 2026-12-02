// LOT 55: Living Protein performance run (?perf=1 only; loaded dynamically by protein-app.js). Six fixed scenarios
// (A-F, lumi-protein-perf/1), each 3 s warm-up + 10 s measurement, on the shared harness of src/core/perf/ (frame
// probe, GPU timer with its three modes, controlled render, hidden-tab invalidation, panel with Copy / Download JSON
// and the SHA-256 of the file). The proteins load through the page's own loader: the same requests as a click on
// their chips, nothing else. The layout checks of the page run on the real state, once per drawer section. Nothing is
// sent anywhere; the page's protein, modes and open sections are restored afterwards.
import {
  HEADLESS_NOTE, PROTEIN_LAYOUT_STATES, PROTEIN_PERF_SCHEMA, PROTEIN_RUN_TIMING, PROTEIN_SCENARIOS, proteinGpuHeadline, validateProteinPerfReport,
} from './protein-perf-schema.js';
import { runProteinLayoutChecks } from '../protein-layout-checks.js';
import { measureControlledRender } from '../../core/perf/perf-gpu.js';
import { angleBackend, browserInfo, createScenarioHarness, deviceInfo, isHeadlessEnvironment, nextFrame, summarize } from '../../core/perf/perf-harness.js';
import { mountPerfPanel } from '../../core/perf/perf-panel.js';

const MODEL_TIMEOUT_MS = 60000;
export const CPU_NOTE = 'CPU time of renderer.render per frame (WebGL command submission on the main thread), not GPU time';
export const MEMORY_NOTE = 'approximate: JavaScript heap where the browser exposes it (memory); scene = three.js geometry / texture counts and the bytes of the structure’s vertex attributes and indices';
const DETAILS_OF_CARDS = Object.freeze(['proteinSummaryDetails', 'proteinStoryDetails', 'proteinDataDetails', 'paeDetails']);

const pageState = () => ({ visible: document.visibilityState === 'visible', focused: document.hasFocus() });
const round = (v) => (Number.isFinite(v) ? Math.round(v) : null);

/** The model is drawn (or failed) and its secondary data settled (UniProt, PAE, PDBe answered or unavailable). */
export function proteinReady(signals) {
  if (!signals) return false;
  if (signals.model === 'failed') return true;
  return signals.model === 'loaded' && ['uniprot', 'pae', 'experimental'].every((k) => signals[k] && signals[k] !== 'pending');
}

/** The time of the last "lp:model-shown" mark after t0 (performance.now clock), or null. */
export function modelShownAfter(t0, marks = performance.getEntriesByName?.('lp:model-shown') || []) {
  const after = marks.filter((m) => m.startTime >= t0).map((m) => m.startTime);
  return after.length ? Math.max(...after) : null;
}

function pageVersion() {
  const css = [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.getAttribute('href') || '').find((h) => /protein\.css/.test(h));
  const script = [...document.querySelectorAll('script[type="module"]')].map((s) => s.textContent).join('\n');
  return { module: script.match(/living-protein-module\.js\?v=([\w.-]+)/)?.[1] || null, stylesheet: css?.match(/\?v=([\w.-]+)/)?.[1] || null };
}

/**
 * Layout checks on the real page, once per state of PROTEIN_LAYOUT_STATES: a section's details opened (the others
 * closed), its card scrolled into view (inside the phone drawer), then runProteinLayoutChecks. The open sections and
 * the drawer scroll are restored afterwards.
 */
export async function runProteinLayoutStates({ doc = document, win = window, settle, headlessNote = null } = {}) {
  const details = DETAILS_OF_CARDS.map((id) => doc.getElementById(id)).filter(Boolean);
  const saved = details.map((d) => d.open);
  const panels = doc.querySelector('.protein-panels');
  const savedScroll = panels ? panels.scrollTop : 0;
  const states = [];
  try {
    for (const state of PROTEIN_LAYOUT_STATES) {
      if (state.open) {
        for (const d of details) d.open = state.open.includes(d.id);
        const first = doc.getElementById(state.open[0]);
        first?.closest('.protein-card')?.scrollIntoView?.({ block: 'nearest' });
      }
      await settle();
      const result = runProteinLayoutChecks(doc, win);
      states.push({ id: state.id, label: state.label, checks: result.checks.map((c) => ({ id: c.id, pass: c.pass, value: c.value })), allPass: result.allPass });
    }
  } finally {
    details.forEach((d, i) => { d.open = saved[i]; });
    if (panels) panels.scrollTop = savedScroll;
    await settle();
  }
  const checks = states.flatMap((s) => s.checks.map((c) => ({ id: `${s.id}/${c.id}`, pass: c.pass, value: c.value })));
  const out = { viewport: [win.innerWidth, win.innerHeight], mobileLayout: Boolean(win.matchMedia?.('(max-width: 760px)').matches), states, checks, allPass: checks.every((c) => c.pass) };
  if (headlessNote) out.note = headlessNote;
  return out;
}

/**
 * api (protein-app.js perfApi): { webglContext(), drawingBufferSize(), setFrameProbe(p), renderOnce(), setView(target, camera),
 *   view(), sceneMemory(), accession(), loadProtein(accession), signals(), firstModel(), paeRegion(), setPaeRegion(region|null),
 *   setObservedMode(on), modes(), state(), restore(saved) }
 */
export function createProteinPerfRunner({ api, onProgress = () => {}, timing = PROTEIN_RUN_TIMING, modelTimeoutMs = MODEL_TIMEOUT_MS, layoutStates = runProteinLayoutStates }) {
  let cpu = null; // { since, samples } of the current scenario
  const setFrameProbe = (probe) => api.setFrameProbe(probe ? {
    before(renderer) { probe.before(renderer); this.t = performance.now(); },
    after(renderer) {
      const d = performance.now() - this.t;
      probe.after(renderer);
      if (cpu && performance.now() >= cpu.since) cpu.samples.push(d);
    },
  } : null);
  const harness = createScenarioHarness({
    gl: api.webglContext(), setFrameProbe, setView: (target, camera) => api.setView(target, camera), timing, pageState, reportModes: true,
  });
  const { waitUntil, framesScenario } = harness;
  const settle = async (frames = 10) => { for (let i = 0; i < frames; i++) await nextFrame(); };
  const measureControlled = async () => {
    const c = await measureControlledRender({ gl: api.webglContext(), renderOnce: api.renderOnce, samples: 16, drop: 1 });
    return c.available && !c.disjoint && c.samples ? { p50Ms: c.p50Ms, p90Ms: c.p90Ms, samples: c.samples } : null;
  };

  /** Loads a protein through the page; { ok, reason, shownMs, readyMs, source }. */
  async function load(accession) {
    api.setPaeRegion(null); api.setObservedMode(false);
    const t0 = performance.now();
    const pending = Promise.resolve(api.loadProtein(accession)).catch(() => {});
    const ok = await waitUntil(() => api.accession() === accession && proteinReady(api.signals()), modelTimeoutMs);
    await pending;
    const signals = api.signals();
    const shownAt = modelShownAfter(t0);
    const out = { shownMs: shownAt === null ? null : round(shownAt - t0), readyMs: ok ? round(performance.now() - t0) : null, source: signals.modelSource ?? null };
    if (!ok) return { ...out, ok: false, reason: `${accession}: model and its data not settled within ${modelTimeoutMs / 1000} s (${JSON.stringify(signals)})` };
    if (signals.model !== 'loaded') return { ...out, ok: false, reason: `${accession}: AlphaFold model unavailable (fallback trace): not measured` };
    return { ...out, ok: true };
  }

  let warm = null;
  async function prepare(scenario) {
    const loaded = await load(scenario.accession);
    if (scenario.id === 'E') warm = { accession: scenario.accession, shownMs: loaded.shownMs, source: loaded.source };
    if (!loaded.ok) return { invalid: loaded.reason };
    if (scenario.mode === 'pae') {
      const node = document.getElementById('paeDetails'); if (node) node.open = true;
      const region = api.paeRegion();
      if (!region) return { invalid: `PAE relative mode unavailable (PAE ${api.signals().pae}, UniProt ${api.signals().uniprot})` };
      api.setPaeRegion(region);
    }
    if (scenario.mode === 'observed') {
      if (api.signals().experimental !== 'loaded') return { invalid: `observed mode unavailable (PDBe experimental context ${api.signals().experimental})` };
      api.setObservedMode(true);
    }
    await settle();
    const v = api.view();
    cpu = { since: performance.now() + timing.warmupMs, samples: [] };
    return { orbit: false, target: v.target, camera: v.camera, extra: { protein: scenario.accession, model: { shownMs: loaded.shownMs, readyMs: loaded.readyMs, source: loaded.source }, modes: api.modes(), runtime: api.signals() } };
  }

  async function run() {
    const saved = api.state();
    const headless = isHeadlessEnvironment();
    const start = pageState();
    const report = {
      schema: PROTEIN_PERF_SCHEMA, createdAt: new Date().toISOString(),
      environment: { headless, pageVisible: start.visible, pageFocused: start.focused },
      device: (() => { const d = deviceInfo(api.webglContext(), api.drawingBufferSize()); return { ...d, browser: browserInfo(d.userAgent), angleBackend: angleBackend(d.gpuRenderer) }; })(),
      page: { url: location.pathname + location.search, origin: location.origin, version: pageVersion(), assets: [] },
      pageLoad: null, modelLoad: null, timing, scenarios: [],
    };
    if (headless) report.environment.note = HEADLESS_NOTE;
    const nav = performance.getEntriesByType('navigation')[0] || null;
    const first = api.firstModel();
    report.pageLoad = {
      clock: 'ms since the navigation start (performance.now)',
      responseEndMs: round(nav?.responseEnd), domContentLoadedMs: round(nav?.domContentLoadedEventEnd), loadEventMs: round(nav?.loadEventEnd),
      firstModelShownMs: first ? round(first.atMs) : null, firstModelSource: first?.source ?? null, firstModelAccession: first?.accession ?? null,
      note: 'first model shown = the first AlphaFold model drawn by this page load (performance mark lp:model-shown)',
    };
    try {
      // The layout checks on p53 with its data settled (the state the page opens on).
      const ready = await load('P04637');
      report.layout = await layoutStates({ settle: () => settle(6), headlessNote: headless ? HEADLESS_NOTE : null });
      if (!ready.ok) report.layout.loadProblem = ready.reason;
      for (const s of PROTEIN_SCENARIOS) {
        if (harness.isAborted()) break;
        onProgress({ id: s.id, label: s.label, state: 'running' });
        let result;
        try {
          result = await framesScenario(s.id, () => prepare(s), { measureControlled });
          if (result.valid) {
            const end = pageState();
            Object.assign(result, {
              cpuFrameMs: summarize(cpu?.samples || []), cpuNote: CPU_NOTE, sceneMemory: api.sceneMemory(), memoryNote: MEMORY_NOTE,
              pageVisible: end.visible, pageFocused: end.focused,
            });
          }
        } catch (error) { result = harness.invalid(s.id, `error: ${error?.message || error}`); }
        cpu = null;
        report.scenarios.push(result);
        onProgress({ id: s.id, label: s.label, state: result.valid ? 'done' : 'invalid', reason: result.reason });
      }
    } finally {
      api.setFrameProbe(null);
      if (!harness.isAborted()) await api.restore(saved);
    }
    report.modelLoad = {
      cold: { accession: first?.accession ?? null, shownMs: first ? round(first.atMs) : null, source: first?.source ?? null, note: 'the first model of the page load, ms since the navigation start; source = network or the browser cache of an earlier visit' },
      warm: { accession: warm?.accession ?? null, shownMs: warm?.shownMs ?? null, source: warm?.source ?? null, note: 'scenario E: p53 loaded again in the same session, ms from the load call to the model shown' },
    };
    report.device.canvas = api.drawingBufferSize();
    report.headline = report.scenarios.map((s) => ({ id: s.id, ...(proteinGpuHeadline(s) || { kind: null, controlledRenderMs: null, lowModeP50Ms: null, totalGpuMs: null, rawP50Ms: null }) }));
    report.validation = validateProteinPerfReport(report);
    return report;
  }

  return { run, dispose() { harness.dispose(); } };
}

export function proteinNotes(report) {
  const l = report.layout;
  const notes = [];
  if (l) {
    const failed = l.checks.filter((c) => !c.pass).map((c) => c.id);
    notes.push(`Layout (${l.mobileLayout ? 'mobile' : 'desktop'} ${l.viewport.join('×')}, ${l.states.length} drawer states): ${l.allPass ? 'all checks passed' : `failed: ${failed.join(', ')}`}.`);
  }
  const m = report.modelLoad;
  if (m) notes.push(`Model load: cold ${m.cold.shownMs ?? '—'} ms (${m.cold.source ?? 'unknown'}), warm ${m.warm.shownMs ?? '—'} ms (${m.warm.source ?? 'unknown'}).`);
  const cpu = (report.scenarios || []).filter((s) => s.valid && s.cpuFrameMs).map((s) => `${s.id} ${s.cpuFrameMs.p50Ms} ms`);
  if (cpu.length) notes.push(`CPU per frame (render call, p50): ${cpu.join(', ')}.`);
  return notes;
}

export function mountProteinPerfRun({ api }) {
  return mountPerfPanel({
    schema: PROTEIN_PERF_SCHEMA, scenarios: PROTEIN_SCENARIOS, timing: PROTEIN_RUN_TIMING, filePrefix: 'lumi-protein-perf', showSha256: true,
    intro: `Six fixed scenarios (A–F: the four proteins, then p53 with the PAE map and its relative mode, and the observed mode), each ${PROTEIN_RUN_TIMING.warmupMs / 1000} s warm-up + ${PROTEIN_RUN_TIMING.measureMs / 1000} s measurement, plus the model load times and the layout checks on every drawer section; about 2 minutes. The proteins load as with their chips; results stay on this page; nothing is sent.`,
    createRunner: (onProgress) => createProteinPerfRunner({ api, onProgress }),
    extraNotes: proteinNotes,
  });
}
