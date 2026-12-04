// LOT 59: the director's caption text, composed from the scenario and the observatory's frame state (pure functions).
// One observation line (date, UTC time, place - the scenario text with its placeholders filled), then one line per
// source the beat cites: its title, its declared provenance and ITS status in the page (not the module's overall
// runtime). A fallback / stale / offline source says so with its reason; a Living
// Earth core signal still pending (the runtime can be LIVE meanwhile, within its grace) is "loading", never "retrieved".
import { DEV_SOURCES, tourSource } from './dev-sources.js';
import { SIMULATED_LABEL } from './simulated-time.js';
import { publicStatus } from './public-status.js';
import { constellationLine } from './scenario.js';
import { acquisitionText } from './adapters/himalaya-tour-helpers.js';

// Living Earth core signals (src/earth/earth-runtime-state.js) -> the source they stand for.
export const EARTH_CORE_SOURCES = Object.freeze({ relief: 'etopo', surface: 'gibs', sun: 'astronomy', eonet: 'eonet', sky: 'realSky' });

const pad = (n) => String(n).padStart(2, '0');
export const utcDate = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const utcTime = (d) => `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;

/** The source's status in plain words (LOT 63: dev/tour/public-status.js). */
export function sourceStatusText(source, { pendingSources = [] } = {}) {
  return publicStatus(source, { pending: pendingSources.includes(source.id) });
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

/** LOT 67: a caption line of a run with simulated time says so first. */
export const simulatedLine = (line, simulatedAt) => (simulatedAt ? `${SIMULATED_LABEL} · ${line}` : line);

/** LOT 70: one source as a row of text, with its status in the page. */
function sourceLine(id, frame) {
  const s = frame?.sources?.find((x) => x.id === id);
  return s ? `${s.title} · ${s.provenanceLabel} · ${sourceStatusText(s)}` : `${tourSource(id)?.title || id} · status not reported`;
}

/**
 * { line, sources: [{ id, text, state }] } for an observatory beat; { line } for a card. `recordedAt`: the run's start.
 */
export function composeCaption({ beat, frame = null, recordedAt, observatories, simulatedAt = null } = {}) {
  const sceneIso = frame?.scene?.sceneTime || null;
  const scene = sceneIso ? new Date(sceneIso) : null;
  const values = {
    recDate: utcDate(recordedAt), recTime: utcTime(recordedAt),
    sceneDate: scene ? utcDate(scene) : 'scene date unavailable', sceneTime: scene ? utcTime(scene) : '--:--',
    eonetEvent: eonetEventText(frame?.scene?.eonet),
    terminator: terminatorText(frame?.scene?.terminator),
    sentinelImage: sentinelImageText(frame?.scene?.satellite),
    proteinColour: proteinColourText(frame?.scene),
    sunAlt: Number.isFinite(frame?.scene?.site?.sunAlt) ? frame.scene.site.sunAlt.toFixed(1) : '--',
    earthLit: Number.isFinite(frame?.scene?.site?.earthLit) ? String(Math.round(frame.scene.site.earthLit * 100)) : '--',
    skyRegime: frame?.scene?.skyText || 'sky regime unavailable',
    constellation: constellationLine(observatories),
    realSky: sourceLine('realSky', frame),
  };
  const fill = (text) => text.replace(/\{([A-Za-z]+)\}/g, (_, key) => values[key] ?? `{${key}}`);
  const line = simulatedLine(fill(beat.caption.en), simulatedAt);
  if (!frame) return { line, sources: [] };
  if (beat.caption.rows) return { line, sources: beat.caption.rows.map((text) => ({ id: null, state: 'ready', text: fill(text) })) };
  const pendingSources = pendingSourcesOf(frame);
  const sources = beat.sources.map((id) => {
    const s = frame.sources.find((x) => x.id === id) || { id, title: tourSource(id)?.title || id, provenanceLabel: '?', provenance: null, status: null };
    const status = sourceStatusText(s, { pendingSources });
    return { id, state: pendingSources.includes(id) ? 'pending' : s.status?.state || null, text: `${s.title} · ${s.provenanceLabel} · ${status}` };
  });
  // LOT 71: scenario lines that go with one source, only while that source is on screen.
  for (const note of beat.caption.notes || []) if (sources.some((s) => s.id === note.source && s.state === 'ready')) sources.push({ id: null, state: 'ready', text: note.text });
  return { line, sources };
}

// LOT 67: the sources of dev/ carry their credit line (the production ones name their authority in the title).
const creditTitle = (id) => DEV_SOURCES[id]?.creditLine || (DEV_SOURCES[id] ? `${DEV_SOURCES[id].title}: ${DEV_SOURCES[id].credit}` : tourSource(id)?.title || id);

// LOT 73: the groups of the 9:16 credits, by the module that first cited each source.
export const CREDIT_GROUPS = Object.freeze({ moon: 'Moon', 'living-earth': 'Earth', 'living-himalaya': 'Himalaya · Everest', 'living-protein': 'Protein' });

/**
 * The closing credits: the sources the shown beats cited (registry titles), each noted when it was not live or
 * available during the recording; the score; the recording date. `shown`: [{ beat, frame }] of the beats on screen.
 * grouped (LOT 73, 9:16): the same content, one item per module ({ head, text }), then Score and Recorded; a source not fully
 * available is marked † and the mark explained once (the same words), so that the narrow card holds it all.
 */
export function creditLines({ shown, score, recordedAt, simulatedAt = null, grouped = false }) {
  const seen = new Map();
  for (const { beat, frame } of shown) {
    const pendingSources = pendingSourcesOf(frame);
    for (const id of beat.sources) {
      const s = frame?.sources?.find((x) => x.id === id);
      const degraded = pendingSources.includes(id) || ['fallback', 'stale', 'offline'].includes(s?.status?.state) || !s?.status || /^not (shown|loaded)/i.test(s.status.value || '');
      const prev = seen.get(id);
      // LOT 71: the Copernicus notice of an image on screen.
      const year = id === 'sentinel2L2a' && frame?.scene?.satellite?.shown ? String(frame.scene.satellite.pass || '').slice(0, 4) : '';
      const title = `${creditTitle(id)}${/^\d{4}$/.test(year) ? `: contains modified Copernicus Sentinel data ${year}` : ''}`;
      seen.set(id, { title, degraded: Boolean(prev?.degraded || degraded), module: prev?.module ?? beat.module });
    }
  }
  const text = (s) => (s.degraded ? `${s.title} (not fully available during this recording)` : s.title);
  const sources = [...seen.values()].map(text);
  if (grouped) {
    const marked = (s) => (s.degraded ? `${s.title} †` : s.title);
    const groups = Object.entries(CREDIT_GROUPS).map(([module, head]) => ({ head, text: [...seen.values()].filter((s) => s.module === module).map(marked).join(' · ') })).filter((g) => g.text);
    const other = [...seen.values()].filter((s) => !CREDIT_GROUPS[s.module]).map(marked);
    const note = [...seen.values()].some((s) => s.degraded) ? [{ head: '†', text: 'not fully available during this recording' }] : [];
    return [
      ...(simulatedAt ? [`${SIMULATED_LABEL} · scene time set to ${utcDate(simulatedAt)} ${utcTime(simulatedAt)} UTC, not the time of the recording`] : []),
      ...groups, ...(other.length ? [{ head: 'Sources', text: other.join(' · ') }] : []), ...note,
      { head: 'Score', text: score },
      { head: 'Recorded', text: `${utcDate(recordedAt)} · ${utcTime(recordedAt)} UTC` },
    ];
  }
  return [
    ...(simulatedAt ? [`${SIMULATED_LABEL} · scene time set to ${utcDate(simulatedAt)} ${utcTime(simulatedAt)} UTC, not the time of the recording`] : []),
    ...(sources.length ? [`Sources: ${sources.join(' · ')}`] : []),
    score,
    `Recorded ${utcDate(recordedAt)} · ${utcTime(recordedAt)} UTC`,
  ];
}
