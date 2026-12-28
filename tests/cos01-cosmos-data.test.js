// COS-01: the data of Living Cosmos (assets/cosmos/, built by tools/build-cosmos.mjs) and their pure reader.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { absoluteMagnitude, createCosmosData, octToUnit } from '../src/cosmos/cosmos-data.js';
import { build, brightMissing, counterparts, dwarfAt, icrsToGalactic, openSources, OUTPUT_FILES, parseCsv, RECORDED, SELECTION, unitToOct } from '../tools/build-cosmos.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const asset = (name) => fs.readFileSync(path.join(ROOT, 'assets', 'cosmos', name));
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const meta = JSON.parse(asset('cosmos-meta.json'));
const names = JSON.parse(asset('cosmos-names.json'));
const full = createCosmosData(meta, asset('stars-100pc.bin'), names);
const near = createCosmosData(meta, asset('stars-25pc.bin'), names, 'stars-25pc');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cos01-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('COS-01: sources and choices', () => {
  it('every source has url, date, sha256, citation and credit, the ones recorded in the tool', () => {
    expect(meta.sources.map((s) => s.name).sort()).toEqual(Object.keys(RECORDED).sort());
    for (const s of meta.sources) {
      expect(s.url).toMatch(/^https:\/\//);
      expect(s.date).toMatch(/^2026-12-\d\d$/);
      expect(s.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(s.sha256).toBe(RECORDED[s.name].sha256);
      expect(s.citation.length).toBeGreaterThan(20);
      expect(s.credit.length).toBeGreaterThan(5);
    }
    expect(meta.credits.gaia.credit).toBe('ESA/Gaia/DPAC');
    const notice = fs.readFileSync(path.join(ROOT, 'NOTICE.md'), 'utf8');
    for (const key of ['gaia', 'gcns']) expect(meta.credits[key]).toMatchObject({ license: 'CC BY-NC 3.0 IGO', licensePage: 'https://cosmos.esa.int/web/gaia-users/license' });
    for (const s of meta.sources.filter((x) => /^(dr[34]-|gcns)/.test(x.name))) expect(s.license).toBe('CC BY-NC 3.0 IGO');
    for (const text of ['https://cosmos.esa.int/web/gaia-users/license', '“ESA/Gaia/DPAC”', meta.credits.nasaExoplanetArchive.credit]) expect(notice).toContain(text);
    expect(meta.credits.nasaExoplanetArchive.credit).toBe("This research has made use of the NASA Exoplanet Archive, which is operated by the California Institute of Technology, under contract with the National Aeronautics and Space Administration under the Exoplanet Exploration Program.");
  });

  it('the thresholds are declared as our choice, and the solar values carry their citation', () => {
    expect(meta.selection.choice).toContain('a choice of this observatory');
    expect(meta.selection).toMatchObject({ minParallaxMas: SELECTION.minParallaxMas, minParallaxOverError: SELECTION.minParallaxOverError, duplicateMas: 120 });
    expect(meta.sun).toMatchObject({ bpRp: 0.815, absG: 4.665, position: [0, 0, 0] });
    expect(meta.sun.citation).toContain('MNRAS 507, 2684');
  });

  it('doubtful solutions need a confirmation, and the meta file counts the ones refused', () => {
    expect(SELECTION).toMatchObject({ minParallaxOverError: 20, confirmDistance: 0.2, confirmWithinPc: 10 });
    expect(meta.selection.rule.join(' ')).toContain('gaia_source_environment or crowded_field_source solution is taken only if GCNS has the same source');
    expect(meta.selection.notConfirmed['gaia_source_environment solution not confirmed by GCNS']).toBeGreaterThan(10000);
    // Gaia DR4 3459624576730719232: G 6.93 "at 2.77 pc", a false source-environment solution; nothing of the kind may be left near the Sun.
    const near10 = Array.from({ length: meta.counts.byRadiusPc[10] }, (_, i) => full.starAt(i));
    expect(near10.some((s) => Math.abs(s.dist50 - 2.7701) < 0.001)).toBe(false);
  });

  it('DR3 -> DR4 uses the official table: the probable match, or the neighbour with the same identifier', () => {
    const row = (dr3_source_id, source_id, probable_match) => ({ dr3_source_id, source_id, probable_match });
    const { groups, sameId } = counterparts([row('1', '1', 'false'), row('1', '9', 'true'), row('2', '2', 'false'), row('2', '8', 'false'), row('3', '7', 'false')], 'dr3_source_id');
    expect([...groups].map(([id, rows]) => [id, rows.map((x) => x.source_id)])).toEqual([['1', ['9']], ['2', ['2']]]);
    expect(sameId).toBe(1);
  });

  it('the binaries are the ones described by the meta file, and they stay under the size targets', () => {
    for (const f of Object.values(meta.binary.files)) { const buf = asset(f.file); expect(buf.length).toBe(f.bytes); expect(sha256(buf)).toBe(f.sha256); }
    expect(zlib.gzipSync(asset('stars-100pc.bin')).length).toBeLessThanOrEqual(4 * 1024 * 1024);
    expect(zlib.gzipSync(asset('stars-25pc.bin')).length).toBeLessThanOrEqual(300 * 1024);
  });
});

describe('COS-01: geometry', () => {
  it('the galactic north pole and the galactic centre fall on their axes', () => {
    // J2000 directions of the pole and centre: ESA 1997, Vol. 1, Eq. 1.5.12 (pole 192.85948, +27.12825); centre 266.40500, -28.93617.
    const pole = icrsToGalactic(192.85948, 27.12825); const centre = icrsToGalactic(266.405, -28.93617);
    [0, 0, 1].forEach((v, k) => expect(pole[k]).toBeCloseTo(v, 6));
    [1, 0, 0].forEach((v, k) => expect(centre[k]).toBeCloseTo(v, 6));
  });

  it('the stored direction comes back within 10 arcsec, on both halves of the sphere', () => {
    for (const [ra, dec] of [[0, 0], [37.1, 89.9], [217.39, -62.68], [101.28, -16.72], [269.45, 4.74], [300, -89.9], [192.86, 27.13], [12.8, -27.1]]) {
      const v = icrsToGalactic(ra, dec); const w = octToUnit(...unitToOct(v));
      expect(Math.hypot(...v.map((c, k) => c - w[k]))).toBeLessThan(10 / 206265);
    }
  });

  it('the coordinates of a star are its direction times its distance', () => {
    for (const c of meta.control) {
      const s = full.starAt(c.i); const u = icrsToGalactic(c.raDeg, c.decDeg);
      [s.x, s.y, s.z].forEach((v, k) => expect(Math.abs(v - u[k] * c.distPc)).toBeLessThan(1e-4 * c.distPc));
    }
  });
});

describe('COS-01: stars', () => {
  // Parallaxes [mas] read from the sources on 2026-12-20: gaiadr4.gaia_source, and for the last three Hipparcos (COS-01b): van Leeuwen 2007 for Sirius; Kervella et al. 2016 for Alpha Centauri (COS-01c).
  const PARALLAX = { 'Proxima Centauri': 768.0238494578335, "Barnard's Star": 546.942835356706, 'Wolf 359': 415.1093166178932, 'Lalande 21185': 392.7447701715686, Sirius: 379.21, 'Rigil Kentaurus': 747.17, Toliman: 747.17 };

  it('the control stars have the distance of their source (within 1e-6) and are found by name', () => {
    for (const [name, parallax] of Object.entries(PARALLAX)) {
      const i = full.byName(name); const s = full.starAt(i);
      expect(i, name).not.toBeNull();
      expect(i).toBe(meta.control.find((c) => c.name === name).i);
      expect(Math.abs(s.dist50 * parallax / 1000 - 1), name).toBeLessThan(1e-6);
      expect(s.name).toBe(names.entries.find((e) => e.i === i).name);
      expect(near.byName(name)).toBe(i);
    }
    expect(full.byName('no such star')).toBeNull();
  });

  it('Proxima is the nearest star to the Sun', () => {
    expect(full.nearest(0, 0, 0, 1)).toEqual([full.byName('Proxima Centauri')]);
    expect(full.byName('Proxima Centauri')).toBe(0);
    const p = full.starAt(0);
    const three = full.nearest(p.x, p.y, p.z, 3); // then Alpha Centauri A and B, in either order
    expect(three[0]).toBe(0);
    expect(three.slice(1).sort()).toEqual([full.byName('Toliman'), full.byName('Rigil Kentaurus')].sort());
  });

  it('M_G = G + 5 log10(parallax in arcsec) + 5', () => {
    for (const c of meta.control.filter((k) => k.gMag !== null)) {
      const expected = c.gMag + 5 * Math.log10(c.parallaxMas / 1000) + 5;
      expect(Math.abs(full.starAt(c.i).absG - expected)).toBeLessThan(0.0006); // G is stored to 0.001 mag
    }
    expect(absoluteMagnitude(5, 10)).toBe(5);
  });

  it('the distance interval follows the parallax error (stored within 2 %) and contains the distance', () => {
    for (const c of meta.control.filter((k) => k.parallaxErrorMas !== null)) {
      const s = full.starAt(c.i); const lo = 1000 / (c.parallaxMas + c.parallaxErrorMas); const hi = 1000 / (c.parallaxMas - c.parallaxErrorMas);
      expect(Math.abs((s.dist50 - s.dist16) / (c.distPc - lo) - 1)).toBeLessThan(0.02);
      expect(Math.abs((s.dist84 - s.dist50) / (hi - c.distPc) - 1)).toBeLessThan(0.02);
    }
  });

  it('a star of the GCNS missing list is marked, with empty fields where the list has no value', () => {
    for (const name of ['gam02 Leo', 'mu. Ori B']) expect(full.starAt(full.byName(name))).toMatchObject({ source: 'GCNS missing list', gMag: null, absG: null, bpRp: null, teff: null, dist16: null, dist84: null });
    expect(full.starAt(0)).toMatchObject({ source: 'Gaia DR4', teffSource: 'Gaia DR4 teff' });
  });

  it('the counts by radius, source and temperature origin are the ones of the meta file', () => {
    const radius = { 10: 0, 25: 0, 50: 0, 100: 0 }; const source = {}; const teff = {}; let last = 0; let sorted = true; let badTeff = 0;
    for (let i = 0; i < full.starCount(); i += 1) {
      const s = full.starAt(i);
      for (const r of Object.keys(radius)) if (s.dist50 <= Number(r)) radius[r] += 1;
      source[s.source] = (source[s.source] || 0) + 1; teff[s.teffSource] = (teff[s.teffSource] || 0) + 1;
      if (s.dist50 < last) sorted = false; last = s.dist50;
      if ((s.teff === null) !== s.teffSource.startsWith('none')) badTeff += 1;
    }
    expect(radius).toEqual(Object.fromEntries(Object.entries(meta.counts.byRadiusPc)));
    expect(source).toEqual(Object.fromEntries(Object.entries(meta.counts.bySource).filter(([, n]) => n)));
    expect(teff).toEqual(Object.fromEntries(Object.entries(meta.counts.temperature).filter(([, n]) => n)));
    expect(sorted).toBe(true);
    expect(badTeff).toBe(0);
    expect(full.starCount()).toBe(meta.counts.total);
    expect(near.starCount()).toBe(radius[25]);
    for (const i of [0, 7, near.starCount() - 1]) expect(near.starAt(i)).toEqual(full.starAt(i));
    expect(full.starAt(full.starCount())).toBeNull();
  });

  it('the colour relation is linear between its rows and gives nothing outside them', () => {
    const table = meta.temperature.relation.points.map(([bpRp, teff, absG]) => ({ bpRp, teff, absG }));
    expect(dwarfAt(table, 0.823).teff).toBe(5770); // the G2V row of the source
    expect(dwarfAt(table, table[0].bpRp - 0.01)).toBeNull();
    expect(dwarfAt(table, table.at(-1).bpRp + 0.01)).toBeNull();
  });
});

describe('COS-01: planets', () => {
  it('every host is either on a star of the set, by identifier, or listed by name with the reason', () => {
    const withPlanets = names.entries.filter((e) => e.planets);
    expect(withPlanets.every((e) => /^\d+$/.test(e.hostMatch === 'hip-name' ? e.hip : e.gaiaDr4))).toBe(true);
    expect(Object.values(meta.planets.matchedVia).reduce((a, b) => a + b, 0)).toBe(meta.planets.matchedHosts);
    expect(withPlanets.length).toBeLessThanOrEqual(meta.planets.matchedHosts); // two host names can share one Gaia source
    expect(meta.planets.matchedHosts + meta.planets.unmatched.length).toBe(meta.planets.hosts);
    expect(withPlanets.reduce((n, e) => n + e.planets.length, 0) + meta.planets.unmatched.reduce((n, u) => n + u.planets, 0)).toBe(meta.planets.planets);
    for (const u of meta.planets.unmatched) { expect(u.host.length).toBeGreaterThan(1); expect(u.reason.length).toBeGreaterThan(5); }
    expect(full.starAt(0).planets.map((p) => p.name)).toContain('Proxima Cen b');
  });

  it('the index of a name points to its star', () => {
    names.entries.forEach((e, k) => { if (full.columns.nameIndex[e.i] !== k + 1) throw new Error(`${e.name}: wrong index`); });
    expect(full.columns.nameIndex.reduce((n, v) => n + (v ? 1 : 0), 0)).toBe(names.entries.length);
  });
});

describe('COS-01: the tool refuses', () => {
  it('a source whose sha256 differs, or that is missing', () => {
    fs.writeFileSync(path.join(tmp, 'a.csv'), 'x,y\n1,2\n');
    const good = { 'a.csv': { sha256: sha256('x,y\n1,2\n') } };
    expect(openSources(tmp, good).csv('a.csv')).toEqual([{ x: '1', y: '2' }]);
    expect(() => openSources(tmp, { 'a.csv': { sha256: '0'.repeat(64) } })).toThrow(/refused: a\.csv has sha256 .*nothing written/);
    expect(() => openSources(tmp, { 'b.csv': good['a.csv'] })).toThrow(/refused: b\.csv is missing/);
    const out = path.join(tmp, 'out-sha');
    expect(() => build({ sourceDir: tmp, outDir: out, recorded: { 'a.csv': { sha256: '0'.repeat(64) } } })).toThrow(/refused/);
    expect(fs.existsSync(out)).toBe(false);
  });

  it('to overwrite an existing file', () => {
    for (const name of OUTPUT_FILES) {
      const out = fs.mkdtempSync(path.join(tmp, 'out-')); fs.writeFileSync(path.join(out, name), 'mine');
      expect(() => build({ sourceDir: tmp, outDir: out })).toThrow(new RegExp(`refused: ${name.replace('.', '\\.')} already in`));
      expect(fs.readFileSync(path.join(out, name), 'utf8')).toBe('mine');
    }
  });

  it('a binary shorter than its schema', () => {
    expect(() => createCosmosData(meta, asset('stars-25pc.bin').subarray(1), names, 'stars-25pc')).toThrow(/bytes/);
  });

  it('reads quoted CSV cells, and leaves out of the bright list what DR4 has', () => {
    expect(parseCsv('a,b\n"x, ""y""",2\n')).toEqual([{ a: 'x, "y"', b: '2' }]);
    const row = (main_id, ra, dec, plx_value, otype = '*') => ({ main_id, ra, dec, plx_value, otype, plx_bibcode: 'x' });
    const { kept, leftOut } = brightMissing([row('* alf CMa', '101.287155', '-16.716116', '379.21'), row('* bet Xyz', '10', '10', '50'), row('* gam Xyz B', '20', '20', '50', 'BD'), row('HD 1', '30', '30', '50')],
      [{ id: '1', ra: 101.2864, dec: -16.7213, pmra: -546, pmdec: -1223, parallax: 380.7, gMag: 8.55 }, { id: '2', ra: 10, dec: 10, pmra: 0, pmdec: 0, parallax: 50, gMag: 4 }]);
    expect(kept.map((s) => s.mainId)).toEqual(['* alf CMa']); // Sirius B (G 8.55) is not Sirius A
    expect(leftOut).toEqual([{ name: '* bet Xyz', reason: 'DR4 has it: 2' }]);
  });
});

describe('COS-01: nothing visible', () => {
  it('no page and no other module imports the reader, and it holds no address, DOM or three.js', () => {
    const source = fs.readFileSync(path.join(ROOT, 'src/cosmos/cosmos-data.js'), 'utf8');
    expect(source).not.toMatch(/https?:|\bdocument\b|\bwindow\b|\bfetch\(/); expect(source.match(/^import .*$/gm)).toEqual(["import { colourChoice, temperatureDoubt } from './cosmos-colour.js';"]); // COS-V2-17b: only the pure colour rule
    const files = [...fs.readdirSync(ROOT).filter((f) => f.endsWith('.html') && f !== 'living-cosmos-v2.html'), /* COS-V2-15: the local v2 page names every module it loads in its head (modulepreload) */ ...fs.readdirSync(path.join(ROOT, 'src'), { recursive: true }).map((f) => path.join('src', f)).filter((f) => f.endsWith('.js') && !f.includes('cosmos'))];
    expect(files.filter((f) => fs.readFileSync(path.join(ROOT, f), 'utf8').includes('cosmos-data'))).toEqual([]);
  });
});
