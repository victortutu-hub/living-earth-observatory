// COS-06g: the sky from Earth (the Sun as a host, by the same rules), the figures of the constellations matched by identifier,
// drawn only when both ends are in the data, following their stars in time (INTERPRETIVE figures, PREDICTED places), and the
// names of the stars left without one (IAU, then CNS3), Gliese 710 first.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { start } from './helpers/cosmos-page.js';
import { createCosmosData } from '../src/cosmos/cosmos-data.js';
import { createCosmosMotion } from '../src/cosmos/cosmos-motion.js';
import { CNS, createStarSearch, otherNames, starTitle } from '../src/cosmos/cosmos-names.js';
import { FIGURES_TEXT, createFigures, figureLines, figuresNote, missingPlace } from '../src/cosmos/cosmos-figures.js';
import { brightestFrom, earthTexts } from '../src/cosmos/cosmos-sky-view.js';
import { FIGURES_RECORDED, STELLARIUM_COMMIT, cnsName, figureMatcher } from '../tools/build-cosmos.mjs';

const file = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url));
const meta = JSON.parse(file('assets/cosmos/cosmos-meta.json')); const names = JSON.parse(file('assets/cosmos/cosmos-names.json'));
const json = JSON.parse(file('assets/cosmos/cosmos-figures.json'));
const full = createCosmosData(meta, file('assets/cosmos/stars-100pc.bin'), names);
const motion = createCosmosMotion(JSON.parse(file('assets/cosmos/cosmos-motion.json')), file('assets/cosmos/cosmos-motion.bin'), full.starCount());
const set = createFigures(json);
const html = file('living-cosmos-v1.html').toString(); const notice = file('NOTICE.md').toString();
const figure = (id) => json.figures.find((f) => f.id === id);
const title = (i) => starTitle(full.entryAt(i))?.text;
const tick = async (p, n = 1) => { await new Promise((r) => { setTimeout(r, 0); }); for (let k = 0; k < n; k += 1) p.tick(); };

describe('COS-06g: the figures, matched by identifier', () => {
  it('records its source, licence and commit, and the matching rule', () => {
    expect(json.source).toMatchObject({ authors: "Stellarium's team", license: 'CC BY-SA 4.0', licenseText: 'Text and data: CC BY-SA 4.0', commit: STELLARIUM_COMMIT });
    expect(json.sources.find((s) => s.name === 'stellarium-modern-index.json')).toMatchObject({ sha256: FIGURES_RECORDED['stellarium-modern-index.json'].sha256, url: expect.stringContaining(STELLARIUM_COMMIT) });
    expect(json.match.rule[0]).toBe('by identifier only, never by position'); expect(json.provenance.figures).toMatch(/^INTERPRETIVE/); expect(json.provenance.placesInTime).toMatch(/^PREDICTED/);
    expect(json.stars.sha256).toBe(meta.binary.files['stars-100pc'].sha256);
    expect(notice).toContain('## Living Cosmos Constellation Figures And Gliese Names (COS-06g)'); expect(notice).toContain('“Text and data: CC BY-SA 4.0”'); expect(notice).toContain(STELLARIUM_COMMIT);
  });

  it('finds the seven stars of the Big Dipper by their HIP numbers, and they are the stars of those names', () => {
    const bd = figure('BDr'); expect(bd).toMatchObject({ name: 'Big Dipper (Plough)', kind: 'asterism', state: 'complete', segments: 7, drawn: 7 });
    expect([...new Set(bd.lines.flat())].map(title).sort()).toEqual(['Alioth', 'Alkaid', 'Dubhe', 'Megrez', 'Merak', 'Mizar', 'Phecda']);
    expect(full.entryAt(full.byName('Dubhe')).hip).toBe('54061'); expect(full.entryAt(full.byName('Alkaid')).aliases).toContain('HIP 67301'); // Hipparcos star, Gaia star found through Kervella 2022
  });

  it('matches by identifier, not by place: a HIP number goes HIP -> DR3 -> DR4, the Hipparcos star of the data first, Kervella 2022 when the Gaia table has none', () => {
    const stars = [{ i: 0, id: '10' }, { i: 1, id: '11' }, { i: 2, hip: '7' }, { i: 3, id: '12' }];
    const csv = { 'dr4-figures-hip.csv': [{ hip: '5', dr3_source_id: '100', source_id: '11', probable_match: 'true' }, { hip: '7', dr3_source_id: '101', source_id: '10', probable_match: 'true' }], 'dr4-figures-kervella.csv': [{ dr3_source_id: '102', source_id: '12', probable_match: 'true' }], 'dr4-figures-dr3.csv': [{ dr3_source_id: '103', source_id: '10', probable_match: 'false' }, { dr3_source_id: '103', source_id: '103', probable_match: 'false' }] };
    const text = { 'kervella2022-hip-edr3.tsv': '#\nHIP\tGaiaEDR3\n\t\n---\t---\n9\t102\n5\t999\n' };
    const m = figureMatcher(stars, { csv: (n) => csv[n], text: (n) => text[n] });
    expect(m.hipStar.get('5')).toBe(1); // best neighbour, not Kervella's other answer
    expect(m.hipStar.get('7')).toBe(2); expect(m.ambiguous).toEqual([{ hip: 7, kept: 2, alsoGaia: [0], rule: 'the star taken from Hipparcos with this number is kept' }]);
    expect(m.hipStar.get('9')).toBe(3); expect(m.via).toEqual({ hipparcosStar: 1, hipparcos2BestNeighbour: 1, kervella2022: 1 });
    expect(m.dr3Star.has('103')).toBe(false); // neither a probable match nor the same source_id among our stars
  });

  it('says which figures are complete, partial and absent; the Great Bear lacks two stars beyond 100 pc', () => {
    expect(json.counts).toEqual({ figures: 170, constellations: { complete: 19, partial: 69, absent: 0 }, asterisms: { complete: 12, partial: 60, absent: 10 }, missingEnds: 464 });
    const uma = figure('UMa'); expect(uma.state).toBe('partial');
    expect(uma.missing.map((k) => json.missing[k])).toEqual([expect.objectContaining({ ref: 'HIP 48402', name: 'Alhaud VII', reason: 'beyond 100 pc (Hipparcos parallax below 10 mas)' }), expect.objectContaining({ ref: 'HIP 44471', name: 'Alkaphrah' })]);
    expect(json.missing.find((m) => m.ref === 'HIP 677')).toMatchObject({ name: 'Alpheratz', reason: expect.stringMatching(/^within 100 pc by its Hipparcos parallax .* but not matched by identifier/) }); // said, not guessed
    for (const f of json.figures) for (const e of f.lines.flat()) if (e >= 0) expect(e).toBeLessThan(full.starCount());
  });
});

