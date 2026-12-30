// COS-V2-17: writes what the diagram of colour and brightness of Living Cosmos v2 reads when it is opened (tmp/cos-v2-17/data/, never at the start). Local only,
// explicitly invoked, after build-star-colour.mjs; reads the builds of the earlier lots, changes none:
//
//   node --max-old-space-size=6144 tools/cosmos-v2/build-diagram.mjs
//
//   diagram-stars.bin  every star within 100 pc that is on the diagram: where it is in space (as in the level set) and on the diagram, with the dust and without it
//   diagram-map.bin    how many stars of 100-200 and 200-300 pc fall in each small box, from all of them, with the dust and without it
//   diagram.json       the counts, the stars with a computed colour, those of the constellations, the share fainter than the Sun by volume
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { FILES_FORMAT } from '../../src/cosmos-v2/app/data-files.js';
import { DIAGRAM_FORMAT, KIND, KINDS, LARGEST, MAP, absGOf, boxOf, inside, standsAt } from '../../src/cosmos-v2/engine/diagram.js';
import { decodeAg, intrinsicOf } from '../../src/cosmos-v2/engine/dust.js';
import { RECORD_BYTES } from '../../src/cosmos-v2/engine/levels.js';
import { RAW_BYTES } from '../../src/cosmos-v2/engine/star-raw.js';
import { intervalOf } from '../../src/cosmos-v2/app/constellations.js';
import { TIERS_PC, tierOfDistance } from '../../src/cosmos-v2/engine/tiers.js';
import { decodeCoord } from '../../src/cosmos-v2/engine/tiles.js';
import { STAR_COLOUR_FORMAT, readHipparcos } from './build-star-colour.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url))); const at = (...p) => path.join(ROOT, ...p); const json = (...p) => JSON.parse(fs.readFileSync(at(...p), 'utf8')); const OUT = at('tmp', 'cos-v2-17', 'data'); const t0 = Date.now(); const log = (s) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)} s] ${s}`);
const index = json('tmp', 'cos-v2-06', 'index.json'); const made = json('tmp', 'cos-v2-17', 'star-colour.json'); const raw = fs.readFileSync(at('tmp', 'cos-v2-13', 'star-raw', 'star-raw.bin')); const sun = json('assets', 'cosmos', 'cosmos-meta.json').sun; const hip = readHipparcos(ROOT);
if (made.format !== STAR_COLOUR_FORMAT || made.levelsBuiltAt !== index.builtAt || json('tmp', 'cos-v2-13', 'star-raw', 'star-raw.json').levelsBuiltAt !== index.builtAt) throw new Error('the builds are not of the same stars');
const f = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4); if (RAW_BYTES !== 64) throw new Error('another record'); const db = fs.readFileSync(at('tmp', 'cos-v2-13', 'star-raw', 'distance.bin')); const pc = new Float32Array(db.buffer.slice(db.byteOffset, db.byteOffset + db.length)); const flags = new Uint32Array(raw.buffer, raw.byteOffset, raw.length / 4); // COS-V2-18: the distances; bit 24: an uncertain colour
const firsts = []; { let k = 0; for (const b of index.blocks) { firsts.push(k); k += b.count; } }
const colourOf = new Map(made.stars.filter((s) => s.k !== null).map((s) => [s.k, s])); const others = new Map(index.nonGaia.map((e) => [firsts[e.block] + e.index, e]));
/** The colour a star has without the dust, from a table (0.05 mag of colour by the steps of A_G): the inversion of the law is too slow for six million stars. */
const X = { from: -3, step: 0.05, n: 360 }; const table = [new Map(), new Map()];
function withoutDust(x, agByte, y) { const ag = decodeAg(agByte); if (!(ag > 0)) return x; const top = y < 5 ? 1 : 0; const t = table[top]; let row = t.get(agByte); if (!row) { row = Float64Array.from({ length: X.n }, (_, i) => { const v = X.from + i * X.step; return v - intrinsicOf(v, ag, top ? 0 : 10).x0; }); t.set(agByte, row); } const p = (x - X.from) / X.step; const i = Math.min(X.n - 2, Math.max(0, Math.floor(p))); return x - (row[i] + (row[i + 1] - row[i]) * (p - i)); }

