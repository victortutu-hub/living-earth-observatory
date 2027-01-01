// COS-06b: the stars in time. Straight-line motion over ±2 million years from Gaia DR4 / Hipparcos (PREDICTED from OBSERVED data),
// moved on the GPU; the stars without a measured radial velocity are moved across the sky only (COS-06h); the closest approaches computed from the data;
// the motions asked for only when the Time mode is first opened.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { start } from './helpers/cosmos-page.js';
import { createCosmosData } from '../src/cosmos/cosmos-data.js';
import { GALAXY_WARNING, NO_RV_TEXT, TICKS, TIME, barToYears, createCosmosMotion, formatYears, yearsToBar } from '../src/cosmos/cosmos-motion.js';
import { STAR_VERTEX } from '../src/cosmos/cosmos-scene.js';

const file = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url));
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const meta = JSON.parse(file('assets/cosmos/cosmos-meta.json')); const names = JSON.parse(file('assets/cosmos/cosmos-names.json'));
const json = JSON.parse(file('assets/cosmos/cosmos-motion.json')); const bin = file('assets/cosmos/cosmos-motion.bin');
const full = createCosmosData(meta, file('assets/cosmos/stars-100pc.bin'), names);
const motion = createCosmosMotion(json, bin, full.starCount());
const html = file('living-cosmos-v1.html').toString(); const scene = file('src/cosmos/cosmos-scene.js').toString();
const today = (i) => [full.positions[i * 3], full.positions[i * 3 + 1], full.positions[i * 3 + 2]];
const control = (name) => json.control.find((c) => c.name === name);
const texts = (el) => [el.textContent, ...(el.children || []).flatMap(texts)].filter(Boolean).join(' | ');

// An independent velocity: the place r(alpha, delta, d) differentiated in time (alpha += pmra* t / cos delta, delta += pmdec t,
// d += vr t), in ICRS, then turned to galactic axes with the matrix of the meta. km/s -> pc per year by the IAU 2012 au.
function independentVelocity({ raDeg, decDeg, parallaxMas, pmraMasYr, pmdecMasYr, rvKmS }) {
  const RAD = Math.PI / 180; const MAS = RAD / 3.6e6; const PC_KM = (648000 / Math.PI) * 149597870.7; const YEAR = 31557600;
  const d0 = 1000 / parallaxMas; // pc
  const at = (t) => { // t in years -> ICRS place in pc
    const a = raDeg * RAD + (pmraMasYr * MAS * t) / Math.cos(decDeg * RAD); const dl = decDeg * RAD + pmdecMasYr * MAS * t; const d = d0 + (rvKmS * YEAR * t) / PC_KM;
    return [d * Math.cos(dl) * Math.cos(a), d * Math.cos(dl) * Math.sin(a), d * Math.sin(dl)];
  };
  const h = 1; const p = at(h); const q = at(-h); const v = p.map((c, k) => (c - q[k]) / (2 * h)); // pc per year
  return meta.frame.matrixIcrsToGalactic.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
}

describe('COS-06b: the data of the motions', () => {
  it('a file of its own, for the same stars, in the same order; its hash in its own meta; the other files as recorded', () => {
    expect(json.format).toBe('luminomorphism.cosmos-motion/1');
    expect(json.count).toBe(meta.counts.total); expect(bin.length).toBe(json.bytes); expect(sha(bin)).toBe(json.sha256);
    expect(json.stars.sha256).toBe(meta.binary.files['stars-100pc'].sha256); expect(sha(file('assets/cosmos/stars-100pc.bin'))).toBe(meta.binary.files['stars-100pc'].sha256);
    expect(sha(file('assets/cosmos/stars-25pc.bin'))).toBe(meta.binary.files['stars-25pc'].sha256);
    expect(sha(file('assets/cosmos/cosmos-ids.bin'))).toBe(JSON.parse(file('assets/cosmos/cosmos-ids.json')).sha256);
    expect(json.provenance.positionsInTime).toMatch(/^PREDICTED/); expect(json.model.warning).toBe(GALAXY_WARNING);
    expect(json.sources.map((s) => s.name)).toEqual(expect.arrayContaining(['dr4-motion.csv', 'dr4-motion-nearest.csv', 'dr4-motion-nss.csv', 'hip-motion.tsv', 'xhip-rv.tsv', 'cns3-gl710.tsv', 'hip-gl710.tsv', 'dr4-encounter-hip.csv', 'Kervella et al. 2016', 'xhip-readme.txt', 'xhip-all.tsv', 'xhip-refs.tsv', 'dr4-hip-all.csv', 'dr4-kervella-xhip.csv'])); // COS-06h
  });

  it('counts the stars with and without a radial velocity, by band of magnitude', () => {
    const { counts } = json; const bands = Object.values(counts.byGBand);
    expect(counts.moving + counts.notMoving).toBe(json.count);
    expect(bands.reduce((n, b) => n + b.withRadialVelocity, 0)).toBe(counts.moving); expect(bands.reduce((n, b) => n + b.without, 0)).toBe(counts.notMoving);
    expect(motion.moved).toBe(counts.moving); expect(motion.still).toBe(counts.notMoving);
    expect(counts.byKind['Kervella et al. 2016: barycentre of alpha Cen A and B']).toBe(2);
  });
});

