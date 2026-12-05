// LOT 76: the checks of the exported MP4's credits roll, run by export-clip.mjs after the encode (they report and warn, they do not
// refuse): the lowest contrast of the scrolling text, raw (as encoded, nothing restored), and the encoder's dashes - fragments of
// the scrolling text left on the H.264 16 px block grid when the capture spent too few bits (LOT 74b c5: 3.8 Mbit/s). The same
// measures as the LOT 74 / 75 analysis (tmp/lot74/an2y.py, scan-specks.py), in Node so the export needs nothing but FFmpeg.
//   contrast  every 0.5 s, per text line inside the window (rows 10-90 % of it): glyph cores (90th percentile of the linear luminance
//             of the pixels > 0.35) against the brightest pixel farther than 6 px (city-block) from anything brighter than 0.12, and
//             8 px from an isolated mark (<= 16 px, 14 px from any glyph): the WCAG ratio (L1 + 0.05) / (L2 + 0.05). At least 4.5.
//   dashes    5 frames/s inside the window's opaque part: bright marks (> 150 of 255) of at most 12 px, nothing bright within 14 px,
//             and flat (at most 2 px high, wider than high) - an encoder fragment, not a punctuation glyph (d1: the comma of "UTC,").
import { spawn } from 'node:child_process';
import { ROLL } from './roll.js';

export const CLIP_CHECK = Object.freeze({ minContrast: 4.5, maxDashes: 0, contrastFps: 2, dashFps: 5, side: Object.freeze({ '16x9': [0.17, 0.83], '9x16': [0.04, 0.90] }) });

/** City-block distance (px) of every pixel to the nearest set pixel of `mask` (Infinity-ish when none): two passes. */
export function cityBlock(mask, w, h) {
  const big = w + h + 1;
  const d = new Int32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = mask[i] ? 0 : big;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; let v = d[i];
    if (x > 0 && d[i - 1] + 1 < v) v = d[i - 1] + 1;
    if (y > 0 && d[i - w] + 1 < v) v = d[i - w] + 1;
    d[i] = v;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x; let v = d[i];
    if (x < w - 1 && d[i + 1] + 1 < v) v = d[i + 1] + 1;
    if (y < h - 1 && d[i + w] + 1 < v) v = d[i + w] + 1;
    d[i] = v;
  }
  return d;
}
/** Binary dilation by `n` steps of the 4-neighbour cross (scipy's default): city-block distance <= n. */
export const dilate = (mask, w, h, n) => { const d = cityBlock(mask, w, h); const out = new Uint8Array(w * h); for (let i = 0; i < out.length; i++) out[i] = d[i] <= n ? 1 : 0; return out; };

/** 8-connected components of `mask`: labels (0 = none) and the size and bounding box of each. */
export function components(mask, w, h) {
  const lab = new Int32Array(w * h); const comps = [null]; const stack = [];
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || lab[s]) continue;
    const c = { size: 0, x0: w, x1: -1, y0: h, y1: -1 }; const id = comps.push(c) - 1;
    lab[s] = id; stack.push(s);
    while (stack.length) {
      const i = stack.pop(); const x = i % w; const y = (i - x) / w;
      c.size++; if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx; const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx;
        if (mask[j] && !lab[j]) { lab[j] = id; stack.push(j); }
      }
    }
  }
  return { lab, comps };
}

