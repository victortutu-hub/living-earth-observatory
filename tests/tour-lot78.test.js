// LOT 78: the tour parameter surface=viirs (the one approved exception to the freeze of LOT 77): Living Earth on yesterday's
// VIIRS day; the EONET line says the event as reported and the image as observed; the credits and the pre-flight follow it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { beatSourcesOf, composeCaption, eonetObservedText, rollBlocks, viirsOnScreen } from '../dev/tour/captions.js';
import { tourRoutes } from '../dev/tour/slots.js';
import { gibsStatus, viirsStatus } from '../dev/tour/adapters/earth-tour-helpers.js';
import { validateScenario } from '../dev/tour/scenario.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const SCENARIO = JSON.parse(read('dev/tour/scenario.json'));
const BEAT = SCENARIO.beats.find((b) => b.preset === 'eonet-event');
const eonet = { chosen: { id: 'EONET_26869', title: 'Tropical Cyclone Bertrand', categoryLabel: 'Severe Storms', date: '2026-12-04T18:00:00Z', lon: 87.1, lat: -5.2 }, status: 'editorial-selection, in daylight' };
const viirs = { source: 'viirs', kind: 'ready', date: '2026-12-04', coverage: 0.921, resolution: '4096x2048' };

describe('LOT 78: the parameter', () => {
  it('tour.html ?surface=viirs -> the Earth route ?surface=viirs; nothing else changes, and nothing without it', () => {
    expect(tourRoutes({ surface: 'viirs' })['living-earth']).toBe('../../earth-eonet-relief.html?tour=1&debug=1&surface=viirs');
    expect(tourRoutes({})['living-earth']).toBe('../../earth-eonet-relief.html?tour=1&debug=1');
    expect(tourRoutes({ surface: 'other' })['living-earth']).toBe('../../earth-eonet-relief.html?tour=1&debug=1');
    expect(tourRoutes({ surface: 'viirs' })['living-himalaya']).toBe(tourRoutes({})['living-himalaya']);
    const html = read('dev/tour/tour.html');
    expect(html).toContain("const surface = params.get('surface') === 'viirs' ? 'viirs' : null;");
    expect(html.match(/createSlotFactory\(\{ stage, isolate, simulatedAt, surface,/g)).toHaveLength(2); // the pre-flight and the run
    expect(validateScenario(SCENARIO)).toEqual([]);
  });
});

describe('LOT 78: the EONET line on the VIIRS day', () => {
  it('one line: the event as reported, the image as observed with its own day', () => {
    const line = eonetObservedText(eonet, viirs);
    expect(line).toBe('TROPICAL CYCLONE BERTRAND · 2026-12-04 · reported · VIIRS 2026-12-04 observed');
    expect(line.length).toBeLessThanOrEqual(80);
    // not on screen (loading, unavailable, Blue Marble): the LOT 77 line
    for (const o of [null, { ...viirs, kind: 'loading' }, { ...viirs, kind: 'unavailable' }, { source: 'blue-marble', kind: 'off' }]) {
      expect(eonetObservedText(eonet, o)).toBe('TROPICAL CYCLONE BERTRAND · 2026-12-04 · 18:00 UTC · reported');
    }
  });
  it('composed from the frame', () => {
    const frame = { observatory: 'living-earth', scene: { eonet, observedSurface: viirs, runtime: { pending: [] } }, sources: [] };
    expect(composeCaption({ beat: BEAT, frame, recordedAt: new Date('2026-12-05T14:00:00Z') }).text).toBe('TROPICAL CYCLONE BERTRAND · 2026-12-04 · reported · VIIRS 2026-12-04 observed');
  });
});

describe('LOT 78: sources and credits', () => {
  const frameWith = (observedSurface) => ({
    observatory: 'living-earth',
    scene: { eonet, observedSurface, runtime: { pending: [] } },
    sources: [
      { id: 'eonet', title: 'NASA EONET', provenance: 'observed', provenanceLabel: 'Observed', status: { state: 'live', value: 'LIVE' } },
      { id: 'gibs', title: 'NASA GIBS WMTS', provenance: 'observed', provenanceLabel: 'Observed', status: { state: 'ready', value: 'Blue Marble static reference, only where the VIIRS day has no data' } },
      { id: 'gibsViirs', title: 'NASA GIBS VIIRS true colour (yesterday)', provenance: 'observed', provenanceLabel: 'Observed', status: viirsStatus(observedSurface) },
    ],
  });
  it('the VIIRS surface is cited after the GIBS one, only while it is on screen', () => {
    expect(beatSourcesOf(BEAT, frameWith(viirs))).toEqual(['eonet', 'gibs', 'gibsViirs', 'earthCloudsStatic']);
    expect(beatSourcesOf(BEAT, frameWith({ ...viirs, kind: 'loading' }))).toEqual(BEAT.sources);
    expect(viirsOnScreen(frameWith(viirs))).toBe(true);
  });
  it('the roll: "Surface, yesterday" · observed, with the GIBS acknowledgement', () => {
    const blocks = rollBlocks({ shown: [{ beat: BEAT, frame: frameWith(viirs) }], credits: SCENARIO.credits, recordedAt: new Date('2026-12-05T14:00:00Z'), observatories: [] });
    const row = blocks.flatMap((b) => b.rows || []).find((r) => r.role === 'Surface, yesterday');
    expect(row.text).toBe('VIIRS NOAA-21 / NOAA-20 Corrected Reflectance True Color · NASA GIBS · observed');
    expect(row.licence).toBe("NASA Open Data · imagery from NASA's Global Imagery Browse Services (GIBS), part of NASA's ESDIS");
    const none = rollBlocks({ shown: [{ beat: BEAT, frame: frameWith(null) }], credits: SCENARIO.credits, recordedAt: new Date('2026-12-05T14:00:00Z'), observatories: [] });
    expect(none.flatMap((b) => b.rows || []).some((r) => r.role === 'Surface, yesterday')).toBe(false);
  });
  it('the statuses from the page signal', () => {
    expect(viirsStatus(viirs)).toMatchObject({ state: 'ready', value: 'VIIRS 2026-12-04, 92.1% of the globe observed, lighting as captured' }); // LOT 79
    expect(viirsStatus({ ...viirs, kind: 'unavailable', reason: 'http' })).toMatchObject({ state: 'fallback', reason: 'viirs-unavailable (Blue Marble shown): http' });
    expect(viirsStatus(null)).toMatchObject({ state: 'declared', value: 'not in use (Blue Marble surface)' });
    expect(gibsStatus({ kind: 'settled' }, null, viirs).value).toBe('Blue Marble static reference, only where the VIIRS day has no data');
    expect(gibsStatus({ kind: 'settled' }, { state: 'active', level: 6, resident: 4, wanted: 4 }, null).value).toBe('Blue Marble static reference, regional z6 (4/4 tiles)');
  });
});

describe('LOT 78: the pre-flight on the VIIRS day', () => {
  const src = read('dev/tour/preflight.js');
  it('the day must be on the globe; the regional Blue Marble detail is off by design while it is', () => {
    expect(src).toContain("warm.push({ module, what: 'GIBS VIIRS surface (yesterday)', ok: o?.kind === 'ready'");
    expect(src).toContain("const regionalOk = (f) => (viirsOnScreen(f) ? f?.scene?.regional?.state === 'off' : active(f?.scene?.regional));");
  });
  it('README: the parameter, and the freeze exception used', () => {
    const readme = read('dev/tour/README.md');
    expect(readme).toContain('### Yesterday\'s VIIRS day (LOT 78)');
    expect(readme).toContain('`?surface=viirs`');
  });
});
