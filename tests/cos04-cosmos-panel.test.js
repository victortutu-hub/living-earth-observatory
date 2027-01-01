// COS-04: the chosen star of Living Cosmos: choosing, names, panel, search, the flight to it, the stars with planets.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { start } from './helpers/cosmos-page.js';
import { formatCount } from '../src/cosmos/cosmos-app.js';
import { FOV_DEG, RING_EDGE_DEG, cameraPosition, direction, finalView, ringEdgeFade } from '../src/cosmos/cosmos-camera.js';
import { RAMP_STOPS, bpRpColour } from '../src/cosmos/cosmos-colour.js';
import { createCosmosData } from '../src/cosmos/cosmos-data.js';
import { HOME, flightDelay, flightProgress, toData, toScreen } from '../src/cosmos/cosmos-hr.js';
import { createStarSearch, isTraditional, otherNames, starTitle, writtenDesignation } from '../src/cosmos/cosmos-names.js';
import { SEEN_LIGHT, TIE_PX, createPointGrid, createProjector, drawnRadius, pickInSpace, pickOnDiagram } from '../src/cosmos/cosmos-pick.js';
import { STAR_VERTEX, createStarArrays, fillStarArrays, starLight } from '../src/cosmos/cosmos-scene.js';
import { LIGHT_YEARS_PER_PC, formatDistance, formatLightYears, formatPeriod, hostsWithin, starFacts, starType } from '../src/cosmos/cosmos-star.js';
import { TRAVEL, arrivalDistance, arrivalView, travelMs, travelPose } from '../src/cosmos/cosmos-travel.js';

const file = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url));
const meta = JSON.parse(file('assets/cosmos/cosmos-meta.json')); const names = JSON.parse(file('assets/cosmos/cosmos-names.json'));
const full = createCosmosData(meta, file('assets/cosmos/stars-100pc.bin'), names);
const html = file('living-cosmos-v1.html').toString();
const relation = meta.temperature.relation.points;
const facts = (name) => { const i = full.byName(name); return starFacts(full.starAt(i), full.entryAt(i), i, relation); };
const entry = (name) => full.entryAt(full.byName(name));
const texts = (el) => [el.textContent, ...(el.children || []).flatMap(texts)].filter(Boolean).join(' | ');

