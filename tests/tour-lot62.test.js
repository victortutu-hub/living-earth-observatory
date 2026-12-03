// LOT 62: Everest observed (Sentinel-2 as captured), p53 on the harmonic shift, the constellation drawing, the credits.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { validateScenario } from '../dev/tour/scenario.js';
import { composeCaption, creditLines, proteinColourText, sentinelImageText } from '../dev/tour/captions.js';
import { constellationLayout } from '../dev/tour/constellation.js';
import { platformRegistry } from '../src/core/platform-registry.js';
import { createTourAdapter as himalayaAdapter } from '../dev/tour/adapters/himalaya-tour-adapter.js';
import { approachFraction, approachView, EVEREST_APPROACH, observedImageState, sentinelStatus } from '../dev/tour/adapters/himalaya-tour-helpers.js';
import { colourModeAt, pdbeStatus, turnView } from '../dev/tour/adapters/protein-tour-helpers.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const text = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
// LOT 67 (intentional): the Moon opens scenario.json; these rules keep being tested on the LOT 66 scenario (frozen copy).
const SCENARIO = JSON.parse(text('tests/fixtures/tour-scenario-lot66.json'));
const everest = SCENARIO.beats[4];
const p53 = SCENARIO.beats[5];
const PASS = '2026-12-02T05:01:07.414000Z';

describe('LOT 62: Everest observed', () => {
  it('the scenario: Sentinel-2 cited, no sunrise, no relighting anywhere in the tour', () => {
    expect(validateScenario(SCENARIO)).toEqual([]);
    expect([everest.t0, everest.t1, everest.preset]).toEqual([32, 40, 'everest-observed']);
    expect(everest.sources).toContain('sentinel2L2a');
    expect(text('dev/tour/scenario.json')).not.toMatch(/sunrise/i);
    const adapter = text('dev/tour/adapters/himalaya-tour-adapter.js');
    expect(adapter).not.toMatch(/setSun|setSky|computeSun|setImageMode\('lit'\)/);
    expect(adapter).toContain("api.setImageMode('satellite')");
  });

  it('the caption: date and hour of the acquisition; never when the image is not on screen', () => {
    const frame = { observatory: 'living-himalaya', scene: { satellite: { shown: true, pass: PASS }, skyText: 'Sky: day' }, sources: [] };
    expect(composeCaption({ beat: everest, frame, recordedAt: new Date('2026-12-03T07:00:00Z') }).line).toBe('Mount Everest, 8,849 m · Sentinel-2 L2A, observed 2026-12-02 05:01 UTC, lighting as captured · Sky: day');
    expect(sentinelImageText({ shown: false, pass: PASS })).toBe('Sentinel-2 image not shown');
    expect(sentinelImageText({ shown: true, pass: null })).toBe('Sentinel-2 image not shown');
    expect(sentinelStatus({ shown: true, selection: { pass: { datetime: PASS } } })).toMatchObject({ state: 'ready', value: 'acquired 2026-12-02 05:01 UTC' });
  });

  it('the approach: monotonic, fastest at 37 s of the score, still moving at the end of the crossfade', () => {
    const speed = (t) => approachFraction(t + 0.05) - approachFraction(t - 0.05);
    const times = Array.from({ length: 95 }, (_, k) => 0.1 + k * 0.1);
    const fastest = times.reduce((a, t) => (speed(t) > speed(a) ? t : a));
    expect(everest.t0 + fastest).toBeCloseTo(37, 1);
    expect(Math.min(...times.map(speed))).toBeGreaterThan(0);
    expect(approachFraction(-1)).toBe(0);
    expect(approachFraction(99)).toBe(1);
    expect(approachView(0)).toEqual({ target: EVEREST_APPROACH.from.target, camera: EVEREST_APPROACH.from.camera });
    for (const t of [0, 5, 10]) { // camera above the target (polar limit 0.48 pi), inside the 20 x 20 km patch
      const { target, camera } = approachView(t);
      expect(Math.atan2(camera[1] - target[1], Math.hypot(camera[0] - target[0], camera[2] - target[2]))).toBeGreaterThanOrEqual(0.02 * Math.PI - 1e-3);
      expect(Math.abs(camera[0] - 581.9)).toBeLessThan(10);
      expect(Math.abs(camera[2] - 375.3)).toBeLessThan(10);
    }
  });

  it('ready waits for the image on screen at 20 m; an error or no clear pass is a failure, not grey terrain', () => {
    expect(observedImageState({ status: 'loading', shown: false, level: null }).done).toBe(false);
    expect(observedImageState({ status: 'ready', shown: true, level: 2 }).done).toBe(false);
    expect(observedImageState({ status: 'ready', shown: true, level: 1 })).toMatchObject({ done: true, ok: true });
    expect(observedImageState({ status: 'ready', shown: true, level: 2 }, true)).toMatchObject({ done: true, ok: true });
    expect(observedImageState({ status: 'error', error: 'HTTP 503' })).toMatchObject({ done: true, ok: false, error: 'Sentinel-2 image unavailable (HTTP 503)' });
    expect(observedImageState({ status: 'no-clear' })).toMatchObject({ done: true, ok: false });
  });

  it('the adapter: an image error is reported, then (image shown) the scene time is the acquisition minute', async () => {
    const run = async (satellite) => {
      vi.stubGlobal('requestAnimationFrame', (fn) => setTimeout(fn, 0));
      const scene = { patchStatus: () => ({ id: 'everest', visible: true, fading: false, flying: false }), skySnapshot: () => ({ status: 'ready' }), setView: vi.fn(), setFrameProbe() {} };
      const api = { scene, setTerrainMode: vi.fn(), setRoutes: vi.fn(), setTime: vi.fn(), select: vi.fn(), setImageMode: vi.fn() };
      const win = { performance, requestAnimationFrame, cancelAnimationFrame() {}, __livingHimalayaDebug: { snapshot: () => ({ satellite, upgradeFailed: false }) } };
      const a = himalayaAdapter(api, { win });
      const result = await a.applyPreset({ id: 'everest-observed', scenario: null });
      a.dispose();
      vi.unstubAllGlobals();
      return { result, api };
    };
    const bad = await run({ status: 'error', error: 'x', shown: false });
    expect(bad.result).toEqual({ ok: false, error: 'Sentinel-2 image unavailable (x)' });
    const good = await run({ status: 'ready', shown: true, level: 1, selection: { pass: { datetime: PASS } } });
    expect(good.result).toEqual({ ok: true });
    expect(good.api.setTime).toHaveBeenLastCalledWith('2026-12-02T05:01:00.000Z');
  });

  it('leadSec: bounded, only on an observatory beat entered by a crossfade', () => {
    const bad = (i, v) => { const s = JSON.parse(JSON.stringify(SCENARIO)); s.beats[i].leadSec = v; return validateScenario(s).join(); };
    expect(bad(4, 30)).toMatch(/leadSec/);
    expect(bad(1, 5)).toMatch(/leadSec/);
    expect(bad(6, 5)).toMatch(/leadSec/);
    expect(bad(5, 5)).toBe('');
  });
});

