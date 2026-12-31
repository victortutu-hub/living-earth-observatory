// LOT 63: the recorded WebM (or the proxy's MP4) -> an MP4 for Instagram / Facebook: H.264 + AAC, constant 30 fps, the
// first frame at the first instant of the score (found by correlating the recorded sound with the score's samples), the
// length of the scenario (score + silent tail). Local only: FFmpeg on PATH, no network.
// LOT 74: the final file (a recording WITHOUT simulated time) is "trimmed to the score and encoded, no other edits" by construction:
// the export refuses it (error, no file) if its end would be padded with cloned frames (the recording too short) or if the picture
// would be scaled (captured size != output size: 9:16 only with the monitor turned, a native 1080x1920 capture). A -simulated
// development export may still pad and scale; it says how many frames were cloned and by what factor it scaled. The captured frames
// are timed on the capture's own 60 Hz grid and the start (sound and picture together) moved earlier by under 1/60 s, so each sits
// inside a 30 frames/s slot (frameGrid): the timestamps' jitter no longer picks a neighbouring frame.
// LOT 76: then the exported MP4's credits are checked (clip-check.mjs): the lowest raw contrast of the scrolling text (at least 4.5)
// and the encoder's dashes on the 16 px block grid (none). Reported ("check") and warned on stderr ("WARNING ... re-record"); the
// file is kept and the exit code stays 0 - the decision to record again is the operator's.
// TOUR-FIX-02: a recording carries the report of its own run (dev/tour/readiness.js): one that says "Do not use this clip" (a scene missing,
// late or without its main layer, another size) is refused, final or not; a final one without a report is refused too, unless it was
// recorded before TOUR-FIX-02 and accepted by name with --without-report (said in the output as "report": null).
// Usage: node dev/tour/export-clip.mjs <clip.webm> [--out dev/tour/exports] [--without-report]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { exportPolicy, SIMULATED_SUFFIX } from './simulated-time.js';
import { clipEndSec } from './scenario.js';
import { checkClip } from './clip-check.mjs';
import { readClipReport, REPORT_TAIL, reportRefusal } from './readiness.js';

const DIR = path.dirname(fileURLToPath(import.meta.url));

/** Lag (samples) of `ref` inside `rec`, 0..maxLag, and the normalised correlation there. */
export function bestLag(rec, ref, maxLag, { from = 0 } = {}) {
  let best = { lag: from, r: -Infinity };
  for (let lag = from; lag <= maxLag; lag++) {
    const n = Math.min(ref.length, rec.length - lag);
    if (n < 2) break;
    let xy = 0; let xx = 0; let yy = 0;
    for (let i = 0; i < n; i++) { const a = rec[lag + i]; const b = ref[i]; xy += a * b; xx += a * a; yy += b * b; }
    const r = xx && yy ? xy / Math.sqrt(xx * yy) : 0;
    if (r > best.r) best = { lag, r };
  }
  return best;
}

/** LOT 67: the name of the MP4; refuses (throws) a recording with simulated time whose name does not say so. */
export function exportName(input, tail) {
  const { simulated } = exportPolicy(path.basename(input), tail);
  const base = path.basename(input).replace(/\.(webm|mp4)$/i, '');
  return simulated ? `${base.replace(/-simulated(?=-|$)/, '')}-30cfr${SIMULATED_SUFFIX}.mp4` : `${base}-30cfr.mp4`;
}
/** The last bytes of a file. */
export function tailOf(file, n = 4096) {
  const fd = fs.openSync(file, 'r');
  try { const size = fs.fstatSync(fd).size; const b = Buffer.alloc(Math.min(n, size)); fs.readSync(fd, b, 0, b.length, size - b.length); return b; } finally { fs.closeSync(fd); }
}

/** LOT 77: the frame grid is a repair of a regular capture (60 frames/s, a few late or lost): beyond this many runs on it the capture
 *  itself is irregular (v6 1037Z, 9:16 in a landscape window: ~40 frames/s, 1542 runs - and an FFmpeg expression of 1542 nested
 *  if(), too long for the Windows command line, ENAMETOOLONG). A final file refuses it; a -simulated one keeps the plain timestamps. */
