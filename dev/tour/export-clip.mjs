// LOT 63: the recorded WebM (or the proxy's MP4) -> an MP4 for Instagram / Facebook: H.264 + AAC, constant 30 fps, the
// first frame at the first instant of the score (found by correlating the recorded sound with the score's samples), the
// length of the scenario (score + silent tail). Local only: FFmpeg on PATH, no network.
// Usage: node dev/tour/export-clip.mjs <clip.webm> [--out dev/tour/exports]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { exportPolicy, SIMULATED_SUFFIX } from './simulated-time.js';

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

/** The FFmpeg arguments of the final file (also the documented command). */
export function cfrArgs({ input, output, offsetSec, durationSec, width, height, fps = 30 }) {
  return ['-nostdin', '-hide_banner', '-loglevel', 'warning', '-y', '-i', input,
    '-filter_complex', `[0:v]trim=start=${offsetSec.toFixed(6)},setpts=PTS-${offsetSec.toFixed(6)}/TB,fps=${fps}:start_time=0,tpad=stop_mode=clone:stop_duration=3,scale=${width}:${height}:flags=lanczos,setsar=1[v];[0:a]aresample=48000:async=1:first_pts=0,atrim=start=${offsetSec.toFixed(6)},asetpts=PTS-STARTPTS,apad[a]`,
    '-map', '[v]', '-map', '[a]', '-t', String(durationSec), '-fps_mode', 'cfr', '-r', String(fps),
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-g', String(fps * 2),
    '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-movflags', '+faststart', output];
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
  const outDir = rest[0] === '--out' ? rest[1] : path.join(DIR, 'exports');
  const name = exportName(input, tailOf(input)); // before anything is written
  fs.mkdirSync(outDir, { recursive: true });
  const scenario = JSON.parse(fs.readFileSync(path.join(DIR, 'scenario.json'), 'utf8'));
  const durationSec = Math.round((scenario.audio.durationSec + (scenario.tailSec || 0)) * 30) / 30;
  const probe = JSON.parse(run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'json', input])).streams[0];
  const size = probe.width >= probe.height ? { width: 1920, height: 1080 } : { width: 1080, height: 1920 };
  const found = scoreOffset(input, path.join(DIR, scenario.audio.file));
  if (found.correlation < 0.5) throw new Error(`the score was not found in the recording (correlation ${found.correlation.toFixed(3)})`);
  const output = path.join(outDir, name);
  const args = cfrArgs({ input, output, offsetSec: found.offsetSec, durationSec, ...size });
  const r = spawnSync('ffmpeg', args, { stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
  console.log(JSON.stringify({ output, bytes: fs.statSync(output).size, ...found, durationSec, source: probe, command: `ffmpeg ${args.map((a) => (/[\s;[\]]/.test(a) ? `"${a}"` : a)).join(' ')}` }, null, 1));
}
