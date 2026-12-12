// LOT 59: the manifest tour director - scenario schema and validator, captions from the frame state, the audio
// clock, the director's timing rules (manual clock), scene times from the run, and the pause
// hooks of Living Himalaya and Living Protein.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { constellationLine, FORBIDDEN_WORDS, forbiddenWordIn, validateScenario } from '../dev/tour/scenario.js';
import { composeCaption, creditLines, sourceStatusText } from '../dev/tour/captions.js';
import { createAudioClock, createManualClock } from '../dev/tour/audio-clock.js';
import { createDirector, MAX_LIVE_SLOTS, TOUR_TIMING } from '../dev/tour/director.js';
import { tourSceneTimes } from '../dev/tour/tour-times.js';
import { createTourAdapter as himalayaAdapter } from '../dev/tour/adapters/himalaya-tour-adapter.js';
import { createTourAdapter as proteinAdapter } from '../dev/tour/adapters/protein-tour-adapter.js';
import { buildFrameState } from '../dev/tour/frame-state.js';
import { validateObservatoryTime } from '../src/core/observatory/observatory-messages.js';
import { platformRegistry } from '../src/core/platform-registry.js';
import * as Astronomy from '../lib/astronomy-engine@2.1.19/esm/astronomy.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const text = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
// LOT 67 (intentional): the Moon opens scenario.json; these rules keep being tested on the LOT 66 scenario (frozen copy).
const SCENARIO = JSON.parse(text('tests/fixtures/tour-scenario-lot66.json'));
const clone = (o) => JSON.parse(JSON.stringify(o));

// LOT 61 (intentional): the Himalaya beats of scenario.json changed; the director mechanics keep being tested on the LOT 59-60
// storyboard (a crossfade at 24 s, a dip inside Living Himalaya at 32 s).
const MECHANICS = clone(SCENARIO);
MECHANICS.beats[3] = { t0: 24, t1: 32, module: 'living-himalaya', preset: 'overview', transition: 'crossfade', caption: { en: '{sceneDate} · {sceneTime} UTC · Himalaya' }, sources: ['terrariumTiles'] };
MECHANICS.beats[4] = { t0: 32, t1: 40, module: 'living-himalaya', preset: 'everest-day', transition: 'dip', chrome: { mode: 'none', labels: true }, caption: { en: 'Mount Everest' }, sources: ['himalayaTerrainGlo30'] };
for (const b of MECHANICS.beats) delete b.leadSec; delete MECHANICS.tailSec; // LOT 62: the general 4 s rule
MECHANICS.beats[5] = { t0: 40, t1: 48, module: 'living-protein', preset: 'p53-pae-relative', transition: 'crossfade', caption: { en: 'Recorded {recDate} · {recTime} UTC · p53 (P04637), predicted structure, expected error relative to the DNA-binding domain' }, sources: ['alpha', 'alphaPae', 'uniprot'] };
const flush = async (n = 12) => { for (let i = 0; i < n; i++) await Promise.resolve(); }; // microtasks only: a 56 s run in steps

