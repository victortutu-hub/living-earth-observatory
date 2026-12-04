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

// LOT 74: the typed line of an EONET beat - the event as recorded (its latest geometry), its date and UTC time.
export function eonetObservedText(eonet) {
  const e = eonet?.chosen;
  if (!e) return 'EONET · no event shown';
  const d = e.date ? new Date(e.date) : null;
  const when = d && Number.isFinite(d.getTime()) ? ` · ${utcDate(d)} · ${utcTime(d)} UTC` : '';
  return `${String(e.title || e.categoryLabel || 'EONET event').toUpperCase()}${when} · observed`;
}

/** LOT 74: the typed line of the Everest beat - the acquisition of the image on screen (observed), or the relief alone. */
export function sentinelWhenText(satellite) {
  const at = satellite?.shown ? acquisitionText(satellite.pass) : null; // "2026-12-02 05:01 UTC"
  return at ? `${at.slice(0, 10)} · ${at.slice(11)} · observed` : 'Sentinel-2 image not shown · reconstructed';
}

/** LOT 74: when the line of a beat is typed: from the cut (a dip: once the new picture is back), `cps` letters a second, faster
 *  when needed so that it is whole 3 s before the next cut. Pure: the same line types identically in both formats. */
export const TYPING = Object.freeze({ cps: 40, wholeBeforeCutSec: 3, dipDelaySec: 1.2 });
export function typingPlan(beat, text) {
  const at = beat.t0 + (beat.transition === 'dip' ? TYPING.dipDelaySec : 0);
  const room = beat.t1 - TYPING.wholeBeforeCutSec - at;
  const n = [...String(text)].length;
  const cps = room > 0 ? Math.max(TYPING.cps, n / room) : Infinity;
  return { at, cps, wholeAt: at + (Number.isFinite(cps) ? n / cps : 0) };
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
    eonetObserved: eonetObservedText(frame?.scene?.eonet),
    sentinelWhen: sentinelWhenText(frame?.scene?.satellite),
  };
  const fill = (text) => text.replace(/\{([A-Za-z]+)\}/g, (_, key) => values[key] ?? `{${key}}`);
  let text = fill(beat.caption.en);
  // LOT 74: the provenance word describes the main layer; that layer not available -> "fallback", never its nominal word.
  const primary = beat.caption.primary && frame ? frame.sources?.find((x) => x.id === beat.caption.primary) : null;
  if (beat.caption.primary && frame && (!primary || isDegraded(primary, pendingSourcesOf(frame)))) text = text.replace(/ · [a-z]+$/, ' · fallback');
  const line = simulatedLine(text, simulatedAt);
  const typed = { text, prefix: simulatedAt ? `${SIMULATED_LABEL} · ` : '' };
  if (!frame) return { line, ...typed, sources: [] };
  const detail = beat.caption.detail ? fill(beat.caption.detail) : null;
  if (beat.caption.rows) return { line, ...typed, detail, sources: beat.caption.rows.map((t) => ({ id: null, state: 'ready', text: fill(t) })) };
  const pendingSources = pendingSourcesOf(frame);
  const sources = beat.sources.map((id) => {
    const s = frame.sources.find((x) => x.id === id) || { id, title: tourSource(id)?.title || id, provenanceLabel: '?', provenance: null, status: null };
    const status = sourceStatusText(s, { pendingSources });
    return { id, state: pendingSources.includes(id) ? 'pending' : s.status?.state || null, text: `${s.title} · ${s.provenanceLabel} · ${status}` };
  });
  // LOT 71: scenario lines that go with one source, only while that source is on screen.
  for (const note of beat.caption.notes || []) if (sources.some((s) => s.id === note.source && s.state === 'ready')) sources.push({ id: null, state: 'ready', text: note.text });
  return { line, ...typed, detail, sources };
}

