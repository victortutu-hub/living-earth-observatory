// COS-V2-08b: the interstellar dust in the probe format and on the screen (lab only). The numerical proofs of the data (continuity at
// 68.81 pc on a synthetic map, the stars without colour, the consistency flag, the tangent of the Gaia law) are Python:
// tools/cosmos_dust/check_08b.py, check_gaia_law.py, check_continuity.py (the real map). Here: the JavaScript side.
import { describe, expect, it } from 'vitest';
import { AG_MAX, EXTRA_MAX, LAW, agOf, agStepAt, createIntrinsicColours, decodeAg, decodeDustFlags, decodeExtra, dustLines, encodeAg, encodeDustFlags, encodeExtra, intrinsicAtA0, intrinsicOf, kExt, removeDust } from '../src/lab/cosmos-probe/probe-dust.js';
import { BYTE, decodeLinear, encodeLinear, starArrays, starTables } from '../src/lab/cosmos-probe/probe-tiles.js';
import { RECORD_BYTES, encodeRecords, levelStarSink, recordAt } from '../src/lab/cosmos-probe/probe-levels.js';
import { apparentMag, describeStar, dustOf, starFacts } from '../src/lab/cosmos-probe/probe-select.js';
import { dustBytes } from '../tools/cosmos-tiles-build.mjs';

// gaia_law.ag_from_a0(red='tangent') in Python: [observed BP-RP, A0, observed M_G, (BP-RP)0, A_G]
const PYTHON = [[0.8, 0.3, 4.0, 0.669770214437085, 0.2656128152268024], [1.2, 0.05, 6.0, 1.1799871649543996, 0.041237637526355675], [2.0, 1.0, 8.0, 1.6225022800244915, 0.7523700042700932],
  [3.2, 0.4, 11.0, 2.9903006520598865, 0.2571250858943068], [4.5, 0.8, 13.0, 3.954767416556932, 0.4519505521780538], [3.0, 2.5, 12.0, 2.0468936739830497, 1.7207930866659225], [-0.1, 0.5, 2.0, -0.3441496057299447, 0.49377956126077877]];

describe('COS-V2-08b the Gaia law in JavaScript is the one of the data tool', () => {
  it('gives the intrinsic colour and A_G of gaia_law.py (tangent above 2.5, edge below -0.06)', () => {
    for (const [obs, a0, m, x0, ag] of PYTHON) {
      expect(Math.abs(intrinsicAtA0(obs, a0, m) - x0)).toBeLessThan(1e-9);
      expect(Math.abs(agOf(obs, a0, m) - ag)).toBeLessThan(1e-9);
    }
  });
  it('finds A0 and the intrinsic colour back from A_G (the probe holds A_G, not A0)', () => {
    for (const [obs, a0, m, x0, ag] of PYTHON) { const r = intrinsicOf(obs, ag, m); expect(Math.abs(r.a0 - a0)).toBeLessThan(1e-8); expect(Math.abs(r.x0 - x0)).toBeLessThan(1e-8); }
    expect(intrinsicOf(1.0, 0, 6)).toEqual({ x0: 1.0, a0: 0 });
  });
  it('the tangent is continuous at 2.5', () => {
    const c = LAW.MainSequence.kG;
    expect(Math.abs(kExt(c, LAW.xMax + 1e-9, 0.7) - kExt(c, LAW.xMax - 1e-9, 0.7))).toBeLessThan(1e-8);
    expect(kExt(c, 3.5, 0.7)).toBeLessThan(kExt(c, LAW.xMax, 0.7)); // kG keeps falling with the colour
  });
});

