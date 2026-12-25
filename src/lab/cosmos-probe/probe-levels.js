// COS-V2-06: the level format of the probe tiles (format /3) and its reading by HTTP ranges. Pure (no DOM, no Node API): the
// tiles tool and the lab probe use the same code. LAB ONLY.
//
// The same stars, in the same order and with the same 9 quantised bytes as format /2 (probe-tiles.js), laid out so that the
// start of a cube is enough to draw it:
// - a star is one record of 9 bytes (x, y, z on 16 bits LE relative to its cube, then the bytes of BP-RP, M_G and relErr), and
//   in a cube the stars go brightest first (the stars not from Gaia, `protected`, before them), so ANY prefix of a cube is a set
//   of whole stars, and the prefix up to a level boundary is exactly the stars of that level;
// - before its stars, a cube holds the summed light of the stars from each level on (probe-lod-math.js summariseBlock: PER_LEVEL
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
import { BYTE, BYTES_PER_STAR, decodeCoord, decodeLinear, decodeRelErr, encodeBlock, putColourBV, putStar } from './probe-tiles.js';
import { PER_LEVEL, levelsOf } from './probe-lod-math.js';

export const LEVELS_FORMAT = 'luminomorphism.cosmos-tiles-levels/3';
export const PACK_TARGET = 16 * 1024 * 1024;
export const LIGHT_BYTES_PER_LEVEL = PER_LEVEL * 4;
const pad4 = (n) => Math.ceil(n / 4) * 4;

// ---- Records.
/** The records of a block from its planes (format /2, encodeBlock): the same bytes, star by star. */
export function interleave(planes, n) {
  const out = new Uint8Array(n * BYTES_PER_STAR);
  for (let i = 0; i < n; i += 1) {
    const o = i * BYTES_PER_STAR;
    out[o] = planes[2 * i]; out[o + 1] = planes[2 * i + 1];
    out[o + 2] = planes[2 * (n + i)]; out[o + 3] = planes[2 * (n + i) + 1];
    out[o + 4] = planes[2 * (2 * n + i)]; out[o + 5] = planes[2 * (2 * n + i) + 1];
    out[o + 6] = planes[6 * n + i]; out[o + 7] = planes[7 * n + i]; out[o + 8] = planes[8 * n + i];
  }
  return out;
}
/** Encodes stars ({ x, y, z, bpRp, absG, relErr }) into records. */
export const encodeRecords = (stars, center, half) => interleave(encodeBlock(stars, center, half), stars.length);
/** Decodes records into plain values, as decodeBlock does for planes (null for a missing value). */
export function decodeRecords(bytes, count, center, half) {
  const out = { x: new Float64Array(count), y: new Float64Array(count), z: new Float64Array(count), bpRp: new Array(count), absG: new Array(count), relErr: new Array(count) };
  for (let i = 0; i < count; i += 1) {
    const [x, y, z, c, m, e] = recordAt(bytes, i);
    out.x[i] = decodeCoord(x, center[0], half); out.y[i] = decodeCoord(y, center[1], half); out.z[i] = decodeCoord(z, center[2], half);
    out.bpRp[i] = decodeLinear(c, BYTE.bpRp); out.absG[i] = decodeLinear(m, BYTE.absG); out.relErr[i] = decodeRelErr(e);
  }
  return out;
}
/** The fields of record i: [x, y, z (16 bits), bpRp, absG, relErr (bytes)]. */
export function recordAt(bytes, i) {
  const o = i * BYTES_PER_STAR;
  return [bytes[o] | (bytes[o + 1] << 8), bytes[o + 2] | (bytes[o + 3] << 8), bytes[o + 4] | (bytes[o + 5] << 8), bytes[o + 6], bytes[o + 7], bytes[o + 8]];
}

