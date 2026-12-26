// COS-V2-07: the stars soft after the certainty of their distance, in the probe. The one transition function (relative error of
// the distance -> spread; COS-V2-07b: at most 2.5), the light and the colour kept by the spread, the stars whose uncertainty is
// unknown (no invented spread, streak or light; their ring an annotation over the image, not light), the streak of a chosen star (dist16 .. dist84 on the Sun-star line, not lengthened), the click picking and
// the dev server's paths. Pure functions; the drawing itself is measured in the browser (tools/cosmos-probe/run-probe.mjs --certainty).
import { describe, expect, it } from 'vitest';
import { CERTAINTY, MEASUREMENTS, NUMBER_OPS, certaintySpread, certaintyStyle, missingMeasurements, profileAt, profileLight, relErrOfRange, selectionStreak } from '../src/lab/cosmos-probe/probe-math.js';
import { BYTE, encodeRelErr, decodeRelErr, putStar, starArrays, starTables } from '../src/lab/cosmos-probe/probe-tiles.js';
import { RHO } from '../src/lab/cosmos-probe/probe-lod-math.js';
import { MISSING_TEXT, PICK_MAX_MAG, brightnessLine, RING_ANNOTATION, STREAK_EXPLANATION, brightestDiffuse, describeStar, missingOf, longestStreak, pickStar, projectPoint, ringMarks, starFacts } from '../src/lab/cosmos-probe/probe-select.js';
import { fileOf } from '../tools/dev-server.mjs';
import { ringCensus } from '../tools/cosmos-ring-census.mjs';

const close = (a, b, rel) => Math.abs(a - b) <= rel * Math.abs(b);

describe('COS-V2-07 the transition function (relative distance error -> spread)', () => {
  it('is sharp up to 5 %, at its maximum (COS-V2-07b: 2.5) from 20 %, g = 1 + 1.5 S(t) between', () => {
    expect(CERTAINTY).toEqual({ sharpBelow: 0.05, fullAt: 0.2, maxSpread: 2.5 });
    expect(certaintySpread(0)).toBe(1);
    expect(certaintySpread(0.01)).toBe(1);
    expect(certaintySpread(0.05)).toBe(1);
    expect(certaintySpread(0.125)).toBeCloseTo(1.75, 12); // the middle: S(1/2) = 1/2
    expect(certaintySpread(0.2)).toBe(2.5);
    expect(certaintySpread(0.3)).toBe(2.5);
    expect(certaintySpread(1)).toBe(2.5);
    const t = 0.25; expect(certaintySpread(0.05 + 0.15 * t)).toBeCloseTo(1 + 1.5 * (3 * t * t - 2 * t * t * t), 12);
  });
  it('never goes above the cap of 2.5 nor below 1, whatever the error', () => {
    for (let e = -0.5; e <= 3; e += 0.001) { const g = certaintySpread(e); expect(g).toBeGreaterThanOrEqual(1); expect(g).toBeLessThanOrEqual(2.5); }
  });
  it('grows monotonically and continuously, flat at both thresholds', () => {
    let prev = certaintySpread(0); let maxJump = 0;
    for (let e = 0; e <= 0.3; e += 1e-4) { const g = certaintySpread(e); expect(g).toBeGreaterThanOrEqual(prev - 1e-12); maxJump = Math.max(maxJump, g - prev); prev = g; }
    expect(maxJump).toBeLessThan(2e-3); // at most 1.5 x 1.5 / 0.15 x 1e-4 per step
    const h = 1e-6;
    expect((certaintySpread(0.05 + h) - certaintySpread(0.05)) / h).toBeLessThan(1e-3);
    expect((certaintySpread(0.2) - certaintySpread(0.2 - h)) / h).toBeLessThan(1e-3);
  });
  it('is written once: the same formula through other operations (as the shader passes its node operations)', () => {
    const box = (v) => ({ v }); const val = (x) => (typeof x === 'number' ? x : x.v);
    const OPS = { sub: (a, b) => box(val(a) - val(b)), div: (a, b) => box(val(a) / val(b)), mul: (a, b) => box(val(a) * val(b)), add: (a, b) => box(val(a) + val(b)), clamp: (a, lo, hi) => box(NUMBER_OPS.clamp(val(a), lo, hi)) };
    for (const e of [0, 0.04, 0.05, 0.08, 0.125, 0.17, 0.2, 0.25]) expect(val(certaintySpread(e, OPS))).toBeCloseTo(certaintySpread(e), 14);
  });
  it('reads e from the range attribute (dist16 / dist50 = 1 / (1 + e)) and the relErr byte', () => {
    for (const e of [0.01, 0.05, 0.1, 0.2]) expect(relErrOfRange(1 / (1 + e))).toBeCloseTo(e, 12);
    // the byte (log steps up to 0.2): 5 % and 20 % survive it within one step (4.0 % of e)
    for (const e of [0.05, 0.2]) expect(close(decodeRelErr(encodeRelErr(e)), e, 0.021)).toBe(true);
  });
});

