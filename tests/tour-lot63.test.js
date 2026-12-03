// LOT 63: the silent tail, the statuses in plain words (tour only), the recording and the export.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { validateScenario } from '../dev/tour/scenario.js';
import { createDirector } from '../dev/tour/director.js';
import { createAudioClock, createManualClock } from '../dev/tour/audio-clock.js';
import { publicStatus, readableReason } from '../dev/tour/public-status.js';
import { composeCaption } from '../dev/tour/captions.js';
import { CLIP, clipName, convertWithProxy, createClipRecorder } from '../dev/tour/recorder.js';
import { bestLag, cfrArgs } from '../dev/tour/export-clip.mjs';
import { CONSTELLATION_PORTRAIT, constellationLayout } from '../dev/tour/constellation.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const text = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
// LOT 67 (intentional): the Moon opens scenario.json; these rules keep being tested on the LOT 66 scenario (frozen copy).
const SCENARIO = JSON.parse(text('tests/fixtures/tour-scenario-lot66.json'));
const clone = (v) => JSON.parse(JSON.stringify(v));
const flush = async (n = 8) => { for (let i = 0; i < n; i++) await Promise.resolve(); };

describe('LOT 63: the silent tail', () => {
  it('60 s in all; validated (0-10, after card:end only)', () => {
    expect(validateScenario(SCENARIO)).toEqual([]);
    expect(SCENARIO.audio.durationSec + SCENARIO.tailSec).toBeCloseTo(60, 6);
    const bad = (fn) => { const s = clone(SCENARIO); fn(s); return validateScenario(s).join('; '); };
    expect(bad((s) => { s.tailSec = 11; })).toMatch(/tailSec: must be 0-10/);
    expect(bad((s) => { s.tailSec = 'x'; })).toMatch(/tailSec/);
    expect(bad((s) => { const b = s.beats.pop(); s.beats.at(-1).t1 = b.t1; })).toMatch(/tailSec: needs card:end/);
    expect(bad((s) => { delete s.tailSec; })).toBe('');
  });

  it('the director holds the end card after the score, unchanged, then ends', async () => {
    const clock = { ...createManualClock({ durationSec: 55.833 }) };
    const ui = { cards: [], hidden: 0, setCaption() {}, showCard: (c) => ui.cards.push(c.kind), hideCard: () => { ui.hidden += 1; }, cardShown: () => false };
    const slots = { create: (module) => ({ module, start: async () => {}, goTo: async () => ({ ok: true, frame: { observatory: module, scene: {}, sources: [] } }), frameState: async () => null, cue: async () => {}, setVisible() {}, destroy: async () => {} }) };
    const d = createDirector({ scenario: SCENARIO, clock, slots, ui });
    await d.preroll(); await clock.start(); d.start();
    for (let t = 0.1; t < 59.95; t += 0.1) { clock.set(t); d.tick(); await flush(); }
    expect(d.phase).toBe('playing');
    expect(ui.cards).toEqual(['constellation', 'end']);
    clock.set(60.01); d.tick();
    expect(d.phase).toBe('ended');
  });
});