describe('COS-06b: the model', () => {
  it('at t = 0 every star is where it is today, to the bit; the shader adds velocity x time, with 0 before the motions', () => {
    const at0 = motion.placesAt(full.positions, 0);
    expect(at0).toEqual(full.positions);
    for (const i of [0, 1, 3, 9, 1000, full.starCount() - 1]) expect(motion.placeAt(full.positions, i, 0)).toEqual(today(i));
    expect(STAR_VERTEX).toContain('vec3 place = position + aVelocity * uTime;'); expect(STAR_VERTEX).toContain('if (aStill > 0.0 && uTime != 0.0) place = normalize(place) * length(position);'); // COS-06h: never at t = 0
    expect(STAR_VERTEX).toContain('vec4 eye = modelViewMatrix * vec4(place, 1.0);');
    expect(scene).toContain("uTime: { value: 0 }, uStill: { value: 1 }"); expect(scene).toContain("const NO_MOTION = { aVelocity: [0, 0, 0], aStill: [0] };");
  });

  it("a known star at ±10,000 years: Barnard's Star, against a velocity computed here another way", () => {
    const c = control("Barnard's Star"); expect(c.kind).toBe('Gaia DR4');
    const v = independentVelocity(c);
    for (const years of [-1e4, 1e4]) {
      const got = motion.placeAt(full.positions, c.i, years); const want = today(c.i).map((p, k) => p + v[k] * years);
      expect(Math.hypot(...got.map((g, k) => g - want[k]))).toBeLessThan(2e-4); // pc; the place of today is stored on 16 bits of direction
    }
    expect(Math.hypot(...v) * 1e4).toBeGreaterThan(1.4); // it moves about 1.46 pc in 10,000 years
  });

  it('COS-06h: the stars without a measured radial velocity move across the sky only, at their distance of today; the others not moved never move', () => {
    let checked = 0;
    for (let i = 0; i < full.starCount() && checked < 500; i += 1) {
      if (motion.kindAt(i) !== NO_RV_TEXT) continue;
      expect(motion.moving[i]).toBe(2);
      for (const years of [-2e6, 1e5, 2e6]) expect(Math.hypot(...motion.placeAt(full.positions, i, years))).toBeCloseTo(Math.hypot(...today(i)), 9);
      checked += 1;
    }
    expect(checked).toBe(500);
    const far = motion.placesAt(full.positions, 1e6); for (let i = 0; i < full.starCount(); i += 1) if (!motion.moving[i]) { expect(far[i * 3]).toBe(full.positions[i * 3]); expect(far[i * 3 + 2]).toBe(full.positions[i * 3 + 2]); }
  });

  it('the closest approaches of Alpha Centauri and Gliese 710, computed from the data, again here from their measured values', () => {
    const minimum = (c) => { // straight line, the place from the same direction and parallax
      const v = independentVelocity(c).map((x) => x * 1e6); const RAD = Math.PI / 180; const d = 1000 / c.parallaxMas;
      const icrs = [Math.cos(c.decDeg * RAD) * Math.cos(c.raDeg * RAD), Math.cos(c.decDeg * RAD) * Math.sin(c.raDeg * RAD), Math.sin(c.decDeg * RAD)];
      const r = meta.frame.matrixIcrsToGalactic.map((row) => d * (row[0] * icrs[0] + row[1] * icrs[1] + row[2] * icrs[2]));
      const t = -(r[0] * v[0] + r[1] * v[1] + r[2] * v[2]) / (v[0] ** 2 + v[1] ** 2 + v[2] ** 2);
      return { years: t * 1e6, pc: Math.hypot(...r.map((x, k) => x + v[k] * t)) };
    };
    const alpha = json.encounters.find((e) => e.key === 'alphaCentauri'); const gl710 = json.encounters.find((e) => e.key === 'gliese710');
    expect(alpha.i).toBe(full.byName('Rigil Kentaurus')); expect(gl710.i).toBe(control('Gliese 710').i);
    for (const [e, c] of [[alpha, control('Rigil Kentaurus')], [gl710, control('Gliese 710')]]) {
      const m = minimum(c); expect(e.years / m.years).toBeCloseTo(1, 6); expect(e.pc / m.pc).toBeCloseTo(1, 6);
      expect(e.sampled.pc[0]).toBeLessThanOrEqual(e.pc); expect(e.sampled.pc[2]).toBeGreaterThanOrEqual(e.pc);
      expect(e.sampled.years[0]).toBeLessThanOrEqual(e.years); expect(e.sampled.years[2]).toBeGreaterThanOrEqual(e.years);
    }
    expect(alpha.years).toBeGreaterThan(2e4); expect(alpha.years).toBeLessThan(4e4); expect(alpha.pc).toBeGreaterThan(0.8); expect(alpha.pc).toBeLessThan(1.2);
    expect(gl710.years).toBeGreaterThan(1.1e6); expect(gl710.years).toBeLessThan(1.5e6); expect(gl710.pc).toBeLessThan(0.1);
    // the page at that time: the star is where the encounter says
    const at = motion.placeAt(full.positions, gl710.i, gl710.years); expect(Math.abs(Math.hypot(...at) - gl710.pc)).toBeLessThan(0.002);
  });

  it('the bar: ±2 million years, not linear, the near times with room; the times as written', () => {
    expect(barToYears(1)).toBe(TIME.maxYears); expect(barToYears(-1)).toBe(-TIME.maxYears); expect(barToYears(0)).toBe(0);
    for (const y of [-1.5e6, -3e4, -10, 5, 27000, 1.28e6]) expect(barToYears(yearsToBar(y))).toBeCloseTo(y, 3);
    expect(yearsToBar(1e5)).toBeGreaterThan(0.3); // 100,000 years: not squeezed against "now"
    for (let k = 1; k < TICKS.length; k += 1) expect(yearsToBar(TICKS[k][0]) - yearsToBar(TICKS[k - 1][0])).toBeGreaterThan(0.3); // the labels never overlap (15 % of the bar apart)
    expect([0, 12345, -30000, 1281000, -2e6].map(formatYears)).toEqual(['now', '+12,300 years', '−30,000 years', '+1.28 million years', '−2.00 million years']);
  });
});

