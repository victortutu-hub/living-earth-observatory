// LOT 59: the tour scenario - schema and validator. Style (owner, LOTs 59-63): an observational documentary, not an
// advertisement. On-screen text is a field note: date, UTC time, place, source, provenance. No slogans, no sales
// adjectives, no calls to action (the forbidden list below is enforced, case-insensitive, whole words).
//
// { version: 1,
//   audio: { file, durationSec, sha256 },
//   formats: { main: '16:9', variant: '9:16 (a second run)' },
//   credits: { score },
//   tailSec?: silence after the score, the end card held still (LOT 63; 0-10, needs card:end as the last beat),
//   release?: { at, stepSec } (LOT 73): every module prepared before the music and kept until `at` (on a card, after the last
//     observatory beat), then destroyed one every stepSec (0.2-3 s); see dev/tour/director.js,
//   beats: [{ t0, t1, module, preset, caption: { en }, sources: [ids], transition, signature? }] }
// module: an observatory (living-earth | living-himalaya | living-protein) or a card (card:constellation | card:end).
// transition: 'none' (the first beat, or the same module and preset), 'dip' (the same module, another preset),
// 'move' (LOT 60: the same module, another preset, no fade - the camera moves on screen), 'crossfade' (another module
// or a card). Beats are contiguous from 0 to the audio duration, with no overlap.
// chrome (LOT 60, observatory beats, optional): { mode: 'none' | 'default', labels } - default { mode: 'none' }: the
// page's own interface hidden, the scene alone (labels: keep the scene labels, e.g. Himalaya summit names).
// leadSec (LOT 62, observatory beats entered by a crossfade, optional): seconds before the cut at which the module starts
// hidden (1-14; default TOUR_TIMING.leadSec).
// preroll, still (LOT 71, observatory beats entered by a crossfade, optional): see dev/tour/director.js.
// match (LOT 67, a crossfade between observatories, optional): true = the two views coincide; the new one appears over the old
// one in TOUR_TIMING.matchSec, the old one staying whole beneath.
// caption.rows (LOT 67, observatory beats, optional): the lines under the caption, instead of one line per cited source.
// caption.notes (LOT 71, optional): [{ source, text }], lines about a cited source.
// Caption placeholders: {sunAlt}, {earthLit} and {realSky} (the Moon: the Sun's height at the site, the Earth's lit fraction, the sky with its status), {recDate} {recTime} (the recording, every beat), {sceneDate} {sceneTime} (an observatory with a
// scene time: Earth, Himalaya), {eonetEvent} and {terminator} (Earth), {sentinelImage} and {skyRegime}
// (Himalaya), {proteinColour} (Protein), {constellation} (card:constellation).
// LOT 74 (documentary form): with card:roll as the last beat, the caption of an observatory beat is ONE typed line - place ·
// date · UTC time · provenance (observed | reconstructed | computed | predicted | interpretive; {eonetObserved} - LOT 77: its word is reported - and {sentinelWhen}
// carry their own), or the camera flight ("time compressed"); caption.detail is the former observation line and goes, with the
// rows / sources / notes, to the roll; caption.primary (a cited source, or the cited layers that take turns on screen - LOT 76) is the layer the provenance word describes - shown as
// "fallback" when that source is not available. card:roll = the credits scrolled over the constellation, after the score:
//   roll: { sec: { '16x9', '9x16' } (the scroll, per format), finalSec (3-6, the closing card on black), visibleSec (5-7, each line) }
// The clip ends at roll.t0 + roll.sec[format] + roll.finalSec (clipEndSec): a tail without audio, no tailSec.
// credits.filmed / methods / algorithms: the chapters of the roll (plain lines; {shotOn} and {captureFps} filled from the run).
import { sourceProblem, tourSource } from './dev-sources.js';
import { platformRegistry } from '../../src/core/platform-registry.js';
import { tourPreset } from './tour-presets.js';

