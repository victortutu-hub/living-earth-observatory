// COS-V2-16b: the figure stands out and the disagreements show: one dimming for all 88, said as it is applied; lines that end inside the picture; the two
// catalogues shown only where they disagree; other published distances only from papers that were read. The pictures themselves: run-constellations.mjs --part dim.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { DIM_FACTOR, disagreeing, exitOf, factorWords, figureOf, figureWords, middleOnScreen, onScreen } from '../src/cosmos-v2/app/constellations.js';
import { OTHER_DISTANCES, awayInput, comparedOf, otherDistanceLines } from '../src/cosmos-v2/app/away-star.js';
import { DISAGREE, starModel } from '../src/cosmos-v2/app/star-bands.js';
import { ORIGIN } from '../src/cosmos-v2/engine/star-raw.js';
import { CHUNK, fillTable } from '../src/cosmos-v2/engine/star-groups.js';

const at = (p) => path.join(fileURLToPath(new URL('../', import.meta.url)), p); const text = (p) => fs.readFileSync(at(p), 'utf8');
const M = [[-0.0548755604162154, -0.873437090234885, -0.4838350155487132], [0.4941094278755837, -0.4448296299600112, 0.7469822444972189], [-0.8676661490190047, -0.1980763734312015, 0.4559837761750669]];
const star = (name, ra, dec, plx, e, more = {}) => ({ hr: 1, hip: 1, name, iau: 1, also: [], k: null, p: [], ra, dec, plx, e, src: 0, g: 2, how: 'reconstructed', bpRp: null, bV: 0.5, v: 2, rv: null, gaia: null, other: null, pair: 0, ...more });
const DATA = { reconstructedRms: 0.15, sources: ['Hipparcos (van Leeuwen 2007)', 'Gaia DR4 gaia_source'], stars: [star('Betelgeuse', 88.793, 7.407, 6.55, 0.83, { hip: 27989 }), star('Saiph', 86.939, -9.67, 3.69, 0.2, { other: [5.04, 0.22, 4.5], src: 1 }), star('Rigel', 78.634, -8.202, 3.78, 0.34, { hip: 24436 }), star('Mintaka', 83.0, -0.3, 4.71, 0.58, { other: [2.1, 0.2, 4.3] })], constellations: [{ abbr: 'Ori', name: 'Orion', english: 'Hunter', lines: [[0, 1, 2, 3]] }] };
const COMMON = { rawMeta: { origins: ORIGIN, v1: { kinds: ['x'], moved: [], sky: [], teffSources: ['none'], encounters: [], escape: null } }, relations: { bpRp: null, bV: { points: [[-0.3, 30000], [2, 3000]] }, citation: 'Mamajek' }, sun: { absG: 4.67 }, today: new Date('2026-12-28'), matrix: M, encounters: [], escape: null };
const bandOf = (i, data = DATA) => { const m = starModel(awayInput(data, i, COMMON)); const b = m.bands.find((x) => x.id === 'distance'); return { m, b, words: b.lines.map((l) => (l.strong ?? '') + l.text).join('\n') }; };

describe('the dimming of the other stars', () => {
  it('has one factor for every constellation and says the value the image is drawn with', () => {
    expect(Number.isInteger(DIM_FACTOR) && DIM_FACTOR > 1).toBe(true); expect(factorWords(1 / DIM_FACTOR)).toBe(String(DIM_FACTOR)); expect(factorWords(1 / 3.42)).toBe('3.4');
    const mode = text('src/cosmos-v2/app/constellation-mode.js'); expect(mode).toContain("const { figureKeep: keep } = app.r; dimText.textContent = keep < 1 ? `Other stars dimmed ×${factorWords(keep)}`"); expect(mode.match(/DIM_FACTOR/g)).toHaveLength(2); // the import and the one use: nothing per constellation
  });
  it('is measured before it is applied: the exposure cannot take it back', () => {
    const hdr = text('src/cosmos-v2/engine/hdr.js'); const meter = hdr.slice(hdr.indexOf('const meterQ'), hdr.indexOf('// 4 x 4 places')); expect(meter).toContain('target.texture'); expect(meter).not.toMatch(/uKeep|focus/);
  });
  it('off, uses the passes that were there before', () => { const hdr = text('src/cosmos-v2/engine/hdr.js'); expect(hdr).toContain('const dimmed = () => focus !== null && uKeep.value < 1'); expect(hdr).toContain('(f?.present ?? presentQ).render(renderer)'); });
});

