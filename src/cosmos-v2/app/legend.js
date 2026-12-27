// COS-V2-11: the words of the legend of the v2 app. For the public: plain words, no query parameters, no names of the machinery
// (grids, paths). With ?debug=1: the technical lines of the probe (engine/session.js LEGEND, dustLegend) and of the background. Pure.
import { LEGEND, dustLegend } from '../engine/session.js';
import { EXPOSURE, PSF } from '../engine/light.js';

export const PUBLIC = Object.freeze({
  sharp: 'Sharp point: its distance is known to better than 5 %',
  soft: 'Soft glow: its distance is less certain',
  ring: 'Ring: a measurement is missing (click it to see which)',
  click: 'Click a star to see how far away it may be: a short line pointing towards Earth.',
  background: 'The faint glow of the Milky Way is the light of all the other stars Gaia measured, those not drawn one by one. Near the Sun it is the sky seen from Earth; seen from far away it is an approximation: that light is treated as coming from infinitely far.',
  light: 'Each star shines in proportion to its measured light, and all the light adds up as it does in the sky. The exposure follows the view, like a camera on automatic.',
});
const PUBLIC_DUST = Object.freeze({
  camera: 'Interstellar dust between you and each star dims and reddens it (3D dust map of Edenhofer et al. 2024).',
  sun: 'Interstellar dust dims and reddens each star as seen from the Sun; away from the Sun this is an approximation (3D dust map of Edenhofer et al. 2024).',
  sunWebgl2: 'Interstellar dust dims and reddens each star as seen from the Sun; away from the Sun this is an approximation (3D dust map of Edenhofer et al. 2024).',
  off: 'Interstellar dust is taken away here: each star at its own brightness and colour.',
});
/** The technical line of the background (?debug=1). */
export function backgroundDebug(meta, stats) {
  const on = stats ? stats.on.map((v, i) => (v ? meta.tiersPc[i] : null)).filter(Boolean).join('+') || 'none' : '?';
  const err = stats ? `${(stats.flux.error * 100).toFixed(4)} %` : '?';
  return `background: Gaia DR4 G flux per HEALPix level ${meta.level} cell (G >= ${meta.brightG}) + ${meta.bright.count} bright stars as points at infinity, minus the stars of the tiers on (${on}); flux kept to ${err}; negative cells ${stats?.negative.cells ?? '?'} set to 0`;
}
/** The rows ({ kind: 'sharp' | 'soft' | 'ring', text }) and the notes (strings) of the legend. */
/** COS-V2-12: the technical line of the light (?debug=1). post: hdr.js state. */
export function lightDebug(post) {
  const e = post ? `exposure ${post.exposure.toPrecision(3)} (EV ${post.ev}, log-average luminance ${post.logAverage?.toExponential(2) ?? '?'}), HDR ${post.type}` : '';
  return `light: flux 10^(-0.4 G), added linearly; Moffat profile, beta ${PSF.beta}, FWHM ${PSF.fwhm} px; exposure = ${EXPOSURE.key} x 2^EV / log-average luminance (Reinhard et al. 2002), curve L / (1 + L) on the largest channel; ${e}; ?light=legacy: the compressed light of COS-V2-11`;
}
export function legendTexts({ dustMode, debug = false, background = null, stats = null, physical = false, post = null }) {
  if (debug) {
    return { rows: [{ kind: 'sharp', text: LEGEND.sharp }, { kind: 'soft', text: LEGEND.soft }, { kind: 'ring', text: LEGEND.ring }],
      notes: [LEGEND.click, dustLegend(dustMode), ...(background ? [backgroundDebug(background, stats)] : []), ...(physical ? [lightDebug(post)] : [])] };
  }
  return { rows: [{ kind: 'sharp', text: PUBLIC.sharp }, { kind: 'soft', text: PUBLIC.soft }, { kind: 'ring', text: PUBLIC.ring }],
    notes: [PUBLIC.click, PUBLIC_DUST[dustMode] ?? PUBLIC_DUST.camera, ...(background ? [PUBLIC.background] : []), ...(physical ? [PUBLIC.light] : [])] };
}
