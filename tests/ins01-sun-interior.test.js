// INS-01: interior of the Sun, data only. src/sun/data/sun-interior.json is built by tools/build-sun-interior.mjs from
// the GONG file of Model S (Christensen-Dalsgaard et al. 1996) and from the mean of the HMI 2D RLS 72-day rotation
// inversions (hmi.V_sht_2drls); src/sun/sun-interior-model.js reads it (pure, no DOM, no three.js, imported by no page).
// The raw sources stay in tmp/ins01 (not in git): these tests need only the JSON, plus a fake file for the refusal.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createSunInteriorModel } from '../src/sun/sun-interior-model.js';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const JSON_PATH = path.join(ROOT, 'src', 'sun', 'data', 'sun-interior.json');
const raw = fs.readFileSync(JSON_PATH);
const data = JSON.parse(raw.toString('utf8'));
const model = createSunInteriorModel(data);
const points = data.profile.points;
const col = (i) => points.map((p) => p[i]);

describe('INS-01 source and provenance', () => {
  it('Model S source is complete: URL, sha256, citation, licence as found', () => {
    const s = data.source.modelS;
    expect(s.url).toMatch(/^https:\/\/users-phys\.au\.dk\/jcd\/solar_models\/fgong\.l5bi\.d\.15$/);
    expect(s.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(s.citation).toMatch(/Christensen-Dalsgaard.*1996.*Science 272, 1286/);
    expect(typeof s.license).toBe('string');
    expect(s.license.length).toBeGreaterThan(0);
    expect(s.license).toBe('not stated');
  });

  it('rotation source names the JSOC series, the sets and the HMI citation', () => {
    const r = data.rotation.source;
    expect(r.series).toBe('hmi.V_sht_2drls');
    expect(r.sets).toBeGreaterThan(50);
    expect(r.rotFilesSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(r.citation).toMatch(/Larson.*Schou.*2018.*Solar Physics 293, 29/);
    expect(data.rotation.units).toBe('nHz');
    expect(data.rotation.validity.rule).toMatch(/not resolved/);
  });

  it('the pure module carries no URL, no DOM and no three.js', () => {
    const src = fs.readFileSync(path.join(ROOT, 'src', 'sun', 'sun-interior-model.js'), 'utf8');
    expect(src).not.toMatch(/https?:\/\//);
    expect(src).not.toMatch(/\bdocument\.|\bwindow\.|\bfetch\(|\bimport\s*\(/);
    expect(src).not.toMatch(/^import /m);
  });

  it('no page imports the interior model or its data (INS-02: only the interior modules, loaded at the click)', () => {
    // The Sun modules and the pages (the only places that could load it). INS-02: the interior controller and scene use
    // it, and sun-app.js reaches them only by a dynamic import behind ?interior=1 (tests/ins02-sun-interior-scene.test.js).
    const hits = [];
    const sunDir = path.join(ROOT, 'src', 'sun');
    const interior = new Set(['sun-interior-model.js', 'sun-interior-controller.js', 'sun-interior-scene.js', 'sun-interior-observed.js', 'sun-interior-projection.js',
      // INS-04: the colour scales, the panel's facts, the panel and the 2D diagram (loaded by the controller only)
      'sun-interior-colour.js', 'sun-interior-facts.js', 'sun-interior-panel.js', 'sun-interior-diagram.js',
      'sun-interior-rotation.js', // INS-05: the rotation scale and meridians
      'sun-interior-textures.js', 'sun-interior-overlays.js', 'sun-interior-direction.js']); // INS-06: the textures and the directed entry
    for (const f of fs.readdirSync(sunDir)) {
      if (!/\.js$/.test(f) || interior.has(f)) continue;
      const src = fs.readFileSync(path.join(sunDir, f), 'utf8');
      const uses = src.match(/sun-interior[\w-]*/g) || [];
      if (f === 'sun-app.js' ? uses.some((u) => u !== 'sun-interior-controller') || /^import[^;]*sun-interior/m.test(src) : uses.length) hits.push(f);
    }
    for (const f of fs.readdirSync(ROOT)) {
      if (f.endsWith('.html') && /sun-interior/.test(fs.readFileSync(path.join(ROOT, f), 'utf8'))) hits.push(f);
    }
    expect(hits).toEqual([]);
  });
});

describe('INS-01 Model S profile', () => {
  it('T and rho fall monotonically from the centre to the surface; P too', () => {
    for (const i of [1, 2, 3]) {
      const c = col(i);
      for (let k = 1; k < c.length; k += 1) expect(c[k]).toBeLessThan(c[k - 1]);
    }
    expect(col(0)[0]).toBe(0);
    expect(col(0).at(-1)).toBe(1);
  });

  it('L(r) rises monotonically to ~1 and then stays within 1 +- 1e-4 (the small excess is the model\'s own)', () => {
    const c = col(4);
    const iMax = c.indexOf(Math.max(...c));
    for (let k = 1; k <= iMax; k += 1) expect(c[k]).toBeGreaterThanOrEqual(c[k - 1]);
    for (let k = iMax; k < c.length; k += 1) expect(Math.abs(c[k] - 1)).toBeLessThanOrEqual(1e-4);
    expect(c[0]).toBe(0);
    expect(c.at(-1)).toBeCloseTo(1, 6);
    const m = col(5);
    for (let k = 1; k < m.length; k += 1) expect(m[k]).toBeGreaterThanOrEqual(m[k - 1]);
  });

  it('central T and rho are the values of the file (control values written by the tool)', () => {
    const { centralT_K: T, centralRho_g_cm3: rho } = data.control;
    expect(T).toBeGreaterThan(1.5e7);
    expect(T).toBeLessThan(1.6e7);
    expect(rho).toBeGreaterThan(140);
    expect(rho).toBeLessThan(170);
    expect(Math.abs(points[0][1] / T - 1)).toBeLessThan(1e-4);
    expect(Math.abs(points[0][2] / rho - 1)).toBeLessThan(1e-4);
    const c = model.profileAt(0);
    expect(Math.abs(c.T / T - 1)).toBeLessThan(1e-4);
    expect(Math.abs(c.rho / rho - 1)).toBeLessThan(1e-4);
  });

  it('about 200 points, denser near 0.7 R and near the surface', () => {
    const r = col(0);
    expect(r.length).toBeGreaterThanOrEqual(150);
    expect(r.length).toBeLessThanOrEqual(250);
    const count = (a, b) => r.filter((x) => x >= a && x < b).length;
    expect(count(0.66, 0.76)).toBeGreaterThan(count(0.2, 0.3) * 2);
    expect(count(0.99, 1.0001)).toBeGreaterThan(count(0.5, 0.51) * 10);
  });

  it('profileAt interpolates between the points and refuses outside 0..1', () => {
    const a = model.profileAt(0.5);
    const b = model.profileAt(0.9);
    expect(a.T).toBeGreaterThan(b.T);
    expect(a.rho).toBeGreaterThan(b.rho);
    expect(a.P).toBeGreaterThan(b.P);
    expect(model.profileAt(-0.1)).toBeNull();
    expect(model.profileAt(1.5)).toBeNull();
  });
});

describe('INS-01 layers', () => {
  const L = data.layers;
  it('0 < core < 0.693 < 0.713 < 1, measured CZ base = 0.713, model value kept apart', () => {
    expect(L.core.r).toBeGreaterThan(0);
    expect(L.core.r).toBeLessThan(L.tachocline.r);
    expect(L.tachocline.r).toBe(0.693);
    expect(L.tachocline.uncertainty).toBe(0.003);
    expect(L.convectionZoneBase.r).toBe(0.713);
    expect(L.convectionZoneBase.uncertainty).toBe(0.003);
    expect(L.tachocline.r).toBeLessThan(L.convectionZoneBase.r);
    expect(L.convectionZoneBase.r).toBeLessThan(1);
    expect(L.convectionZoneBase.method).toMatch(/measured/);
    expect(L.tachocline.method).toMatch(/measured/);
    expect(L.convectionZoneBase.model.r).toBeGreaterThan(0.70);
    expect(L.convectionZoneBase.model.r).toBeLessThan(0.72);
    expect(L.core.r).toBeGreaterThan(0.2);
    expect(L.core.r).toBeLessThan(0.3);
    expect(L.photosphere.Teff).toBe(5772);
  });

  it('layerAt: 1-4 inside, 5 from r = 1', () => {
    expect(model.layerAt(0)).toBe(1);
    expect(model.layerAt(L.core.r - 1e-6)).toBe(1);
    expect(model.layerAt(0.5)).toBe(2);
    expect(model.layerAt(0.70)).toBe(3);
    expect(model.layerAt(0.713)).toBe(4);
    expect(model.layerAt(0.99)).toBe(4);
    expect(model.layerAt(1)).toBe(5);
    expect(model.layerAt(3)).toBe(5);
    expect(model.layerAt(-1)).toBeNull();
  });

  it('layers(): shells 1-9 with radius, temperature, provenance and source', () => {
    const s = model.layers();
    expect(s.map((x) => x.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    for (const x of s) {
      expect(typeof x.rInner).toBe('number');
      expect(x.rOuter).toBeGreaterThanOrEqual(x.rInner);
      expect(['COMPUTED', 'OBSERVED']).toContain(x.provenance);
      expect(x.source.length).toBeGreaterThan(5);
    }
    expect(s.slice(0, 4).every((x) => x.provenance === 'COMPUTED')).toBe(true);
    expect(s.slice(4).every((x) => x.provenance === 'OBSERVED')).toBe(true);
    expect(s[0].temperatureK).toBe(data.control.centralT_K);
    expect(s[4].temperatureK).toBe(5772);
    expect(s[4].source).toMatch(/HMI/);
    expect(s[5].source).toMatch(/AIA 304/);
    expect(s[6].source).toMatch(/AIA 171/);
    expect(s[7].source).toMatch(/AIA 193.*131/);
    expect(s[8].source).toMatch(/LASCO C2/);
  });
});

describe('INS-01 HMI rotation', () => {
  it('grid 0.5..1.0 step 0.01 x 0..90 step 5, in nHz', () => {
    const g = data.rotation.grid;
    expect(g.r.length).toBe(51);
    expect(g.r[0]).toBe(0.5);
    expect(g.r.at(-1)).toBe(1);
    expect(g.latDeg).toEqual(Array.from({ length: 19 }, (_, i) => i * 5));
    expect(data.rotation.omega.length).toBe(51);
    expect(data.rotation.omega.every((row) => row.length === 19)).toBe(true);
  });

  it('at r = 0.95 the equator rotates faster than latitude 60', () => {
    const eq = model.rotationAt(0.95, 0);
    const l60 = model.rotationAt(0.95, 60);
    expect(eq.valid).toBe(true);
    expect(l60.valid).toBe(true);
    expect(eq.omegaNhz).toBeGreaterThan(l60.omegaNhz + 50);
    expect(eq.omegaNhz).toBeGreaterThan(440);
    expect(eq.omegaNhz).toBeLessThan(480);
    expect(model.rotationAt(0.95, -60).omegaNhz).toBe(l60.omegaNhz);
  });

  it('below the valid zone and near the pole: valid = false, no value', () => {
    for (const [r, lat] of [[0.3, 0], [0.49, 30], [0.8, 85], [0.8, 90], [1.2, 0]]) {
      const v = model.rotationAt(r, lat);
      expect(v.valid).toBe(false);
      expect(v.omegaNhz).toBeNull();
    }
    expect(model.rotationAt(0.5, 0).valid).toBe(true);
    expect(model.rotationAt(0.8, 75).valid).toBe(true);
  });

  it('the mask follows the rule written in the JSON', () => {
    const { r, latDeg } = data.rotation.grid;
    const v = data.rotation.validity;
    r.forEach((x, i) => latDeg.forEach((lat, j) => {
      const expected = x >= v.minR && lat <= v.maxLatDeg && data.rotation.errSingleSetNhz[i][j] <= v.maxErrNhz;
      expect(Boolean(data.rotation.valid[i][j])).toBe(expected);
    }));
  });
});

describe('INS-01 size and tool', () => {
  it('the JSON is at most 50 KB gzip', () => {
    expect(zlib.gzipSync(raw, { level: 9 }).length).toBeLessThanOrEqual(50 * 1024);
  });

  it('the tool refuses to write when the source sha256 differs (fake file)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ins01-'));
    try {
      const fake = path.join(dir, 'fgong.l5bi.d.15');
      const out = path.join(dir, 'out.json');
      fs.writeFileSync(fake, 'not the Model S file\n');
      const res = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'build-sun-interior.mjs'), '--model', fake, '--out', out], { encoding: 'utf8' });
      expect(res.status).not.toBe(0);
      expect(`${res.stdout}${res.stderr}`).toMatch(/refused/);
      expect(fs.existsSync(out)).toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
