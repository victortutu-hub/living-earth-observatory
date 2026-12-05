// LOT 60: the tour's clean frame (perfApi setChrome), the caption band and its contrast, the Earth beats (terminator,
// living Earth, EONET move), the 'move' transition, chrome in the contract, the pre-flight warm-up.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { createChromeSwitch } from '../src/core/chrome-switch.js';
import { validateTourMessage } from '../dev/tour/tour-messages.js';
import { tourPreset } from '../dev/tour/tour-presets.js';
import { DEFAULT_CHROME, validateScenario } from '../dev/tour/scenario.js';
import { composeCaption, eonetEventText, terminatorText } from '../dev/tour/captions.js';
import { CAPTION_MIN_CONTRAST, CAPTION_STYLE, captionContrast } from '../dev/tour/stage-ui.js';
import { createManualClock } from '../dev/tour/audio-clock.js';
import { chromeOf, createDirector } from '../dev/tour/director.js';
import { buildFrameState } from '../dev/tour/frame-state.js';
import { runPreflight } from '../dev/tour/preflight.js';
import { sentinelStatus } from '../dev/tour/adapters/himalaya-tour-helpers.js';
import { chooseEonetEvent, gibsStatus, sunlitLon, terminatorAtEquator } from '../dev/tour/adapters/earth-tour-helpers.js';
import { platformRegistry } from '../src/core/platform-registry.js';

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
const flush = async (n = 12) => { for (let i = 0; i < n; i++) await Promise.resolve(); };