describe('COS-V2-08b the two dust bytes', () => {
  it('A_G on a square-root scale: within half a step, finer for small values, 255 for none', () => {
    for (const ag of [0, 1e-4, 0.003, 0.02, 0.1, 0.42, 1, 2.2, 3.9]) {
      const back = decodeAg(encodeAg(ag)); expect(Math.abs(back - ag)).toBeLessThanOrEqual(agStepAt(ag) + 1e-12);
    }
    expect(agStepAt(0.01)).toBeLessThan(0.001); expect(agStepAt(1)).toBeLessThan(0.0083); expect(agStepAt(AG_MAX)).toBeLessThan(0.0158);
    expect(encodeAg(null)).toBe(255); expect(encodeAg(Number.NaN)).toBe(255); expect(decodeAg(255)).toBeNull();
    expect(encodeAg(9)).toBe(254); // clipped at AG_MAX (the build counts it)
  });
  it('the flags and the extra uncertainty, rounded up (so "up to Y" holds)', () => {
    const b = encodeDustFlags({ colourUnknown: true, outsideLaw: false, doubtful: true, nearerThanMap: true, extra: 0.031 });
    const f = decodeDustFlags(b);
    expect(f).toMatchObject({ colourUnknown: true, outsideLaw: false, doubtful: true, nearerThanMap: true, extraCapped: false });
    for (const y of [1e-4, 0.004, 0.031, 0.2, 0.81, 0.999]) { const c = encodeExtra(y); expect(decodeExtra(c)).toBeGreaterThanOrEqual(y); expect(c === 0 || decodeExtra(c - 1) < y).toBe(true); }
    expect(encodeExtra(0)).toBe(0); expect(decodeDustFlags(encodeDustFlags({ extra: 2 * EXTRA_MAX })).extraCapped).toBe(true);
  });
  it('dustBytes takes the stars in the order of the tiles only (checked by source_id) and maps the flags of extinction.py', () => {
    const n = 4; const col = (vals) => Float32Array.from(vals);
    const ext = { n, ids: BigInt64Array.from([5n, 0n, 7n, 9n]), flags: Uint8Array.from([0, 1, 2, 64]), flags2: Uint8Array.from([0, 16, 1, 2]),
      col: { ag_mean: col([0.1, 0.3, 0.6, Number.NaN]), d_ext: col([0, 0, 0.04, 0]), d_col: col([0, 0.02, 0, 0]) } };
    const d = dustBytes(ext, BigInt64Array.from([5n, 0n, 7n, 9n]));
    expect(Array.from(d.ag).map(decodeAg).map((v) => (v === null ? null : Number(v.toFixed(2))))).toEqual([0.1, 0.3, 0.6, null]);
    const f = Array.from(d.flags).map(decodeDustFlags);
    expect(f.map((x) => [x.colourUnknown, x.outsideLaw, x.doubtful, x.nearerThanMap])).toEqual([[false, false, false, false], [true, false, false, false], [false, true, false, false], [false, false, true, true]]);
    expect(f[1].extra).toBeGreaterThanOrEqual(0.02); expect(f[2].extra).toBeGreaterThanOrEqual(0.04);
    expect(() => dustBytes(ext, BigInt64Array.from([5n, 7n, 0n, 9n]))).toThrow(/not the same order/);
  });
});

/** One block of made-up stars through the level format: records with dust, then the sink, with or without the dust. */
function throughSink(stars, dust, { dustOn }) {
  const center = [0, 0, 0]; const half = 300; const n = stars.length;
  const rec = encodeRecords(stars, center, half, dust);
  const index = { blocks: [{ center, half, count: n, protected: 0 }], nonGaia: [] };
  const colourOf = (bpRp) => (bpRp === null ? [0.5, 0.5, 0.5] : [Math.min(1, 0.2 + bpRp / 4), 0.5, 0.4]);
  const out = starArrays(n); const sink = levelStarSink(index, out, starTables(colourOf), null, { dust: dustOn });
  sink.put(0, 0, rec);
  return { out: { ...out, blocks: [{ first: 0, count: n }], dustRemoved: !dustOn }, rec };
}

