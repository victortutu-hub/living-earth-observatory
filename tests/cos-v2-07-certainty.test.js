// COS-V2-07: the stars soft after the certainty of their distance, in the probe. The one transition function (relative error of
// the distance -> spread), the light kept by the spread and by the ring, the stars whose uncertainty is unknown (no invented
// spread, no streak), the streak of a chosen star (dist16 .. dist84 on the Sun-star line, not lengthened), the click picking and
// the dev server's paths. Pure functions; the drawing itself is measured in the browser (tools/cosmos-probe/run-probe.mjs --certainty).
import { describe, expect, it } from 'vitest';
import { CERTAINTY, NUMBER_OPS, certaintySpread, profileLight, relErrOfRange, selectionStreak } from '../src/lab/cosmos-probe/probe-math.js';
import { BYTE, encodeRelErr, decodeRelErr, putStar, starArrays, starTables } from '../src/lab/cosmos-probe/probe-tiles.js';
import { RHO } from '../src/lab/cosmos-probe/probe-lod-math.js';
import { PICK_MAX_MAG, STREAK_EXPLANATION, describeStar, longestStreak, pickStar, projectPoint, starFacts } from '../src/lab/cosmos-probe/probe-select.js';
import { fileOf } from '../tools/dev-server.mjs';

const close = (a, b, rel) => Math.abs(a - b) <= rel * Math.abs(b);

describe('COS-V2-07 the transition function (relative distance error -> spread)', () => {
  it('is sharp up to 5 %, at its maximum from 20 %, a smoothstep between', () => {
    expect(CERTAINTY).toEqual({ sharpBelow: 0.05, fullAt: 0.2, maxSpread: 4, ringInnerCores: 3 });
    expect(certaintySpread(0)).toBe(1);
    expect(certaintySpread(0.01)).toBe(1);
    expect(certaintySpread(0.05)).toBe(1);
    expect(certaintySpread(0.125)).toBeCloseTo(2.5, 12); // the middle: S(1/2) = 1/2
    expect(certaintySpread(0.2)).toBe(4);
    expect(certaintySpread(0.3)).toBe(4);
    expect(certaintySpread(1)).toBe(4);
    const t = 0.25; expect(certaintySpread(0.05 + 0.15 * t)).toBeCloseTo(1 + 3 * (3 * t * t - 2 * t * t * t), 12);
  });
  it('grows monotonically and continuously, flat at both thresholds', () => {
    let prev = certaintySpread(0); let maxJump = 0;
    for (let e = 0; e <= 0.3; e += 1e-4) { const g = certaintySpread(e); expect(g).toBeGreaterThanOrEqual(prev - 1e-12); maxJump = Math.max(maxJump, g - prev); prev = g; }
    expect(maxJump).toBeLessThan(4e-3); // at most 1.5 x 3 / 0.15 x 1e-4 per step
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

describe('COS-V2-07 the light is kept (the spread and the ring spread it, they neither add nor remove it)', () => {
  // The cores and edges of the probe: a faint star (core 0.6 px, edge RHO x core), a brighter one (core 2 px, edge 9 px).
  const cases = [{ core: 0.6, radius: 0.6 * RHO }, { core: 2, radius: 9 }, { core: 4.5, radius: 4.5 * RHO }];
  it('spread 1 .. 4: the same light within 1e-4', () => {
    for (const c of cases) {
      const point = profileLight({ ...c, spread: 1 });
      for (const g of [1.3, 2.5, 4]) expect(Math.abs(profileLight({ ...c, spread: g }) / point - 1)).toBeLessThan(1e-4);
    }
  });
  it('the ring of a star whose uncertainty is unknown: the same light as its point within 1e-4', () => {
    for (const c of cases) {
      const point = profileLight({ ...c }); const ring = profileLight({ ...c, ringInner: CERTAINTY.ringInnerCores * c.core });
      expect(Math.abs(ring / point - 1)).toBeLessThan(1e-4);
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
  it('get no spread, no streak, and say so', () => {
    const out = starArrays(1); putStar(out, 0, t, [0, 0, 0], 100, 40000, 32768, 32768, 10, 100, BYTE.missing);
    const f = starFacts(out, 0);
    expect(f.known).toBe(false); expect(f.relErr).toBeNull(); expect(f.streak).toBeNull();
    const lines = describeStar(f, { nonGaia: { key: '* mu. Ori B', mainId: '* mu. Ori B', hip: null, sourceName: 'GCNS missing list', parallaxMas: 21.69 } });
    expect(lines[0]).toBe('* mu. Ori B');
    expect(lines.join(' ')).toMatch(/uncertainty is unknown/); expect(lines.join(' ')).toMatch(/ring/);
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
  it('ignores stars fainter than PICK_MAX_MAG (too dim to aim at): the click is then in empty space', () => {
    expect(PICK_MAX_MAG).toBe(8);
    expect(pickStar({ ...frame, x: 100, y: 100, maxMag: 4 }).k).toBe(1); // star 1: mag 2; star 0: mag 5
    expect(pickStar({ ...frame, x: 100, y: 100, maxMag: 1 })).toBeNull();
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
