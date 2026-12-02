// LOT 56: Living Protein 12/12 - the two real-device reports of 2026-12-02 (owner runs on production,
// deploy-himalaya-39) in docs/perf/ and the registry; `mobile` and `measured-performance` ticked through the contract.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  OBSERVATORY_MEASURED, describeMeasuredRun, getObservatoryUnmeasured, measuredRunTitle, measuredRunView,
} from '../src/config/capability-registry.js';
import { OBSERVATORY_REGISTRY } from '../src/config/observatory-registry.js';
import {
  isGtx1650DesktopRun, isMobileLayoutRun, measuredPerformanceStatus, measuredRunReportErrors,
} from '../src/core/observatory/module-contract.js';
import { PROTEIN_PERF_SCHEMA, validateProteinPerfReport } from '../src/protein/perf/protein-perf-schema.js';

const DESKTOP = 'docs/perf/2026-12-02-protein-desktop-gtx1650-edge158-lot55.json';
const PHONE = 'docs/perf/2026-12-02-protein-mobile-adreno740-edgea158-lot55.json';
// As delivered by the owner (the downloaded files; the SHA-256 shown in the ?perf=1 panel).
const SHA = {
  [DESKTOP]: '509062ce609db26b9b62bb36c46fccaad82f7c1284967fb6acc5486c9e75cb15',
  [PHONE]: 'c64d6a539cb090ddf6cee3a6a1437274ff3392d332fd3cddc83575b70985534a',
};
const buf = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url));
const report = (p) => JSON.parse(buf(p));
const runs = OBSERVATORY_MEASURED['living-protein'];
const byRole = Object.fromEntries(runs.map((r) => [r.role, r]));
const VALIDATORS = { 'lumi-protein-perf/': validateProteinPerfReport };
const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]));

