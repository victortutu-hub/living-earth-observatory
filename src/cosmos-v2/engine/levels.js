// COS-V2-06: the level format of the probe tiles (format /3) and its reading by HTTP ranges. Pure (no DOM, no Node API): the
// tiles tool and the lab probe use the same code. NOT DEPLOYED (the engine of Living Cosmos v2, COS-V2-10).
//
// The same stars, in the same order and with the same 9 quantised bytes as format /2 (tiles.js), laid out so that the
// start of a cube is enough to draw it:
// - a star is one record of 9 bytes (x, y, z on 16 bits LE relative to its cube, then the bytes of BP-RP, M_G and relErr; 11 from /4), and
//   in a cube the stars go brightest first (the stars not from Gaia, `protected`, before them), so ANY prefix of a cube is a set
//   of whole stars, and the prefix up to a level boundary is exactly the stars of that level;
// - before its stars, a cube holds the summed light of the stars from each level on (lod-math.js summariseBlock: PER_LEVEL
//   Float32 LE per level), from `lightFrom` (the first level that starts at or after its protected stars: those are never summed,
//   their light is not even stored) to the level before the last (the last level, n, holds no star);
// - the cubes are in packs: a pack is the largest subtree of the octree whose cubes take at most PACK_TARGET bytes (the rule of
//   COS-V2-05, tools/cosmos-hosting-estimate.mjs); in a pack the cubes follow in the order of the tree, each padded to 4 bytes;
//   the near block (within 25 pc: always drawn whole, never summed) is a pack of its own, without light;
// - index.json: per cube its pack, its offset, lightFrom, the offset of its stars, the level boundaries and the brightest light
//   of every level (chooseLevels needs them before any star is loaded); per pack its file and size.
// A visitor asks, per cube in view, one range: the light and the stars up to the level drawn (later views: only what is missing).
// A server that ignores Range (answers 200 with the whole file) is detected by the length of its answer: the probe then loads
// whole packs and says so.
// COS-V2-08b (format /4): every record has two more bytes, the interstellar dust of the star (dust.js: A_G and its flags), so a
// record is RECORD_BYTES = 11; and a cube's light is stored twice, one after the other: the light as observed (with the dust, as
// before), then the light with the dust taken away (?dust=0). Missing dust (a set built without it): A_G byte 255, flags 0.
import { BYTE, BYTES_PER_STAR, decodeCoord, decodeLinear, decodeRelErr, encodeBlock, putColourBV, putStar } from './tiles.js';
import { PER_LEVEL, levelsOf } from './lod-math.js';
import { DUST_BYTES, LAW, createIntrinsicColours, createIntrinsicX0, decodeAg, decodeDustFlags, removeDust } from './dust.js';
import { codeOf } from './dust-grid.js';

export const LEVELS_FORMAT = 'luminomorphism.cosmos-tiles-levels/4';
export const RECORD_BYTES = BYTES_PER_STAR + DUST_BYTES;
/** The dust kept per star in the probe arrays (levelStarSink): A_G byte, flags byte, BP-RP byte. */
export const DUST_STRIDE = 3;
/** The two lights of a cube, in this order. */
export const LIGHTS = Object.freeze(['observed', 'dustRemoved']);
export const PACK_TARGET = 16 * 1024 * 1024;
export const LIGHT_BYTES_PER_LEVEL = PER_LEVEL * 4;
const pad4 = (n) => Math.ceil(n / 4) * 4;

// ---- Records.
/**
 * The records of a block from its planes (format /2, encodeBlock): the same bytes, star by star, then the two dust bytes of each star
 * (dust: { ag, flags } Uint8Arrays of n, the bytes of dust.js; null: missing, A_G 255 and flags 0).
 */
