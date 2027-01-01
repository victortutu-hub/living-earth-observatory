// COS-V2-26: main is what the site has: the deploy archive holds Living Cosmos v2 and the first page with its entrance, or it is not made; the data stay apart.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEPLOY_ROOTS, checkImportGraph, isExcluded, publicPageProblems, splitExcluded } from '../tools/build-deploy.mjs';
import { DATA_FOLDERS, localData } from '../tools/cosmos-v2/data-home.mjs';
import { sortOut } from '../tools/compare-site.mjs';
import { fileOf } from '../tools/dev-server.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url)); const at = (f) => path.join(ROOT, f);
const walk = (d) => (fs.statSync(at(d)).isDirectory() ? fs.readdirSync(at(d)).flatMap((n) => walk(`${d}/${n}`)) : [d]);
const all = DEPLOY_ROOTS.flatMap(walk).map((n) => ({ path: n, data: /\.(m?js|html|css|json)$/.test(n) ? fs.readFileSync(at(n)) : Buffer.alloc(0) })); const archive = (extra = {}) => new Map([...splitExcluded(all).kept.map((e) => [e.path, e.data]), ...Object.entries(extra)]);

describe('COS-V2-26 the deploy archive', () => {
  const good = archive(); const first = good.get('index.html').toString('utf8');
  it('made from this tree: v2 at the public address, the first page with the entrance, every import there, no data', () => { expect(publicPageProblems(good)).toEqual([]); expect(checkImportGraph(good).errors).toEqual([]); });
  it('with the page of v1 in the place of v2 it is refused', () => { expect(publicPageProblems(archive({ 'living-cosmos.html': fs.readFileSync(at('living-cosmos-v1.html')) }))).toEqual(expect.arrayContaining(['living-cosmos.html is not Living Cosmos v2', 'living-cosmos.html is the page of v1'])); });
  it('without the page it is refused', () => { const m = archive(); m.delete('living-cosmos.html'); expect(publicPageProblems(m)[0]).toBe('living-cosmos.html is not Living Cosmos v2'); });
  it('with a first page without the entrance it is refused, whatever part is missing', () => { for (const part of ['id="cosmosEnter"', './src/cosmos-v2/entry/entry.css', './src/cosmos-v2/entry/portal-entry.js']) { expect(first).toContain(part); expect(publicPageProblems(archive({ 'index.html': Buffer.from(first.replace(part, '')) }))).toEqual([expect.stringMatching(/^index\.html has no entrance into Living Cosmos/)]); } });
  it('with a page that reads the data of this machine it is refused', () => { const p = good.get('living-cosmos.html').toString('utf8').replace('./assets/cosmos-v2/stars/files.json', './tmp/cos-v2-15/data/files.json'); expect(publicPageProblems(archive({ 'living-cosmos.html': Buffer.from(p) }))).toEqual(['Living Cosmos does not read its data from assets/cosmos-v2/']); });
  it('with the data, or with anything only v1 uses, it is refused', () => { for (const n of ['assets/cosmos-v2/stars/pack-1.0123456789abcdef.bin', 'tmp/x.json', 'src/cosmos/cosmos-scene.js', 'living-cosmos-v1.html']) expect(publicPageProblems(archive({ [n]: Buffer.from('x') }))).toEqual([`${n} must not be in the archive`]); });
  it('the tool asks this before it writes anything', () => { const s = fs.readFileSync(at('tools/build-deploy.mjs'), 'utf8'); const main = s.slice(s.indexOf('function main(')); expect(main.indexOf('publicPageProblems(')).toBeGreaterThan(0); expect(main.indexOf('publicPageProblems(')).toBeLessThan(main.indexOf('fs.writeFileSync(zipPath')); });
  it('what is left out of src/cosmos/ is exactly what no public page asks for', () => { const asked = new Set(checkImportGraph(good).reached); for (const n of walk('src/cosmos')) expect(isExcluded(n), n).toBe(!asked.has(n)); });
});

describe('COS-V2-26 the data on this machine', () => {
  it('the local servers answer the public place from the builds', () => { for (const [folder, from] of Object.entries(DATA_FOLDERS)) expect(localData(ROOT, `assets/cosmos-v2/${folder}/files.json`)).toBe(`${from}/files.json`); expect(fileOf(ROOT, '/assets/cosmos-v2/stars/files.json')).toEqual({ rel: 'assets/cosmos-v2/stars/files.json', file: path.resolve(ROOT, 'tmp/cos-v2-15/data/files.json') }); expect(localData(ROOT, 'assets/cosmos-v2/NOTICE.txt')).toBe('NOTICE.md'); });
  it('nothing else, and nothing outside them', () => { for (const p of ['assets/cosmos/x.json', 'assets/cosmos-v2/other/a', 'assets/cosmos-v2/stars/../../x', 'assets/cosmos-v2/stars/', 'assets/cosmos-v2/constructor/a']) expect(localData(ROOT, p), p).toBeNull(); expect(fileOf(ROOT, '/assets/cosmos-v2/stars/%2e%2e/x')).toBeNull(); });
  it('a copy of the site that has them is served as it is', () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cos26-')); fs.mkdirSync(path.join(dir, 'assets/cosmos-v2/stars'), { recursive: true }); expect(localData(dir, 'assets/cosmos-v2/stars/files.json')).toBeNull(); fs.rmSync(dir, { recursive: true }); });
  it('they are not in git', () => { expect(execFileSync('git', ['ls-files', '--', 'assets/cosmos-v2', 'tmp'], { cwd: ROOT, encoding: 'utf8' })).toBe(''); });
});

describe('COS-V2-26 the comparison with the site', () => {
  it('identical, different, missing; an answer that is neither is not taken for one of them', () => { expect(sortOut({ a: '1', b: '2', c: '3', d: '4' }, new Map([['a', { status: 200, hash: '1' }], ['b', { status: 200, hash: 'x' }], ['c', { status: 404, hash: 'y' }], ['d', { status: 503, hash: '4' }]]))).toEqual({ identical: ['a'], different: ['b'], missing: ['c'], unclear: ['d'] }); });
});
