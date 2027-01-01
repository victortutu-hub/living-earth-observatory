// COS-06h: (1) the Gaia DR4 stars without a radial velocity take the one of XHIP (Anderson & Francis 2012) when their HIP number
// links to them by identifier (the path of the figures); the escape-speed cut applies to them. (2) The stars that still have none
// are moved across the sky only, by their proper motion, the radial velocity taken as 0 and the distance kept as today (PREDICTED,
// the assumption written); dimmed as before; the lines of the figures with such a star are dotted, "approximate". (3) The closest
// approaches of Alpha Centauri and Gliese 710 are unchanged.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { start } from './helpers/cosmos-page.js';
import { createCosmosData } from '../src/cosmos/cosmos-data.js';
import { NO_RV_TEXT, SKY_ONLY_TEXT, createCosmosMotion } from '../src/cosmos/cosmos-motion.js';
import { FIGURES_TEXT, createFigures, figureLines } from '../src/cosmos/cosmos-figures.js';
import { STAR_VERTEX } from '../src/cosmos/cosmos-scene.js';
import { SKY_ONLY_TEXT as BUILT_TEXT, readXhip } from '../tools/build-cosmos.mjs';

const file = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url));
const meta = JSON.parse(file('assets/cosmos/cosmos-meta.json')); const names = JSON.parse(file('assets/cosmos/cosmos-names.json'));
const json = JSON.parse(file('assets/cosmos/cosmos-motion.json')); const bin = file('assets/cosmos/cosmos-motion.bin');
const figures = JSON.parse(file('assets/cosmos/cosmos-figures.json'));
const full = createCosmosData(meta, file('assets/cosmos/stars-100pc.bin'), names);
const motion = createCosmosMotion(json, bin, full.starCount());
const html = file('living-cosmos-v1.html').toString(); const scene = file('src/cosmos/cosmos-scene.js').toString(); const app = file('src/cosmos/cosmos-app.js').toString();
const xhip = json.counts.xhip; const sky = json.counts.skyOnly;
const row = (i) => xhip.stars.find((r) => r[0] === i);
const today = (i) => [full.positions[i * 3], full.positions[i * 3 + 1], full.positions[i * 3 + 2]];
const XHIP_KIND = 'Gaia DR4 proper motion, XHIP radial velocity';
const ESCAPE_KIND = 'radial velocity probably wrong: faster than the escape speed of the Galaxy';
// Before COS-06h Alkaid, Mizar, Merak and Phecda had no radial velocity (not moved); now all seven are moved in space.
const BIG_DIPPER = { Alkaid: XHIP_KIND, Mizar: XHIP_KIND, Merak: XHIP_KIND, Phecda: XHIP_KIND, Alioth: 'Hipparcos (van Leeuwen 2007) proper motion, XHIP radial velocity', Dubhe: 'Hipparcos (van Leeuwen 2007) proper motion, XHIP radial velocity', Megrez: 'Gaia DR4' };
// The draws within the errors of COS-06e (cosmos-motion.json before COS-06h), to the bit.
const ENCOUNTER_DRAWS = [{ draws: 20000, years: [27904.486632632874, 27954.654274123437, 28005.684096580288], pc: [0.9645839520496501, 0.966643171342607, 0.9687535618764926] }, { draws: 20000, years: [1259421.5865995255, 1279400.2093709167, 1299668.1182863154], pc: [0.05096701432935033, 0.05229030642470724, 0.053673550578713335] }];