export function interleave(planes, n, dust = null) {
  const out = new Uint8Array(n * RECORD_BYTES);
  for (let i = 0; i < n; i += 1) {
    const o = i * RECORD_BYTES;
    out[o] = planes[2 * i]; out[o + 1] = planes[2 * i + 1];
    out[o + 2] = planes[2 * (n + i)]; out[o + 3] = planes[2 * (n + i) + 1];
    out[o + 4] = planes[2 * (2 * n + i)]; out[o + 5] = planes[2 * (2 * n + i) + 1];
    out[o + 6] = planes[6 * n + i]; out[o + 7] = planes[7 * n + i]; out[o + 8] = planes[8 * n + i];
    out[o + 9] = dust ? dust.ag[i] : 255; out[o + 10] = dust ? dust.flags[i] : 0;
  }
  return out;
}
/** Encodes stars ({ x, y, z, bpRp, absG, relErr }) into records (dust: as interleave). */
export const encodeRecords = (stars, center, half, dust = null) => interleave(encodeBlock(stars, center, half), stars.length, dust);
/** Decodes records into plain values, as decodeBlock does for planes (null for a missing value), with the dust (ag, dustFlags). */
export function decodeRecords(bytes, count, center, half) {
  const out = { x: new Float64Array(count), y: new Float64Array(count), z: new Float64Array(count), bpRp: new Array(count), absG: new Array(count), relErr: new Array(count), ag: new Array(count), dustFlags: new Array(count) };
  for (let i = 0; i < count; i += 1) {
    const [x, y, z, c, m, e, a, f] = recordAt(bytes, i);
    out.x[i] = decodeCoord(x, center[0], half); out.y[i] = decodeCoord(y, center[1], half); out.z[i] = decodeCoord(z, center[2], half);
    out.bpRp[i] = decodeLinear(c, BYTE.bpRp); out.absG[i] = decodeLinear(m, BYTE.absG); out.relErr[i] = decodeRelErr(e);
    out.ag[i] = decodeAg(a); out.dustFlags[i] = decodeDustFlags(f);
  }
  return out;
}
/** The fields of record i: [x, y, z (16 bits), bpRp, absG, relErr, A_G, dust flags (bytes)]. */
export function recordAt(bytes, i) {
  const o = i * RECORD_BYTES;
  return [bytes[o] | (bytes[o + 1] << 8), bytes[o + 2] | (bytes[o + 3] << 8), bytes[o + 4] | (bytes[o + 5] << 8), bytes[o + 6], bytes[o + 7], bytes[o + 8], bytes[o + 9], bytes[o + 10]];
}

// ---- The layout of a cube.
/** The first level whose light is stored: the first that starts at or after the protected stars (they are never summed). */
export function lightFrom(levels, protectedCount = 0) {
  let j = 0; while (j < levels.length - 1 && levels[j] < protectedCount) j += 1;
  return j;
}
/** A cube of `count` stars with `protectedCount` protected ones: levels, light (levels stored, bytes: both lights), stars bytes, padded size. */
export function cubeLayout(count, protectedCount = 0, { light = true } = {}) {
  const levels = levelsOf(count); const from = lightFrom(levels, protectedCount);
  const lightLevels = light ? Math.max(0, levels.length - 1 - from) : 0;
  const lightBytes = LIGHTS.length * lightLevels * LIGHT_BYTES_PER_LEVEL; const starsBytes = count * RECORD_BYTES;
  return { levels, lightFrom: from, lightLevels, lightBytes, starsBytes, bytes: pad4(lightBytes + starsBytes) };
}
/** The stored light of a cube: the sums of summariseBlock (Float64, levels x PER_LEVEL) of levels from .. from + lightLevels, as Float32 LE. */
export function encodeLight(sums, from, lightLevels) {
  const out = new Uint8Array(lightLevels * LIGHT_BYTES_PER_LEVEL); const view = new DataView(out.buffer);
  for (let j = 0; j < lightLevels; j += 1) for (let v = 0; v < PER_LEVEL; v += 1) view.setFloat32((j * PER_LEVEL + v) * 4, sums[(from + j) * PER_LEVEL + v], true);
  return out;
}
/** COS-V2-08b: both lights of a cube (sums as encodeLight takes them), observed first, then without the dust. */
export function encodeLights(observed, dustRemoved, from, lightLevels) {
  const a = encodeLight(observed, from, lightLevels); const b = encodeLight(dustRemoved, from, lightLevels);
  const out = new Uint8Array(a.length + b.length); out.set(a, 0); out.set(b, a.length); return out;
}
/**
 * The sums of a cube for diffuseAt from its stored light: NaN for the levels below lightFrom (never to be used: their light
 * would hold protected stars), zero for the last level (no star from it on). bytes: both lights of the cube (encodeLights); which:
 * 'observed' (as the stars were measured: with the dust) or 'dustRemoved' (?dust=0).
 */
