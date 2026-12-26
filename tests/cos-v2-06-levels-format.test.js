// COS-V2-06: the level format of the probe tiles. Records star by star (any prefix of a cube is a set of whole stars, brightest
// first), the level boundaries and the stored light (never the light of the protected stars), the index and the packs, the
// ranges of the loader and its fallback when the server does not answer Range with 206. Pure functions on small made-up sets.
// COS-V2-08b: format /4, records of RECORD_BYTES (the 9 bytes of format /2, then the 2 dust bytes) and both lights of a cube.
import { describe, expect, it } from 'vitest';
import { BYTES_PER_STAR, decodeBlock, encodeBlock, readTiles, starArrays, starTables } from '../src/lab/cosmos-probe/probe-tiles.js';
import { PER_LEVEL, levelsOf, summariseBlock } from '../src/lab/cosmos-probe/probe-lod-math.js';
import { LEVELS_FORMAT, LIGHT_BYTES_PER_LEVEL, RECORD_BYTES, createLevelLoader, cubeLayout, decodeLight, decodeRecords, drawnDigest, encodeLight, encodeLights, encodeRecords, interleave, levelStarSink, lightFrom, packKeys, planRanges, recordAt, summaryOf, wantOf } from '../src/lab/cosmos-probe/probe-levels.js';
import { inBlock, partition, toLevels } from '../tools/cosmos-tiles-build.mjs';
import { packs as estimatePacks } from '../tools/cosmos-hosting-estimate.mjs';
import { rangeOf } from '../tools/dev-server.mjs';

const grey = () => [0.5, 0.5, 0.5];
const COLOURS = { colourOf: (bpRp) => (bpRp === null ? [0.5, 0.5, 0.5] : [Math.min(1, 0.2 + bpRp / 4), 0.5, 0.4]), colourOfBV: () => [1, 0.2, 0.1] };

/** A made-up star set: n stars in a cube of half `R` around the Sun (seeded), a few not from Gaia (id null), as the tiles tool. */
function madeUp(n, R = 300, extras = 3, seed = 7) {
  let a = seed; const rand = () => { a = (a * 1103515245 + 12345) % 2147483648; return a / 2147483648; };
  const stars = [];
  for (let i = 0; i < n; i += 1) {
    const x = (rand() * 2 - 1) * R * 0.95; const y = (rand() * 2 - 1) * R * 0.95; const z = (rand() * 2 - 1) * R * 0.3;
    const dist = Math.max(1, Math.hypot(x, y, z));
    stars.push({ id: String(1000 + i), x, y, z, dist, absG: rand() < 0.02 ? null : -2 + rand() * 16, bpRp: rand() < 0.02 ? null : rand() * 3, relErr: 0.001 + rand() * 0.1 });
  }
  for (let e = 0; e < extras; e += 1) { const s = stars[e * 7 + 40]; stars.push({ ...s, id: null, key: `extra ${e}`, x: s.x + 0.5, absG: -1, bpRp: null, relErr: null }); }
  return stars;
}
/** Format /2 in memory (as build() of the tiles tool), with small cubes so there are several. */
function planesOf(stars, { leafMax = 200, radiusPc = 300 } = {}) {
  const blocks = partition(stars, { leafMax, radiusPc });
  const parts = []; const index = []; let offset = 0;
  const nonGaia = [];
  blocks.forEach((b, bi) => {
    const buf = encodeBlock(b.stars, b.center, b.half); const pad = (4 - (buf.length % 4)) % 4;
    b.stars.forEach((s, j) => { if (s.id === null) nonGaia.push({ block: bi, index: j, key: s.key, bV: 0.6 }); });
    index.push({ kind: b.kind, center: b.center, half: b.half, depth: b.depth, count: b.stars.length, protected: b.protected, offset, bytes: buf.length });
    parts.push(buf, new Uint8Array(pad)); offset += buf.length + pad;
  });
  const bin = new Uint8Array(offset); let at = 0; for (const p of parts) { bin.set(p, at); at += p.length; }
  const meta = { format: 'luminomorphism.cosmos-tiles/2', tiles: { radiusPc, leafMax }, counts: { stars: blocks.reduce((s, b) => s + b.stars.length, 0) }, nonGaia, blocks: index };
  return { meta, bin: Buffer.from(bin.buffer), blocks };
}

