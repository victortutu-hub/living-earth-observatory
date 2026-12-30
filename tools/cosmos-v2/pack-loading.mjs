// COS-V2-15: writes the files Living Cosmos v2 loads (tmp/cos-v2-15/data/): every file under a name that holds the hash of its content, and one
// small list (files.json) that says which they are. Local only, explicitly invoked; reads the builds of the earlier lots in tmp/, changes none.
//
//   node --max-old-space-size=8192 tools/cosmos-v2/pack-loading.mjs [--report]
//
//   read whole, sent compressed (gzip inside the file: name.<hash>.gz.bin): the lists, the maps of the sky, the points, the dust grid, the summed light
//   read by ranges, sent as they are (name.<hash>.bin; hard links, no copy): the packs of the stars, the published values, the spectra, the Gaia numbers
//   stars-100-<cube>: only the stars within 100 pc of the cubes the edge of that tier cuts, for the opening (the packs hold three times as many there)
// --report: also measures what the encodings of the background lose, per channel and per cell (tmp/cos-v2-15/encodings.json).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { cubeState, tierOfDistance, TIERS_PC } from '../../src/cosmos-v2/engine/tiers.js';
import { RECORD_BYTES } from '../../src/cosmos-v2/engine/levels.js';
import { decodeCoord } from '../../src/cosmos-v2/engine/tiles.js';
import { coloursOf } from '../../src/cosmos-v2/engine/session.js';
import { cellOfIcrs, createBackground, galacticToIcrs, raDecToGalactic } from '../../src/cosmos-v2/engine/background.js';
import { createSmoother, varianceFor, starsBehind } from '../../src/cosmos-v2/engine/smooth.js';
import { G_ZERO, lumaOf } from '../../src/cosmos-v2/engine/light.js';
import { FIRST_POINTS, SKY_FORMAT, coarser, decodeMap, encodeMap, encodePoints, joinParts, skyName } from '../../src/cosmos-v2/engine/sky-maps.js';
import { TIER_STARS_FORMAT, cubeFile } from '../../src/cosmos-v2/engine/tier-stars.js';
import { FILES_FORMAT } from '../../src/cosmos-v2/app/data-files.js';
import { colourChoice } from '../../src/cosmos-v2/engine/tiles.js';
import { colourBVOf } from './build-star-colour.mjs';
import { absGOf } from './bright-mag.mjs';