describe('LOT 60: the clean frame - createChromeSwitch', () => {
  const el = (visibility = '') => ({ style: { visibility } });
  it('none hides the interface and the labels; labels kept on request; default restores the exact inline values', () => {
    const ui = [el(''), el('visible')];
    const labels = [el('')];
    const changes = [];
    const chrome = createChromeSwitch({ ui: () => ui, labels: () => labels }, { onChange: (s) => changes.push(s) });
    expect(chrome.state).toEqual({ mode: 'default', labels: true });
    expect(chrome.set('none')).toEqual({ mode: 'none', labels: false });
    expect([...ui, ...labels].map((e) => e.style.visibility)).toEqual(['hidden', 'hidden', 'hidden']);
    chrome.set('none', { labels: true });
    expect([...ui, ...labels].map((e) => e.style.visibility)).toEqual(['hidden', 'hidden', '']);
    chrome.set('default');
    expect([...ui, ...labels].map((e) => e.style.visibility)).toEqual(['', 'visible', '']);
    expect(changes.map((s) => s.mode)).toEqual(['none', 'none', 'default']);
    expect(() => chrome.set('off')).toThrow(/unknown chrome mode/);
  });

  it('the three pages expose it through perfApi only; Earth uses its existing capture mode', () => {
    const earth = text('src/earth/living-earth-module.js');
    expect(earth).toContain("setChrome: (mode) => { if (!['none', 'default'].includes(mode)) throw new TypeError(`unknown chrome mode: ${mode}`); state.captureMode = mode === 'none'; appServices.tourHooks.updateCaptureMode(); return { mode, labels: false }; },");
    expect(text('src/earth/app-services.js')).toContain('tourHooks: Object.freeze({ // LOT 60');
    const himalaya = text('src/himalaya/himalaya-app.js');
    expect(himalaya).toContain("ui: () => [...document.querySelectorAll('.himalaya-header, #himalayaListPanel, #himalayaPanel, #himalayaProvenance, #himalayaNight, #himalayaNotice')],");
    expect(himalaya).toContain("labels: () => [...document.querySelectorAll('#himalayaLabels, .himalaya-label-layer')],");
    expect(himalaya).toContain('setChrome: (mode, options) => { const next = chrome.set(mode, options); scene?.setPeakMarkers(next.labels); return next; }, // LOT 60');
    const protein = text('src/protein/protein-app.js');
    expect(protein).toContain("const chrome = createChromeSwitch({ ui: () => [bar, panels].filter(Boolean) }, { onChange: () => updateInsets() });");
    expect(protein).toContain("if (chrome.state.mode === 'none') { scene.setInsets(freeAreaInsets({ viewport: [window.innerWidth, window.innerHeight] })); return; }");
    // Nothing in src/ calls setChrome / chrome.set outside these perfApi entries (only the tour does, through ?tour=1).
    const calls = ['src/earth/living-earth-module.js', 'src/himalaya/himalaya-app.js', 'src/protein/protein-app.js'].map((f) => (text(f).match(/chrome\.set\(/g) || []).length);
    expect(calls).toEqual([0, 1, 1]);
    // The setChrome / focusOnLonLat / setAutoRotate perfApi entries are inside perfApi() (never called in normal use).
    expect(earth.indexOf('setChrome: (mode)')).toBeGreaterThan(earth.indexOf('function perfApi()'));
  });

  it('focusOnLonLat: an optional duration for one flight; the default flight unchanged', () => {
    const cm = text('src/earth/camera-motion.js');
    expect(cm).toContain('function focusOnLonLat(lon, lat, distance = 4.2, { durationSec = null, centred = false } = {}) {');
    expect(cm).toContain('focus.runDuration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : focus.duration;');
    expect(cm).toContain('const k = Math.min(1, (t - focus.start) / (focus.runDuration ?? focus.duration));');
  });
});

describe('LOT 60: chrome in the contract and the scenario; the move transition', () => {
  const goTo = { type: 'lumi:tour/goTo', v: 1, id: 'g1', observatory: 'living-himalaya', preset: 'everest-day' };
  it('goTo carries an optional chrome { mode, labels }', () => {
    expect(validateTourMessage({ ...goTo, chrome: { mode: 'none', labels: true } }, 'command').ok).toBe(true);
    expect(validateTourMessage({ ...goTo, chrome: { mode: 'default' } }, 'command').ok).toBe(true);
    for (const bad of [{ mode: 'off' }, { mode: 'none', labels: 'yes' }, { mode: 'none', extra: 1 }, 'none', null]) {
      expect(validateTourMessage({ ...goTo, chrome: bad }, 'command'), JSON.stringify(bad)).toMatchObject({ ok: false, error: 'bad-chrome' });
    }
  });

  it('the scenario: Earth 0-24 s on the tour presets, chrome none by default, labels only where asked', () => {
    expect(validateScenario(SCENARIO)).toEqual([]);
    expect(SCENARIO.beats.slice(0, 3).map((b) => [b.preset, b.transition])).toEqual([['terminator', 'none'], ['living-earth', 'dip'], ['eonet-event', 'move']]);
    for (const p of ['terminator', 'living-earth', 'eonet-event']) expect(tourPreset('living-earth', p)).toMatchObject({ scenario: null, schema: 'tour' });
    expect(DEFAULT_CHROME).toEqual({ mode: 'none', labels: false });
    expect(SCENARIO.beats.map((b) => (b.module.startsWith('card:') ? null : chromeOf(b)))).toEqual([DEFAULT_CHROME, DEFAULT_CHROME, DEFAULT_CHROME, DEFAULT_CHROME, DEFAULT_CHROME, DEFAULT_CHROME, null, null]);
    // No fixed perf date in the Earth beats: terminator / living-earth / eonet-event run at the time of the run.
    const adapter = text('dev/tour/adapters/earth-tour-adapter.js');
    expect(adapter).not.toMatch(/EARTH_PERF_TIMES|2026-06-21/);
  });

  const broken = (mutate) => { const s = clone(SCENARIO); mutate(s); return validateScenario(s).join('\n'); };
  it.each([
    ['a move to another module', (s) => { s.beats[4].transition = 'move'; }, /a change of module needs a crossfade|a move stays in the same module/],
    ['chrome on a card', (s) => { s.beats[6].chrome = { mode: 'none' }; }, /chrome must be/],
    ['an unknown chrome mode', (s) => { s.beats[0].chrome = { mode: 'hidden' }; }, /chrome must be/],
    ['{terminator} outside Earth', (s) => { s.beats[4].caption.en = '{terminator}'; }, /placeholder \{terminator\} not available/],
  ])('refused: %s', (_, mutate, problem) => { expect(broken(mutate)).toMatch(problem); });
});

describe('LOT 60: Earth beat texts - terminator and EONET as field notes', () => {
  it('the dawn terminator at the equator is 90 deg west of the subsolar point (the rendered Sun direction)', () => {
    expect(terminatorAtEquator({ lon: -59.1, lat: -22 })).toEqual({ subsolarLon: -59.1, subsolarLat: -22, dawnLon: expect.closeTo(-149.1, 6), duskLon: expect.closeTo(30.9, 6) });
    expect(terminatorAtEquator({ lon: 120, lat: 0 }).dawnLon).toBeCloseTo(30, 6);
    expect(terminatorAtEquator({ lon: -120, lat: 0 }).dawnLon).toBeCloseTo(150, 6);
    expect(terminatorText({ dawnLon: -149.1 })).toBe('dawn terminator at the equator: 149.1° W');
    expect(terminatorText(null)).toBe('terminator position unavailable');
  });

  it('EONET: type (official label) · name · date of the observation; the pinned pre-flight event is kept', () => {
    const events = [
      { id: 'EONET_1', title: 'Iceberg A76C', categories: [{ id: 'seaLakeIce' }], geometry: [{ type: 'Point', coordinates: [-23.2, -58.7], date: '2026-11-26T00:00:00Z' }] },
      { id: 'EONET_2', title: 'Wildfire Y', categories: [{ id: 'wildfires' }], geometry: [{ type: 'Point', coordinates: [10, 45], date: '2026-12-01T00:00:00Z' }] },
    ];
    const utils = { eventSortAge: (e) => (e.id === 'EONET_2' ? 1 : 6), eventRecency: () => 0.5, eventCategory: (e) => e.categories[0].id, eventLonLat: (e) => ({ lon: e.geometry[0].coordinates[0], lat: e.geometry[0].coordinates[1] }) };
    const editorial = chooseEonetEvent({ events, utils });
    expect(editorial).toMatchObject({ status: 'editorial-selection', chosen: { id: 'EONET_2', categoryLabel: 'Wildfires' } });
    const pinned = chooseEonetEvent({ events, utils, pinnedId: 'EONET_1' });
    expect(pinned).toMatchObject({ status: 'pinned', chosen: { id: 'EONET_1', categoryLabel: 'Sea/lake ice', lon: -23.2, lat: -58.7 } });
    expect(eonetEventText(pinned)).toBe('Sea/lake ice · Iceberg A76C · observed 2026-11-26');
    expect(chooseEonetEvent({ events, utils, pinnedId: 'EONET_9' }).status).toBe('pin-not-found (editorial choice used)');
    const line = composeCaption({ beat: SCENARIO.beats[2], frame: { observatory: 'living-earth', scene: { eonet: pinned }, sources: [] }, recordedAt: new Date('2026-12-02T15:00:00Z') }).line;
    expect(line).toBe('Sea/lake ice · Iceberg A76C · observed 2026-11-26');
  });

  it('GIBS: the status is the page surface signal, not the initial record of the store; never LIVE (a static composite)', () => {
    expect(gibsStatus({ kind: 'settled', z: 3 })).toMatchObject({ state: 'ready', value: 'Blue Marble static reference' });
    expect(gibsStatus({ kind: 'unavailable' })).toMatchObject({ state: 'fallback', reason: 'surface-fallback' });
    expect(gibsStatus({ kind: 'loading' })).toMatchObject({ state: 'declared', value: 'loading (not yet received)' });
    expect(gibsStatus(undefined)).toBe(null);
    const frame = buildFrameState({ observatory: 'living-earth', sourceStatus: { gibs: gibsStatus({ kind: 'settled', z: 3 }) }, stores: { runtime: () => null, sources: () => ['gibs', 'eonet'], sourceStatus: () => ({ gibs: { state: 'fallback', value: 'FALLBACK', reason: 'procedural-texture-active' }, eonet: { state: 'live', value: 'LIVE' } }) } });
    expect(frame.sources.map((s) => s.status.state)).toEqual(['ready', 'live']);
  });

  it('Sentinel-2: cited with its acquisition date only while the image is on screen', () => {
    expect(sentinelStatus({ shown: true, status: 'ready', selection: { pass: { datetime: '2026-12-02T05:01:07Z' } } })).toMatchObject({ state: 'ready', value: 'acquired 2026-12-02 05:01 UTC' });
    expect(sentinelStatus({ shown: false, status: 'loading' }).value).toBe('not shown (loading)');
    expect(sentinelStatus({ shown: false, status: 'no-clear' }).value).toBe('not shown (no clear pass)');
    expect(sentinelStatus({ shown: false, status: 'error', error: 'x' })).toMatchObject({ state: 'fallback', reason: 'x' });
  });

  it('the living-Earth disc is sunlit, on the side of the event', () => {
    expect(sunlitLon(80, -23)).toBe(30);
    expect(sunlitLon(80, 100)).toBe(100);
    expect(sunlitLon(80, undefined)).toBe(80);
  });

  it('the living-Earth beat cites the static clouds with their declared provenance (not today\'s clouds)', () => {
    // Everything on screen is cited: the interface (with its provenance) is hidden.
    expect(SCENARIO.beats[0].sources).toEqual(['astronomy', 'gibs', 'earthCloudsStatic', 'eonet', 'realSky']);
    expect(SCENARIO.beats[1].sources).toEqual(['gibs', 'earthCloudsStatic', 'etopo', 'eonet', 'realSky']);
    expect(platformRegistry.getObservatory('living-earth').sources).toEqual(expect.arrayContaining(['gibs', 'earthCloudsStatic', 'etopo']));
  });
});

describe('LOT 60: the caption band - contrast >= 4.5 on the worst backdrop (white snow / clouds)', () => {
  it('every caption text colour on the band passes over white, grey and black', () => {
    const r = captionContrast({ band: CAPTION_STYLE.band, texts: { line: CAPTION_STYLE.line, sources: CAPTION_STYLE.sources, warn: CAPTION_STYLE.warn } });
    expect(CAPTION_MIN_CONTRAST).toBe(4.5);
    expect(r.pass).toBe(true);
    expect(r.min).toBeGreaterThanOrEqual(4.5);
    expect(r.worst.backdrop).toBe('white (snow, clouds)');
    expect(r.rows).toHaveLength(9);
  });
  it('a band too thin for white snow fails the check (the check is not vacuous)', () => {
    const r = captionContrast({ band: 'rgba(6, 8, 13, 0.3)', texts: { sources: CAPTION_STYLE.sources } });
    expect(r.pass).toBe(false);
    expect(r.worst.backdrop).toBe('white (snow, clouds)');
  });
  it('the director page styles the caption from these variables', () => {
    const page = text('dev/tour/tour.html');
    for (const v of ['--cap-band', '--cap-line', '--cap-sources', '--cap-warn']) expect(page).toContain(`var(${v})`);
  });
});

describe('LOT 60: the director - chrome on every goTo, the move transition', () => {
  it('goTo carries the beat chrome (none by default); the move sends goTo at the cut with no fade', async () => {
    const clock = { ...createManualClock({ durationSec: 55.833 }) };
    const goTos = []; const visible = [];
    const slots = { create(module) {
      return { module, start: async () => {}, goTo: async (preset, chrome) => { goTos.push([module, preset, chrome, clock.now()]); return { ok: true, frame: { observatory: module, scene: {}, sources: [] } }; },
        frameState: async () => ({ observatory: module, scene: {}, sources: [] }), setVisible: (o) => visible.push([module, o, clock.now()]), destroy: async () => {} };
    } };
    const ui = { setCaption() {}, showCard() {}, hideCard() {}, cardShown: () => false };
    const d = createDirector({ scenario: MECHANICS, clock, slots, ui, recordedAt: new Date('2026-12-02T15:00:00Z') });
    await d.preroll(); await clock.start(); d.start();
    for (let t = 0.05; t <= 34; t = +(t + 0.05).toFixed(2)) { clock.set(t); d.tick(); await flush(); }
    expect(goTos.map(([m, p, c]) => [m, p, c])).toEqual([
      ['living-earth', 'terminator', DEFAULT_CHROME], ['living-earth', 'living-earth', DEFAULT_CHROME], ['living-earth', 'eonet-event', DEFAULT_CHROME],
      ['living-himalaya', 'overview', DEFAULT_CHROME], ['living-himalaya', 'everest-day', { mode: 'none', labels: true }],
    ]);
    const move = goTos.find(([, p]) => p === 'eonet-event');
    expect(move[3]).toBeGreaterThanOrEqual(16);
    expect(move[3]).toBeLessThan(16.11);
    expect(visible.filter(([m, , t]) => m === 'living-earth' && t >= 16 && t < 24)).toEqual([]); // no fade during the move
  });
});

describe('LOT 60: the pre-flight warms the images and reports them', () => {
  it('EONET events first, then the presets, then the GIBS surface (no longer pending); Sentinel-2 for the summit', async () => {
    const earthFrames = [
      { observatory: 'living-earth', scene: { eonet: { status: 'editorial-selection', chosen: null, candidates: 0 }, runtime: { pending: ['eonet', 'surface'] } }, sources: [] },
      { observatory: 'living-earth', scene: { eonet: { status: 'editorial-selection', chosen: { id: 'EONET_1', title: 'Iceberg A76C', category: 'seaLakeIce', categoryLabel: 'Sea/lake ice', date: '2026-11-26T00:00:00Z' }, candidates: 26 }, runtime: { pending: ['surface'] } }, sources: [] },
      { observatory: 'living-earth', scene: { eonet: { chosen: { id: 'EONET_1' } }, runtime: { pending: [] } }, sources: [{ id: 'gibs', status: { state: 'ready', value: 'Blue Marble static reference' } }] },
    ];
    let e = 0;
    const order = [];
    const slots = { create(module) {
      return { module, start: async () => order.push(`start ${module}`),
        goTo: async (preset) => { order.push(`goTo ${preset}`); return { ok: true, frame: { observatory: module, scene: { sceneTime: '2026-12-02T15:00:00.000Z', satellite: { status: 'ready', shown: true, pass: '2026-11-30T05:00:00Z' }, overviewIdle: true }, sources: [] } }; },
        frameState: async () => (module === 'living-earth' ? earthFrames[Math.min(e++, earthFrames.length - 1)] : { observatory: module, scene: { satellite: { status: 'ready', shown: true } }, sources: [] }),
        destroy: async () => order.push(`destroy ${module}`) };
    } };
    const wait = vi.spyOn(globalThis, 'setTimeout');
    const report = await runPreflight({ scenario: MECHANICS, slots, recordedAt: new Date('2026-12-02T15:20:00Z'), limits: { eonetMs: 5000, surfaceMs: 5000, satelliteMs: 5000, shotScale: 0 } }); // LOT 76: shots not played out
    wait.mockRestore();
    expect(order.slice(0, 5)).toEqual(['start living-earth', 'goTo terminator', 'goTo living-earth', 'goTo eonet-event', 'destroy living-earth']);
    expect(report.warm.map((w) => [w.module, w.what, w.ok])).toEqual([
      // LOT 76: the event in daylight (this one has no Sun computed: not ready)
      ['living-earth', 'EONET events', true], ['living-earth', 'EONET event in daylight', false], ['living-earth', 'GIBS surface', true],
      ['living-himalaya', 'Terrarium overview tiles', true], ['living-himalaya', 'Sentinel-2 image (everest-day)', true],
    ]);
    expect(report.eonet.chosen.id).toBe('EONET_1');
  }, 30000);
});
