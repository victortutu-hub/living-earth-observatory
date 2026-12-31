// TOUR-FIX-02: when a run may start, and whether its clip may be used. A recording of 31 December (1013Z) started without Living
// Earth's events, without Everest and with the protein late: the preroll answered for the first module only.
//   - before: every module of the preroll is ready AND shows what its shot says (confirmReady: Living Earth has the EONET events, the
//     event of the pre-flight among them, and its surface; Everest has the 10 m image; the main layer of the caption is on screen);
//   - after: every scene was on screen in time with its main layer and the event of the pre-flight (clipProblems); the answer is
//     written inside the .webm itself (reportBytes) and read by export-clip.mjs (readClipReport), which refuses a clip not usable.
import { pendingSourcesOf, primaryProblem } from './captions.js';
import { sizeWarning } from './stage-size.js';

export const CONFIRM_LIMITS = Object.freeze({ limitMs: 60000, everyMs: 500 });
export const LATE_SEC = 2; // from a cut to its picture: 0.94 s at most in the runs of TOUR-FIX-01 (the dip before the Himalaya)
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** What a module still lacks for its shot: { text, settled } (settled: waiting does not change it), or null. */
export function readinessProblem(beat, frame, { pinnedEonet = null } = {}) {
  const lacks = (text, settled = false) => ({ text, settled });
  if (!frame) return lacks('no answer from the page');
  if (beat.module === 'living-earth') {
    const eonet = frame.scene?.eonet;
    if (!eonet?.chosen || pendingSourcesOf(frame).includes('eonet')) return lacks(`the EONET events have not arrived (${eonet?.status ?? 'no state'})`);
    const answer = frame.sources?.find((s) => s.id === 'eonet')?.status;
    if (['stale', 'fallback', 'offline'].includes(answer?.state)) return lacks(`the EONET answer is not a new one (${answer.state}${answer.updated ? `, received ${answer.updated}` : ''})`);
    if (pinnedEonet && eonet.chosen.id !== pinnedEonet) return lacks(`the event of the pre-flight (${pinnedEonet}) is not among the EONET events: reload the page and run Pre-flight again`, true);
    const gibs = frame.sources?.find((s) => s.id === 'gibs')?.status;
    if (gibs?.state !== 'ready') return lacks(`the surface image (GIBS) is not loaded (${gibs?.reason || gibs?.value || 'no state'})`);
    const day = frame.scene?.observedSurface;
    if (day?.source === 'viirs' && day.kind !== 'ready') return lacks(`the VIIRS day is not on the globe (${day.reason || day.kind})`);
  }
  if (beat.preset === 'everest-observed' && frame.scene?.image?.res !== 10) return lacks(`the 10 m Sentinel-2 image is not shown (${frame.scene?.image?.error || `${frame.scene?.image?.res ?? 'no'} m`})`, true);
  const main = beat.caption?.primary ? primaryProblem(beat.caption.primary, frame) : null;
  return main ? lacks(`its main layer is not on screen (${main})`) : null;
}

/** After a module's own "ready": asks its page again until nothing is lacking, or the limit. -> the result, ok false with the reason. */
export async function confirmReady({ slot, beat, result, pinnedEonet = null, limits = CONFIRM_LIMITS, now = () => performance.now() }) {
  if (!result.ok) return result;
  const began = now(); let frame = result.frame;
  for (;;) {
    const problem = readinessProblem(beat, frame, { pinnedEonet });
    if (!problem) return { ...result, frame };
    if (problem.settled || now() - began >= limits.limitMs) return { ok: false, error: problem.text, frame };
    await wait(limits.everyMs);
    try { frame = await slot.frameState(); } catch { /* a busy page: asked again until the limit */ }
  }
}

const MARK = Object.freeze({ ready: 'ready', loading: 'waiting', failed: 'NOT READY' });
/** The screen of the preroll: one line for each module. */
export function prerollText(rows) {
  return ['Preparing the scenes. The music starts when all of them are ready.', '',
    ...rows.map((r) => `${r.title}: ${MARK[r.state]}${r.state === 'loading' ? `, ${Math.round(r.seconds)} s` : ''}${r.error ? ` - ${r.error}` : ''}`)].join('\n');
}
/** Why nothing was started. */
export function prerollRefusal(rows, { recording = true } = {}) {
  return [`${recording ? 'Not recorded' : 'Not started'}: a scene is not ready.`, '',
    ...rows.filter((r) => r.state !== 'ready').map((r) => `${r.title}: ${r.error || 'not ready'} (after ${Math.round(r.seconds)} s)`),
    '', `${recording ? 'Nothing was saved. ' : ''}Try again prepares the scenes once more; the pre-flight stays valid for 30 minutes.`].join('\n');
}