describe('LOT 56: the two reports, byte for byte, valid, real devices on production', () => {
  it.each([DESKTOP, PHONE])('%s: SHA-256 as delivered, schema valid, not headless, every scenario valid, layout passed', (file) => {
    expect(crypto.createHash('sha256').update(buf(file)).digest('hex')).toBe(SHA[file]);
    const r = report(file);
    expect(r.schema).toBe(PROTEIN_PERF_SCHEMA);
    expect(validateProteinPerfReport(r)).toEqual([]);
    expect(r.validation).toEqual([]);
    expect(r.environment).toEqual({ headless: false, pageVisible: true, pageFocused: true });
    expect([r.page.origin, r.page.url, r.page.version.stylesheet]).toEqual(['https://luminomorphism.ro', '/living-protein.html?perf=1', 'lot54protein1']);
    expect(r.scenarios.map((s) => [s.id, s.valid])).toEqual(['A', 'B', 'C', 'D', 'E', 'F'].map((id) => [id, true]));
    expect(r.layout.allPass).toBe(true);
    expect(r.layout.states.map((s) => [s.id, s.allPass, s.checks.length])).toEqual(['default', 'subject', 'confidence', 'pae'].map((id) => [id, true, 8]));
  });

  it('desktop: Edge 158 on Windows, GTX 1650 (ANGLE D3D11), 1528×698, DPR 1.25, GPU timer', () => {
    const { device, createdAt } = report(DESKTOP);
    expect(createdAt).toBe('2026-12-02T11:09:51.555Z');
    expect(device.userAgent).toMatch(/Windows NT 10\.0; Win64; x64.*Edg\/158\./);
    expect(device.userAgent).not.toMatch(/Mobile/);
    expect([device.gpuRenderer, device.angleBackend, device.browser, device.timerQuery]).toEqual([
      'ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 (0x00001F91) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'D3D11', { name: 'Edge', version: '158.0.0.0' }, true]);
    expect([device.viewport, device.devicePixelRatio, report(DESKTOP).layout.mobileLayout]).toEqual([[1528, 698], 1.25, false]);
  });

  it('phone: Edge Android 158 (EdgA), Adreno 740, 360×615, DPR 4, mobile layout, no GPU timer', () => {
    const { device, createdAt, layout } = report(PHONE);
    expect(createdAt).toBe('2026-12-02T11:18:37.591Z');
    expect(device.userAgent).toMatch(/Android .*Mobile Safari.*EdgA\/158\./);
    expect([device.gpuRenderer, device.browser, device.timerQuery]).toEqual(['ANGLE (Qualcomm, Adreno (TM) 740, OpenGL ES 3.2)', { name: 'Edge', version: '158.0.0.0' }, false]);
    expect([device.viewport, device.devicePixelRatio, layout.mobileLayout]).toEqual([[360, 615], 4, true]);
  });
});

describe('LOT 56: OBSERVATORY_MEASURED["living-protein"] equals the reports', () => {
  it('two primary runs, desktop then phone, citing the docs/perf/ files and their SHA-256', () => {
    expect(runs.map((r) => [r.role, r.primary, r.file, r.sha256, r.date])).toEqual([
      ['desktop', true, DESKTOP, SHA[DESKTOP], '2026-12-02'],
      ['mobile', true, PHONE, SHA[PHONE], '2026-12-02'],
    ]);
    expect(runs.map((r) => r.browser)).toEqual(['Edge 158 desktop (Windows)', 'Edge 158 Android']);
  });

  it.each([['desktop', DESKTOP], ['mobile', PHONE]])('%s: every value copied from the report (p50 / p95 / max, no mean)', (role, file) => {
    const run = byRole[role];
    const r = report(file);
    const by = (f) => Object.fromEntries(r.scenarios.map((s) => [s.id, f(s)]));
    expect(measuredRunReportErrors(run, r, VALIDATORS)).toEqual([]);
    expect(pick(run, ['device', 'createdAt', 'userAgent', 'devicePixelRatio', 'viewport', 'canvas', 'headless', 'allScenariosValid', 'layoutAllPass'])).toEqual({
      device: r.device.gpuRenderer, createdAt: r.createdAt, userAgent: r.device.userAgent, devicePixelRatio: r.device.devicePixelRatio,
      viewport: r.device.viewport, canvas: r.device.canvas, headless: false, allScenariosValid: true, layoutAllPass: true,
    });
    expect(run.refreshHz).toBe(60);
    expect(r.scenarios.every((s) => s.vsync.refreshHz === 60)).toBe(true);
    expect(run.frames).toEqual(by((s) => pick(s.frames, ['p50Ms', 'p95Ms', 'maxMs', 'over33Ms'])));
    expect(run.cpuFrameMs).toEqual(by((s) => pick(s.cpuFrameMs, ['p50Ms', 'p95Ms', 'maxMs'])));
    expect(run.load).toEqual({
      firstModelShownMs: r.pageLoad.firstModelShownMs, firstModelSource: r.pageLoad.firstModelSource,
      warmModelShownMs: r.modelLoad.warm.shownMs, warmModelSource: r.modelLoad.warm.source,
    });
    expect(run.layout).toEqual({ mobileLayout: r.layout.mobileLayout, allPass: true, states: ['default', 'subject', 'confidence', 'pae'], checks: r.layout.checks.map((c) => pick(c, ['id', 'pass'])) });
    expect(run.layout.checks).toHaveLength(32);
    if (role === 'desktop') {
      expect(run.gpu).toEqual(by((s) => pick(s.gpu, ['p50Ms', 'p95Ms'])));
      expect(run.controlledRenderMs).toEqual(by((s) => s.controlledRenderMs.p50Ms));
      expect(run.memory).toEqual(by((s) => ({ usedMB: Math.round((10 * s.memory.usedJSHeapSize) / 1048576) / 10 })));
    } else {
      expect([run.gpu, run.controlledRenderMs, run.memory]).toEqual(['GPU timer unavailable', null, 'not measurable (browser reports a rounded value)']);
      expect(r.scenarios.every((s) => s.gpu === null && s.gpuNote === 'GPU timer unavailable')).toBe(true);
      // The JS memory figures are rounded by the browser: the same round numbers in every scenario.
      expect([...new Set(r.scenarios.map((s) => `${s.memory.usedJSHeapSize}/${s.memory.totalJSHeapSize}`))]).toEqual(['26000000/39600000']);
    }
  });

  it('key figures (docs/perf/README.md): desktop controlled render 0.17–0.63 ms, 60 FPS, 0 frames over 33 ms; phone 60 FPS, CPU ~0.2–0.3 ms', () => {
    const d = report(DESKTOP); const p = report(PHONE);
    const ctl = d.scenarios.map((s) => s.controlledRenderMs.p50Ms);
    expect([Math.min(...ctl), Math.max(...ctl)]).toEqual([0.172, 0.625]);
    for (const r of [d, p]) {
      expect(r.scenarios.every((s) => s.frames.meanFps === 60 && s.frames.over33Ms === 0)).toBe(true);
      expect(r.scenarios.every((s) => s.excludedHiddenSamples === 0 || s.excludedHiddenSamples == null)).toBe(true);
    }
    const cpu = p.scenarios.map((s) => s.cpuFrameMs.meanMs);
    expect([Math.min(...cpu), Math.max(...cpu)]).toEqual([0.151, 0.298]);
    expect([d.pageLoad.firstModelShownMs, d.modelLoad.warm.shownMs, p.pageLoad.firstModelShownMs, p.modelLoad.warm.shownMs]).toEqual([534, 39, 628, 43]);
    // Both first loads came from the browser cache of an earlier visit, not the network (declared in "Not measured").
    expect([d.pageLoad.firstModelSource, p.pageLoad.firstModelSource]).toEqual(['cache', 'cache']);
  });
});

describe('LOT 56: the contract ticks mobile + measured-performance with both runs', () => {
  it('the desktop run is the GTX 1650 run, the phone run is a real-phone run in the mobile layout', () => {
    expect(isGtx1650DesktopRun(byRole.desktop)).toBe(true);
    expect(isMobileLayoutRun(byRole.mobile)).toBe(true);
    expect(isMobileLayoutRun(byRole.desktop)).toBe(false);
    expect(measuredPerformanceStatus(runs)).toEqual({ desktop: true, mobile: true, done: true });
    expect(measuredPerformanceStatus([byRole.desktop]).done).toBe(false);
    expect(measuredPerformanceStatus([byRole.mobile]).done).toBe(false);
  });

  it('roadmap: 12 of 12, next = the cleanup (Kabsch superposition, desktop bar contrast min 2.33)', () => {
    const { roadmap } = OBSERVATORY_REGISTRY.find((o) => o.id === 'living-protein');
    expect([roadmap.criteria.length, roadmap.criteria.filter((c) => c.done).length, roadmap.progress]).toEqual([12, 12, 100]);
    expect(roadmap.next).toBe('Cleanup (non-blocking: superpose the experimental structure on the model (Kabsch), desktop bar contrast (min 2.33, worst case))');
    for (const id of ['mobile', 'measured-performance']) expect(roadmap.criteria.find((c) => c.id === id).evidence).toMatch(/docs\/perf\/2026-12-02-protein-/);
  });

  it('the 2.33 of the next step is the worst case of the desktop bar in the report; the phone bar passes 4.5 (7.51)', () => {
    const barContrast = (file) => report(file).layout.states.map((s) => s.checks.find((c) => c.id === 'bar-contrast').value);
    expect(barContrast(DESKTOP).map((v) => [v.applies, v.min, v.worst])).toEqual(Array(4).fill([false, 2.33, 'Return to Atlas']));
    expect(barContrast(PHONE).map((v) => [v.applies, v.min])).toEqual(Array(4).fill([true, 7.51]));
  });
});

describe('LOT 56: the inspector view of the Protein runs', () => {
  it('desktop rows: frames, GPU, controlled render, CPU, model loads, layout', () => {
    const view = measuredRunView(byRole.desktop);
    expect(view.title).toBe('Desktop · GTX 1650 · Edge 158');
    expect(view.subtitle).toBe('2026-12-02 · viewport 1528×698 · canvas 1910×872');
    expect(view.rows).toEqual([
      ['Frames (p50 / p95 / max)', '16.7 / 16.8 / 17.3 ms · 60 Hz vsync'],
      ['GPU (p50 / p95)', '0.54–0.65 / ≤ 1.5 ms'], // the shared formatter: 1 decimal from 1 ms (p95 max 1.524)
      ['GPU controlled render (p50)', '0.17–0.63 ms'],
      ['CPU render call (p50 / p95)', '0.1–0.2 / ≤ 0.4 ms'],
      ['First model shown', '534 ms, cache'],
      ['Same model again', '39 ms, cache'],
      ['Layout', 'desktop layout · 32 of 32 checks pass (4 drawer states)'],
    ]);
  });

  it('phone rows: no GPU timer, no controlled render row', () => {
    const view = measuredRunView(byRole.mobile);
    expect(measuredRunTitle(byRole.mobile)).toBe('Phone · Adreno 740 · Edge 158 Android');
    expect(view.rows).toEqual([
      ['Frames (p50 / p95 / max)', '16.7 / 16.8 / 16.8 ms · 60 Hz vsync'],
      ['GPU (p50 / p95)', 'GPU timer unavailable'],
      ['CPU render call (p50 / p95)', '0.1–0.3 / ≤ 0.4 ms'],
      ['First model shown', '628 ms, cache'],
      ['Same model again', '43 ms, cache'],
      ['Layout', 'mobile layout · 32 of 32 checks pass (4 drawer states)'],
    ]);
  });

  it('one line per run, without undefined; Earth and Himalaya views unchanged in shape', () => {
    for (const run of runs) expect(describeMeasuredRun(run)).not.toMatch(/undefined|NaN/);
    expect(describeMeasuredRun(byRole.mobile)).toBe('Phone · Adreno 740 · Edge 158 Android · 2026-12-02 · 360×615 CSS px (canvas 720×1232): frames p50 16.7 ms (60 Hz vsync), p95 ≤ 16.8 ms, max ≤ 16.8 ms; GPU timer unavailable; first model 628 ms (cache), again 43 ms (cache); mobile layout · 32 of 32 checks pass.');
    for (const id of ['living-earth', 'living-himalaya']) {
      for (const run of OBSERVATORY_MEASURED[id]) {
        const labels = measuredRunView(run).rows.map(([k]) => k);
        expect(labels).not.toContain('GPU controlled render (p50)');
        expect(labels).not.toContain('First model shown');
      }
    }
  });

  it('"Not measured" for Living Protein: 120 Hz+, the phone GPU and memory, a network first load, other devices', () => {
    expect(getObservatoryUnmeasured('living-protein')).toEqual([
      'Rendering headroom above 60 FPS: both measured runs were capped by a 60 Hz display (vsync); 120 Hz+ screens not measured',
      'GPU time per frame on the phone (its browser exposes no GPU timer)',
      'JavaScript memory on the phone (its browser reports a rounded value)',
      'A first model load from the network: in both runs the first model came from the browser cache of an earlier visit',
      'Other GPUs and browsers (only GeForce GTX 1650 with Edge 158 on Windows and Adreno 740 with Edge 158 on Android were measured)',
    ]);
  });
});
