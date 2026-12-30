// COS-V2-13: the sheets "About this depth": their figures are those of src/cosmos-v2/data/tier-facts.json, and that file is what
// tools/cosmos-v2/build-tier-facts.mjs computes from the data of the tiers (computed again here when the data are on this computer).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { sheetSections } from '../src/cosmos-v2/app/tier-sheet.js';
import { FACTS_FORMAT, factsHere, slab } from '../tools/cosmos-v2/build-tier-facts.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url)); const at = (p) => path.join(ROOT, p); const facts = JSON.parse(fs.readFileSync(at('src/cosmos-v2/data/tier-facts.json'), 'utf8'));
const words = (f, i) => sheetSections(f, i).map((s) => (s.list ?? s.parts.map((p) => p.strong ?? p)).join('')).join('\n');
describe('COS-V2-13 the figures of the tiers', () => {
  it('are dated, for the three tiers, with the times measured', () => { expect(facts.format).toBe(FACTS_FORMAT); expect(facts.builtAt).toMatch(/^20\d\d-\d\d-\d\dT/); expect(facts.tiers.map((t) => t.pc)).toEqual([100, 200, 300]); expect(facts.measured.where).toMatch(/desktop/); for (const t of facts.tiers) for (const k of ['stars', 'medianErrorPercent', 'softPercent', 'velocityPercent', 'medianDustMag', 'faintestAbsG', 'removed', 'falseLeft', 'notJudged', 'megabytes', 'openMegabytes', 'frameMs']) expect([k, Number.isFinite(t[k])]).toEqual([k, true]); });
  it.skipIf(!fs.existsSync(at('tmp/cos-v2-13/star-raw/star-raw.bin')) || !fs.existsSync(at('tmp/cos-v2-06/index.json')))('computed again from the data they are the same', () => {
    const { tiers, beyond, removedBeyond } = factsHere(); expect(beyond).toBe(facts.starsBeyondTheTiers); expect(removedBeyond).toBe(facts.removedBeyondTheTiers); expect(facts.tiers.map(({ openMegabytes, frameMs, ...t }) => t)).toEqual(tiers);
  }, 60_000);
  it('every number of a sheet comes from the file: other figures, other words', () => {
    const other = structuredClone(facts); other.builtAt = '2030-01-02T00:00:00Z'; Object.assign(other.tiers[1], { stars: 1234567, removed: 23456, falseLeft: 7890, notJudged: 34567, medianErrorPercent: 3.21, softPercent: 44, velocityPercent: 55, medianDustMag: 0.77, faintestAbsG: 12.5, megabytes: 66.6, openMegabytes: 88, frameMs: 99 });
    const w = words(other, 1); for (const s of ['1,234,567 stars', '23,456 stars were taken out', '7,900 false ones', '34,567 cannot be judged', '3.2 %', '44 %', '55 %', '0.77 mag', '12.5', '66.6 MB', '88 MB', '99 ms', '2030-01-02']) expect(w).toContain(s);
    for (let i = 0; i < 3; i += 1) { expect(words(facts, i)).toContain(facts.tiers[i].stars.toLocaleString('en-US')); expect(words(facts, i)).not.toMatch(/undefined|null|NaN/); } expect(sheetSections(facts, 2).map((s) => s.title)).toEqual(['What it adds', 'How good the data are', 'Doubtful distances', 'Risks', 'Cost', 'Sources']);
  });
  it('the volume of a slab of a sphere', () => { expect(slab(10, 50)).toBeCloseTo((4 / 3) * Math.PI * 1000, 6); expect(slab(100, 1)).toBeCloseTo(2 * Math.PI * 1e4, -1); });
});
