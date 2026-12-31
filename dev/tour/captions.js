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

/** LOT 78: yesterday's VIIRS day is on Living Earth's globe in this frame (the page's observedSurface signal). */
export const viirsOnScreen = (frame) => frame?.scene?.observedSurface?.source === 'viirs' && frame.scene.observedSurface.kind === 'ready';

// LOT 74: the typed line of an EONET beat - the event as recorded (its latest geometry), its date and UTC time.
export function eonetObservedText(eonet, observedSurface = null) {
  const e = eonet?.chosen;
  if (!e) return 'EONET · no event shown';
  const d = e.date ? new Date(e.date) : null;
  const valid = d && Number.isFinite(d.getTime());
  const title = String(e.title || e.categoryLabel || 'EONET event').toUpperCase();
  // LOT 78: on the VIIRS day the line says both: the event as reported, the image as observed (and its own day). One line: the
  // hour of the record gives way to the image's date.
  if (observedSurface?.source === 'viirs' && observedSurface.kind === 'ready') return `${title}${valid ? ` · ${utcDate(d)}` : ''} · reported · VIIRS ${observedSurface.date} observed`;
  const when = valid ? ` · ${utcDate(d)} · ${utcTime(d)} UTC` : '';
  // LOT 77: "reported" - the position and the time come from the EONET record; the globe's clouds are the static Blue Marble, not the event
  return `${title}${when} · reported`;
}

/** LOT 78: the sources a beat cites in this frame: on the VIIRS day, the VIIRS surface after the GIBS one. */
export function beatSourcesOf(beat, frame) {
  const ids = [...(beat.sources || [])];
  const at = ids.indexOf('gibs');
  if (at >= 0 && viirsOnScreen(frame) && !ids.includes('gibsViirs')) ids.splice(at + 1, 0, 'gibsViirs');
  return ids;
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
    eonetObserved: eonetObservedText(frame?.scene?.eonet, frame?.scene?.observedSurface),
    sentinelWhen: sentinelWhenText(frame?.scene?.satellite),
  };
  const fill = (text) => text.replace(/\{([A-Za-z]+)\}/g, (_, key) => values[key] ?? `{${key}}`);
  let text = fill(beat.caption.en);
  // LOT 74: the provenance word describes the main layer; that layer not available -> "fallback", never its nominal word.
  // LOT 76: caption.primary may list the layers that take turns on screen (Terrarium near the globe, ETOPO 2022 beyond distance
  // 4.6): the word stands while one of them is on screen and available; a layer off by design is not on screen, not "fallback".
  if (beat.caption.primary && frame && !primaryOnScreen(beat.caption.primary, frame)) text = text.replace(/ · [a-z]+$/, ' · fallback');
  const line = simulatedLine(text, simulatedAt);
  const typed = { text, prefix: simulatedAt ? `${SIMULATED_LABEL} · ` : '' };
  if (!frame) return { line, ...typed, sources: [] };
  const detail = beat.caption.detail ? fill(beat.caption.detail) : null;
  if (beat.caption.rows) return { line, ...typed, detail, sources: beat.caption.rows.map((t) => ({ id: null, state: 'ready', text: fill(t) })) };
  const pendingSources = pendingSourcesOf(frame);
  const sources = beatSourcesOf(beat, frame).map((id) => {
    const s = frame.sources.find((x) => x.id === id) || { id, title: tourSource(id)?.title || id, provenanceLabel: '?', provenance: null, status: null };
    const status = sourceStatusText(s, { pendingSources });
    return { id, state: pendingSources.includes(id) ? 'pending' : s.status?.state || null, text: `${s.title} · ${s.provenanceLabel} · ${status}` };
  });
  // LOT 71: scenario lines that go with one source, only while that source is on screen.
  for (const note of beat.caption.notes || []) if (sources.some((s) => s.id === note.source && s.state === 'ready')) sources.push({ id: null, state: 'ready', text: note.text });
  return { line, ...typed, detail, sources };
}

/** LOT 76: a layer the page switches off at this view by design (Terrarium beyond distance 4.6: ETOPO 2022 is the relief there). */
export const offByDesign = (s) => s?.status?.state === 'declared' && /^not shown at this distance/i.test(s.status.value || '');

/** A source not (fully) available in the page: fallback, stale, offline, pending, not reported or "not shown / loaded"
 *  (LOT 76: not a layer off by design at this view - it is not on screen, it did not fail). */
function isDegraded(s, pendingSources = []) {
  if (!pendingSources.includes(s?.id) && offByDesign(s)) return false;
  return pendingSources.includes(s?.id) || ['fallback', 'stale', 'offline'].includes(s?.status?.state) || !s?.status || /^not (shown|loaded)/i.test(s.status.value || '');
}

/** LOT 76: is one of the caption's main layers on screen and available in this frame? */
export function primaryOnScreen(primary, frame) {
  const pending = pendingSourcesOf(frame);
  return [].concat(primary).some((id) => { const s = frame?.sources?.find((x) => x.id === id); return Boolean(s) && !offByDesign(s) && !isDegraded(s, pending); });
}