describe('LOT 59: the scenario - schema and validator', () => {
  it('dev/tour/scenario.json is valid: contiguous 0 -> 55.833 s, existing presets, documentary text, the owner closing line', () => {
    expect(validateScenario(SCENARIO)).toEqual([]);
    expect(SCENARIO.audio).toMatchObject({ file: 'audio/manifesto-score.wav', durationSec: 55.833, sha256: '602a71ea7c4c99b203b35330d60d24c70ee3bafbac5d2483e59ece5fbb99a5a5' });
    expect(SCENARIO.beats.at(-1)).toMatchObject({ module: 'card:end', caption: { en: 'Observed, not invented.' }, signature: 'luminomorphism.ro' });
    expect(SCENARIO.credits.score).toBe('Original score: Mihai Victor');
    expect(SCENARIO.formats.main).toBe('16:9 (1920x1080)');
  });

  const broken = (mutate) => { const s = clone(SCENARIO); mutate(s); return validateScenario(s); };
  it.each([
    ['an overlap', (s) => { s.beats[1].t0 = 7.5; }, /overlaps the previous beat/],
    ['a gap', (s) => { s.beats[1].t0 = 8.5; }, /gap after the previous beat/],
    ['a beat after the audio end', (s) => { s.beats.at(-1).t1 = 56; }, /after the audio end/],
    ['a source not in the registry', (s) => { s.beats[0].sources = ['nasaMagic']; }, /not in the source registry/],
    ['a source of another observatory', (s) => { s.beats[0].sources = ['alpha']; }, /not declared by living-earth/],
    ['an unknown preset', (s) => { s.beats[0].preset = 'sunrise-flight'; }, /unknown preset sunrise-flight/], // LOT 60: 'terminator' exists now
    ['an unknown placeholder', (s) => { s.beats[0].caption.en = '{sceneDate} · {mood}'; }, /unknown placeholder \{mood\}/],
    ['a scene time on a structure', (s) => { s.beats[5].caption.en = '{sceneTime} UTC · p53'; }, /\{sceneTime\} not available for living-protein/],
    ['a module change without crossfade', (s) => { s.beats[4].transition = 'dip'; }, /needs a crossfade/],
    ['a crossfade to the same module', (s) => { s.beats[1].transition = 'crossfade'; }, /cannot crossfade to itself/],
    ['a preset change without dip', (s) => { s.beats[1].transition = 'none'; }, /needs a dip/],
    ['a card with a preset', (s) => { s.beats[6].preset = 'globe'; }, /a card has no preset/],
    ['a card citing a source', (s) => { s.beats[6].sources = ['eonet']; }, /a card cites no source/],
    ['the first beat with a transition', (s) => { s.beats[0].transition = 'dip'; }, /first beat has no transition/],
    ['the last beat short of the audio', (s) => { s.beats.at(-1).t1 = 55; }, /not at the audio end/],
  ])('refused: %s', (_, mutate, problem) => {
    expect(broken(mutate).join('\n')).toMatch(problem);
  });

  it.each([
    ['Visit luminomorphism.ro', 'visit'], ['Discover the Earth', 'discover'], ['A stunning view', 'stunning'],
    ['Learn more at the site', 'learn more'], ['FOLLOW the data', 'follow'], ['the best observatory', 'best'], ['Explore the Himalaya', 'explore'],
  ])('sales language refused: "%s"', (caption, word) => {
    expect(forbiddenWordIn(caption)).toBe(word);
    expect(broken((s) => { s.beats[0].caption.en = caption; }).join('\n')).toContain(`forbidden word "${word}"`);
  });

  it('field notes pass (no false hit inside other words), and every caption of the scenario is clean', () => {
    for (const ok of ['Observed, not invented.', 'Mount Everest, 8,849 m', 'Earth, night side', 'bestow', 'visitor-free text', 'followed by']) {
      // "visitor" / "followed" are not the forbidden words themselves
      expect(forbiddenWordIn(ok), ok).toBe(null);
    }
    expect(FORBIDDEN_WORDS).toEqual(expect.arrayContaining(['visit', 'follow', 'discover']));
    for (const b of SCENARIO.beats) expect(forbiddenWordIn(b.caption.en), b.caption.en).toBe(null);
  });

  it('the constellation line is read from the registry: 3 observed · 1 in development · 7 in research · 1 planned (LOT 85)', () => {
    expect(constellationLine()).toBe('3 observed · 1 in development · 7 in research · 1 planned'); // LOT 85: Living Sun
    expect(constellationLine([{ status: 'live' }, { status: 'planned' }])).toBe('1 observed · 1 planned');
  });
});

