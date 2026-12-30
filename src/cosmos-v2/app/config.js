// COS-V2-10: where the v2 app reads its data. THE ONE PLACE to change at launch (the tiers will then come from the server, not tmp/).
// Today: the local builds in tmp/ (not versioned, not published), served by any static server of the repository root
// (tools/dev-server.mjs: it answers HTTP ranges with 206, which the level format needs).
export const DATA = Object.freeze({
  /**
   * COS-V2-15: what the page reads: files under names that hold the hash of their content and files.json, the list of them (data-files.js), written by
   * tools/cosmos-v2/pack-loading.mjs from the builds below. The folders below only say what a file was called there; the page reads this one.
   */
  files: new URL('../../../tmp/cos-v2-15/data/', import.meta.url),
  /** The tiers: the level format of tools/cosmos-tiles-build.mjs --format levels (Gaia DR4 within 300 pc, dust format /4). */
  levels: new URL('../../../tmp/cos-v2-06/', import.meta.url),
  /** The dust grid of the camera line (tools/cosmos_dust/grid.py, Edenhofer et al. 2024). */
  dustGrid: new URL('../../../tmp/cos-v2-09/grid/', import.meta.url),
  /** COS-V2-11: the background of the sky (tools/cosmos-flux-map.mjs + tools/cosmos-v2/build-background.mjs: Gaia DR4 fluxes per cell). */
  background: new URL('../../../tmp/cos-v2-13/background/', import.meta.url),
  /** COS-V2-12: the sums of flux of the cubes (tools/cosmos-v2/build-flux-light.mjs). */
  fluxLight: new URL('../../../tmp/cos-v2-12/flux-light/', import.meta.url),
  /** COS-V2-13: the published values of every star (tools/cosmos-v2/build-star-raw.mjs), read one record at a time. */
  starRaw: new URL('../../../tmp/cos-v2-13/star-raw/', import.meta.url),
  /** COS-V2-13: the measured spectra (tools/cosmos-v2/fetch-spectra.mjs + calibrate-spectra.py), read one record at a time. */
  spectra: new URL('../../../tmp/cos-v2-13/spectra-app/', import.meta.url),
  /** COS-V2-14: the spectra Hubble measured of very bright stars Gaia has none of (CALSPEC; tools/cosmos-v2/build-calspec.py). */
  calspec: new URL('../../../tmp/cos-v2-14/calspec-app/', import.meta.url),
  /** COS-V2-14: the Gaia DR4 numbers of all the stars, in order (tools/cosmos-v2/build-gaia-index.py): to find a star by its number. */
  gaiaIndex: new URL('../../../tmp/cos-v2-14/gaia-index/', import.meta.url),
  /** COS-V2-16: the constellations (tools/cosmos-v2/match-constellations.mjs, build-constellations.mjs), read when they are first opened or a star is first searched. */
  constellations: new URL('../../../tmp/cos-v2-16/data/', import.meta.url),
  /** COS-V2-17: the diagram of colour and brightness (tools/cosmos-v2/build-diagram.mjs), read when it is first opened. */
  diagram: new URL('../../../tmp/cos-v2-17/data/', import.meta.url),
  /** COS-V2-19: the sky from another star and the stars with planets (tools/cosmos-v2/build-sky.mjs), read when one of the two is first opened. */
  sky: new URL('../../../tmp/cos-v2-19/data/', import.meta.url),
  /** COS-V2-20: the names of the stars (tools/cosmos-v2/build-names.mjs), read at the first search, link to a star or journey that names stars. */
  names: new URL('../../../tmp/cos-v2-20/data/', import.meta.url),
  /** cosmos-meta.json: the colour relations of the stars (versioned, shared with Living Cosmos v1). */
  assets: new URL('../../../assets/cosmos/', import.meta.url),
  /** Said in the Sources box and with ?debug=1: what the data are and where they come from. */
  provenance: 'local build (tmp/, not published): Gaia DR4 within 300 pc, parallax_over_error >= 5, at the statistical distance (Malhan & Bailer-Jones 2026), without the stars of doubtful distance, and the bright or near stars Gaia lacks (Hipparcos, GCNS, Kervella et al. 2016)',
});
/** The stars drawn one by one at most (as the probe: the rest of each cube as its summed light). */
export const BUDGET = 1_500_000;
/** COS-V2-12b: and at least, whatever the frame time (engine/star-budget.js): down to here the light of the view stays within 0.2 % (docs/cosmos-v2-light.md). */
export const BUDGET_MIN = 300_000;
/** Below this width (CSS px) the screen is narrow (a phone): the 300 pc tier is not offered there. */
export const NARROW_MAX_PX = 899;
