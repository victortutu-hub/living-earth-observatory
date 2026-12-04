// LOT 66 / 67: sources of the tour that the site does not use (yet): the local Moon patch (dev/tour/assets/moon/), the grey
// global Moon and the bundled Blue Marble of the Moon module. A registry
// of its own, in dev/ only: nothing in src/ imports it, so the site, its inspectors and its origin checks do not see it.
// The tour looks a source up in the production registry first; an id may not exist in both (tests/tour-lot66.test.js).
import { SOURCE_DEFINITIONS } from '../../src/config/source-registry.js';

export const DEV_MODULES = Object.freeze(['moon']);

export const DEV_SOURCES = Object.freeze({
  moonWacEmp643: Object.freeze({
    title: 'LRO WAC Empirically Normalized, 643 nm',
    provenance: 'observed',
    provenanceNote: 'Observed composite: the median of many LROC WAC images (2010-01-21 to 2013-01-31), normalized to incidence 30, emission 0 and phase 30 degrees. Not an image of one moment; the light in the scene is computed.',
    endpoint: 'Local asset dev/tour/assets/moon/schickard-albedo-<hash>.jpg, built by dev/tour/tools/build-moon-patch.mjs',
    product: 'WAC_EMP_643NM_E300S3150_304P, LRO-L-LROC-5-RDR-V1.0, v1.2',
    license: 'Public domain (data products available through NASA PDS interfaces; https://lroc.im-ldi.com/about/terms)',
    credit: 'NASA/GSFC/Arizona State University',
    citation: 'Boyd, A. K., Robinson, M. S., Sato, H. (2012), Lunar Reconnaissance Orbiter Wide Angle Camera Photometry: An Empirical Solution, LPSC 43, abstract 2795.',
    modules: Object.freeze(['moon']),
  }),
  moonSldem2015: Object.freeze({
    title: 'SLDEM2015 (LOLA + Kaguya Terrain Camera)',
    provenance: 'reconstructed',
    provenanceNote: 'Elevation model from LRO LOLA altimetry and SELENE (Kaguya) Terrain Camera stereo, 256 px/deg product (118 m north-south), typical vertical accuracy 3-4 m; resampled for the patch.',
    endpoint: 'Local asset dev/tour/assets/moon/schickard-relief-<hash>.bin, built by dev/tour/tools/build-moon-patch.mjs',
    product: 'SLDEM2015_256_60S_0S_240_360_FLOAT, LRO-L-LOLA-4-GDR-V1.0, V2.0',
    license: 'Public domain (PDS archive; USGS Astropedia: access "public domain", use "please cite authors")',
    credit: "NASA's LOLA Team and JAXA's SELENE/Kaguya Team",
    citation: 'Barker, M. K., Mazarico, E., Neumann, G. A., Zuber, M. T., Haruyama, J., Smith, D. E. (2016), A new lunar digital elevation model from the Lunar Orbiter Laser Altimeter and SELENE Terrain Camera, Icarus 273, 346-355.',
    modules: Object.freeze(['moon']),
  }),
  moonKitGrey: Object.freeze({
    title: 'CGI Moon Kit, grey (tone fitted to LRO WAC 643 nm)',
    provenance: 'interpretive',
    provenanceNote: 'The Moon outside the Schickard patch: the luminance of the Moon Kit colour map (made for appearance, not photometry) mapped to reflectance by a linear fit on the patch (r 0.98 there, residual about 3 %); relief from the Moon Kit normal map and LOLA 16 px/deg. Colour discarded.',
    endpoint: 'Local assets assets/moon/moon-lroc-color-4k-<hash>.jpg, assets/moon/moon-lola-normal-4k-<hash>.jpg and dev/tour/assets/moon/region-relief-<hash>.bin',
    product: 'NASA SVS CGI Moon Kit (ID 4720), LROC WAC colour map and LOLA LDEM',
    license: 'Public domain in the United States (NASA media guidelines: NASA is acknowledged as the source)',
    credit: "NASA's Scientific Visualization Studio",
    citation: "NASA's Scientific Visualization Studio, CGI Moon Kit, https://svs.gsfc.nasa.gov/4720",
    modules: Object.freeze(['moon']),
  }),
  earthBlueMarbleLocal: Object.freeze({
    title: 'NASA Blue Marble (local)',
    provenance: 'observed',
    provenanceNote: 'Observed composite (MODIS, cloud-free, not of the scene day): the bundled surface of Living Earth, on the Earth seen from the Moon.',
    endpoint: 'Local asset: BUNDLED_BLUE_MARBLE (src/earth/earth-textures.js)',
    product: 'NASA Earth Observatory Blue Marble',
    license: 'Public domain in the United States (NASA media guidelines: NASA is acknowledged as the source)',
    credit: 'NASA Earth Observatory',
    citation: 'NASA Earth Observatory, Blue Marble Next Generation',
    modules: Object.freeze(['moon']),
  }),
  // LOT 71: drawn by the tour in Living Himalaya (the site has its own routes, himalayaRoutes).
  everestRoutesOsm: Object.freeze({
    title: 'Routes and camps: OpenStreetMap',
    provenance: 'reported',
    provenanceNote: 'Two OSM route relations (17822898, 17675930; their ways follow Strava heatmap and 2bulu tracks, not surveys) and OSM camp nodes; published elevations. Reference list, approximate, typical spring-season positions; not for navigation.',
    endpoint: 'Local asset dev/tour/assets/everest/everest-routes-<hash>.json, built by dev/tour/tools/build-everest-routes.mjs',
    product: 'OpenStreetMap, extract of 2026-12-03 17:10 UTC (Overpass)',
    license: 'Open Database License (ODbL) 1.0, separate from the repository licence (dev/tour/assets/everest/LICENSE-ODbL.md)',
    credit: '© OpenStreetMap contributors (ODbL), openstreetmap.org/copyright',
    creditLine: 'Routes & camps: © OpenStreetMap contributors (ODbL), openstreetmap.org/copyright · Camp elevations: Alan Arnette (Everest FAQ), OpenStreetMap',
    citation: 'OpenStreetMap contributors (2026), relations 17822898 and 17675930, https://www.openstreetmap.org',
    modules: Object.freeze(['living-himalaya']),
  }),
});
/** LOT 71: the dev sources that a production module may cite in the tour. */
const DEV_FOR_PRODUCTION = Object.freeze({ 'living-himalaya': Object.freeze(['everestRoutesOsm']) });
export const extraSources = (module) => (Object.hasOwn(DEV_FOR_PRODUCTION, module) ? DEV_FOR_PRODUCTION[module] : []);

