// COS-V2-13: brings what the panel of a star needs, when a star is chosen and not before: the published values of the star (one record,
// by a range of bytes), its velocity and Gaia temperature (one record, within 100 pc), its measured spectrum (one record, for the stars that
// have one) and, once, the names and planets of v1. Through the shared request runtime. NOT DEPLOYED.
import { RAW_BYTES, STAR_RAW_FORMAT, STAR_V1_FORMAT, V1_BYTES, readRaw, readV1 } from '../engine/star-raw.js';
import { SPECTRA_FORMAT, readSpectrum } from '../engine/spectrum.js';
import { plain } from '../../cosmos/cosmos-names.js';
import { starModel } from './star-bands.js';

/** get(key, url, responseType, fetchOptions) -> data (engine/session.js getter); urls: { assets, starRaw, spectra }; levelsBuiltAt: of the level set drawn. */
export function createStarSource({ get, urls, levelsBuiltAt, nonGaiaAt, incompleteOf, today = () => new Date() }) {
  let base = null; let spectra = null;
  /** The files read once: the index of the raw values, the names, the relations of the colours. */
  const ready = () => {
    base ??= (async () => {
      const [rawMeta, names, meta] = await Promise.all([get('star-raw-json', new URL('star-raw.json', urls.starRaw), 'json'), get('names', new URL('cosmos-names.json', urls.assets), 'json'), get('meta-panel', new URL('cosmos-meta.json', urls.assets), 'json')]);
      if (rawMeta.format !== STAR_RAW_FORMAT || rawMeta.v1.format !== STAR_V1_FORMAT) throw new Error(`star values: format ${rawMeta.format}, expected ${STAR_RAW_FORMAT}`);
      if (rawMeta.levelsBuiltAt !== levelsBuiltAt) throw new Error(`star values: made for the level set of ${rawMeta.levelsBuiltAt}, this one is of ${levelsBuiltAt}`);
      const entries = new Map([...names.entries, ...names.supplement.entries].map((e) => [e.i, e])); const t = meta.temperature;
      return { rawMeta, entries, kOf: new Map(rawMeta.named), relations: { bpRp: t.relation, bV: t.relationBV, citation: t.relation.citation } };
    })();
    base.catch(() => { base = null; }); return base; // a failed read is tried again at the next star
  };
  const spectraMeta = () => { spectra ??= get('spectra-json', new URL('spectra.json', urls.spectra), 'json').then((m) => { if (m.format !== SPECTRA_FORMAT) throw new Error(`spectra: format ${m.format}`); return m; }); spectra.catch(() => { spectra = null; }); return spectra; };
  async function record(key, url, at, bytes) {
    const buf = await get(`${key}:${at}`, url, 'arrayBuffer', { headers: { Range: `bytes=${at}-${at + bytes - 1}` }, cache: 'no-store' });
    if (buf.byteLength !== bytes) throw new Error(`${key}: ${buf.byteLength} bytes instead of ${bytes} (the server must answer ranges)`); return buf;
  }
  async function spectrumOf(sourceId, inGaia, v1Index) {
    if (!inGaia) return { spectrum: null, meta: null, why: 'this star is not in Gaia DR4 (too bright, or not separated from its companion)' };
    let meta; try { meta = await spectraMeta(); } catch (e) { return { spectrum: null, meta: null, why: `the measured spectra could not be read (${e.message})` }; }
    const n = sourceId === null ? undefined : meta.stars[sourceId];
    if (n === undefined) return { spectrum: null, meta, why: v1Index !== null && meta.asked?.includes(sourceId) ? (meta.notInArchive?.includes(sourceId) ? 'Gaia DR4 publishes none for it' : 'it has not been downloaded for this page yet') : 'this page holds the spectra of stars with a name or planets only' };
    return { spectrum: readSpectrum(await record('spectrum', new URL(meta.file, urls.spectra), n * meta.recordBytes, meta.recordBytes), meta.nm.count), meta, why: null };
  }
  return {
    ready,
    /** The model of the panel (star-bands.js) of star k; facts: engine/select.js starFacts; sourceId: a promise or a string or null. */
    async model(k, facts, sourceId) {
      const { rawMeta, entries, relations } = await ready(); const raw = readRaw(await record('star-raw', new URL(rawMeta.file, urls.starRaw), k * RAW_BYTES, RAW_BYTES)); const id = raw.origin < 3 ? await sourceId : null;
      const entry = raw.v1 === null ? null : entries.get(raw.v1) ?? null; const nonGaia = nonGaiaAt(k);
      const [v1, s] = await Promise.all([raw.v1 === null ? null : record('star-v1', new URL(rawMeta.v1.file, urls.starRaw), raw.v1 * V1_BYTES, V1_BYTES).then((b) => readV1(b)), spectrumOf(id, raw.origin < 3, raw.v1)]);
      return starModel({ facts, raw, rawMeta, sourceId: id, entry, nonGaia, v1, spectrum: s.spectrum, spectraMeta: s.meta, missingSpectrum: s.why, relations, encounters: rawMeta.v1.encounters, escape: rawMeta.v1.escape, incomplete: incompleteOf(nonGaia), today: today() });
    },
    /** A star by its name, its HIP number ("HIP 32349") or its Gaia DR4 number: its number k in the level set, or null. */
    async find(text) {
      const { entries, kOf } = await ready(); const q = plain(text).replace(/^gaia dr4 /, ''); if (!q) return null;
      for (const e of entries.values()) if ([e.name, ...(e.aliases ?? []), ...(e.hip ? [`HIP ${e.hip}`] : []), ...(e.gaiaDr4 ? [e.gaiaDr4] : [])].some((n) => plain(n) === q)) return kOf.get(e.i) ?? null;
      return null;
    },
    /** The place of star k (pc, galactic axes) from its published values. */
    async placeOf(k, matrix) { const { rawMeta } = await ready(); const r = readRaw(await record('star-raw', new URL(rawMeta.file, urls.starRaw), k * RAW_BYTES, RAW_BYTES)); const a = (r.ra * Math.PI) / 180; const d = (r.dec * Math.PI) / 180; const u = [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)]; return matrix.map((row) => (1000 / r.parallax) * (row[0] * u[0] + row[1] * u[1] + row[2] * u[2])); },
  };
}
