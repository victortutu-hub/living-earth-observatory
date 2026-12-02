import {
  fetchJsonResource,
  fetchTextResource,
  publishRuntimeError,
  publishRuntimeStatus,
} from '../core/data-broker.js';

const ALPHAFOLD_BASE = 'https://alphafold.ebi.ac.uk/api/prediction/';
const ALPHAFOLD_FILES = 'https://alphafold.ebi.ac.uk/files/';
const UNIPROT_BASE = 'https://rest.uniprot.org/uniprotkb/';
// LOT 53: PDBe (observed residues of the deposited structures; the release year of the structure shown).
const PDBE_UNIPDB = 'https://www.ebi.ac.uk/pdbe/graph-api/uniprot/unipdb/';
const PDBE_SUMMARY = 'https://www.ebi.ac.uk/pdbe/api/pdb/entry/summary/';
const DAY = 24 * 60 * 60 * 1000;
const RESOURCE_POLICY = Object.freeze({
  ttl: 7 * DAY,
  staleTtl: 30 * DAY,
  retries: 2,
  backoffBase: 550,
});
const JSON_FETCH_OPTIONS = Object.freeze({
  mode: 'cors',
  priority: 'low',
  headers: Object.freeze({ Accept: 'application/json' }),
});
const TEXT_FETCH_OPTIONS = Object.freeze({
  mode: 'cors',
  priority: 'high',
  headers: Object.freeze({ Accept: 'text/plain,*/*;q=0.8' }),
});

// LOT 48: the model file is requested at once from its known AlphaFold DB URL (one mmCIF download: coordinates, pLDDT
// in B_iso_or_equiv and the DSSP secondary structure in _struct_conf). The prediction API (measured in LOT 47 at
// 0.1-14 s, sometimes HTTP 500) only confirms the version, with a short timeout, and never delays the drawing; when it
// reports another version the model is reloaded at that version and the change is declared.
export const AF_MODEL_VERSION = 6;
export const METADATA_TIMEOUT_MS = 6_000;

function normalizeAccession(accession) {
  return String(accession || '').trim().toUpperCase();
}

export function alphaFoldModelUrl(accession, version = AF_MODEL_VERSION) {
  return `${ALPHAFOLD_FILES}AF-${normalizeAccession(accession)}-F1-model_v${version}.cif`;
}

function alphaFoldSourceTime(records) {
  const record = Array.isArray(records) ? records[0] : null;
  return record?.latestVersion || record?.modelCreatedDate || null;
}

function uniProtSourceTime(record) {
  const audit = record?.entryAudit || {};
  return audit.lastAnnotationUpdateDate || audit.lastSequenceUpdateDate || audit.firstPublicDate || null;
}

/** The record of the full-length model (AF-<acc>-F1) in the API answer, else the first one. */
export function pickModelRecord(records, accession) {
  const list = Array.isArray(records) ? records : [];
  return list.find((record) => record?.entryId === `AF-${normalizeAccession(accession)}-F1`) || list[0] || null;
}

/**
 * One model file (mmCIF) at a given version; publishes the 'alpha' runtime status. LOT 49: `publishErrors: false` for
 * the reload at another version (its failure leaves the model shown, so the source is not marked offline).
 */
export function fetchModelFile(accession, version, signal, { fetchText = fetchTextResource, publishErrors = true } = {}) {
  const normalized = normalizeAccession(accession);
  const url = alphaFoldModelUrl(normalized, version);
  return fetchText(`alphafold:${normalized}:cif:v${version}`, url, {
    ...RESOURCE_POLICY,
    timeout: 16_000,
    signal,
    fetchOptions: TEXT_FETCH_OPTIONS,
    sourceTimeSelector: () => null,
  }).then((result) => {
    publishRuntimeStatus('alpha', result);
    return { accession: normalized, version, modelId: `AF-${normalized}-F1`, cifText: result.data, sourceUrl: url, runtime: result.meta, runtimeState: result.state };
  }, (error) => {
    if (publishErrors) publishRuntimeError('alpha', error);
    throw error;
  });
}

/**
 * Starts both requests at once: { structure, metadata }. `structure` resolves with the model file at `version`;
 * `metadata` resolves with { latestVersion, name, gene, modelCreatedDate, entryId } or null (slow, failed or absent API:
 * the structure does not depend on it). `fetchText` / `fetchJson` are injectable for the tests.
 */
export function startProteinPrediction(accession, signal, {
  version = AF_MODEL_VERSION,
  fetchText = fetchTextResource,
  fetchJson = fetchJsonResource,
  metadataTimeout = METADATA_TIMEOUT_MS,
} = {}) {
  const normalized = normalizeAccession(accession);
  const structure = fetchModelFile(normalized, version, signal, { fetchText });
  const metadata = fetchJson(`alphafold:${normalized}:metadata`, `${ALPHAFOLD_BASE}${encodeURIComponent(normalized)}`, {
    ...RESOURCE_POLICY,
    retries: 1,
    timeout: metadataTimeout,
    signal,
    fetchOptions: JSON_FETCH_OPTIONS,
    sourceTimeSelector: alphaFoldSourceTime,
  }).then((result) => {
    const record = pickModelRecord(result.data, normalized);
    if (!record) return null;
    const latest = Number(record.latestVersion);
    return {
      latestVersion: Number.isInteger(latest) && latest > 0 ? latest : null,
      name: record.uniprotDescription || null,
      gene: record.gene || null,
      modelCreatedDate: record.modelCreatedDate || null,
      entryId: record.entryId || null,
    };
  }).catch((error) => {
    if (error?.name === 'AbortError' && signal?.aborted) throw error;
    return null; // the version check is optional: the model shown stays the requested version, declared as such
  });
  return { structure, metadata };
}

