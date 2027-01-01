// COS-04c: the Gaia DR4 number of every star, asked for only when needed; hosts of planets called as in the archive.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { start } from './helpers/cosmos-page.js';
import { createCosmosData } from '../src/cosmos/cosmos-data.js';
import { createGaiaIds, gaiaNumber } from '../src/cosmos/cosmos-ids.js';
import { archiveHostName, otherNames, starTitle } from '../src/cosmos/cosmos-names.js';
import { NO_NAME, starFacts } from '../src/cosmos/cosmos-star.js';
import { ID_FILES, OUTPUT_FILES, encodeIds } from '../tools/build-cosmos.mjs';

const file = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url));
const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const meta = JSON.parse(file('assets/cosmos/cosmos-meta.json')); const names = JSON.parse(file('assets/cosmos/cosmos-names.json'));
const bytes = file('assets/cosmos/cosmos-ids.bin'); const about = JSON.parse(file('assets/cosmos/cosmos-ids.json'));
const full = createCosmosData(meta, file('assets/cosmos/stars-100pc.bin'), names); const total = full.starCount(); const ids = createGaiaIds(bytes, total);
const entry = (name) => full.entryAt(full.byName(name));
let unnamed = 100; while (full.entryAt(unnamed)) unnamed += 1;
const settle = () => new Promise((ok) => { setTimeout(ok, 0); });

describe('COS-04c: the file of the Gaia numbers', () => {
  it('has one for every star, the hash it declares, and belongs to these stars', () => {
    expect(bytes.length).toBe(total * 8); expect(about).toMatchObject({ bytes: bytes.length, count: total, sha256: sha256(bytes), type: 'BigInt64', byteOrder: 'little-endian' });
    expect(about.stars.sha256).toBe(sha256(file('assets/cosmos/stars-100pc.bin'))); expect(about.stars.sha256).toBe(meta.binary.files['stars-100pc'].sha256);
    expect(sha256(file('assets/cosmos/stars-25pc.bin'))).toBe(meta.binary.files['stars-25pc'].sha256); // the files of before are untouched
    expect(ID_FILES).toEqual(['cosmos-ids.bin', 'cosmos-ids.json']); for (const f of ID_FILES) expect(OUTPUT_FILES).not.toContain(f);
  });

  it('0 exactly for the stars that DR4 does not give, all the others different, and the same as in the names', () => {
    const seen = new Set(); let none = 0; const wrong = [];
    for (let i = 0; i < total; i += 1) { const id = ids.at(i); const fromGaia = full.columns.flags[i] >> meta.binary.flags.source.shift & meta.binary.flags.source.mask; if ((id === null) !== (fromGaia !== 0)) wrong.push(i); if (id === null) none += 1; else seen.add(id); }
    // COS-DUP-01: 87 (was 88): theta1 Eri is kept as its Gaia record (cosmos-meta.json sameStar).
    expect(wrong).toEqual([]); expect(none).toBe(87); expect(about.withoutId).toBe(87); expect(seen.size).toBe(total - 87);
    for (const e of names.entries) expect(ids.at(e.i), e.name).toBe(e.gaiaDr4 ?? null);
  });

  it('reads and finds numbers larger than a Number holds; never a star for a 0', () => {
    const two = createGaiaIds(encodeIds([{ id: '5853498713190525696' }, { id: null }, { id: '5853498713190525697' }]), 3);
    expect([two.at(0), two.at(1), two.at(2), two.at(3)]).toEqual(['5853498713190525696', null, '5853498713190525697', null]); expect(two.find('5853498713190525697')).toBe(2);
    for (const bad of ['0000000000', '5853498713190525698', '99999999999999999999999']) expect(two.find(bad)).toBeNull();
    expect(() => createGaiaIds(new Uint8Array(8), 3)).toThrow(/bytes/);
    for (const i of [0, unnamed, 200000, total - 1]) expect(ids.find(ids.at(i))).toBe(i);
  });

  it('what looks like a Gaia number', () => {
    expect(gaiaNumber(' 1234567890 ')).toBe('1234567890'); expect(gaiaNumber('Gaia DR4 1234567890')).toBe('1234567890'); expect(gaiaNumber('123456789')).toBeNull(); expect(gaiaNumber('HIP 71683')).toBeNull(); expect(gaiaNumber('12345678901a')).toBeNull();
  });
});

