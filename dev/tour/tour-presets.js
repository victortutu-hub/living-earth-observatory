// LOT 58: the presets a tour may ask for (lumi:tour/goTo). No new preset: each one IS an existing, versioned scenario
// of the observatory's ?perf=1 run (LOT 19 / 28 / 55); its label is read from that schema, not written here.
// The adapters (dev/tour/adapters/) apply the same steps as the scenario's preparation in the perf runner.
import { EARTH_SCENARIOS } from '../../src/earth/perf/earth-perf-schema.js';
import { SCENARIOS as HIMALAYA_SCENARIOS } from '../../src/himalaya/perf/perf-schema.js';
import { PROTEIN_SCENARIOS } from '../../src/protein/perf/protein-perf-schema.js';

const from = (scenarios, schema, pairs) => Object.freeze(Object.fromEntries(pairs.map(([preset, scenarioId]) => {
  const scenario = scenarios.find((s) => s.id === scenarioId);
  if (!scenario) throw new Error(`tour preset ${preset}: no scenario ${scenarioId} in ${schema}`);
  return [preset, Object.freeze({ id: preset, scenario: scenarioId, schema, label: scenario.label })];
})));

export const TOUR_PRESETS = Object.freeze({
  'living-earth': from(EARTH_SCENARIOS, 'lumi-earth-perf', [
    ['globe', 'A'],
    ['wind-currents', 'B'],
    ['historical-day', 'C'],
    ['night-sky', 'D'],
  ]),
  // D (Everest -> K2) is a switch measurement, not a view: not a preset.
  'living-himalaya': from(HIMALAYA_SCENARIOS, 'lumi-himalaya-perf', [
    ['everest-day', 'A'],
    ['everest-day-routes', 'B'],
    ['everest-night', 'C'],
    ['overview', 'E'],
  ]),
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