describe('COS-04: the star under the pointer', () => {
  const view = { position: [0, -10, 0], forward: [0, 1, 0], fovDeg: FOV_DEG, shiftY: 20, width: 1000, height: 800 };
  const projector = createProjector(view);
  const grid = (p) => createPointGrid(p.length / 3, (i, a) => p[i * 3 + a], [8, 8, 8]);
  const pick = (p, x, y, options = {}) => pickInSpace({ grid: grid(p), positions: p, projector, x, y, radius: 8, light: () => 0.05, ...options })?.i ?? null;

  it('takes the nearest one on screen, within a few px, and nothing further away', () => {
    expect(projector(0, 0, 0)).toMatchObject({ x: 500, y: 420 }); expect(projector(1, 0, 0).x).toBeGreaterThan(500); expect(projector(0, 0, 1).y).toBeLessThan(420); expect(projector(0, -11, 0)).toBeNull();
    const perPc = projector.focal / 10; const stars = [0, 0, 0, 6 / perPc, 0, 0, 40 / perPc, 0, 0]; // at 0, 6 and 40 px
    expect(pick(stars, 501, 420)).toBe(0); expect(pick(stars, 505, 420)).toBe(1); expect(pick(stars, 538, 421)).toBe(2); expect(pick(stars, 520, 420)).toBeNull();
    expect(pick(stars, 505, 420, { allow: (i) => i !== 1 })).toBe(0);
  });

  it('a large bright star wins over the dust on its disc; what is not seen is not chosen', () => {
    const perPc = projector.focal / 10; const stars = [0, 0, 0, 3 / perPc, 0, 0];
    expect(pick(stars, 503, 420, { light: (i) => (i === 0 ? 20 : 0.05) })).toBe(0); expect(drawnRadius(20)).toBeGreaterThan(3);
    expect(pick(stars, 503, 420, { light: (i) => (i === 0 ? 0.05 : SEEN_LIGHT / 2) })).toBe(0);
  });

  it('of two stars that a hand does not tell apart, the brighter one is meant', () => {
    const perPc = projector.focal / 10; const stars = [0, 0, 0, 4 / perPc, 0, 0]; const light = (i) => (i ? 0.03 : 0.4);
    expect(pick(stars, 502, 420, { light })).toBe(0); expect(pick(stars, 504, 420, { light })).toBe(1);
  });

  it('on the real stars the grid finds what a look at every star finds', () => {
    const arrays = createStarArrays(full.starCount()); fillStarArrays(arrays, full, 0, arrays.count); const p = full.positions;
    const home = finalView(1.6, 100); const camera = createProjector({ position: cameraPosition(home), forward: direction(home.az, home.el).map((v) => -v), fovDeg: FOV_DEG, shiftY: 49.5, width: 1440, height: 900 });
    const g = createPointGrid(arrays.count, (i, a) => p[i * 3 + a], [8, 8, 8]); expect(g.size).toBe(full.starCount());
    const light = (i, d) => starLight(arrays.absG[i], d); let hits = 0;
    for (const [x, y] of [[720, 500], [300, 300], [1200, 700], [60, 60], [1400, 860], [901, 222]]) {
      const all = [];
      for (let i = 0; i < arrays.count; i += 1) { const at = camera(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]); if (!at || Math.abs(at.x - x) > 20 || Math.abs(at.y - y) > 20) continue; const l = light(i, Math.hypot(...[0, 1, 2].map((a) => p[i * 3 + a] - camera.position[a]))); if (l < SEEN_LIGHT) continue; const px = Math.max(0, Math.hypot(at.x - x, at.y - y) - drawnRadius(l)); if (px <= 8) all.push({ i, px, l }); }
      const nearest = Math.min(...all.map((s) => s.px)); const best = all.filter((s) => s.px <= nearest + TIE_PX).sort((a, b) => b.l - a.l || a.px - b.px)[0];
      const found = pickInSpace({ grid: g, positions: p, projector: camera, x, y, radius: 8, light }); expect(found?.i ?? null).toBe(best?.i ?? null); if (best) hits += 1;
    }
    expect(hits).toBeGreaterThan(0);
    const r = { left: 330, top: 132, width: 742, height: 692 }; const d = createPointGrid(arrays.count, (i, a) => (a === 0 ? arrays.bpRp[i] : a === 1 ? arrays.absG[i] : 0), [0.1, 0.25, 1], (i) => arrays.reason[i] === 0);
    const proxima = full.starAt(0); const at = toScreen(proxima.bpRp, proxima.absG, HOME, r);
    const near = pickOnDiagram({ grid: d, bpRp: arrays.bpRp, absG: arrays.absG, x: at.x, y: at.y, radius: 8, toScreen: (c, m) => toScreen(c, m, HOME, r), toData: (x, y) => toData(x, y, HOME, r) });
    expect(near.px).toBeLessThan(0.1); expect(arrays.reason[near.i]).toBe(0);
  }, 20000);
});

