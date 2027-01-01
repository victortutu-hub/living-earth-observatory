// COS-V2-13: brings what the panel of a star needs, when a star is chosen and not before: the published values of the star (one record,
// by a range of bytes), its velocity and Gaia temperature (one record, within 100 pc), its measured spectrum (one record, for the stars that
// have one) and, once, the names and planets of v1. Through the shared request runtime. NOT DEPLOYED.
import { RAW_BYTES, STAR_RAW_FORMAT, STAR_V1_FORMAT, V1_BYTES, distanceOf, readRaw, readV1 } from '../engine/star-raw.js';
import { SPECTRA_FORMAT, readSpectrum } from '../engine/spectrum.js';
import { createNameSearch, theOne, titleOf } from './names.js';
import { encounterOf, starModel } from './star-bands.js';

export const GAIA_INDEX_FORMAT = 'luminomorphism.cosmos-v2-gaia-index/1';
/** COS-V2-14: the Gaia DR4 number in a text ("Gaia DR4 5853498713190525696", or the number alone), or null. */
export function gaiaNumberOf(text) { const m = /^\s*(?:gaia\s*(?:dr4)?\s*)?(\d{8,19})\s*$/i.exec(text ?? ''); return m && BigInt(m[1]) > 0n ? BigInt(m[1]).toString() : null; }

/** get(key, url, responseType, fetchOptions) -> data (engine/session.js getter); urls: { assets, starRaw, spectra, calspec, gaiaIndex }; levelsBuiltAt: of the level set drawn. COS-V2-16: matrix: ICRS -> galactic;
 *  nameOfStar(k): the entry of a star of a constellation that the names of v1 (100 pc) do not have, when the constellations have been read, or null.
 *  COS-V2-20: namesOf(): a promise of the names of all the stars that have one (tools/cosmos-v2/build-names.mjs), read at the first search or name asked for.
 *  COS-V2-17: bVAt(k): the B-V of Hipparcos of a star of Gaia whose BP-RP is not used (index.colourBV), or null.
 *  COS-V2-16b: comparedOf(k): a promise of what the other catalogue gives where Gaia and Hipparcos disagree, or null; asked only for a star as bright as those of the constellations. */
