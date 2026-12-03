// LOT 66: the local Moon patch of the tour (crater Schickard), from two public-domain PDS archives. Development only.
//   albedo: LRO WAC Empirically Normalized, 643 nm, 304 px/deg (normalized reflectance at i 30, e 0, g 30 degrees);
//   relief: SLDEM2015 (LOLA + Kaguya TC), 256 px/deg, height in km above the 1737.4 km sphere.
// Reads only the rows of the patch (HTTP Range), one request at a time: multi-range where the server has it (relief, only the
// columns too), whole rows in contiguous blocks where it has not (albedo: the PDS CDN limits the number of requests). Each
// block is kept in --cache, with net.json = every request made. HTTP 429 stops the build (Retry-After is printed). Then resamples each layer (area average in
// longitude, so that a pixel is about square at the centre; rows are the source rows) and writes dev/tour/assets/moon/.
// Usage: node dev/tour/tools/build-moon-patch.mjs [--cache tmp/lot66/raw] [--offline] [--fetch-only relief|albedo]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { DEV_SOURCES } from '../dev-sources.js';
import { fileURLToPath } from 'node:url';
import { encodeJpeg } from '../../../tools/lib/jpeg-encode.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)));
const OUT = path.join(ROOT, 'dev/tour/assets/moon');
export const R_M = 1737400;
export const BBOX = Object.freeze({ south: -49, north: -40, west: 298.4, east: 311.4 }); // degrees east, planetocentric
export const CENTER = Object.freeze({ lat: -44.5, lon: 304.9 });
export const ALBEDO = Object.freeze({ black: 0, white: 0.31, gamma: 2.2, quality: 90 }); // byte = 255 ((r - black) / (white - black))^(1/gamma)
export const RELIEF = Object.freeze({ quantumM: 0.5 });

export const SOURCES = Object.freeze({
  albedo: Object.freeze({
    url: 'https://pds.mcp.nasa.gov/data/store/img/lunar_reconnaissance_orbiter/pds4/lroc/lro-l-lroc-5-rdr/LROLRC_2001/DATA/MDR/WAC_EMP/WAC_EMP_643NM_E300S3150_304P.IMG',
    headerBytes: 109440, samples: 27360, lines: 18240, ppd: 304, north: 0, west: 270, multi: false, blockRows: 64, bytes: 1996295040,
  }),
  relief: Object.freeze({
    url: 'https://imbrium.mit.edu/DATA/SLDEM2015/TILES/FLOAT_IMG/SLDEM2015_256_60S_0S_240_360_FLOAT.IMG',
    headerBytes: 0, samples: 30720, lines: 15360, ppd: 256, north: 0, west: 240, multi: true, blockRows: 96, bytes: 1887436800,
  }),
});

/** Source rows / columns (half open) of the bbox; the bbox must lie on the source's pixel edges. */
export function sourceWindow(src, bbox = BBOX) {
  const edge = (v) => { const n = Math.round(v); if (Math.abs(n - v) > 1e-6) throw new Error(`bbox not on a pixel edge (${v})`); return n; };
  const r0 = edge((src.north - bbox.north) * src.ppd); const r1 = edge((src.north - bbox.south) * src.ppd);
  const c0 = Math.floor((bbox.west - src.west) * src.ppd + 1e-6); const c1 = Math.ceil((bbox.east - src.west) * src.ppd - 1e-6);
  return { r0, r1, c0, c1, x0: (bbox.west - src.west) * src.ppd - c0, width: (bbox.east - bbox.west) * src.ppd };
}

/** Area average of a row of `input` samples: the window [x0, x0 + width) into `n` equal cells. */
export function resampleRow(input, x0, width, n, out, at) {
  const step = width / n;
  for (let i = 0; i < n; i++) {
    const a = x0 + i * step; const b = a + step;
    let s = 0; let w = 0;
    for (let k = Math.floor(a); k < b - 1e-9; k++) {
      const v = input[k];
      if (!Number.isFinite(v)) continue;
      const f = Math.min(b, k + 1) - Math.max(a, k);
      s += v * f; w += f;
    }
    out[at + i] = w > 0 ? s / w : NaN;
  }
}

/** u16 grid -> deflate(left delta per row, zigzag, low bytes then high bytes). Inverse: decodeRelief. */
export function encodeRelief(q, width, height) {
  const n = width * height; const bytes = Buffer.alloc(n * 2);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const left = x ? q[i - 1] : 0; const up = y ? q[i - width] : 0; const upLeft = x && y ? q[i - width - 1] : 0;
      let d = (q[i] - (x && y ? left + up - upLeft : left + up)) & 0xffff;
      if (d > 32767) d -= 65536;
      const z = d >= 0 ? d * 2 : -d * 2 - 1;
      bytes[i] = z & 255; bytes[n + i] = z >> 8;
    }
  }
  return zlib.deflateSync(bytes, { level: 9 });
}
export function decodeRelief(bytes, width, height) { // `bytes`: inflated
  const n = width * height; const q = new Uint16Array(n);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x; const z = bytes[i] | (bytes[n + i] << 8);
      const d = z & 1 ? -((z + 1) >> 1) : z >> 1;
      const left = x ? q[i - 1] : 0; const up = y ? q[i - width] : 0; const upLeft = x && y ? q[i - width - 1] : 0;
      q[i] = (x && y ? left + up - upLeft : left + up) + d;
    }
  }
  return q;
}

