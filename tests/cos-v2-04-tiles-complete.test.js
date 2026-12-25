// COS-V2-04: the probe tiles are complete. The 88 stars of the app not from Gaia (their source marker and their uncertainty),
// and the three checks: 3a no Gaia source_id twice, 3b no star not from Gaia with a Gaia counterpart in the tiles, 3c the stars
// of the tiles within 100 pc that pass the app's criterion are the app's stars. Pure functions on small made-up sets.
import { describe, expect, it } from 'vitest';
import { BYTE, TILES_FORMAT, decodeBlock, encodeBlock, readTiles } from '../src/lab/cosmos-probe/probe-tiles.js';
import { cameraFrame, chooseLevels, summariseBlock } from '../src/lab/cosmos-probe/probe-lod-math.js';
import { SAME_PLACE, compareIds, duplicateIds, hipLinks, identifierCounterparts, matchExtras, placeAt2000, placeCounterparts, samePlace, separationArcsec } from '../tools/cosmos-tiles-checks.mjs';
import { dropTileDuplicates, extraStar, inBlock, markerCheck, partition, tileChecks } from '../tools/cosmos-tiles-build.mjs';
import { icrsToGalactic } from '../tools/build-cosmos.mjs';

const ids = (list) => BigInt64Array.from(list.map((v) => BigInt(v)));
const SOURCES = ['Gaia DR4', 'GCNS missing list', 'Hipparcos (van Leeuwen 2007)', 'Kervella et al. 2016'];

/** A Gaia star at (ra, dec) and distance d (pc), in the form of starOf. */
function gaia(id, ra, dec, d, more = {}) {
  const [ux, uy, uz] = icrsToGalactic(ra, dec);
  return { id, ra, dec, x: ux * d, y: uy * d, z: uz * d, dist: d, parallax: 1000 / d, poe: 50, relErr: 0.02, absG: 5, bpRp: 1, origin: '', pmra: null, pmdec: null, gMag: 8, ...more };
}
/** A star of addHipparcos (the app's chain), before extraStar. */
const listed = (mainId, ra, dec, parallax, more = {}) => ({ id: null, mainId, ra, dec, parallax, dist: 1000 / parallax, relErr: null, gMag: null, bpRp: null, source: 1, ...more });

describe('COS-V2-04 3a: no Gaia source_id twice', () => {
  it('finds a source_id that is in two blocks, and ignores the stars not from Gaia (0)', () => {
    expect(duplicateIds(ids([5, 7, 0, 0, 9]))).toEqual([]);
    expect(duplicateIds(ids([5, 7, 0, 7, 9, 0, 7]))).toEqual([{ id: '7', times: 3 }]);
  });
  it('drops one of two sources within 120 mas, also across the 100 pc boundary, never a star of the app', () => {
    const a = gaia('100', 10, 20, 99.9, { relErr: 0.01 }); const b = gaia('200', 10 + 0.00002, 20, 100.1, { relErr: 0.04 });
    const far = gaia('300', 50, -30, 150); const twin = gaia('301', 50, -30 + 0.00001, 150, { relErr: 0.001 });
    const none = dropTileDuplicates([a, b, far, twin], new Set());
    expect(none.removed).toEqual([{ drop: '200', keep: '100' }, { drop: '300', keep: '301' }]);
    expect(none.stars.map((s) => s.id).sort()).toEqual(['100', '301']);
    // The app keeps 300 (its own choice): of a pair of a star of the app and another, the other goes, even if it is measured better.
    const kept = dropTileDuplicates([a, b, far, twin], new Set(['300']));
    expect(kept.stars.map((s) => s.id).sort()).toEqual(['100', '300']);
    expect(() => dropTileDuplicates([far, twin], new Set(['300', '301']))).toThrow(/both stars of the app/);
  });
});