// LOT 51: the predicted aligned error of the same model version (the API's paeDocUrl), requested after the model file
// at low priority; cached like the model (IndexedDB, alphafold:{acc}:pae:v{version}). Its failure never affects the model.
export function alphaFoldPaeUrl(accession, version = AF_MODEL_VERSION) {
  return `${ALPHAFOLD_FILES}AF-${normalizeAccession(accession)}-F1-predicted_aligned_error_v${version}.json`;
}

/** The PAE file (JSON text) of a model version; publishes the 'alphaPae' runtime status. */
export function fetchPaeFile(accession, version, signal, { fetchText = fetchTextResource } = {}) {
  const normalized = normalizeAccession(accession);
  const url = alphaFoldPaeUrl(normalized, version);
  return fetchText(`alphafold:${normalized}:pae:v${version}`, url, {
    ...RESOURCE_POLICY,
    timeout: 16_000,
    signal,
    fetchOptions: { ...TEXT_FETCH_OPTIONS, priority: 'low' },
    sourceTimeSelector: () => null,
  }).then((result) => {
    publishRuntimeStatus('alphaPae', result);
    return { accession: normalized, version, text: result.data, sourceUrl: url, runtime: result.meta };
  }, (error) => {
    publishRuntimeError('alphaPae', error);
    throw error;
  });
}

// LOT 53: the experimental context, requested after the model at low priority, cached in IndexedDB like the model.
const PDBE_FETCH_OPTIONS = Object.freeze({ ...JSON_FETCH_OPTIONS, priority: 'low' });
/** PDBe graph-api uniprot/unipdb (observed / not observed residues per PDB entry); publishes the 'pdbe' status. */
export function fetchPdbeUnipdb(accession, signal, { fetchJson = fetchJsonResource } = {}) {
  const normalized = normalizeAccession(accession);
  return fetchJson(`pdbe:${normalized}:unipdb`, `${PDBE_UNIPDB}${encodeURIComponent(normalized)}`, {
    ...RESOURCE_POLICY, retries: 1, timeout: 14_000, signal, fetchOptions: PDBE_FETCH_OPTIONS, sourceTimeSelector: () => null,
  }).then((result) => { publishRuntimeStatus('pdbe', result); return result.data; }, (error) => { publishRuntimeError('pdbe', error); throw error; });
}
/** PDBe entry summary of one PDB id (its release date), only for the structure shown. */
export function fetchPdbeEntrySummary(pdbId, signal, { fetchJson = fetchJsonResource } = {}) {
  const id = String(pdbId || '').trim().toLowerCase();
  return fetchJson(`pdbe:entry:${id}:summary`, `${PDBE_SUMMARY}${encodeURIComponent(id)}`, {
    ...RESOURCE_POLICY, ttl: 30 * DAY, retries: 1, timeout: 10_000, signal, fetchOptions: PDBE_FETCH_OPTIONS, sourceTimeSelector: () => null,
  }).then((result) => result.data);
}

/** What the API answer means for the model shown: { reported, reload } (no answer = no reload, declared). */
export function modelVersionDecision(requested, metadata) {
  const reported = metadata?.latestVersion ?? null;
  return { reported, reload: reported !== null && reported !== requested };
}

const ALLOWED_FEATURES = new Set(['Domain', 'Region', 'Active site', 'Binding site', 'DNA binding', 'DNA binding region', 'Site']);

export async function fetchUniProtProfile(accession, signal) {
  const normalized = normalizeAccession(accession);
  try {
    const result = await fetchJsonResource(
      `uniprot:${normalized}:profile`,
      `${UNIPROT_BASE}${encodeURIComponent(normalized)}.json`,
      {
        ...RESOURCE_POLICY,
        timeout: 14_000,
        signal,
        fetchOptions: JSON_FETCH_OPTIONS,
        sourceTimeSelector: uniProtSourceTime,
      },
    );
    publishRuntimeStatus('uniprot', result);
    const record = result.data;
    const features = (record.features || []).filter((feature) => (
      ALLOWED_FEATURES.has(feature.type)
      && Number.isFinite(feature.location?.start?.value)
      && Number.isFinite(feature.location?.end?.value)
    ));
    return {
      name: record.proteinDescription?.recommendedName?.fullName?.value || normalized,
      features,
      sourceUrl: `https://www.uniprot.org/uniprotkb/${encodeURIComponent(normalized)}`,
      runtime: result.meta,
    };
  } catch (error) {
    publishRuntimeError('uniprot', error);
    throw error;
  }
}
