// COS-04: what a star is called, and how it is found, pure (no DOM, no request). The names are those of cosmos-names.json;
// none is made up. The order: the IAU name, the host name of the archive for a star with planets (COS-04c), the traditional name (COS-04b: "Wolf 359"), the Bayer or Flamsteed designation (written
// out: "eps Eri" -> "Epsilon Eridani"), a catalogue number (HIP, GJ), another published name, "Gaia DR4 <source_id>". A star without any of them has no name.
// COS-06g: a star named only by CNS3 is called by its Gliese name ("Gliese 710"), its HD, HIP and Gaia numbers beside it.

const IAU = 'IAU Catalog of Star Names';
/** COS-06g: the Gliese names of CNS3 given to stars without another name (the supplement of cosmos-names.json). */
export const CNS = 'CNS3 -> HD -> HIP -> Gaia DR3 -> DR4';
/** Names of the IAU Catalog of Star Names that the data hold under another source (checked on the file of 2022-04-04). */
export const IAU_UNMARKED = Object.freeze(["Barnard's Star", 'Ran', 'Keid', 'Alsafi', 'Achird', 'Guniibuu', 'Tabit', 'Chara', 'Rana', 'Alula Australis']);

/** The names in use that carry the one who found or listed the star, as the data hold them; and a component of a star named by the IAU. */
const DISCOVERER = /^(?:Wolf|Ross|Lalande|Lacaille|Kruger|Stein|Luhman) \d+ ?[A-C]?$|^(?:van )?[A-Z][a-z]+'s Star(?: [A-C])?$/;
const COMPONENT = /^(?:Sirius|Fomalhaut) [A-C]$/;
export const isTraditional = (name) => DISCOVERER.test(name) || COMPONENT.test(name);

const GREEK = { alf: 'Alpha', bet: 'Beta', gam: 'Gamma', del: 'Delta', eps: 'Epsilon', zet: 'Zeta', eta: 'Eta', tet: 'Theta', iot: 'Iota', kap: 'Kappa', lam: 'Lambda', mu: 'Mu', nu: 'Nu', ksi: 'Xi', xi: 'Xi', omi: 'Omicron', pi: 'Pi', rho: 'Rho', sig: 'Sigma', tau: 'Tau', ups: 'Upsilon', phi: 'Phi', chi: 'Chi', psi: 'Psi', ome: 'Omega' };
const GENITIVE = Object.fromEntries(('And Andromedae,Ant Antliae,Aps Apodis,Aql Aquilae,Aqr Aquarii,Ara Arae,Ari Arietis,Aur Aurigae,Boo Bootis,CMa Canis Majoris,CMi Canis Minoris,CVn Canum Venaticorum,'
  + 'Cae Caeli,Cam Camelopardalis,Cap Capricorni,Car Carinae,Cas Cassiopeiae,Cen Centauri,Cep Cephei,Cet Ceti,Cha Chamaeleontis,Cir Circini,Cnc Cancri,Col Columbae,Com Comae Berenices,CrA Coronae Australis,'
  + 'CrB Coronae Borealis,Crt Crateris,Cru Crucis,Crv Corvi,Cyg Cygni,Del Delphini,Dor Doradus,Dra Draconis,Equ Equulei,Eri Eridani,For Fornacis,Gem Geminorum,Gru Gruis,Her Herculis,Hor Horologii,Hya Hydrae,'
  + 'Hyi Hydri,Ind Indi,LMi Leonis Minoris,Lac Lacertae,Leo Leonis,Lep Leporis,Lib Librae,Lup Lupi,Lyn Lyncis,Lyr Lyrae,Men Mensae,Mic Microscopii,Mon Monocerotis,Mus Muscae,Nor Normae,Oct Octantis,Oph Ophiuchi,'
  + 'Ori Orionis,Pav Pavonis,Peg Pegasi,Per Persei,Phe Phoenicis,Pic Pictoris,PsA Piscis Austrini,Psc Piscium,Pup Puppis,Pyx Pyxidis,Ret Reticuli,Scl Sculptoris,Sco Scorpii,Sct Scuti,Ser Serpentis,Sex Sextantis,'
  + 'Sge Sagittae,Sgr Sagittarii,Tau Tauri,Tel Telescopii,TrA Trianguli Australis,Tri Trianguli,Tuc Tucanae,UMa Ursae Majoris,UMi Ursae Minoris,Vel Velorum,Vir Virginis,Vol Volantis,Vul Vulpeculae').split(',').map((s) => [s.slice(0, 3), s.slice(4)]));
const DESIGNATION = new RegExp(`^(${Object.keys(GREEK).join('|')}|[a-z]|\\d+)\\.?(?:0(\\d))? (${Object.keys(GENITIVE).join('|')})(?: ([A-Z][a-z]?))?$`);