export function decodeLight(bytes, levelCount, from, which = 'observed') {
  const w = LIGHTS.indexOf(which); if (w < 0) throw new Error(`light: no light "${which}"`);
  const half = bytes.byteLength / LIGHTS.length; bytes = bytes.subarray(w * half, (w + 1) * half);
  const sums = new Float64Array(levelCount * PER_LEVEL); const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  sums.fill(Number.NaN, 0, from * PER_LEVEL);
  const stored = bytes.byteLength / LIGHT_BYTES_PER_LEVEL;
  if (stored !== Math.max(0, levelCount - 1 - from)) throw new Error(`light: ${stored} levels stored, expected ${Math.max(0, levelCount - 1 - from)}`);
  for (let j = 0; j < stored; j += 1) for (let v = 0; v < PER_LEVEL; v += 1) sums[(from + j) * PER_LEVEL + v] = view.getFloat32((j * PER_LEVEL + v) * 4, true);
  return sums;
}

// ---- Packs (COS-V2-05).
/**
 * The pack of every leaf: the largest cube of the octree above it (its ancestor at the smallest depth) whose leaves together take
 * at most `target` bytes (size(leaf)); a leaf larger than that is a pack alone. half: the half side of the root cube (centred on
 * the Sun). Returns a key per leaf ("depth:i,j,k").
 */
export function packKeys(leaves, half, size, target = PACK_TARGET) {
  const anc = (l, d) => { const h = half / 2 ** d; return `${d}:${[0, 1, 2].map((a) => Math.floor((l.center[a] + half) / (2 * h))).join(',')}`; };
  const totals = new Map();
  for (const l of leaves) { const s = size(l); for (let d = 0; d <= l.depth; d += 1) { const k = anc(l, d); totals.set(k, (totals.get(k) ?? 0) + s); } }
  return leaves.map((l) => { for (let d = 0; d <= l.depth; d += 1) { const k = anc(l, d); if (totals.get(k) <= target) return k; } return anc(l, l.depth); });
}

// ---- Reading.
/** The summary chooseLevels needs, from the index alone (sums: filled when the light of the cube arrives). */
export function summaryOf(block) {
  const levels = Int32Array.from(block.levels);
  const sums = new Float64Array(levels.length * PER_LEVEL).fill(Number.NaN); sums.fill(0, (levels.length - 1) * PER_LEVEL);
  return { levels, brightest: Float64Array.from(block.brightest), center: block.center, sums };
}
/** The stars a cube must hold for a choice of chooseLevels ({ j, f, visible }), and whether its light is used. */
export function wantOf(choice, levels, count) {
  if (!choice.visible) return { stars: 0, light: false };
  return { stars: choice.f > 0 ? levels[choice.j + 1] : levels[choice.j], light: levels[choice.j] < count };
}
/**
 * The ranges (bytes of the pack, end exclusive) that bring the cubes to what they want. have[b]: { stars, light } already held;
 * wants: Map block -> { stars, light }. A cube's light and the start of its stars are one range.
 */
export function planRanges(blocks, have, wants) {
  const out = [];
  for (const [b, w] of wants) {
    const blk = blocks[b]; const h = have[b];
    const needLight = w.light && !h.light && blk.lightBytes > 0; const from = h.stars; const to = Math.max(h.stars, Math.min(w.stars, blk.count));
    const starsAt = (k) => blk.starsOffset + k * RECORD_BYTES;
    if (needLight && from === 0) { out.push({ block: b, pack: blk.pack, start: blk.offset, end: starsAt(to), light: true, from, to }); continue; }
    if (needLight) out.push({ block: b, pack: blk.pack, start: blk.offset, end: blk.starsOffset, light: true, from: 0, to: 0 });
    if (to > from) out.push({ block: b, pack: blk.pack, start: starsAt(from), end: starsAt(to), light: false, from, to });
  }
  return out;
}

/**
 * The loader of the level format. index: index.json (blocks with pack, offset, starsOffset, lightBytes, count; packs with file
 * and bytes). fetchRange(file, start, end) -> ArrayBuffer (the answer's body, whatever its length); fetchWhole(file) -> ArrayBuffer.
 * onLight(block, bytes) and onRecords(block, fromStar, bytes) receive what arrives. onNote(text) is told, once, when the server
 * does not honour Range (the answer to a range is the whole pack): from then on whole packs are loaded, each once.
 * COS-V2-15: known() -> 'range' | 'whole' | null: what is already known of the server (the app asks once, at the start, and stops the answer).
 * COS-V2-17b: room() is awaited before what came is delivered: several answers in one frame are read one after the other, the page drawing between them.
 */