const COMPARED_G = 6.7; // the faintest star of a constellation: G 6.61
export function createStarSource({ get, urls, levelsBuiltAt, nonGaiaAt, namesOf = async () => [], bVAt = () => null, incompleteOf, today = () => new Date(), matrix = null, nameOfStar = () => null, comparedOf = async () => null }) {
  let base = null; const metas = new Map();
  /** The files read once: the index of the raw values, the names, the relations of the colours. */
  const ready = () => {
    base ??= (async () => {
      const [rawMeta, names, meta] = await Promise.all([get('star-raw-json', new URL('star-raw.json', urls.starRaw), 'json'), get('names', new URL('cosmos-names.json', urls.assets), 'json'), get('meta-panel', new URL('cosmos-meta.json', urls.assets), 'json')]);
      if (rawMeta.format !== STAR_RAW_FORMAT || rawMeta.v1.format !== STAR_V1_FORMAT) throw new Error(`star values: format ${rawMeta.format}, expected ${STAR_RAW_FORMAT}`);
      if (rawMeta.levelsBuiltAt !== levelsBuiltAt) throw new Error(`star values: made for the level set of ${rawMeta.levelsBuiltAt}, this one is of ${levelsBuiltAt}`);
      const entries = new Map([...names.entries, ...names.supplement.entries].map((e) => [e.i, e])); const t = meta.temperature;
      return { rawMeta, entries, kOf: new Map(rawMeta.named), relations: { bpRp: t.relation, bV: t.relationBV, citation: t.relation.citation }, sun: meta.sun ?? null };
    })();
    base.catch(() => { base = null; }); return base; // a failed read is tried again at the next star
  };
  /** The list of the measured spectra ('spectra': Gaia; 'calspec': Hubble), read once; a spectrum itself is read alone, by its range of bytes. */
  const metaOf = (name) => { if (!metas.has(name)) { const p = get(`${name}-json`, new URL(`${name}.json`, urls[name]), 'json').then((m) => { if (m.format !== SPECTRA_FORMAT) throw new Error(`${name}: format ${m.format}`); return m; }); p.catch(() => { metas.delete(name); }); metas.set(name, p); } return metas.get(name); };
  async function record(key, url, at, bytes) {
    const buf = await get(`${key}:${at}`, url, 'arrayBuffer', { headers: { Range: `bytes=${at}-${at + bytes - 1}` }, cache: 'no-store' });
    if (buf.byteLength !== bytes) throw new Error(`${key}: ${buf.byteLength} bytes instead of ${bytes} (the server must answer ranges)`); return buf;
  }
  const readOne = async (name, meta, n) => readSpectrum(await record(name === 'spectra' ? 'spectrum' : name, new URL(meta.file, urls[name]), n * meta.recordBytes, meta.recordBytes), meta.nm.count);
  /** COS-V2-14: Gaia's spectrum; else, for the few very bright stars that have one, the spectrum of Hubble (CALSPEC); else why there is none. */
  async function spectrumOf(sourceId, inGaia, v1Index) {
    const gaia = await gaiaSpectrumOf(sourceId, inGaia, v1Index); if (gaia.spectrum || v1Index === null || !urls.calspec) return gaia;
    let meta; try { meta = await metaOf('calspec'); } catch (e) { return { ...gaia, why: `${gaia.why}; the list of the spectra of Hubble could not be read (${e.message})` }; }
    const n = meta.stars[v1Index]; return n === undefined ? gaia : { spectrum: await readOne('calspec', meta, n), meta, why: null };
  }
  async function gaiaSpectrumOf(sourceId, inGaia, v1Index) {
    if (!inGaia) return { spectrum: null, meta: null, why: 'this star is not in Gaia DR4 (too bright, or not separated from its companion)' };
    let meta; try { meta = await metaOf('spectra'); } catch (e) { return { spectrum: null, meta: null, why: `the measured spectra could not be read (${e.message})` }; }
    const n = sourceId === null ? undefined : meta.stars[sourceId];
    if (n === undefined) return { spectrum: null, meta, why: v1Index !== null && meta.asked?.includes(sourceId) ? (meta.notInArchive?.includes(sourceId) ? 'Gaia DR4 publishes none for it' : 'it has not been downloaded for this page yet') : 'this page holds the spectra of stars with a name or planets only' };
    return { spectrum: await readOne('spectra', meta, n), meta, why: null };
  }
  // ---- COS-V2-14: the search. By name: names.js, over the names and synonyms of the one list; by Gaia DR4 number: any star of the data.
  let gaiaTop = null; let list = null;
  let listNow = null; const names = () => { list ??= namesOf().then((rows) => { listNow = { search: createNameSearch(rows), byK: new Map(rows.filter((r) => r.k !== null).map((r) => [r.k, r])), rows }; return listNow; }); list.catch(() => { list = null; }); return list; };
  const topOf = () => { gaiaTop ??= (async () => { const meta = await get('gaia-index-json', new URL('gaia-index.json', urls.gaiaIndex), 'json'); if (meta.format !== GAIA_INDEX_FORMAT) throw new Error(`the list of the Gaia numbers: format ${meta.format}`); if (meta.levelsBuiltAt !== levelsBuiltAt) throw new Error('the list of the Gaia numbers was made for other data'); return { meta, top: new BigUint64Array(await get('gaia-index-top', new URL(meta.top, urls.gaiaIndex), 'arrayBuffer')) }; })(); gaiaTop.catch(() => { gaiaTop = null; }); return gaiaTop; };
  /** The star of a Gaia DR4 number (its k), or null: one small list read once, then one range of the large one. */
  async function kOfGaia(number) {
    const id = BigInt(number); const { meta, top } = await topOf(); let a = 0; let b = top.length; while (a < b) { const m = (a + b) >> 1; if (top[m] <= id) a = m + 1; else b = m; } if (a === 0) return null;
    const first = (a - 1) * meta.every; const n = Math.min(meta.every, meta.count - first); const v = new DataView(await record('gaia-index', new URL(meta.file, urls.gaiaIndex), first * meta.recordBytes, n * meta.recordBytes));
    let lo = 0; let hi = n - 1; while (lo <= hi) { const m = (lo + hi) >> 1; const x = v.getBigUint64(m * meta.recordBytes, true); if (x === id) return v.getUint32(m * meta.recordBytes + 8, true); if (x < id) lo = m + 1; else hi = m - 1; } return null;
  }
  /** COS-V2-18: a number of the list from removedFrom on is a star taken out of the depth (its place in removed.bin); -1: it is in the depth. */
  const removedPlace = async (n) => { const { meta } = await topOf(); return n >= meta.removedFrom ? n - meta.removedFrom : -1; };
  /** The input of the panel for star n of removed.bin: what was measured, and why it has no distance. */
  async function doubtful(n, number) {
    const { rawMeta, relations } = await ready(); const raw = readRaw(await record('star-removed', new URL(rawMeta.removed.file, urls.starRaw), n * RAW_BYTES, RAW_BYTES)); const why = 'Not worked out: it depends on the distance.';
    return starModel({ doubtful: true, facts: { position: [0, 0, 0], distPc: 0, magnitudeKnown: raw.g !== null, dust: null }, raw, rawMeta, sourceId: number, entry: null, nonGaia: null, v1: null, spectrum: null, spectraMeta: null, missingSpectrum: 'this page holds the spectra of stars with a name or planets only', relations, encounters: [], escape: null, incomplete: null, today: today(), matrix, companion: null, sun: null,
      away: { lightNotes: [], otherDistances: [], radial: null, dustWhy: why, planetsWhy: 'This page has planets only for its own stars within 100 pc, and this star is not one of them.', raw: { a_g: { source: `not computed; ${why}` } }, sources: [] } });
  }
  return {
    ready, doubtful,
    /** COS-V2-19: the name of star k as the page shows it, or null. */
    async nameOf(k) { return (await names()).byK.get(k)?.title ?? titleOf(nameOfStar(k))?.text ?? null; },
    /** COS-V2-20: the entry of a star with the name every other place of the page gives it (that of v1 may have only a number where another list has a letter), or the entry as it is. */
    async named(k, entry) {
      const row = await names().then((n) => n.byK.get(k) ?? null, () => null); if (!row || titleOf(entry)?.text === row.title) return entry;
      return { i: -1, planets: [], ...entry, name: row.names[0], aliases: [...new Set([...(entry ? [entry.name, ...(entry.aliases ?? [])] : []), ...row.names.slice(1)])].filter(Boolean), nameSource: row.iau ? 'IAU Catalog of Star Names' : 'Bright Star Catalogue (Hoffleit & Warren 1991)' };
    },
    /** COS-V2-23: whether star k has a name of its own, as far as the names are read (false before that). */ hasName: (k) => listNow?.byK.has(k) ?? false,
    /** COS-V2-20: all the stars with a name (the rows of build-names.mjs). */
    names: async () => (await names()).rows,
    /** COS-V2-19: the G magnitude of star k from the Earth as published (the level set keeps M_G in steps of 0.1 and none brighter than -5), or null. */
    async magnitudeOf(k) { const { rawMeta } = await ready(); return readRaw(await record('star-raw', new URL(rawMeta.file, urls.starRaw), k * RAW_BYTES, RAW_BYTES)).g; },
    /** The star of the depth with this Gaia number (its k), or null. */
    async kOfGaia(number) { const k = await kOfGaia(number); return k !== null && await removedPlace(k) < 0 ? k : null; },
    /** The star taken out of the depth with this Gaia number: { removed: its place, number }, or null. */
    async removedOf(text) { const number = urls.gaiaIndex ? gaiaNumberOf(text) : null; const k = number ? await kOfGaia(number) : null; const n = k === null ? -1 : await removedPlace(k); return n < 0 ? null : { removed: n, number }; },
    /** The stars for what was typed, nearest to the words first: [{ k (null: not in the depths), star (then its place among those of the constellations, or null), title, matched, rank, key }]. */
    async search(text, most = 8) {
      const { search } = await names(); const found = search(text, most).map((x) => ({ k: x.row.k, ...(x.row.k === null ? { star: x.row.i } : {}), title: x.title, matched: x.matched, rank: x.rank, key: x.key })); const number = gaiaNumberOf(text);
      if (!found.length && number) { const k = await kOfGaia(number); const n = k === null ? -1 : await removedPlace(k); if (n >= 0) found.push({ k: null, removed: n, number, title: `Gaia DR4 ${number}`, matched: 'doubtful distance', rank: 0, key: number }); else if (k !== null) found.push({ k, title: `Gaia DR4 ${number}`, matched: number, rank: 0, key: number }); }
      return found;
    },
    /** The model of the panel (star-bands.js) of star k; facts: engine/select.js starFacts; sourceId: a promise or a string or null. */
    async model(k, facts, sourceId) {
      const { rawMeta, entries, relations, kOf, sun } = await ready(); const raw = readRaw(await record('star-raw', new URL(rawMeta.file, urls.starRaw), k * RAW_BYTES, RAW_BYTES)); const id = raw.origin < 3 ? await sourceId : null; const compared = raw.g > COMPARED_G ? null : await comparedOf(k).catch((e) => ({ failed: e.message }));
      const entry = await this.named(k, (raw.v1 === null ? null : entries.get(raw.v1)) ?? nameOfStar(k)); const nonGaia = nonGaiaAt(k); const bV = bVAt(k);
      const [v1, s] = await Promise.all([raw.v1 === null ? null : record('star-v1', new URL(rawMeta.v1.file, urls.starRaw), raw.v1 * V1_BYTES, V1_BYTES).then((b) => readV1(b)), spectrumOf(id, raw.origin < 3, raw.v1)]);
      const met = encounterOf(entry, rawMeta.v1.encounters); let companion = null; if (met && !met.own && matrix) { const c = kOf.get(met.encounter.i); const [a, b] = await Promise.all([record('star-raw', new URL(rawMeta.file, urls.starRaw), c * RAW_BYTES, RAW_BYTES), record('star-v1', new URL(rawMeta.v1.file, urls.starRaw), met.encounter.i * V1_BYTES, V1_BYTES)]); companion = { raw: readRaw(a), v1: readV1(b) }; }
      return starModel({ facts, raw, rawMeta, sourceId: id, entry, nonGaia, v1, spectrum: s.spectrum, spectraMeta: s.meta, missingSpectrum: s.why, relations, encounters: rawMeta.v1.encounters, escape: rawMeta.v1.escape, incomplete: incompleteOf(nonGaia), bV, today: today(), matrix, companion, sun, compared });
    },
    /** COS-V2-16: the model of a star of a constellation that is not among the stars of the page; make(what every panel needs) -> the input of starModel (away-star.js). */
    async away(make) { const { rawMeta, relations, sun } = await ready(); return starModel(make({ rawMeta, relations, sun, today: today(), matrix, encounters: [], escape: null })); },
    /** COS-V2-20: the star a text names (names.js theOne): { k, i, title } or null. */
    async lookUp(text) { const { search } = await names(); return theOne(search, text); },
    /** A star by its name, its HIP number ("HIP 32349") or its Gaia DR4 number: its number k in the level set, or null. */
    async find(text) { const number = urls.gaiaIndex ? gaiaNumberOf(text) : null; return number ? this.kOfGaia(number) : (await this.lookUp(text))?.k ?? null; },
    /** The place of star k (pc, galactic axes) from its published values. */
    async placeOf(k, matrix) { const { rawMeta } = await ready(); const r = readRaw(await record('star-raw', new URL(rawMeta.file, urls.starRaw), k * RAW_BYTES, RAW_BYTES)); const a = (r.ra * Math.PI) / 180; const d = (r.dec * Math.PI) / 180; const u = [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)]; const pc = distanceOf(r).dist50; return matrix.map((row) => pc * (row[0] * u[0] + row[1] * u[1] + row[2] * u[2])); },
  };
}
