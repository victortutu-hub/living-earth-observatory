// COS-V2-16: the panel of a star of a constellation that is not among the stars of the page (too far, or its parallax too uncertain for the depths): what we have
// of it, each value with its source, and what is missing, with the reason. Pure; the input of starModel (star-bands.js). NOT DEPLOYED.
import { DUST_SOURCE } from '../engine/dust.js';
import { figureOf, nameEntry } from './constellations.js';

export const GRID_PC = 300; // half the side of the dust grid of the page (tools/cosmos_dust/grid.py)
const HIP = 'Hipparcos (ESA 1997)'; const XHIP = 'Anderson & Francis 2012, XHIP';
/** What every panel needs (star-source.js away) and star s (its number i in the data) -> the input of starModel. */
export function awayInput(data, i, common) {
  const s = data.stars[i]; const f = figureOf(data, { lines: [[i]] }, common.matrix).stars[0]; const source = data.sources[s.src]; const far = f.interval.open || f.distPc > GRID_PC;
  const light = { gaia: 'Gaia DR4 gaia_source', place: 'Gaia DR4 gaia_source, found by its place in the sky', converted: `converted from ${HIP}`, reconstructed: `estimated from ${HIP}, V and B−V` }[s.how];
  const lightNotes = [...(s.how === 'reconstructed' ? [`Too bright for Gaia: its G magnitude is estimated from its V magnitude (± ${data.reconstructedRms.toFixed(2)}).`] : []), ...(s.how === 'place' ? ['No published list links it to a Gaia number: its brightness is that of the Gaia star at its place. Its distance does not come from there.'] : []), ...(s.pair ? ['A double star that Hipparcos measured as one.'] : [])];
  const other = s.other ? [`The other catalogue gives ${s.other[0].toFixed(2)} ± ${s.other[1].toFixed(2)} mas: ${s.other[2]} times the two errors away. For stars this bright the published errors may be too small.`] : [];
  const row = (value, error, src) => ({ value, error, source: src });
  return {
    ...common, facts: { position: f.at, distPc: f.distPc, magnitudeKnown: s.g !== null, dust: null }, sourceId: s.gaia, entry: nameEntry(s), v1: null, spectrum: null, spectraMeta: null, incomplete: null,
    raw: { ra: s.ra, dec: s.dec, parallax: s.plx, parallaxError: s.e, g: s.g, bpRp: s.bpRp, rv: null, rvError: null, v1: null, origin: 3 }, nonGaia: { sourceName: source, bV: s.bV, hip: s.hip },
    missingSpectrum: 'this page holds measured spectra for its own stars only, and this star is not one of them',
    away: {
      colourSource: light, lightNotes, distanceNotes: other, radial: s.rv ? { value: s.rv[0], error: s.rv[1], source: XHIP } : null,
      dustWhy: far ? `Not worked out: our dust map ends ${GRID_PC} pc from the Sun, and this star is ${f.interval.open ? 'at an unknown distance' : 'farther'}.` : 'Not worked out: this page has the dust of its own stars only, and this star is not one of them.',
      planetsWhy: 'This page has planets only for its own stars within 100 pc, and this star is not one of them.',
      raw: { source_id: { source: s.gaia ? 'Gaia DR4 gaia_source' : 'no published link to Gaia DR4' }, ra: { label: 'Right ascension (ICRS)', source: light }, dec: { label: 'Declination (ICRS)', source: light }, g: { label: 'G magnitude', value: s.g, source: light }, bp_rp: { source: light }, b_v: { source: HIP }, v: { source: HIP }, radial_velocity: row(s.rv?.[0] ?? null, s.rv?.[1] ?? null, XHIP), a_g: { source: `not computed; ${DUST_SOURCE}` } },
      sources: [...(s.rv ? [`${XHIP}: radial velocity`] : []), ...(source.startsWith('Hipparcos') ? [] : [`${source}: parallax`])],
    },
  };
}
