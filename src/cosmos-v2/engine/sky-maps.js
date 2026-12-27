// COS-V2-15: the background of the sky as it is sent to the browser: small, and ready to draw. Pure (no DOM, no three.js): the tool that writes the
// files (tools/cosmos-v2/pack-loading.mjs) and the page (sky-worker.js) use the same code. NOT DEPLOYED (the engine of Living Cosmos v2).
//
// The light, the subtraction of the stars drawn one by one and the smoothing are those of background.js, done once by the tool for every set of
// tiers that can be on, instead of in every browser: the page gets the finished map of its tiers (sky-<tiers on>, level 8), and the numbers of
// background.js for the legend and the checks with it. Per cell: the luminance as its logarithm in steps of LUM_STEP, and the ratios red / green
// and blue / green in steps of CHROMA_STEP, each as the difference from the cell before (the cells of a quarter follow each other), one byte plane
// after the other, so that gzip finds what repeats. The total light is put back exactly (`gain`).
//
// The first picture is a smaller map (level 7) of ALL the light, the bright points that have not arrived included: while it is shown nothing is
// drawn one by one but the FIRST_POINTS brightest points, which are not in it. The finished map, the other points and the stars then take over
// together, by the same share, so that at any moment the light is that of the whole sky, once (lod.js setSkyShare).
import { cellSolidAngle, skyAbsG, texelCells, toHalf } from './background.js';
import { lumaOf } from './light.js';

export const SKY_FORMAT = 'luminomorphism.cosmos-v2-sky/1';
export const LUM_STEP = 0.002; export const CHROMA_STEP = 0.004; // in ln: at most 0.1 % and 0.2 % off
export const FIRST_POINTS = 20000;
/** G of a point, in steps of 0.0005 mag from here (the brightest star of the sky: G -1.1). */
export const G_MIN = -2; export const G_STEP = 0.0005;

// ---- A file of parts: the length of its head (uint32), its head (JSON: { ..., parts: [[name, type, length]] }), the parts, each at a multiple of 4.
const TYPES = { u8: Uint8Array, u16: Uint16Array, f32: Float32Array }; const pad = (n) => Math.ceil(n / 4) * 4;
export function joinParts(head, parts) {
  const list = Object.entries(parts).map(([name, a]) => [name, Object.keys(TYPES).find((t) => a instanceof TYPES[t]), a.length]);
  const text = new TextEncoder().encode(JSON.stringify({ ...head, parts: list })); const at0 = 4 + pad(text.length); const out = new Uint8Array(at0 + Object.values(parts).reduce((s, a) => s + pad(a.byteLength), 0));
  new DataView(out.buffer).setUint32(0, text.length, true); out.set(text, 4); let at = at0;
  for (const a of Object.values(parts)) { out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), at); at += pad(a.byteLength); }
  return out;
}
export function splitParts(buffer) {
  const n = new DataView(buffer).getUint32(0, true); const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, n))); let at = 4 + pad(n); const parts = {};
  for (const [name, type, length] of head.parts) { parts[name] = new TYPES[type](buffer, at, length); at += pad(parts[name].byteLength); }
  return { head, parts };
}

// ---- Numbers that follow each other: the difference from the one before, small numbers for small steps of either sign, low bytes then high bytes.
/** codes: integers 0 .. 65535. Returns Uint8Array (2 n). */
export function packCodes(codes) {
  const n = codes.length; const out = new Uint8Array(2 * n); let last = 0;
  for (let i = 0; i < n; i += 1) { let d = (codes[i] - last) & 0xffff; if (d > 32767) d -= 65536; last = codes[i]; const z = d >= 0 ? 2 * d : -2 * d - 1; out[i] = z & 255; out[n + i] = z >>> 8; }
  return out;
}
export function unpackCodes(bytes) {
  const n = bytes.length / 2; const out = new Uint16Array(n); let last = 0;
  for (let i = 0; i < n; i += 1) { const z = bytes[i] | (bytes[n + i] << 8); last = (last + (z & 1 ? -((z + 1) >>> 1) : z >>> 1)) & 0xffff; out[i] = last; }
  return out;
}