describe('COS-V2-06 records: one star = RECORD_BYTES contiguous bytes, brightest first', () => {
  const stars = madeUp(300).slice(0, 120).sort(inBlock); const center = [0, 0, 0]; const half = 300;
  it('holds exactly the bytes of format /2, star by star', () => {
    const planes = encodeBlock(stars, center, half); const rec = encodeRecords(stars, center, half);
    expect(rec).toEqual(interleave(planes, stars.length));
    const a = decodeBlock(planes, stars.length, center, half); const { ag, dustFlags, ...b } = decodeRecords(rec, stars.length, center, half);
    expect(b).toEqual(a);
    expect(RECORD_BYTES).toBe(BYTES_PER_STAR + 2); expect(ag.every((v) => v === null)).toBe(true); expect(dustFlags.every((f) => f.extraCode === 0 && !f.doubtful)).toBe(true);
  });
  it('any prefix decodes to the first stars, whole (the order of the block is kept)', () => {
    const rec = encodeRecords(stars, center, half); const all = decodeRecords(rec, stars.length, center, half);
    for (const k of [0, 1, 16, 17, 64, 119]) {
      const p = decodeRecords(rec.subarray(0, k * RECORD_BYTES), k, center, half);
      expect(Array.from(p.x)).toEqual(Array.from(all.x).slice(0, k)); expect(p.absG).toEqual(all.absG.slice(0, k));
    }
    // the not from Gaia (protected) first, then by M_G: brightest first
    const m = all.absG.slice(stars.filter((s) => s.id === null).length).map((v) => v ?? 99);
    for (let i = 1; i < m.length; i += 1) expect(m[i]).toBeGreaterThanOrEqual(m[i - 1]);
    expect(recordAt(rec, 0)).toHaveLength(8);
  });
});

describe('COS-V2-06 level boundaries and stored light', () => {
  it('the levels are those of the probe, and the light starts after the protected stars', () => {
    expect(Array.from(cubeLayout(100).levels)).toEqual(Array.from(levelsOf(100)));
    expect(lightFrom(levelsOf(100), 0)).toBe(0);
    expect(lightFrom(levelsOf(100), 3)).toBe(1); // levels 0, 16, 32, 64, 100: 16 is the first at or after 3 protected stars
    expect(lightFrom(levelsOf(100), 20)).toBe(2);
    expect(lightFrom(levelsOf(10), 10)).toBe(1); // every star protected: nothing stored
    const L = cubeLayout(100, 3);
    expect(L.lightLevels).toBe(levelsOf(100).length - 1 - 1);
    expect(L.lightBytes).toBe(2 * L.lightLevels * LIGHT_BYTES_PER_LEVEL); // as observed, and without the dust
    expect(L.bytes % 4).toBe(0); expect(L.bytes).toBeGreaterThanOrEqual(L.lightBytes + 100 * RECORD_BYTES);
    expect(cubeLayout(100, 0, { light: false }).lightBytes).toBe(0);
    expect(cubeLayout(10, 10).lightLevels).toBe(0);
  });
  it('stores the sums as Float32 and gives back NaN below lightFrom and zero for the last level', () => {
    const levels = levelsOf(70); const sums = Float64Array.from({ length: levels.length * PER_LEVEL }, (_, i) => (i % 7) * 1.25e-3 + i);
    const from = 1; const stored = levels.length - 1 - from;
    const other = sums.map((v) => v / 2);
    const both = encodeLights(sums, other, from, stored);
    expect(both.length).toBe(2 * encodeLight(sums, from, stored).length);
    const back = decodeLight(both, levels.length, from); const bare = decodeLight(both, levels.length, from, 'dustRemoved');
    for (let v = 0; v < PER_LEVEL; v += 1) expect(Number.isNaN(back[v])).toBe(true);
    for (let j = from; j < levels.length - 1; j += 1) for (let v = 0; v < PER_LEVEL; v += 9) { expect(back[j * PER_LEVEL + v]).toBe(Math.fround(sums[j * PER_LEVEL + v])); expect(bare[j * PER_LEVEL + v]).toBe(Math.fround(other[j * PER_LEVEL + v])); }
    expect(() => decodeLight(both, levels.length, from, 'other')).toThrow(/no light/);
    for (let v = 0; v < PER_LEVEL; v += 1) expect(back[(levels.length - 1) * PER_LEVEL + v]).toBe(0);
    expect(() => decodeLight(new Uint8Array(LIGHT_BYTES_PER_LEVEL), levels.length, from)).toThrow(/levels stored/);
  });
});