export function createLevelLoader({ index, fetchRange, fetchWhole, onLight, onRecords, onNote = () => {}, concurrency = 6, known = () => null, room = null }) {
  const blocks = index.blocks;
  const have = blocks.map(() => ({ stars: 0, light: false }));
  const whole = new Map(); // pack -> Uint8Array (a pack loaded whole)
  const stats = { requests: 0, bodyBytes: 0, rangeRequests: 0, wholeRequests: 0, wholePacks: [] };
  let mode = 'unknown'; // 'range' once a range came back as asked; 'whole' when the server answered a range with the whole pack

  const deliver = (r, bytes) => {
    const blk = blocks[r.block];
    if (r.light) {
      const light = bytes.subarray(blk.offset - r.start, blk.starsOffset - r.start);
      onLight(r.block, light); have[r.block].light = true;
    }
    if (r.to > r.from) {
      const at = blk.starsOffset + r.from * RECORD_BYTES - r.start;
      onRecords(r.block, r.from, bytes.subarray(at, at + (r.to - r.from) * RECORD_BYTES));
      have[r.block].stars = r.to;
    }
  };
  const loadWhole = async (pack) => {
    if (whole.has(pack)) return whole.get(pack);
    const p = (async () => {
      const buf = await fetchWhole(index.packs[pack].file); stats.requests += 1; stats.wholeRequests += 1; stats.bodyBytes += buf.byteLength;
      if (buf.byteLength !== index.packs[pack].bytes) throw new Error(`${index.packs[pack].file}: ${buf.byteLength} bytes, the index says ${index.packs[pack].bytes}`);
      stats.wholePacks.push(index.packs[pack].file);
      return new Uint8Array(buf);
    })();
    whole.set(pack, p);
    return p;
  };
  const fromWhole = async (r) => { const all = await loadWhole(r.pack); deliver(r, all.subarray(r.start, r.end)); };
  const one = async (r) => {
    if (mode === 'whole') { await fromWhole(r); return; }
    const buf = await fetchRange(index.packs[r.pack].file, r.start, r.end); stats.requests += 1; stats.rangeRequests += 1; stats.bodyBytes += buf.byteLength;
    const asked = r.end - r.start;
    // A range that is the whole pack says nothing about the server: the mode is decided by the next one.
    if (buf.byteLength === asked) { if (mode === 'unknown' && asked !== index.packs[r.pack].bytes) mode = 'range'; if (room) await room(); deliver(r, new Uint8Array(buf)); return; }
    if (buf.byteLength === index.packs[r.pack].bytes) {
      // The server ignored Range: what came is the whole pack. Keep it; from now on whole packs, each once.
      if (mode !== 'whole') { mode = 'whole'; onNote(`the server does not answer HTTP Range requests with 206 (a range of ${asked} bytes of ${index.packs[r.pack].file} came back as the whole file, ${buf.byteLength} bytes): loading whole packs instead`); }
      stats.wholePacks.push(index.packs[r.pack].file);
      const all = new Uint8Array(buf); if (!whole.has(r.pack)) whole.set(r.pack, Promise.resolve(all));
      deliver(r, all.subarray(r.start, r.end));
      return;
    }
    throw new Error(`${index.packs[r.pack].file}: asked bytes ${r.start}-${r.end - 1} (${asked}), got ${buf.byteLength}`);
  };

  return {
    get mode() { return mode; },
    stats,
    have,
    /** Brings the cubes to what they want (Map block -> { stars, light }; the near block: all its stars, its pack holds only it). */
    /** COS-V2-25: still() false: no other range is asked for (the visitor chose something else); most: how many ranges may fail before the rest is given up (what came is kept, then the first failure is thrown, with the cubes that failed (blocks), and whether nothing at all came (none)). Without them, as before. */
    async ensure(wants, { still = () => true, most = null } = {}) {
      if (mode === 'unknown') mode = known() ?? 'unknown'; const list = planRanges(blocks, have, wants);
      if (!list.length) return { requests: 0 };
      const before = stats.requests;
      // One range at a time until an answer tells whether the server honours Range.
      let i = 0; while (mode === 'unknown' && i < list.length) { await one(list[i]); i += 1; }
      const rest = list.slice(i);
      if (mode === 'whole') { for (const r of rest) { if (!still()) break; await fromWhole(r); } return { requests: stats.requests - before }; }
      let next = 0;
      if (most !== null) {
        const failed = []; const lost = []; await Promise.all(Array.from({ length: Math.min(concurrency, rest.length) }, async () => { while (next < rest.length && failed.length < most && still()) { const r = rest[next]; next += 1; try { await one(r); } catch (e) { failed.push(e); lost.push(r.block); } } }));
        if (failed.length) throw Object.assign(new Error(failed[0].message, { cause: failed[0] }), { blocks: lost, none: stats.requests === before }); return { requests: stats.requests - before };
      }
      await Promise.all(Array.from({ length: Math.min(concurrency, rest.length) }, async () => { while (next < rest.length) { const r = rest[next]; next += 1; await one(r); } }));
      return { requests: stats.requests - before };
    },
  };
}

