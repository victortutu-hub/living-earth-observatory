// COS-V2-20: the names written in full, one search for every way of writing them, and the magnitude of the brightest stars.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { GENITIVE, NAMES_FORMAT, SPLIT, askedKey, componentOf, createNameSearch, designationOf, properName, shownName, shownPlanet, theOne, titleOf } from '../src/cosmos-v2/app/names.js';
import { hasNames, namesData } from './helpers-cos-v2-names.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url)); const at = (p) => path.join(ROOT, p); const data = hasNames ? namesData() : null; const find = hasNames ? createNameSearch(data.stars) : null;
const INDEX = 'tmp/cos-v2-15/data/files.json'; const RAW = 'tmp/cos-v2-20/bright.json';

describe('COS-V2-20 the names in full', () => {
  it('letters, numbers and variables, one rule', () => {
    for (const [was, is] of [['mu. Her Aa', 'Mu Herculis A'], ['eps Eri', 'Epsilon Eridani'], ['alf02 Cen', 'Alpha² Centauri'], ['61 Cyg A', '61 Cygni A'], ['AD Leo', 'AD Leonis'], ['MU Leo', 'MU Leonis'], ['mu Leo', 'Mu Leonis'], ['Proxima Cen', 'Proxima Centauri'], ['eps Ind Ba', 'Epsilon Indi Ba']]) expect(shownName(was), was).toBe(is);
    for (const same of ['Vega', 'GJ 1061', "Barnard's Star", 'TRAPPIST-1', 'Epsilon Eridani', 'HD 10180']) expect(shownName(same)).toBe(same);
    expect(shownPlanet('eps Eri b')).toBe('Epsilon Eridani b'); expect(properName('Ran')).toBe('Epsilon Eridani'); expect(properName('Vega')).toBe('Vega'); expect(titleOf(null)).toBe(null); expect(Object.keys(GENITIVE)).toHaveLength(88);
  });
  it.skipIf(!hasNames)('no title and no other name is left in short', () => { const short = new RegExp(`^\\S+ (?:${Object.keys(GENITIVE).join('|')})(?: [A-D][a-d]?)?$`); expect(data.format).toBe(NAMES_FORMAT); expect(data.stars.length).toBeGreaterThan(5000); expect(data.stars.filter((s) => short.test(s.title) && s.title !== 'Proxima Cen').map((s) => s.title)).toEqual([]); });
  it.skipIf(!hasNames)('"Aa" is written A except where the data hold the two as two stars', () => {
    const parts = new Map(); for (const s of data.stars) for (const n of s.names) { const d = designationOf(n); if (!d || d.component?.length !== 2) continue; const k = `${d.letter} ${d.index} ${d.con} ${d.component[0]}`; if (!parts.has(k)) parts.set(k, new Map()); parts.get(k).set(d.component, s); }
    const two = [...parts].filter(([, m]) => new Set(m.values()).size > 1).map(([k]) => k); expect(two).toEqual(SPLIT.map((x) => { const d = designationOf(x); return `${d.letter} ${d.index} ${d.con} ${d.component}`; })); expect(componentOf(designationOf('eps Ind Ba'))).toBe('Ba'); expect(componentOf(designationOf('mu Her Aa'))).toBe('A');
  });
});

describe('COS-V2-20 the search', () => {
  it('every way of writing a letter is one text', () => { const k = askedKey('Alpha Centauri'); for (const t of ['Alpha Cen', 'α Cen', 'alf Cen', 'alp cen', 'ALPHA CENTAURI', 'α Centauri', 'alf. Cen']) expect(askedKey(t), t).toBe(k); for (const t of ['tau 06 Eridani', 'tau06 Eri', 'τ6 Eri', 'Tau 6 Eri']) expect(askedKey(t), t).toBe(askedKey('Tau⁶ Eridani')); });
  it.skipIf(!hasNames)('Alpha Centauri, Alpha Cen and α Cen: the three stars', () => { for (const t of ['Alpha Centauri', 'Alpha Cen', 'α Cen']) expect(find(t).slice(0, 3).map((x) => x.title), t).toEqual(['Rigil Kentaurus', 'Toliman', 'Proxima Centauri']); expect(theOne(find, 'α Cen').title).toBe('Rigil Kentaurus'); expect(theOne(find, 'no such star')).toBe(null); });
  it.skipIf(!hasNames)('and the same for every star with a letter, by the rule: the sign, the short form and the word find it', () => {
    const SIGN = { Alpha: 'α', Beta: 'β', Gamma: 'γ', Delta: 'δ', Epsilon: 'ε', Zeta: 'ζ', Eta: 'η', Theta: 'θ', Iota: 'ι', Kappa: 'κ', Lambda: 'λ', Mu: 'μ', Nu: 'ν', Xi: 'ξ', Omicron: 'ο', Pi: 'π', Rho: 'ρ', Sigma: 'σ', Tau: 'τ', Upsilon: 'υ', Phi: 'φ', Chi: 'χ', Psi: 'ψ', Omega: 'ω' };
    const greek = data.stars.flatMap((s) => s.names.map((n) => [s, designationOf(n)])).filter(([, d]) => d?.kind === 'Bayer' && SIGN[d.letter]); expect(greek.length).toBeGreaterThan(1000); const cache = new Map(); const ask = (t) => { if (!cache.has(t)) cache.set(t, new Set(find(t, 60).map((x) => x.row))); return cache.get(t); }; const lost = [];
    greek.forEach(([s, d], i) => { if (i % 4) return; /* every fourth, over all the letters and constellations */ for (const t of [`${d.letter} ${GENITIVE[d.con]}`, `${d.letter} ${d.con}`, `${SIGN[d.letter]} ${d.con}`]) if (!ask(t).has(s)) lost.push(`${t}: ${s.title}`); }); expect(lost).toEqual([]);
  }, 60000);
});

describe('COS-V2-20 the brightest stars', () => {
  it.skipIf(!fs.existsSync(at(RAW)))('every star under G 2 has the magnitude of its source; Canopus was half a magnitude off', () => {
    const b = JSON.parse(fs.readFileSync(at(RAW), 'utf8')); const under = b.stars.filter((s) => s.g < 2); expect(under.length).toBeGreaterThan(40); expect(b.stars.length).toBe(50); for (const s of b.stars) expect(Math.abs(s.after), `HIP ${s.hip}`).toBeLessThan(1e-4); expect(b.most.before).toBeCloseTo(0.525, 2); const canopus = b.stars.find((s) => Math.abs(s.g + 0.6413) < 1e-3); expect(canopus.before).toBeCloseTo(0.525, 2);
  });
  it.skipIf(!fs.existsSync(at(INDEX)) || !fs.existsSync(at(RAW)))('and the index the page reads has them', () => { const f = JSON.parse(fs.readFileSync(at(INDEX), 'utf8')).files['index.json'].file; const index = JSON.parse(zlib.gunzipSync(fs.readFileSync(at(`tmp/cos-v2-15/data/${f}`)))); const b = JSON.parse(fs.readFileSync(at(RAW), 'utf8')); expect(index.absG).toHaveLength(b.stars.length); index.absG.forEach(([block, i, m], n) => { const s = b.stars[n]; expect([block, i]).toEqual([s.block, s.index]); expect(m + 5 * Math.log10(s.distPc / 10)).toBeCloseTo(s.g, 4); }); });
});