describe('COS-06h: XHIP radial velocities for the Gaia DR4 stars that have none', () => {
  it('reads the columns of XHIP as its ReadMe gives them; 999 is an error not available', () => {
    expect(xhip.columns).toEqual(['i', 'hip', 'rvKmS', 'rvErrorKmS', 'quality', 'reference']);
    expect(Object.keys(xhip)).toEqual(expect.arrayContaining(['citation', 'readme', 'rule', 'count', 'byGBand', 'byQuality', 'via', 'leftOut', 'references', 'stars']));
    expect(xhip.citation).toBe('Anderson, E. & Francis, C. 2012, XHIP: An extended Hipparcos compilation, Astronomy Letters 38, 331 (VizieR V/137D)');
    expect(xhip.readme).toBe('https://vizier.cfa.harvard.edu/ftp/cats/V/137D/ReadMe');
    expect(json.sources.find((s) => s.name === 'xhip-all.tsv').url).toContain('-source=V/137D/XHIP&-out=HIP,Plx,RV,e_RV,q_RV,r_RV');
    const t = '#\nHIP\tPlx\tRV\te_RV\tq_RV\tr_RV\n\tmas\tkm/s\tkm/s\t\t\n---\t---\t---\t---\t-\t---\n     1\t 1.00\t -5.00\t999.00\tD\t551\n     2\t 1.00\t\t\t\t\n     3\t 1.00\t  4.00\t  0.30\tA\t564\n';
    expect(readXhip(t)).toEqual([{ HIP: '1', Plx: '1.00', RV: '-5.00', e_RV: '', q_RV: 'D', r_RV: '551' }, { HIP: '3', Plx: '1.00', RV: '4.00', e_RV: '0.30', q_RV: 'A', r_RV: '564' }]);
  });

  it('gives them to Gaia DR4 stars only, never over a radial velocity of Gaia; counts them by band of G and by quality', () => {
    expect(json.fields.kind.values[6]).toBe(XHIP_KIND); expect(json.fields.kind.moved).toContain(6);
    expect(xhip.count).toBe(json.counts.byKind[XHIP_KIND]); expect(xhip.count).toBeGreaterThan(0);
    expect(Object.values(xhip.byGBand).reduce((a, b) => a + b, 0)).toBe(xhip.count);
    expect(Object.values(xhip.byQuality).reduce((a, b) => a + b, 0)).toBe(xhip.count);
    expect(xhip.via.hipparcos2BestNeighbour + xhip.via.kervella2022).toBe(xhip.stars.length);
    expect(xhip.stars.length).toBe(xhip.count + xhip.aboveEscapeSpeed);
    const ids = new Set(); const hips = new Set();
    for (const [i, hip, rv, , q] of xhip.stars) {
      expect(full.entryAt(i)?.hip ?? null).toBe(null); // a Gaia DR4 star, not one taken from Hipparcos
      expect([XHIP_KIND, ESCAPE_KIND]).toContain(motion.kindAt(i)); expect(['A', 'B', 'C', 'D']).toContain(q); expect(typeof rv).toBe('number');
      expect(ids.has(i)).toBe(false); expect(hips.has(hip)).toBe(false); ids.add(i); hips.add(hip); // one HIP for one star
    }
    for (const band of Object.keys(xhip.byGBand)) expect(json.counts.byGBand[band].ofWhichXhip).toBe(xhip.byGBand[band]);
    for (const key of xhip.stars.flatMap((r) => (r[5] ?? '').split(',').map((k) => k.trim()).filter(Boolean))) expect(xhip.references[key]).toMatch(/^\d{4}|^2010\.+SIMBAD$/);
  });

  it('applies the escape-speed cut to them too', () => {
    const cut = json.counts.escape.stars.filter((s) => s.from === XHIP_KIND);
    expect(cut.length).toBe(xhip.aboveEscapeSpeed);
    for (const s of cut) { expect(motion.moving[s.i]).toBe(0); expect(row(s.i)).toBeTruthy(); }
  });

  it('the seven stars of the Big Dipper: their motion and where it comes from', () => {
    const bd = figures.figures.find((f) => f.id === 'BDr'); const stars = [...new Set(bd.lines.flat())];
    expect(stars).toHaveLength(7);
    const got = Object.fromEntries(stars.map((i) => [full.entryAt(i)?.name ?? names.supplement.entries.find((e) => e.i === i)?.name, motion.kindAt(i)]));
    expect(got).toEqual(BIG_DIPPER);
  });
});

