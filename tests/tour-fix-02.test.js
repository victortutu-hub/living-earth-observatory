// TOUR-FIX-02: no recording starts unless every scene is ready; a clip with a scene missing says so, inside the file too, and the export
// refuses it; the EONET answer of the pre-flight is reused, with its own time, when NASA is slow. The pages themselves: tmp runs (README).
import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createDirector } from '../dev/tour/director.js';
import { clipProblems, clipWarning, confirmReady, prerollRefusal, prerollText, readClipReport, readinessProblem, reportBytes, reportRefusal } from '../dev/tour/readiness.js';
import { answerUsable, eventsReady, keptAnswerStatus } from '../dev/tour/adapters/eonet-answer.js';
import { exportPolicy, markerBytes } from '../dev/tour/simulated-time.js';
import { tourRoutes } from '../dev/tour/slots.js';
import { createRequestRuntime } from '../src/core/runtime/request-runtime.js';

const SCENARIO = JSON.parse(fs.readFileSync('dev/tour/scenario.json', 'utf8'));
const beatOf = (preset) => SCENARIO.beats.find((b) => b.preset === preset);
const status = (state, more = {}) => ({ state, value: null, phase: null, reason: null, updated: null, ...more });
const earthFrame = ({ chosen = { id: 'E1' }, eonet = status('live'), gibs = status('ready'), pending = [] } = {}) => ({
  observatory: 'living-earth', scene: { eonet: { status: chosen ? 'pinned' : 'no-events', chosen }, runtime: { pending } },
  sources: [{ id: 'eonet', status: eonet }, { id: 'gibs', status: gibs }, { id: 'astronomy', status: status('ready') }],
});

describe('TOUR-FIX-02: the preroll answers for every module', () => {
  const run = (goTo, more = {}) => {
    const ui = new Proxy({}, { get: (_, k) => (k === 'cardShown' ? () => false : () => null) });
    const slots = { create: (module) => ({ module, start: async () => {}, goTo: (preset) => goTo(module, preset), frameState: async () => null, setVisible() {}, park() {}, retire() {}, destroy: async () => {} }) };
    return createDirector({ scenario: SCENARIO, clock: { now: () => null }, slots, ui, observatories: [], ...more });
  };
  const ok = { ok: true, error: null, frame: null };
  it('all four ready: ok', async () => {
    const r = await run(async () => ok).preroll();
    expect(r.ok).toBe(true); expect(r.rows.map((x) => [x.module, x.state])).toEqual([['moon', 'ready'], ['living-earth', 'ready'], ['living-himalaya', 'ready'], ['living-protein', 'ready']]);
  });
  it('the first ready, another not (the recording of 1013Z): not ok, the module and the reason named', async () => {
    const r = await run(async (m) => (m === 'living-himalaya' ? { ok: false, error: 'Sentinel-2 image not shown within 60 s', frame: null } : ok)).preroll();
    expect(r.ok).toBe(false); expect(r.error).toBe('Living Himalaya: Sentinel-2 image not shown within 60 s');
    expect(prerollRefusal(r.rows)).toMatch(/^Not recorded: a scene is not ready\.\n\nLiving Himalaya: Sentinel-2 image not shown within 60 s \(after \d+ s\)\n\nNothing was saved\./);
  });
  it('a module that never answers: refused at the limit; the rows say who is awaited meanwhile', async () => {
    const d = run((m) => (m === 'living-protein' ? new Promise(() => {}) : Promise.resolve(ok)), { prerollLimitMs: 400 });
    const p = d.preroll(); await new Promise((r) => { setTimeout(r, 150); });
    expect(prerollText(d.prerollRows())).toMatch(/Moon: ready\nLiving Earth: ready\nLiving Himalaya: ready\nLiving Protein: waiting, 0 s$/);
    const r = await p; expect(r.ok).toBe(false); expect(r.error).toMatch(/^Living Protein: not ready within/); d.stop();
  });
  it('"ready" from a page is confirmed: a module without what its shot shows is refused', async () => {
    const r = await run(async () => ok, { confirm: async ({ beat, result }) => (beat.module === 'living-earth' ? { ok: false, error: 'the EONET events have not arrived', frame: null } : result) }).preroll();
    expect(r.ok).toBe(false); expect(r.error).toBe('Living Earth: the EONET events have not arrived');
  });
});