describe('LOT 63: statuses in plain words', () => {
  const st = (state, value, more = {}) => ({ id: 'x', provenance: 'observed', status: { state, value, reason: null, updated: null, ...more } });
  it.each([
    [st('live', 'LIVE', { updated: '2026-12-03T08:00:00Z' }), 'retrieved 2026-12-03'],
    [st('live', 'LIVE'), 'retrieved (date not reported)'],
    [{ ...st('live', 'LIVE', { updated: '2026-12-03T08:00:00Z' }), provenance: 'physical-model' }, 'computed 2026-12-03'],
    [st('declared', 'LOCAL ASSET'), 'bundled dataset'],
    [st('declared', 'LOCAL ASSET (OPT-IN)'), 'bundled dataset'],
    [st('declared', 'TILES'), 'tiles'],
    [st('ready', 'MAP + STARS'), 'bundled sky map and star catalogue'],
    [st('fallback', 'FALLBACK', { reason: 'surface-fallback' }), 'not available — surface image not loaded, a procedural surface is shown'],
    [st('fallback', 'FALLBACK'), 'not available — no reason given'],
    [st('offline', 'OFFLINE', { reason: 'HTTP 503' }), 'not available — HTTP 503'],
    [st('stale', 'STALE', { reason: 'eonet-stale', updated: '2026-12-01T00:00:00Z' }), 'earlier answer, retrieved 2026-12-01 — a newer answer was not received'],
    [st('ready', 'z5 (12/52 tiles)'), 'zoom level 5, 12 of 52 tiles'],
    [st('ready', 'acquired 2026-12-02 05:01 UTC'), 'acquired 2026-12-02 05:01 UTC'],
    [{ id: 'x', status: null }, 'status not reported'],
  ])('%o', (source, words) => { expect(publicStatus(source)).toBe(words); });

  it('pending is never retrieved; an unknown reason code is readable', () => {
    expect(publicStatus(st('live', 'LIVE'), { pending: true })).toBe('loading (not yet received)');
    expect(readableReason('some-new-code')).toBe('some new code');
  });

  it('no internal word reaches a caption; the provenance stays', () => {
    const beat = { caption: { en: 'x' }, sources: ['gibs', 'alpha', 'etopo'] };
    const frame = { observatory: 'living-protein', scene: {}, sources: [
      { id: 'gibs', title: 'G', provenance: 'observed', provenanceLabel: 'Observed', status: { state: 'fallback', value: 'FALLBACK', reason: 'surface-fallback' } },
      { id: 'alpha', title: 'A', provenance: 'prediction', provenanceLabel: 'Model prediction', status: { state: 'live', value: 'LIVE', updated: '2026-12-03T00:00:00Z' } },
      { id: 'etopo', title: 'E', provenance: 'reconstructed', provenanceLabel: 'Reconstructed', status: { state: 'declared', value: 'LOCAL ASSET' } }] };
    const c = composeCaption({ beat, frame, recordedAt: new Date() });
    expect(c.sources.map((s) => s.text).join('|')).not.toMatch(/LIVE|LOCAL ASSET|FALLBACK|TILES/);
    expect(c.sources.map((s) => s.text)).toEqual([expect.stringContaining('· Observed ·'), 'A · Model prediction · retrieved 2026-12-03', 'E · Reconstructed · bundled dataset']);
    expect(c.sources[0].state).toBe('fallback'); // the warning colour is kept
  });

  it('the site keeps its vocabulary: nothing in src/ uses the tour words', () => {
    expect(text('src/core/status-store.js')).toContain("if (value === 'LOCAL ASSET') return 'LOCAL SCIENTIFIC ASSET';");
    expect(text('src/core/status-store.js')).not.toContain('bundled dataset');
  });
});

