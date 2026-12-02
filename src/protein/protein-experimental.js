// LOT 53: experimental context of the AlphaFold model (pure functions, tested in tests/protein-lot53.test.js).
// Source: PDBe graph-api uniprot/unipdb = for every PDB entry, its best chain with the UniProt residues observed ("Y")
// or not ("N") in the deposited coordinates, its experiment, resolution, title, PDBe ranking score and the sequence
// differences (mutations). A residue is "observed" when it is modelled in at least one deposited structure; the mapped
// sequence range of an entry (best_structures unp_start-unp_end, or an "observed: N" segment) never counts.
// Provenance: observed (deposited experimental structures). The AlphaFold model stays a prediction.

export const EXPERIMENTAL_PROVENANCE_TEXT = 'Observed = modelled in the deposited coordinates of at least one PDB entry (PDBe, best chain per entry); the mapped sequence range of an entry is not counted. Experimental structures are observed data; the AlphaFold model is a prediction.';

// The PDB strip: a violet ramp (never the blue / cyan / yellow / orange of the pLDDT palette, so "50+" cannot be read
// as "Confident"); 5 steps of the number of entries observing a residue.
export const DEPTH_STEPS = Object.freeze([
  Object.freeze({ min: 0, color: '#2a2430', label: 'none' }),
  Object.freeze({ min: 1, color: '#4b2d6f', label: '1–2' }),
  Object.freeze({ min: 3, color: '#6f40ad', label: '3–9' }),
  Object.freeze({ min: 10, color: '#9b72e0', label: '10–49' }),
  Object.freeze({ min: 50, color: '#dccbff', label: '50+' }),
]);
export const depthColor = (count) => [...DEPTH_STEPS].reverse().find((step) => count >= step.min).color;

const METHOD_SHORT = Object.freeze({ 'X-ray diffraction': 'X-ray', 'Electron Microscopy': 'cryo-EM', 'Solution NMR': 'NMR', 'Solid-state NMR': 'solid-state NMR', 'Neutron Diffraction': 'neutron', 'Electron crystallography': 'electron crystallography' });
export const methodLabel = (experiment) => METHOD_SHORT[experiment] || experiment || 'other';

const AMINO = Object.freeze({ ALA: 'A', ARG: 'R', ASN: 'N', ASP: 'D', CYS: 'C', GLN: 'Q', GLU: 'E', GLY: 'G', HIS: 'H', ILE: 'I', LEU: 'L', LYS: 'K', MET: 'M', PHE: 'F', PRO: 'P', SER: 'S', THR: 'T', TRP: 'W', TYR: 'Y', VAL: 'V', SEC: 'U', PYL: 'O' });
/** A sequence difference in the short notation: TYR 107 -> HIS = "Y107H" (unknown residue codes kept as they are). */
export function shortVariant(fromCode, position, toCode) {
  const one = (code) => AMINO[String(code || '').toUpperCase()] || String(code || '?');
  return `${one(fromCode)}${position}${one(toCode)}`;
}

/** The sequence variants of an entry (natural variants and engineered mutations; not tags, conflicts or Met1). */
export function entryVariants(entry) {
  return (entry?.residues || []).filter((r) => r.mutation && /variant|engineered/i.test(r.mutationType || '')).map((r) => shortVariant(r.startCode, r.startIndex, r.pdbCode));
}

/** "1 entry", "2 entries". */
export const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

/**
 * unipdb answer -> { entries, methods, depth (Uint16Array, 1-based residues), longestChain, observedCount,
 *   observedSegments, missingSegments, best, top } for a model of n residues.
 * best = the highest PDBe ranking score without a sequence variant (else the top entry); top = the highest ranking.
 */
