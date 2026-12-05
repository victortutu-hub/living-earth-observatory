// LOT 75: stability - the pre-flight always ends with a report and names what is missing; no recording unless it found everything
// ready; the recorder's bit rate asked for and read back; the closing card held long enough for a still tab to be captured.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { missingOf, PREFLIGHT_MAX_AGE_MIN, recordingRefusal, runPreflight, STEP_LIMITS, WARM_LIMITS, withDeadline } from '../dev/tour/preflight.js';
import { CLIP, createClipRecorder } from '../dev/tour/recorder.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => fs.readFileSync(path.join(ROOT, p)).toString();
const SCENARIO = JSON.parse(read('dev/tour/scenario.json'));
const AT = new Date('2027-01-02T15:00:00Z');
const limits = { ...WARM_LIMITS, shotScale: 0 }; // LOT 76: the shots are not played out here

/** A frame that satisfies every warm poll of the pre-flight (each can be spoiled per test). */
function readyFrame(module, spoil = {}) {
  return {
    observatory: module,
    scene: {
      sceneTime: AT.toISOString(), eonet: { chosen: { id: 'EONET_1', title: 'Wildfire', categoryLabel: 'Wildfires', date: '2026-12-01T00:00:00Z', sunAltDeg: 40, sunAltAheadDeg: 45, lit: true }, candidates: 20, inDaylight: 8, status: 'editorial-selection, in daylight' },
      satellite: { status: 'ready', shown: true, pass: '2026-12-02T05:01:07Z' }, image: { res: 10, ms: 900 }, overviewIdle: true,
      regional: { state: 'active', level: 5, resident: 20, wanted: 20 }, terrain: { state: 'active', level: 6, resident: 70, wanted: 70 }, runtime: { pending: [] },
      ...spoil.scene,
    },
    // LOT 76: every cited source reported ready (the pre-flight now reads each caption's main layer)
    sources: [...new Set(SCENARIO.beats.flatMap((b) => b.sources))].map((id) => ({ id, status: { state: 'ready', value: id === 'gibs' ? 'Blue Marble static reference' : 'ready' } })),
  };
}
function slotsWith({ spoil = {}, hang = null } = {}) {
  const destroyed = [];
  return {
    destroyed,
    create(module) {
      const frame = () => readyFrame(module, spoil[module] || {});
      return {
        module,
        start: () => (module === hang ? new Promise(() => {}) : Promise.resolve()), // a module that never answers
        goTo: async () => ({ ok: true, frame: frame() }),
        frameState: async () => frame(),
        destroy: async () => { destroyed.push(module); },
      };
    },
  };
}

describe('LOT 75: the pre-flight', () => {
  it('everything ready: ok, nothing missing, every step timed (ms from the start), its end time', async () => {
    const r = await runPreflight({ scenario: SCENARIO, slots: slotsWith(), recordedAt: AT, simulatedAt: AT, limits });
    expect(r.missing).toEqual([]); expect(r.ok).toBe(true);
    expect(r.steps.map((s) => s.text)).toEqual(expect.arrayContaining(['moon: starting', 'moon: started', 'living-himalaya: everest-observed', 'living-protein: destroyed']));
    for (let i = 1; i < r.steps.length; i++) expect(r.steps[i].ms).toBeGreaterThanOrEqual(r.steps[i - 1].ms);
    expect(Date.parse(r.finishedAt)).toBeGreaterThanOrEqual(AT.getTime());
  });

  it('a warmed image not ready is not ready: ok false and named (LOT 73 f6c recorded with the 10 m image missing)', async () => {
    const r = await runPreflight({ scenario: SCENARIO, slots: slotsWith({ spoil: { 'living-himalaya': { scene: { image: { res: 20, error: 'no 10 m mosaic in Cache Storage' } } } } }), recordedAt: AT, limits });
    expect(r.ok).toBe(false);
    expect(r.missing).toEqual(['living-himalaya Sentinel-2 10 m bands: no 10 m mosaic in Cache Storage']);
  });

  it('a module that never answers stops at its deadline with a report; the next modules are still checked (f6 / f6b hung)', async () => {
    const slots = slotsWith({ hang: 'living-himalaya' });
    const r = await runPreflight({ scenario: SCENARIO, slots, recordedAt: AT, limits, stepLimits: { ...STEP_LIMITS, startMs: 1000 } });
    expect(r.ok).toBe(false);
    expect(r.missing).toEqual(['living-himalaya: living-himalaya: start: not done within 1 s']);
    expect(r.steps.map((s) => s.text)).toContain('living-himalaya: failed (living-himalaya: start: not done within 1 s)');
    expect(slots.destroyed).toEqual(['moon', 'living-earth', 'living-himalaya', 'living-protein']); // torn down, then on
    expect(r.rows.filter((x) => x.module === 'living-protein').every((x) => x.ok)).toBe(true);
  }, 10000);

  it('a teardown that never ends is reported, not waited for', async () => {
    const slots = slotsWith(); const create = slots.create;
    slots.create = (m) => ({ ...create(m), destroy: m === 'moon' ? () => new Promise(() => {}) : async () => {} });
    const r = await runPreflight({ scenario: SCENARIO, slots, recordedAt: AT, limits, stepLimits: { ...STEP_LIMITS, destroyMs: 500 } });
    expect(r.missing).toEqual(['moon teardown: moon: destroy: not done within 1 s']);
  }, 10000);

  it('withDeadline and missingOf', async () => {
    await expect(withDeadline(new Promise(() => {}), 20, 'x')).rejects.toThrow('x: not done within 0 s');
    await expect(withDeadline(Promise.resolve(7), 1000, 'x')).resolves.toBe(7);
    expect(missingOf({ rows: [{ module: 'm', preset: 'p', ok: false, error: 'e' }, { module: 'n', ok: true }], warm: [{ module: 'm', what: 'w', ok: false }] })).toEqual(['m p: e', 'm w: not ready']);
  });
});