describe('COS-04: what a star is called', () => {
  it('IAU, then the traditional name, then Bayer or Flamsteed, then HIP or GJ, then another published name, then Gaia', () => {
    const e = { i: 1, name: 'XX And', aliases: ['GJ 7', 'HIP 9', '12 And', 'eps And'], nameSource: 'a list', gaiaDr4: '123' };
    expect(starTitle({ ...e, nameSource: 'IAU Catalog of Star Names', name: 'Zorro' })).toMatchObject({ text: 'Zorro', kind: 'IAU' });
    expect(starTitle({ ...e, aliases: [...e.aliases, 'Wolf 1'] })).toMatchObject({ text: 'Wolf 1', kind: 'traditional' });
    expect(starTitle(e)).toMatchObject({ text: 'Epsilon Andromedae', kind: 'Bayer' });
    expect(starTitle({ ...e, aliases: ['GJ 7', 'HIP 9', '12 And'] })).toMatchObject({ text: '12 Andromedae', kind: 'Flamsteed' });
    expect(starTitle({ ...e, aliases: ['GJ 7', 'HIP 9'] })).toMatchObject({ text: 'HIP 9', kind: 'HIP' });
    expect(starTitle({ ...e, aliases: ['GJ 7'] })).toMatchObject({ text: 'GJ 7', kind: 'GJ' });
    expect(starTitle({ ...e, aliases: [] })).toMatchObject({ text: 'XX And', kind: 'published' });
    expect(starTitle({ i: 1, gaiaDr4: '123' })).toMatchObject({ text: 'Gaia DR4 123', kind: 'Gaia' }); expect(starTitle(null)).toBeNull();
  });

  it('on the real names', () => {
    const t = (n) => starTitle(entry(n)).text;
    expect([t('Proxima Cen'), t('alf CMa'), t('GJ 699'), t('GX And'), t('tau Cet'), t('61 Cyg A'), t('Ran'), t('TRAPPIST-1'), t('Sirius B')])
      .toEqual(['Proxima Centauri', 'Sirius', "Barnard's Star", 'GJ 15 A', 'Tau Ceti', '61 Cygni A', 'Ran', 'TRAPPIST-1', 'Sirius B']);
    expect(writtenDesignation('pi.03 Ori').text).toBe('Pi³ Orionis'); expect(writtenDesignation('ksi UMa Aa').text).toBe('Xi Ursae Majoris Aa'); expect(writtenDesignation('CN Leo')).toBeNull(); expect(writtenDesignation('G 99-49')).toBeNull();
    expect(otherNames(entry('GX And'), starTitle(entry('GX And')))).toEqual(['GX And']);
    for (const e of names.entries) { const title = starTitle(e); const known = [e.name, ...(e.aliases || []), ...(e.hip ? [`HIP ${e.hip}`] : [])]; expect(known, title.text).toContain(title.raw); expect(title.text === title.raw || writtenDesignation(title.raw).text === title.text).toBe(true); }
  });

  it('COS-04b: a traditional name stands before the catalogue numbers, which stay under "Also"', () => {
    const both = (n) => { const e = entry(n); const t = starTitle(e); return [t.text, otherNames(e, t)]; };
    expect(both('GJ 406')).toEqual(['Wolf 359', ['CN Leo', 'GJ 406']]);
    expect(both('HIP 54035')).toEqual(['Lalande 21185', ['HD 95735', 'GJ 411', 'HIP 54035']]);
    expect(["Teegarden's Star", "Kapteyn's Star", "van Maanen's Star", "Luyten's Star", 'Lacaille 9352', 'Ross 154', 'Kruger 60 A', 'Fomalhaut B'].map((n) => starTitle(entry(n)).text)).toEqual(["Teegarden's Star", "Kapteyn's Star", "van Maanen's Star", "Luyten's Star", 'Lacaille 9352', 'Ross 154', 'Kruger 60 A', 'Fomalhaut B']);
    for (const n of ['GJ 406', 'HIP 70890', 'HD 95735', 'TOI-540', 'LHS 475', 'LP 731-58', 'L 372-58', 'G 51-15', 'K2-18', 'Kepler-42', 'WASP-80', 'CN Leo', 'V374 Peg', 'TRAPPIST-1', 'Barnard Star']) expect(isTraditional(n), n).toBe(false);
  });

  it('a star without a name gets none: it is called by its Gaia DR4 number (COS-04c)', () => {
    let i = 100; while (full.entryAt(i)) i += 1; const f = starFacts(full.starAt(i), full.entryAt(i), i, relation, { id: '1234567890123', state: null });
    expect(f).toMatchObject({ title: 'Gaia DR4 1234567890123', subtitle: 'No common name · catalogued by Gaia DR4', kind: null, also: [], planets: [], source: 'Gaia DR4' });
    let unnamed = 0; for (let k = 0; k < full.starCount(); k += 1) if (!full.entryAt(k)) unnamed += 1; expect(unnamed).toBe(meta.counts.total - names.entries.length - names.supplement.entries.length); // COS-06g: the Gliese names of CNS3 too
  });
});