export function summarizeUnipdb(json, accession, n) {
  const entries = json?.[accession]?.data;
  if (!Array.isArray(entries)) throw new Error('PDBe unipdb answer without entries for this accession.');
  const depth = new Uint16Array(n + 1); const longestChain = new Uint16Array(n + 1); const methods = {};
  for (const entry of entries) {
    const method = methodLabel(entry.additionalData?.experiment); methods[method] = (methods[method] || 0) + 1;
    const observed = (entry.residues || []).filter((r) => !r.mutation && r.indexType === 'UNIPROT' && r.observed === 'Y');
    const chain = observed.reduce((sum, r) => sum + (r.endIndex - r.startIndex + 1), 0);
    for (const r of observed) for (let k = Math.max(1, r.startIndex); k <= Math.min(n, r.endIndex); k++) { depth[k] += 1; longestChain[k] = Math.max(longestChain[k], chain); }
  }
  const segments = (wanted) => {
    const out = []; let start = null;
    for (let k = 1; k <= n + 1; k++) { const on = k <= n && (depth[k] > 0) === wanted; if (on && start === null) start = k; if (!on && start !== null) { out.push([start, k - 1]); start = null; } }
    return out;
  };
  const ranked = [...entries].sort((a, b) => (b.additionalData?.rankingScore || 0) - (a.additionalData?.rankingScore || 0));
  const describe = (entry) => entry && {
    pdb: String(entry.accession || entry.name).toLowerCase(),
    method: methodLabel(entry.additionalData?.experiment),
    resolution: Number(entry.additionalData?.resolution) > 0 ? Number(entry.additionalData.resolution) : null,
    title: entry.additionalData?.title || '',
    observed: (entry.residues || []).filter((r) => !r.mutation && r.observed === 'Y').map((r) => [r.startIndex, r.endIndex]),
    variants: entryVariants(entry),
  };
  const top = describe(ranked[0]);
  const best = describe(ranked.find((entry) => entryVariants(entry).length === 0) || ranked[0]);
  return {
    entries: entries.length, methods, depth, longestChain,
    observedCount: [...depth.slice(1)].filter((c) => c > 0).length,
    observedSegments: segments(true), missingSegments: segments(false), best, top,
  };
}

const BANDS = Object.freeze([['very high', 90], ['confident', 70], ['low', 50], ['very low', -Infinity]]);
/** Per pLDDT band: { label, total, observed, median, max } of the number of entries over its observed residues. */
export function plddtObservation(atoms, depth) {
  return BANDS.map(([label, min], k) => {
    const upper = k ? BANDS[k - 1][1] : Infinity;
    const residues = atoms.filter((a) => a.plddt >= min && a.plddt < upper).map((a) => a.residue);
    const counts = residues.map((r) => depth[r] || 0).filter((c) => c > 0).sort((a, b) => a - b);
    const median = counts.length ? (counts.length % 2 ? counts[(counts.length - 1) / 2] : Math.round((counts[counts.length / 2 - 1] + counts[counts.length / 2]) / 2)) : null;
    return { label, total: residues.length, observed: counts.length, median, max: counts.length ? counts.at(-1) : null };
  }).filter((band) => band.total > 0);
}

/** "very low pLDDT: 104 of 117 observed · median 8 entries (max 44)". */
export function plddtObservationText(band) {
  if (!band.observed) return `${band.label} pLDDT: 0 of ${band.total} observed`;
  return `${band.label} pLDDT: ${band.observed} of ${band.total} observed · median ${plural(band.median, 'entry', 'entries')} (max ${band.max})`;
}

const range = ([a, b]) => (a === b ? `${a}` : `${a}–${b}`);
/** The lines of the context section (texts only; the strips are drawn by the view). */
export function contextLines(summary, n, { year = null } = {}) {
  const methods = Object.entries(summary.methods).sort((a, b) => b[1] - a[1]).map(([m, c]) => `${m} ${c}`).join(' · ');
  const b = summary.best;
  const differs = summary.top && summary.top.pdb !== b.pdb;
  return {
    entries: `${plural(summary.entries, 'PDB entry', 'PDB entries')} · ${methods}`,
    observed: summary.missingSegments.length
      ? `Residues observed in at least one structure: ${summary.observedCount} of ${n}; never observed: ${summary.missingSegments.map(range).join(', ')}.`
      : `Every residue (${n}) is observed in at least one structure.`,
    bestLabel: `${differs ? 'Best without variants' : 'Best'}: ${b.pdb.toUpperCase()}`,
    bestMeta: ` · ${b.method}${b.resolution ? ` ${b.resolution} Å` : ''}${year ? ` · ${year}` : ''} · residues ${b.observed.map(range).join(', ') || 'none observed'} — ${b.title}`,
    topNote: differs ? `PDBe's top-ranked entry ${summary.top.pdb.toUpperCase()} carries the ${summary.top.variants.length === 1 ? 'variant' : 'variants'} ${summary.top.variants.join(', ')}, so it is not shown as the protein's structure.` : null,
  };
}

/** The release year of a PDBe entry summary answer, or null. */
export function releaseYear(json, pdb) {
  const date = json?.[pdb]?.[0]?.release_date;
  return /^\d{8}$/.test(String(date || '')) ? String(date).slice(0, 4) : null;
}