describe('TOUR-FIX-02: what "ready" means', () => {
  const earth = beatOf('terminator');
  it('Living Earth: the events, the event of the pre-flight, a new answer, the surface', () => {
    expect(readinessProblem(earth, earthFrame(), { pinnedEonet: 'E1' })).toBe(null);
    expect(readinessProblem(earth, earthFrame({ chosen: null })).text).toMatch(/EONET events have not arrived \(no-events\)/);
    expect(readinessProblem(earth, earthFrame({ pending: ['eonet'] })).text).toMatch(/not arrived/);
    expect(readinessProblem(earth, earthFrame(), { pinnedEonet: 'E2' })).toMatchObject({ settled: true, text: expect.stringMatching(/event of the pre-flight \(E2\) is not among/) });
    expect(readinessProblem(earth, earthFrame({ eonet: status('stale', { updated: '2026-12-30T10:00:00.000Z' }) })).text).toMatch(/not a new one \(stale, received 2026-12-30/);
    expect(readinessProblem(earth, earthFrame({ gibs: status('fallback', { reason: 'surface-fallback' }) })).text).toMatch(/surface image \(GIBS\) is not loaded \(surface-fallback\)/);
  });
  it('Everest: the 10 m image, not the 20 m one; the main layer of a caption on screen', () => {
    const frame = (res, state) => ({ observatory: 'living-himalaya', scene: { image: { res, error: res === 10 ? null : 'later than the wait' } }, sources: [{ id: 'sentinel2L2a', status: status(state) }] });
    expect(readinessProblem(beatOf('everest-observed'), frame(10, 'ready'))).toBe(null);
    expect(readinessProblem(beatOf('everest-observed'), frame(20, 'ready')).text).toMatch(/10 m Sentinel-2 image is not shown \(later than the wait\)/);
    expect(readinessProblem(beatOf('everest-observed'), frame(10, 'fallback')).text).toMatch(/main layer is not on screen/);
  });
  it('confirmReady asks the page again until it has everything, or gives the reason at the limit', async () => {
    let n = 0; const slot = { frameState: async () => { n += 1; return earthFrame({ chosen: n >= 3 ? { id: 'E1' } : null }); } };
    const limits = { limitMs: 500, everyMs: 5 }; const result = { ok: true, error: null, frame: earthFrame({ chosen: null }) };
    expect(await confirmReady({ slot, beat: earth, result, pinnedEonet: 'E1', limits })).toMatchObject({ ok: true }); expect(n).toBe(3);
    const never = await confirmReady({ slot: { frameState: async () => { throw new Error('busy'); } }, beat: earth, result, limits: { limitMs: 30, everyMs: 5 } });
    expect(never).toMatchObject({ ok: false, error: expect.stringMatching(/have not arrived/) });
    const failed = { ok: false, error: 'x', frame: null }; expect(await confirmReady({ slot, beat: earth, result: failed })).toBe(failed);
  });
});

describe('TOUR-FIX-02: after the recording', () => {
  const rows = () => SCENARIO.beats.map((b, beat) => ({ beat, module: b.module, preset: b.preset, t0: b.t0, cutAt: b.t0, shownAt: b.t0 + 0.7, missed: false, error: null, mainLayer: { frames: 7, bad: 0, problem: null }, ...(b.preset === 'eonet-event' ? { eonet: 'E1' } : {}) }));
  const report = (change = () => {}) => { const r = { rows: rows(), events: [{ type: 'end', reason: 'completed' }] }; change(Object.fromEntries(r.rows.map((x) => [x.preset ?? x.module, x])), r); return r; };
  it('a whole run: no problem', () => { expect(clipProblems(report(), { size: { kept: true }, pinnedEonet: 'E1' })).toEqual([]); });
  it('the recording of 1013Z: each missing scene by its name', () => {
    const p = clipProblems(report((s) => { s.terminator.missed = true; s.terminator.shownAt = 12.15; s['eonet-event'].shownAt = null; s['eonet-event'].error = 'no EONET event to show (no-events)'; s['everest-observed'].shownAt = null; s['p53-confidence'].missed = true; s['p53-confidence'].shownAt = 42; }), { pinnedEonet: 'E1' });
    expect(p).toEqual(['Earth, day-night line (8.95 s): shown 3.2 s late', 'EONET event (16 s): not shown - no EONET event to show (no-events)', 'Everest (32 s): not shown', 'Protein p53 (40 s): shown 2.0 s late']);
    expect(clipWarning(p)).toMatch(/^Do not use this clip: record again\.\n\nEarth/);
  });
  it('another event, no event, a layer lost, stopped by hand, another size', () => {
    const one = (change, options) => clipProblems(report(change), options).join();
    expect(one(() => {}, { pinnedEonet: 'E9' })).toMatch(/another event than the one of the pre-flight \(E1, not E9\)/); expect(one((s) => { s['eonet-event'].eonet = null; })).toMatch(/no event in the picture/);
    expect(one((s) => { s['himalaya-descent'].mainLayer = { frames: 7, bad: 2, problem: 'etopo fallback' }; })).toBe('Himalaya (24 s): its main layer was not on screen in 2 of 7 checks (etopo fallback)');
    expect(one((s, r) => { r.events = [{ type: 'end', reason: 'stopped' }]; })).toMatch(/did not reach its end/);
    expect(one(() => {}, { size: { kept: false, stopped: false, expected: '1920x1080', captured: '1832x1030', changes: [{ t: 3, size: '1832x1030' }] } })).toMatch(/did not stay at 1920x1080.*At 3 s: 1832x1030/);
  });
});

describe('TOUR-FIX-02: the report inside the recording', () => {
  const recording = new Uint8Array(5000).map((_, i) => i % 251);
  const file = (report, after = []) => Uint8Array.from([...recording, ...reportBytes({ recordedBytes: recording.length, ...report }), ...after]);
  it('is read back; the mark of the simulated time stays readable after it', () => {
    const f = file({ usable: false, problems: ['Everest (32 s): not shown – é'] }, markerBytes(new Date('2027-01-02T15:00:00Z')));
    expect(readClipReport(f, f.length)).toMatchObject({ usable: false, problems: ['Everest (32 s): not shown – é'] });
    expect(readClipReport(f.subarray(4000), f.length).usable).toBe(false); // only the tail is read
    expect(exportPolicy('a-simulated.webm', f.subarray(f.length - 4096))).toEqual({ simulated: true });
    expect(readClipReport(recording, recording.length)).toBe(null);
  });
  it('is an EBML Void element, also when very long; a cut file, or the report of another recording, is refused', () => {
    const b = reportBytes({ usable: false, recordedBytes: 1, problems: Array(400).fill('x'.repeat(100)) });
    expect(b[0]).toBe(0xec); expect(((b[1] & 0x3f) << 8) | b[2]).toBe(b.length - 3); expect(b.length).toBeLessThan(16003);
    const f = file({ usable: true, problems: [] }); expect(() => readClipReport(f.subarray(0, f.length - 4), f.length - 4)).toThrow(/incomplete/);
    expect(() => readClipReport(f, f.length + 10)).toThrow(/not of this recording/);
  });
  it('the export: no is never overruled; without a report only an old clip accepted by name', () => {
    expect(reportRefusal({ usable: true }, { final: true })).toEqual([]); expect(reportRefusal({ usable: false, problems: ['p'] }, { final: true, allowMissing: true })).toEqual([expect.stringMatching(/Do not use this clip/), 'p']);
    expect(reportRefusal({ usable: false }, { final: false })).toHaveLength(1); expect(reportRefusal(null, { final: true })[0]).toMatch(/carries no report/); expect(reportRefusal(null, { final: true, allowMissing: true })).toEqual([]); expect(reportRefusal(null, { final: false })).toEqual([]);
  });
  const ffmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
  it.runIf(ffmpeg)('export-clip.mjs refuses such a file before anything is written, and FFmpeg still reads it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tour-fix-02-')); const clip = path.join(dir, 'luminomorphism-tour-16x9-20261231-1013Z.webm');
    try {
      expect(spawnSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=black:size=1920x1080:rate=30:duration=0.2', '-c:v', 'libvpx', clip]).status).toBe(0);
      const go = (...more) => spawnSync(process.execPath, ['dev/tour/export-clip.mjs', clip, '--out', path.join(dir, 'out'), ...more], { encoding: 'utf8' });
      const none = go(); expect(none.status).toBe(3); expect(none.stderr).toMatch(/carries no report/);
      fs.appendFileSync(clip, reportBytes({ usable: false, problems: ['Everest (32 s): not shown'], recordedBytes: fs.statSync(clip).size }));
      for (const r of [go(), go('--without-report')]) { expect(r.status).toBe(3); expect(r.stderr).toMatch(/export refused \(final file[^]*Do not use this clip[^]*- Everest \(32 s\): not shown/); }
      expect(fs.existsSync(path.join(dir, 'out'))).toBe(false);
      const read = spawnSync('ffmpeg', ['-nostdin', '-v', 'error', '-i', clip, '-f', 'null', '-'], { encoding: 'utf8' }); expect([read.status, read.stderr]).toEqual([0, '']);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }, 30000);
});

describe('TOUR-FIX-02: the EONET answer of the pre-flight', () => {
  const NOW = Date.parse('2026-12-31T10:40:00Z'); const RECEIVED = '2026-12-31T10:30:00.000Z'; const limits = { liveWaitMs: 8, maxAgeMin: 30, limitMs: 30 };
  const until = async (f, ms) => { const end = Date.now() + ms; for (;;) { if (f()) return true; if (Date.now() >= end) return false; await new Promise((r) => { setTimeout(r, 1); }); } };
  function page({ live = false, kept = RECEIVED, cancelled = 0 } = {}) {
    let count = live ? 5 : 0; let record = live ? { state: 'live', updated: '2026-12-31T10:39:58.000Z' } : null; let offline = false; const control = { setSimulatedOffline: vi.fn((on) => { offline = on; }) };
    const load = vi.fn(async () => { if (!offline) return new Promise(() => {}); if (cancelled-- > 0) return undefined; if (!kept) throw new Error('Resource unavailable'); count = 5; record = { state: 'stale', updated: kept }; return undefined; });
    return { count: () => count, status: () => record, load, control, offline: () => offline };
  }
  const ask = (p, receivedAt = RECEIVED) => eventsReady({ page: p, receivedAt, limits, now: () => NOW, until });
  it('NASA answers in time: the new answer, the page left alone', async () => { const p = page({ live: true }); expect(await ask(p)).toEqual({ ok: true, from: 'network', receivedAt: '2026-12-31T10:39:58.000Z' }); expect(p.load).not.toHaveBeenCalled(); expect(p.control.setSimulatedOffline).not.toHaveBeenCalled(); });
  it('NASA slow: the kept answer, with the time it was received; the network is given back', async () => { const p = page(); expect(await ask(p)).toEqual({ ok: true, from: 'pre-flight', receivedAt: RECEIVED }); expect(p.offline()).toBe(false); expect(p.load).toHaveBeenCalledTimes(1); });
  it('the first load ends with the request it replaced (measured): asked once more', async () => { const p = page({ cancelled: 1 }); expect(await ask(p)).toEqual({ ok: true, from: 'pre-flight', receivedAt: RECEIVED }); expect(p.load).toHaveBeenCalledTimes(2); expect(p.offline()).toBe(false); });
  it('an answer over 30 minutes old, one that is not kept, or none: not used, refused with the reason', async () => {
    const old = page(); expect(await ask(old, '2026-12-31T10:09:00.000Z')).toEqual({ ok: false, error: expect.stringMatching(/did not arrive.*over 30 min old/) }); expect(old.load).not.toHaveBeenCalled();
    const lost = page({ kept: null }); expect(await ask(lost)).toMatchObject({ ok: false, error: expect.stringMatching(/not in the page's store/) }); expect(lost.offline()).toBe(false); expect(lost.load).toHaveBeenCalledTimes(2); // then the network again
    expect(await ask(page({ kept: '2026-12-31T09:00:00.000Z' }))).toMatchObject({ ok: false, error: expect.stringMatching(/the kept answer is of 2026-12-31T09:00/) });
    expect(await ask(page(), null)).toMatchObject({ ok: false }); expect(answerUsable('2026-12-31T10:41:00Z', NOW)).toBe(false); expect(answerUsable(null, NOW)).toBe(false);
  });
  it('the page gave up after its attempts: asked again, once for each failure', async () => {
    let n = 0; const p = { count: () => (n >= 2 ? 5 : 0), status: () => (n >= 2 ? { state: 'live', updated: 'x' } : { state: 'offline', updated: `failure ${n}` }), load: vi.fn(async () => { n += 1; }), control: { setSimulatedOffline: vi.fn() } };
    expect(await eventsReady({ page: p, limits: { ...limits, limitMs: 300 }, now: () => Date.now(), until })).toMatchObject({ ok: true, from: 'network' }); expect(p.load).toHaveBeenCalledTimes(2); expect(p.control.setSimulatedOffline).not.toHaveBeenCalled();
  });
  it('its status keeps its own time and says where it is from; a newer record of the page is not covered', () => {
    const kept = { ok: true, from: 'pre-flight', receivedAt: RECEIVED }; expect(keptAnswerStatus(kept, { state: 'stale', updated: RECEIVED })).toEqual({ state: 'ready', value: 'answer received 2026-12-31 10:30 UTC (pre-flight)', phase: null, reason: null, updated: RECEIVED });
    expect(keptAnswerStatus(kept, { state: 'live', updated: RECEIVED })).toBe(null); expect(keptAnswerStatus(kept, { state: 'stale', updated: '2026-12-31T08:00:00.000Z' })).toBe(null); expect(keptAnswerStatus({ from: 'network' }, { state: 'stale' })).toBe(null);
  });
  it('why it was late: the page\'s request runtime asks again after its ttl and tries three times; told "no network" it gives the kept answer at once, not re-dated', async () => {
    const storedAt = Date.now() - 2 * 60000; const cache = { get: async () => ({ value: { events: [1] }, storedAt }), set: async () => { throw new Error('nothing is written'); } };
    let offline = false; const control = { assertNetworkAllowed() { if (offline) throw Object.assign(new Error('offline'), { simulatedOffline: true }); } };
    const fetch = vi.fn(async () => { throw new TypeError('no answer'); }); vi.stubGlobal('fetch', fetch);
    try {
      const rt = createRequestRuntime({ cache, control }); const request = { key: 'k', url: 'https://eonet.example/', ttl: 60000, staleTtl: 86400000, retries: 2, backoffBase: 1 };
      expect((await rt.fetchResource(request)).state).toMatch(/stale/i); expect(fetch).toHaveBeenCalledTimes(3);
      offline = true; const r = await rt.fetchResource(request); expect(fetch).toHaveBeenCalledTimes(3); expect(r.meta.updated).toBe(new Date(storedAt).toISOString()); expect(r.state).toMatch(/stale/i);
    } finally { vi.unstubAllGlobals(); }
  });
  it('the run gets the time of the answer with the event, only together', () => {
    expect(tourRoutes({ pinnedEonet: 'E1', eonetReceivedAt: RECEIVED })['living-earth']).toContain('tourEonet=E1&tourEonetAt=2026-12-31T10%3A30%3A00.000Z'); expect(tourRoutes({ eonetReceivedAt: RECEIVED })['living-earth']).not.toContain('tourEonetAt');
  });
});

describe('TOUR-FIX-02: the page', () => {
  const page = fs.readFileSync('dev/tour/tour.html', 'utf8'); const play = page.slice(page.indexOf('async function play()'), page.indexOf('const guard ='));
  const inOrder = (text, ...parts) => parts.reduce((at, p) => { const i = text.indexOf(p, at); expect(i, p).toBeGreaterThanOrEqual(at); return i; }, 0);
  it('nothing starts before every module is ready; "Try again" keeps the pre-flight and checks its age and the size again', () => {
    inOrder(play, 'await director.preroll()', 'if (ready.ok) break;', 'director.stop();', 'await tryAgain(ready.rows);', 'recordingRefusal(state.preflight)', 'await sizeReady();', 'gate.hidden = true;', 'director.start()', 'await recorder.start(', 'await clock.start(');
    expect(play.match(/clock\.start\(/g)).toHaveLength(1); expect(page).toContain('body.is-playing #gate { display: none; }');
  });
  it('the verdict is in the file before it is downloaded, and in its name when it is no', () => { inOrder(play, 'clipProblems(run,', 'reportBytes({', "'-do-not-use.webm'", 'downloadBlob(state.clip.blob'); });
  it("the adapter hides the page's own loading line with the interface, and takes it back", () => {
    const adapter = fs.readFileSync('dev/tour/adapters/earth-tour-adapter.js', 'utf8'); expect(adapter).toContain("hideLoadingLine(mode === 'none')"); expect(adapter).toMatch(/dispose: \(\) => \{ clearAfterFlight\(\); eventsOwner\.abort\(.*\); hideLoadingLine\(false\);/);
  });
});
