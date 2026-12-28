// COS-V2-17b: no star has more light on its way than in the sky or in the diagram; beyond the ends of the colour table the colour of the end; one colour rule for both versions, and the stars of v1.
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AT_EYE_PC, lightOnWay, onTheWay } from '../src/cosmos-v2/engine/diagram.js';
import * as tiles from '../src/cosmos-v2/engine/tiles.js';
import { coloursOf } from '../src/cosmos-v2/engine/session.js';
import { temperatureOf } from '../src/cosmos-v2/app/star-bands.js';
import * as rule from '../src/cosmos/cosmos-colour.js';
import { createCosmosData, relationTeff, starColoursOf } from '../src/cosmos/cosmos-data.js';
import { starFacts } from '../src/cosmos/cosmos-star.js';
import { countDiagram } from '../src/cosmos/cosmos-hr.js';
import { createStarArrays, fillStarArrays } from '../src/cosmos/cosmos-scene.js';

const ROOT = path.resolve(import.meta.dirname, '..'); const asset = (f) => fs.readFileSync(path.join(ROOT, 'assets', 'cosmos', f)); const json = (f) => JSON.parse(asset(f));
const meta = json('cosmos-meta.json'); const names = json('cosmos-names.json'); const list = json('cosmos-star-colour.json'); const T = meta.temperature;

describe('COS-V2-17b the light on the way to the diagram', () => {
  it('is never more than the greater of the light in the sky and the equal one', () => {
    const equal = 3; for (const sky of [0, 1e-9, 0.1, 3, 50, 1e6]) for (const outside of [0, 1e-9, 2, 1e9]) for (let e = 0; e <= 1; e += 0.05) expect(lightOnWay(sky, equal, e, outside)).toBeLessThanOrEqual(Math.max(sky, equal) * (1 + 1e-9));
  });
  it('a star that the sky does not draw comes from nothing, evenly; every star arrives at the equal light', () => {
    expect([0, 0.25, 1].map((e) => lightOnWay(0, 4, e))).toEqual([0, 1, 4]); for (const s of [0, 1e-6, 1, 1e4]) expect(lightOnWay(s, 4, 1, 1e12)).toBeCloseTo(4, 9); expect(lightOnWay(100, 4, 0)).toBeCloseTo(100, 9);
  });
  it('a star at the camera (the Sun, from Earth) comes out at its place on the diagram', () => {
    const to = { x: 0.3, y: -0.2 }; const p = onTheWay([0, 0, 0], to, 1, 1.5, 2); expect(p.x).toBeCloseTo(to.x, 9); expect(p.y).toBeCloseTo(to.y, 9); expect(AT_EYE_PC).toBeLessThan(0.01);
    for (const e of [0.1, 0.5]) { const q = onTheWay([0, 0, 0], to, e, 1.5, 2); expect(q.x).toBeCloseTo(to.x, 9); expect(q.y).toBeCloseTo(to.y, 9); }
  });
});

describe('COS-V2-17b beyond the ends of the colour table', () => {
  const { colourOf, colourOfBV } = coloursOf(meta); const [blue, red] = T.relation.rangeBpRp;
  it('the colour of the end, grey only without a colour, in the sky and in the diagram alike', () => {
    expect(colourOf(6)).toEqual(colourOf(red)); expect(colourOf(-0.5)).toEqual(colourOf(blue)); expect(colourOf(red)).not.toEqual([...rule.NEUTRAL]); expect(colourOf(null)).toEqual([...rule.NEUTRAL]);
    expect(colourOfBV(-0.4)).toEqual(colourOfBV(-0.33)); expect(colourOfBV(null)).toEqual([...rule.NEUTRAL]); expect(colourOf(1)).toEqual(rule.starColour(relationTeff(T.relation.points, 1)));
    const table = tiles.starTables(colourOf).colourByte; const grey = rule.NEUTRAL.map((v) => Math.round(255 * v)); for (let b = 0; b < 255; b += 1) expect(table[b], `byte ${b}`).not.toEqual(grey); expect(table[255]).toEqual(grey);
  });
  it('the panel says beyond which end, and gives no temperature', () => {
    const relations = { bpRp: T.relation, bV: T.relationBV }; const of = (bpRp) => temperatureOf({ raw: { g: 18, bpRp }, dust: null, absG: 15, entry: null, bV: null, relations });
    expect(of(5.4)).toMatchObject({ kelvin: null, ordinary: null, beyond: 'redder' }); expect(of(5.4).why).toContain('ends at 5.1'); expect(of(-0.4)).toMatchObject({ kelvin: null, beyond: 'bluer' }); expect(of(-0.4).why).toContain('−0.12'); expect(of(1).beyond).toBeUndefined();
    expect(rule.beyondTable(T.relation.points, null)).toBeNull(); expect(rule.atTableEnd(T.relation.points, null)).toBeNull();
  });
});