/** Production sources a dev module may cite (it uses the same local assets / the same computation). */
const DEV_PRODUCTION = Object.freeze({ moon: Object.freeze(['astronomy', 'earthCloudsStatic', 'earthNightLightsLocal', 'realSky']) });
/** Every source of a dev module (the frame state lists them). */
export const DEV_MODULE_SOURCES = Object.freeze(Object.fromEntries(DEV_MODULES.map((m) => [m, Object.freeze([...Object.keys(DEV_SOURCES).filter((id) => DEV_SOURCES[id].modules.includes(m)), ...DEV_PRODUCTION[m]])])));

/** A source the tour may cite: the production registry, then the dev one. */
export function tourSource(id) {
  if (Object.hasOwn(SOURCE_DEFINITIONS, id)) return SOURCE_DEFINITIONS[id];
  return Object.hasOwn(DEV_SOURCES, id) ? DEV_SOURCES[id] : null;
}

/** Why `module` may not cite `id` (null = it may). `declared`: the sources its observatory declares in production. */
export function sourceProblem(id, module, declared) {
  if (!tourSource(id)) return `source ${id} is not in the source registry (production or dev)`;
  const ok = DEV_MODULES.includes(module) ? DEV_MODULE_SOURCES[module].includes(id) : extraSources(module).includes(id) || (Object.hasOwn(SOURCE_DEFINITIONS, id) && declared.includes(id));
  return ok ? null : `source ${id} is not declared by ${module}`;
}