describe('LOT 62: p53', () => {
  it('one change of colours, 4 s into the beat (44 s)', () => {
    const modes = Array.from({ length: 81 }, (_, k) => colourModeAt(k / 10));
    expect(modes.filter((m, k) => k && m !== modes[k - 1])).toEqual(['pae']);
    expect(colourModeAt(3.99)).toBe('plddt');
  });

  it('a very slow turn: the distance is kept, 12 degrees over the beat', () => {
    const base = { target: [0, 0, 0], camera: [0, 3, 100] };
    const a = turnView(base, 0).camera; const b = turnView(base, 8).camera;
    expect(Math.hypot(...a)).toBeCloseTo(Math.hypot(...b), 6);
    expect(Math.atan2(b[0], b[2]) * 180 / Math.PI).toBeCloseTo(12, 6);
  });

  it('the caption: a prediction, the meaning of the colours, the observed PDBe facts', () => {
    const line = (modes) => composeCaption({ beat: p53, frame: { observatory: 'living-protein', scene: { accession: 'P04637', modes }, sources: [] }, recordedAt: new Date() }).line;
    expect(line({ paeRelative: null })).toBe('p53 · AlphaFold DB prediction (not experimental) · confident core, uncertain tails · colour: pLDDT, blue (very high) to orange (very low)');
    expect(line({ paeRelative: { label: 'DNA binding', start: 102, end: 292 } })).toContain('colour: PAE relative to DNA binding (102–292)');
    expect(proteinColourText(null)).toBe('colour mode unavailable');
    expect(p53.sources).toContain('pdbe');
    expect(pdbeStatus({ entries: 323, best: { pdb: '8rci', method: 'X-ray', resolution: 1.5, variants: [] } }).value).toBe('323 PDB entries · highest-ranked without variants: 8RCI (X-ray 1.5 Å)');
    expect(pdbeStatus({ entries: 2, best: { pdb: '1abc', method: 'NMR', resolution: null, variants: ['Y107H'] } }).value).toBe('2 PDB entries · highest-ranked (with variants Y107H): 1ABC (NMR)');
    expect(pdbeStatus(null, 'unavailable').state).toBe('fallback');
  });

  it('the page: the PDBe facts are a perfApi entry only', () => {
    const app = text('src/protein/protein-app.js');
    expect(app.indexOf('experimental: () => (xpSummary')).toBeGreaterThan(app.indexOf('function perfApi()'));
  });
});