describe('COS-04: what the panel says', () => {
  it('the light time is the distance in pc x 3.2616', () => {
    expect(LIGHT_YEARS_PER_PC).toBe(3.2616); expect(Math.abs(full.starAt(0).dist50 * 3.2616 - 4.24)).toBeLessThan(0.01); expect(formatLightYears(full.starAt(0).dist50)).toBe('4.25'); expect(formatLightYears(10)).toBe('32.62');
  });

  it('the distance carries its 16-84 % interval', () => {
    expect(facts('Proxima Centauri').distance).toEqual({ value: '1.302 pc', interval: '1.30203–1.30206 pc' });
    expect(facts('Sirius').distance).toEqual({ value: '2.64 pc', interval: '2.63–2.65 pc' });
    expect(formatDistance({ dist16: null, dist50: 12.5, dist84: null })).toEqual({ value: '12.50 pc', interval: null });
  });

  it('the source of the place is the one in the data', () => {
    expect(facts('Proxima Centauri').source).toBe('Gaia DR4'); expect(facts('Sirius').source).toBe('Hipparcos (van Leeuwen 2007)'); expect(facts('Rigil Kentaurus').source).toBe('Kervella et al. 2016');
    const seen = new Set(); for (const e of names.entries) seen.add(starFacts(full.starAt(e.i), e, e.i, relation).source); for (const s of seen) expect(meta.binary.flags.source.values).toContain(s);
  });

  it('the colour and the temperature read from it; the Gaia one beside it, with a warning when they disagree', () => {
    expect(facts('Sirius')).toMatchObject({ colour: { value: '0.009', index: 'B−V' }, temperature: { value: '9,600 K', gaia: null }, warning: null, onDiagram: false });
    expect(facts('Proxima Centauri')).toMatchObject({ colour: { value: '3.810', index: 'BP−RP' }, temperature: { value: '2,900 K', gaia: '2,837 K' }, warning: null, nearest: true, onDiagram: true });
    let i = 0; while (!full.starAt(i).teffConflict) i += 1; const s = full.starAt(i); const w = starFacts(s, full.entryAt(i), i, relation).warning;
    expect(w).toContain('25 %'); expect(w).toContain(`${formatCount(s.teff)} K from Gaia DR4`); expect(w).toContain(`${formatCount(Math.round(s.colorTeff / 10) * 10)} K from the colour`);
    expect(starFacts({ ...s, bpRp: null, colorSource: 'none', colorTeff: null, colorLabel: 'no colour measured', teffConflict: false }, null, i, relation)).toMatchObject({ colour: { value: 'not measured' }, temperature: { value: 'not from the colour', source: 'no colour measured' } });
  });

  it('a type only where the diagram tells it', () => {
    expect(facts('Proxima Centauri').type).toBe('red dwarf'); expect(facts('Sirius B').type).toBe('white dwarf'); expect(facts('GJ 440').type).toBe('white dwarf');
    expect(facts('Sirius').type).toBeNull(); expect(starType({ bpRp: 1.2, absG: 0.5 }, relation)).toBe('giant'); expect(starType({ bpRp: 0.815, absG: 4.665 }, relation)).toBe('main-sequence star'); expect(starType({ bpRp: 2.4, absG: 14 }, relation)).toBeNull();
  });

  it('the planets with year, method and period; the disputed ones say so; the way the host was matched', () => {
    const p = facts('Proxima Centauri'); expect(p.planets).toEqual([{ name: 'Proxima Cen b', text: 'Radial Velocity · 2016 · 11.2 days', disputed: false }, { name: 'Proxima Cen d', text: 'Radial Velocity · 2025 · 5.12 days', disputed: false }]); expect(p.hostMatch).toContain('Gaia identifier');
    const g = facts('GJ 15 A'); expect(g.planets.map((x) => [x.name, x.disputed])).toEqual([['GJ 15 A b', true], ['GJ 15 A c', false]]); expect(g.planets[1].text).toContain('20.8 years'); expect(g.hostMatch).toContain('DPAC');
    expect(facts('Aldebaran').planets[0]).toMatchObject({ name: 'alf Tau b', disputed: true }); expect(facts('Aldebaran').hostMatch).toContain('HIP'); expect(formatPeriod(null)).toBe('period not given');
  });

  it('COS-04b: the year is disc_year of the archive, for every planet, as it gives it', () => {
    const asked = JSON.stringify(meta).match(/select pl_name,[^"]* from pscomppars[^"]*/)[0]; expect(asked).toContain('disc_year'); expect(asked).not.toMatch(/pubdate|releasedate|rowupdate/);
    expect(file('tools/build-cosmos.mjs').toString()).toContain('year: p.disc_year');
    expect(entry('Proxima Centauri').planets.find((p) => p.name === 'Proxima Cen d').year).toBe(2025); // the archive says 2025
    for (const e of names.entries) if (e.planets) { const shown = starFacts(full.starAt(e.i), e, e.i, relation).planets; e.planets.forEach((p, k) => { expect(Number.isInteger(p.year), p.name).toBe(true); expect(shown[k].text, p.name).toContain(` · ${p.year} · `); }); }
  });

  it('hosts and planets shown are those of the data', () => {
    expect(hostsWithin(names.entries, full.starCount())).toMatchObject({ hosts: names.entries.filter((e) => e.planets?.length).length, planets: meta.planets.matchedPlanets });
    expect(hostsWithin(names.entries, 5324).indices.every((i) => i < 5324)).toBe(true);
  });
});

