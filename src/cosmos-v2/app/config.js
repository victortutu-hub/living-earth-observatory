// COS-V2-10: where the v2 app reads its data.
// Locally: the builds in tmp/ (not versioned, not published), served by any static server of the repository root (tools/dev-server.mjs: it answers HTTP ranges with 206, which the level
// format needs). COS-V2-24: on the public site: one folder. THE ONE PLACE to change is PUBLISHED; the launch package (tools/cosmos-v2/launch-files.mjs) writes it there, the repository keeps null.
const PUBLISHED = 'assets/cosmos-v2/';
/** name: the folder in PUBLISHED (null: not published); local: where the build stands here, from the root. */
const at = (name, local) => (PUBLISHED === null ? new URL(`../../../${local}`, import.meta.url) : name && new URL(`../../../${PUBLISHED}${name}/`, import.meta.url));
export const DATA = Object.freeze({
  /**
   * COS-V2-15: what the page reads: files under names that hold the hash of their content and files.json, the list of them (data-files.js), written by
   * tools/cosmos-v2/pack-loading.mjs from the builds below. The folders below only say what a file was called there; the page reads this one.
   */
  files: at('stars', 'tmp/cos-v2-15/data/'),
  /** The tiers: the level format of tools/cosmos-tiles-build.mjs --format levels (Gaia DR4 within 300 pc, dust format /4). */
  levels: at('stars', 'tmp/cos-v2-06/'),
  /** The dust grid of the camera line (tools/cosmos_dust/grid.py, Edenhofer et al. 2024). */
  dustGrid: at('stars', 'tmp/cos-v2-09/grid/'),
  /** COS-V2-11: the background of the sky (tools/cosmos-flux-map.mjs + tools/cosmos-v2/build-background.mjs: Gaia DR4 fluxes per cell). */
  background: at(null, 'tmp/cos-v2-13/background/'),
  /** COS-V2-12: the sums of flux of the cubes (tools/cosmos-v2/build-flux-light.mjs). */
  fluxLight: at('stars', 'tmp/cos-v2-12/flux-light/'),
  /** COS-V2-13: the published values of every star (tools/cosmos-v2/build-star-raw.mjs), read one record at a time. */
  starRaw: at('stars', 'tmp/cos-v2-13/star-raw/'),
  /** COS-V2-13: the measured spectra (tools/cosmos-v2/fetch-spectra.mjs + calibrate-spectra.py), read one record at a time. */
  spectra: at('stars', 'tmp/cos-v2-13/spectra-app/'),
  /** COS-V2-14: the spectra Hubble measured of very bright stars Gaia has none of (CALSPEC; tools/cosmos-v2/build-calspec.py). */
  calspec: at('stars', 'tmp/cos-v2-14/calspec-app/'),
  /** COS-V2-14: the Gaia DR4 numbers of all the stars, in order (tools/cosmos-v2/build-gaia-index.py): to find a star by its number. */
  gaiaIndex: at('stars', 'tmp/cos-v2-14/gaia-index/'),
  /** COS-V2-16: the constellations (tools/cosmos-v2/match-constellations.mjs, build-constellations.mjs), read when they are first opened or a star is first searched. */
  constellations: at('constellations', 'tmp/cos-v2-16/data/'),
  /** COS-V2-17: the diagram of colour and brightness (tools/cosmos-v2/build-diagram.mjs), read when it is first opened. */
  diagram: at('diagram', 'tmp/cos-v2-17/data/'),
  /** COS-V2-19: the sky from another star and the stars with planets (tools/cosmos-v2/build-sky.mjs), read when one of the two is first opened. */
  sky: at('sky', 'tmp/cos-v2-19/data/'),
  /** COS-V2-20: the names of the stars (tools/cosmos-v2/build-names.mjs), read at the first search, link to a star or journey that names stars. */
  names: at('names', 'tmp/cos-v2-20/data/'),
  /** cosmos-meta.json: the colour relations of the stars (versioned, shared with Living Cosmos v1). */
  assets: at('stars', 'assets/cosmos/'),
  /** Said in the Sources box and with ?debug=1: what the data are and where they come from. */
  provenance: `${PUBLISHED === null ? 'local build (tmp/, not published): ' : ''}Gaia DR4 within 300 pc, parallax_over_error >= 5, at the statistical distance (Malhan & Bailer-Jones 2026), without the stars of doubtful distance, and the bright or near stars Gaia lacks (Hipparcos, GCNS, Kervella et al. 2016)`,
  /** COS-V2-24: the attributions and licences of the data, in full. */
  notice: PUBLISHED === null ? new URL('../../../NOTICE.md', import.meta.url) : new URL(`../../../${PUBLISHED}NOTICE.txt`, import.meta.url),
});
/** The stars drawn one by one at most (as the probe: the rest of each cube as its summed light). */
export const BUDGET = 1_500_000;
/** COS-V2-12b: and at least, whatever the frame time (engine/star-budget.js): down to here the light of the view stays within 0.2 % (docs/cosmos-v2-light.md). */
export const BUDGET_MIN = 300_000;
/** Below this width (CSS px) the screen is narrow (a phone): the 300 pc tier is not offered there. */
export const NARROW_MAX_PX = 899;