describe('COS-V2-06 index and packs', () => {
  const set = planesOf(madeUp(3000));
  const { index, packs } = toLevels(set.meta, set.bin, COLOURS, { target: 40_000, builtAt: 'test' });
  it('keeps every block, in the same order, with its stars and its protected count', () => {
    expect(index.format).toBe(LEVELS_FORMAT);
    expect(index.blocks.map((b) => [b.kind, b.count, b.protected])).toEqual(set.meta.blocks.map((b) => [b.kind, b.count, b.protected]));
    expect(index.blocks.every((b) => b.levels.join() === Array.from(levelsOf(b.count)).join())).toBe(true);
  });
  it('lays the cubes out one after the other in their pack: light, then stars, padded to 4', () => {
    const byPack = new Map(); index.blocks.forEach((b) => { const l = byPack.get(b.pack) ?? []; l.push(b); byPack.set(b.pack, l); });
    for (const [p, list] of byPack) {
      let at = 0;
      for (const b of list) { expect(b.offset).toBe(at); expect(b.starsOffset).toBe(b.offset + b.lightBytes); expect(b.offset % 4).toBe(0); at += b.bytes; }
      expect(index.packs[p].bytes).toBe(at); expect(packs[p].length).toBe(at);
    }
    for (let i = 1; i < index.blocks.length; i += 1) expect(index.blocks[i].pack).toBeGreaterThanOrEqual(index.blocks[i - 1].pack);
  });
  it('puts the near block in a pack of its own, without light, and no pack of several cubes over the target', () => {
    const near = index.blocks.find((b) => b.kind === 'near');
    expect(index.blocks.filter((b) => b.pack === near.pack)).toHaveLength(1); expect(near.lightBytes).toBe(0); expect(near.brightest).toBeNull();
    index.packs.forEach((p) => { if (p.blocks > 1) expect(p.bytes).toBeLessThanOrEqual(40_000); });
    expect(index.packs.length).toBeGreaterThan(2);
  });
  it('never stores the light of a protected star, and the stored light is the probe\'s (Float32)', () => {
    const arrays = readTiles(set.meta, set.bin.buffer.slice(set.bin.byteOffset, set.bin.byteOffset + set.bin.length), COLOURS.colourOf, COLOURS.colourOfBV);
    index.blocks.forEach((b, i) => {
      if (b.kind !== 'leaf') return;
      expect(b.levels[b.lightFrom]).toBeGreaterThanOrEqual(b.protected);
      const s = summariseBlock(arrays, arrays.blocks[i].first, b.count, b.center);
      const sums = decodeLight(packs[b.pack].subarray(b.offset, b.starsOffset), b.levels.length, b.lightFrom);
      for (let j = b.lightFrom; j < b.levels.length - 1; j += 1) for (let v = 0; v < PER_LEVEL; v += 1) expect(sums[j * PER_LEVEL + v]).toBe(Math.fround(s.sums[j * PER_LEVEL + v]));
      expect(b.brightest).toEqual(Array.from(s.brightest));
    });
    expect(index.blocks.some((b) => b.protected > 0 && b.kind === 'leaf')).toBe(true);
  });
  it('the pack rule is the one of the COS-V2-05 estimate', () => {
    const leaves = [{ center: [-75, -75, -75], half: 25, depth: 2, count: 10 }, { center: [-25, -75, -75], half: 25, depth: 2, count: 10 }, { center: [50, 50, 50], half: 50, depth: 1, count: 10 }];
    const keys = packKeys(leaves, 100, () => 1000, 2500);
    expect(keys).toEqual(['1:0,0,0', '1:0,0,0', '1:1,1,1']);
    expect(packKeys(leaves, 100, () => 1000, 5000)).toEqual(['0:0,0,0', '0:0,0,0', '0:0,0,0']);
    expect(estimatePacks(leaves, 100).map((p) => p.key)).toEqual(['0:0,0,0']);
  });
});

