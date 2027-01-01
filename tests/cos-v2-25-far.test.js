// COS-V2-25: "How far" brings every star out to there and says what it costs; the update of the page after stage 1.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createLevelLoader } from '../src/cosmos-v2/engine/levels.js';
import { DATA_HOME, updateFiles } from '../tools/cosmos-v2/launch-files.mjs';
import { neededIs } from '../tools/cosmos-v2/launch-check.mjs';

const text = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

describe('COS-V2-25 the cubes of a depth', () => {
  const blocks = Array.from({ length: 8 }, (_, b) => ({ pack: 0, offset: b * 100, starsOffset: b * 100, lightBytes: 0, count: 2 })); const index = { blocks, packs: [{ file: 'p', bytes: 800 }] }; const wants = new Map(blocks.map((_, b) => [b, { stars: 2, light: false }]));
  const loader = (bad, asked = []) => createLevelLoader({ index, concurrency: 2, known: () => 'range', fetchWhole: null, onLight() {}, onRecords() {}, fetchRange: async (f, a, z) => { const b = a / 100; asked.push(b); await null; if (bad.has(b)) throw new Error(`no ${b}`); return new ArrayBuffer(z - a); } });
  it('one that fails does not stop the others; the failure is still thrown', async () => { const l = loader(new Set([1])); await expect(l.ensure(wants, { most: 12 })).rejects.toMatchObject({ message: 'no 1', blocks: [1], none: false }); expect(l.have.map((h) => h.stars)).toEqual([2, 0, 2, 2, 2, 2, 2, 2]); });
  it('many failures: the rest is given up', async () => { const asked = []; const l = loader(new Set([0, 1, 2, 3, 4, 5, 6, 7]), asked); await expect(l.ensure(wants, { most: 3 })).rejects.toThrow(); expect(asked.length).toBeLessThan(6); });
  it('another choice: nothing more is asked for, and nothing twice after it', async () => { const asked = []; const l = loader(new Set(), asked); let on = true; const p = l.ensure(wants, { most: 12, still: () => on }); on = false; await p; expect(asked).toEqual([0, 1]); await l.ensure(wants, { most: 12 }); expect(asked.slice().sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]); });
});

describe('COS-V2-25 the page says only what it shows', () => {
  const main = text('src/cosmos-v2/app/main.js');
  it('a depth is on only once its background and all its stars are here, both put on at once', () => { expect(main).toMatch(/function drawTiers\(on, made\) \{ tierOn = on\.slice\(\); wanted = null; holes = null; lv\.setTiers\(on\); applyBackground\(on, made\);/); expect(main).toMatch(/lv\.allFor\(on, views, MOST/); expect(main.match(/tierOn = /g)).toHaveLength(2); });
  it('the size in the menu and the download use the same views and the same number of stars', () => { expect(main).toMatch(/stillToBring\(\[view, i > tierOn\.lastIndexOf\(true\) \? goesTo\(t\.on\) : null\]\.filter\(Boolean\), t\.on, MOST\)/); expect(main).toMatch(/bring\(on, \[view, farther \? goesTo\(on\) : null\]\.filter\(Boolean\), still\)/); });
  it('a flight to a star of a deep depth switches on those before it too', () => { expect(main).toContain('tierOn[n] || n <= i'); });
});

describe('COS-V2-25 the update of the page', () => {
  const m = (o) => new Map(Object.entries(o).map(([k, v]) => [k, Buffer.from(v)])); const list = `${DATA_HOME}stars/files.json`; const online = m({ 'living-cosmos.html': 'p', 'src/a.js': 'a', 'src/gone.js': 'g', [list]: 'l' });
  it('only what changed, and the way back is what was there', () => { const u = updateFiles({ now: m({ 'living-cosmos.html': 'p', 'src/a.js': 'a2', 'src/n.js': 'n', [list]: 'l' }), online }); expect([...u.fresh.keys()]).toEqual(['src/a.js', 'src/n.js']); expect([...u.back].map(([k, v]) => [k, String(v)])).toEqual([['src/a.js', 'a']]); expect(u.added).toEqual(['src/n.js']); expect(u.unused).toEqual(['src/gone.js']); });
  it('stops when the data changed, or when nothing did', () => { expect(() => updateFiles({ now: m({ [list]: 'l2' }), online })).toThrow(/data changed/); expect(() => updateFiles({ now: online, online })).toThrow(/nothing changed/); });
  it('a package waits for the one before it', () => { const sha = createHash('sha256').update('x').digest('hex'); expect(neededIs({ sha256: sha }, 200, sha)).toBe('there'); expect(neededIs({ sha256: sha }, 200, 'old')).toMatch(/^NOT THERE YET/); expect(neededIs({ sha256: sha }, 404, sha)).toMatch(/^NOT THERE YET/); });
});