describe('COS-06g: a line only when both of its ends are in the data', () => {
  it('draws the complete figures only, then the partial ones with their missing ends marked', () => {
    const only = figureLines(set, { count: full.starCount() });
    expect(only.lines.every((l) => l.a >= 0 && l.b >= 0 && l.style === 'line')).toBe(true);
    expect(new Set(only.lines.map((l) => json.figures[l.figure].state))).toEqual(new Set(['complete']));
    const partial = figureLines(set, { count: full.starCount(), partial: true });
    const missing = partial.lines.filter((l) => l.style === 'missing'); expect(missing.length).toBeGreaterThan(0);
    for (const l of missing) { expect((l.a < 0) !== (l.b < 0)).toBe(true); expect(missingPlace(json.missing[-(l.a < 0 ? l.a : l.b) - 1])).not.toBeNull(); }
    for (const l of partial.lines.filter((x) => x.style !== 'missing')) { expect(l.a).toBeGreaterThanOrEqual(0); expect(l.b).toBeGreaterThanOrEqual(0); }
    expect(figuresNote(set, { partial: false, count: full.starCount(), total: full.starCount() })).toBe('31 figures of 170 have all their stars in this data (within 100 pc); only they are drawn.');
  });

  it('leaves out the lines to stars not loaded on a phone, and says so', () => {
    const near = meta.binary.files['stars-25pc'].count; const drawn = figureLines(set, { count: near });
    expect(drawn.notLoaded).toBeGreaterThan(0); expect(drawn.lines.every((l) => l.a < near && l.b < near)).toBe(true);
    expect(figuresNote(set, { partial: false, count: near, total: full.starCount() })).toMatch(/Load all the stars for the figures beyond 25 pc\.$/);
  });

  it('keeps the line of a star that is not moved, dotted in time', () => {
    const bd = createFigures({ ...json, figures: [figure('BDr')] }); const moving = new Uint8Array(full.starCount()).fill(1); moving[figure('BDr').lines[0][0]] = 0;
    expect(figureLines(bd, { count: full.starCount(), moving, inTime: false }).lines.map((l) => l.style)).toEqual(Array(7).fill('line'));
    expect(figureLines(bd, { count: full.starCount(), moving, inTime: true }).lines.map((l) => l.style)).toEqual(['still', 'line', 'line', 'line', 'line', 'line', 'line']);
  });
});