describe('COS-V2-06 ranges: the start of a cube is enough', () => {
  const set = planesOf(madeUp(3000));
  const { index, packs } = toLevels(set.meta, set.bin, COLOURS, { target: 40_000 });
  const leaf = index.blocks.findIndex((b) => b.kind === 'leaf' && b.count > 100); const b = index.blocks[leaf];
  const none = () => index.blocks.map(() => ({ stars: 0, light: false }));
  it('one range per cube: its light and its first stars; later only what is missing', () => {
    const [r] = planRanges(index.blocks, none(), new Map([[leaf, { stars: 32, light: true }]]));
    expect(r).toMatchObject({ block: leaf, pack: b.pack, start: b.offset, end: b.starsOffset + 32 * RECORD_BYTES, light: true, from: 0, to: 32 });
    const have = none(); have[leaf] = { stars: 32, light: true };
    expect(planRanges(index.blocks, have, new Map([[leaf, { stars: 64, light: true }]]))).toEqual([{ block: leaf, pack: b.pack, start: b.starsOffset + 32 * RECORD_BYTES, end: b.starsOffset + 64 * RECORD_BYTES, light: false, from: 32, to: 64 }]);
    expect(planRanges(index.blocks, have, new Map([[leaf, { stars: 16, light: true }]]))).toEqual([]);
    const noLight = none(); noLight[leaf] = { stars: 16, light: false };
    expect(planRanges(index.blocks, noLight, new Map([[leaf, { stars: 16, light: true }]]))).toEqual([{ block: leaf, pack: b.pack, start: b.offset, end: b.starsOffset, light: true, from: 0, to: 0 }]);
  });
  it('the prefix read is exactly the first stars of the block', () => {
    const [r] = planRanges(index.blocks, none(), new Map([[leaf, { stars: 48, light: true }]]));
    const bytes = packs[b.pack].subarray(r.start, r.end);
    const got = decodeRecords(bytes.subarray(b.lightBytes), 48, b.center, b.half);
    const all = decodeBlock(new Uint8Array(set.bin.buffer, set.bin.byteOffset + set.meta.blocks[leaf].offset, b.count * 9), b.count, b.center, b.half);
    expect(Array.from(got.x)).toEqual(Array.from(all.x).slice(0, 48)); expect(got.relErr).toEqual(all.relErr.slice(0, 48));
  });
  it('wants, for a choice: the stars up to the level drawn (the next one while fading), and the light unless every star is drawn', () => {
    const L = levelsOf(100);
    expect(wantOf({ visible: false, j: 2, f: 0 }, L, 100)).toEqual({ stars: 0, light: false });
    expect(wantOf({ visible: true, j: 2, f: 0 }, L, 100)).toEqual({ stars: 32, light: true });
    expect(wantOf({ visible: true, j: 2, f: 0.5 }, L, 100)).toEqual({ stars: 64, light: true });
    expect(wantOf({ visible: true, j: 4, f: 0 }, L, 100)).toEqual({ stars: 100, light: false });
    const s = summaryOf(index.blocks[leaf]);
    expect(Array.from(s.levels)).toEqual(index.blocks[leaf].levels); expect(Number.isNaN(s.sums[0])).toBe(true); expect(s.sums[(s.levels.length - 1) * PER_LEVEL]).toBe(0);
  });
});

describe('COS-V2-06 the loader, with and without 206', () => {
  const set = planesOf(madeUp(3000));
  const { index, packs } = toLevels(set.meta, set.bin, COLOURS, { target: 40_000 });
  const fileOf = new Map(index.packs.map((p, i) => [p.file, packs[i]]));
  const ab = (u8) => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
  const wants = new Map(); index.blocks.forEach((b, i) => wants.set(i, b.kind === 'near' ? { stars: b.count, light: false } : { stars: Math.min(b.count, 32), light: b.count > 32 }));
  const run = async (honoursRange) => {
    const calls = { range: 0, whole: 0 }; const notes = []; const got = new Map(); const light = new Map();
    const loader = createLevelLoader({
      index,
      fetchRange: async (file, start, end) => { calls.range += 1; const p = fileOf.get(file); return ab(honoursRange ? p.subarray(start, end) : p); },
      fetchWhole: async (file) => { calls.whole += 1; return ab(fileOf.get(file)); },
      onLight: (bi, bytes) => light.set(bi, bytes.slice()), onRecords: (bi, from, bytes) => got.set(bi, { from, bytes: bytes.slice() }), onNote: (t) => notes.push(t),
    });
    await loader.ensure(wants);
    return { loader, calls, notes, got, light };
  };
  const check = ({ got, light }) => {
    index.blocks.forEach((b, i) => {
      const w = wants.get(i); const g = got.get(i);
      expect(g.from).toBe(0); expect(g.bytes).toEqual(Uint8Array.from(packs[b.pack].subarray(b.starsOffset, b.starsOffset + w.stars * RECORD_BYTES)));
      if (w.light && b.lightBytes) expect(light.get(i)).toEqual(Uint8Array.from(packs[b.pack].subarray(b.offset, b.starsOffset))); else expect(light.has(i)).toBe(false);
    });
  };
  it('asks one range per cube when the server answers 206', async () => {
    const r = await run(true);
    expect(r.loader.mode).toBe('range'); expect(r.notes).toEqual([]);
    expect(r.calls.range).toBe(index.blocks.length); expect(r.calls.whole).toBe(0);
    expect(r.loader.stats.bodyBytes).toBe([...planRanges(index.blocks, index.blocks.map(() => ({ stars: 0, light: false })), wants)].reduce((s, x) => s + x.end - x.start, 0));
    check(r);
    // a second ensure for the same wants asks nothing
    expect((await r.loader.ensure(wants)).requests).toBe(0);
  });
  it('without 206: says so once, then loads every pack whole, once, and gives the same bytes', async () => {
    const r = await run(false);
    expect(r.loader.mode).toBe('whole'); expect(r.notes).toHaveLength(1); expect(r.notes[0]).toMatch(/does not answer HTTP Range requests with 206/);
    // At most two ranges (the near block's range may be its whole pack, which says nothing), then whole packs only.
    expect(r.calls.range).toBeLessThanOrEqual(2);
    expect(r.loader.stats.bodyBytes).toBe(index.packs.reduce((s, p) => s + p.bytes, 0)); // every pack exactly once
    check(r);
  });
  it('refuses an answer that is neither the range nor the whole pack', async () => {
    const loader = createLevelLoader({ index, fetchRange: async () => new ArrayBuffer(5), fetchWhole: async () => new ArrayBuffer(0), onLight() {}, onRecords() {} });
    await expect(loader.ensure(wants)).rejects.toThrow(/asked bytes/);
  });
});