const earthFrame = ({ eonet = { state: 'fallback', value: 'FALLBACK', reason: 'awaiting-live-snapshot', updated: null }, pending = ['eonet'], gibs = { state: 'fallback', value: 'FALLBACK', reason: 'procedural-texture-active', updated: null } } = {}) => buildFrameState({
  observatory: 'living-earth', preset: 'globe', now: new Date('2026-12-02T15:00:00Z'),
  scene: { sceneTime: '2026-12-02T14:59:30.000Z', runtime: { state: 'live', reasons: [], secondary: [], pending }, eonet: { status: 'editorial-selection', chosen: { id: 'EONET_1', title: 'Wildfire X', category: 'wildfires', date: '2026-11-30T00:00:00Z' } } },
  stores: {
    runtime: () => ({ state: 'live', phase: 'ready', reason: 'core-signals-ok', updated: '2026-12-02T14:59:59.000Z' }),
    sources: (id) => platformRegistry.getObservatory(id).sources,
    sourceStatus: () => ({ eonet, gibs, etopo: { value: 'LOCAL ASSET', state: 'declared', updated: null }, astronomy: { value: 'LIVE', state: 'live', updated: '2026-12-02T14:59:00.000Z' } }),
  },
});

describe('LOT 59: captions - each cited source with its own status (never the module runtime)', () => {
  const recordedAt = new Date('2026-12-02T15:00:00Z');
  it('Earth LIVE runtime with EONET pending and GIBS in fallback: the caption says so', () => {
    const beat = { ...SCENARIO.beats[1], sources: ['gibs', 'etopo', 'astronomy', 'eonet'] };
    const c = composeCaption({ beat, frame: earthFrame(), recordedAt });
    expect(c.line).toBe('2026-12-02 · 14:59 UTC · Earth, whole disc, surface and clouds'); // LOT 60 (intentional): the new beat text
    expect(c.sources.map((s) => s.text)).toEqual([
      'NASA GIBS WMTS · Observed · not available — surface image not loaded, a procedural surface is shown', // the registry title
      expect.stringMatching(/· Reconstructed · bundled dataset$/),
      expect.stringMatching(/· Physical model · computed 2026-12-02$/),
      'NASA EONET · Observed · loading (not yet received)',
    ]);
    expect(c.sources.map((s) => s.state)).toEqual(['fallback', 'declared', 'live', 'pending']);
  });

  it('the EONET beat names the chosen event; a source without status says "status not reported"', () => {
    const c = composeCaption({ beat: SCENARIO.beats[2], frame: earthFrame({ pending: [], eonet: { state: 'live', value: 'LIVE', updated: '2026-12-02T14:58:00.000Z' } }), recordedAt });
    expect(c.line).toBe('wildfires · Wildfire X · observed 2026-11-30'); // LOT 60 (intentional): type · name · date of the observation (no label in this fixture)
    expect(c.sources[0].text).toBe('NASA EONET · Observed · retrieved 2026-12-02');
    expect(sourceStatusText({ id: 'x', status: null })).toBe('status not reported');
    expect(sourceStatusText({ id: 'x', status: { state: 'stale', reason: 'eonet-stale' } })).toBe('earlier answer — a newer answer was not received');
  });

  it('a structure has no scene time: the recording time, said as such; cards read the registry', () => {
    expect(composeCaption({ beat: MECHANICS.beats[5], recordedAt }).line).toBe('Recorded 2026-12-02 · 15:00 UTC · p53 (P04637), predicted structure, expected error relative to the DNA-binding domain');
    expect(composeCaption({ beat: SCENARIO.beats[6], recordedAt }).line).toBe('3 observed · 1 in development · 7 in research · 1 planned'); // LOT 85
  });

  it('credits: the sources the shown beats cited, the degraded ones said, the score, the recording date', () => {
    const lines = creditLines({ shown: [{ beat: { sources: ['gibs', 'astronomy'] }, frame: earthFrame() }], score: 'Original score: Mihai Victor', recordedAt });
    expect(lines).toEqual(['Sources: NASA GIBS WMTS (not fully available during this recording) · Astronomy Engine', 'Original score: Mihai Victor', 'Recorded 2026-12-02 · 15:00 UTC']);
  });
});