describe('LOT 62: the constellation from the registry', () => {
  it('12 points; the live ones named, the others without a name', () => {
    const l = constellationLayout();
    expect(l.points).toHaveLength(platformRegistry.observatories.length);
    expect(l.points).toHaveLength(12);
    expect(l.points.filter((p) => p.label).map((p) => p.label.text).sort()).toEqual(['Living Earth', 'Living Himalaya', 'Living Protein']);
    expect(l.points.filter((p) => !p.live).every((p) => p.label === null)).toBe(true);
    expect(new Set(l.points.map((p) => `${p.x},${p.y}`)).size).toBe(12);
  });

  it('the axis: quantum to galactic in order; conceptual and network scales right of the divider', () => {
    const l = constellationLayout();
    const physical = l.columns.filter((c) => c.physical);
    expect([physical[0].id, physical.at(-1).id]).toEqual(['quantum', 'galactic']);
    expect(physical.every((c, k) => !k || c.x > physical[k - 1].x)).toBe(true);
    expect(l.columns.filter((c) => !c.physical).map((c) => [c.id, c.x > l.divider])).toEqual([['abstract', true], ['global-network', true]]);
  });

  it('grouped by family: one row each, in the taxonomy order', () => {
    const l = constellationLayout();
    expect(l.rows.map((r) => r.id)).toEqual(['planetary', 'life', 'cosmic', 'matter-fields', 'mathematical', 'computational']);
    for (const p of l.points) expect(Math.abs(p.y - l.rows.find((r) => r.id === p.family).y)).toBeLessThan(40);
  });

  it('a status change changes the drawing and the count line', () => {
    const changed = platformRegistry.observatories.map((o) => (o.id === 'living-sun' ? { ...o, status: 'live' } : o));
    const sun = constellationLayout(changed).points.find((p) => p.id === 'living-sun');
    expect(sun).toMatchObject({ live: true, label: { text: 'Living Sun' } });
    expect(constellationLayout().points.find((p) => p.id === 'living-sun')).toMatchObject({ live: false, label: null });
    const line = composeCaption({ beat: SCENARIO.beats[6], recordedAt: new Date(), observatories: changed }).line;
    expect(line).toBe('4 observed · 7 in research · 1 planned');
  });
});

describe('LOT 62: the closing card', () => {
  const frame = (id, status) => ({ sources: [{ id, status }] });
  it('credits: only the sources of the beats shown; an image that was not on screen is said', () => {
    const credit = (status) => creditLines({ shown: [{ beat: { sources: ['sentinel2L2a'] }, frame: frame('sentinel2L2a', status) }], score: SCENARIO.credits.score, recordedAt: new Date('2026-12-03T07:26:00Z') });
    expect(credit({ state: 'ready', value: 'acquired 2026-12-02 05:01 UTC' })).toEqual(['Sources: Sentinel-2 L2A (Satellite mode)', 'Original score: Mihai Victor', 'Recorded 2026-12-03 · 07:26 UTC']);
    expect(credit({ state: 'declared', value: 'not shown (loading)' })[0]).toContain('not fully available');
    expect(SCENARIO.beats[7]).toMatchObject({ caption: { en: 'Observed, not invented.' }, signature: 'luminomorphism.ro' });
  });
});
