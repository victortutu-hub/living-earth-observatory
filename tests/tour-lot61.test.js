// LOT 61: the Himalaya beats of the tour - the descent in Living Earth, the Everest sunrise on the score clock (cue), the
// small EONET markers; the hooks they use in the pages.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { validateTourMessage } from '../dev/tour/tour-messages.js';
import { validateScenario } from '../dev/tour/scenario.js';
import { composeCaption, sunriseText } from '../dev/tour/captions.js';
import { createManualClock } from '../dev/tour/audio-clock.js';
import { createDirector, TOUR_TIMING } from '../dev/tour/director.js';
import { gibsStatus, himalayaSunlit, terrainStatus } from '../dev/tour/adapters/earth-tour-helpers.js';
import { lapseMs, lapseSpan, SUNRISE_LAPSE } from '../dev/tour/adapters/himalaya-tour-helpers.js';
import { EVEREST, latestEverestSunrise } from '../dev/tour/tour-times.js';
import { computeSun } from '../src/himalaya/sun-position.js';
import * as Astronomy from '../lib/astronomy-engine@2.1.19/esm/astronomy.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const text = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const SCENARIO = JSON.parse(text('dev/tour/scenario.json'));
const flush = async (n = 12) => { for (let i = 0; i < n; i++) await Promise.resolve(); };

describe('LOT 61: the sunrise time-lapse', () => {
  const SUNRISE = '2026-12-03T00:49:00.000Z';
  it('the sunrise falls at 37 s of the score (5 s into the beat); the lapse is held at both ends', () => {
    const beat = SCENARIO.beats.find((b) => b.preset === 'everest-sunrise');
    expect(beat.t0 + SUNRISE_LAPSE.atSec).toBe(37);
    expect(beat.t1 - beat.t0).toBe(SUNRISE_LAPSE.beatSec);
    expect(new Date(lapseMs(SUNRISE, 5)).toISOString()).toBe(SUNRISE);
    expect(lapseSpan(SUNRISE)).toEqual({ iso: SUNRISE, from: '2026-12-03T00:24:00.000Z', to: '2026-12-03T01:04:00.000Z' });
    expect(lapseMs(SUNRISE, -3)).toBe(lapseMs(SUNRISE, 0));
    expect(lapseMs(SUNRISE, 20)).toBe(lapseMs(SUNRISE, 8));
  });

  it('from twilight to the Sun on the summit (Astronomy Engine, the page sun)', () => {
    const { iso } = latestEverestSunrise(Astronomy, new Date('2026-12-03T07:00:00Z'));
    const alt = (t) => computeSun({ date: new Date(lapseMs(iso, t)), lat: EVEREST.lat, lon: EVEREST.lon, heightM: EVEREST.elevationM, Astronomy }).altitudeDeg;
    expect(alt(0)).toBeLessThan(-4);
    expect(Math.abs(alt(5))).toBeLessThan(1);
    expect(alt(8)).toBeGreaterThan(1.5);
  });

  it('the caption: date and time of the sunrise, the span, the sky as the page declares it - never "now"', () => {
    const beat = SCENARIO.beats.find((b) => b.preset === 'everest-sunrise');
    const frame = { observatory: 'living-himalaya', scene: { sunrise: lapseSpan(SUNRISE), skyText: 'Sky: day — interpretive (Preetham model, non-photometric)' }, sources: [] };
    const { line } = composeCaption({ beat, frame, recordedAt: new Date('2026-12-03T07:00:00Z') });
    expect(line).toBe('Mount Everest, 8,849 m · sunrise on the summit · 2026-12-03 00:49 UTC (computed) · time-lapse 00:24–01:04 · Sky: day — interpretive (Preetham model, non-photometric)');
    expect(line).not.toMatch(/\bnow\b|LIVE/);
    expect(sunriseText(null)).toBe('sunrise time unavailable');
  });
});