describe('COS-04c: names', () => {
  it('a star without a name is called by its number; one that DR4 does not give gets none', () => {
    const relation = meta.temperature.relation.points; const f = (i, gaia) => starFacts(full.starAt(i), full.entryAt(i), i, relation, gaia);
    expect(f(unnamed, { id: ids.at(unnamed), state: null })).toMatchObject({ title: `Gaia DR4 ${ids.at(unnamed)}`, subtitle: 'No common name · catalogued by Gaia DR4', gaiaId: ids.at(unnamed) });
    for (const e of names.entries) if (!e.gaiaDr4) { const g = f(e.i, { id: ids.at(e.i), state: null }); expect(g.gaiaId).toBeNull(); expect(g.subtitle).toBeNull(); expect(g.title).not.toMatch(/Gaia/); }
    expect(f(full.byName('Sirius')).title).toBe('Sirius');
  });

  it('a star with planets has the host name of the archive; the other names stand under "Also"', () => {
    const both = (n) => { const t = starTitle(entry(n)); return [t.text, otherNames(entry(n), t)]; };
    expect(both('GJ 436')).toEqual(['GJ 436', ['Ross 905', 'HIP 57087']]); expect(both('GJ 486')).toEqual(['GJ 486', ['Wolf 437', 'HIP 62452']]);
    expect(both('GJ 581')[0]).toBe('GJ 581'); expect(both('AU Mic')[0]).toBe('AU Mic'); expect(both('HD 20794')).toEqual(['HD 20794', ['e Eridani', 'GJ 139', 'HIP 15510']]);
    expect(both('Wolf 359')).toEqual(['Wolf 359', ['CN Leo', 'GJ 406']]); expect(both('Lalande 21185')).toEqual(['Lalande 21185', ['HD 95735', 'GJ 411', 'HIP 54035']]);
    expect(both('Proxima Cen')[0]).toBe('Proxima Centauri'); expect(both('alf Tau')[0]).toBe('Aldebaran'); expect(both('tau Cet')[0]).toBe('Tau Ceti');
  });

  it('for every star with planets', () => {
    const hosts = names.entries.filter((e) => e.planets?.length); const kinds = {};
    for (const e of hosts) { const t = starTitle(e); kinds[t.kind] = (kinds[t.kind] ?? 0) + 1; if (t.kind === 'host') expect(t.raw).toBe(archiveHostName(e)); }
    expect(kinds).toEqual({ IAU: 78, host: 993, traditional: 14 });
  });
});

