// LOT 61: the Himalaya beats of the tour - the descent in Living Earth, the cue on the score clock (LOT 62 removed the sunrise), the
// small EONET markers; the hooks they use in the pages.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { validateTourMessage } from '../dev/tour/tour-messages.js';
import { validateScenario } from '../dev/tour/scenario.js';
import { createManualClock } from '../dev/tour/audio-clock.js';
import { createDirector, TOUR_TIMING } from '../dev/tour/director.js';
import { gibsStatus, himalayaSunlit, terrainStatus } from '../dev/tour/adapters/earth-tour-helpers.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const text = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
// LOT 67 (intentional): the Moon opens scenario.json; these rules keep being tested on the LOT 66 scenario (frozen copy).
const SCENARIO = JSON.parse(text('tests/fixtures/tour-scenario-lot66.json'));
const flush = async (n = 12) => { for (let i = 0; i < n; i++) await Promise.resolve(); };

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
  it('the scenario: descent in Living Earth 24-32, Everest 32-40', () => {
    expect(validateScenario(SCENARIO)).toEqual([]);
    expect(SCENARIO.beats.slice(3, 5).map((b) => [b.t0, b.module, b.preset, b.transition])).toEqual([[24, 'living-earth', 'himalaya-descent', 'dip'], [32, 'living-himalaya', 'everest-observed', 'crossfade']]);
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