describe('COS-V2-07 the light and the colour are kept (the spread spreads them, it neither adds nor removes nor washes)', () => {
  // The cores and edges of the probe: a faint star (core 0.6 px, edge RHO x core), a brighter one (core 2 px, edge 9 px).
  const cases = [{ core: 0.6, radius: 0.6 * RHO }, { core: 2, radius: 9 }, { core: 4.5, radius: 4.5 * RHO }];
  it('spread 1 .. 2.5: the same light within 1e-4', () => {
    for (const c of cases) {
      const point = profileLight({ ...c, spread: 1 });
      for (const g of [1.3, 1.75, 2.2, 2.5]) expect(Math.abs(profileLight({ ...c, spread: g }) / point - 1)).toBeLessThan(1e-4);
    }
  });
  it('the colour of a soft star is the same at its centre and at its edge, as for the sharp point (one factor on the three channels)', () => {
    const red = [1, 0.566, 0.245]; // BP-RP 2.5 in the relation of the probe (linear sRGB)
    for (const g of [1, 1.75, 2.5]) for (const r of [0, 1, 3, 6, 10]) {
      const f = profileAt({ core: 2, radius: 9, spread: g }, r); if (f === 0) continue;
      const rgb = red.map((c) => c * f); expect(rgb[1] / rgb[0]).toBeCloseTo(red[1], 12); expect(rgb[2] / rgb[0]).toBeCloseTo(red[2], 12);
    }
  });
});