describe('COS-06g: the sky from Earth', () => {
  it('is a host by the same rules: no Sun in its own list, the data limits said, no Sun row', () => {
    const list = brightestFrom({ positions: full.positions, absG: Float32Array.from({ length: full.starCount() }, (_, i) => full.starAt(i).absG ?? 99), count: full.starCount(), host: 'sun', at: [0, 0, 0], sunAbsG: meta.sun.absG });
    expect(list.some((s) => s.i === 'sun')).toBe(false); expect(title(list[0].i)).toBe('Sirius');
    expect(earthTexts({ radius: 100 })).toMatchObject({ far: null, set: null, coverage: 'From here the data reach 100 pc in every direction.', limit: expect.stringContaining('Rigel and Deneb') });
    expect(earthTexts({ radius: 25 }).set).toMatch(/^Only the stars within 25 pc/);
  });

  it('is in the menu and in the panel of another sky; figures on from Earth, off from another star; the file of the figures asked once, at their first showing', async () => {
    expect(html).toMatch(/<button id="cosmosViewEarth" type="button">[\s\S]*?Sky from Earth/); expect(html).toContain('>See the sky from Earth</button>');
    const { app, p, runtime } = await start({ seen: true }); await app.loaded; await tick(p, 60);
    const before = [...runtime.asked]; expect(before).not.toContain('cosmos-figures.json');
    app.openSky(0); await tick(p, 200); // Proxima: its sky without the figures
    expect(app.sky.i).toBe(0); expect(app.figures.on).toBe(false); expect(runtime.asked).not.toContain('cosmos-figures.json'); expect(p.$('cosmosSkyEarth').hidden).toBe(false);
    p.$('cosmosSkyEarth').fire('click'); await tick(p, 200);
    expect(app.sky.i).toBe('sun'); expect(p.body.classList.contains('is-earth')).toBe(true); expect(p.$('cosmosSkyHost').textContent).toBe('From Earth'); expect(p.$('cosmosSkySunBox').hidden).toBe(true); expect(p.$('cosmosSkyEarth').hidden).toBe(true);
    expect(p.$('cosmosViewEarth').getAttribute('aria-current')).toBe('true'); expect(app.figures.on).toBe(true); expect(p.$('cosmosSkyFigures').checked).toBe(true);
    expect(runtime.asked.filter((n) => n === 'cosmos-figures.json')).toHaveLength(1); expect(runtime.asked.slice(before.length)).toEqual(['cosmos-figures.json']); // nothing else new
    expect(app.figures.last.lines.length).toBeGreaterThan(0); expect(p.$('cosmosFiguresNote').textContent).toMatch(/^31 figures of 170/);
    expect(p.$('cosmosFiguresInterpretive').textContent).toBe(FIGURES_TEXT.interpretive); expect(p.$('cosmosFiguresLegend').hidden).toBe(false);
    p.$('cosmosSkyBack').fire('click'); await tick(p, 5); expect(app.sky).toBeNull(); expect(app.figures.last).toBeNull(); expect(p.body.classList.contains('is-earth')).toBe(false);
    p.$('cosmosViewEarth').fire('click'); await tick(p, 200); expect(runtime.asked.filter((n) => n === 'cosmos-figures.json')).toHaveLength(1);
    p.$('cosmosSkyPartial').checked = true; p.$('cosmosSkyPartial').fire('change', { target: p.$('cosmosSkyPartial') }); p.tick();
    expect(app.figures.last.lines.some((l) => l.style === 'missing')).toBe(true); expect(p.$('cosmosFiguresPartialText').hidden).toBe(false);
    app.destroy();
  });

  it('draws the figures where their stars are at the time shown; COS-06h: a star moved across the sky only makes a dotted line, approximate', async () => {
    const calls = []; const ctx = { save() {}, restore() {}, clearRect() {}, setTransform() {}, beginPath() {}, stroke() { calls.push(['stroke', this.dash]); }, fillText(t) { calls.push(['text', t]); }, moveTo(x, y) { calls.push(['move', x, y]); }, lineTo(x, y) { calls.push(['line', x, y]); }, setLineDash(d) { this.dash = d.join(','); } };
    const project = (x, y, z) => ({ x: 500 + 10 * x, y: 400 - 10 * y + 0 * z }); // enough to see where the ends are
    const { app, p } = await start({ seen: true, context2d: ctx, project }); await app.loaded; await tick(p, 60);
    app.openTime(true); await tick(p, 2); app.openSky('sun'); await tick(p, 200);
    const bd = json.figures.findIndex((f) => f.id === 'BDr'); const alkaid = figure('BDr').lines[0].find((i) => motion.moving[i] === 1); // a star of the Big Dipper that is moved in space
    const segment = () => { calls.length = 0; app.redraw(); p.tick(); const k = calls.findIndex((c) => c[0] === 'move' && c[1] === 500 + 10 * app.placeOf(alkaid)[0]); return calls.slice(k, k + 2); };
    const now = segment(); expect(now[0][1]).toBeCloseTo(500 + 10 * full.positions[alkaid * 3], 4);
    app.setYears(100000); await tick(p, 2); const later = segment();
    expect(motion.moving[alkaid]).toBe(1); expect(later[0][1]).not.toBeCloseTo(now[0][1], 3); expect(later[0][1]).toBeCloseTo(500 + 10 * motion.placeAt(full.positions, alkaid, 100000)[0], 3);
    expect(app.figures.last.figures).toContain(bd); expect(calls.some((c) => c[0] === 'text' && c[1] === 'Big Dipper (Plough)')).toBe(true);
    const still = app.figures.last.lines.filter((l) => l.style === 'still');
    for (const l of still) expect(motion.moving[l.a] && motion.moving[l.b]).toBe(0);
    expect(still.length).toBe(app.figures.last.lines.filter((l) => l.style !== 'missing' && (!motion.moving[l.a] || !motion.moving[l.b])).length);
    if (still.length) expect(calls.some((c) => c[0] === 'stroke' && c[1] === '6,3,1.5,3')).toBe(true); // dash-dot
    const approximate = app.figures.last.lines.filter((l) => l.style === 'approximate'); // COS-06h
    expect(approximate.length).toBe(app.figures.last.lines.filter((l) => l.style !== 'missing' && motion.moving[l.a] && motion.moving[l.b] && (motion.moving[l.a] === 2 || motion.moving[l.b] === 2)).length);
    if (approximate.length) expect(calls.some((c) => c[0] === 'stroke' && c[1] === '1.5,4')).toBe(true); // dotted
    app.setYears(0); await tick(p, 2); expect(app.figures.last.lines.some((l) => l.style === 'still' || l.style === 'approximate')).toBe(false); // today nothing has moved yet
    app.destroy();
  });
});

