// COS-V2-17b: the long frames: work in slices, the rings without looking through every star, the law of the dust in fewer steps with the same answer.
import { describe, expect, it } from 'vitest';
import { createTurns } from '../src/cosmos-v2/engine/turns.js';
import { missingOf, ringMarks } from '../src/cosmos-v2/engine/select.js';
import { LAW, agOf, intrinsicAtA0, intrinsicOf, kExt } from '../src/cosmos-v2/engine/dust.js';
import { createLevelLoader, levelStarSink } from '../src/cosmos-v2/engine/levels.js';
import { starArrays, starTables } from '../src/cosmos-v2/engine/tiles.js';

describe('COS-V2-17b work in slices', () => {
  it('goes on at once while the slice lasts, gives the page its turn after it, and those who wait go one at a time', async () => {
    let t = 0; const turns = createTurns({ ms: 5, now: () => t }); const said = []; try {
      expect(turns.over).toBe(false); await turns.pause(); t = 6; expect(turns.over).toBe(true);
      const other = new Promise((r) => { setImmediate(r); }); const a = turns.pause().then(() => { said.push('a'); t += 9; }); const b = turns.pause().then(() => { said.push('b'); }); expect(said).toEqual([]); await Promise.all([a, b, other]); expect(said).toEqual(['a', 'b']); expect(turns.over).toBe(false);
    } finally { turns.end(); }
  });
  it('ended, nobody waits any more', async () => { const turns = createTurns({ ms: 0 }); const w = turns.pause(true); turns.end(); await w; await turns.pause(true); expect(turns.over).toBe(false); });
  it('what comes from the server is put only when there is room, and counted only then', async () => {
    let go; const put = []; const blk = { kind: 'leaf', pack: 0, offset: 0, starsOffset: 0, count: 4, levels: [4], lightBytes: 0 }; const l = createLevelLoader({ index: { blocks: [blk], packs: [{ file: 'p', bytes: 100 }] }, fetchRange: async (f, a, b) => new ArrayBuffer(b - a), fetchWhole: async () => new ArrayBuffer(100), onLight() {}, onRecords: (b, from, bytes) => put.push(bytes.length), known: () => 'range', room: () => new Promise((r) => { go = r; }) });
    const done = l.ensure(new Map([[0, { stars: 4, light: false }]])); await new Promise((r) => { setImmediate(r); }); expect(put).toEqual([]); expect(l.have[0].stars).toBe(0); go(); await done; expect(put).toEqual([44]); expect(l.have[0].stars).toBe(4);
  });
});

describe('COS-V2-17b the rings', () => {
  const vp = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; const colours = () => [1, 1, 1]; const rec = (x, m, e) => { const b = new Uint8Array(11).fill(0); new DataView(b.buffer).setUint16(0, x, true); new DataView(b.buffer).setUint16(2, 32767, true); new DataView(b.buffer).setUint16(4, 32767, true); b[6] = 50; b[7] = m; b[8] = e; return b; };
  const index = { blocks: [{ kind: 'leaf', center: [0, 0, 0], half: 1, count: 5 }] };
  it('the stars with something missing are known as they come, the same as those found by looking at all; a place that is only held is none', () => {
    const out = starArrays(5); const sink = levelStarSink(index, out, starTables(colours)); const bytes = new Uint8Array(33); bytes.set(rec(30000, 80, 10), 0); bytes.set(rec(35000, 255, 10), 11); bytes.set(rec(40000, 80, 255), 22); sink.putSome(0, new Uint8Array([0b01011]), bytes);
    expect([...out.lacking]).toEqual([1, 3]); const args = { ranges: [{ first: 0, count: 5, cut: true }], vp, width: 100, height: 100, keeps: (k) => k !== 2 && k !== 4 }; const known = ringMarks({ stars: out, ...args }); const { lacking, ...all } = out; expect(lacking.size).toBe(2);
    expect(known.map((m) => m.k)).toEqual([1, 3]); expect(ringMarks({ stars: all, ...args })).toEqual(known); expect(known[0].missing).toEqual(missingOf(out, 1)); expect(ringMarks({ stars: out, ...args, keeps: (k) => k === 3 }).map((m) => m.k)).toEqual([3]); expect(ringMarks({ stars: out, ...args, ranges: [{ first: 0, count: 2 }] }).map((m) => m.k)).toEqual([1]);
  });
});

describe('COS-V2-17b the law of the dust', () => {
  it('its root is the one that bisection finds, over all colours and dust', () => {
    const slow = (obs, a0, absG) => { const f = absG < LAW.hrdTopAbsG ? LAW.HRDTop : LAW.MainSequence; let lo = obs - 2 * a0 - 1; let hi = obs + 1; for (let i = 0; i < 60; i += 1) { const x = (lo + hi) / 2; if (x + a0 * (kExt(f.kBP, x, a0) - kExt(f.kRP, x, a0)) < obs) lo = x; else hi = x; } return (lo + hi) / 2; };
    let worst = 0; for (const m of [0, 10]) for (let obs = -0.5; obs < 6.5; obs += 0.13) for (const a0 of [0.001, 0.05, 0.3, 1, 2.5, 5]) worst = Math.max(worst, Math.abs(intrinsicAtA0(obs, a0, m) - slow(obs, a0, m))); expect(worst).toBeLessThan(1e-9);
    const { x0, a0 } = intrinsicOf(2.2, 1.1, 7); expect(agOf(2.2, a0, 7)).toBeCloseTo(1.1, 9); expect(x0).toBeLessThan(2.2);
  });
});