describe('LOT 75: no recording without a ready pre-flight', () => {
  const ok = { ok: true, missing: [], finishedAt: '2027-01-02T15:00:00.000Z' };
  it('refused without a pre-flight, with something missing, or one older than 30 min', () => {
    expect(recordingRefusal(null)).toBe('run the pre-flight first');
    expect(recordingRefusal({ ok: false, missing: ['living-protein: no ready within 90 s', 'living-himalaya Sentinel-2 10 m bands: 20 m shown'] }))
      .toBe('the pre-flight found something not ready: living-protein: no ready within 90 s; living-himalaya Sentinel-2 10 m bands: 20 m shown');
    expect(recordingRefusal(ok, new Date('2027-01-02T15:29:00Z'))).toBe(null);
    expect(PREFLIGHT_MAX_AGE_MIN).toBe(30);
    expect(recordingRefusal(ok, new Date('2027-01-02T15:31:00Z'))).toBe('the pre-flight is 31 min old (at most 30): run it again');
  });
  it('the page asks before the tab is captured', () => {
    const html = read('dev/tour/tour.html');
    const rec = html.slice(html.indexOf('async function record()'));
    expect(rec.indexOf('recordingRefusal(state.preflight)')).toBeGreaterThan(0);
    expect(rec.indexOf('recordingRefusal(state.preflight)')).toBeLessThan(rec.indexOf('recorder.capture()'));
    expect(rec).toContain("if (refusal) throw new Error(`recording refused: ${refusal}`);");
  });
});

describe('LOT 75: the recorder', () => {
  it('asks for 18 Mbit/s at a constant rate and reports what the browser took (Edge 158: no videoBitrateMode)', async () => {
    expect(CLIP).toMatchObject({ videoBits: 18_000_000, videoBitrateMode: 'constant', fps: 60 });
    const track = { getSettings: () => ({ displaySurface: 'browser', width: 1920, height: 1080 }), stop: vi.fn(), cropTo: vi.fn() };
    let options = null;
    class MediaRecorder {
      static isTypeSupported() { return true; }
      constructor(stream, o) { options = o; this.mimeType = o.mimeType; this.videoBitsPerSecond = o.videoBitsPerSecond; this.state = 'inactive'; } // no videoBitrateMode, as Edge 158
      start() { this.state = 'recording'; this.onstart(); }
      stop() { this.state = 'inactive'; this.onstop(); }
    }
    const win = { MediaRecorder, MediaStream: class { constructor(t) { this.tracks = t; } }, Blob: class { constructor(p) { this.parts = p; } },
      CropTarget: { fromElement: async () => 'target' }, navigator: { mediaDevices: { getDisplayMedia: async () => ({ getVideoTracks: () => [track], getTracks: () => [track] }) } } };
    const r = createClipRecorder({ stage: {}, win });
    await r.capture(); await r.start({ getAudioTracks: () => [] });
    expect(options).toMatchObject({ videoBitsPerSecond: 18_000_000, videoBitrateMode: 'constant' });
    expect(r.encoder).toEqual({ mimeType: 'video/webm;codecs=avc1.64002A,opus', videoBitsPerSecond: 18_000_000, videoBitrateMode: null, asked: { videoBitsPerSecond: 18_000_000, videoBitrateMode: 'constant' } });
    expect((await r.stop()).encoder.videoBitrateMode).toBe(null);
    expect(read('dev/tour/tour.html')).toContain("state.encoder = recorder.encoder; print('encoder', recorder.encoder);");
  });
  it('the closing card is held 2.5 s past the clip end: a still tab is captured about once a second (d1: 91.66, 92.68, 93.70, 94.70 s)', () => {
    expect(read('dev/tour/tour.html')).toContain('await new Promise((resolve) => setTimeout(resolve, 2500));');
  });
});