export const GRID_MAX_SEGMENTS = 200;
export function gridProblem({ segments, frames, durationSec, final }) {
  if (!(segments > GRID_MAX_SEGMENTS)) return null;
  const fps = frames && durationSec ? ` (${(frames / durationSec).toFixed(1)} frames/s captured)` : '';
  return final ? `the capture is irregular: ${segments} runs on the 60 Hz frame grid${fps}, at most ${GRID_MAX_SEGMENTS}: record again`
    : `irregular capture, ${segments} runs on the frame grid${fps}: the frame grid is not applied, plain timestamps`;
}

/** The FFmpeg arguments of the final file (also the documented command). */
export function cfrArgs({ input, output, offsetSec, durationSec, width, height, fps = 30, ptsExpr = null }) {
  return ['-nostdin', '-hide_banner', '-loglevel', 'warning', '-y', '-i', input,
    '-filter_complex', `[0:v]${ptsExpr ? `setpts='${ptsExpr}',` : ''}trim=start=${offsetSec.toFixed(6)},setpts=PTS-${offsetSec.toFixed(6)}/TB,fps=${fps}:start_time=0,tpad=stop_mode=clone:stop_duration=3,scale=${width}:${height}:flags=lanczos,setsar=1[v];[0:a]aresample=48000:async=1:first_pts=0,atrim=start=${offsetSec.toFixed(6)},asetpts=PTS-STARTPTS,apad[a]`,
    '-map', '[v]', '-map', '[a]', '-t', String(durationSec), '-fps_mode', 'cfr', '-r', String(fps),
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-g', String(fps * 2),
    '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-movflags', '+faststart', output];
}

/**
 * LOT 74: what the export would change beyond trimming and encoding: frames cloned at the end (the recording's last frame, from the
 * score's first instant, short of `durationSec`) and the scale of the picture. Final file: both must be none (`problems` empty).
 */
export function exportEdits({ captured, output, lastFrameSec, offsetSec, durationSec, fps = 30, final }) {
  const available = Math.floor((lastFrameSec - offsetSec) * fps + 1e-6) + 1; // output frames with a frame of their own
  const clonedFrames = Math.max(0, Math.round(durationSec * fps) - available);
  const scale = { x: output.width / captured.width, y: output.height / captured.height };
  const scaled = captured.width !== output.width || captured.height !== output.height;
  const problems = [];
  if (final && scaled) problems.push(`the picture would be scaled ${captured.width}x${captured.height} -> ${output.width}x${output.height}: a final file is captured at its own size (9:16: the monitor turned, 1080x1920)`);
  if (final && clonedFrames > 0) problems.push(`the end would be padded with ${clonedFrames} cloned frame(s): the recording is too short for ${durationSec} s`);
  return { clonedFrames, scale, scaled, problems };
}

/**
 * LOT 74: the 60 frames/s capture placed on its own 60 Hz grid, then on the 30 frames/s grid of the file. FFmpeg's fps filter gives
 * each output frame the captured frame of its slot, by its timestamp; the capture's timestamps jitter (1-2 ms, now and then ~10 ms)
 * while its pictures do not (the page draws one step per displayed frame): a frame near the edge of a slot fell in one or the
 * other, and the roll stepped 3 + 9 px for 6 + 6. So:
 * - each captured frame gets its place on the grid fitted to the timestamps (a line slot -> time over the clip; 59.999 Hz here): the
 *   nearest place, a late frame (its place taken by the next one, the one before it empty) back to its own; a lost frame stays lost
 *   (its place empty: the slot shows the frame before, as before). Pictures are not touched, only their times (`maxMoveMs`).
 * - the start is moved earlier by `shiftSec` (under 1/60 s, sound and picture together: their sync is untouched) so that the
 *   captured frames sit at a quarter and three quarters of the 30 frames/s slots, 8.3 ms from each edge.
 * `ptsExpr`: the new times for FFmpeg's setpts, by frame number (N), piecewise.
 */