/**
 * A digest of what a frame draws, to compare two formats: per drawn part ({ block, first, count, j, f }) its block, count, level
 * and fade (Float64 bits), then every star drawn: position, range, M_G (Float32 bits) and colour (bytes). FNV-1a 32 bits.
 */
export function drawnDigest(stars, parts) {
  let h = 0x811c9dc5; let n = 0;
  const mix = (v) => { for (let s = 0; s < 32; s += 8) { h ^= (v >>> s) & 0xff; h = Math.imul(h, 0x01000193) >>> 0; } };
  const p32 = new Uint32Array(stars.position.buffer, stars.position.byteOffset, stars.position.length);
  const r32 = new Uint32Array(stars.range.buffer, stars.range.byteOffset, stars.range.length);
  const a32 = new Uint32Array(stars.absG.buffer, stars.absG.byteOffset, stars.absG.length);
  const c32 = new Uint32Array(stars.colour.buffer, stars.colour.byteOffset, stars.colour.length / 4);
  const f64 = new Float64Array(1); const f32 = new Uint32Array(f64.buffer);
  for (const p of parts) {
    mix(p.block); mix(p.count); mix(p.j ?? 0); f64[0] = p.f ?? 0; mix(f32[0]); mix(f32[1]);
    for (let k = p.first; k < p.first + p.count; k += 1) { mix(p32[k * 3]); mix(p32[k * 3 + 1]); mix(p32[k * 3 + 2]); mix(r32[k * 2]); mix(r32[k * 2 + 1]); mix(a32[k]); mix(c32[k]); n += 1; }
  }
  return { digest: h.toString(16).padStart(8, '0'), stars: n, parts: parts.length };
}

/**
 * The arrays of readTiles for the level format, filled as records arrive (index blocks in order; first: the first star of each).
 * COS-V2-08b: out.dust (Uint8Array, DUST_STRIDE per star: A_G byte, flags byte, BP-RP byte for the panel) is filled too; dust: true
 * draws the stars as observed (with the dust), false takes it away (dust.js removeDust).
 */