// ---- A map: the light of every cell, [r, g, b] arrays (linear, light.js units).
/** Returns { head, parts } of a map (parts: lum, red, blue). Code 0: no light; the luminance of code c: exp(lnMin + (c - 1) lumStep). */
export function encodeMap(rgb, { lumStep = LUM_STEP, chromaStep = CHROMA_STEP } = {}) {
  const n = rgb[0].length; const Y = new Float64Array(n); let lo = Infinity; let hi = 0; let total = 0;
  for (let c = 0; c < n; c += 1) { const y = lumaOf(rgb[0][c], rgb[1][c], rgb[2][c]); Y[c] = y; total += y; if (y > 0) { if (y < lo) lo = y; if (y > hi) hi = y; } }
  // no cell is under the most the logarithm can reach below the brightest one: those would be a part in 1e50 of its light
  const lnMin = Math.max(Math.log(lo), Math.log(hi) - 65500 * lumStep); const lum = new Uint16Array(n); const red = new Uint16Array(n); const blue = new Uint16Array(n); let lastR = 32768; let lastB = 32768; let sum = 0;
  const ratio = (a, b) => Math.min(65535, Math.max(0, 32768 + Math.round(Math.log(Math.max(a, 1e-30) / b) / chromaStep)));
  for (let c = 0; c < n; c += 1) {
    if (Y[c] > 0) { lum[c] = Math.max(1, 1 + Math.round((Math.log(Y[c]) - lnMin) / lumStep)); lastR = ratio(rgb[0][c], rgb[1][c]); lastB = ratio(rgb[2][c], rgb[1][c]); sum += Math.exp(lnMin + (lum[c] - 1) * lumStep); }
    red[c] = lastR; blue[c] = lastB;
  }
  return { head: { cells: n, lnMin, lumStep, chromaStep, gain: total / sum }, parts: { lum: packCodes(lum), red: packCodes(red), blue: packCodes(blue) } };
}
/** The light of every cell of a map: [r, g, b] Float64Arrays. */
export function decodeMap({ cells, lnMin, lumStep, chromaStep, gain }, { lum, red, blue }) {
  const L = unpackCodes(lum); const R = unpackCodes(red); const B = unpackCodes(blue); const rgb = [0, 1, 2].map(() => new Float64Array(cells));
  const ys = Float64Array.from({ length: 65536 }, (_, q) => (q === 0 ? 0 : gain * Math.exp(lnMin + (q - 1) * lumStep))); const ks = Float64Array.from({ length: 65536 }, (_, q) => Math.exp((q - 32768) * chromaStep));
  for (let c = 0; c < cells; c += 1) { const y = ys[L[c]]; if (!(y > 0)) continue; const r = ks[R[c]]; const b = ks[B[c]]; const g = y / lumaOf(r, 1, b); rgb[0][c] = g * r; rgb[1][c] = g; rgb[2][c] = g * b; }
  return rgb;
}
/** The texture of a map for lod.js setSkyMap: { data (half floats, RGBA), w, h, cellSr }. m: ICRS -> galactic. */
export function textureOf(rgb, nside, m, w, h) {
  const n = rgb[0].length; const half = new Uint16Array(n * 4); for (let c = 0; c < n; c += 1) { for (let k = 0; k < 3; k += 1) half[c * 4 + k] = toHalf(rgb[k][c]); half[c * 4 + 3] = 0x3c00; }
  const cells = texelCells(w, h, nside, m); const data = new Uint16Array(w * h * 4); const from = new Uint32Array(half.buffer); const to = new Uint32Array(data.buffer);
  for (let t = 0; t < cells.length; t += 1) { to[2 * t] = from[2 * cells[t]]; to[2 * t + 1] = from[2 * cells[t] + 1]; }
  return { data, w, h, cellSr: cellSolidAngle(nside) };
}
/** The map one level smaller: the light of 4 cells in one (the 4 cells of a quarter follow each other). */
export const coarser = (rgb) => rgb.map((a) => { const out = new Float64Array(a.length / 4); for (let c = 0; c < a.length; c += 1) out[c >> 2] += a[c]; return out; });

// ---- The bright points, the brightest first. Their direction: longitude and height on 16 and 16 bits (at most 0.2 of a pixel off at 45 degrees on 1080 rows).
/** list: [{ dir: [x, y, z], g, rgb: [bytes], tier }] sorted by g. palette: the colours in use, shared by the parts. */
export function encodePoints(list, palette) {
  const n = list.length; const lon = new Uint16Array(n); const z = new Uint16Array(n); const g = new Uint16Array(n); const colour = new Uint16Array(n); const tier = new Uint8Array(n);
  list.forEach((p, i) => { const a = Math.atan2(p.dir[1], p.dir[0]) / (2 * Math.PI); lon[i] = Math.round((a - Math.floor(a)) * 65536) & 0xffff; z[i] = Math.round(((Math.asin(Math.max(-1, Math.min(1, p.dir[2]))) / Math.PI) + 0.5) * 65535); g[i] = Math.round((p.g - G_MIN) / G_STEP); colour[i] = palette.get(p.rgb.join(',')); tier[i] = p.tier; });
  return { lon, z, g: packCodes(g), colour, tier };
}
/** Fills the arrays of lod.js setSkyStars ({ dir, absG, colour }) and tier, from point `at` on. */
export function decodePoints({ lon, z, g, colour, tier }, palette, out, at) {
  const G = unpackCodes(g);
  for (let i = 0; i < lon.length; i += 1) {
    const k = at + i; const a = (lon[i] / 65536) * 2 * Math.PI; const b = (z[i] / 65535 - 0.5) * Math.PI; const cb = Math.cos(b); out.dir[3 * k] = cb * Math.cos(a); out.dir[3 * k + 1] = cb * Math.sin(a); out.dir[3 * k + 2] = Math.sin(b);
    out.absG[k] = skyAbsG(G_MIN + G[i] * G_STEP); for (let c = 0; c < 3; c += 1) out.colour[4 * k + c] = palette[3 * colour[i] + c]; out.colour[4 * k + 3] = 0; out.tier[k] = tier[i];
  }
}
export const pointArrays = (n) => ({ dir: new Float32Array(3 * n), absG: new Float32Array(n), colour: new Uint8Array(4 * n), tier: new Uint8Array(n) });
/** The tiers on as the name of a map: '100', '100-200', 'none'. */
export const skyName = (on, tiersPc) => tiersPc.filter((_, i) => on[i]).join('-') || 'none';