/** A source not (fully) available in the page: fallback, stale, offline, pending, not reported or "not shown / loaded". */
function isDegraded(s, pendingSources = []) {
  return pendingSources.includes(s?.id) || ['fallback', 'stale', 'offline'].includes(s?.status?.state) || !s?.status || /^not (shown|loaded)/i.test(s.status.value || '');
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
/** The sources the shown beats cited, in order: id -> { title (credit line), degraded, module (the first to cite it) }. */
export function citedSources(shown) {
  const seen = new Map();
  for (const { beat, frame } of shown) {
    const pendingSources = pendingSourcesOf(frame);
    for (const id of beat.sources) {
      const s = frame?.sources?.find((x) => x.id === id);
      const degraded = isDegraded(s ? { ...s, id } : null, pendingSources) || pendingSources.includes(id);
      const prev = seen.get(id);
      // LOT 71: the Copernicus notice of an image on screen.
      const year = id === 'sentinel2L2a' && frame?.scene?.satellite?.shown ? String(frame.scene.satellite.pass || '').slice(0, 4) : '';
      const title = `${creditTitle(id)}${/^\d{4}$/.test(year) ? `: contains modified Copernicus Sentinel data ${year}` : ''}`;
      seen.set(id, { id, title, degraded: Boolean(prev?.degraded || degraded), module: prev?.module ?? beat.module });
    }
  }
  return seen;
}

export function creditLines({ shown, score, recordedAt, simulatedAt = null, grouped = false }) {
  const seen = citedSources(shown);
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

// LOT 74: the chapters of the roll. Everything the former captions and closing credits said, by module - the observation line,
// the rows / sources with their provenance and status, the notes, then the credit line and the licence of each source (the
// first module to cite it), a source not fully available marked † - then the platform, the three chapters of the scenario,
// the score and the recording.
export const ROLL_CHAPTERS = Object.freeze({ moon: 'Moon', 'living-earth': 'Earth', 'living-himalaya': 'Himalaya & Everest', 'living-protein': 'Protein' });
export const ROLL_SECTIONS = Object.freeze({ filmed: 'How this was filmed', methods: 'Methods', algorithms: 'Algorithms' });
const licenceOf = (id) => (DEV_SOURCES[id] ? null : tourSource(id)?.license || null);

export function rollBlocks({ shown, credits, recordedAt, simulatedAt = null, observatories, shotOn = 'not reported', captureFps = 60 }) {
  const seen = citedSources(shown);
  const blocks = [];
  if (simulatedAt) blocks.push({ kind: 'note', lines: [`${SIMULATED_LABEL} · scene time set to ${utcDate(simulatedAt)} ${utcTime(simulatedAt)} UTC, not the time of the recording`] });
  for (const [module, head] of Object.entries(ROLL_CHAPTERS)) {
    const lines = [];
    for (const { beat, frame } of shown.filter((x) => x.beat.module === module)) {
      const c = composeCaption({ beat, frame, recordedAt, observatories });
      if (c.detail) lines.push({ kind: 'detail', text: c.detail });
      for (const r of c.sources || []) lines.push({ kind: 'row', text: r.text });
    }
    for (const s of [...seen.values()].filter((x) => x.module === module)) {
      lines.push({ kind: 'credit', text: `${s.title}${s.degraded ? ' †' : ''}` });
      const licence = licenceOf(s.id);
      if (licence) lines.push({ kind: 'licence', text: licence });
    }
    if (lines.length) blocks.push({ kind: 'chapter', id: module, head, lines });
  }
  const other = [...seen.values()].filter((x) => !ROLL_CHAPTERS[x.module]);
  if (other.length) blocks.push({ kind: 'chapter', id: 'other', head: 'Sources', lines: other.map((s) => ({ kind: 'credit', text: `${s.title}${s.degraded ? ' †' : ''}` })) });
  if ([...seen.values()].some((x) => x.degraded)) blocks.push({ kind: 'note', lines: ['† not fully available during this recording'] });
  blocks.push({ kind: 'line', text: constellationLine(observatories) });
  const fillCredit = (t) => t.replace('{shotOn}', shotOn).replace('{captureFps}', String(captureFps));
  for (const [k, head] of Object.entries(ROLL_SECTIONS)) if (credits[k]?.length) blocks.push({ kind: 'section', id: k, head, lines: credits[k].map((t) => ({ kind: k, text: fillCredit(t) })) });
  blocks.push({ kind: 'line', text: credits.score });
  blocks.push({ kind: 'line', text: `Recorded ${utcDate(recordedAt)} · ${utcTime(recordedAt)} UTC` });
  return blocks;
}

/** Every text of the roll, one string per line (tests, reports). */
export const rollText = (blocks) => blocks.flatMap((b) => [b.head, b.text, ...(b.lines || []).map((l) => (typeof l === 'string' ? l : l.text))].filter(Boolean));
