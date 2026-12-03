// LOT 55 — Living Protein ?perf=1 (lumi-protein-perf/1): opt-in loading, the schema, the GPU modes, the layout checks
// in the JSON, and the registry contract (mobile / measured-performance) with good and bad reports.
// Fixture: tests/fixtures/protein-perf-local-headless-m390.json = the local check run of LOT 55 (headless Chrome, GTX 1650,
// 390×844 emulated, replayed AlphaFold / UniProt / PDBe responses): a real output of the runner, not a device measurement.
import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HEADLESS_NOTE, PROTEIN_LAYOUT_CHECK_IDS, PROTEIN_LAYOUT_STATES, PROTEIN_PERF_SCHEMA, PROTEIN_RUN_TIMING, PROTEIN_SCENARIOS, validateProteinPerfReport,
} from '../src/protein/perf/protein-perf-schema.js';
import { gpuModes } from '../src/core/perf/perf-stats.js';
import { EARTH_GPU_FIELDS_NOTE, gpuModesSummary, jsonSha256 } from '../src/core/perf/perf-panel.js';
import { isMobileLayoutRun, measuredRunReportErrors, validateObservatoryRegistry } from '../src/core/observatory/module-contract.js';
import { OBSERVATORY_REGISTRY } from '../src/config/observatory-registry.js';
import { PLATFORM_TAXONOMY } from '../src/config/platform-taxonomy.js';
import { SOURCE_DEFINITIONS } from '../src/config/source-registry.js';
import {
  CAPABILITY_DEFINITIONS, OBSERVATORY_CAPABILITIES, OBSERVATORY_CAPABILITY_EVIDENCE, OBSERVATORY_CAPABILITY_LIMITS, OBSERVATORY_MEASURED,
} from '../src/config/capability-registry.js';
import { validatePerfReport } from '../src/himalaya/perf/perf-schema.js';
import { validateEarthPerfReport } from '../src/earth/perf/earth-perf-schema.js';

const text = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const FIXTURE = JSON.parse(text('tests/fixtures/protein-perf-local-headless-m390.json'));
const clone = (v) => JSON.parse(JSON.stringify(v));
const problems = (mutate) => { const r = clone(FIXTURE); mutate(r); return validateProteinPerfReport(r); };
const PHONE_UA = 'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36';
const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';
/** The fixture as a real phone report (not headless, a mobile user agent). */
const phoneReport = () => { const r = clone(FIXTURE); r.environment = { headless: false, pageVisible: true, pageFocused: true }; delete r.layout.note; r.device.userAgent = PHONE_UA; r.validation = validateProteinPerfReport(r); return r; };
const VALIDATORS = { 'lumi-himalaya-perf/': validatePerfReport, 'lumi-earth-perf/': validateEarthPerfReport, 'lumi-protein-perf/': validateProteinPerfReport };