describe('COS-06b: the page', () => {
  it('asks for nothing until the Time mode is first opened; then the two files, once', async () => {
    const { app, runtime, k, p } = await start({ seen: true }); await app.loaded;
    app.choose(3); app.openSky(0); for (let n = 0; n < 400; n += 1) p.tick(16);
    expect(runtime.asked.filter((n) => n.startsWith('cosmos-motion'))).toEqual([]);
    expect(app.time.motion).toBe(null); expect(k.motions).toEqual([]);
    app.openTime(true); await new Promise((r) => { setTimeout(r, 0); }); p.tick();
    expect(runtime.asked.filter((n) => n.startsWith('cosmos-motion'))).toEqual(['cosmos-motion.json', 'cosmos-motion.bin']);
    app.openTime(false); app.openTime(true); await new Promise((r) => { setTimeout(r, 0); });
    expect(runtime.asked.filter((n) => n.startsWith('cosmos-motion'))).toHaveLength(2);
    app.destroy();
  });

  it('moves the stars by the GPU; the still ones dimmed (or hidden); closing goes back to now and to the picture of before', async () => {
    const { app, k, p } = await start({ seen: true }); await app.loaded;
    app.openTime(true); await new Promise((r) => { setTimeout(r, 0); }); p.tick();
    const m = k.motions.at(-1); expect(m.velocity.length).toBe(app.time.motion.count * 3);
    for (let i = 0; i < 200; i += 1) expect(m.still[i]).toBe(app.time.motion.moving[i] === 1 ? 0 : 255); // COS-06h: across the sky only, dimmed as before
    expect(k.times.at(-1)).toEqual([0, TIME.stillLight]);
    app.setYears(30000); p.tick(); expect(k.times.at(-1)).toEqual([0.03, TIME.stillLight]);
    expect(app.placeOf(3)).toEqual(app.time.motion.placeAt(createCosmosData(meta, file(`assets/cosmos/${app.time.motion.count === full.starCount() ? 'stars-100pc' : 'stars-25pc'}.bin`), null, app.time.motion.count === full.starCount() ? 'stars-100pc' : 'stars-25pc').positions, 3, 30000));
    p.$('cosmosTimeHide').fire('change', { target: { checked: true } }); p.tick(); expect(k.times.at(-1)).toEqual([0.03, 0]);
    app.openTime(false); p.tick(); expect(app.time.years).toBe(0); expect(k.times.at(-1)).toEqual([0, 1]);
    app.destroy();
  });

  it('plays forwards and backwards, stops at the ends, warns beyond 100,000 years, marks the moments computed from the data', async () => {
    const { app, p } = await start({ seen: true }); await app.loaded;
    app.openTime(true); await new Promise((r) => { setTimeout(r, 0); }); p.tick();
    expect(p.$('cosmosTimeWarning').textContent).toBe(GALAXY_WARNING); expect(p.$('cosmosTimeWarning').hidden).toBe(true);
    app.setYears(150000); expect(p.$('cosmosTimeWarning').hidden).toBe(false); app.setYears(-99000); expect(p.$('cosmosTimeWarning').hidden).toBe(true);
    app.setYears(0); app.playTime(1); for (let n = 0; n < 10; n += 1) p.tick(100); expect(app.time.years).toBeGreaterThanOrEqual(TIME.speeds[1] * 0.9); expect(app.time.years).toBeLessThanOrEqual(TIME.speeds[1]); // 1 s of playback (a frame counts at most 0.1 s)
    app.playTime(-1); for (let n = 0; n < 5; n += 1) p.tick(100); expect(app.time.years).toBeLessThan(TIME.speeds[1] * 0.6);
    app.setYears(1.99e6); app.playTime(1); for (let n = 0; n < 40; n += 1) p.tick(100); expect(app.time.years).toBe(TIME.maxYears); expect(app.time.rate).toBe(0);
    expect(p.$('cosmosTimeMoments').children).toHaveLength(2);
    const list = texts(p.$('cosmosTimeList')); expect(list).toContain('Alpha Centauri closest to the Sun: +'); expect(list).toContain('Gliese 710 closest to the Sun: +1.');
    expect(p.$('cosmosTimeStill').textContent).toBe(String(app.time.motion.still).replace(/\B(?=(\d{3})+(?!\d))/g, ','));
    app.destroy();
  });

  it('the sky of another star changes in time: from Proxima in 30,000 years, from where Proxima is then', async () => {
    const { app, p } = await start({ seen: true }); await app.loaded;
    app.openSky(0); for (let n = 0; n < 600 && !(app.sky && !app.sky.entry); n += 1) p.tick(16);
    const before = new Map(app.sky.list.map((s) => [s.i, s.m])); const here = [...app.sky.at];
    app.openTime(true); await new Promise((r) => { setTimeout(r, 0); }); p.tick();
    app.setYears(30000); p.tick();
    expect(app.sky.at).toEqual(app.placeOf(0)); expect(Math.hypot(...app.sky.at.map((v, k) => v - here[k]))).toBeGreaterThan(0.5); // Proxima moves about 0.99 pc
    const sun = app.sky.list.find((s) => s.i === 'sun'); expect(sun.d).toBeCloseTo(Math.hypot(...app.placeOf(0)), 6);
    expect(app.sky.list.some((s) => s.i === 1)).toBe(true); // Rigil Kentaurus still in this sky (on straight lines Proxima drifts from it: its orbit is not modelled)
    expect(sun.m - before.get('sun')).toBeLessThan(-0.3); // the Sun nearer: brighter
    app.destroy();
  });

  it('says what it is: PREDICTED from OBSERVED data, the warning, the stars dimmed', () => {
    expect(html).toContain('<p><b data-kind="predicted">PREDICTED</b><span>positions in time, from OBSERVED data (Gaia DR4, Hipparcos; radial velocities of XHIP where Gaia has none) · straight-line motion</span></p>'); // COS-06h
    expect(html).toContain('Dimmed: No radial velocity measured: moved across the sky only, distance kept as today. A radial velocity probably wrong, or no proper motion: not moved, shown where it is today.'); // COS-06h
    expect(html).toContain('<span id="cosmosTimeStill">–</span> dimmed stars'); // COS-06h
    expect(GALAXY_WARNING).toBe("Straight-line motion: the galaxy's pull is ignored; uncertainty grows with time.");
  });
});
