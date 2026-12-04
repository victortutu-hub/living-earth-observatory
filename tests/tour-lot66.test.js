// LOT 66: the tour's own source registry (dev/ only) and the Moon patch built from PDS data.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PROVENANCE_TYPES, SOURCE_DEFINITIONS } from '../src/config/source-registry.js';
import { DEV_SOURCES, sourceProblem, tourSource } from '../dev/tour/dev-sources.js';
import { validateScenario } from '../dev/tour/scenario.js';
import { BBOX, decodeRelief, encodeRelief, resampleRow, SOURCES, sourceWindow } from '../dev/tour/tools/build-moon-patch.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => fs.readFileSync(path.join(ROOT, p));

describe('LOT 66: the dev source registry', () => {
  it('complete entries, no id shared with production, forbidden to the production modules', () => {
    for (const [id, s] of Object.entries(DEV_SOURCES)) {
      expect(SOURCE_DEFINITIONS[id]).toBeUndefined();
      expect(PROVENANCE_TYPES).toContain(s.provenance);
      for (const k of ['title', 'provenanceNote', 'endpoint', 'product', 'license', 'credit', 'citation']) expect(s[k]).toBeTruthy();
      const modules = s.modules || ['moon']; // LOT 71 (intentional): the Everest routes (ODbL), only in living-himalaya
      expect(s.license).toMatch(id === 'everestRoutesOsm' ? /Open Database License \(ODbL\)/ : /Public domain/);
      for (const m of modules) expect(sourceProblem(id, m, [])).toBe(null);
      for (const m of ['moon', 'living-earth', 'living-himalaya', 'living-protein'].filter((x) => !modules.includes(x))) expect(sourceProblem(id, m, [])).toMatch(/not declared/);
    }
  });

  it('production sources keep their rule; unknown ids (and prototype names) are refused', () => {
    expect(sourceProblem('gibs', 'living-earth', ['gibs'])).toBe(null);
    expect(sourceProblem('gibs', 'living-earth', [])).toMatch(/not declared/);
    expect(sourceProblem('gibs', 'moon', ['gibs'])).toMatch(/not declared/);
    for (const id of ['nasaMagic', 'toString', '__proto__']) { expect(tourSource(id)).toBe(null); expect(sourceProblem(id, 'moon', [id])).toMatch(/not in the source registry/); }
    const s = JSON.parse(read('dev/tour/scenario.json').toString());
    expect(validateScenario(s)).toEqual([]);
    s.beats.find((b) => b.module === 'living-earth').sources = ['moonWacEmp643']; // LOT 67 (intentional): beat 0 is the Moon
    expect(validateScenario(s).join()).toMatch(/moonWacEmp643 is not declared by living-earth/);
  });

  it('the site does not see it: no reference from src/ or the pages', () => {
    const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
    const files = [...walk('src').filter((f) => /\.(js|css)$/.test(f)), 'index.html', 'earth-eonet-relief.html', 'living-protein.html', 'living-himalaya.html', 'sw.js'];
    for (const f of files) expect(read(f).toString(), f).not.toMatch(/dev-sources|moonWacEmp643|moonSldem2015|schickard/i);
  });
});

describe('LOT 66: the patch stays in dev/', () => {
  it('not in the root assets/ (assets/moon is deployed), not named by sw.js or index.html', () => {
    for (const d of ['assets', 'assets/moon']) expect(fs.readdirSync(path.join(ROOT, d)).filter((f) => /schickard|^manifest/i.test(f))).toEqual([]);
    for (const f of ['sw.js', 'index.html']) expect(read(f).toString()).not.toMatch(/dev\/tour|schickard/i);
  });
});

describe('LOT 66: the patch builder', () => {
  it('the patch lies on the pixel edges, inside both source tiles', () => {
    for (const s of Object.values(SOURCES)) {
      const w = sourceWindow(s);
      expect(w.r0).toBeGreaterThanOrEqual(0); expect(w.r1).toBeLessThanOrEqual(s.lines);
      expect(w.c0).toBeGreaterThanOrEqual(0); expect(w.c1).toBeLessThanOrEqual(s.samples);
      expect((w.r1 - w.r0) / s.ppd).toBeCloseTo(BBOX.north - BBOX.south, 9);
      expect(s.headerBytes + s.lines * s.samples * 4).toBe(s.bytes);
    }
  });

  it('area average: keeps the mean, skips null samples', () => {
    const out = new Float64Array(2);
    resampleRow([1, 2, 3, 4], 0, 4, 2, out, 0); expect([...out]).toEqual([1.5, 3.5]);
    resampleRow([1, NaN, 3, 4], 0, 4, 2, out, 0); expect([...out]).toEqual([1, 3.5]);
    resampleRow([0, 10, 20, 30], 0.5, 3, 2, out, 0); expect(out[0]).toBeCloseTo((0.5 * 0 + 10) / 1.5, 9);
  });

  it('the relief coding is lossless (wrap-around included)', () => {
    let seed = 5; const q = Uint16Array.from({ length: 35 * 21 }, () => { seed = (seed * 16807) % 2147483647; return seed & 0xffff; });
    expect(decodeRelief(zlib.inflateSync(encodeRelief(q, 35, 21)), 35, 21)).toEqual(q);
  });

  it('the assets match the manifest', () => {
    const m = JSON.parse(read('dev/tour/assets/moon/manifest.json').toString());
    expect(m.bbox).toEqual(BBOX);
    let total = 0;
    for (const l of Object.values(m.layers)) {
      const b = read(`dev/tour/assets/moon/${l.file}`);
      total += b.length;
      expect(b.length).toBe(l.bytes);
      expect(crypto.createHash('sha256').update(b).digest('hex')).toBe(l.sha256);
      expect(DEV_SOURCES[l.sourceId].product).toContain(l.product);
      for (const k of ['credit', 'citation', 'license']) { expect(l[k]).toBe(DEV_SOURCES[l.sourceId][k]); }
      for (const k of ['credit']) expect(read('dev/tour/README.md').toString()).toContain(l[k]);
    }
    expect(total).toBeLessThan(8e6);
    const r = m.layers.relief; const q = decodeRelief(zlib.inflateSync(read(`dev/tour/assets/moon/${r.file}`)), r.width, r.height);
    let min = Infinity; let max = -Infinity; for (const v of q) { if (v < min) min = v; if (v > max) max = v; }
    expect(Math.abs(r.encoding.offsetM + min * r.encoding.quantumM - r.rangeM[0])).toBeLessThanOrEqual(r.encoding.quantumM);
    expect(Math.abs(r.encoding.offsetM + max * r.encoding.quantumM - r.rangeM[1])).toBeLessThanOrEqual(r.encoding.quantumM);
  });
});