export const SCENARIO_VERSION = 1;
export const OBSERVATORY_MODULES = Object.freeze(['living-earth', 'living-himalaya', 'living-protein', 'moon']); // 'moon': LOT 67, dev/ only
export const CARD_MODULES = Object.freeze(['card:constellation', 'card:end', 'card:roll']);
export const PROVENANCE_WORDS = Object.freeze(['observed', 'reconstructed', 'computed', 'predicted', 'interpretive', 'reported']); // LOT 77: reported (EONET)
const SELF_PROVENANCE = Object.freeze(['eonetObserved', 'sentinelWhen']); // placeholders that end with their own provenance word
export const ROLL_FORMATS = Object.freeze(['16x9', '9x16']);
export const TRANSITIONS = Object.freeze(['none', 'dip', 'move', 'crossfade']);
export const DEFAULT_CHROME = Object.freeze({ mode: 'none', labels: false });
const SCENE_TIME_MODULES = Object.freeze(['living-earth', 'living-himalaya', 'moon']);
const PLACEHOLDERS = Object.freeze({
  recDate: () => true,
  recTime: () => true,
  sceneDate: (m) => SCENE_TIME_MODULES.includes(m),
  sceneTime: (m) => SCENE_TIME_MODULES.includes(m),
  eonetEvent: (m) => m === 'living-earth',
  terminator: (m) => m === 'living-earth',
  sentinelImage: (m) => m === 'living-himalaya',
  proteinColour: (m) => m === 'living-protein',
  sunAlt: (m) => m === 'moon',
  earthLit: (m) => m === 'moon',
  realSky: (m) => m === 'moon',
  skyRegime: (m) => m === 'living-himalaya',
  constellation: (m) => m === 'card:constellation',
  eonetObserved: (m) => m === 'living-earth', // LOT 74
  sentinelWhen: (m) => m === 'living-himalaya', // LOT 74
});
const CREDIT_PLACEHOLDERS = Object.freeze(['shotOn', 'captureFps']);

// Sales language and calls to action (owner decision, LOT 59). Whole words / phrases, case-insensitive.
export const FORBIDDEN_WORDS = Object.freeze([
  'visit', 'follow', 'discover', 'explore', 'subscribe', 'click', 'join', 'buy', 'shop', 'sign up', 'learn more',
  'check out', "don't miss", 'do not miss', 'amazing', 'stunning', 'breathtaking', 'incredible', 'unbelievable',
  'revolutionary', 'ultimate', 'epic', 'awesome', 'mind-blowing', 'world-class', 'cutting-edge', 'game-changing',
  'unprecedented', 'best', 'magical', 'spectacular', 'beautiful', 'experience',
]);

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const FORBIDDEN_RE = new RegExp(`(?<![\\w-])(${FORBIDDEN_WORDS.map(escape).join('|')})(?![\\w-])`, 'i');

/** The first forbidden word / phrase in `text`, or null. */
export function forbiddenWordIn(text) {
  const match = FORBIDDEN_RE.exec(String(text || ''));
  return match ? match[1].toLowerCase() : null;
}