describe('COS-V2-07 stars whose uncertainty is unknown (mu Ori B, gam02 Leo)', () => {
  const t = starTables(() => [0.5, 0.5, 0.5]);
  it('putStar marks them (fourth colour byte 0), the others 255; their range stays a point', () => {
    const out = starArrays(2);
    putStar(out, 0, t, [0, 0, 0], 100, 40000, 32768, 32768, 10, 100, encodeRelErr(0.1));
    putStar(out, 1, t, [0, 0, 0], 100, 40000, 32768, 32768, 10, 100, BYTE.missing);
    expect(out.colour[3]).toBe(255); expect(out.colour[7]).toBe(0);
    expect([out.range[2], out.range[3]]).toEqual([1, 1]);
  });
  it('COS-V2-07c: no star gets a fixed stand-in light; its own light only when its magnitude is known', () => {
    expect(certaintyStyle({ uncertaintyKnown: false, magnitudeKnown: false })).toEqual({ spread: 1, light: 'none', ring: true, missing: ['magnitude', 'distanceUncertainty'] });
    expect(certaintyStyle({ uncertaintyKnown: false, magnitudeKnown: true })).toEqual({ spread: 1, light: 'own', ring: true, missing: ['distanceUncertainty'] });
    expect(certaintyStyle({ uncertaintyKnown: true, magnitudeKnown: false, relErr: 0.11 })).toEqual({ spread: certaintySpread(0.11), light: 'none', ring: true, missing: ['magnitude'] }); // Mira
    expect(certaintyStyle({ uncertaintyKnown: true, magnitudeKnown: true, relErr: 0.3 })).toEqual({ spread: 2.5, light: 'own', ring: false, missing: [] });
    for (const u of [true, false]) for (const m of [true, false]) expect(['own', 'none']).toContain(certaintyStyle({ uncertaintyKnown: u, magnitudeKnown: m }).light);
  });
  it('the ring rule, in one place: a ring when the magnitude or the distance error is missing', () => {
    expect(MEASUREMENTS).toEqual(['magnitude', 'distanceUncertainty']);
    expect(missingMeasurements({ magnitudeKnown: true, uncertaintyKnown: true })).toEqual([]);
    expect(missingMeasurements({ magnitudeKnown: false, uncertaintyKnown: true })).toEqual(['magnitude']);
    expect(missingMeasurements({ magnitudeKnown: true, uncertaintyKnown: false })).toEqual(['distanceUncertainty']);
    expect(missingMeasurements({ magnitudeKnown: false, uncertaintyKnown: false })).toEqual(['magnitude', 'distanceUncertainty']);
    // on the star arrays: magnitude from absG (NO_ABS_G 99 when missing), the error from the fourth colour byte
    const out = starArrays(3); const tt = starTables(() => [0.5, 0.5, 0.5]);
    putStar(out, 0, tt, [0, 0, 0], 100, 40000, 32768, 32768, 10, 100, encodeRelErr(0.02));
    putStar(out, 1, tt, [0, 0, 0], 100, 40000, 32768, 32768, 10, BYTE.missing, encodeRelErr(0.11));
    putStar(out, 2, tt, [0, 0, 0], 100, 40000, 32768, 32768, 10, BYTE.missing, BYTE.missing);
    expect([0, 1, 2].map((k) => missingOf(out, k))).toEqual([[], ['magnitude'], ['magnitude', 'distanceUncertainty']]);
  });
  it('their ring is an annotation of fixed contrast (~1.5 px), on every drawn star with a measurement missing, on the screen', () => {
    expect(RING_ANNOTATION.lineWidthPx).toBe(1.5); expect(RING_ANNOTATION.radiusPx).toBeGreaterThan(4);
    const stars = { ...starArrays(4), blocks: [{ first: 0, count: 4 }] };
    stars.position.set([0, 0, -10, 1, 0, -10, 0, 0, 10, -1, 0, -10]);
    stars.colour.set([0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 255]); // 0: error missing; 1: complete; 2: error missing (behind); 3: magnitude missing
    stars.absG.set([5, 5, 5, 99]);
    const vp = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, -1, 0, 0, -0.2, 0];
    const nonGaia = [{ block: 0, index: 0, key: 'a' }, { block: 0, index: 3, key: 'mira' }];
    const marks = ringMarks({ stars, ranges: [{ first: 0, count: 4 }], vp, width: 200, height: 200, nonGaia });
    expect(marks.map((m) => [m.key, m.missing])).toEqual([['a', ['distanceUncertainty']], ['mira', ['magnitude']]]); // 1: complete; 2: behind the camera
    expect(marks[0].x).toBeCloseTo(100, 9); expect(marks[0].y).toBeCloseTo(100, 9);
    expect(ringMarks({ stars, ranges: [{ first: 1, count: 2 }], vp, width: 200, height: 200, nonGaia })).toEqual([]); // not drawn
  });
  it('the panel says what is missing, from the data of the star (not from text written on it)', () => {
    const out = starArrays(2); const tt = starTables(() => [0.5, 0.5, 0.5]);
    putStar(out, 0, tt, [0, 0, 0], 100, 40000, 32768, 32768, 10, BYTE.missing, BYTE.missing); // mu Ori B, gam02 Leo
    putStar(out, 1, tt, [0, 0, 0], 100, 40000, 32768, 32768, 10, BYTE.missing, encodeRelErr(0.11)); // Mira
    const mu = describeStar(starFacts(out, 0), { nonGaia: { key: '* mu. Ori B', mainId: '* mu. Ori B', hip: null, sourceName: 'GCNS missing list' } });
    expect(mu[0]).toBe('* mu. Ori B');
    expect(mu).toContain(MISSING_TEXT.magnitude); expect(mu).toContain(MISSING_TEXT.distanceUncertainty);
    expect(MISSING_TEXT).toEqual({ magnitude: 'Brightness: no Gaia G magnitude in the data of the probe', distanceUncertainty: 'Distance uncertainty: not given by the catalogue' });
    expect(mu.join(' ')).not.toMatch(/streak points|variable/);
    const mira = describeStar(starFacts(out, 1), { nonGaia: { key: '* omi Cet', mainId: '* omi Cet', hip: '10826', sourceName: 'Hipparcos (van Leeuwen 2007)' } });
    expect(mira[0]).toBe('* omi Cet (HIP 10826)');
    expect(mira).toContain(MISSING_TEXT.magnitude); expect(mira).not.toContain(MISSING_TEXT.distanceUncertainty);
    expect(mira.join(' ')).toMatch(/68 % interval/); expect(mira.join(' ')).not.toMatch(/variable/); // no variability indicator in the sources at hand
    // the same text changes with the data alone: a complete star has no missing line and no ring line
    const ok = starArrays(1); putStar(ok, 0, tt, [0, 0, 0], 100, 40000, 32768, 32768, 10, 100, encodeRelErr(0.02));
    const full = describeStar(starFacts(ok, 0), { sourceId: '1' });
    expect(full.some((l) => Object.values(MISSING_TEXT).includes(l))).toBe(false); expect(full.join(' ')).not.toMatch(/ring/);
  });
  it('get no spread, no streak, and say so', () => {
    const out = starArrays(1); putStar(out, 0, t, [0, 0, 0], 100, 40000, 32768, 32768, 10, 100, BYTE.missing);
    const f = starFacts(out, 0);
    expect(f.known).toBe(false); expect(f.relErr).toBeNull(); expect(f.streak).toBeNull();
    const lines = describeStar(f, { nonGaia: { key: '* x', mainId: '* x', hip: null, sourceName: 'GCNS missing list' } });
    expect(lines).toContain(MISSING_TEXT.distanceUncertainty); expect(lines.join(' ')).toMatch(/ring/);
    expect(lines.join(' ')).not.toMatch(/streak points/);
  });
});