export function frameGrid({ pts, offsetSec, durationSec, fps = 30 }) {
  const rate = 2 * fps;
  const n = pts.length;
  const inClip = [];
  for (let i = 0; i < n; i++) if (pts[i] >= offsetSec && pts[i] <= offsetSec + durationSec) inClip.push(i);
  if (inClip.length < 2) return { shiftSec: 0, offsetSec, ptsExpr: null, maxMoveMs: 0, repaired: 0, segments: 0, rateHz: null, frames: inClip.length };
  // the grid: the frames' phase on 60 Hz (circular mean), their slots, then the line slot -> time (least squares over the clip)
  let sx = 0; let sy = 0;
  for (const i of inClip) { const a = 2 * Math.PI * (pts[i] * rate); sx += Math.cos(a); sy += Math.sin(a); }
  const phi = Math.atan2(sy, sx) / (2 * Math.PI);
  let slot = pts.map((t) => Math.round(t * rate - phi));
  let mk = 0; let mt = 0;
  for (const i of inClip) { mk += slot[i]; mt += pts[i]; }
  mk /= inClip.length; mt /= inClip.length;
  let skk = 0; let skt = 0;
  for (const i of inClip) { skk += (slot[i] - mk) ** 2; skt += (slot[i] - mk) * (pts[i] - mt); }
  const a = skt / skk; const b = mt - a * mk; // time = a * slot + b
  slot = pts.map((t) => Math.round((t - b) / a));
  let repaired = 0;
  for (let i = 1; i < n; i++) {
    if (slot[i] > slot[i - 1]) continue;
    if (i >= 2 && slot[i - 1] - 1 > slot[i - 2]) slot[i - 1] -= 1; // late: back to its own place, left empty
    if (slot[i] <= slot[i - 1]) slot[i] = slot[i - 1] + 1; // early (or a run of them): to the next place
    repaired++;
  }
  let maxMove = 0;
  for (const i of inClip) maxMove = Math.max(maxMove, Math.abs(a * slot[i] + b - pts[i]));
  // the frames at the middle of the capture's frame period counted from the (earlier) start: a quarter / three quarters of a slot
  const q = ((((b - offsetSec) / a) % 1) + 1) % 1;
  let s = ((0.5 - q) % 1 + 1) % 1;
  if (offsetSec - s * a < 0) s -= 1;
  const shiftSec = s * a;
  // setpts: time = b + a * (N + d), d constant between lost or moved frames
  const segs = [];
  for (let i = 0; i < n; i++) { const d = slot[i] - i; if (!segs.length || segs.at(-1).d !== d) segs.push({ from: i, d }); }
  const term = (d) => `(${b.toFixed(9)}+${a.toFixed(12)}*(N+${d}))/TB`;
  let ptsExpr = term(segs.at(-1).d);
  for (let k = segs.length - 2; k >= 0; k--) ptsExpr = `if(lt(N,${segs[k + 1].from}),${term(segs[k].d)},${ptsExpr})`;
  return { shiftSec, offsetSec: offsetSec - shiftSec, ptsExpr, slots: slot, grid: { a, b }, lastFrameSec: a * slot[n - 1] + b, maxMoveMs: +(maxMove * 1000).toFixed(2), repaired, segments: segs.length, rateHz: +(1 / a).toFixed(4), frames: inClip.length };
}