const termsOf = (id) => { const { credit, citation, license } = DEV_SOURCES[id]; return { credit, citation, license }; };
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
let net = { requests: 0, bytes: 0, refused: 0 };
const CRLF2 = Buffer.from([13, 10, 13, 10]);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function ranged(url, ranges, saveNet) {
  for (let attempt = 0; ; attempt++) {
    net.requests += 1;
    let body;
    try {
      const res = await fetch(url, { headers: { Range: `bytes=${ranges.map(([a, b]) => `${a}-${b}`).join(',')}`, 'User-Agent': 'moon-patch-builder' } });
      if (res.status === 429) { net.refused += 1; saveNet(); throw Object.assign(new Error(`HTTP 429, Retry-After ${res.headers.get('retry-after')} s: stopped`), { stop: true }); }
      if (res.status !== 206) throw new Error(`HTTP ${res.status}`);
      body = Buffer.from(await res.arrayBuffer());
      net.bytes += body.length;
      saveNet();
    } catch (error) { if (error.stop || attempt >= 1) throw error; await pause(10000); continue; }
    if (ranges.length === 1) { if (body.length !== ranges[0][1] - ranges[0][0] + 1) throw new Error('short range'); return [body]; }
    const parts = []; let p = 0;
    for (const [a, b] of ranges) {
      const h = body.indexOf(CRLF2, p); const head = body.toString('latin1', p, h);
      if (!new RegExp(`Content-Range: bytes ${a}-${b}/`, 'i').test(head)) throw new Error('unexpected part');
      parts.push(body.subarray(h + 4, h + 4 + b - a + 1)); p = h + 4 + b - a + 1;
    }
    return parts;
  }
}

/** The raw window (float32, row major), from the cache or the network. */
async function window32(name, cache, offline) {
  const src = SOURCES[name]; const w = sourceWindow(src);
  const cols = w.c1 - w.c0; const rows = w.r1 - w.r0; const rowBytes = cols * 4;
  const file = path.join(cache, `${name}-${w.r0}-${w.r1}-${w.c0}-${w.c1}.f32`);
  if (!fs.existsSync(file)) {
    if (offline) throw new Error(`${file} missing (--offline)`);
    const buf = Buffer.alloc(rows * rowBytes);
    fs.mkdirSync(cache, { recursive: true });
    const netFile = path.join(cache, 'net.json');
    const log = fs.existsSync(netFile) ? JSON.parse(fs.readFileSync(netFile, 'utf8')) : {};
    net = log[name] || net;
    const saveNet = () => fs.writeFileSync(netFile, JSON.stringify({ ...log, [name]: net }, null, 1));
    const start = (r, c = 0) => src.headerBytes + ((w.r0 + r) * src.samples + c) * 4;
    for (let r = 0; r < rows; r += src.blockRows) {
      const k = Math.min(src.blockRows, rows - r);
      const block = path.join(cache, `${name}-block-${w.r0 + r}-${k}-${w.c0}-${w.c1}.f32`);
      if (!fs.existsSync(block)) {
        let part;
        if (src.multi) part = Buffer.concat(await ranged(src.url, Array.from({ length: k }, (_, n) => [start(r + n, w.c0), start(r + n, w.c0) + rowBytes - 1]), saveNet));
        else {
          const [whole] = await ranged(src.url, [[start(r), start(r + k) - 1]], saveNet);
          part = Buffer.concat(Array.from({ length: k }, (_, n) => whole.subarray((n * src.samples + w.c0) * 4, (n * src.samples + w.c1) * 4)));
        }
        fs.writeFileSync(block, part);
        await pause(1500);
      }
      fs.readFileSync(block).copy(buf, r * rowBytes);
    }
    fs.writeFileSync(file, buf);
  }
  const b = fs.readFileSync(file);
  if (b.length !== rows * rowBytes) throw new Error(`${file}: size`);
  const data = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  return { ...w, rows, cols, data, sha256: sha256(b), bytes: b.length };
}