const depths = TIERS_PC.map(() => ({ total: 0, kinds: KINDS.map(() => 0), outside: 0, outsideRemoved: 0, unsure: 0 })); const computed = []; const off = []; const placeOfK = new Map(); const wanted = new Set();
const cons = JSON.parse(zlib.gunzipSync(fs.readFileSync(at('tmp', 'cos-v2-16', 'data', json('tmp', 'cos-v2-16', 'data', 'files.json').files['constellations.json'].file)))); for (const s of cons.stars) if (s.k !== null) wanted.add(s.k);
const maps = Array.from({ length: 4 }, () => new Uint32Array(MAP.w * MAP.h)); const near = { blocks: [], bits: [], rows: [] }; const VOLUMES = [10, 15, 20, 25, 50, 100, 200, 300]; const fainter = VOLUMES.map(() => ({ stars: 0, fainter: 0, noMagnitude: 0 }));
index.blocks.forEach((b, bi) => {
  const P = fs.readFileSync(at('tmp', 'cos-v2-06', index.packs[b.pack].file)).subarray(b.starsOffset, b.starsOffset + b.count * RECORD_BYTES); const bits = Buffer.alloc(Math.ceil(b.count / 8)); let kept = 0;
  for (let i = 0; i < b.count; i += 1) {
    const k = firsts[bi] + i; const o = i * RECORD_BYTES; const q = [0, 1, 2].map((a) => P.readUInt16LE(o + 2 * a)); const dist = Math.hypot(...q.map((v, a) => Math.fround(decodeCoord(v, b.center[a], b.half)))); const tier = tierOfDistance(pc[3 * k]); const D = depths[tier]; D.total += 1;
    const other = others.get(k); const c = colourOf.get(k); const g = Number.isNaN(f[k * 16 + 7]) ? null : f[k * 16 + 7]; const bpRp = Number.isNaN(f[k * 16 + 8]) ? null : f[k * 16 + 8]; const absG = other ? other.absG : g === null ? null : absGOf(g, pc[3 * k]);
    const s = standsAt({ g, bpRp, bV: other?.bV ?? c?.bV ?? null, vI: c?.vI ?? (other?.hip ? hip.get(String(other.hip))?.vI : null) ?? null, absG });
    VOLUMES.forEach((v, n) => { if (dist >= v) return; const F = fainter[n]; F.stars += 1; if (absG === null) F.noMagnitude += 1; else if (absG > sun.absG) F.fainter += 1; });
    if (s.x === null) { D.kinds[s.kind] += 1; if (wanted.has(k)) placeOfK.set(k, [s.kind]); continue; }
    const agByte = P[o + 9]; const ag = decodeAg(agByte); if (ag === null) throw new Error(`star ${k}: a brightness and no A_G`); const x0 = withoutDust(s.x, agByte, s.y); const y0 = s.y - ag; if (boxOf(s.x, s.y) < 0 || boxOf(x0, y0) < 0) { D.kinds[KIND.offFrame] += 1; off.push([k, tier, s.x, s.y]); if (wanted.has(k)) placeOfK.set(k, [KIND.offFrame]); continue; } D.kinds[s.kind] += 1;
    if (!inside(s.x, s.y)) D.outside += 1; if (s.kind === KIND.measured && (flags[k * 16 + 11] & (1 << 24)) !== 0) D.unsure += 1; if (!inside(x0, y0)) D.outsideRemoved += 1; if (s.kind === KIND.computed) computed.push([k, tier, s.x, s.y, x0, y0].map((v) => Number(v.toFixed(4)))); if (wanted.has(k)) placeOfK.set(k, [s.kind, s.x, s.y, x0, y0].map((v) => Number(v.toFixed(4))));
    if (tier === 0) { bits[i >> 3] |= 1 << (i & 7); kept += 1; near.rows.push([...q, s.x, s.y, x0, y0, P[o + 8]]); } else { maps[tier - 1][boxOf(s.x, s.y)] += 1; maps[tier + 1][boxOf(x0, y0)] += 1; }
  }
  if (kept) { near.blocks.push([bi, kept]); near.bits.push(bits); }
}); log(JSON.stringify(depths));
// the planes: first the bits (which stars of each cube), then 7 planes of 16 bits (low bytes, then high bytes: they pack better), then the byte of the error of the distance
const N = near.rows.length; const u16 = (v, [a, b]) => Math.round(((v - a) / (b - a)) * 65535); const planes = [(r) => r[0], (r) => r[1], (r) => r[2], (r) => u16(r[3], LARGEST.x), (r) => u16(r[4], LARGEST.y), (r) => u16(r[5], LARGEST.x), (r) => u16(r[6], LARGEST.y)]; const bitsAll = Buffer.concat(near.bits); const body = Buffer.alloc(bitsAll.length + N * 15); bitsAll.copy(body); let p = bitsAll.length;
for (const of of planes) { near.rows.forEach((r, i) => { const v = of(r); body[p + i] = v & 255; body[p + N + i] = v >> 8; }); p += 2 * N; } near.rows.forEach((r, i) => { body[p + i] = r[7]; });
const most = maps.map((m) => m.reduce((a, v) => Math.max(a, v), 0)); if (Math.max(...most) > 65535) throw new Error('a box holds more than 65535'); const mapBody = Buffer.from(Uint16Array.from({ length: 4 * MAP.w * MAP.h }, (_, i) => maps[i % 4][i >> 2]).buffer); for (const t of [1, 2]) for (const v of [0, 2]) { const s = maps[t - 1 + v].reduce((a, x) => a + x, 0); if (s !== depths[t].kinds[0] + depths[t].kinds[1]) throw new Error('the map does not hold every star'); }
const round = (r) => r.map((v) => Number(v.toFixed(4))); const figure = cons.stars.map((s) => { if (s.k !== null) return placeOfK.get(s.k); const st = standsAt({ g: s.g, bpRp: s.bpRp, bV: s.bV, vI: hip.get(String(s.hip))?.vI ?? null, absG: s.g === null || !(s.plx > 0) ? null : absGOf(s.g, intervalOf(s).dist50) }); return st.x === null ? [st.kind] : [st.kind, ...round([st.x, st.y])]; });
const meta = { format: DIAGRAM_FORMAT, levelsBuiltAt: index.builtAt, constellationsBuiltAt: cons.builtAt, stars: N, blocks: near.blocks, bits: bitsAll.length, depths, computed, figures: figure, fainter: VOLUMES.map((pc, i) => ({ pc, ...fainter[i] })), most };
fs.mkdirSync(OUT, { recursive: true }); const files = {}; const keep = new Set(['files.json']); for (const [name, b] of [['diagram.json', Buffer.from(JSON.stringify(meta))], ['diagram-stars.bin', body], ['diagram-map.bin', mapBody]]) { const file = `${name.replace(/\.[a-z]+$/, '')}.${crypto.createHash('sha256').update(b).digest('hex').slice(0, 16)}.gz.bin`; const gz = zlib.gzipSync(b, { level: 9 }); fs.writeFileSync(path.join(OUT, file), gz); files[name] = { file, bytes: gz.length, raw: b.length }; keep.add(file); log(`${name}: ${b.length} -> ${gz.length}`); }
for (const old of fs.readdirSync(OUT)) if (!keep.has(old) && /^diagram.*\.gz\.bin$/.test(old)) fs.unlinkSync(path.join(OUT, old)); // of an earlier run of this tool
fs.writeFileSync(path.join(OUT, 'files.json'), JSON.stringify({ format: FILES_FORMAT, build: crypto.createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 16), files }));
for (const v of meta.fainter) log(`within ${v.pc} pc: ${v.fainter} of ${v.stars - v.noMagnitude} fainter than the Sun, ${(100 * v.fainter / (v.stars - v.noMagnitude)).toFixed(2)} %`); log(`off the largest frame: ${off.length} ${JSON.stringify(off.slice(0, 12))}`); log(`computed: ${computed.length}, by depth ${TIERS_PC.map((_, t) => computed.filter((c) => c[1] === t).length)}`);
for (const n of ['Betelgeuse', 'Rigel', 'Bellatrix', 'Mintaka', 'Alnilam', 'Alnitak', 'Saiph', 'Meissa']) { const i = cons.stars.findIndex((s) => s.name === n); console.log(n, cons.stars[i].k, figure[i]); }