describe('COS-V2-07 the streak of a chosen star', () => {
  it('runs from dist16 to dist84 on the Sun-star line, its length 2 sigma_d-ish, not lengthened', () => {
    const e = 0.1; const p = [60, 80, 0]; // 100 pc
    const s = selectionStreak(p, 1 / (1 + e), 1 / (1 - e));
    expect(s.nearPc).toBeCloseTo(100 / 1.1, 9); expect(s.farPc).toBeCloseTo(100 / 0.9, 9);
    expect(s.lengthPc).toBeCloseTo(100 / 0.9 - 100 / 1.1, 9);
    // on the line through the Sun: both ends parallel to the star's place
    for (const end of [s.near, s.far]) { expect(end[0] * p[1] - end[1] * p[0]).toBeCloseTo(0, 9); expect(end[2]).toBe(0); }
    expect(Math.hypot(...s.near)).toBeCloseTo(s.nearPc, 9); expect(Math.hypot(...s.far)).toBeCloseTo(s.farPc, 9);
  });
  it('is the one from the star arrays (putStar -> starFacts), and the box says the sentence of the design', () => {
    const t = starTables(() => [0.5, 0.5, 0.5]); const out = starArrays(1);
    putStar(out, 0, t, [0, 0, 0], 200, 65535, 32768, 32768, 10, 100, encodeRelErr(0.1));
    const f = starFacts(out, 0); const e = decodeRelErr(encodeRelErr(0.1));
    expect(f.known).toBe(true); expect(f.relErr).toBeCloseTo(e, 5);
    expect(f.streak.nearPc).toBeCloseTo(f.distPc / (1 + e), 3); expect(f.streak.farPc).toBeCloseTo(f.distPc / (1 - e), 3);
    const lines = describeStar(f, { sourceId: '123456789' });
    expect(lines[0]).toBe('Gaia DR4 123456789'); expect(lines[2]).toBe(STREAK_EXPLANATION);
    expect(STREAK_EXPLANATION).toBe('The streak points to Earth: that is the line along which Gaia measured the distance.');
    // a star not from Gaia does not claim Gaia
    const hip = describeStar(f, { nonGaia: { key: '* 13 Cet', mainId: '* 13 Cet', hip: '2762', sourceName: 'Hipparcos (van Leeuwen 2007)' } });
    expect(hip[0]).toBe('* 13 Cet (HIP 2762)'); expect(hip[2]).not.toMatch(/Gaia measured/); expect(hip[2]).toMatch(/Hipparcos/);
  });
});