/** LOT 76: why the main layer of a caption is not on screen in this frame (each listed layer with its state). */
export function primaryProblem(primary, frame) {
  if (primaryOnScreen(primary, frame)) return null;
  const pending = pendingSourcesOf(frame);
  return [].concat(primary).map((id) => {
    const s = frame?.sources?.find((x) => x.id === id);
    if (!s) return `${id} not reported`;
    if (pending.includes(id)) return `${id} loading`;
    return `${id} ${s.status ? `${s.status.state}${s.status.value ? ` "${s.status.value}"` : ''}${s.status.reason ? ` (${s.status.reason})` : ''}` : 'no status'}`;
  }).join(', ');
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
    for (const id of beatSourcesOf(beat, frame)) {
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

// LOT 74: the chapters of the roll. LOT 74b: the roll CREDITS, it does not describe the scenes again (the typed lines did): each
// source once, in the chapter of the module that first cited it, as a pair - its role in the picture, then its name, credit
// and provenance word - with its licence below (a source not fully available marked †); then the platform, the three chapters
// of the scenario (Methods and Algorithms as role | text pairs, How this was filmed as sentences), the score and the recording.
export const ROLL_CHAPTERS = Object.freeze({ moon: 'Moon', 'living-earth': 'Earth', 'living-himalaya': 'Himalaya & Everest', 'living-protein': 'Protein' });
export const ROLL_SECTIONS = Object.freeze({ filmed: 'How this was filmed', methods: 'Methods', algorithms: 'Algorithms' });
// The provenance word of a source in the credits (the registry's terms; "physical-model" is said "computed").
export const PROVENANCE_WORD = Object.freeze({ observed: 'observed', reconstructed: 'reconstructed', 'physical-model': 'computed', simulation: 'simulated', prediction: 'predicted', interpretive: 'interpretive', fallback: 'fallback', reported: 'reported' });
/** LOT 74b: the role of each source in the picture; a shorter name in place of its registry title where the credit allows,
 * and the licence in its essential form (the licence name and every notice the source requires). */
export const ROLL_CREDITS = Object.freeze({
  moonWacEmp643: { role: 'Surface', name: 'LRO WAC 643 nm normalized mosaic · NASA/GSFC/Arizona State University' },
  moonSldem2015: { role: 'Relief', name: "SLDEM2015 · NASA's LOLA Team and JAXA's SELENE/Kaguya Team" },
  moonKitGrey: { role: 'Beyond the patch', name: "CGI Moon Kit, grey · NASA's Scientific Visualization Studio" },
  earthBlueMarbleLocal: { role: 'Earth, day', name: 'NASA Blue Marble · NASA Earth Observatory' },
  earthNightLightsLocal: { role: 'Earth, night', name: 'NASA Black Marble 2016', licence: 'Credit: NASA' },
  earthCloudsStatic: { role: 'Clouds', name: 'NASA Blue Marble clouds, static', licence: 'Image by Reto Stöckli, NASA Earth Observatory · freely available' },
  astronomy: { role: 'Ephemeris', name: 'Astronomy Engine · Don Cross', licence: 'MIT License' },
  realSky: {
    role: 'Milky Way',
    name: 'Deep Star Maps 2020 · NASA/Goddard Space Flight Center Scientific Visualization Studio · Gaia DR2: ESA/Gaia/DPAC',
    licence: 'CC BY-NC 3.0 IGO · map re-projected and re-encoded',
    also: [{ role: 'Stars', name: 'HYG database v4.4 · astronexus, codeberg.org/astronexus/hyg', provenance: 'observed', licence: 'CC BY-SA 4.0 · stars to mag 6.5 derived' }],
  },
  gibs: { role: 'Surface', licence: 'NASA Open Data' },
  // LOT 78: the VIIRS day (tour parameter surface=viirs); the GIBS acknowledgement in its essential form.
  gibsViirs: { role: 'Surface, yesterday', name: 'VIIRS NOAA-21 / NOAA-20 Corrected Reflectance True Color · NASA GIBS', licence: "NASA Open Data · imagery from NASA's Global Imagery Browse Services (GIBS), part of NASA's ESDIS" },
  eonet: { role: 'Event', licence: 'NASA Open Data', provenance: 'reported' }, // LOT 77: as the typed line (the registry says observed)
  etopo: { role: 'Relief', name: 'NOAA ETOPO 2022 · NOAA National Centers for Environmental Information', licence: 'NOAA public domain' },
  terrariumTiles: { role: 'Relief, near', name: 'AWS Terrain Tiles (Terrarium)', licence: 'Mapzen; 3DEP, GMTED2010, SRTM: USGS; ETOPO1: NOAA' },
  himalayaPeaks: { role: 'Peaks', name: 'Eight-thousanders, reference list', licence: 'Wikidata CC0 · OpenStreetMap ODbL' },
  sentinel2L2a: { role: 'Image', name: 'Sentinel-2 L2A', licence: 'Copernicus Sentinel data terms' }, // the notice, with its year, follows the name
  himalayaTerrainGlo30: {
    role: 'Relief', name: 'Copernicus DEM GLO-30',
    licence: 'produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved',
  },
  everestRoutesOsm: { role: 'Routes & camps', name: 'OpenStreetMap · © OpenStreetMap contributors', licence: 'ODbL, openstreetmap.org/copyright', also: [{ role: 'Camp elevations', name: 'Alan Arnette (Everest FAQ), OpenStreetMap', provenance: 'reported' }] },
  alpha: { role: 'Model', name: 'AlphaFold DB · EMBL-EBI', licence: 'CC BY 4.0' },
  alphaPae: { role: 'Error', name: 'AlphaFold DB predicted aligned error', licence: 'CC BY 4.0' },
  uniprot: { role: 'Annotation', licence: 'CC BY 4.0' },
  pdbe: { role: 'Structures', name: 'PDBe · Protein Data Bank in Europe', licence: 'PDB data CC0 1.0 · PDBe API terms of use' },
});
const licenceOf = (id) => ROLL_CREDITS[id]?.licence || (DEV_SOURCES[id] ? null : tourSource(id)?.license || null);
const provenanceOf = (id, frame) => frame?.sources?.find((x) => x.id === id)?.provenance || DEV_SOURCES[id]?.provenance || tourSource(id)?.provenance || null;
/** "Role: text" -> { role, text } (the scenario's Methods and Algorithms lines). */
export const splitRole = (line) => { const k = line.indexOf(': '); return k > 0 ? { role: line.slice(0, k), text: line.slice(k + 2) } : { role: '', text: line }; };

export function rollBlocks({ shown, credits, recordedAt, simulatedAt = null, observatories, shotOn = 'not reported', captureFps = 60 }) {
  const seen = citedSources(shown);
  const frameOf = new Map();
  for (const { beat, frame } of shown) for (const id of beatSourcesOf(beat, frame)) if (!frameOf.has(id)) frameOf.set(id, frame);
  const rowsOf = (s) => {
    const c = ROLL_CREDITS[s.id] || {};
    const word = PROVENANCE_WORD[c.provenance || provenanceOf(s.id, frameOf.get(s.id))]; // LOT 77: the tour's word where it is given
    const year = s.title.match(/: contains modified Copernicus Sentinel data \d{4}$/)?.[0] || ''; // LOT 71: the Copernicus notice of an image on screen
    const name = `${c.name || s.title.slice(0, s.title.length - year.length)}${year}`;
    const rows = [{ role: c.role || 'Source', text: `${name}${word ? ` · ${word}` : ''}${s.degraded ? ' †' : ''}`, licence: licenceOf(s.id) }];
    for (const a of c.also || []) rows.push({ role: a.role, text: `${a.name} · ${PROVENANCE_WORD[a.provenance]}`, licence: a.licence || null });
    return rows;
  };
  const blocks = [];
  if (simulatedAt) blocks.push({ kind: 'note', lines: [`${SIMULATED_LABEL} · scene time set to ${utcDate(simulatedAt)} ${utcTime(simulatedAt)} UTC, not the time of the recording`] });
  for (const [module, head] of Object.entries(ROLL_CHAPTERS)) {
    const rows = [...seen.values()].filter((x) => x.module === module).flatMap(rowsOf);
    if (rows.length) blocks.push({ kind: 'chapter', id: module, head, rows });
  }
  const other = [...seen.values()].filter((x) => !ROLL_CHAPTERS[x.module]);
  if (other.length) blocks.push({ kind: 'chapter', id: 'other', head: 'Sources', rows: other.flatMap(rowsOf) });
  if ([...seen.values()].some((x) => x.degraded)) blocks.push({ kind: 'note', lines: ['† not fully available during this recording'] });
  blocks.push({ kind: 'line', text: constellationLine(observatories) });
  const fillCredit = (t) => t.replace('{shotOn}', shotOn).replace('{captureFps}', String(captureFps));
  for (const [k, head] of Object.entries(ROLL_SECTIONS)) {
    if (!credits[k]?.length) continue;
    if (k === 'filmed') blocks.push({ kind: 'section', id: k, head, lines: credits[k].map((t) => ({ kind: k, text: fillCredit(t) })) });
    else blocks.push({ kind: 'section', id: k, head, rows: credits[k].map((t) => splitRole(fillCredit(t))) });
  }
  blocks.push({ kind: 'line', text: credits.score });
  blocks.push({ kind: 'line', text: `Recorded ${utcDate(recordedAt)} · ${utcTime(recordedAt)} UTC` });
  return blocks;
}

/** Every text of the roll, one string per line (tests, reports). */
export const rollText = (blocks) => blocks.flatMap((b) => [b.head, b.text, ...(b.lines || []).map((l) => (typeof l === 'string' ? l : l.text)), ...(b.rows || []).flatMap((r) => [r.role, r.text, r.licence])].filter(Boolean));