describe('COS-V2-17b one colour rule, and the stars of v1', () => {
  const colours = starColoursOf(meta, list); const old = createCosmosData(meta, asset('stars-100pc.bin'), names); const now = createCosmosData(meta, asset('stars-100pc.bin'), names, 'stars-100pc', colours); const points = T.relation.points; const facts = (d, i) => starFacts(d.starAt(i), d.entryAt(i), i, points);
  it('v2 has no rule of its own: the very same functions', () => { for (const k of ['COLOUR_RULE', 'DOUBT', 'colourChoice', 'temperatureDoubt']) expect(tiles[k]).toBe(rule[k]); expect(list.rule).toEqual(JSON.parse(JSON.stringify(rule.COLOUR_RULE))); });
  it('304,173 stars, of which 312 change, and nothing else of any star', () => {
    expect(now.starCount()).toBe(304173); expect(colours.size).toBe(312); expect(list.counts).toEqual({ stars: 312, bright: 294, range: 16, none: 2 }); let changed = 0;
    for (let i = 0; i < now.starCount(); i += 1) { const has = colours.has(i); if (!has && i % 97) continue; const [a, b] = [old.starAt(i), now.starAt(i)]; if (!has) { expect(b).toEqual(a); continue; } changed += 1; for (const k of Object.keys(a)) if (!['colorTeff', 'colorLabel', 'teffConflict'].includes(k)) expect(b[k], `${i} ${k}`).toEqual(a[k]); expect(b.colorTeff).toBe(relationTeff(T.relationBV.points, b.bV)); expect(rule.colourChoice({ g: b.gMag, bpRp: b.bpRp, bV: b.bV }).from).toBe('bV'); }
    expect(changed).toBe(312);
  });
  it('the diagram of v1 is as it was', () => { const count = (d) => { const a = createStarArrays(d.starCount()); fillStarArrays(a, d, 0, a.count); return countDiagram(a, meta.sun.absG); }; expect(count(now)).toEqual(count(old)); });
  it('the panel names the B-V, why Gaia’s colour is not used, and where the temperature is uncertain', () => {
    const at = (d, name) => facts(d, d.byName(name)); const merak = at(now, 'Merak'); expect(at(old, 'Merak').temperature.value).toBe('6,950 K'); expect(merak.colour.index).toBe('B−V'); expect(merak.temperature.kelvin).toBeGreaterThan(9000); expect(merak.temperature.source).toContain('too bright'); expect(merak.warning).toBeNull();
    const alkaid = at(now, 'Alkaid'); expect(alkaid.temperature).toMatchObject({ value: 'uncertain', kelvin: null }); expect(alkaid.temperature.source).toContain('an ordinary star'); expect(at(now, 'Vega')).toEqual(at(old, 'Vega'));
  });
  it('the list is bound to its own file of stars: with another one it is refused', () => {
    expect(list.starsSha256).toBe(createHash('sha256').update(asset('stars-100pc.bin')).digest('hex')); const other = structuredClone(meta); other.binary.files['stars-100pc'].sha256 = '0'; expect(() => starColoursOf(other, list)).toThrow(/another set/); expect(() => starColoursOf(meta, meta)).toThrow(/format/);
    const near = createCosmosData(meta, asset('stars-25pc.bin'), names, 'stars-25pc', colours); for (const i of colours.keys()) if (i < near.starCount()) expect(near.starAt(i).colorTeff).toBe(now.starAt(i).colorTeff);
  });
});
