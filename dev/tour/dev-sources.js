// LOT 66: sources of the tour that the site does not use (yet): the local Moon patch (dev/tour/assets/moon/). A registry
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
});

/** A source the tour may cite: the production registry, then the dev one. */
export function tourSource(id) {
  if (Object.hasOwn(SOURCE_DEFINITIONS, id)) return SOURCE_DEFINITIONS[id];
  return Object.hasOwn(DEV_SOURCES, id) ? DEV_SOURCES[id] : null;
}

/** Why `module` may not cite `id` (null = it may). `declared`: the sources its observatory declares in production. */
export function sourceProblem(id, module, declared) {
  if (!tourSource(id)) return `source ${id} is not in the source registry (production or dev)`;
  const ok = Object.hasOwn(SOURCE_DEFINITIONS, id) && !DEV_MODULES.includes(module) ? declared.includes(id) : Boolean(DEV_SOURCES[id]?.modules.includes(module) || (DEV_MODULES.includes(module) && id === 'astronomy'));
  return ok ? null : `source ${id} is not declared by ${module}`;
}