// ---- The layout of a cube.
/** The first level whose light is stored: the first that starts at or after the protected stars (they are never summed). */
export function lightFrom(levels, protectedCount = 0) {
  let j = 0; while (j < levels.length - 1 && levels[j] < protectedCount) j += 1;
  return j;
}
/** A cube of `count` stars with `protectedCount` protected ones: levels, light (levels stored, bytes), stars bytes, padded size. */
export function cubeLayout(count, protectedCount = 0, { light = true } = {}) {
  const levels = levelsOf(count); const from = lightFrom(levels, protectedCount);
  const lightLevels = light ? Math.max(0, levels.length - 1 - from) : 0;
  const lightBytes = lightLevels * LIGHT_BYTES_PER_LEVEL; const starsBytes = count * BYTES_PER_STAR;
  return { levels, lightFrom: from, lightLevels, lightBytes, starsBytes, bytes: pad4(lightBytes + starsBytes) };
}
/** The stored light of a cube: the sums of summariseBlock (Float64, levels x PER_LEVEL) of levels from .. from + lightLevels, as Float32 LE. */
export function encodeLight(sums, from, lightLevels) {
  const out = new Uint8Array(lightLevels * LIGHT_BYTES_PER_LEVEL); const view = new DataView(out.buffer);
  for (let j = 0; j < lightLevels; j += 1) for (let v = 0; v < PER_LEVEL; v += 1) view.setFloat32((j * PER_LEVEL + v) * 4, sums[(from + j) * PER_LEVEL + v], true);
  return out;
}
/**
 * The sums of a cube for diffuseAt from its stored light: NaN for the levels below lightFrom (never to be used: their light
 * would hold protected stars), zero for the last level (no star from it on).
 */
export function decodeLight(bytes, levelCount, from) {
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
    const starsAt = (k) => blk.starsOffset + k * BYTES_PER_STAR;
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
 */
export function createLevelLoader({ index, fetchRange, fetchWhole, onLight, onRecords, onNote = () => {}, concurrency = 6 }) {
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
      const at = blk.starsOffset + r.from * BYTES_PER_STAR - r.start;
      onRecords(r.block, r.from, bytes.subarray(at, at + (r.to - r.from) * BYTES_PER_STAR));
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
    if (buf.byteLength === asked) { if (mode === 'unknown' && asked !== index.packs[r.pack].bytes) mode = 'range'; deliver(r, new Uint8Array(buf)); return; }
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
    async ensure(wants) {
      const list = planRanges(blocks, have, wants);
      if (!list.length) return { requests: 0 };
      const before = stats.requests;
      // One range at a time until an answer tells whether the server honours Range.
      let i = 0; while (mode === 'unknown' && i < list.length) { await one(list[i]); i += 1; }
      const rest = list.slice(i);
      if (mode === 'whole') { for (const r of rest) await fromWhole(r); return { requests: stats.requests - before }; }
      let next = 0;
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

/** The arrays of readTiles for the level format, filled as records arrive (index blocks in order; first: the first star of each). */
export function levelStarSink(index, out, tables, colourOfBV = null) {
  const firsts = []; let first = 0; for (const b of index.blocks) { firsts.push(first); first += b.count; }
  const bvOf = new Map(); for (const e of index.nonGaia ?? []) bvOf.set(`${e.block}:${e.index}`, e.bV);
  return {
    firsts,
    /** Puts records [fromStar, fromStar + n) of block b. */
    put(b, fromStar, bytes) {
      const blk = index.blocks[b]; const n = bytes.byteLength / BYTES_PER_STAR;
      for (let i = 0; i < n; i += 1) {
        const k = firsts[b] + fromStar + i; const [x, y, z, c, m, e] = recordAt(bytes, i);
        putStar(out, k, tables, blk.center, blk.half, x, y, z, c, m, e);
        if (colourOfBV && fromStar + i < (blk.protected ?? 0)) putColourBV(out, k, bvOf.get(`${b}:${fromStar + i}`), colourOfBV);
      }
      return { first: firsts[b] + fromStar, count: n };
    },
  };
}