describe('LOT 55: the measurement code loads only with ?perf=1', () => {
  it('one dynamic import behind the parameter; the scene hook is null by default and only checked', () => {
    const app = text('src/protein/protein-app.js');
    expect(app).toContain("if (new URLSearchParams(window.location.search).get('perf') === '1') {");
    expect(app.match(/import\('\.\/perf\/protein-perf-run\.js'\)/g)).toHaveLength(1);
    expect(app).not.toMatch(/^\s*import\s[^;]*perf\//m);
    const scene = text('src/protein/protein-scene.js');
    expect(scene).toContain('let frameProbe = null;');
    expect(scene).toContain('if (frameProbe) frameProbe.before(renderer);\n    renderer.render(scene, camera);\n    if (frameProbe) frameProbe.after(renderer);');
    expect(text('living-protein.html')).not.toMatch(/perf/);
  });

  it('zero new requests: no network API in the protein perf modules; the proteins load through the page loader', () => {
    for (const file of ['src/protein/perf/protein-perf-run.js', 'src/protein/perf/protein-perf-schema.js']) {
      expect(text(file), file).not.toMatch(/\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|new Image\(|https?:\/\//);
    }
    expect(text('src/protein/protein-app.js')).toContain('loadProtein: (accession) => loadModel(accession),');
  });

  it('the GPU modes note is per observatory: Earth keeps its exact text, Protein has no wind / currents sentence', () => {
    const earthText = 'GPU timer modes: the low mode is the render; 5-12 ms samples are a phase collision, not cost; vsync waits span the wait for the display. A 0.3 % phase collision, 0.0 % vsync. Headline: the controlled render (16 back-to-back renders, the first dropped); fields = the wind / currents GPU work outside the render timer.';
    const report = { scenarios: [{ id: 'A', valid: true, excludedHiddenSamples: 0, gpuModes: { phaseCollisionPct: 0.3, vsyncWaitPct: 0, thresholdsMs: { phaseCollisionMin: 5, phaseCollisionMax: 12 } } }] };
    expect(gpuModesSummary(report, { fieldsNote: EARTH_GPU_FIELDS_NOTE })).toBe(earthText);
    expect(text('src/earth/perf/earth-perf-run.js')).toContain("filePrefix: 'lumi-earth-perf', gpuFieldsNote: EARTH_GPU_FIELDS_NOTE,");
    const protein = gpuModesSummary(FIXTURE);
    expect(protein).not.toMatch(/wind|currents|fields/);
    expect(protein).toMatch(/Headline: the controlled render \(16 back-to-back renders, the first dropped\)\.$/);
    expect(text('src/protein/perf/protein-perf-run.js')).not.toContain('gpuFieldsNote');
    expect(text('src/himalaya/perf/perf-run.js')).not.toContain('gpuFieldsNote'); // Himalaya reports carry no GPU modes
  });

  it('the panel shows the SHA-256 of the exact downloaded JSON (opt-in; Earth and Himalaya unchanged)', async () => {
    expect(await jsonSha256('{"a":1}')).toBe('015abd7f5cc57a2dd94b7590f04ad8084273905ee33ec5cebeae62276a97f862');
    expect(await jsonSha256('x', null)).toBeNull();
    expect(text('src/protein/perf/protein-perf-run.js')).toContain("filePrefix: 'lumi-protein-perf', showSha256: true,");
    expect(text('src/earth/perf/earth-perf-run.js')).not.toContain('showSha256');
  });
});

describe('LOT 55: schema lumi-protein-perf/1', () => {
  it('six fixed scenarios A-F (the four proteins, p53 + PAE relative mode, p53 + observed mode), 3 s + 10 s', () => {
    expect(PROTEIN_PERF_SCHEMA).toBe('lumi-protein-perf/1');
    expect(PROTEIN_SCENARIOS.map((s) => [s.id, s.accession, s.mode])).toEqual([
      ['A', 'P04637', null], ['B', 'P69905', null], ['C', 'P61626', null], ['D', 'P00918', null], ['E', 'P04637', 'pae'], ['F', 'P04637', 'observed'],
    ]);
    expect(PROTEIN_RUN_TIMING).toEqual({ warmupMs: 3000, measureMs: 10000 });
  });

  it('the local run is a valid report: meta, load times, every scenario valid with modes, CPU, memory, page state', () => {
    expect(validateProteinPerfReport(FIXTURE)).toEqual([]);
    expect(FIXTURE.validation).toEqual([]);
    expect(FIXTURE.environment).toMatchObject({ headless: true, note: HEADLESS_NOTE, pageVisible: true, pageFocused: true });
    expect(FIXTURE.device).toMatchObject({ angleBackend: 'D3D11', browser: { name: 'Chrome' }, devicePixelRatio: 3, viewport: [390, 844] });
    expect(FIXTURE.modelLoad.warm).toMatchObject({ accession: 'P04637', source: 'cache' });
    for (const s of FIXTURE.scenarios) {
      expect(s.valid, s.id).toBe(true);
      expect(Object.keys(s)).toEqual(expect.arrayContaining(['gpuModes', 'controlledRenderMs', 'totalGpuMs', 'cpuFrameMs', 'sceneMemory', 'memoryNote', 'pageVisible', 'pageFocused', 'model', 'modes']));
    }
    expect(FIXTURE.headline.map((h) => h.kind)).toEqual(Array(6).fill('controlled'));
  });

  it('refused: wrong order, a mode not on, an invalid scenario with numbers, headless without its note, missing meta', () => {
    expect(problems((r) => { r.scenarios.reverse(); })).toContain('scenarios must be A, B, C, D, E, F in order');
    expect(problems((r) => { r.scenarios[4].modes = { paeRelative: null, observed: false }; })).toContain('E: the PAE relative mode must be on');
    expect(problems((r) => { r.scenarios[5].modes = { paeRelative: null, observed: false }; })).toContain('F: the observed mode must be on');
    expect(problems((r) => { r.scenarios[1].protein = 'P04637'; })).toContain('B: protein must be P69905');
    expect(problems((r) => { Object.assign(r.scenarios[2], { valid: false, reason: 'x' }); })).toContain('C: an invalid scenario reports no numbers');
    expect(problems((r) => { delete r.environment.note; })).toContain('a headless run must carry the headless note');
    expect(problems((r) => { delete r.environment.pageFocused; })).toContain('environment.pageVisible and environment.pageFocused must be boolean');
    expect(problems((r) => { delete r.device.angleBackend; })).toContain('device.angleBackend must be a string or null');
    expect(problems((r) => { r.modelLoad.cold.source = 'disk'; })).toContain('modelLoad.cold { shownMs, source, note } required');
    expect(problems((r) => { r.scenarios[0].cpuNote = undefined; })).toContain('A: cpuNote required');
  });
});

describe('LOT 55: the three GPU modes', () => {
  it('low mode = the render, 5-12 ms = phase collision, >= 0.9 × the refresh interval = vsync wait (60 Hz)', () => {
    const m = gpuModes([0.6, 0.7, 0.8, 7.5, 16.4, 13.2], 60);
    expect(m).toMatchObject({ lowModeSamples: 3, phaseCollisionSamples: 1, vsyncWaitSamples: 1, otherSamples: 1, lowModeP50Ms: 0.7 });
  });

  it('in the report the modes add up to gpu.count; a broken sum is refused', () => {
    for (const s of FIXTURE.scenarios) {
      const m = s.gpuModes;
      expect(m.lowModeSamples + m.phaseCollisionSamples + (m.vsyncWaitSamples ?? 0) + m.otherSamples, s.id).toBe(s.gpu.count);
    }
    expect(problems((r) => { r.scenarios[0].gpuModes.lowModeSamples += 1; })).toContain('A: the modes must add up to gpu.count');
    expect(problems((r) => { r.scenarios[0].controlledRenderMs = { p50Ms: 1 }; })).toContain('A: controlledRenderMs must be { p50Ms, p90Ms, samples } or null');
  });
});

describe('LOT 55: the layout checks in the JSON', () => {
  it('four drawer states, each with every protein layout check, flattened as state/check', () => {
    const { layout } = FIXTURE;
    expect(layout.mobileLayout).toBe(true);
    expect(layout.states.map((s) => s.id)).toEqual(PROTEIN_LAYOUT_STATES.map((s) => s.id));
    expect(PROTEIN_LAYOUT_STATES.map((s) => s.id)).toEqual(['default', 'subject', 'confidence', 'pae']);
    for (const state of layout.states) expect(state.checks.map((c) => c.id)).toEqual([...PROTEIN_LAYOUT_CHECK_IDS]);
    expect(layout.checks).toHaveLength(4 * PROTEIN_LAYOUT_CHECK_IDS.length);
    expect(layout.checks[0].id).toBe('default/panels-no-overlap');
    expect(layout.states.find((s) => s.id === 'pae').checks.find((c) => c.id === 'bar-contrast').value).toMatchObject({ applies: true });
    expect(layout.allPass).toBe(true);
  });

  it('refused: a missing state, a missing check, allPass not matching the checks', () => {
    expect(problems((r) => { r.layout.states.pop(); })).toContain('layout.states must be default, subject, confidence, pae in order');
    expect(problems((r) => { r.layout.states[1].checks = r.layout.states[1].checks.filter((c) => c.id !== 'bar-contrast'); r.layout.checks = r.layout.checks.filter((c) => c.id !== 'subject/bar-contrast'); }))
      .toContain(`layout state subject: every protein layout check required (${PROTEIN_LAYOUT_CHECK_IDS.join(', ')})`);
    expect(problems((r) => { r.layout.checks[3].pass = false; })).toEqual(expect.arrayContaining(['layout.allPass must equal every check passing']));
  });

  it('runProteinLayoutStates opens each section in turn, records every check and restores the page', async () => {
    const opened = [];
    const details = Object.fromEntries(['proteinSummaryDetails', 'proteinStoryDetails', 'proteinDataDetails', 'paeDetails'].map((id) => [id, { id, open: id === 'proteinSummaryDetails', closest: () => ({ scrollIntoView: () => {} }) }]));
    const zero = () => ({ left: 0, top: 0, width: 0, height: 0 });
    const bar = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 103 }) };
    const doc = {
      getElementById: (id) => details[id] || null,
      querySelector: (sel) => (sel === '.protein-bar' ? bar : null),
      querySelectorAll: () => [],
      documentElement: { scrollWidth: 390 },
    };
    const win = {
      innerWidth: 390, innerHeight: 844, matchMedia: () => ({ matches: true }),
      getComputedStyle: () => ({ position: 'static', display: 'block', visibility: 'visible', backgroundImage: 'linear-gradient(rgba(4, 5, 11, 0.96) 0%, rgba(4, 5, 11, 0.92) 86%, rgba(4, 5, 11, 0) 100%)' }),
    };
    void zero;
    const { runProteinLayoutStates } = await import('../src/protein/perf/protein-perf-run.js');
    const layout = await runProteinLayoutStates({ doc, win, settle: async () => { opened.push(Object.values(details).filter((d) => d.open).map((d) => d.id)); } });
    expect(opened.slice(0, 4)).toEqual([['proteinSummaryDetails'], ['proteinSummaryDetails', 'proteinStoryDetails'], ['proteinDataDetails'], ['paeDetails']]);
    expect(Object.values(details).map((d) => d.open)).toEqual([true, false, false, false]); // restored
    expect(layout.states.map((s) => s.id)).toEqual(['default', 'subject', 'confidence', 'pae']);
    for (const s of layout.states) expect(s.checks.map((c) => c.id)).toEqual([...PROTEIN_LAYOUT_CHECK_IDS]);
    expect(layout.mobileLayout).toBe(true);
  });
});