describe('LOT 61: cue - the beat time on the score clock', () => {
  it('a command with a finite t', () => {
    const cue = { type: 'lumi:tour/cue', v: 1, id: 'c1', observatory: 'living-himalaya', t: 1.5 };
    expect(validateTourMessage(cue, 'command').ok).toBe(true);
    expect(validateTourMessage({ ...cue, t: 'x' }, 'command')).toMatchObject({ error: 'bad-time' });
    expect(validateTourMessage({ ...cue, t: NaN }, 'command')).toMatchObject({ error: 'bad-time' });
    const { t, ...none } = cue;
    expect(validateTourMessage(none, 'command')).toMatchObject({ error: 'missing-key' });
  });

  it('the director sends it at the cut, then every second', async () => {
    const clock = { ...createManualClock({ durationSec: 55.833 }) };
    const cues = [];
    const slots = { create: (module) => ({ module, start: async () => {}, goTo: async () => ({ ok: true, frame: { observatory: module, scene: {}, sources: [] } }), frameState: async () => ({ observatory: module, scene: {}, sources: [] }), cue: async (t) => { cues.push([module, t]); }, setVisible() {}, destroy: async () => {} }) };
    const d = createDirector({ scenario: SCENARIO, clock, slots, ui: { setCaption() {}, showCard() {}, hideCard() {}, cardShown: () => false } });
    await d.preroll(); await clock.start(); d.start();
    for (let t = 0.1; t <= 39.95; t = +(t + 0.1).toFixed(2)) { clock.set(t); d.tick(); await flush(); }
    const h = cues.filter(([m]) => m === 'living-himalaya').map(([, t]) => +t.toFixed(1));
    expect(h[0]).toBe(0);
    expect(h.length).toBeGreaterThanOrEqual(7);
    expect(TOUR_TIMING.refreshSec).toBe(1);
  });
});

describe('LOT 61: the descent and the markers', () => {
  it('the scenario: descent in Living Earth 24-32, sunrise 32-40', () => {
    expect(validateScenario(SCENARIO)).toEqual([]);
    expect(SCENARIO.beats.slice(3, 5).map((b) => [b.t0, b.module, b.preset, b.transition])).toEqual([[24, 'living-earth', 'himalaya-descent', 'dip'], [32, 'living-himalaya', 'everest-sunrise', 'crossfade']]);
  });

  it('regional statuses from the page signals', () => {
    expect(gibsStatus({ kind: 'settled' }, { state: 'active', level: 5, resident: 28, wanted: 28 }).value).toBe('Blue Marble static reference, regional z5 (28/28 tiles)');
    expect(gibsStatus({ kind: 'settled' }, { state: 'off' }).value).toBe('Blue Marble static reference');
    expect(terrainStatus({ state: 'loading', level: 6, resident: 3, wanted: 70 }).value).toBe('z6 (3/70 tiles)');
    expect(terrainStatus({ state: 'unavailable' })).toMatchObject({ state: 'fallback' });
    expect(terrainStatus({ state: 'off' }).value).toBe('not shown at this distance');
  });

  it('live time only in daylight over the Himalaya', () => {
    expect(himalayaSunlit({ lon: 80, lat: -22 })).toBe(true);
    expect(himalayaSunlit({ lon: -100, lat: -22 })).toBe(false);
  });

  it('production: the tour styles are inert in normal use', () => {
    const m = text('src/earth/marker-system.js');
    expect(m).toContain('const tour = state.tourMarkers || null;');
    expect(m).toContain('const tourScale = !tour ? 1 :');
    expect(m).toContain("(tour?.eventId && !tourChosen ? 0.4 : 1)");
    for (const f of ['src/earth/app-state.js', 'src/earth/eonet-workflow.js', 'src/earth/control-panel.js']) expect(text(f)).not.toContain('tourMarkers');
    expect(text('src/himalaya/himalaya-app.js').match(/setPeakMarkers/g)).toHaveLength(1);
  });
});