describe('COS-06g: the names of the stars left without one', () => {
  it('calls Gliese 710 by its published name, its other numbers beside it, by the link noted for its encounter', () => {
    const i = 2349; const entry = full.entryAt(i);
    expect(full.columns.nameIndex[i]).toBe(0); // the binaries are not touched
    expect(entry).toMatchObject({ name: 'Gliese 710', nameSource: CNS, cns: 'Gl 710', gaiaDr4: '4270814637616488064' });
    const t = starTitle(entry); expect(t).toEqual({ text: 'Gliese 710', raw: 'Gliese 710', kind: 'GJ' });
    expect(otherNames(entry, t)).toEqual(['HD 168442', 'HIP 89825', 'Gaia DR4 4270814637616488064']);
    const enc = JSON.parse(file('assets/cosmos/cosmos-motion.json')).encounters.find((e) => e.key === 'gliese710'); expect(enc.i).toBe(i); expect(enc.identification).toContain('Gl 710 -> HD 168442'); expect(enc.identification).toContain('HIP 89825');
    const find = createStarSearch([...names.entries, ...names.supplement.entries]); expect(find('Gliese 710')[0]).toMatchObject({ i, title: 'Gliese 710' }); expect(full.byName('HD 168442')).toBe(i);
  });

  it('gives the IAU names the first build could not link (Alkaid, Merak, Phecda) and the Gliese names of CNS3, to stars without any name only', () => {
    const sup = names.supplement; const base = new Set(names.entries.map((e) => e.i));
    expect(sup.count).toBe(sup.entries.length); expect(sup.iau).toBe(52); expect(sup.entries.length).toBe(993);
    expect(sup.entries.every((e) => !base.has(e.i) && full.columns.nameIndex[e.i] === 0)).toBe(true);
    expect(sup.leftOut.sameStar).toEqual([{ i: 1851, rows: ['Gl 293.1 A', 'Gl 293.1 B'] }, { i: 8967, rows: ['NN 3806 A', 'NN 3807 B'] }]);
    expect(sup.entries.find((e) => e.name === 'Merak')).toMatchObject({ nameSource: 'IAU Catalog of Star Names', aliases: ['Wo 9343', 'HD 95418', 'HIP 53910', 'Gaia DR4 856096765753549056'] });
    expect(cnsName('Gl 293.1', 'A')).toBe('Gliese 293.1 A'); expect(cnsName('GJ 1001', '')).toBe('GJ 1001'); expect(cnsName('Wo 9343', '')).toBe('Wo 9343');
    expect(names.entries).toHaveLength(meta.counts.named); // the entries indexed by the binaries are the same
  });
});