const NAMES = Object.freeze({ schickard: 'Moon, Schickard', flight: 'Flight from the Moon', terminator: 'Earth, day-night line', 'eonet-event': 'EONET event', 'himalaya-descent': 'Himalaya', 'everest-observed': 'Everest', 'p53-confidence': 'Protein p53' });
export const sceneName = (row) => NAMES[row.preset] || `${row.module}${row.preset ? ` ${row.preset}` : ''}`;

/** Everything that makes a finished run unusable, one sentence each, the scene named. `report`: director.report(). */
export function clipProblems(report, { size = null, pinnedEonet = null } = {}) {
  const out = [];
  for (const r of report.rows) {
    if (r.module.startsWith('card:')) continue;
    const say = (text) => out.push(`${sceneName(r)} (${r.t0} s): ${text}`);
    if (r.shownAt === null) { say(`not shown${r.error ? ` - ${r.error}` : ''}`); continue; }
    if (r.missed || r.shownAt - r.cutAt > LATE_SEC) say(`shown ${(r.shownAt - r.t0).toFixed(1)} s late`);
    if (r.error) say(r.error);
    if (r.mainLayer?.bad) say(`its main layer was not on screen in ${r.mainLayer.bad} of ${r.mainLayer.frames} checks (${r.mainLayer.problem})`);
    if (r.preset === 'eonet-event' && !r.eonet) say('no event in the picture');
    else if (r.preset === 'eonet-event' && pinnedEonet && r.eonet !== pinnedEonet) say(`another event than the one of the pre-flight (${r.eonet}, not ${pinnedEonet})`);
  }
  if (report.events.find((e) => e.type === 'end')?.reason !== 'completed') out.push('the run did not reach its end');
  if (size && !size.kept) out.push(...sizeWarning(size).split('\n').slice(1));
  return out;
}
export const clipWarning = (problems) => ['Do not use this clip: record again.', '', ...problems].join('\n');

// ---- the report inside the recording: an EBML Void element at its end (as the mark of LOT 67): players and FFmpeg skip it. One file: it
// cannot be lost, or taken for another clip's, as a second download could (and the browser asks nothing about several downloads).
export const CLIP_REPORT_MARK = 'LUMI-TOUR-CLIP-REPORT ';
export const REPORT_TAIL = 32768; // the last bytes of a file to look in
const REPORT_LIMIT = 16000; // under the 2^14 - 2 of a two-byte size
export function reportBytes(report) {
  const encode = (r) => new TextEncoder().encode(`${CLIP_REPORT_MARK}${JSON.stringify(r)}`);
  let text = encode(report);
  if (text.length > REPORT_LIMIT) text = encode({ usable: report.usable, recordedBytes: report.recordedBytes, recordedAt: report.recordedAt, problems: [...report.problems.slice(0, 5).map((p) => p.slice(0, 200)), '(shortened)'] });
  return Uint8Array.from([0xec, 0x40 | (text.length >> 8), text.length & 0xff, ...text]);
}
/** The report at the end of a file (`tail`: its last bytes; `fileBytes`: its length), or null without one. A damaged one throws. */
export function readClipReport(tail, fileBytes) {
  const at = new TextDecoder('latin1').decode(tail).lastIndexOf(CLIP_REPORT_MARK);
  if (at < 3) return null;
  const length = ((tail[at - 2] & 0x3f) << 8) | tail[at - 1];
  if (at + length > tail.length) throw new Error('the report inside the clip is cut: the file is incomplete');
  const report = JSON.parse(new TextDecoder().decode(tail.subarray(at + CLIP_REPORT_MARK.length, at + length)));
  if (report.recordedBytes !== fileBytes - tail.length + at - 3) throw new Error('the report inside the clip is not of this recording (its length differs)');
  return report;
}
/** Why the export refuses a clip, [] when it does not. Without a report: only a -simulated clip passes, or one made before TOUR-FIX-02
 *  and accepted by name (--without-report). A report that says no is never overruled. */
export function reportRefusal(report, { final, allowMissing = false }) {
  if (!report) return final && !allowMissing ? ['the clip carries no report of its run (recorded before TOUR-FIX-02, or changed by another program): record again; --without-report accepts it, once every scene was looked at'] : [];
  return report.usable === true ? [] : ['the page said "Do not use this clip" when it was recorded', ...(report.problems || [])];
}