describe('LOT 55: the runner on a synthetic page (GPU timer modes, CPU, model loads, restore)', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  // LOT 60 (intentional): deterministic. The frames (rAF stub, a 60 Hz display), the warm-up / measurement windows and the
  // model load run on fake timers advanced 1 ms at a time, so every window holds the same frames whatever the machine load
  // (the assertions are unchanged; under load the real-time version could see too few frames to meet the 8 ms sample).
  it('six valid scenarios; E in the PAE relative mode, F in the observed mode; the page restored', async () => {
    const doc = new EventTarget();
    Object.assign(doc, { hidden: false, visibilityState: 'visible', hasFocus: () => true, getElementById: () => null, querySelectorAll: () => [], querySelector: () => null, documentElement: { scrollWidth: 390 } });
    let probe = null;
    vi.stubGlobal('document', doc);
    vi.stubGlobal('window', { innerWidth: 390, innerHeight: 844, devicePixelRatio: 3 });
    vi.stubGlobal('location', { pathname: '/living-protein.html', search: '?perf=1', origin: 'http://127.0.0.1:8783' });
    vi.stubGlobal('navigator', { userAgent: PHONE_UA, webdriver: false });
    // A GPU timer whose samples cycle through the three modes: 1 ms (render), 8 ms (phase collision), 16.5 ms (vsync wait).
    const cycle = [1, 1, 1, 8, 16.5]; let n = 0; const results = new Map();
    const ext = { TIME_ELAPSED_EXT: 't', GPU_DISJOINT_EXT: 'disjoint' };
    const gl = {
      getExtension: (name) => (name === 'EXT_disjoint_timer_query_webgl2' ? ext : null), getParameter: () => false,
      createQuery: () => ({}), beginQuery: () => {}, endQuery: () => {}, deleteQuery: () => {},
      getQueryParameter: (q, p) => { if (p === 'avail') return true; if (!results.has(q)) results.set(q, cycle[n++ % cycle.length] * 1e6); return results.get(q); },
      QUERY_RESULT_AVAILABLE: 'avail', QUERY_RESULT: 'result',
    };
    // A 60 Hz display: frames of 17 / 16 / 17 ms (mean 16.67 ms) on the fake clock (LOT 60).
    const frameMs = [17, 16, 17]; let f = 0;
    vi.stubGlobal('requestAnimationFrame', (cb) => setTimeout(() => { if (probe) { probe.before({}); probe.after({ info: { render: { calls: 1, triangles: 75264 } } }); } cb(performance.now()); }, frameMs[f++ % frameMs.length]));
    const calls = { loads: [], pae: [], observed: [], restored: null };
    let accession = 'P04637'; let signals = { model: 'loaded', modelSource: 'network', uniprot: 'loaded', pae: 'loaded', experimental: 'loaded' };
    let modes = { paeRelative: null, observed: false };
    const api = {
      webglContext: () => gl, drawingBufferSize: () => [1170, 2532], setFrameProbe: (p) => { probe = p; }, renderOnce: () => {},
      setView: () => {}, view: () => ({ target: [0, 0, 0], camera: [0, 0, 120] }),
      sceneMemory: () => ({ geometries: 1, textures: 1, attributeBytes: 1505760, indexBytes: 451584 }),
      accession: () => accession, signals: () => signals, firstModel: () => ({ atMs: 1400, accession: 'P04637', source: 'network' }),
      loadProtein: async (a) => { calls.loads.push(a); accession = a; signals = { ...signals, model: 'loading' }; await new Promise((r) => setTimeout(r, 5)); signals = { ...signals, model: 'loaded', modelSource: 'cache' }; },
      paeRegion: () => ({ label: 'DNA binding', start: 102, end: 292 }),
      setPaeRegion: (region) => { calls.pae.push(region); modes = { ...modes, paeRelative: region, ...(region ? { observed: false } : {}) }; },
      setObservedMode: (on) => { calls.observed.push(on); modes = { ...modes, observed: Boolean(on), ...(on ? { paeRelative: null } : {}) }; },
      modes: () => ({ ...modes }), state: () => ({ accession: 'P04637', open: {} }), restore: async (s) => { calls.restored = s; },
    };
    const layout = { viewport: [390, 844], mobileLayout: true, states: PROTEIN_LAYOUT_STATES.map((s) => ({ id: s.id, label: s.label, checks: PROTEIN_LAYOUT_CHECK_IDS.map((id) => ({ id, pass: true, value: null })), allPass: true })), allPass: true };
    layout.checks = layout.states.flatMap((s) => s.checks.map((c) => ({ id: `${s.id}/${c.id}`, pass: true, value: null })));
    const { createProteinPerfRunner } = await import('../src/protein/perf/protein-perf-run.js');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    const runner = createProteinPerfRunner({ api, timing: { warmupMs: 30, measureMs: 120 }, layoutStates: async () => layout });
    let finished = false;
    const running = runner.run().finally(() => { finished = true; });
    for (let steps = 0; !finished && steps < 400000; steps++) await vi.advanceTimersByTimeAsync(1);
    expect(finished).toBe(true);
    const report = await running;
    runner.dispose();
    expect(report.scenarios.map((s) => [s.id, s.valid, s.protein])).toEqual(PROTEIN_SCENARIOS.map((s) => [s.id, true, s.accession]));
    expect(calls.loads).toEqual(['P04637', 'P04637', 'P69905', 'P61626', 'P00918', 'P04637', 'P04637']); // layout first, then A-F
    expect(report.scenarios[4].modes.paeRelative).toEqual({ label: 'DNA binding', start: 102, end: 292 });
    expect(report.scenarios[5].modes).toEqual({ paeRelative: null, observed: true });
    for (const s of report.scenarios) {
      const m = s.gpuModes;
      expect(m.lowModeSamples, s.id).toBeGreaterThan(0);
      expect(m.phaseCollisionSamples, s.id).toBeGreaterThan(0);
      expect(m.lowModeSamples + m.phaseCollisionSamples + (m.vsyncWaitSamples ?? 0) + m.otherSamples).toBe(s.gpu.count);
      expect(m.lowModeP50Ms).toBe(1);
      expect(s.cpuFrameMs).not.toBeNull();
      expect(s.pageVisible && s.pageFocused).toBe(true);
    }
    expect(report.modelLoad.cold).toMatchObject({ accession: 'P04637', shownMs: 1400, source: 'network' });
    expect(report.modelLoad.warm).toMatchObject({ accession: 'P04637', source: 'cache' });
    expect(calls.restored).toEqual({ accession: 'P04637', open: {} });
    expect(report.environment).toEqual({ headless: false, pageVisible: true, pageFocused: true });
    expect(report.layout).toBe(layout);
    // The page origin is local and the timings are synthetic: only the schema-independent parts are asserted above.
    expect(report.validation.filter((p) => !/warm-up \/ measurement/.test(p))).toEqual([]);
  });
});