describe('COS-V2-07 picking a star with a click', () => {
  // A camera at the origin looking down -z, 90 degrees, square screen 200 x 200 px (column-major view-projection).
  const n = 0.1; const f = 1000; const vp = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -(f + n) / (f - n), -1, 0, 0, (-2 * f * n) / (f - n), 0];
  const stars = starArrays(4);
  const put = (k, [x, y, z], absG, known = true) => { stars.position.set([x, y, z], k * 3); stars.absG[k] = absG; stars.colour[k * 4 + 3] = known ? 255 : 0; stars.range.set(known ? [1 / 1.1, 1 / 0.9] : [1, 1], k * 2); };
  put(0, [0, 0, -10], 5); put(1, [0.05, 0, -10], 2); put(2, [0, 0, 10], -5); put(3, [5, 5, -10], 1);
  const frame = { stars, ranges: [{ first: 0, count: 4, block: 0 }], vp, width: 200, height: 200, eye: [0, 0, 0] };
  it('projects to CSS px (y down), nothing behind the camera', () => {
    const p = projectPoint(vp, 0, 0, -10, 200, 200); expect(p.x).toBeCloseTo(100, 9); expect(p.y).toBeCloseTo(100, 9);
    expect(projectPoint(vp, 0, 0, 10, 200, 200)).toBeNull();
    expect(projectPoint(vp, 0, 5, -10, 200, 200).y).toBeLessThan(100);
  });
  it('chooses the brightest star within the radius; nothing there: null (the choice is cleared)', () => {
    expect(pickStar({ ...frame, x: 100, y: 100 }).k).toBe(1); // stars 0 and 1 both within 8 px, 1 is brighter; 2 is behind
    expect(pickStar({ ...frame, x: 150, y: 150 })).toBeNull(); // star 3 is at (150, 50)
    expect(pickStar({ ...frame, x: 150, y: 50 }).k).toBe(3);
  });
  it('COS-V2-07c: a star with a ring answers a click without a magnitude, and wins when it is nearer than the brightest', () => {
    const s = starArrays(2);
    s.position.set([0, 0, -10, 0.06, 0, -10]); s.absG.set([99, 2]); s.colour.set([0, 0, 0, 255, 0, 0, 0, 255]); s.range.set([1, 1, 1, 1]);
    const f = { stars: s, ranges: [{ first: 0, count: 2 }], vp: frame.vp, width: 200, height: 200, eye: [0, 0, 0] };
    expect(pickStar({ ...f, x: 100, y: 100 }).k).toBe(0); // on the ring star (no magnitude), the bright one 0.6 px away
    expect(pickStar({ ...f, x: 101, y: 100 }).k).toBe(1); // nearer the bright one
    s.absG.set([99, 30]); expect(pickStar({ ...f, x: 101, y: 100 }).k).toBe(0); // the other too faint to aim at
  });
  it('ignores stars fainter than PICK_MAX_MAG (too dim to aim at): the click is then in empty space', () => {
    expect(PICK_MAX_MAG).toBe(8);
    expect(pickStar({ ...frame, x: 100, y: 100, maxMag: 4 }).k).toBe(1); // star 1: mag 2; star 0: mag 5
    expect(pickStar({ ...frame, x: 100, y: 100, maxMag: 1 })).toBeNull();
  });
  it('brightestDiffuse finds the brightest soft, clearly coloured star (for the captures)', () => {
    const s = starArrays(2);
    s.position.set([0, 0, -10, 0.5, 0, -10]); s.absG.set([1, 0]); s.range.set([1 / 1.15, 1 / 0.85, 1 / 1.15, 1 / 0.85]);
    s.colour.set([255, 144, 62, 255, 200, 210, 255, 255]); // a red one and a white one
    const best = brightestDiffuse({ stars: s, ranges: [{ first: 0, count: 2 }], vp: frame.vp, width: 200, height: 200, eye: [0, 0, 0], margin: 0 });
    expect(best.k).toBe(0); expect(best.relErr).toBeCloseTo(0.15, 6);
  });
  it('longestStreak skips the stars whose uncertainty is unknown', () => {
    put(3, [5, 5, -10], 1, false);
    const best = longestStreak({ ...frame, maxMag: 10, margin: 0 });
    expect([0, 1]).toContain(best.k);
  });
});

describe('COS-V2-07 the dev server serves the repository, never dot paths', () => {
  it('refuses .env, .git, .claude and paths outside the root', () => {
    const root = process.cwd();
    for (const p of ['/.env', '/.git/config', '/.claude/settings.local.json', '/a/../../x', '/%2e%2e/secret', '/lab/.hidden/x.js']) expect(fileOf(root, p)).toBeNull();
    expect(fileOf(root, '/lab/cosmos-webgpu-probe.html').rel).toBe('lab/cosmos-webgpu-probe.html');
    expect(fileOf(root, '/').rel).toBe('');
  });
});