describe('LOT 59: the clock is the score position in the AudioContext', () => {
  function fakeAudio() {
    const ctx = { currentTime: 10, state: 'running', destination: {}, outputLatency: 0.02,
      resume: vi.fn(async () => { ctx.state = 'running'; }), suspend: vi.fn(async () => { ctx.state = 'suspended'; }), close: vi.fn(async () => {}),
      decodeAudioData: vi.fn(async () => ({ duration: 55.833, sampleRate: 48000, numberOfChannels: 2 })),
      createBufferSource: () => ({ connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn() }) };
    return { ctx, Ctor: function AudioContext() { return ctx; } };
  }
  it('now() = ctx.currentTime - start; null before start; frames play no part', async () => {
    const { ctx, Ctor } = fakeAudio();
    const clock = createAudioClock({ url: 'x.wav', AudioContextCtor: Ctor, fetchImpl: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }) });
    expect(await clock.load()).toEqual({ durationSec: 55.833, sampleRate: 48000, channels: 2 });
    expect(clock.now()).toBe(null);
    await clock.start(0.15);
    expect(clock.now()).toBeCloseTo(-0.15, 6);
    ctx.currentTime = 10.15 + 24;
    expect(clock.now()).toBeCloseTo(24, 6);
    await clock.pause();
    expect(ctx.suspend).toHaveBeenCalled();
    expect(clock.outputLatencySec).toBe(0.02);
  });
  it('a failed download is an error, not silence', async () => {
    const { Ctor } = fakeAudio();
    const clock = createAudioClock({ url: 'x.wav', AudioContextCtor: Ctor, fetchImpl: async () => ({ ok: false, status: 404 }) });
    await expect(clock.load()).rejects.toThrow('HTTP 404');
  });
});

// A fake slot factory: goTo resolves after `delays[module]` seconds of the manual clock (0 = at once).
function fakeWorld({ delays = {}, failures = {}, mode = 'crossfade' } = {}) {
  const clock = { ...createManualClock({ durationSec: 55.833 }) }; // a writable copy (pause / resume spied below)
  const calls = [];
  const created = [];
  const pendingReady = [];
  const slots = {
    create(module) {
      const slot = {
        module, visible: 0, destroyed: false,
        start: async () => { calls.push(['start', module, clock.now()]); },
        goTo: (preset) => new Promise((resolve) => {
          calls.push(['goTo', module, preset, clock.now()]);
          const result = failures[preset] ? { ok: false, error: failures[preset], frame: null } : { ok: true, frame: { observatory: module, scene: { sceneTime: '2026-12-02T15:00:00.000Z' }, sources: [] } };
          if (!delays[module]) { resolve(result); return; }
          pendingReady.push({ at: (clock.now() ?? 0) + delays[module], resolve: () => resolve(result) });
        }),
        frameState: async () => ({ observatory: module, scene: {}, sources: [] }),
        pause: vi.fn(), resume: vi.fn(),
        setVisible(o) { slot.visible = o; calls.push(['visible', module, o, clock.now()]); },
        destroy: async () => { slot.destroyed = true; calls.push(['destroy', module, clock.now()]); },
      };
      created.push(slot);
      return slot;
    },
  };
  const ui = { cards: [], captions: [], on: false,
    setCaption(c) { ui.captions.push(c); }, showCard(card) { ui.on = true; ui.cards.push(card); }, hideCard() { ui.on = false; }, cardShown: () => ui.on };
  const director = createDirector({ scenario: MECHANICS, clock, slots, ui, mode, recordedAt: new Date('2026-12-02T15:00:00Z') });
  async function runTo(t, step = 0.05) {
    while ((clock.now() ?? 0) < t - 1e-9) {
      clock.set(Math.min(t, +((clock.now() ?? 0) + step).toFixed(4)));
      for (const p of pendingReady.splice(0)) { if (p.at <= clock.now() + 1e-9) p.resolve(); else pendingReady.push(p); }
      await flush(2);
      director.tick();
      await flush(2);
    }
  }
  return { clock, calls, created, ui, director, runTo, live: () => created.filter((s) => !s.destroyed).length };
}