/** A Bayer or Flamsteed designation written out, or null: "ksi UMa Aa" -> "Xi Ursae Majoris Aa", "pi.03 Ori" -> "Pi³ Orionis". */
export function writtenDesignation(name) {
  const m = DESIGNATION.exec(name); if (!m) return null;
  const [, letter, index, con, component] = m;
  return { kind: /^\d/.test(letter) ? 'Flamsteed' : 'Bayer', text: `${GREEK[letter] ?? letter}${index ? '⁰¹²³⁴⁵⁶⁷⁸⁹'[index] : ''} ${GENITIVE[con]}${component ? ` ${component}` : ''}` };
}

const ARCHIVE = 'NASA Exoplanet Archive (host name)';
/** COS-04c: the host name that the NASA Exoplanet Archive uses for a star with planets: the published name its planets are called
 *  after; else the first name of a star whose names come from there only; else null. */
export function archiveHostName(entry) {
  if (!entry?.planets?.length) return null;
  const names = [entry.name, ...(entry.aliases || [])];
  return names.filter((n) => entry.planets.every((p) => p.name.startsWith(`${n} `))).sort((a, b) => b.length - a.length)[0] ?? (entry.nameSource === ARCHIVE ? entry.name : null);
}

const published = (entry) => [entry.name, ...(entry.aliases || []), ...(entry.hip ? [`HIP ${entry.hip}`] : [])];

/** The name to show, with what it is; null for a star without an entry. */
export function starTitle(entry) {
  if (!entry) return null;
  const names = published(entry).filter(Boolean);
  if (entry.nameSource === IAU) return { text: entry.name, raw: entry.name, kind: 'IAU' };
  if (entry.nameSource === CNS) return { text: entry.name, raw: entry.name, kind: 'GJ' }; // COS-06g: "Gliese 710", not its HIP number
  const unmarked = names.find((n) => IAU_UNMARKED.includes(n)); if (unmarked) return { text: unmarked, raw: unmarked, kind: 'IAU' };
  // A host of planets is called as in the archive ("GJ 436", not "Ross 905"), unless its first name in the Gaia list of the nearest
  // stars is itself a traditional one ("Lalande 21185").
  const host = isTraditional(entry.name) ? null : archiveHostName(entry);
  if (host) { const d = writtenDesignation(host); return { text: d?.text ?? host, raw: host, kind: 'host' }; }
  const traditional = names.find(isTraditional); if (traditional) return { text: traditional, raw: traditional, kind: 'traditional' };
  for (const kind of ['Bayer', 'Flamsteed']) for (const n of names) { const d = writtenDesignation(n); if (d?.kind === kind) return { text: d.text, raw: n, kind }; }
  for (const [kind, form] of [['HIP', /^HIP \d/], ['GJ', /^(GJ|Gl|Gliese) \d/]]) { const n = names.find((x) => form.test(x)); if (n) return { text: n, raw: n, kind }; }
  if (names.length) return { text: names[0], raw: names[0], kind: 'published' };
  return entry.gaiaDr4 ? { text: `Gaia DR4 ${entry.gaiaDr4}`, raw: null, kind: 'Gaia' } : null;
}

/** Small letters and figures only: "Barnard's Star" and "barnard s star" are the same. */
export const plain = (text) => String(text).replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (c) => `0${'⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c)}`).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9+]+/g, ' ').trim();

/** The other published names, once each. */
export function otherNames(entry, title) {
  if (!entry) return [];
  const seen = new Set([plain(title.text), plain(title.text).replace(/( s)? star$/, '')]); const out = [];
  for (const n of published(entry)) { const text = writtenDesignation(n)?.text ?? n; const key = plain(text).replace(/( s)? star$/, ''); if (n === title.raw || seen.has(key) || seen.has(plain(text))) continue; seen.add(key); out.push(text); }
  return out;
}

/** Finds by every published name, the written designation, HIP and the Gaia DR4 identifier. Nearest to the words first. */
export function createStarSearch(entries) {
  const keys = entries.flatMap((entry) => {
    const texts = published(entry).flatMap((n) => [n, writtenDesignation(n)?.text]).filter(Boolean);
    if (entry.gaiaDr4) texts.push(`Gaia DR4 ${entry.gaiaDr4}`, entry.gaiaDr4);
    return [...new Map(texts.map((t) => [plain(t), t]))].map(([key, text]) => ({ entry, text, key, tight: key.replace(/ /g, '') }));
  });
  return (query, most = 8) => {
    const q = plain(query); if (!q) return [];
    const tight = q.replace(/ /g, ''); const best = new Map();
    for (const k of keys) {
      const rank = k.key === q || k.tight === tight ? 0 : k.key.startsWith(q) ? 1 : k.key.includes(` ${q}`) ? 2 : k.tight.startsWith(tight) ? 3 : 9;
      if (rank === 9) continue;
      const old = best.get(k.entry);
      if (!old || rank < old.rank || (rank === old.rank && k.key < old.key)) best.set(k.entry, { rank, key: k.key, text: k.text });
    }
    return [...best].map(([entry, m]) => ({ i: entry.i, title: starTitle(entry).text, matched: m.text, rank: m.rank, key: m.key }))
      .sort((a, b) => a.rank - b.rank || (a.key < b.key ? -1 : a.key > b.key ? 1 : a.i - b.i)).slice(0, most);
  };
}