describe('the lines of a figure', () => {
  const screen = { width: 1000, height: 600 };
  it('end inside the picture when the star is outside it', () => { const e = exitOf([500, 300, 3000, 300], screen); expect(e.x).toBeGreaterThan(980); expect(e.x).toBeLessThanOrEqual(986); expect([e.y, e.dx, e.dy]).toEqual([300, 1, 0]); });
  it('end before a control, also when they start under the mark of the Sun', () => {
    const box = { x: 0, y: 250, w: 200, h: 100 }; const e = exitOf([500, 300, -900, 300], { ...screen, obstacles: [box] }); expect(e.x).toBeGreaterThan(207); expect(e.x).toBeLessThan(212);
    const sun = { x: 480, y: 280, w: 60, h: 42 }; expect(exitOf([500, 300, -900, 300], { ...screen, obstacles: [box, sun] }).x).toBeCloseTo(e.x, 0); expect(exitOf([500, 300, 500, 300.5], screen)).toBeNull();
  });
  it('stop looking at the edge of the screen, however far the star is', () => { const t0 = performance.now(); expect(exitOf([500, 300, 4e12, 300], { ...screen, obstacles: [{ x: 0, y: 0, w: 1000, h: 600 }] })).toBeNull(); expect(exitOf([500, 300, 4e12, 300], screen).x).toBeGreaterThan(980); expect(performance.now() - t0).toBeLessThan(100); });
  it('have a middle on the screen when both stars are outside it', () => { expect(middleOnScreen([-500, 300, 1500, 300], 1000, 600)).toEqual({ x: 500, y: 300 }); expect(middleOnScreen([-500, -10, 1500, -10], 1000, 600)).toBeNull(); expect(onScreen({ x: 1, y: 1 }, 10, 10)).toBe(true); expect(onScreen(null, 10, 10)).toBe(false); });
});