describe('COS-04: the search', () => {
  const find = createStarSearch(names.entries); const first = (q) => full.entryAt(find(q)[0]?.i ?? -1)?.name;
  it('finds by name, designation, HIP and Gaia identifier', () => {
    expect(first('Proxima')).toBe('Proxima Centauri'); expect(first('sirius')).toBe('Sirius'); expect(first('Barnard')).toBe("Barnard's Star"); expect(first('HIP 71683')).toBe('Rigil Kentaurus'); expect(first('hip71683')).toBe('Rigil Kentaurus');
    expect(first('4472832822427129472')).toBe("Barnard's Star"); expect(first('Gaia DR4 5853498713190525696')).toBe('Proxima Centauri');
    expect(first('alpha centauri a')).toBe('Rigil Kentaurus'); expect(find('alpha centauri').map((s) => s.title)).toEqual(['Rigil Kentaurus', 'Toliman', 'Proxima Centauri']); expect(first('eps eri')).toBe('eps Eri'); expect(first('GJ 15 A')).toBe('GX And');
    expect(find('')).toEqual([]); expect(find('no such star')).toEqual([]); expect(find('HD').length).toBeLessThanOrEqual(8);
  });
});

describe('COS-04: the flight, the diagram', () => {
  const s = full.starAt(0); const star = [s.x, s.y, s.z]; const free = { left: -1, right: 0.6, bottom: -0.6, top: 0.6 };
  const home = finalView(1.6, 100); const from = { position: cameraPosition(home), forward: direction(home.az, home.el).map((v) => -v) };
  it('starts on the camera, ends with the star in the middle and its neighbours in the picture', () => {
    const neighbours = full.nearest(...star, 20).slice(1).map((i) => { const n = full.starAt(i); return { at: [n.x, n.y, n.z], weight: 1 }; });
    const view = arrivalView({ star, absG: s.absG, from: from.position, neighbours, free }); const a = travelPose(from, view, 0); const b = travelPose(from, view, 1);
    a.position.forEach((v, k) => expect(v).toBeCloseTo(from.position[k], 9)); a.forward.forEach((v, k) => expect(v).toBeCloseTo(from.forward[k], 9));
    const p = createProjector({ position: b.position, forward: b.forward, fovDeg: FOV_DEG, width: 1440, height: 900 }); const at = p(...star); expect(at.x).toBeCloseTo(720, 3); expect(at.y).toBeCloseTo(450, 3);
    expect(neighbours.filter((n) => { const q = p(...n.at); return q && q.x > 0 && q.x < 1440 && q.y > 0 && q.y < 900; }).length).toBeGreaterThanOrEqual(3);
    let left = Infinity; for (let u = 0; u <= 1; u += 0.01) { const w = travelPose(from, view, u); expect(Math.hypot(...w.forward)).toBeCloseTo(1, 9); expect(w.left).toBeLessThanOrEqual(left + 1e-9); left = w.left; }
    const last = travelPose(from, view, 0.9999); last.position.forEach((v, k) => expect(v).toBeCloseTo(b.position[k], 4));
  });
  it('COS-04b: a ring seen edge-on fades: none under 4 degrees, whole from 12, on both angles', () => {
    expect(RING_EDGE_DEG).toEqual({ none: 4, whole: 12 }); const rad = Math.PI / 180;
    const seen = (deg, r = 10) => { const el = deg * rad; const at = [200 * Math.cos(el), 0, 200 * Math.sin(el)]; return ringEdgeFade(at, at.map((v) => -v), r); };
    expect([0, 2, 4].map((d) => seen(d))).toEqual([0, 0, 0]); expect(seen(8)).toBeCloseTo(0.5, 6); expect(seen(-8)).toBeCloseTo(0.5, 6); expect(seen(12.01)).toBe(1); expect(seen(60)).toBe(1);
    let last = 0; for (let d = 0; d < 20; d += 0.25) { expect(seen(d)).toBeGreaterThanOrEqual(last); last = seen(d); }
    expect(ringEdgeFade([0, 0, 1], [0.5, 0, -0.866], 100)).toBe(0); // close over the plane, looking down: still the edge of the ring
    for (const [aspect, r] of [[1.6, 100], [390 / 844, 25]]) { const v = finalView(aspect, r); for (const ring of [10, 25, 50, 100]) expect(ringEdgeFade(cameraPosition(v), direction(v.az, v.el).map((c) => -c), ring), `${aspect} ${ring}`).toBe(1); }
  });
  it('lasts 3 to 5 s, longer for a longer way, and stops where the star is bright', () => {
    expect(travelMs(0)).toBe(3000); expect(travelMs(200)).toBe(5000); expect(travelMs(50)).toBeGreaterThan(travelMs(5));
    expect(arrivalDistance(s.absG)).toBeCloseTo(10 ** ((3.5 - s.absG) / 5 + 1), 9); expect(arrivalDistance(-5)).toBe(TRAVEL.widePc); expect(arrivalDistance(25)).toBe(TRAVEL.nearPc);
  });
  it('the colour of the diagram is continuous in BP-RP: no step at 5.1 nor anywhere', () => {
    let last = bpRpColour(-3); for (let v = -3; v <= 14; v += 0.01) { const c = bpRpColour(v); c.forEach((x, k) => { expect(Math.abs(x - last[k])).toBeLessThan(0.02); expect(Number.isFinite(x)).toBe(true); }); last = c; }
    expect(bpRpColour(5.09)).not.toEqual(bpRpColour(5.11)); expect(bpRpColour(-1)[2]).toBeGreaterThan(bpRpColour(-1)[0]); expect(bpRpColour(5)[0]).toBeGreaterThan(3 * bpRpColour(5)[2]);
    expect(STAR_VERTEX).toContain(`uRamp[${RAMP_STOPS.length}]`);
  });
  it('to the diagram the brightest leave first, the dust follows; the shader has the same delay', () => {
    expect([flightDelay(2), flightDelay(10), flightDelay(17)]).toEqual([0, 0.5, 1]); expect(flightProgress(0.3, 4)).toBeGreaterThan(0.3); expect(flightProgress(0.3, 17)).toBe(0); expect(flightProgress(1, 17)).toBe(1);
    expect(STAR_VERTEX).toContain('clamp((m - 5.0) / 10.0, 0.0, 1.0)');
  });
});