describe('LOT 55: the registry contract (LOT 28 rule, generic) and the report cross-check', () => {
  const protein = OBSERVATORY_REGISTRY.find((o) => o.id === 'living-protein');
  const ticked = OBSERVATORY_REGISTRY.map((o) => (o.id !== 'living-protein' ? o : {
    ...o, roadmap: { ...o.roadmap, criteria: o.roadmap.criteria.map((c) => (['mobile', 'measured-performance'].includes(c.id) ? { ...c, done: true, evidence: 'test' } : c)) },
  }));
  const contract = (proteinRuns, modules = ticked) => validateObservatoryRegistry(modules, {
    taxonomy: PLATFORM_TAXONOMY, sourceDefinitions: SOURCE_DEFINITIONS, capabilityDefinitions: CAPABILITY_DEFINITIONS,
    observatoryCapabilities: OBSERVATORY_CAPABILITIES, observatoryCapabilityEvidence: OBSERVATORY_CAPABILITY_EVIDENCE,
    observatoryCapabilityLimits: OBSERVATORY_CAPABILITY_LIMITS, observatoryMeasured: { ...OBSERVATORY_MEASURED, 'living-protein': proteinRuns },
  }).errors.filter((e) => /living-protein|Criterion/.test(`${e.message} ${e.module || ''}`) || ['mobile-without-layout-run', 'measured-performance-without-runs'].includes(e.code)).map((e) => e.code);
  const sha = 'a'.repeat(64);
  const desktop = { role: 'desktop', device: 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 (0x00001F91) Direct3D11 vs_5_0 ps_5_0, D3D11)', browser: 'Chrome 158', date: '2026-12-03', file: 'docs/perf/protein-desktop.json', sha256: sha, headless: false, allScenariosValid: true, userAgent: DESKTOP_UA, viewport: [1528, 698], layoutAllPass: true };
  const phone = { role: 'mobile', device: 'Adreno (TM) 740', browser: 'Chrome 158 Android', date: '2026-12-03', file: 'docs/perf/protein-mobile.json', sha256: sha, headless: false, allScenariosValid: true, userAgent: PHONE_UA, viewport: [384, 832], layoutAllPass: true };

  // LOT 56 (intentional): was "today: neither criterion done, no measured run (nothing ticked by LOT 55)"; the real runs are in.
  it('LOT 56: both criteria done with the two real runs; without them the registry is refused', () => {
    expect(protein.roadmap.criteria.filter((c) => ['mobile', 'measured-performance'].includes(c.id)).map((c) => c.done)).toEqual([true, true]);
    expect(OBSERVATORY_MEASURED['living-protein'].map((r) => r.role)).toEqual(['desktop', 'mobile']);
    expect(contract(OBSERVATORY_MEASURED['living-protein'], OBSERVATORY_REGISTRY)).toEqual([]);
    expect(contract([], OBSERVATORY_REGISTRY)).toEqual(expect.arrayContaining(['measured-performance-without-runs', 'mobile-without-layout-run']));
  });

  it('the rule covers Protein: both criteria pass with a real desktop + phone run, and only then', () => {
    expect(contract([desktop, phone])).toEqual([]);
    expect(contract([])).toEqual(expect.arrayContaining(['measured-performance-without-runs', 'mobile-without-layout-run']));
    expect(contract([desktop])).toEqual(expect.arrayContaining(['measured-performance-without-runs', 'mobile-without-layout-run']));
  });

  it('refused: a desktop user agent ("Desktop site"), headless, a failed layout check, a viewport over 760 px', () => {
    expect(contract([desktop, { ...phone, userAgent: DESKTOP_UA }])).toEqual(expect.arrayContaining(['measured-performance-without-runs', 'mobile-without-layout-run']));
    expect(contract([desktop, { ...phone, headless: true }])).toEqual(expect.arrayContaining(['measured-performance-without-runs', 'mobile-without-layout-run']));
    expect(contract([desktop, { ...phone, layoutAllPass: false }])).toEqual(['mobile-without-layout-run']);
    expect(contract([desktop, { ...phone, viewport: [980, 2000] }])).toEqual(expect.arrayContaining(['mobile-without-layout-run']));
    expect(isMobileLayoutRun(phone)).toBe(true);
  });

  it('the cross-check: the entry must equal its report and the report must pass its schema', () => {
    const report = phoneReport();
    expect(report.validation).toEqual([]);
    const run = { ...phone, device: report.device.gpuRenderer, createdAt: report.createdAt, userAgent: report.device.userAgent, viewport: report.device.viewport };
    expect(measuredRunReportErrors(run, report, VALIDATORS)).toEqual([]);
    expect(measuredRunReportErrors({ ...run, headless: false }, FIXTURE, VALIDATORS)).toEqual(expect.arrayContaining(['headless differs from environment.headless', 'userAgent differs from device.userAgent']));
    const failed = clone(report); failed.layout.states[3].checks[7].pass = false; failed.layout.states[3].allPass = false; failed.layout.checks[31].pass = false; failed.layout.allPass = false;
    expect(validateProteinPerfReport(failed)).toEqual([]);
    expect(measuredRunReportErrors(run, failed, VALIDATORS)).toEqual(['layoutAllPass differs from layout.allPass']);
    const invalidScenario = clone(report); Object.assign(invalidScenario.scenarios[2], { valid: false, reason: 'tab hidden', frames: null, gpu: null, switch: null });
    expect(measuredRunReportErrors(run, invalidScenario, VALIDATORS)).toEqual(['allScenariosValid differs from the scenarios of the report']);
    expect(measuredRunReportErrors(run, { ...report, schema: 'lumi-other-perf/1' }, VALIDATORS)[0]).toBe('no validator for schema lumi-other-perf/1');
  });

  it('every report already in the registry (Himalaya, Earth) is consistent with its entry', () => {
    for (const [id, runs] of Object.entries(OBSERVATORY_MEASURED)) {
      for (const run of runs) expect(measuredRunReportErrors(run, JSON.parse(text(run.file)), VALIDATORS), `${id} ${run.file}`).toEqual([]);
    }
  });
});