describe('COS-V2-04 3b: no star not from Gaia with a Gaia counterpart in the tiles', () => {
  it('follows the identifier lists of the app: HIP -> DR4 (best neighbour), and HIP -> Gaia EDR3 -> DR4 (Kervella 2022)', () => {
    const links = hipLinks({ bestNeighbour: [{ hip: '10053', source_id: '111' }], kervella: [{ HIP: '70576', GaiaEDR3: '900' }], neighbourhood: [{ dr3_source_id: '900', source_id: '222' }] });
    expect([...links.get('10053')]).toEqual(['111']); expect([...links.get('70576')]).toEqual(['222']);
    const extras = [{ key: '* 14 Ari', hip: '10053' }, { key: '* tau02 Lup', hip: 70576 }, { key: '* mu. Ori B', hip: null }];
    expect(identifierCounterparts(extras, links, new Set(['222', '333']))).toEqual([{ key: '* tau02 Lup', hip: 70576, id: '222' }]);
    expect(identifierCounterparts(extras, links, new Set(['333']))).toEqual([]);
  });
  it('takes a Gaia place back to J2000 by its proper motion before comparing', () => {
    const star = { ra: 100, dec: 0, pmra: 1000, pmdec: -2000 }; const back = placeAt2000(star);
    expect(back.moved).toBe(true); expect(separationArcsec(back, { ra: 100 - 17.5 / 3600, dec: 35 / 3600 })).toBeLessThan(1e-6);
    expect(placeAt2000({ ra: 1, dec: 2, pmra: null, pmdec: null })).toEqual({ ra: 1, dec: 2, moved: false });
    const extra = { key: 'X', hip: '1', ra: 100 - 17.5 / 3600, dec: 35 / 3600, parallax: 50, gMag: 4 };
    const found = placeCounterparts([extra], [{ id: '9', ...star, parallax: 49, gMag: 4.1 }], 10);
    expect(found).toHaveLength(1); expect(found[0]).toMatchObject({ key: 'X', id: '9', movedTo2000: true, extraGMag: 4 });
    expect(found[0].separationArcsec).toBeLessThan(0.01);
  });
  it('the same star by place: within 1 arcsec and G within 1.5 mag; a wide companion or a faint neighbour is kept', () => {
    const f = (sep, g, eg) => ({ key: 'K', id: String(sep), separationArcsec: sep, gMag: g, extraGMag: eg });
    expect(SAME_PLACE).toEqual({ arcsec: 1, maxDeltaG: 1.5, brightG: 7.5 });
    const out = samePlace([f(0.24, 4.9, 4.93), f(6.7, 8.55, -1.44), f(0.5, 14.3, 5.0), f(0.49, 6.01, 5.0), f(0.8, 6.0, null), f(0.8, 9.0, null)]);
    expect(out.map((x) => x.id)).toEqual(['0.24', '0.49', '0.8']);
    expect(out.find((x) => x.id === '0.8').gMag).toBe(6.0);
  });
});

describe('COS-V2-04 3c: the stars of the tiles that pass the criterion are the app stars', () => {
  it('compares the source_ids one by one, both ways', () => {
    expect(compareIds(ids([1, 2, 3, 0]), ids([3, 2, 1, 0, 0]))).toEqual({ tiles: 3, app: 3, onlyInTiles: [], onlyInApp: [] });
    expect(compareIds(ids([1, 2, 4]), ids([1, 2, 3]))).toEqual({ tiles: 3, app: 3, onlyInTiles: ['4'], onlyInApp: ['3'] });
  });
  it('matches the stars not from Gaia to those of the app at the same place, one to one, within the tolerance', () => {
    const app = [{ i: 10, x: 1, y: 2, z: 3 }, { i: 20, x: 1.004, y: 2, z: 3 }, { i: 30, x: 50, y: 0, z: 0 }];
    const r = matchExtras([{ key: 'A', x: 1.001, y: 2, z: 3 }, { key: 'B', x: 1.003, y: 2, z: 3 }, { key: 'C', x: 70, y: 0, z: 0 }], app, 0.01);
    expect(r.matched.map((m) => [m.key, m.app])).toEqual([['A', 10], ['B', 20]]);
    expect(r.onlyInTiles.map((m) => m.key)).toEqual(['C']); expect(r.onlyInApp.map((m) => m.i)).toEqual([30]);
  });
});

