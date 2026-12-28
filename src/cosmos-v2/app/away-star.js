// COS-V2-16: the panel of a star of a constellation that is not among the stars of the page (too far, or its parallax too uncertain for the depths): what we have
// of it, each value with its source, and what is missing, with the reason. Pure; the input of starModel (star-bands.js). NOT DEPLOYED.
import { DUST_SOURCE } from '../engine/dust.js';
import { figureOf, nameEntry } from './constellations.js';

export const GRID_PC = 300; // half the side of the dust grid of the page (tools/cosmos_dust/grid.py)
const HIP = 'Hipparcos (ESA 1997)'; const XHIP = 'Anderson & Francis 2012, XHIP';
/**
 * COS-V2-16b: distances from other papers, only where the paper was read (docs/cosmos-v2-constellations.md: the place in each). The picture does not use them. By HIP
 * number; from, to: the ends as the paper gives them; what: how it was found.
 */
export const OTHER_DISTANCES = Object.freeze({
  27989: [
    { paper: 'Harper et al. 2017', arxiv: '1706.06020', pc: 222, from: 188, to: 270, what: 'parallax 4.51 ± 0.80 mas, from radio positions and Hipparcos together; the star is some ten times wider on the sky than its parallax' },
    { paper: 'Joyce et al. 2020', arxiv: '2006.09837', pc: 168, from: 153, to: 195, what: 'computed from models of its pulsation and its measured size on the sky, not from a parallax' },
  ],
  11767: [{ paper: 'Bond et al. 2018', arxiv: '1712.08139', pc: 158, from: 152, to: 164, what: 'parallax 6.26 ± 0.24 mas of its companion Polaris B, measured by Hubble' }],
  102098: [{ paper: 'Schiller & Przybilla 2008', arxiv: '0712.0040', pc: 802, from: 736, to: 868, what: 'the distance of the group of stars it is counted in (Cyg OB7), not measured on Deneb itself' }],
});
export function otherDistanceLines(hip) {
  const list = OTHER_DISTANCES[hip]; if (!list) return [];
  return [{ strong: 'Other published distances', text: '. The picture does not use them.' }, ...list.map((d) => ({ text: `${d.paper}: ${d.pc} pc (${d.from}–${d.to} pc); ${d.what}.`, tone: 'note', link: { text: `arXiv:${d.arxiv}`, url: `https://arxiv.org/abs/${d.arxiv}` } }))];
}
/** COS-V2-16b: the other catalogue on star i of the data, where the two disagree (star-bands.js distanceBand compared), or null. */
export function comparedOf(data, i) { const s = data.stars[i]; if (!s?.other) return null; const [parallax, error, sigma] = s.other; return { parallax, error, sigma, source: data.sources[s.src].startsWith('Gaia') ? 'Hipparcos (van Leeuwen 2007)' : 'Gaia DR4 gaia_source' }; }
/** What every panel needs (star-source.js away) and star s (its number i in the data) -> the input of starModel. */
export function awayInput(data, i, common) {
  const s = data.stars[i]; const f = figureOf(data, { lines: [[i]] }, common.matrix).stars[0]; const source = data.sources[s.src]; const far = f.interval.open || f.distPc > GRID_PC;
  const light = { gaia: 'Gaia DR4 gaia_source', place: 'Gaia DR4 gaia_source, found by its place in the sky', converted: `converted from ${HIP}`, reconstructed: `estimated from ${HIP}, V and B−V` }[s.how];
  const lightNotes = [...(s.how === 'reconstructed' ? [`Too bright for Gaia: its G magnitude is estimated from its V magnitude (± ${data.reconstructedRms.toFixed(2)}).`] : []), ...(s.how === 'place' ? ['No published list links it to a Gaia number: its brightness is that of the Gaia star at its place. Its distance does not come from there.'] : []), ...(s.pair ? ['A double star that Hipparcos measured as one.'] : [])];
  const row = (value, error, src) => ({ value, error, source: src });
  return {
    ...common, compared: comparedOf(data, i), facts: { position: f.at, distPc: f.distPc, magnitudeKnown: s.g !== null, dust: null }, sourceId: s.gaia, entry: nameEntry(s), v1: null, spectrum: null, spectraMeta: null, incomplete: null,
    raw: { ra: s.ra, dec: s.dec, parallax: s.plx, parallaxError: s.e, g: s.g, bpRp: s.bpRp, rv: null, rvError: null, v1: null, origin: 3 }, nonGaia: { sourceName: source, bV: s.bV, hip: s.hip },
    missingSpectrum: 'this page holds measured spectra for its own stars only, and this star is not one of them',
    away: {
      colourSource: light, lightNotes, otherDistances: otherDistanceLines(s.hip), radial: s.rv ? { value: s.rv[0], error: s.rv[1], source: XHIP } : null,
      dustWhy: far ? `Not worked out: our dust map ends ${GRID_PC} pc from the Sun, and this star is ${f.interval.open ? 'at an unknown distance' : 'farther'}.` : 'Not worked out: this page has the dust of its own stars only, and this star is not one of them.',
      planetsWhy: 'This page has planets only for its own stars within 100 pc, and this star is not one of them.',
      raw: { source_id: { source: s.gaia ? 'Gaia DR4 gaia_source' : 'no published link to Gaia DR4' }, ra: { label: 'Right ascension (ICRS)', source: light }, dec: { label: 'Declination (ICRS)', source: light }, g: { label: 'G magnitude', value: s.g, source: light }, bp_rp: { source: light }, b_v: { source: HIP }, v: { source: HIP }, radial_velocity: row(s.rv?.[0] ?? null, s.rv?.[1] ?? null, XHIP), a_g: { source: `not computed; ${DUST_SOURCE}` } },
      sources: [...(s.rv ? [`${XHIP}: radial velocity`] : []), ...(source.startsWith('Hipparcos') ? [] : [`${source}: parallax`]), ...(OTHER_DISTANCES[s.hip] ?? []).map((d) => `${d.paper} (arXiv:${d.arxiv}): another distance, not used in the picture`)],
    },
  };
}