describe('COS-06h: across the sky only when no radial velocity is measured', () => {
  it('writes the assumption: PREDICTED, radial velocity 0, distance kept; the same sentence in the data and in the page', () => {
    expect(SKY_ONLY_TEXT).toBe('No radial velocity measured: moved across the sky only, distance kept as today.');
    expect(BUILT_TEXT).toBe(SKY_ONLY_TEXT); expect(sky.text).toBe(SKY_ONLY_TEXT);
    expect(sky.provenance).toMatch(/^PREDICTED, with an assumption: no radial velocity is measured, so it is taken as 0/); expect(json.provenance.skyOnly).toBe(sky.provenance);
    expect(json.fields.kind.sky).toEqual([0]); expect(sky.kinds).toEqual([NO_RV_TEXT]);
    expect(html).toContain(`Dimmed: ${SKY_ONLY_TEXT}`);
    expect(html).toContain('<p><b data-kind="predicted">PREDICTED</b><span>dimmed stars: radial velocity assumed 0 (none measured) · moved across the sky by their proper motion only</span></p>');
  });

  it('every star without a radial velocity: a velocity across the line of sight only, its distance of today at every time', () => {
    let n = 0;
    for (let i = 0; i < motion.count; i += 1) {
      if (motion.moving[i] !== 2) continue; n += 1;
      const v = motion.velocity.subarray(i * 3, i * 3 + 3); const p = today(i); const speed = Math.hypot(...v); if (!speed) continue;
      expect(Math.abs(v[0] * p[0] + v[1] * p[1] + v[2] * p[2]) / (speed * Math.hypot(...p))).toBeLessThan(2e-3); // radial velocity 0 (the direction of today is stored on 16 bits)
      if (n % 97 === 0) for (const years of [-2e6, -1e5, 1e5, 2e6]) expect(Math.hypot(...motion.placeAt(full.positions, i, years))).toBeCloseTo(Math.hypot(...p), 9);
    }
    expect(n).toBe(sky.count); expect(n).toBe(json.counts.byKind[NO_RV_TEXT]); expect(motion.sky).toBe(n);
    expect(Object.values(sky.byGBand).reduce((a, b) => a + b, 0)).toBe(sky.count);
  });

  it('moves them on the sky at the rate of their proper motion (a short time: the angle is the tangential speed over the distance)', () => {
    let checked = 0;
    for (let i = 0; i < motion.count && checked < 300; i += 1) {
      if (motion.moving[i] !== 2) continue;
      const p = today(i); const d = Math.hypot(...p); const q = motion.placeAt(full.positions, i, 100);
      const angle = Math.acos(Math.min(1, (p[0] * q[0] + p[1] * q[1] + p[2] * q[2]) / (d * Math.hypot(...q))));
      const want = (Math.hypot(...motion.velocity.subarray(i * 3, i * 3 + 3)) * 1e-4) / d; // pc per Myr x 100 years / pc
      if (want > 1e-7) { expect(angle).toBeCloseTo(want, 7); checked += 1; }
    }
    expect(checked).toBe(300);
  });

  it('the shaders keep the distance of today for the stars dimmed, never at t = 0; the hosts of planets too', () => {
    expect(STAR_VERTEX).toContain('if (aStill > 0.0 && uTime != 0.0) place = normalize(place) * length(position);');
    expect(scene).toContain('vec3 place = position + aVelocity * uTime; if (aStill > 0.0 && uTime != 0.0) place = normalize(place) * length(position);');
    expect(scene).toContain("const NO_MOTION = { aVelocity: [0, 0, 0], aStill: [0] };");
    expect(app).toContain('Float32Array.from(hosts.indices, (i) => (time.motion.moving[i] === 1 ? 0 : 1))');
  });

  it('the lines of the figures: dotted and "approximate" with such a star, dash-dot with a star not moved', () => {
    const set = createFigures(figures); const bd = createFigures({ ...figures, figures: [figures.figures.find((f) => f.id === 'BDr')] });
    const ends = bd.figures[0].segments[0]; const moving = new Uint8Array(full.starCount()).fill(1);
    moving[ends[0]] = 2; expect(figureLines(bd, { count: full.starCount(), moving, inTime: true }).lines[0].style).toBe('approximate');
    moving[ends[1]] = 0; expect(figureLines(bd, { count: full.starCount(), moving, inTime: true }).lines[0].style).toBe('still');
    expect(figureLines(bd, { count: full.starCount(), moving, inTime: false }).lines[0].style).toBe('line');
    expect(FIGURES_TEXT.predicted).toBe('in time, the figures follow their stars; dotted: approximate (a star without a measured radial velocity, moved across the sky only); dash-dot: a star not moved');
    expect(set.figures.length).toBe(figures.figures.length);
  });
});

describe('COS-06h: the moments are those of before', () => {
  it('Alpha Centauri and Gliese 710: the same stars, years, distances and draws as COS-06e', () => {
    const was = { alphaCentauri: [1, 27954.846324599563, 0.9666556717651724], gliese710: [2349, 1279402.632026991, 0.05228779330956114] };
    for (const e of json.encounters) { const [i, years, pc] = was[e.key]; expect(e.i).toBe(i); expect(e.years).toBe(years); expect(e.pc).toBe(pc); expect(motion.moving[i]).toBe(1); }
    expect(json.encounters.map((e) => e.sampled)).toEqual(ENCOUNTER_DRAWS);
  });
});

describe('COS-06h: in the page', () => {
  it('a star moved across the sky only: its label says so, PREDICTED; its distance is that of today', async () => {
    const { app: page, p } = await start({ seen: true }); await page.loaded;
    page.openTime(true); await new Promise((r) => { setTimeout(r, 0); }); p.tick();
    let i = 0; while (page.time.motion.moving[i] !== 2) i += 1;
    page.setYears(100000); p.tick(); page.choose(i); p.tick();
    expect(Math.hypot(...page.placeOf(i))).toBeCloseTo(Math.hypot(...today(i)), 6);
    expect(page.placeOf(i)).not.toEqual(today(i));
    expect(app).toContain("`${facts.distance.value} from the Sun, kept as today · moved across the sky only · predicted`");
    page.destroy();
  });
});