describe('COS-04: in the page', () => {
  const ready = async (options) => { const s = await start({ seen: true, ...options }); s.p.tick(); await s.app.loaded; for (let i = 0; i < 60; i += 1) s.p.tick(); return s; };
  const run = (p, n = 110) => { for (let i = 0; i < n; i += 1) p.tick(); };

  it('a press chooses the star under it, a drag does not; the panel opens and closes', async () => {
    const { p, app } = await ready(); const canvas = p.$('cosmosStage'); const i = full.byName('Vega'); const s = full.starAt(i);
    let at; const look = () => { p.tick(); at = createProjector({ ...app.camera, width: 1440, height: 900 })(s.x, s.y, s.z); }; look(); const event = (dx = 0) => ({ pointerId: 1, button: 0, clientX: at.x + dx, clientY: at.y });
    canvas.fire('pointerdown', event()); canvas.fire('pointermove', event(30)); canvas.fire('pointerup', event(30)); expect(app.chosen).toBeNull(); run(p, 60); look();
    canvas.fire('pointerdown', event()); canvas.fire('pointerup', event()); expect(app.chosen.i).toBe(i); expect(p.$('cosmosStarName').textContent).toBe('Vega'); expect(p.$('cosmosStar').hidden).toBe(false);
    expect(texts(p.$('cosmosStarTags'))).toContain('Hipparcos (van Leeuwen 2007)'); p.key('Escape'); expect(app.chosen).toBeNull(); expect(p.$('cosmosStar').hidden).toBe(true);
    app.choose(i); p.$('cosmosStarClose').fire('click'); expect(p.$('cosmosStar').hidden).toBe(true); app.destroy();
  });

  it('the search lists, the keys move, Enter opens the panel of the star', async () => {
    const { p, app } = await ready(); const input = p.$('cosmosSearch'); const list = p.$('cosmosSuggestions');
    input.value = 'alpha centauri'; input.fire('input'); expect(list.children).toHaveLength(3); expect(input.getAttribute('aria-expanded')).toBe('true'); expect(input.getAttribute('aria-activedescendant')).toBe('cosmosSuggestion0');
    input.fire('keydown', { key: 'ArrowDown' }); expect(list.children[1].getAttribute('aria-selected')).toBe('true'); input.fire('keydown', { key: 'Enter' });
    expect(app.chosen.i).toBe(2); expect(p.$('cosmosStarName').textContent).toBe('Toliman'); expect(list.hidden).toBe(true);
    input.value = 'Proxima'; input.fire('input'); list.children[0].fire('pointerdown'); expect(app.chosen.i).toBe(0); input.value = 'zzzz'; input.fire('input'); expect(texts(list)).toContain('No star of this name'); app.destroy();
  });

  it('the time, Skip, Esc and reduced motion end the flight on the same view; reduced motion has no frame in between', async () => {
    const last = [];
    for (const how of ['time', 'skip', 'esc', 'reduced']) {
      const { p, k, app } = await ready({ reduced: how === 'reduced' }); app.choose(0); p.tick(); const n = k.cameras.length; p.$('cosmosStarFly').fire('click');
      if (how !== 'reduced') { run(p, 15); expect(app.travel).not.toBeNull(); expect(p.body.classList.contains('is-travelling')).toBe(true); expect(p.$('cosmosTravelText').textContent).toBe('4.25 light-years from the Sun'); expect(k.focus.at(-1)).toBeGreaterThan(0); }
      if (how === 'skip') p.$('cosmosSkip').fire('click'); if (how === 'esc') p.key('Escape'); if (how === 'time') run(p); p.tick();
      expect(app.travel).toBeNull(); expect(app.chosen.i).toBe(0); expect(p.$('cosmosSkip').hidden).toBe(true); expect(k.focus.at(-1)).toBe(0); expect(p.$('cosmosStarFly').textContent).toBe('Back to the Sun'); expect(app.near.slice(0, 2).map((n) => n.i)).toEqual([1, 2]); expect(Math.max(...k.rings.at(-1))).toBeLessThan(0.01);
      if (how === 'reduced') expect(new Set(k.cameras.slice(n).map((c) => JSON.stringify(c))).size).toBe(1);
      last.push(k.cameras.at(-1)); if (how === 'time') { p.$('cosmosStarFly').fire('click'); run(p); expect(app.control.view).toEqual(finalView(1.6, 100)); }
      app.destroy();
    }
    for (const c of last) expect(c).toEqual(last[0]);
    const s = full.starAt(0); const at = createProjector({ ...last[0], width: 1440, height: 900 })(s.x, s.y, s.z); expect(at.x).toBeCloseTo(720, 2); expect(at.y).toBeCloseTo(450, 2);
  }, 30000);

  it('from the diagram the stars go back first, then the camera leaves; one Esc ends both; no blur on a phone', async () => {
    const { p, app } = await ready(); p.$('cosmosViewHr').fire('click'); run(p, 70); expect(app.flight.t).toBe(1); app.choose(full.byName('Sirius')); expect(p.$('cosmosStarOff').hidden).toBe(false);
    p.$('cosmosStarFly').fire('click'); p.tick(); p.tick(); expect(app.flight.moving).toBe(true); p.key('Escape'); expect(app.flight.t).toBe(0); expect(app.travel).toBeNull(); expect(app.chosen.visited).toBe(9); app.destroy();
    const phone = await ready({ small: true }); phone.app.flyTo(0); run(phone.p); expect(phone.k.focus.every((v) => v === 0)).toBe(true); phone.app.destroy();
  });

  it('stars with planets: the counts of the data, and only the hosts can be chosen', async () => {
    const { p, k, app } = await ready(); p.$('cosmosViewPlanets').fire('click'); run(p, 40); const h = hostsWithin(names.entries, full.starCount());
    expect(p.$('cosmosCount').textContent).toBe(formatCount(h.hosts)); expect(p.$('cosmosHostText').textContent).toContain(`${formatCount(h.planets)} planets, ${h.disputed} of them disputed`); expect(k.hosts.at(-1).absG).toHaveLength(h.hosts);
    expect(p.$('cosmosViewPlanets').getAttribute('aria-current')).toBe('true'); expect(p.$('cosmosView3d').getAttribute('aria-current')).toBeNull();
    for (const [x, y] of [[700, 480], [500, 400], [900, 600], [820, 450]]) { const i = app.starUnder(x, y, 40); expect(h.indices).toContain(i); }
    p.$('cosmosView3d').fire('click'); expect(p.$('cosmosCount').textContent).toBe(formatCount(full.starCount())); app.destroy();
  });

  it('a star beyond the set of the phone is listed but not opened; names that fail are said', async () => {
    const { p, app } = await ready({ small: true }); const input = p.$('cosmosSearch'); const far = names.entries.find((e) => e.i > 6000 && e.nameSource === 'IAU Catalog of Star Names');
    input.value = far.name; input.fire('input'); expect(texts(p.$('cosmosSuggestions'))).toContain('load all the stars first'); input.fire('keydown', { key: 'Enter' }); expect(app.chosen).toBeNull(); app.destroy();
    const none = await ready({ fail: (n) => n === 'cosmos-names.json' }); expect(none.p.$('cosmosSearch').disabled).toBe(true); expect(none.p.$('cosmosViewPlanets').disabled).toBe(true); expect(none.p.$('cosmosStatus').textContent).toContain('names'); none.app.destroy();
  });

  it('the page has the labels, the close button and the tags', () => {
    expect(html).toContain('id="cosmosStarClose" type="button" aria-label="Close panel"'); expect(html).toContain('role="combobox"'); expect(html).toContain('>REPORTED<'); expect(file('styles/cosmos.css').toString()).toMatch(/#cosmosStarClose \{[^}]*width: 44px; height: 44px/);
    expect(file('styles/cosmos.css').toString()).toMatch(/prefers-reduced-motion: reduce\) \{ \.cosmos-marker::after \{ animation: none/);
  });
});