export function placeholdersIn(text) {
  return [...String(text || '').matchAll(/\{([A-Za-z]+)\}/g)].map((m) => m[1]);
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const EPS = 1e-6;

/** Returns the problems of a scenario (empty = valid). Each problem: "<where>: <what>". */
export function validateScenario(scenario) {
  const problems = [];
  const add = (where, what) => problems.push(`${where}: ${what}`);
  if (!scenario || typeof scenario !== 'object') return ['scenario: not an object'];
  if (scenario.version !== SCENARIO_VERSION) add('version', `must be ${SCENARIO_VERSION}`);
  const duration = scenario.audio?.durationSec;
  if (!isNum(duration) || duration <= 0) add('audio.durationSec', 'must be a positive number');
  if (typeof scenario.audio?.file !== 'string' || !scenario.audio.file) add('audio.file', 'required');
  if (!/^[0-9a-f]{64}$/.test(scenario.audio?.sha256 || '')) add('audio.sha256', 'must be a SHA-256');
  for (const [where, text] of [['credits.score', scenario.credits?.score]]) {
    if (typeof text !== 'string' || !text) add(where, 'required');
    else if (forbiddenWordIn(text)) add(where, `forbidden word "${forbiddenWordIn(text)}"`);
  }
  for (const k of ['filmed', 'methods', 'algorithms']) { // LOT 74: the chapters of the roll
    const lines = scenario.credits?.[k];
    if (lines === undefined) continue;
    if (!Array.isArray(lines) || !lines.length) { add(`credits.${k}`, 'a list of lines'); continue; }
    lines.forEach((text, j) => {
      if (typeof text !== 'string' || !text.trim()) add(`credits.${k}[${j}]`, 'plain text required');
      else if (forbiddenWordIn(text)) add(`credits.${k}[${j}]`, `forbidden word "${forbiddenWordIn(text)}"`);
      else for (const p of placeholdersIn(text)) if (!CREDIT_PLACEHOLDERS.includes(p)) add(`credits.${k}[${j}]`, `unknown placeholder {${p}}`);
    });
  }
  if (scenario.tailSec !== undefined && (!isNum(scenario.tailSec) || scenario.tailSec < 0 || scenario.tailSec > 10)) add('tailSec', 'must be 0-10');
  const beats = Array.isArray(scenario.beats) ? scenario.beats : [];
  if (!beats.length) add('beats', 'at least one beat');
  const documentary = beats.at(-1)?.module === 'card:roll'; // LOT 74
  if (scenario.release !== undefined) {
    const r = scenario.release; const lastObservatory = beats.filter((b) => OBSERVATORY_MODULES.includes(b.module)).at(-1);
    if (!r || !isNum(r.at) || !isNum(r.stepSec) || r.stepSec < 0.2 || r.stepSec > 3) add('release', '{ at, stepSec } with stepSec 0.2-3');
    else if (lastObservatory && r.at < lastObservatory.t1 + 1) add('release', 'at: after the last observatory beat has faded out');
  }
  beats.forEach((b, i) => {
    const at = `beats[${i}]`;
    if (!isNum(b.t0) || !isNum(b.t1) || b.t1 <= b.t0) { add(at, 't0 < t1 required'); return; }
    if (b.t0 < -EPS) add(at, 't0 before 0');
    if (isNum(duration) && b.t1 > duration + EPS) add(at, `t1 ${b.t1} after the audio end ${duration}`);
    if (i === 0 && Math.abs(b.t0) > EPS) add(at, 'the first beat starts at 0');
    if (i > 0 && isNum(beats[i - 1].t1)) {
      if (b.t0 < beats[i - 1].t1 - EPS) add(at, `overlaps the previous beat (${b.t0} < ${beats[i - 1].t1})`);
      else if (b.t0 > beats[i - 1].t1 + EPS) add(at, `gap after the previous beat (${beats[i - 1].t1} -> ${b.t0})`);
    }
    const isObservatory = OBSERVATORY_MODULES.includes(b.module);
    const isCard = CARD_MODULES.includes(b.module);
    if (!isObservatory && !isCard) add(at, `unknown module ${b.module}`);
    if (isObservatory && !tourPreset(b.module, b.preset)) add(at, `unknown preset ${b.preset} for ${b.module}`);
    if (isCard && b.preset !== null) add(at, 'a card has no preset (null)');
    if (!TRANSITIONS.includes(b.transition)) add(at, `unknown transition ${b.transition}`);
    else {
      const prev = beats[i - 1];
      if (i === 0 && b.transition !== 'none') add(at, 'the first beat has no transition (none)');
      if (prev && prev.module !== b.module && b.transition !== 'crossfade') add(at, 'a change of module needs a crossfade');
      if (prev && prev.module === b.module && b.transition === 'crossfade') add(at, 'the same module cannot crossfade to itself (dip)');
      if (prev && prev.module === b.module && prev.preset !== b.preset && b.transition === 'none') add(at, 'a change of preset needs a dip or a move');
      if (b.transition === 'move' && (!prev || prev.module !== b.module)) add(at, 'a move stays in the same module');
    }
    const rows = b.caption?.rows ?? [];
    if (!Array.isArray(rows) || (rows.length && !isObservatory)) add(at, 'caption.rows must be a list, on an observatory beat');
    const notes = b.caption?.notes ?? [];
    if (!Array.isArray(notes) || notes.some((n) => !n || Object.keys(n).sort().join() !== 'source,text' || !b.sources?.includes(n.source))) add(at, 'caption.notes must be a list of { source, text }, of sources the beat cites');
    if (documentary && isObservatory) { // LOT 74: one typed line
      const en = String(b.caption?.en || '');
      const last = en.split(' · ').at(-1).trim();
      const ends = PROVENANCE_WORDS.includes(last) || SELF_PROVENANCE.some((p) => last === `{${p}}`) || /time compressed$/.test(en);
      if (/\n/.test(en) || !ends) add(at, 'caption.en: one line ending with its provenance (observed | reconstructed | computed | predicted | interpretive | reported) or "time compressed"');
      if (b.caption?.primary !== undefined) { // LOT 76: one source, or the layers that take turns on screen (same provenance)
        const alts = [].concat(b.caption.primary);
        if (!alts.length || alts.some((id) => !b.sources?.includes(id))) add(at, 'caption.primary must be a source the beat cites (or a list of them)');
        else if (new Set(alts.map((id) => tourSource(id)?.provenance)).size !== 1) add(at, 'caption.primary: the layers that take turns must share one provenance');
      }
    }
    if (b.caption?.detail !== undefined && (typeof b.caption.detail !== 'string' || !isObservatory)) add(at, 'caption.detail: text, on an observatory beat');
    for (const text of [b.caption?.en, ...(b.caption?.detail !== undefined ? [b.caption.detail] : []), ...(Array.isArray(rows) ? rows : []), ...(Array.isArray(notes) ? notes.map((n) => n?.text) : [])]) {
      if (typeof text !== 'string' || !text.trim()) { add(at, 'caption.en (and each caption row) required'); continue; }
      const word = forbiddenWordIn(text);
      if (word) add(at, `forbidden word "${word}" in the caption`);
      for (const p of placeholdersIn(text)) {
        if (!PLACEHOLDERS[p]) add(at, `unknown placeholder {${p}}`);
        else if (!PLACEHOLDERS[p](b.module)) add(at, `placeholder {${p}} not available for ${b.module}`);
      }
    }
    if (b.chrome !== undefined) {
      const c = b.chrome;
      const valid = isObservatory && c && typeof c === 'object' && ['none', 'default'].includes(c.mode) && Object.keys(c).every((k) => k === 'mode' || k === 'labels') && (c.labels === undefined || typeof c.labels === 'boolean');
      if (!valid) add(at, 'chrome must be { mode: none | default, labels? } on an observatory beat');
    }
    if (b.leadSec !== undefined && !(isObservatory && b.transition === 'crossfade' && isNum(b.leadSec) && b.leadSec >= 1 && b.leadSec <= 14)) add(at, 'leadSec must be 1-14 on an observatory beat entered by a crossfade');
    for (const k of ['preroll', 'still']) if (b[k] !== undefined && !(b[k] === true && isObservatory && b.transition === 'crossfade' && (k !== 'preroll' || b.leadSec === undefined))) add(at, `${k} is true, on an observatory beat entered by a crossfade (preroll without leadSec)`);
    if (b.match !== undefined && !(b.match === true && b.transition === 'crossfade' && isObservatory && OBSERVATORY_MODULES.includes(beats[i - 1]?.module))) add(at, 'match is true, on a crossfade between observatories');
    if (b.signature !== undefined && (!['card:end', 'card:roll'].includes(b.module) || typeof b.signature !== 'string' || forbiddenWordIn(b.signature))) add(at, 'signature only on card:end or card:roll, plain text');
    if (b.module === 'card:roll') { // LOT 74
      const r = b.roll;
      const ok = r && ROLL_FORMATS.every((f) => isNum(r.sec?.[f]) && r.sec[f] >= 10 && r.sec[f] <= 180) && isNum(r.finalSec) && r.finalSec >= 3 && r.finalSec <= 6 && isNum(r.visibleSec) && r.visibleSec >= 5 && r.visibleSec <= 7;
      if (!ok) add(at, 'roll: { sec: { 16x9, 9x16 } (10-180 s), finalSec (3-6), visibleSec (5-7) }');
      if (b.roll?.sec && isNum(b.roll.sec['16x9']) && b.roll.sec['16x9'] < b.t1 - b.t0) add(at, 'roll: the scroll outlasts the score');
    } else if (b.roll !== undefined) add(at, 'roll only on card:roll');
    if (!Array.isArray(b.sources)) add(at, 'sources must be a list');
    else {
      if (isCard && b.sources.length) add(at, 'a card cites no source');
      const declared = isObservatory ? platformRegistry.getObservatory(b.module)?.sources || [] : [];
      for (const id of b.sources) {
        const problem = isObservatory ? sourceProblem(id, b.module, declared) : null;
        if (problem) add(at, problem);
      }
    }
  });
  for (const card of ['card:end', 'card:roll']) {
    const endIndex = beats.findIndex((b) => b.module === card);
    if (endIndex >= 0 && endIndex !== beats.length - 1) add(`beats[${endIndex}]`, `${card} must be the last beat`);
  }
  if (scenario.tailSec > 0 && beats.at(-1)?.module !== 'card:end') add('tailSec', 'needs card:end as the last beat');
  if (documentary && scenario.tailSec !== undefined) add('tailSec', 'with card:roll the tail is the roll (no tailSec)');
  if (beats.length && isNum(duration) && isNum(beats.at(-1).t1) && Math.abs(beats.at(-1).t1 - duration) > EPS) add('beats', `the last beat ends at ${beats.at(-1).t1}, not at the audio end ${duration}`);
  return problems;
}

/** LOT 74: where the clip ends (s on the score clock): the roll and its closing card, else the score and its silent tail. */
export function clipEndSec(scenario, format = '16x9') {
  const last = scenario.beats.at(-1);
  if (last?.module === 'card:roll') return last.t0 + last.roll.sec[format] + last.roll.finalSec;
  return last.t1 + (scenario.tailSec || 0);
}

// "3 observed · 8 in research · 1 planned": the platform registry, not written by hand (owner wording for live).
const STATUS_WORDS = Object.freeze([['live', 'observed'], ['development', 'in development'], ['research', 'in research'], ['planned', 'planned'], ['archived', 'archived']]);
export function constellationLine(observatories = platformRegistry.observatories) {
  const counts = Object.fromEntries(STATUS_WORDS.map(([s]) => [s, observatories.filter((o) => o.status === s).length]));
  return STATUS_WORDS.filter(([s]) => counts[s] > 0).map(([s, word]) => `${counts[s]} ${word}`).join(' · ');
}