describe('LOT 63: the recording', () => {
  it('a dated name', () => {
    expect(clipName('16x9', new Date('2026-12-03T08:05:59Z'))).toBe('luminomorphism-tour-16x9-20261203-0805Z.webm');
  });

  function fakeWin({ surface = 'browser', supported = true } = {}) {
    const track = { kind: 'video', stop: vi.fn(), cropTo: vi.fn(async () => {}), getSettings: () => ({ displaySurface: surface, width: 1920, height: 1080 }), stats: { deliveredFrames: 5, discardedFrames: 1, totalFrames: 6 } };
    const asked = [];
    class MediaRecorder {
      static isTypeSupported(t) { return typeof supported === 'function' ? supported(t) : supported; }
      constructor(stream, options) { this.state = 'inactive'; MediaRecorder.last = this; this.options = options; this.stream = stream; }
      start() { this.state = 'recording'; queueMicrotask(() => this.onstart()); }
      stop() { this.state = 'inactive'; this.ondataavailable({ data: { size: 3 } }); this.onstop?.(); }
    }
    const win = { MediaRecorder, MediaStream: class { constructor(t) { this.tracks = t; } }, Blob: class { constructor(p, o) { this.parts = p; this.type = o.type; } }, CropTarget: { fromElement: vi.fn(async () => 'target') },
      navigator: { mediaDevices: { getDisplayMedia: async (o) => { asked.push(o); return { getVideoTracks: () => [track], getTracks: () => [track] }; } } } };
    return { win, track, asked, MediaRecorder };
  }

  it('this tab at 1920x1080, 60 fps (LOT 70), cropped to the stage; H.264 + Opus with the score track; tracks released', async () => {
    const { win, track, asked, MediaRecorder } = fakeWin();
    const r = createClipRecorder({ stage: {}, win });
    await r.capture();
    expect(asked[0]).toMatchObject({ preferCurrentTab: true, audio: false, video: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { max: 60 } } });
    expect(track.cropTo).toHaveBeenCalledWith('target');
    await r.start({ getAudioTracks: () => [{ kind: 'audio' }] });
    expect(MediaRecorder.last.options.mimeType).toBe('video/webm;codecs=avc1.64002A,opus');
    expect(MediaRecorder.last.stream.tracks.map((t) => t.kind)).toEqual(['video', 'audio']);
    const clip = await r.stop();
    expect(clip.stats).toEqual({ delivered: 5, discarded: 1, total: 6 });
    expect(clip.blob.parts).toHaveLength(1);
    expect(track.stop).toHaveBeenCalled();
    expect(CLIP.fps).toBe(60);
  });

  it('LOT 70: without H.264, VP9 at 30 fps', async () => {
    const { win, asked, MediaRecorder } = fakeWin({ supported: (t) => t.includes('vp9') });
    const r = createClipRecorder({ stage: {}, win });
    await r.capture(); await r.start({ getAudioTracks: () => [] });
    expect(asked[0].video.frameRate.max).toBe(30); expect(MediaRecorder.last.options.mimeType).toBe('video/webm;codecs=vp9,opus');
  });

  it('a window or a screen is refused and released; an unsupported format is an error', async () => {
    const w = fakeWin({ surface: 'window' });
    await expect(createClipRecorder({ stage: {}, win: w.win }).capture()).rejects.toThrow('choose this tab');
    expect(w.track.stop).toHaveBeenCalled();
    await expect(createClipRecorder({ stage: {}, win: fakeWin({ supported: false }).win }).capture()).rejects.toThrow('not supported');
  });

  it('the score also goes to the recording stream, with constant silence so the tail has sound samples', async () => {
    const log = [];
    const dst = { stream: 'S' };
    class Ctor { constructor() { this.currentTime = 1; this.destination = 'out'; } async resume() { log.push('resume'); } async close() {}
      async decodeAudioData() { return { duration: 55.833, sampleRate: 48000, numberOfChannels: 2 }; }
      createMediaStreamDestination() { return dst; }
      createConstantSource() { return { offset: { value: 1 }, connect: (d) => log.push(['silence', d === dst]), start() {}, stop: () => log.push('silence-stop'), disconnect() {} }; }
      createBufferSource() { return { connect: (d) => log.push(['score', d === dst ? 'rec' : d]), start() {}, stop() {}, disconnect() {} }; } }
    const clock = createAudioClock({ url: 'x', AudioContextCtor: Ctor, fetchImpl: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) }) });
    await clock.load();
    expect(await clock.recordingStream()).toBe('S');
    await clock.start();
    expect(log).toEqual(['resume', ['silence', true], 'resume', ['score', 'out'], ['score', 'rec']]);
    await expect(clock.recordingStream()).rejects.toThrow('before start');
    await clock.stop();
    expect(log.at(-1)).toBe('silence-stop');
  });

  it('the proxy conversion: POST /convert-h264; its refusal is the error', async () => {
    const calls = [];
    await convertWithProxy('W', 'http://127.0.0.1:8787/', async (u, o) => { calls.push([u, o.method, o.body]); return { ok: true, blob: async () => 'M' }; });
    expect(calls).toEqual([['http://127.0.0.1:8787/convert-h264', 'POST', 'W']]);
    await expect(convertWithProxy('W', 'http://x', async () => ({ ok: false, status: 404, json: async () => ({ proxyError: 'H.264 conversion is not enabled on this server.' }) }))).rejects.toThrow('not enabled');
  });
});

describe('LOT 63: the MP4', () => {
  it('finds the score in a recording', () => {
    let seed = 7; const noise = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
    const ref = Float32Array.from({ length: 4000 }, noise);
    const rec = new Float32Array(5000); rec.set(ref, 371);
    expect(bestLag(rec, ref, 900)).toMatchObject({ lag: 371 });
  });

  it('constant 30 fps, H.264 + AAC, the scenario length; documented in the README', () => {
    const a = cfrArgs({ input: 'i', output: 'o', offsetSec: 0.75, durationSec: 60, width: 1920, height: 1080 }).join(' ');
    for (const part of ['-fps_mode cfr -r 30', 'libx264', '-pix_fmt yuv420p', '-c:a aac', '-ar 48000', '-t 60', 'fps=30', '+faststart']) expect(a).toContain(part);
    const readme = text('dev/tour/README.md');
    for (const part of ['-fps_mode cfr -r 30', 'fps=30:start_time=0', '-preset slow -crf 18']) expect(readme).toContain(part);
  });

  it('exports are not versioned', () => {
    expect(text('.gitignore').split(/\r?\n/)).toContain('exports/');
    expect(execFileSync('git', ['-c', `safe.directory=${ROOT.replace(/\\/g, '/').replace(/\/$/, '')}`, 'ls-files', 'dev/tour/exports'], { cwd: ROOT, env: { ...process.env, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'safe.directory', GIT_CONFIG_VALUE_0: '*' } }).toString()).toBe('');
  });

  it('9:16: the constellation fits its own box', () => {
    const l = constellationLayout(undefined, undefined, CONSTELLATION_PORTRAIT);
    expect(l.points).toHaveLength(12);
    for (const p of l.points) { expect(p.x).toBeGreaterThan(60); expect(p.x).toBeLessThan(CONSTELLATION_PORTRAIT.width); }
  });
});