describe('LOT 59: the director - prepare 4 s early, crossfade >= 1.5 s, destroy, at most 2 slots', { timeout: 30000 }, () => {
  it('a full run with every module ready: cuts on the clock, the old module destroyed after the crossfade, captions', async () => {
    const w = fakeWorld();
    await w.director.preroll();
    await w.clock.start();
    w.director.start();
    let maxLive = 0;
    for (let t = 0.05; t <= 56; t += 0.05) { await w.runTo(t); maxLive = Math.max(maxLive, w.live()); }
    const r = w.director.report();
    expect(w.director.phase).toBe('ended');
    expect(TOUR_TIMING.crossfadeSec).toBeGreaterThanOrEqual(1.5);
    expect(TOUR_TIMING.leadSec).toBeGreaterThanOrEqual(3);
    expect(TOUR_TIMING.leadSec).toBeLessThanOrEqual(4);
    const prepares = r.events.filter((e) => e.type === 'prepare').map((e) => [e.module, e.t === null ? null : +e.t.toFixed(2)]);
    expect(prepares).toEqual([['living-earth', null], ['living-himalaya', 20], ['living-protein', 36]]);
    expect(r.rows.map((x) => x.deviationMs)).toEqual(r.rows.map(() => expect.any(Number)));
    expect(r.maxAbsCutDeviationMs).toBeLessThanOrEqual(50); // one 50 ms step of the manual clock
    expect(r.missedBeats).toEqual([]);
    expect(Math.max(maxLive, r.maxLiveSlots)).toBeLessThanOrEqual(MAX_LIVE_SLOTS);
    const destroys = w.calls.filter((c) => c[0] === 'destroy').map((c) => [c[1], +c[2].toFixed(2)]);
    expect(destroys[0][0]).toBe('living-earth');
    expect(destroys[0][1]).toBeGreaterThanOrEqual(24 + 1.6 + 0.2 - 1e-9);
    expect(destroys[0][1]).toBeLessThan(26);
    // the dip of beat 4 (overview -> everest-day): fade out at 32, goTo 0.6 s later
    const dipGoTo = w.calls.find((c) => c[0] === 'goTo' && c[2] === 'everest-day');
    expect(dipGoTo[3]).toBeGreaterThanOrEqual(32.6 - 1e-9);
    expect(w.ui.cards.map((c) => c.kind)).toEqual(['constellation', 'end']);
    const end = w.ui.cards.at(-1);
    expect(end.lines).toEqual(['Observed, not invented.']);
    expect(end.signature).toBe('luminomorphism.ro');
    expect(end.credits.slice(-2)).toEqual(['Original score: Mihai Victor', 'Recorded 2026-12-02 · 15:00 UTC']);
    expect(w.live()).toBe(0);
  });

  it('a module not ready at its cut: a declared loading card, the run goes on, the beat logged missed then late', async () => {
    const w = fakeWorld({ delays: { 'living-himalaya': 6 } }); // prepared at 20, ready at 26
    await w.director.preroll(); await w.clock.start(); w.director.start();
    await w.runTo(24.2);
    expect(w.ui.cards.at(-1)).toEqual({ kind: 'loading', lines: ['Living Himalaya', 'loading — not ready at 24.0 s'] });
    await w.runTo(27);
    const r = w.director.report();
    expect(r.missedBeats).toEqual([3]);
    expect(r.rows[3].lateMs).toBeGreaterThanOrEqual(1950); // LOT 61 (intentional): prepared 4 s early
    expect(r.rows[3].lateMs).toBeLessThanOrEqual(2100);
    expect(w.ui.on).toBe(false);
    expect(w.clock.now()).toBeCloseTo(27, 6); // the clock (the music) never waited
  });

  it('a preset that cannot be shown: an "unavailable" card with the reason', async () => {
    const w = fakeWorld({ failures: { 'p53-pae-relative': 'P04637: AlphaFold model unavailable (fallback trace shown)' } });
    await w.director.preroll(); await w.clock.start(); w.director.start();
    await w.runTo(40.5);
    expect(w.ui.cards.at(-1)).toEqual({ kind: 'unavailable', lines: ['Living Protein', 'not shown: P04637: AlphaFold model unavailable (fallback trace shown)'] });
  });

  it('phone (card mode): no overlap - the old module is destroyed before the next one starts', async () => {
    const w = fakeWorld({ mode: 'card' });
    await w.director.preroll(); await w.clock.start(); w.director.start();
    let maxLive = 0;
    for (let t = 0.05; t <= 56; t += 0.05) { await w.runTo(t); maxLive = Math.max(maxLive, w.live()); }
    expect(maxLive).toBe(1);
    expect(w.director.report().maxLiveSlots).toBe(1);
    const order = w.calls.filter((c) => ['start', 'destroy'].includes(c[0])).map((c) => `${c[0]}:${c[1]}`);
    expect(order).toEqual(['start:living-earth', 'destroy:living-earth', 'start:living-himalaya', 'destroy:living-himalaya', 'start:living-protein', 'destroy:living-protein']);
    expect(w.ui.cards.filter((c) => c.kind === 'neutral').map((c) => c.lines[0])).toEqual(['Living Himalaya', 'Living Protein']);
  });

  it('pause / resume: the clock and the live modules', async () => {
    const w = fakeWorld();
    w.clock.pause = vi.fn(async () => {}); w.clock.resume = vi.fn(async () => {});
    await w.director.preroll(); await w.clock.start(); w.director.start();
    await w.director.pause();
    await w.director.resume();
    expect(w.clock.pause).toHaveBeenCalled();
    expect(w.created[0].pause).toHaveBeenCalled();
    expect(w.created[0].resume).toHaveBeenCalled();
  });
});

