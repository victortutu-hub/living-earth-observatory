// LOT 59: the director's caption text, composed from the scenario and the observatory's frame state (pure functions).
// One observation line (date, UTC time, place - the scenario text with its placeholders filled), then one line per
// source the beat cites: its title, its declared provenance and ITS status in the page (not the module's overall
// runtime). A FALLBACK / STALE / OFFLINE source says so with its reason, from the page's own vocabulary; a Living
// Earth core signal still pending (the runtime can be LIVE meanwhile, within its grace) is "loading", never "LIVE".
import { SOURCE_DEFINITIONS } from '../../src/config/source-registry.js';
import { constellationLine } from './scenario.js';
import { acquisitionText } from './adapters/himalaya-tour-helpers.js';

// Living Earth core signals (src/earth/earth-runtime-state.js) -> the source they stand for.
export const EARTH_CORE_SOURCES = Object.freeze({ relief: 'etopo', surface: 'gibs', sun: 'astronomy', eonet: 'eonet', sky: 'realSky' });

const pad = (n) => String(n).padStart(2, '0');
export const utcDate = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const utcTime = (d) => `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;

/** "LIVE" | "<value>" | "FALLBACK — <reason>" | "loading (not yet received)" | "status not reported". */
export function sourceStatusText(source, { pendingSources = [] } = {}) {
  if (pendingSources.includes(source.id)) return 'loading (not yet received)';
  const st = source.status;
  if (!st) return 'status not reported';
  if (st.state === 'live') return 'LIVE';
  if (['fallback', 'stale', 'offline'].includes(st.state)) return `${st.state.toUpperCase()} — ${st.reason || st.value || 'no reason given'}`;
  return st.value || st.state;
}

export function pendingSourcesOf(frame) {
  const pending = frame?.observatory === 'living-earth' ? frame.scene?.runtime?.pending || [] : [];
  return pending.map((key) => EARTH_CORE_SOURCES[key]).filter(Boolean);
}

// LOT 60: type, name, date of the observation (the event's latest geometry), as a field note.
export function eonetEventText(eonet) {
  const e = eonet?.chosen;
  if (!e) return `EONET: no event shown (${eonet?.status || 'events unavailable'})`;
  return `${e.categoryLabel || e.category} · ${e.title}${e.date ? ` · observed ${utcDate(new Date(e.date))}` : ''}`;
}

const lonText = (lon) => `${Math.abs(lon).toFixed(1)}° ${lon < 0 ? 'W' : 'E'}`;
/** LOT 60: "dawn terminator at the equator: 30.9° E" (from the scene's Sun direction). */
export function terminatorText(t) {
  return t && Number.isFinite(t.dawnLon) ? `dawn terminator at the equator: ${lonText(t.dawnLon)}` : 'terminator position unavailable';
}

/** LOT 62: the image on screen with its acquisition date and hour (UTC); its light is the light of that moment. */
export function sentinelImageText(satellite) {
  const at = satellite?.shown ? acquisitionText(satellite.pass) : null;
  return at ? `Sentinel-2 L2A, observed ${at}, lighting as captured` : 'Sentinel-2 image not shown';
}

/** LOT 62: what the colours of the model mean, from the page's own modes. */
export function proteinColourText(scene) {
  const r = scene?.modes?.paeRelative;
  if (r) return `colour: PAE relative to ${r.label} (${r.start}–${r.end}), green 0 Å to white 30 Å`;
  if (scene?.modes?.observed) return 'colour: residues observed in PDB structures';
  return scene?.accession ? 'colour: pLDDT, blue (very high) to orange (very low)' : 'colour mode unavailable';
}

/**
 * { line, sources: [{ id, text, state }] } for an observatory beat; { line } for a card. `recordedAt`: the run's start.
 */
export function composeCaption({ beat, frame = null, recordedAt, observatories } = {}) {
  const sceneIso = frame?.scene?.sceneTime || null;
  const scene = sceneIso ? new Date(sceneIso) : null;
  const values = {
    recDate: utcDate(recordedAt), recTime: utcTime(recordedAt),
    sceneDate: scene ? utcDate(scene) : 'scene date unavailable', sceneTime: scene ? utcTime(scene) : '--:--',
    eonetEvent: eonetEventText(frame?.scene?.eonet),
    terminator: terminatorText(frame?.scene?.terminator),
    sentinelImage: sentinelImageText(frame?.scene?.satellite),
    proteinColour: proteinColourText(frame?.scene),
    skyRegime: frame?.scene?.skyText || 'sky regime unavailable',
    constellation: constellationLine(observatories),
  };
  const line = beat.caption.en.replace(/\{([A-Za-z]+)\}/g, (_, key) => values[key] ?? `{${key}}`);
  if (!frame) return { line, sources: [] };
  const pendingSources = pendingSourcesOf(frame);
  const sources = beat.sources.map((id) => {
    const s = frame.sources.find((x) => x.id === id) || { id, title: SOURCE_DEFINITIONS[id]?.title || id, provenanceLabel: '?', status: null };
    const status = sourceStatusText(s, { pendingSources });
    return { id, state: pendingSources.includes(id) ? 'pending' : s.status?.state || null, text: `${s.title} · ${s.provenanceLabel} · ${status}` };
  });
  return { line, sources };
}

/**
 * The closing credits: the sources the shown beats cited (registry titles), each noted when it was not live or
 * available during the recording; the score; the recording date. `shown`: [{ beat, frame }] of the beats on screen.
 */
export function creditLines({ shown, score, recordedAt }) {
  const seen = new Map();
  for (const { beat, frame } of shown) {
    const pendingSources = pendingSourcesOf(frame);
    for (const id of beat.sources) {
      const s = frame?.sources?.find((x) => x.id === id);
      const degraded = pendingSources.includes(id) || ['fallback', 'stale', 'offline'].includes(s?.status?.state) || !s?.status || /^not (shown|loaded)/i.test(s.status.value || '');
      const prev = seen.get(id);
      seen.set(id, { title: SOURCE_DEFINITIONS[id]?.title || id, degraded: Boolean(prev?.degraded || degraded) });
    }
  }
  const sources = [...seen.values()].map((s) => (s.degraded ? `${s.title} (not fully available during this recording)` : s.title));
  return [
    ...(sources.length ? [`Sources: ${sources.join(' · ')}`] : []),
    score,
    `Recorded ${utcDate(recordedAt)} · ${utcTime(recordedAt)} UTC`,
  ];
}