describe('COS-04c: in the page', () => {
  const ready = async (options) => { const s = await start({ seen: true, ...options }); s.p.tick(); await s.app.loaded; for (let i = 0; i < 60; i += 1) s.p.tick(); return s; };
  const asked = (runtime) => runtime.asked.filter((n) => n === 'cosmos-ids.bin').length;

  it('the opening, the stars with names and the diagram do not ask for the numbers; a star without a name does, once', async () => {
    const cinematic = await start(); for (let i = 0; i < 400; i += 1) cinematic.p.tick(); await cinematic.app.loaded; expect(cinematic.app.opening.done).toBe(true); expect(asked(cinematic.runtime)).toBe(0); cinematic.app.destroy();
    const { p, app, runtime } = await ready(); app.choose(0); app.choose(full.byName('Sirius')); p.$('cosmosSearch').value = 'GJ 436'; p.$('cosmosSearch').fire('input'); p.$('cosmosSearch').value = names.entries.find((e) => e.gaiaDr4).gaiaDr4; p.$('cosmosSearch').fire('input'); await settle(); expect(asked(runtime)).toBe(0);
    app.choose(unnamed); expect(p.$('cosmosStarName').textContent).toBe('Gaia DR4 …'); expect(p.$('cosmosStarType').textContent).toBe(NO_NAME); expect(p.$('cosmosStarCopy').hidden).toBe(true); await settle();
    expect(p.$('cosmosStarName').textContent).toBe(`Gaia DR4 ${ids.at(unnamed)}`); expect(p.$('cosmosStarFly').textContent).toBe('Fly to this star');
    app.choose(null); app.choose(unnamed); await settle(); expect(asked(runtime)).toBe(1);
    p.$('cosmosStarCopy').fire('click'); await settle(); expect(p.win.copied).toEqual([ids.at(unnamed)]); expect(p.$('cosmosStarCopy').textContent).toBe('Copied');
    app.choose(0); expect(p.$('cosmosStarCopy').textContent).toBe('Copy Gaia ID'); p.win.copyRefused = true; p.$('cosmosStarCopy').fire('click'); await settle(); expect(p.$('cosmosStarCopy').textContent).toContain('not allowed');
    app.choose(full.byName('Sirius')); expect(p.$('cosmosStarCopy').hidden).toBe(true); app.destroy();
  });

  it('the search finds any star by its number, also one without a name', async () => {
    const { p, app, runtime } = await ready(); const input = p.$('cosmosSearch'); const list = p.$('cosmosSuggestions'); const type = (text) => { input.value = text; input.fire('input'); };
    type(ids.at(unnamed).slice(0, 9)); await settle(); expect(asked(runtime)).toBe(0);
    type(ids.at(unnamed)); expect(list.children[0].children[0].textContent).toContain('Loading'); await settle(); expect(asked(runtime)).toBe(1);
    expect(list.children).toHaveLength(1); expect(list.children[0].children[0].textContent).toBe(`Gaia DR4 ${ids.at(unnamed)}`); input.fire('keydown', { key: 'Enter' }); expect(app.chosen.i).toBe(unnamed);
    type(`Gaia DR4 ${ids.at(300000)}`); input.fire('keydown', { key: 'Enter' }); expect(app.chosen.i).toBe(300000);
    type('1234567890123'); expect(list.children[0].children[0].textContent).toBe('No star with this Gaia DR4 number in the data'); app.destroy();
  });

  it('a failed request is said, and made again at the next need; nothing comes back after the end', async () => {
    let fails = true; const { p, app, runtime } = await ready({ fail: (n) => n === 'cosmos-ids.bin' && fails }); app.choose(unnamed); await settle();
    expect(p.$('cosmosStarAlso').textContent).toContain('could not be loaded'); expect(asked(runtime)).toBe(1); fails = false; app.choose(unnamed); await settle(); expect(p.$('cosmosStarName').textContent).toBe(`Gaia DR4 ${ids.at(unnamed)}`); app.destroy();
    const late = await ready(); late.app.choose(unnamed); late.app.destroy(); await settle(); expect(late.app.ids).toBeNull(); expect(late.p.$('cosmosStarName').textContent).toBe('Gaia DR4 …');
  });

  it('on a phone a star beyond its set is listed, not opened; the source of the year is said', async () => {
    const { p, app } = await ready({ small: true }); p.$('cosmosSearch').value = ids.at(300000); p.$('cosmosSearch').fire('input'); await settle(); const row = p.$('cosmosSuggestions').children[0]; expect(row.children[1].textContent).toContain('load all the stars first'); p.$('cosmosSearch').fire('keydown', { key: 'Enter' }); expect(app.chosen).toBeNull(); app.destroy();
    const html = file('living-cosmos-v1.html').toString(); expect(html).toContain('Discovery year as listed in the NASA Exoplanet Archive'); expect(html + file('src/cosmos/cosmos-star.js')).not.toContain('Unnamed star');
  });
});