function run(cmd, args, options = {}) {
  const r = spawnSync(cmd, args, { maxBuffer: 1 << 30, ...options });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${cmd} exited ${r.status}: ${String(r.stderr).slice(-800)}`);
  return r.stdout;
}
/** Mono float samples at `rate`, on the file's own timeline (silence for a late start). */
export function samples(file, rate, seconds = null) {
  const out = run('ffmpeg', ['-nostdin', '-v', 'error', '-i', file, '-map', '0:a:0', '-af', `aresample=${rate}:async=1:first_pts=0`, '-ac', '1', ...(seconds ? ['-t', String(seconds)] : []), '-f', 'f32le', '-']);
  return new Float32Array(out.buffer.slice(out.byteOffset, out.byteOffset + (out.byteLength & ~3)));
}
/** Where the score starts in the file (s): 2 kHz over the whole score, then 48 kHz over 10 s around it. */
export function scoreOffset(file, score, maxSec = 8) {
  const coarse = bestLag(samples(file, 2000), samples(score, 2000), maxSec * 2000);
  const centre = (coarse.lag / 2000) * 48000;
  const rec = samples(file, 48000, maxSec + 40).subarray(20 * 48000);
  const ref = samples(score, 48000, 40).subarray(20 * 48000, 30 * 48000);
  const fine = bestLag(rec, ref, Math.round(centre) + 48, { from: Math.max(0, Math.round(centre) - 48) });
  return { offsetSec: fine.lag / 48000, correlation: coarse.r, fineCorrelation: fine.r };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [input, ...rest] = process.argv.slice(2);
  if (!input) { console.error('usage: node dev/tour/export-clip.mjs <clip.webm> [--out <dir>]'); process.exit(2); }
  const outDir = rest.includes('--out') ? rest[rest.indexOf('--out') + 1] : path.join(DIR, 'exports');
  const name = exportName(input, tailOf(input)); // before anything is written
  const final = !name.endsWith(`${SIMULATED_SUFFIX}.mp4`);
  const scenario = JSON.parse(fs.readFileSync(path.join(DIR, 'scenario.json'), 'utf8'));
  const probe = JSON.parse(run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'json', input])).streams[0];
  const size = probe.width >= probe.height ? { width: 1920, height: 1080 } : { width: 1080, height: 1920 };
  const format = size.width > size.height ? '16x9' : '9x16';
  const durationSec = Math.round(clipEndSec(scenario, format) * 30) / 30;
  const fail = (problems) => { console.error(`export refused (${final ? 'final' : 'simulated'} file, ${path.basename(input)}):\n- ${problems.join('\n- ')}`); process.exit(3); };
  const sizeCheck = exportEdits({ captured: probe, output: size, lastFrameSec: Infinity, offsetSec: 0, durationSec, final });
  if (sizeCheck.problems.length) fail(sizeCheck.problems); // before the score is searched, nothing written
  let report = null; // TOUR-FIX-02
  try { report = readClipReport(tailOf(input, REPORT_TAIL), fs.statSync(input).size); } catch (error) { fail([error.message]); }
  const refused = reportRefusal(report, { final, allowMissing: rest.includes('--without-report') });
  if (refused.length) fail(refused);
  const found = scoreOffset(input, path.join(DIR, scenario.audio.file));
  if (found.correlation < 0.5) throw new Error(`the score was not found in the recording (correlation ${found.correlation.toFixed(3)})`);
  const pts = String(run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', input])).trim().split(/\r?\n/).map(Number).filter(Number.isFinite);
  const grid = frameGrid({ pts, offsetSec: found.offsetSec, durationSec });
  const edits = exportEdits({ captured: probe, output: size, lastFrameSec: grid.lastFrameSec ?? Math.max(...pts), offsetSec: grid.offsetSec, durationSec, final });
  if (edits.problems.length) fail(edits.problems);
  const irregular = gridProblem({ segments: grid.segments, frames: grid.frames, durationSec, final }); // LOT 77
  if (irregular && final) fail([irregular]);
  if (irregular) grid.ptsExpr = null;
  const gridInfo = { shiftMs: +(grid.shiftSec * 1000).toFixed(2), rateHz: grid.rateHz, maxMoveMs: grid.maxMoveMs, repaired: grid.repaired, segments: grid.segments, ...(irregular ? { note: irregular } : {}) };
  console.log(JSON.stringify({ final, clonedFrames: edits.clonedFrames, scale: edits.scale, scaled: edits.scaled, grid: gridInfo }));
  fs.mkdirSync(outDir, { recursive: true });
  const output = path.join(outDir, name);
  const args = cfrArgs({ input, output, offsetSec: grid.offsetSec, durationSec, ...size, ptsExpr: grid.ptsExpr });
  const r = spawnSync('ffmpeg', args, { stdio: 'inherit' });
  if (r.error) { console.error(`ffmpeg could not be started: ${r.error.code || ''} ${r.error.message}`); process.exit(1); } // LOT 77: was silent
  if (r.status !== 0) process.exit(r.status ?? 1);
  const check = await checkClip(output, { scenario, format, ...size });
  console.log(JSON.stringify({ output, bytes: fs.statSync(output).size, ...found, startSec: grid.offsetSec, grid: gridInfo, durationSec, final, report: report && { usable: report.usable, recordedAt: report.recordedAt, eonet: report.eonet }, clonedFrames: edits.clonedFrames, scale: edits.scale, source: probe, check, command: `ffmpeg ${args.map((a) => (/[\s;[\]]/.test(a) ? `"${a}"` : a)).join(' ')}` }, null, 1));
  for (const w of check.warnings || []) console.error(`WARNING (${path.basename(output)}): ${w}`);
  if (check.ok) console.error(`credits checked: contrast at least ${check.contrast.min} (raw), no encoder dashes`);
}
