// COS-V2-04: the checks of the probe tiles (tmp/cos-v2-03/), pure: no file is read here. tools/cosmos-tiles-build.mjs runs them
// after the build (on what it wrote) and with --check (on the files alone).
//   3a  no Gaia source_id twice in the tiles (every block, the near block and the leaves, 0-100 and 100-300 pc together);
//   3b  no star of the app that is not from Gaia (the 88 of the GCNS missing list, Hipparcos, Kervella) has a Gaia counterpart in
//       the tiles: by identifier (the lists the app uses: HIP -> Gaia DR3 -> DR4), and by place (samePlace: within 1 arcsec and
//       G within 1.5 mag), for the stars the lists do not link;
//   3c  the stars of the tiles within 100 pc that pass the app's criterion are the app's stars, one by one.

/** 3a: the source_ids (BigInt64Array, 0 = not from Gaia) found more than once, with how many times. */
export function duplicateIds(ids) {
  const seen = new Map();
  for (const id of ids) if (id !== 0n) seen.set(id, (seen.get(id) ?? 0) + 1);
  return [...seen].filter(([, n]) => n > 1).map(([id, n]) => ({ id: String(id), times: n }));
}

/**
 * The Gaia DR4 counterparts of HIP numbers, from the identifier lists of build-cosmos (hipparcos2_best_neighbour rows
 * { hip, source_id }; Kervella et al. 2022 { HIP, GaiaEDR3 } with dr3_neighbourhood rows { dr3_source_id, source_id }).
 * -> Map(HIP string -> Set of DR4 source_id strings).
 */
export function hipLinks({ bestNeighbour = [], kervella = [], neighbourhood = [] }) {
  const out = new Map(); const add = (hip, id) => { if (!hip || !id) return; const s = out.get(hip) ?? new Set(); s.add(id); out.set(hip, s); };
  for (const r of bestNeighbour) add(String(r.hip), r.source_id);
  const dr4 = new Map(); for (const r of neighbourhood) { const s = dr4.get(r.dr3_source_id) ?? new Set(); s.add(r.source_id); dr4.set(r.dr3_source_id, s); }
  for (const r of kervella) for (const id of dr4.get(r.GaiaEDR3) ?? []) add(String(r.HIP), id);
  return out;
}

/** 3b by identifier: the stars not from Gaia ({ key, hip }) whose HIP number leads to a source_id that is in the tiles. */
export function identifierCounterparts(extras, links, tileIds) {
  const found = [];
  for (const e of extras) for (const id of (e.hip ? links.get(String(e.hip)) : null) ?? []) if (tileIds.has(id)) found.push({ key: e.key, hip: e.hip, id });
  return found;
}

const RAD = Math.PI / 180;
/** Angular separation (arcsec) of two places { ra, dec } in degrees. */
export const separationArcsec = (a, b) => { const d = Math.abs(a.ra - b.ra); return Math.hypot(Math.min(d, 360 - d) * Math.cos(a.dec * RAD), a.dec - b.dec) * 3600; };
/** A Gaia DR4 place (epoch J2017.5, as build-cosmos) taken back to J2000 by its proper motion (mas/yr), if known. */
export const placeAt2000 = (s) => (s.pmra === null || s.pmra === undefined || s.pmdec === null || s.pmdec === undefined ? { ra: s.ra, dec: s.dec, moved: false }
  : { ra: s.ra - (17.5 * s.pmra) / 3.6e6 / Math.cos(s.dec * RAD), dec: s.dec - (17.5 * s.pmdec) / 3.6e6, moved: true });

/**
 * 3b by place (second net): the Gaia stars of the tiles within `arcsec` of a star not from Gaia (J2000 places; the Gaia star taken
 * back to J2000 by its proper motion when it has one). gaia: [{ id, ra, dec, pmra, pmdec, parallax, gMag }]. Reported, not removed.
 */
export function placeCounterparts(extras, gaia, arcsec) {
  const step = arcsec / 3600; const rows = new Map();
  for (const g of gaia) { const p = placeAt2000(g); const k = Math.floor(p.dec / step); const list = rows.get(k) ?? []; list.push({ g, p }); rows.set(k, list); }
  const found = [];
  for (const e of extras) {
    const k = Math.floor(e.dec / step);
    for (const kk of [k - 1, k, k + 1]) for (const { g, p } of rows.get(kk) ?? []) {
      const sep = separationArcsec(e, p);
      if (sep <= arcsec) found.push({ key: e.key, hip: e.hip ?? null, id: g.id, separationArcsec: sep, movedTo2000: p.moved, gaiaParallaxMas: g.parallax, extraParallaxMas: e.parallax, gMag: g.gMag ?? null, extraGMag: e.gMag ?? null });
    }
  }
  return found;
}

/**
 * 3b by place, the rule that drops (COS-V2-04): a Gaia star found by placeCounterparts is the same star as the one not from Gaia
 * when it is within `arcsec` and its G is within `maxDeltaG` of the star's G (from Hipparcos V, V-I); when that G is unknown, when
 * the Gaia star is brighter than `brightG`. Farther or much fainter neighbours (Sirius B, the other star of a wide pair) are kept.
 */
export const SAME_PLACE = Object.freeze({ arcsec: 1, maxDeltaG: 1.5, brightG: 7.5 });
export function samePlace(found, rule = SAME_PLACE) {
  return found.filter((f) => f.separationArcsec <= rule.arcsec && f.gMag !== null
    && (f.extraGMag === null ? f.gMag < rule.brightG : Math.abs(f.gMag - f.extraGMag) <= rule.maxDeltaG));
}

/** 3c, the Gaia part: the source_ids of the tiles that pass the criterion against those of the app (non-zero ids of cosmos-ids.bin). */
export function compareIds(tileIds, appIds) {
  const t = new Set(); for (const id of tileIds) if (id !== 0n) t.add(id);
  const a = new Set(); for (const id of appIds) if (id !== 0n) a.add(id);
  return { tiles: t.size, app: a.size, onlyInTiles: [...t].filter((id) => !a.has(id)).map(String), onlyInApp: [...a].filter((id) => !t.has(id)).map(String) };
}

/**
 * 3c, the stars not from Gaia: each star of the tiles ({ key, x, y, z }, pc) to the star of the app without a source_id at the
 * same place ({ i, x, y, z }), within tolPc; one to one.
 */
export function matchExtras(tileExtras, appExtras, tolPc) {
  const free = new Set(appExtras.map((_, k) => k)); const matched = []; const onlyInTiles = [];
  for (const e of tileExtras) {
    let best = -1; let bestD = Infinity;
    for (const k of free) { const a = appExtras[k]; const d = Math.hypot(a.x - e.x, a.y - e.y, a.z - e.z); if (d < bestD) { bestD = d; best = k; } }
    if (best >= 0 && bestD <= tolPc) { free.delete(best); matched.push({ key: e.key, app: appExtras[best].i, offsetPc: bestD }); } else onlyInTiles.push({ key: e.key, nearestPc: bestD });
  }
  return { matched, onlyInTiles, onlyInApp: [...free].map((k) => ({ i: appExtras[k].i, x: appExtras[k].x, y: appExtras[k].y, z: appExtras[k].z })) };
}