describe('COS-V2-07d the brightness line comes from the app\'s record of why the star has no G', () => {
  // The records as they are in assets/cosmos/cosmos-meta.json hipparcos.incomplete (and the probe index nonGaiaChain.incomplete).
  const RECORDS = [
    { name: '* gam02 Leo', missing: 'all the Hipparcos values', reason: 'no HIP number of its own in the index (the star shares the entry of its companion)' },
    { name: '* mu. Ori B', missing: 'all the Hipparcos values', reason: 'no Hipparcos entry of its own: component B is not the reference star of an entry' },
    { name: '* omi Cet', hip: '10826', missing: 'G', reason: 'V-I 5.71 is outside the range of the transformation (-0.3 to 4); V = 6.47' },
  ];
  const tt = starTables(() => [0.5, 0.5, 0.5]);
  const panel = (relErrByte, record, nonGaia) => { const out = starArrays(1); putStar(out, 0, tt, [0, 0, 0], 100, 40000, 32768, 32768, 10, BYTE.missing, relErrByte); return describeStar(starFacts(out, 0), { nonGaia, incomplete: record }); };
  it('Mira: V measured by Hipparcos, outside the range of the conversion to G, the values taken from the reason', () => {
    expect(brightnessLine(RECORDS[2])).toBe('Brightness: measured by Hipparcos (V = 6.47), but outside the range of the conversion to Gaia G (V−I = 5.71; the conversion holds from -0.3 to 4), so it is not drawn');
    // the numbers follow the record, not the star
    expect(brightnessLine({ missing: 'G', reason: 'V-I 4.2 is outside the range of the transformation (-0.3 to 4); V = 9.1' })).toMatch(/V = 9\.1.*V−I = 4\.2/);
  });
  it('mu Ori B, gam02 Leo: measured only with the companion (both forms of the record)', () => {
    for (const r of RECORDS.slice(0, 2)) expect(brightnessLine(r)).toBe('Brightness: measured only together with its companion, not on its own');
  });
  it('another record is quoted as it is; no record: what the probe knows; never "not measured"', () => {
    expect(brightnessLine({ missing: 'B-V', reason: 'not in the catalogue' })).toBe('Brightness: B-V missing in the Hipparcos values of the app (not in the catalogue)');
    expect(brightnessLine(null)).toBeNull();
    const mira = panel(encodeRelErr(0.11), RECORDS[2], { key: '* omi Cet', mainId: '* omi Cet', hip: '10826', sourceName: 'Hipparcos (van Leeuwen 2007)' });
    const mu = panel(BYTE.missing, RECORDS[1], { key: '* mu. Ori B', mainId: '* mu. Ori B', hip: null, sourceName: 'GCNS missing list' });
    const gam = panel(BYTE.missing, RECORDS[0], { key: '* gam02 Leo', mainId: '* gam02 Leo', hip: null, sourceName: 'GCNS missing list' });
    for (const lines of [mira, mu, gam, panel(BYTE.missing, null, null)]) { expect(lines.join(' ')).not.toMatch(/not measured/); expect(lines).toContain('Marked by a ring: nothing is invented for what is missing.'); }
    expect(mira).toContain(brightnessLine(RECORDS[2])); expect(mu).toContain(brightnessLine(RECORDS[1])); expect(gam).toContain(MISSING_TEXT.distanceUncertainty);
  });
});

describe('COS-V2-07c the census of the rings (tools/cosmos-ring-census.mjs, run on all the stars by hand)', () => {
  it('counts the rings, finds no fixed light, and fails when a star without magnitude would be lit', () => {
    const out = starArrays(3); const tt = starTables(() => [0.5, 0.5, 0.5]);
    putStar(out, 0, tt, [0, 0, 0], 100, 40000, 32768, 32768, 10, 100, encodeRelErr(0.02));
    putStar(out, 1, tt, [0, 0, 0], 100, 40000, 32768, 32768, 10, BYTE.missing, encodeRelErr(0.11));
    putStar(out, 2, tt, [0, 0, 0], 100, 40000, 32768, 32768, 10, BYTE.missing, BYTE.missing);
    const c = ringCensus(out, 3, new Map([[1, '* omi Cet']]));
    expect(c).toMatchObject({ stars: 3, rings: 2, fixedLight: 0, light: { own: 1, none: 2, other: 0 }, pass: true });
    expect(c.ringStars.map((r) => [r.key, r.missing])).toEqual([['* omi Cet', ['magnitude']], [null, ['magnitude', 'distanceUncertainty']]]);
  });
});