const lin = (c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const LIN = Float32Array.from({ length: 256 }, (_, c) => lin(c));
const pct = (arr, p) => { const a = Float64Array.from(arr).sort(); return a.length ? a[Math.min(a.length - 1, Math.max(0, Math.round((p / 100) * (a.length - 1))))] : 0; };

/** The text lines of one RGB frame of the window (full range) and the contrast of each: [{ ratio, text, background, row }]. */
export function contrastLines(rgb, w, h) {
  const n = w * h; const L = new Float32Array(n);
  for (let i = 0; i < n; i++) L[i] = LIN[rgb[3 * i]] * 0.2126 + LIN[rgb[3 * i + 1]] * 0.7152 + LIN[rgb[3 * i + 2]] * 0.0722;
  const G = new Uint8Array(n); const B = new Uint8Array(n); const bright = new Uint8Array(n);
  for (let i = 0; i < n; i++) { G[i] = L[i] > 0.35 ? 1 : 0; B[i] = L[i] > 0.06 ? 1 : 0; bright[i] = L[i] > 0.12 ? 1 : 0; }
  const { lab, comps } = components(B, w, h);
  const small = new Uint8Array(n); for (let i = 0; i < n; i++) if (lab[i] && comps[lab[i]].size <= 16) small[i] = 1;
  const glyphs = new Uint8Array(n); for (let i = 0; i < n; i++) glyphs[i] = G[i] && !small[i] ? 1 : 0;
  const nearGlyph = dilate(glyphs, w, h, 14);
  const iso = new Uint8Array(n); for (let i = 0; i < n; i++) iso[i] = small[i] && !nearGlyph[i] ? 1 : 0;
  const isoNear = dilate(iso, w, h, 8);
  const lit = new Uint8Array(n); for (let i = 0; i < n; i++) lit[i] = bright[i] || isoNear[i] ? 1 : 0;
  const near = dilate(lit, w, h, 6);
  const r0 = Math.floor(0.10 * h); const r1 = Math.floor(0.90 * h); const hh = r1 - r0;
  const coreRow = new Uint8Array(hh);
  for (let y = 0; y < hh; y++) { let c = 0; for (let x = 0; x < w; x++) if (L[(y + r0) * w + x] > 0.35) c++; coreRow[y] = c >= 3 ? 1 : 0; }
  const lines = [];
  for (let y = 0; y < hh;) {
    if (!coreRow[y]) { y++; continue; }
    let e = y; while (e + 1 < hh && coreRow[e + 1]) e++;
    const cv = [];
    for (let yy = y; yy <= e; yy++) for (let x = 0; x < w; x++) { const v = L[(yy + r0) * w + x]; if (v > 0.35) cv.push(v); }
    if (cv.length >= 30) {
      let lb = 0;
      for (let yy = Math.max(0, y - 14); yy < Math.min(hh, e + 15); yy++) for (let x = 0; x < w; x++) { const i = (yy + r0) * w + x; if (!near[i] && L[i] > lb) lb = L[i]; }
      const lt = pct(cv, 90);
      lines.push({ ratio: (lt + 0.05) / (lb + 0.05), text: lt, background: lb, row: y + r0 });
    }
    y = e + 1;
  }
  return lines;
}

/** The encoder's dashes in one grey frame (limited range, as decoded) of the window's opaque part: [{ x, y, w, h }]. */
export function dashesIn(gray, w, h) {
  const m = new Uint8Array(w * h); for (let i = 0; i < m.length; i++) m[i] = gray[i] > 150 ? 1 : 0;
  const { lab, comps } = components(m, w, h);
  const hits = [];
  for (let id = 1; id < comps.length; id++) {
    const c = comps[id];
    if (c.size > 12 || c.y0 < 3 || c.y1 > h - 4) continue;
    const cw = c.x1 - c.x0 + 1; const ch = c.y1 - c.y0 + 1;
    if (!(ch <= 2 && cw > ch)) continue; // flat: an encoder fragment, not a glyph's dot or comma
    let alone = true;
    for (let y = Math.max(0, c.y0 - 14); alone && y <= Math.min(h - 1, c.y1 + 14); y++) for (let x = Math.max(0, c.x0 - 14); x <= Math.min(w - 1, c.x1 + 14); x++) {
      const i = y * w + x; if (m[i] && lab[i] !== id) { alone = false; break; }
    }
    if (alone) hits.push({ x: Math.round((c.x0 + c.x1) / 2), y: Math.round((c.y0 + c.y1) / 2), w: cw, h: ch });
  }
  return hits;
}

/** Frames of `file` (from `ss`, for `t` s, at `fps`, cropped to [x, y, w, h]) as raw `pix` buffers, one by one. */
export async function* frames(file, { ss, t, fps, crop, pix = 'gray', fullRange = false }) {
  const [x, y, w, h] = crop.map((v) => Math.floor(v / 2) * 2);
  const vf = `crop=${w}:${h}:${x}:${y},fps=${fps}${fullRange ? ',scale=in_range=tv:out_range=pc' : ''}`;
  const p = spawn('ffmpeg', ['-nostdin', '-v', 'error', '-ss', ss.toFixed(3), '-t', t.toFixed(3), '-i', file, '-an', '-vf', vf, '-f', 'rawvideo', '-pix_fmt', pix, '-'], { stdio: ['ignore', 'pipe', 'inherit'] });
  const size = w * h * (pix === 'rgb24' ? 3 : 1);
  let buf = Buffer.alloc(0); let index = 0;
  for await (const chunk of p.stdout) {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    while (buf.length >= size) { yield { index: index++, data: buf.subarray(0, size), w, h, x, y }; buf = buf.subarray(size); }
  }
  await new Promise((resolve) => (p.exitCode !== null ? resolve() : p.once('close', resolve)));
}

/** The roll's span in the clip (s), from the scenario: the beat with the roll, for its own length in this format, from the end of
 *  its fade-in (ROLL.fadeInSec, the last shot dissolving under it: half-transparent text by design) and half a second more. */
export function rollSpan(scenario, format) {
  const beat = scenario.beats.find((b) => b.roll);
  return beat ? { t0: +(beat.t0 + ROLL.fadeInSec + 0.5).toFixed(2), t1: beat.t0 + beat.roll.sec[format] } : null;
}

/** Both checks over the roll of an exported MP4 (`width` x `height`, `format` 16x9 | 9x16). */
export async function checkClip(file, { scenario, format, width, height, limits = CLIP_CHECK }) {
  const span = rollSpan(scenario, format);
  if (!span) return { checked: false, reason: 'no roll in the scenario' };
  const [top, bottom] = ROLL.window[format]; const [left, right] = limits.side[format];
  const win = [left * width, top * height, (right - left) * width, (bottom - top) * height];
  const lines = [];
  for await (const f of frames(file, { ss: span.t0, t: span.t1 - span.t0, fps: limits.contrastFps, crop: win, pix: 'rgb24', fullRange: true })) {
    for (const l of contrastLines(f.data, f.w, f.h)) lines.push({ ...l, t: +(span.t0 + f.index / limits.contrastFps).toFixed(1) });
  }
  const opaque = [win[0], (top + ROLL.mask[0] * (bottom - top)) * height, win[2], (ROLL.mask[1] - ROLL.mask[0]) * (bottom - top) * height];
  const dashes = []; let dashFrames = 0;
  for await (const f of frames(file, { ss: span.t0, t: span.t1 - span.t0, fps: limits.dashFps, crop: opaque })) {
    dashFrames++;
    for (const d of dashesIn(f.data, f.w, f.h)) dashes.push({ t: +(span.t0 + f.index / limits.dashFps).toFixed(1), x: d.x + f.x, y: d.y + f.y, w: d.w, h: d.h });
  }
  lines.sort((a, b) => a.ratio - b.ratio);
  const worst = lines[0] || null;
  const contrast = { lines: lines.length, min: worst ? +worst.ratio.toFixed(2) : null, at: worst ? { t: worst.t, row: worst.row + Math.floor(win[1] / 2) * 2, text: +worst.text.toFixed(3), background: +worst.background.toFixed(4) } : null, p5: lines.length ? +lines[Math.floor(lines.length / 20)].ratio.toFixed(2) : null };
  const warnings = [];
  if (!lines.length) warnings.push('no text found in the credits window: the roll could not be checked');
  else if (contrast.min < limits.minContrast) warnings.push(`credits contrast ${contrast.min} at ${worst.t} s, below ${limits.minContrast} (raw): re-record`);
  if (dashes.length > limits.maxDashes) warnings.push(`${dashes.length} encoder dash(es) in the credits (16 px block grid; first at ${dashes[0].t} s, x ${dashes[0].x}, y ${dashes[0].y}): the capture spent too few bits, re-record`);
  return { checked: true, span, window: win.map(Math.round), contrast, dashes: { count: dashes.length, frames: dashFrames, first: dashes.slice(0, 8) }, ok: warnings.length === 0, warnings };
}