describe('COS-V2-08b the brightness and colour on the screen', () => {
  const stars = [{ x: 100, y: 0, z: 0, absG: 4.0, bpRp: 3.2, relErr: 0.01 }, { x: 0, y: 200, z: 0, absG: 6.0, bpRp: null, relErr: 0.02 }, { x: 0, y: 0, z: 50, absG: 2.0, bpRp: 0.8, relErr: 0.01 }];
  const ags = [0.42, 0.2, 0];
  const dust = { ag: Uint8Array.from(ags.map(encodeAg)), flags: Uint8Array.from([encodeDustFlags({ outsideLaw: true, extra: 0.03 }), encodeDustFlags({ colourUnknown: true, extra: 0.05 }), encodeDustFlags({ nearerThanMap: true })]) };
  it('records are RECORD_BYTES and carry the two dust bytes', () => {
    const { rec } = throughSink(stars, dust, { dustOn: true });
    expect(rec.length).toBe(3 * RECORD_BYTES); expect(recordAt(rec, 0)[6]).toBe(dust.ag[0]); expect(recordAt(rec, 1)[7]).toBe(dust.flags[1]);
  });
  it('m = M_G0 + 5 log10(d / 10) + A_G: with the dust the observed M_G; ?dust=0 the intrinsic M_G0 = M_G - A_G', () => {
    const on = throughSink(stars, dust, { dustOn: true }).out; const off = throughSink(stars, dust, { dustOn: false }).out;
    const eye = [0, 0, 0];
    stars.forEach((s, k) => {
      const d = Math.hypot(on.position[k * 3], on.position[k * 3 + 1], on.position[k * 3 + 2]); const ag = decodeAg(dust.ag[k]); const m0 = on.absG[k] - ag; // d: the decoded place; m0: M_G0
      expect(apparentMag(on, k, eye)).toBeCloseTo(m0 + 5 * Math.log10(d / 10) + ag, 5);
      expect(apparentMag(off, k, eye)).toBeCloseTo(m0 + 5 * Math.log10(d / 10), 5);
    });
  });
  it('?dust=0 colours a star by its intrinsic colour (the same law), keeps a star without colour neutral', () => {
    const on = throughSink(stars, dust, { dustOn: true }).out; const off = throughSink(stars, dust, { dustOn: false }).out;
    const obs = decodeLinear(encodeLinear(3.2, BYTE.bpRp), BYTE.bpRp); const x0 = intrinsicOf(obs, decodeAg(dust.ag[0]), 4.0).x0;
    expect(x0).toBeLessThan(obs - 0.1); // bluer without the dust
    expect(off.colour[0]).toBe(Math.round(255 * Math.min(1, 0.2 + decodeLinear(encodeLinear(x0, BYTE.bpRp), BYTE.bpRp) / 4)));
    expect(off.colour[0]).toBeLessThan(on.colour[0]);
    expect(Array.from(off.colour.subarray(4, 8))).toEqual(Array.from(on.colour.subarray(4, 8))); // no BP-RP: the same neutral colour
    expect(Array.from(off.colour.subarray(8, 12))).toEqual(Array.from(on.colour.subarray(8, 12))); // A_G 0: nothing changes
    const intrinsic = createIntrinsicColours(); expect(intrinsic(BYTE.missing, 100, 5)).toBe(BYTE.missing);
    const t = starTables(() => [0, 0, 0]); const o = starArrays(1); o.absG[0] = 7; removeDust(o, 0, t, intrinsic, 50, BYTE.missing, 100); expect(o.absG[0]).toBe(7); // no M_G: untouched
  });
  it('the panel says the dust in words, from the data of the star', () => {
    const { out } = throughSink(stars, dust, { dustOn: true });
    const red = describeStar(starFacts(out, 0), { sourceId: '1' }); const nocol = describeStar(starFacts(out, 1), { sourceId: '2' }); const near = describeStar(starFacts(out, 2), { sourceId: '3' });
    expect(red.join('\n')).toMatch(/Interstellar dust: A_G = 0\.42 mag; the Gaia extinction law is extrapolated for a star this red \(uncertain by up to 0\.0\d mag\)/);
    expect(nocol.join('\n')).toMatch(/Interstellar dust: A_G = 0\.20 mag \(Edenhofer et al\. 2024 3D map\)\nColour unknown: .* \(uncertain by up to 0\.0\d mag\)/);
    expect(near.join('\n')).toMatch(/A_G = 0\.000 mag .*\nNearer than 68\.8 pc/);
    expect(dustLines({ ag: 0.3, flags: decodeDustFlags(encodeDustFlags({ doubtful: true })), red: null }).join('\n')).toMatch(/Extinction doubtful/);
    expect(dustOf({ dust: new Uint8Array(3).fill(255), absG: new Float32Array(1) }, 0)).toBeNull(); // not loaded yet
  });
});