/** Tiles of a few stars: three Gaia stars and three not from Gaia, written and read back as by the build. */
function smallTiles() {
  const extras = [
    extraStar(listed('* alf CMa', 101.287, -16.716, 379.21, { hip: '32349', source: 2, error: 1.58, relErr: 1.58 / 379.21, gMag: -1.44, bV: 0.009 })),
    extraStar(listed('* mu. Ori B', 90.6, 9.65, 21, {})), // GCNS list, no Hipparcos entry of its own: no parallax error
    extraStar(listed('* bet Hya', 178.23, -33.9, 10.53, { hip: '57936', source: 2, error: 0.6, relErr: 0.6 / 10.53, gMag: 4.29, bV: -0.1 })),
  ];
  const stars = [gaia('7', 30, 10, 40, { absG: 1 }), gaia('8', 31, 10, 60, { absG: 9 }), gaia('9', 200, 40, 150, { absG: 3, poe: 8 }), ...extras];
  const blocks = partition(stars, { leafMax: 100 });
  const parts = []; const index = []; let offset = 0; const nonGaia = []; const tileIds = []; const passes = [];
  blocks.forEach((b, bi) => {
    const buf = encodeBlock(b.stars, b.center, b.half);
    b.stars.forEach((s, j) => {
      tileIds.push(s.id === null ? 0n : BigInt(s.id)); passes.push(s.id === null || (s.parallax >= 10 && s.poe >= 20) ? 1 : 0);
      if (s.id === null) nonGaia.push({ block: bi, index: j, key: s.key, hip: s.hip, source: s.source, sourceName: SOURCES[s.source], uncertainty: s.relErr === null ? 'unknown' : 'known', bV: s.bV });
    });
    index.push({ kind: b.kind, center: b.center, half: b.half, depth: b.depth, count: b.stars.length, protected: b.protected, offset, bytes: buf.length });
    parts.push(buf); offset += buf.length;
  });
  const bin = new Uint8Array(offset); let o = 0; for (const p of parts) { bin.set(p, o); o += p.length; }
  return { meta: { format: TILES_FORMAT, blocks: index, nonGaia }, bin, ids: BigInt64Array.from(tileIds), passes: Uint8Array.from(passes), extras, blocks };
}