/** COS-V2-09b: the floats per star of out.dustAttr (x0, DUST_CODE, A_G of 08b, E(BP-RP) of 08b). */
export const DUST_ATTR = 4;
export function levelStarSink(index, out, tables, colourOfBV = null, { dust = true, camera = null } = {}) {
  const firsts = []; let first = 0; for (const b of index.blocks) { firsts.push(first); first += b.count; }
  // COS-V2-17: the stars drawn with their B-V: those not from Gaia, and those of Gaia whose BP-RP cannot be used (tiles.js COLOUR_RULE; index.colourBV: [block, index, B-V, HIP], pack-loading.mjs)
  const bvOf = index.blocks.map(() => null); const drawnBy = (b, i, bV) => { (bvOf[b] ??= new Map()).set(i, bV); }; for (const e of index.nonGaia ?? []) drawnBy(e.block, e.index, e.bV); for (const [b, i, bV] of index.colourBV ?? []) drawnBy(b, i, bV);
  // COS-V2-20: and those drawn with their exact M_G: the brightest of the sky, and those more luminous than the byte can say (index.absG: [block, index, M_G], bright-mag.mjs)
  const absGOf = index.blocks.map(() => null); for (const [b, i, v] of index.absG ?? []) (absGOf[b] ??= new Map()).set(i, v);
  if (!out.dust) out.dust = new Uint8Array(first * DUST_STRIDE).fill(255);
  const intrinsic = dust ? null : createIntrinsicColours();
  // COS-V2-09b, camera ({ typical: M_G -> BP-RP, the Mamajek dwarf rows }): the stars stay as observed (their M_G and colour hold the
  // dust of the Sun-star line, 08b), and per star out.dustAttr (DUST_ATTR floats) for the camera line's differential correction: the
  // intrinsic BP-RP (or the typical one of its M_G0 for a star without BP-RP), the DUST_CODE, the A_G of 08b and its E(BP-RP)
  // (observed BP-RP - intrinsic; 0 without BP-RP).
  if (camera && !dust) throw new Error('levelStarSink: the camera line starts from the stars as observed (dust: true)');
  const x0Of = camera ? createIntrinsicX0() : null;
  if (camera && !out.dustAttr) out.dustAttr = new Float32Array(first * DUST_ATTR);
  out.lacking ??= new Set(); // COS-V2-17b: the stars here with a measurement missing (select.js missingOf), for their rings: found as they come, not looked for among a million
  /** One star (its number k in the set, fromStar + i in the block) from record i of bytes. held: only its place is held (putSome). */
  const putOne = (b, blk, n, bytes, i, held = false) => {
    const k = firsts[b] + n; const [x, y, z, c, m, e, a, f] = recordAt(bytes, i);
    putStar(out, k, tables, blk.center, blk.half, x, y, z, c, m, e);
    if (colourOfBV && bvOf[b] !== null) putColourBV(out, k, bvOf[b].get(n), colourOfBV);
    out.dust[k * DUST_STRIDE] = a; out.dust[k * DUST_STRIDE + 1] = f; out.dust[k * DUST_STRIDE + 2] = c;
    if (!held && (out.absG[k] >= 90 || out.colour[k * 4 + 3] === 0)) out.lacking.add(k); if (!dust) removeDust(out, k, tables, intrinsic, c, m, a);
    if (!held && absGOf[b]?.has(n)) out.absG[k] += absGOf[b].get(n) - decodeLinear(m, BYTE.absG);
    if (camera) {
      const absG = decodeLinear(m, BYTE.absG); const ag = decodeAg(a); const has = absG !== null && ag !== null;
      const coloured = has && c !== BYTE.missing; const x0 = has ? (x0Of(c, a, absG) ?? camera.typical(absG - ag)) : 0;
      const o = k * DUST_ATTR; out.dustAttr[o] = x0; out.dustAttr[o + 1] = codeOf(has, coloured, has && absG < LAW.hrdTopAbsG);
      out.dustAttr[o + 2] = has ? ag : 0; out.dustAttr[o + 3] = coloured ? decodeLinear(c, BYTE.bpRp) - x0 : 0;
    }
  };
  return {
    firsts,
    /** Puts records [fromStar, fromStar + n) of block b. */
    put(b, fromStar, bytes) {
      const blk = index.blocks[b]; const n = bytes.byteLength / RECORD_BYTES;
      for (let i = 0; i < n; i += 1) putOne(b, blk, fromStar + i, bytes, i);
      return { first: firsts[b] + fromStar, count: n };
    },
    /**
     * COS-V2-15: the stars of block b that are inside one tier (tools/cosmos-v2/pack-loading.mjs stars-100): bits says which of its stars, records holds
     * those, in the same order. The others are put at the corner of the cube farthest from the Sun, without light (so in no tier that is on: not drawn,
     * not picked, no ring), but for the first `kept`, which are there already.
     */
    putSome(b, bits, records, kept = 0) {
      const blk = index.blocks[b]; const none = new Uint8Array(RECORD_BYTES).fill(255); for (let a = 0; a < 3; a += 1) if (blk.center[a] < 0) { none[2 * a] = 0; none[2 * a + 1] = 0; } none[10] = 0; let i = 0;
      for (let n = 0; n < blk.count; n += 1) { if (bits[n >> 3] & (1 << (n & 7))) { putOne(b, blk, n, records, i); i += 1; } else if (n >= kept) putOne(b, blk, n, none, 0, true); }
      if (i * RECORD_BYTES !== records.byteLength) throw new Error(`cube ${b}: ${records.byteLength} bytes of records for ${i} stars`); return { first: firsts[b], count: blk.count };
    },
  };
}
