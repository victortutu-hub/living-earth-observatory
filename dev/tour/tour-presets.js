// LOT 58: the presets a tour may ask for (lumi:tour/goTo). The perf presets ARE existing, versioned scenarios of the
// observatory's ?perf=1 run (LOT 19 / 28 / 55); their label is read from that schema, not written here, and the
// adapters (dev/tour/adapters/) apply the same steps as the perf runner.
// LOT 60: the tour's own Earth presets (schema 'tour', no perf scenario), at the real time of the run:
//   terminator   - the day-night line at the equator, camera almost still;
//   living-earth - the whole disc turning slowly (surface and clouds as the page shows them);
//   eonet-event  - a slow camera move to the EONET event chosen in the pre-flight (?tourEonet=<id>), centred.
import { EARTH_SCENARIOS } from '../../src/earth/perf/earth-perf-schema.js';
import { SCENARIOS as HIMALAYA_SCENARIOS } from '../../src/himalaya/perf/perf-schema.js';
import { PROTEIN_SCENARIOS } from '../../src/protein/perf/protein-perf-schema.js';

const tour = (pairs) => Object.fromEntries(pairs.map(([preset, label]) => [preset, Object.freeze({ id: preset, scenario: null, schema: 'tour', label })]));

const from = (scenarios, schema, pairs) => Object.freeze(Object.fromEntries(pairs.map(([preset, scenarioId]) => {
  const scenario = scenarios.find((s) => s.id === scenarioId);
  if (!scenario) throw new Error(`tour preset ${preset}: no scenario ${scenarioId} in ${schema}`);
  return [preset, Object.freeze({ id: preset, scenario: scenarioId, schema, label: scenario.label })];
})));

export const TOUR_PRESETS = Object.freeze({
  'living-earth': Object.freeze({
    ...from(EARTH_SCENARIOS, 'lumi-earth-perf', [
      ['globe', 'A'],
      ['wind-currents', 'B'],
      ['historical-day', 'C'],
      ['night-sky', 'D'],
    ]),
    ...tour([
      ['terminator', 'The day-night terminator at the equator, at the time of the run; camera almost still'],
      ['living-earth', 'The whole disc turning slowly at the time of the run'],
      ['eonet-event', 'A slow camera move to the EONET event of the pre-flight, centred'],
      ['himalaya-descent', 'A slow descent from the globe to the Himalaya, to the minimum distance (3.1): Blue Marble and Terrarium regional detail'],
    ]),
  }),
  // D (Everest -> K2) is a switch measurement, not a view: not a preset.
  'living-himalaya': Object.freeze({
    ...from(HIMALAYA_SCENARIOS, 'lumi-himalaya-perf', [
      ['everest-day', 'A'],
      ['everest-day-routes', 'B'],
      ['everest-night', 'C'],
      ['overview', 'E'],
    ]),
    ...tour([['everest-sunrise', 'The latest past sunrise on the Everest summit, a time-lapse on the score clock; lit GLO-30 terrain from the Kangshung side']]), // LOT 61
  }),
  'living-protein': from(PROTEIN_SCENARIOS, 'lumi-protein-perf', [
    ['p53', 'A'],
    ['hemoglobin-alpha', 'B'],
    ['lysozyme-c', 'C'],
    ['carbonic-anhydrase-2', 'D'],
    ['p53-pae-relative', 'E'],
    ['p53-observed', 'F'],
  ]),
});

export const TOUR_OBSERVATORIES = Object.freeze(Object.keys(TOUR_PRESETS));

export function tourPreset(observatory, preset) {
  return TOUR_PRESETS[observatory]?.[preset] || null;
}