describe('COS-V2-04: the source marker of the stars not from Gaia', () => {
  it('keeps the source, HIP and B-V of a star of the app, and marks an unknown uncertainty (relErr byte 255)', () => {
    const { extras } = smallTiles();
    expect(extras.map((e) => [e.key, e.source, e.hip, e.relErr === null])).toEqual([['* alf CMa', 2, '32349', false], ['* mu. Ori B', 1, null, true], ['* bet Hya', 2, '57936', false]]);
    expect(extras[1].absG).toBeNull(); expect(extras[0].absG).toBeCloseTo(-1.44 - 5 * Math.log10(1000 / 379.21) + 5, 9);
    const back = decodeBlock(encodeBlock(extras, [0, 0, 0], 120), 3, [0, 0, 0], 120);
    expect(back.relErr[1]).toBeNull(); expect(back.relErr[0]).toBeGreaterThan(0); expect(back.bpRp).toEqual([null, null, null]);
    expect(BYTE.missing).toBe(255);
  });
  it('puts the stars not from Gaia first in their block, counted as protected', () => {
    const { blocks } = smallTiles();
    for (const b of blocks) {
      const k = b.stars.findIndex((s) => s.id !== null); const first = k < 0 ? b.stars.length : k;
      expect(b.protected).toBe(first); expect(b.stars.slice(first).every((s) => s.id !== null)).toBe(true);
    }
    expect(blocks.reduce((s, b) => s + b.protected, 0)).toBe(3);
    expect([{ id: '1', absG: 0 }, { id: null, key: 'b' }, { id: null, key: 'a' }].sort(inBlock).map((s) => s.key ?? s.id)).toEqual(['a', 'b', '1']);
  });
  it('reads back: the marker check passes, and finds a source_id at the place of a star not from Gaia or a wrong mark', () => {
    const t = smallTiles();
    const ok = markerCheck(t.meta, t.ids, t.bin);
    expect(ok.pass).toBe(true); expect(ok.bySource).toEqual({ 'Hipparcos (van Leeuwen 2007)': 2, 'GCNS missing list': 1 }); expect(ok.uncertaintyUnknown).toEqual(['* mu. Ori B']);
    const wrongId = BigInt64Array.from(t.ids); wrongId[wrongId.indexOf(0n)] = 42n;
    expect(markerCheck(t.meta, wrongId, t.bin).problems.join()).toMatch(/source_id 42/);
    const wrongMark = { ...t.meta, nonGaia: t.meta.nonGaia.map((e) => ({ ...e, uncertainty: 'known' })) };
    expect(markerCheck(wrongMark, t.ids, t.bin).problems.join()).toMatch(/mu\. Ori B: relErr byte/);
  });
  it('the probe colours a star not from Gaia from its B-V, and knows the protected stars of every block', () => {
    const t = smallTiles();
    const r = readTiles(t.meta, t.bin.buffer, () => [0.5, 0.5, 0.5], (bV) => [bV < 0 ? 0.2 : 0.9, 0.3, 0.1]);
    expect(r.blocks.map((b) => b.protected)).toEqual(t.blocks.map((b) => b.protected));
    const at = (e) => (r.blocks[e.block].first + e.index) * 4;
    const colourOf = (key) => { const e = t.meta.nonGaia.find((x) => x.key === key); return Array.from(r.colour.slice(at(e), at(e) + 3)); };
    expect(colourOf('* alf CMa')).toEqual([230, 77, 26]); expect(colourOf('* bet Hya')).toEqual([51, 77, 26]); expect(colourOf('* mu. Ori B')).toEqual([128, 128, 128]);
    expect(() => readTiles({ format: 'luminomorphism.cosmos-tiles/1', blocks: [] }, new ArrayBuffer(0), () => [0, 0, 0])).toThrow(/format/);
  });
  it('a protected star is never summed, even faint and far', () => {
    const stars = []; for (let i = 0; i < 400; i += 1) stars.push({ x: 200 + (i % 20) * 0.5, y: Math.floor(i / 20) * 0.5, z: 0, absG: 15 });
    const arrays = { position: Float32Array.from(stars.flatMap((s) => [s.x, s.y, s.z])), colour: new Uint8Array(400 * 4).fill(200), absG: Float32Array.from(stars.map((s) => s.absG)) };
    const leaf = { half: 10, count: 400, summary: summariseBlock(arrays, 0, 400, [205, 5, 0]) };
    const frame = cameraFrame({ position: [0, -700, 120], forward: [0.3, 1, -0.17], fovDeg: 60 }, 16 / 9, 1080);
    const plain = chooseLevels([leaf], frame, { budget: 1 });
    expect(plain.choice[0].visible).toBe(true); expect(leaf.summary.levels[plain.choice[0].j]).toBe(0);
    const kept = chooseLevels([{ ...leaf, protected: 20 }], frame, { budget: 1 });
    expect(leaf.summary.levels[kept.choice[0].j]).toBeGreaterThanOrEqual(20);
  });
  it('over budget, the cube the camera stands in is still drawn whole (no NaN: kappa 0 times an infinite size)', () => {
    const stars = []; for (let i = 0; i < 400; i += 1) stars.push([200 + (i % 20) * 0.5, Math.floor(i / 20) * 0.5, 0]);
    const arrays = { position: Float32Array.from(stars.flat()), colour: new Uint8Array(400 * 4).fill(200), absG: new Float32Array(400).fill(15) };
    const leaf = { half: 10, count: 400, protected: 5, summary: summariseBlock(arrays, 0, 400, [205, 5, 0]) };
    const frame = cameraFrame({ position: [205, 5, 0], forward: [1, 0, 0], fovDeg: 60 }, 16 / 9, 1080);
    const r = chooseLevels([leaf], frame, { budget: 10, nearCount: 50 });
    expect(r.overBudget).toBe(true); expect(r.kappa).toBe(0);
    expect(r.choice[0]).toMatchObject({ visible: true, c: 400, j: leaf.summary.levels.length - 1, f: 0 }); expect(r.stars).toBe(450);
  });
});

describe('COS-V2-04: the three checks together', () => {
  it('passes on tiles equal to the app, and reports a difference star by star', () => {
    const t = smallTiles(); const marker = markerCheck(t.meta, t.ids, t.bin);
    const app = { ids: ids([7, 8, 0, 0, 0]), extras: marker.decoded.map((e, k) => ({ i: 100 + k, x: e.x + 0.001, y: e.y, z: e.z })) };
    const links = hipLinks({ bestNeighbour: [{ hip: '57936', source_id: '555' }] });
    const ok = tileChecks({ ids: t.ids, passes: t.passes, nonGaia: marker.decoded, links, app });
    expect([ok.a.pass, ok.b.pass, ok.c.pass]).toEqual([true, true, true]); expect(ok.c.passingInTiles).toBe(5);
    const bad = tileChecks({ ids: t.ids, passes: t.passes, nonGaia: marker.decoded, links: hipLinks({ bestNeighbour: [{ hip: '57936', source_id: '9' }] }), app: { ...app, ids: ids([7, 6, 0, 0, 0]) } });
    expect(bad.b).toMatchObject({ pass: false, counterpartsInTiles: 1, list: [{ key: '* bet Hya', hip: '57936', id: '9' }] });
    expect(bad.c.gaia).toMatchObject({ onlyInTiles: ['8'], onlyInApp: ['6'] }); expect(bad.c.pass).toBe(false);
  });
});