describe('the two catalogues', () => {
  it('are both shown, with their errors, where they disagree, and no common interval is made up', () => {
    const { b, words } = bandOf(1); expect(words).toContain('3.69 ± 0.2 mas (Gaia DR4 gaia_source) and 5.04 ± 0.22 mas (Hipparcos (van Leeuwen 2007)), 4.5 times their errors apart.'); expect(words).toContain('The two catalogues disagree; the real uncertainty is larger than the interval drawn.');
    expect(b.interval.dist16).toBeCloseTo(1000 / 3.89, 6); expect(b.interval.dist84).toBeCloseTo(1000 / 3.49, 6); const how = b.lines[0].how; expect(how.find((h) => h.id === 'interval').assumptions.at(-1)).toContain('5.04 ± 0.22 mas, 4.5 times'); expect(how.find((h) => h.id === 'interval').assumptions.at(-1)).toContain(DISAGREE); expect(how.find((h) => h.id === 'distance').assumptions.join()).not.toContain('disagree');
    expect(bandOf(3).words).toContain('4.71 ± 0.58 mas (Hipparcos (van Leeuwen 2007)) and 2.1 ± 0.2 mas (Gaia DR4 gaia_source)');
  });
  it('are not mentioned for a star where they agree', () => { for (const i of [0, 2]) { const { b, words } = bandOf(i); expect(words).not.toMatch(/disagree|Two measured/); expect(JSON.stringify(b.lines[0].how)).not.toContain('disagree'); expect(comparedOf(DATA, i)).toBeNull(); } expect(comparedOf(DATA, -1)).toBeNull(); });
  it('a comparison that could not be read is said, not left out', () => { const m = starModel({ ...awayInput(DATA, 0, COMMON), compared: { failed: 'no answer' } }); expect(m.bands[1].lines.map((l) => l.text).join()).toContain('could not be read (no answer)'); });
  it('are counted on the card of the constellation', () => {
    const f = figureOf(DATA, DATA.constellations[0], M); expect(disagreeing(f).map((s) => s.name)).toEqual(['Saiph', 'Mintaka']); const w = figureWords(f, DATA).filter((x) => /disagree/.test(x.text)); expect(w).toHaveLength(1); expect(w[0].text).toMatch(/^At 2 of the 4 stars Gaia and Hipparcos disagree/); expect(w[0].main).toBe(true);
    const calm = { ...DATA, stars: DATA.stars.map((s) => ({ ...s, other: null })) }; expect(figureWords(figureOf(calm, calm.constellations[0], M), calm).some((x) => /disagree/.test(x.text))).toBe(false);
  });
  const file = at('tmp/cos-v2-16/data/files.json');
  it.skipIf(!fs.existsSync(file))('in the real data: 172 stars, each more than 3 times the errors apart; the six constellations', () => {
    const d = JSON.parse(gunzipSync(fs.readFileSync(path.join(path.dirname(file), JSON.parse(fs.readFileSync(file, 'utf8')).files['constellations.json'].file))).toString()); const two = d.stars.filter((s) => s.other); expect(two).toHaveLength(172);
    for (const s of two) { const n = Math.abs(s.plx - s.other[0]) / Math.hypot(s.e, s.other[1]); expect(n).toBeGreaterThan(3); expect(Math.abs(n - s.other[2])).toBeLessThan(0.15 * n + 0.1); }
    const count = (a) => disagreeing(figureOf(d, d.constellations.find((c) => c.abbr === a), M)).length; expect(['Ori', 'UMa', 'Cas', 'Cyg', 'Sco', 'Cru'].map(count)).toEqual([4, 4, 1, 2, 3, 0]);
    expect(Math.max(...d.stars.map((s) => s.g ?? 0))).toBeLessThan(6.7); // star-source.js COMPARED_G
    for (const [hip, name] of [[27989, 'Betelgeuse'], [11767, 'Polaris'], [102098, 'Deneb']]) expect(d.stars.find((s) => s.hip === hip).name).toBe(name);
    for (const c of d.constellations) { const f = figureOf(d, c, M); expect(f.stars.flatMap((s) => s.star.p ?? []).length).toBeLessThanOrEqual(64); expect(f.stars.length).toBeLessThanOrEqual(64); } // lod.js FIGURE_MOST
  });
});

describe('other published distances', () => {
  it('are listed for the stars with a paper that was read, with a link, and change nothing drawn', () => {
    const { b, words } = bandOf(0); expect(words).toContain('Other published distances. The picture does not use them.'); expect(words).toContain('Harper et al. 2017: 222 pc (188–270 pc)'); expect(words).toContain('Joyce et al. 2020: 168 pc (153–195 pc)');
    expect(b.lines.filter((l) => l.link).map((l) => l.link.url)).toEqual(['https://arxiv.org/abs/1706.06020', 'https://arxiv.org/abs/2006.09837']); expect(b.interval.dist50).toBeCloseTo(1000 / 6.55, 9); expect(bandOf(2).words).not.toContain('Other published'); expect(otherDistanceLines(1)).toEqual([]);
    expect(Object.keys(OTHER_DISTANCES).map(Number).sort((x, y) => x - y)).toEqual([11767, 27989, 102098]); for (const d of Object.values(OTHER_DISTANCES).flat()) expect(d.from < d.pc && d.pc < d.to && /^\d{4}\.\d{4,5}$/.test(d.arxiv)).toBe(true);
  });
});

describe('the drawing', () => {
  it('the table of the grouped drawing is as it was', () => { const t = new Uint32Array(8); expect(fillTable(t, [{ first: 3, count: CHUNK + 1, kFull: 5, fade: 0.5 }])).toBe(2); expect([...t.slice(0, 3), ...t.slice(4, 7)]).toEqual([3, CHUNK, 5, 3 + CHUNK, 1, 0]); });
  it('a star of a figure is made once and its numbers written again', () => { const lod = text('src/cosmos-v2/engine/lod.js'); const f = lod.slice(lod.indexOf('function setFigureStars'), lod.indexOf('let blocks = []')); expect(f).not.toMatch(/fluxStarMaterial|dispose/); });
});