const OUT = 'tmp/cos-v2-15/data'; const t0 = Date.now(); const log = (s) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)} s] ${s}`);
fs.mkdirSync(OUT, { recursive: true }); const files = {}; const made = new Set(['files.json']);
const hashOf = (b) => crypto.createHash('sha256').update(b).digest('hex').slice(0, 16);
/** A file read whole: compressed; the hash is that of its content before. */
function whole(name, body, raw = false) {
  const b = Buffer.from(body.buffer ?? body, body.byteOffset ?? 0, body.byteLength); const gz = raw ? b : zlib.gzipSync(b, { level: 9 }); const stem = name.replace(/\.[a-z]+$/, ''); const file = `${stem}.${hashOf(b)}.gz.bin`;
  if (!fs.existsSync(path.join(OUT, file))) fs.writeFileSync(path.join(OUT, file), gz); made.add(file); files[name] = { file, bytes: gz.length, raw: b.length }; log(`${name}: ${b.length} -> ${gz.length} bytes`);
}
const wholeFile = (name, from) => whole(name, fs.readFileSync(from));
/** A file read by ranges: the same file under a second name. */
async function ranged(name, from) {
  const h = crypto.createHash('sha256'); for await (const c of fs.createReadStream(from, { highWaterMark: 1 << 22 })) h.update(c); const file = `${name.replace(/\.bin$/, '')}.${h.digest('hex').slice(0, 16)}.bin`; const to = path.join(OUT, file);
  if (!fs.existsSync(to)) fs.linkSync(from, to); made.add(file); files[name] = { file, bytes: fs.statSync(from).size }; log(`${name}: ${files[name].bytes} bytes, read by ranges`);
}

// ---- The lists, and what is read by ranges.
const index = JSON.parse(fs.readFileSync('tmp/cos-v2-06/index.json', 'utf8')); const cosmosMeta = JSON.parse(fs.readFileSync('assets/cosmos/cosmos-meta.json', 'utf8'));
const starColour = JSON.parse(fs.readFileSync('tmp/cos-v2-17/star-colour.json', 'utf8')); index.colourBV = colourBVOf(index, starColour); /* COS-V2-17 */ index.absG = absGOf(index).list; // COS-V2-20
whole('index.json', Buffer.from(JSON.stringify(index))); wholeFile('cosmos-meta.json', 'assets/cosmos/cosmos-meta.json'); wholeFile('cosmos-names.json', 'assets/cosmos/cosmos-names.json');
wholeFile('flux-light.json', 'tmp/cos-v2-12/flux-light/flux-light.json'); wholeFile('flux-light.bin', 'tmp/cos-v2-12/flux-light/flux-light.bin');
wholeFile('star-raw.json', 'tmp/cos-v2-13/star-raw/star-raw.json'); wholeFile('spectra.json', 'tmp/cos-v2-13/spectra-app/spectra.json'); wholeFile('calspec.json', 'tmp/cos-v2-14/calspec-app/calspec.json');
const gaiaIndex = JSON.parse(fs.readFileSync('tmp/cos-v2-14/gaia-index/gaia-index.json', 'utf8')); wholeFile('gaia-index.json', 'tmp/cos-v2-14/gaia-index/gaia-index.json'); wholeFile(gaiaIndex.top, `tmp/cos-v2-14/gaia-index/${gaiaIndex.top}`);
const rawMeta = JSON.parse(fs.readFileSync('tmp/cos-v2-13/star-raw/star-raw.json', 'utf8'));
await Promise.all([...index.packs.map((p) => ranged(p.file, `tmp/cos-v2-06/${p.file}`)), ranged('tiles-check.bin', 'tmp/cos-v2-06/tiles-check.bin'), ranged(rawMeta.file, `tmp/cos-v2-13/star-raw/${rawMeta.file}`), ranged(rawMeta.removed.file, `tmp/cos-v2-13/star-raw/${rawMeta.removed.file}`), ranged(rawMeta.v1.file, `tmp/cos-v2-13/star-raw/${rawMeta.v1.file}`),
  ranged('spectra.bin', 'tmp/cos-v2-13/spectra-app/spectra.bin'), ranged('calspec.bin', 'tmp/cos-v2-14/calspec-app/calspec.bin'), ranged(gaiaIndex.file, `tmp/cos-v2-14/gaia-index/${gaiaIndex.file}`)]);

// ---- The dust grid: 8 bits, square root (docs/cosmos-dust-validation.md: the error in A_G of every encoding).
const gridMeta = JSON.parse(fs.readFileSync('tmp/cos-v2-09/grid/grid-192.json', 'utf8')); whole('dust-grid.json', Buffer.from(JSON.stringify(gridMeta))); wholeFile('dust-grid.bin', `tmp/cos-v2-09/grid/${gridMeta.encodings.u8sqrt.file}`);

// ---- stars-100: per cube the edge of 100 pc cuts, and the near block: a bit per star of the cube (inside or not), then the records of those inside.
{
  const cubes = []; let at = 0; const only = [true, false, false]; const packs = index.packs.map((p) => fs.readFileSync(`tmp/cos-v2-06/${p.file}`)); let kept = 0;
  index.blocks.forEach((b, i) => {
    const s = cubeState(b.center, b.half, only); if (s === 'hidden') return; const P = packs[b.pack]; const bits = Buffer.alloc(Math.ceil(b.count / 8)); const rows = [];
    for (let k = 0; k < b.count; k += 1) { const o = b.starsOffset + k * RECORD_BYTES; const p = [0, 1, 2].map((a) => decodeCoord(P.readUInt16LE(o + 2 * a), b.center[a], b.half)); if (tierOfDistance(Math.hypot(...p)) !== 0) continue; bits[k >> 3] |= 1 << (k & 7); rows.push(P.subarray(o, o + RECORD_BYTES)); }
    cubes.push({ block: i, stars: rows.length }); const body = Buffer.concat([bits, ...rows]); whole(cubeFile(i), body); at += body.length; kept += rows.length;
  });
  whole('stars-100.json', Buffer.from(JSON.stringify({ format: TIER_STARS_FORMAT, levelsBuiltAt: index.builtAt, tier: 0, recordBytes: RECORD_BYTES, bytes: at, cubes }))); log(`stars-100: ${kept} stars of ${cubes.length} cubes, ${at} bytes before the compression`);
}

// ---- The background: the finished map of every set of tiers, by background.js itself.
const dir = 'tmp/cos-v2-13/background'; const meta = JSON.parse(fs.readFileSync(`${dir}/background.json`, 'utf8')); const buf = (p) => { const b = fs.readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const faint = buf(`${dir}/${meta.faint.file}`); const brightBuf = buf(`${dir}/${meta.bright.file}`); const { colourOf, colourOfBV } = coloursOf(cosmosMeta);
// COS-V2-17: the same rule for the points of the sky: the stars of Gaia of the list, found by their place and G as build-background.mjs wrote them; those Gaia lacks (source 2) have a BP-RP worked out from Hipparcos, so their measured B-V goes first
{
  const n = meta.bright.count; const p = new Float32Array(brightBuf, 0, n * 7); const source = new Uint8Array(brightBuf, n * 28, n * 2); const key = (a, b, c, g) => [a, b, c, g].map(Math.fround).join(','); const by = new Map(starColour.stars.filter((s) => s.from === 'bV').map((s) => [key(...raDecToGalactic(index.matrixIcrsToGalactic, s.ra, s.dec), s.g), s])); let gaia = 0; let lacked = 0; const found = new Set();
  for (let i = 0; i < n; i += 1) { const o = 7 * i; const lack = source[2 * i + 1] === 2; if (!lack && !(p[o + 3] <= 10 && by.has(key(p[o], p[o + 1], p[o + 2], p[o + 3])))) continue; const bV = lack ? (Number.isNaN(p[o + 5]) ? null : p[o + 5]) : by.get(key(p[o], p[o + 1], p[o + 2], p[o + 3])).bV; if (colourChoice({ g: p[o + 3], bpRp: null, bV }).trusted) { p[o + 4] = Number.NaN; p[o + 5] = bV; if (lack) lacked += 1; else { gaia += 1; found.add(by.get(key(p[o], p[o + 1], p[o + 2], p[o + 3]))); } } }
  // the rest are points taken from Hipparcos and not from Gaia, with the same B-V already: each is looked for, none may be missing
  const already = (s) => { const v = raDecToGalactic(index.matrixIcrsToGalactic, s.ra, s.dec); for (let i = 0; i < n; i += 1) { const o = 7 * i; if (source[2 * i + 1] !== 0 && Math.abs(p[o + 5] - s.bV) < 1e-4 && Math.hypot(p[o] - v[0], p[o + 1] - v[1], p[o + 2] - v[2]) < 60 / 206265) return true; } return false; };
  const rest = [...by.values()].filter((s) => !found.has(s)); const lost = rest.filter((s) => !already(s)); log(`taken from Hipparcos before, with the same B-V: ${rest.length - lost.length}; missing: ${JSON.stringify(lost.map((s) => [s.hip, s.g]))}`); if (lost.length) throw new Error('the points of the background are not those of the list'); log(`points drawn with their B-V: ${gaia} of Gaia, ${lacked} Gaia lacks`);
}
const bg = createBackground(meta, faint, brightBuf, { matrix: index.matrixIcrsToGalactic, colourOf, colourOfBV, texW: 8, texH: 4 }); const report = { maps: {} }; const wantReport = process.argv.includes('--report');
const pct = (a, q) => a[Math.min(a.length - 1, Math.floor(q * a.length))];
/** What an encoding loses: per channel, |decoded - map| / map: over all the cells, over the faintest tenth, and the total. */
function losses(rgb, opts) {
  const e = encodeMap(rgb, opts); const d = decodeMap(e.head, e.parts); const bytes = zlib.gzipSync(joinParts({ map: e.head }, e.parts), { level: 9 }).length; const Y = Float64Array.from(rgb[0], (_, c) => lumaOf(rgb[0][c], rgb[1][c], rgb[2][c])); const lit = [...Y.keys()].filter((c) => Y[c] > 0).sort((a, b) => Y[a] - Y[b]); const faintest = lit.slice(0, lit.length / 10); const out = { ...opts, bytes };
  for (const [i, name] of ['red', 'green', 'blue'].entries()) for (const [where, cells] of [['all', lit], ['faintest tenth', faintest]]) { const errs = Float64Array.from(cells, (c) => Math.abs(d[i][c] / rgb[i][c] - 1)).sort(); (out[name] ??= {})[where] = { median: pct(errs, 0.5), p99: pct(errs, 0.99), max: errs[errs.length - 1] }; }
  const sum = (a) => a.reduce((s, v) => s + v, 0); out.total = [0, 1, 2].map((i) => sum(d[i]) / sum(rgb[i]) - 1); return out;
}
for (let m = 0; m < 8; m += 1) {
  const on = [Boolean(m & 1), Boolean(m & 2), Boolean(m & 4)]; const { on: _, ...stats } = bg.recompute(on); const e = encodeMap(bg.cellLight); whole(`sky-${skyName(on, TIERS_PC)}.bin`, joinParts({ format: SKY_FORMAT, nside: meta.nside, map: e.head, stats: { on, ...stats } }, e.parts));
  if (wantReport && m === 1) report.maps['100'] = [{ lumStep: 0.0005, chromaStep: 0.001 }, { lumStep: 0.002, chromaStep: 0.004 }, { lumStep: 0.005, chromaStep: 0.01 }, { lumStep: 0.02, chromaStep: 0.02 }].map((o) => losses(bg.cellLight, o));
}
// the points, the brightest first
const N = meta.bright.count; const f = new Float32Array(brightBuf, 0, N * 7); const order = Array.from({ length: N }, (_, i) => i).sort((a, b) => f[a * 7 + 3] - f[b * 7 + 3]); const colours = new Map();
const list = order.map((i) => ({ i, dir: [f[i * 7], f[i * 7 + 1], f[i * 7 + 2]], g: f[i * 7 + 3], rgb: [...bg.stars.colour.subarray(i * 4, i * 4 + 3)], tier: bg.tier[i] }));
for (const p of list) { const k = p.rgb.join(','); if (!colours.has(k)) colours.set(k, p.rgb); } const sorted = [...colours.values()].sort((a, b) => (a[2] - a[0]) - (b[2] - b[0]) || a[1] - b[1]); const palette = new Map(sorted.map((c, i) => [c.join(','), i])); const paletteBytes = Uint8Array.from(sorted.flat()); log(`${sorted.length} colours`);
const firstPoints = list.slice(0, FIRST_POINTS); const rest = list.slice(FIRST_POINTS); whole('points.bin', joinParts({ format: SKY_FORMAT, count: rest.length }, { ...encodePoints(rest, palette), palette: paletteBytes }));
// the first picture: all the light, with that of the points that come later in their cells, one level smaller
{
  const n = meta.cells; const F = new Float32Array(faint, 0, n); const bpRp = new Float32Array(faint, n * 4, n); const F2 = new Uint16Array(faint, n * 20, n); const toUnits = 10 ** (-0.4 * (meta.zeroPoints.g - G_ZERO)); const squares = (q) => (q === 0 ? 0 : Math.exp((q - 1) * (40 / 65534)));
  const rgb = [0, 1, 2].map(() => new Float64Array(n)); const flux = new Float64Array(n); const sq = new Float64Array(n); const put = (c, v, col) => { const y = lumaOf(...col); for (let k = 0; k < 3; k += 1) rgb[k][c] += (v * toUnits * col[k]) / y; };
  for (let c = 0; c < n; c += 1) { flux[c] = F[c]; sq[c] = squares(F2[c]); put(c, F[c], colourOf(Number.isFinite(bpRp[c]) ? bpRp[c] : null)); }
  let later = 0;
  for (const p of rest) { const v = f[p.i * 7 + 6]; const c = cellOfIcrs(meta.nside, ...galacticToIcrs(index.matrixIcrsToGalactic, p.dir)); flux[c] += v; sq[c] += v * v; later += v; put(c, v, p.rgb.map((x) => Math.max(x, 1) / 255)); }
  const before = rgb.map((a) => a.slice()); const spreadBy = Float32Array.from(flux, (v, c) => varianceFor(starsBehind(v, sq[c]))); const to = [0, 1, 2].map(() => new Float64Array(n)); createSmoother(meta.nside).smooth(rgb, spreadBy, to);
  const sum = (a) => a.reduce((s, v) => s + v, 0); const small = coarser(to); const e = encodeMap(small); const first = firstPoints.reduce((s, p) => s + f[p.i * 7 + 6], 0) * toUnits; const light = (m) => m[0].reduce((s, _, c) => s + lumaOf(m[0][c], m[1][c], m[2][c]), 0);
  const d = decodeMap(e.head, e.parts); const allLight = (F.reduce((s, v) => s + v, 0) + f.reduce((s, v, i) => (i % 7 === 6 ? s + v : s), 0)) * toUnits;
  report.first = { mapLight: light(d), pointsLight: first, sum: light(d) + first, wholeSky: allLight, error: (light(d) + first) / allLight - 1, laterPointsInTheMap: later * toUnits, smoothing: sum(to[1]) / sum(before[1]) - 1 }; log(`the first picture holds ${((report.first.error) * 100).toFixed(4)} % more light than the whole sky`);
  whole('sky-first.bin', joinParts({ format: SKY_FORMAT, nside: meta.nside / 2, matrix: index.matrixIcrsToGalactic, map: e.head, points: { count: firstPoints.length, all: N } }, { ...e.parts, ...Object.fromEntries(Object.entries(encodePoints(firstPoints, palette)).map(([k, v]) => [`p_${k}`, v])), palette: paletteBytes }));
}
whole('background.json', Buffer.from(JSON.stringify({ ...meta, encoded: { maps: 'finished maps per set of tiers (tools/cosmos-v2/pack-loading.mjs, engine/sky-maps.js)' } })));

const build = hashOf(Buffer.from(JSON.stringify(files))); fs.writeFileSync(path.join(OUT, 'files.json'), JSON.stringify({ format: FILES_FORMAT, build, files }));
for (const old of fs.readdirSync(OUT)) if (!made.has(old)) { fs.unlinkSync(path.join(OUT, old)); log(`removed ${old} (written by an earlier run)`); }
fs.writeFileSync('tmp/cos-v2-15/encodings.json', JSON.stringify(report, null, 1)); log(`build ${build}: ${Object.keys(files).length} files`); if (wantReport) console.log(JSON.stringify(report, null, 1));