describe('LOT 59: scene times from the run (not the perf dates of 2026-06-21)', () => {
  it('recent valid moments: yesterday for Earth, the latest past Nepal noon / 22:00 for Himalaya', () => {
    const now = new Date('2026-12-02T15:20:00Z');
    expect(tourSceneTimes(now)).toEqual({ earthHistoricalDay: '2026-12-01T15:00:00.000Z', himalayaDay: '2026-12-02T06:15:00.000Z', himalayaNight: '2026-12-01T16:15:00.000Z' });
    const early = new Date('2027-07-01T03:00:00Z'); // the perf dates are out of the 366-day window by then
    for (const iso of Object.values(tourSceneTimes(early))) expect(validateObservatoryTime(iso, early)).toBe(iso);
    expect(validateObservatoryTime('2026-06-21T10:44:00Z', early)).toBe(null);
    const adapters = ['dev/tour/adapters/earth-tour-adapter.js', 'dev/tour/adapters/himalaya-tour-adapter.js'].map(text).join('\n');
    expect(adapters).not.toMatch(/EARTH_PERF_TIMES|PERF_TIMES/);
  });
});

describe('LOT 59: pause hooks of Living Himalaya and Living Protein', () => {
  it('the pages expose them through perfApi only (no other production change)', () => {
    const himalaya = text('src/himalaya/himalaya-app.js');
    expect(himalaya).toContain('pauseClock: () => {');
    expect(himalaya).toContain('resumeClock: () => { if (!pausedTime) return; Object.assign(time, pausedTime); pausedTime = null; updateSun(); },');
    expect(text('src/protein/protein-scene.js')).toContain('setSpin(on) { spin = Boolean(on); },');
    expect(text('src/protein/protein-app.js')).toContain('setSpin: (on) => perf.setSpin(on), // LOT 59: tour pause / resume');
  });

  it('Himalaya adapter: pause freezes the scene clock, resume restores it', () => {
    const api = { scene: null, pauseClock: vi.fn(), resumeClock: vi.fn(), clockPaused: () => false, state: () => ({}) };
    const a = himalayaAdapter(api, { win: {} });
    expect(a.pause()).toEqual({ ok: true, effect: ['scene-clock'] });
    expect(a.resume()).toEqual({ ok: true, effect: ['scene-clock'] });
    expect(api.pauseClock).toHaveBeenCalledTimes(1);
    expect(api.resumeClock).toHaveBeenCalledTimes(1);
  });

  it('Protein adapter: pause stops the slow spin, resume gives back the previous spin state', () => {
    let spin = true;
    const api = { spinning: () => spin, setSpin: vi.fn((on) => { spin = on; }) };
    const a = proteinAdapter(api);
    expect(a.pause()).toEqual({ ok: true, effect: ['slow-spin'] });
    expect(spin).toBe(false);
    a.pause(); // idempotent
    a.resume();
    expect(spin).toBe(true);
    spin = false; a.pause(); a.resume();
    expect(spin).toBe(false); // a spin already stopped by the user stays stopped
  });
});