describe('COS-V2-06 the stars put in the arrays, and the digest of what is drawn', () => {
  const set = planesOf(madeUp(1500));
  const { index, packs } = toLevels(set.meta, set.bin, COLOURS, { target: 40_000 });
  const old = readTiles(set.meta, set.bin.buffer.slice(set.bin.byteOffset, set.bin.byteOffset + set.bin.length), COLOURS.colourOf, COLOURS.colourOfBV);
  it('the level reader gives the same values as readTiles, the B-V colour of the protected stars too', () => {
    const out = starArrays(index.counts.stars); const sink = levelStarSink(index, out, starTables(COLOURS.colourOf), COLOURS.colourOfBV);
    index.blocks.forEach((b, i) => { const half = Math.floor(b.count / 2); const p = packs[b.pack]; sink.put(i, 0, p.subarray(b.starsOffset, b.starsOffset + half * RECORD_BYTES)); sink.put(i, half, p.subarray(b.starsOffset + half * RECORD_BYTES, b.starsOffset + b.count * RECORD_BYTES)); });
    expect(out.position).toEqual(old.position); expect(out.range).toEqual(old.range); expect(out.absG).toEqual(old.absG); expect(out.colour).toEqual(old.colour);
    const parts = old.blocks.map((b, i) => ({ block: i, first: b.first, count: Math.min(b.count, 16), j: 1, f: 0 }));
    expect(drawnDigest(out, parts)).toEqual(drawnDigest(old, parts));
    out.colour[old.blocks[1].first * 4] ^= 1;
    expect(drawnDigest(out, parts).digest).not.toBe(drawnDigest(old, parts).digest);
    expect(drawnDigest(old, parts.map((p) => ({ ...p, f: 0.5 }))).digest).not.toBe(drawnDigest(old, parts).digest);
  });
  it('readTiles is unchanged by the shared helpers (grey colours, no B-V)', () => {
    const a = readTiles(set.meta, set.bin.buffer.slice(set.bin.byteOffset, set.bin.byteOffset + set.bin.length), grey);
    expect(a.count).toBe(set.meta.counts.stars); expect(a.colour[3]).toBe(255); expect(a.colour[0]).toBe(128);
  });
});

describe('COS-V2-06 the test server of the probe answers one byte range', () => {
  it('parses bytes=a-b, a-, -n and refuses what is out of the file', () => {
    expect(rangeOf('bytes=0-9', 100)).toEqual({ start: 0, end: 9 });
    expect(rangeOf('bytes=90-', 100)).toEqual({ start: 90, end: 99 });
    expect(rangeOf('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
    expect(rangeOf('bytes=95-200', 100)).toEqual({ start: 95, end: 99 });
    expect(rangeOf('bytes=100-120', 100)).toEqual({ unsatisfiable: true });
    expect(rangeOf('bytes=0-1,5-6', 100)).toBeNull(); expect(rangeOf(undefined, 100)).toBeNull(); expect(rangeOf('bytes=-', 100)).toBeNull();
  });
});