async function main(argv) {
  const opt = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
  const cache = path.resolve(ROOT, opt('--cache', 'tmp/lot66/raw'));
  const offline = argv.includes('--offline');
  if (argv.includes('--fetch-only')) { const { bytes } = await window32(opt('--fetch-only'), cache, offline); console.log(JSON.stringify({ net, bytes })); return; }
  const layers = {};
  for (const name of ['albedo', 'relief']) {
    const w = await window32(name, cache, offline); const src = SOURCES[name];
    const width = Math.round(w.width * Math.cos((CENTER.lat * Math.PI) / 180)); const height = w.rows;
    const grid = new Float64Array(width * height);
    let nulls = 0;
    for (let r = 0; r < height; r++) {
      const row = w.data.slice(r * w.cols, (r + 1) * w.cols);
      for (let k = 0; k < row.length; k++) if (!(Math.abs(row[k]) < 1e6)) { row[k] = NaN; nulls += 1; }
      resampleRow(row, w.x0, w.width, width, grid, r * width);
    }
    let min = Infinity; let max = -Infinity; let empty = 0;
    for (const v of grid) { if (!Number.isFinite(v)) { empty += 1; continue; } if (v < min) min = v; if (v > max) max = v; }
    if (empty) throw new Error(`${name}: ${empty} empty cells`);
    layers[name] = { src, w, width, height, grid, nulls, min, max };
  }
  fs.mkdirSync(OUT, { recursive: true });
  const put = (base, ext, bytes) => { const hash = sha256(bytes); const file = `${base}-${hash.slice(0, 10)}.${ext}`; for (const f of fs.readdirSync(OUT)) if (f.startsWith(`${base}-`) && f !== file) fs.unlinkSync(path.join(OUT, f)); fs.writeFileSync(path.join(OUT, file), bytes); return { file, bytes: bytes.length, sha256: hash }; };
  const a = layers.albedo; const n = a.width * a.height;
  const rgb = new Uint8Array(n * 3); let clipped = 0;
  for (let i = 0; i < n; i++) {
    const t = (a.grid[i] - ALBEDO.black) / (ALBEDO.white - ALBEDO.black);
    if (t < 0 || t > 1) clipped += 1;
    rgb.fill(Math.round(255 * Math.min(1, Math.max(0, t)) ** (1 / ALBEDO.gamma)), i * 3, i * 3 + 3);
  }
  const albedoFile = put('schickard-albedo', 'jpg', encodeJpeg({ width: a.width, height: a.height, data: rgb, channels: 3, quality: ALBEDO.quality }));
  const d = layers.relief; const offsetM = Math.floor(d.min * 1000);
  const q = new Uint16Array(d.width * d.height);
  for (let i = 0; i < q.length; i++) q[i] = Math.round((d.grid[i] * 1000 - offsetM) / RELIEF.quantumM);
  const reliefFile = put('schickard-relief', 'bin', encodeRelief(q, d.width, d.height));
  const pixelM = (l) => ({ northSouth: +(((Math.PI / 180) * R_M) / l.src.ppd).toFixed(2), eastWestAtCentre: +((((BBOX.east - BBOX.west) * Math.PI) / 180) * R_M * Math.cos((CENTER.lat * Math.PI) / 180) / l.width).toFixed(2) });
  const common = (l) => ({ width: l.width, height: l.height, pixelM: pixelM(l), window: { rows: [l.w.r0, l.w.r1], cols: [l.w.c0, l.w.c1], bytes: l.w.bytes, sha256: l.w.sha256 }, nullSamples: l.nulls });
  const manifest = {
    note: 'Generated by dev/tour/tools/build-moon-patch.mjs. Development only (dev/tour/).',
    name: 'Schickard', body: 'Moon', radiusM: R_M, frame: 'planetocentric, positive east, Mean Earth/Polar Axis', centre: CENTER, bbox: BBOX,
    sizeKm: { northSouth: +((((BBOX.north - BBOX.south) * Math.PI) / 180) * R_M / 1000).toFixed(1), eastWestAtCentre: +((((BBOX.east - BBOX.west) * Math.PI) / 180) * R_M * Math.cos((CENTER.lat * Math.PI) / 180) / 1000).toFixed(1) },
    grid: 'row 0 = north; pixel areas; equirectangular in latitude / longitude',
    layers: {
      albedo: { ...albedoFile, sourceId: 'moonWacEmp643', ...termsOf('moonWacEmp643'), product: 'WAC_EMP_643NM_E300S3150_304P', productVersion: 'v1.2 (2020-08-31)', dataSet: 'LRO-L-LROC-5-RDR-V1.0', url: a.src.url, ...common(a),
        quantity: 'reflectance at 643 nm normalized to incidence 30, emission 0, phase 30 degrees (median of many observations)', encoding: { ...ALBEDO, jpeg: 'baseline 4:4:4, grey', clipped }, range: [+a.min.toFixed(5), +a.max.toFixed(5)] },
      relief: { ...reliefFile, sourceId: 'moonSldem2015', ...termsOf('moonSldem2015'), product: 'SLDEM2015_256_60S_0S_240_360_FLOAT', productVersion: 'V2.0 (2015-09-15)', dataSet: 'LRO-L-LOLA-4-GDR-V1.0', url: d.src.url, ...common(d),
        quantity: 'height in metres above the 1737.4 km sphere', encoding: { offsetM, quantumM: RELIEF.quantumM, format: 'deflate of u16 plane-predicted zigzag deltas, low bytes then high bytes (decodeRelief)' }, rangeM: [+(d.min * 1000).toFixed(1), +(d.max * 1000).toFixed(1)] },
    },
  };
  fs.writeFileSync(path.join(OUT, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(JSON.stringify({ albedo: { ...albedoFile, range: manifest.layers.albedo.range, clipped, size: [a.width, a.height], nulls: a.nulls }, relief: { ...reliefFile, rangeM: manifest.layers.relief.rangeM, size: [d.width, d.height], nulls: d.nulls } }, null, 1));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
