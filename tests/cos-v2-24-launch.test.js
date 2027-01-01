// COS-V2-24: the star under a finger; the files, the archives and the check of the launch.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AIM, DIRECT, OFFER_MOST, fingerMeant } from '../src/cosmos-v2/engine/aim.js';
import { CLEAR_PX, LIST_W_PX, ROW_PX, createFingerChoice, marksOf, placeList, shortName } from '../src/cosmos-v2/app/finger-choice.js';
import { FILES_FORMAT, createDataFiles } from '../src/cosmos-v2/app/data-files.js';
import { INITIAL_SOURCE_STATUS, SOURCE_DEFINITIONS } from '../src/config/source-registry.js';
import { OBSERVATORY_REGISTRY } from '../src/config/observatory-registry.js';
import { createTextureAdapter } from '../src/gateway/adapters/texture-adapter.js';
import { ARCHIVES, CHANGES, CUT, DATA_FOLDERS, DATA_HOME, PUBLIC_PAGE, SOURCE_PAGE, archiveOf, entranceFiles, filesOfPage, noticeOf, publicData, publicFiles } from '../tools/cosmos-v2/launch-files.mjs';
import { asks, wrongWith } from '../tools/cosmos-v2/launch-check.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url)); const text = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8'); const star = (k, x, y, mag, ring = false) => ({ k, x, y, mag, ring });

describe('COS-V2-24 what a finger means', () => {
  it('alone: opened; nothing there: null', () => { const s = star(1, 5, 5, 7); expect(fingerMeant([s, star(2, 200, 0, 1)], 0, 0)).toEqual({ open: s }); expect(fingerMeant([star(2, 200, 0, 1)], 0, 0)).toBeNull(); expect(fingerMeant([star(3, 0, 0, 9)], 0, 0)).toBeNull(); });
  it('ten times brighter than every other and near: opened; farther, or less bright: offered', () => {
    const faint = star(2, -4, 0, 6); const bright = (x, mag) => star(1, x, 0, mag); expect(fingerMeant([faint, bright(8, 6 - DIRECT.clear)], 0, 0).open.k).toBe(1); expect(fingerMeant([faint, bright(8, 6.1 - DIRECT.clear)], 0, 0).offer).toHaveLength(2); expect(fingerMeant([faint, bright(DIRECT.near + 1, 1)], 0, 0).offer.map((s) => s.k)).toEqual([1, 2]);
  });
  it('the offer: the near, the bright and the named first, never more than three pages', () => { const l = Array.from({ length: 30 }, (_, i) => star(i, i / 2, 0, 5)); const { offer } = fingerMeant(l, 0, 0, { named: (k) => k === 7 }); expect(offer).toHaveLength(OFFER_MOST); expect(offer[0].k).toBe(7); expect(offer[1].k).toBe(0); });
  it('a star not lit yet is not offered; a ring under the finger comes first', () => { expect(fingerMeant([star(1, 0, 0, 5), star(2, 3, 0, 5)], 0, 0, { lit: (k) => k === 2 }).open.k).toBe(2); expect(fingerMeant([star(1, 6, 0, 2), star(2, 7, 0, 3), star(3, 1, 0, 12, true)], 0, 0).offer[0].k).toBe(3); });
  it('the circle stays that of a fingertip', () => { expect(AIM.finger.reach).toBe(22); });
});

describe('COS-V2-24 the list beside the finger', () => {
  it('whole on the screen and clear of the finger, wherever it presses', () => {
    for (const [width, height] of [[390, 844], [360, 640], [844, 390]]) for (let x = 0; x <= width; x += 13) for (let y = 0; y <= height; y += 17) { const [w, h] = [LIST_W_PX, 10 + 4 * ROW_PX]; const p = placeList({ x, y, w, h, width, height }); const at = `${width}x${height} ${x},${y} ${p.side}`; expect(p.x >= 0 && p.y >= 0 && p.x + w <= width && p.y + h <= height, at).toBe(true); if (p.side !== 'none') expect(Math.hypot(Math.max(p.x - x, 0, x - p.x - w), Math.max(p.y - y, 0, y - p.y - h)), at).toBeGreaterThanOrEqual(CLEAR_PX - 1); if (height > 600) expect(p.side, at).not.toBe('none'); }
  });
  it('goes where it covers the least of the page', () => { const o = { x: 195, y: 420, w: 264, h: 200, width: 390, height: 844 }; expect(placeList(o).side).toBe('over'); expect(placeList({ ...o, taken: [{ x: 0, y: 200, w: 390, h: 150 }] }).side).toBe('under'); });
  it('a target of 44 px at least', () => { expect(ROW_PX).toBeGreaterThanOrEqual(44); expect(text('living-cosmos-v2.html')).toContain(`.cv2-choice { width: 100%; height: ${ROW_PX}px;`); expect(text('living-cosmos-v2.html')).toContain(`#cv2Choice { position: fixed; box-sizing: border-box; width: ${LIST_W_PX}px;`); });
  it('each star has its number, apart from the others', () => { const m = marksOf([star(1, 100, 100, 1), star(2, 106, 100, 1), star(3, 103, 108, 1)]); expect(m.map((x) => x.label)).toEqual(['1', '2', '3']); for (let i = 0; i < 3; i += 1) for (let j = 0; j < i; j += 1) expect(Math.hypot(m[i].lx - m[j].lx, m[i].ly - m[j].ly)).toBeGreaterThan(10); const same = marksOf([star(1, 5, 5, 1), star(2, 5, 5, 1)]); expect(Math.hypot(same[0].lx - same[1].lx, same[0].ly - same[1].ly)).toBeGreaterThan(10); });
  it('a star without a name has the end of its number', () => { expect(shortName({ name: 'Vega' })).toBe('Vega'); expect(shortName({ sourceId: '149311140729644160' })).toBe('Gaia …644160'); expect(shortName({ hip: 50191 })).toBe('HIP 50191'); expect(shortName({})).toBe('Star without a name'); });
  it('a touch on a name opens that star; outside, Esc and "More" do what they say', async () => {
    const on = {}; const node = (tag) => ({ tag, children: [], attrs: {}, style: {}, on: {}, textContent: '', setAttribute(k, v) { this.attrs[k] = v; }, hasAttribute(k) { return k in this.attrs; }, append(...e) { this.children.push(...e); for (const x of e) if (typeof x === 'object') x.up = this; }, replaceChildren(...e) { this.children = e; }, remove() { this.up.children = this.up.children.filter((x) => x !== this); }, addEventListener(k, f) { this.on[k] = f; }, focus() { doc.activeElement = this; }, contains(e) { return e === this || this.children.some((c) => c.contains?.(e)); } });
    const doc = { createElement: node, addEventListener: (k, f) => { on[k] = f; }, activeElement: null }; const root = node('body'); const canvas = node('canvas'); const chosen = []; const c = createFingerChoice({ doc, root, canvas, size: () => ({ width: 390, height: 844 }), taken: () => [], about: () => ({ pc: 10, hip: null }), nameOf: async (k) => (k === 2 ? null : `Star ${k}`), sourceIdOf: async () => '123456789', choose: (k) => chosen.push(k), draw() {} });
    const four = [1, 2, 3, 4].map((k) => star(k, 190 + k, 400, 5)); c.show(four, { x: 190, y: 400 }); await new Promise((r) => { setTimeout(r, 5); }); const box = root.children[0]; expect(box.attrs).toMatchObject({ role: 'group', 'aria-label': '3 stars under your finger. Choose one.' }); expect(doc.activeElement).toBe(box.children[0]); expect(box.children.map((b) => b.attrs['aria-label'] ?? b.textContent)).toEqual(['Star 1, 32.6 light-years away', 'Gaia …456789, 32.6 light-years away', 'Star 3, 32.6 light-years away', 'More stars here']);
    box.children[3].on.click(); expect(c.state.stars.map((s) => s.k)).toEqual([4]); expect(box.children).toHaveLength(2); box.children[1].on.click(); box.children[1].on.click(); expect(chosen).toEqual([2]); expect(c.open).toBe(false); expect(root.children).toHaveLength(0);
    c.show(four, { x: 190, y: 400 }); const e = { target: canvas }; on.pointerdown(e); expect(c.open).toBe(false); expect(c.dismissed(e)).toBe(true); on.pointerdown({ target: canvas }); expect(c.dismissed(e)).toBe(false); expect(chosen).toEqual([2]);
    c.show(four, { x: 190, y: 400 }); let stopped = 0; root.children[0].on.keydown({ key: 'Escape', preventDefault: () => { stopped += 1; }, stopPropagation: () => { stopped += 1; } }); expect(c.open).toBe(false); expect(stopped).toBe(2); expect(doc.activeElement).toBe(canvas);
  });
});

describe('COS-V2-24 a file kept in parts', () => {
  it('a range is asked of the part that holds it, across two when it must', async () => {
    const whole = Uint8Array.from({ length: 100 }, (_, i) => i); const asked = []; const parts = { p1: whole.slice(0, 40), p2: whole.slice(40, 80), p3: whole.slice(80) }; const list = { format: FILES_FORMAT, build: 'x', files: { 'big.bin': { file: 'big', bytes: 100, parts: [{ file: 'p1', bytes: 40 }, { file: 'p2', bytes: 40 }, { file: 'p3', bytes: 20 }] } } };
    const f = createDataFiles({ base: new URL('http://x/d/'), read: async () => list, range: async (url, a, b) => { const n = url.pathname.split('/').pop(); asked.push([n, a, b]); return parts[n].slice(a, b).buffer; } }); const get = async (a, b) => [...new Uint8Array(await f.range('big.bin', a, b))];
    for (const [a, b] of [[0, 8], [32, 40], [40, 48], [72, 88], [92, 100], [0, 100]]) expect(await get(a, b)).toEqual([...whole.slice(a, b)]); expect(asked.slice(0, 3)).toEqual([['p1', 0, 8], ['p1', 32, 40], ['p2', 0, 8]]); await expect(f.range('big.bin', 90, 101)).rejects.toThrow(/past its end/);
  });
});

describe('COS-V2-24 the files of the public page', () => {
  const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`])); const repo = new Map([...walk('src'), ...walk('lib/three@0.185.1'), SOURCE_PAGE, PUBLIC_PAGE].map((n) => [n, Buffer.from(fs.readFileSync(path.join(ROOT, n)).toString('latin1').replace(/\r\n/g, '\n'), 'latin1')]));
  const site = publicFiles(repo); const names = filesOfPage(site); const html = site.get(PUBLIC_PAGE).toString();
  it('the page has its public name, no trace of the local one, and is not indexed until the entrance', () => { expect(site.has(SOURCE_PAGE)).toBe(false); expect(html).toContain('<title>Living Cosmos · the Sun among its neighbours</title>'); expect(html).not.toMatch(/tmp\/|not published|Local only/); expect(html).toContain('content="noindex"'); expect(publicFiles(repo, { indexed: true }).get(PUBLIC_PAGE).toString()).not.toContain('noindex'); });
  it('the data have one place, and only config.js and the preload of the page know it', () => { const config = site.get('src/cosmos-v2/app/config.js').toString(); expect(config).toContain(`const PUBLISHED = '${DATA_HOME}';`); expect(text('src/cosmos-v2/app/config.js')).toContain('const PUBLISHED = null;'); for (const n of names) if (/\.(js|html)$/.test(n) && n !== 'src/cosmos-v2/app/config.js') expect(site.get(n).toString().split(DATA_HOME).length - 1, n).toBe(n === PUBLIC_PAGE ? 1 : 0); });
  it('nothing but what the page asks for: no tools, no first-page half, no page of v1', () => { for (const n of names) expect(n).toMatch(/^(living-cosmos\.html|src\/(cosmos-v2|cosmos|core)\/|lib\/three@)/); for (const n of ['entry/portal-entry.js', 'entry/step-back.js', 'entry/place-button.js', 'entry/entry.css']) expect(names).not.toContain(`src/cosmos-v2/${n}`); for (const n of ['entry/page-entry.js', 'entry/return.js', 'app/finger-choice.js', 'data/dark-cloud.json', 'images/journey-light.webp', 'engine/sky-worker.js']) expect(names).toContain(`src/cosmos-v2/${n}`); });
  it('a change that no longer fits stops the package', () => { expect(Object.keys(CHANGES)).toHaveLength(4); expect(() => publicFiles(new Map([[SOURCE_PAGE, Buffer.from('<title>x</title>')]]))).toThrow(/not once/); });
  it('the attributions are a text of their own', () => { const n = noticeOf(text('NOTICE.md')); for (const w of ['CC BY-NC 3.0 IGO', '10.5281/zenodo.8187943', '10.5281/zenodo.10401591', 'CALSPEC', 'NASA Exoplanet Archive', 'No licence found']) expect(n).toContain(w); expect(n.match(/^## /gm)).toHaveLength(1); });
  it.skipIf(!Object.values(DATA_FOLDERS).every((d) => fs.existsSync(path.join(ROOT, d, 'files.json'))))('the data: only what files.json names, the largest in parts on whole records, every archive of its own', () => {
    const { entries, lists } = publicData(ROOT, { check: false }); const l = JSON.parse(lists.get(`${DATA_HOME}stars/files.json`)); const raw = l.files['star-raw.bin']; expect(raw.parts).toHaveLength(CUT['star-raw.bin'].parts); expect(raw.parts.reduce((s, p) => s + p.bytes, 0)).toBe(raw.bytes); for (const p of raw.parts) expect(p.bytes % 64).toBe(0);
    const size = Object.fromEntries(ARCHIVES.map((a) => [a, 0])); for (const e of entries) { size[archiveOf(e)] += e.bytes; expect(e.path).toMatch(/\.[0-9a-f]{16}\.(gz\.)?bin$/); } for (const a of ARCHIVES) { expect(size[a]).toBeGreaterThan(0); expect(size[a]).toBeLessThan(200e6); } expect(new Set(entries.map((e) => e.path)).size).toBe(entries.length);
    for (const [folder, from] of Object.entries(DATA_FOLDERS)) { const named = new Set(Object.values(JSON.parse(text(`${from}/files.json`)).files).map((e) => e.file)); expect(fs.readdirSync(path.join(ROOT, from)).filter((f) => f !== 'files.json' && !named.has(f)), folder).toEqual([]); }
  });
});

describe('COS-V2-24 the entrance', () => {
  it('the registry: a page in development, its route public in the package, its sources known', () => { const r = text('src/config/observatory-registry.js'); expect(r.split(`'./${SOURCE_PAGE}'`)).toHaveLength(2); const o = OBSERVATORY_REGISTRY.find((x) => x.id === 'living-cosmos'); expect(o).toMatchObject({ status: 'development', route: `./${SOURCE_PAGE}` }); expect(o.sources.map((s) => SOURCE_DEFINITIONS[s].provenance)).toEqual(['observed', 'observed', 'reconstructed', 'reported']); for (const s of o.sources) expect(INITIAL_SOURCE_STATUS[s].state).toBe('declared'); expect(o.roadmap.criteria.filter((c) => !c.done).map((c) => c.id)).toEqual(['mobile', 'measured-performance']); const f = (d) => publicFiles(new Map([['src/config/observatory-registry.js', Buffer.from(d)]])).get('src/config/observatory-registry.js').toString(); expect(f(r)).toContain(`route: './${PUBLIC_PAGE}'`); expect(f('before')).toBe('before'); });
  it('a picture for the gates that is ready while nothing is drawn waits, the last one only, and is gone with the page', async () => {
    const put = []; const gl = new Proxy({}, { get: (_, k) => (k === 'texImage2D' ? (...a) => { put.push(a.at(-1)); } : /^[A-Z0-9_]+$/.test(String(k)) ? 1 : () => ({})) }); let n = 0;
    const make = () => createTextureAdapter({ slot: { id: 'a', index: 0, gateway: { adapter: 'x', material: 'x' } }, gl, atlasStatus: { setStatus() {} }, seedFallback() {}, loadTexture: async ({ texture, uploadTexture }) => { n += 1; uploadTexture(gl, texture, `picture ${n}`); return { loaded: true, state: 'live' }; } }); const a = make(); const start = put.length;
    await a.ensureLoaded('intent'); expect(put.slice(start)).toEqual(['picture 1']); a.holdUploads(true); await a.ensureLoaded('again', { forceRefresh: true }); await a.ensureLoaded('again', { forceRefresh: true }); expect(a.loaded).toBe(true); expect(put.slice(start)).toEqual(['picture 1']); a.holdUploads(false); a.holdUploads(false); expect(put.slice(start)).toEqual(['picture 1', 'picture 3']);
    a.holdUploads(true); await a.ensureLoaded('again', { forceRefresh: true }); a.dispose(); a.holdUploads(false); expect(put.slice(start)).toHaveLength(2); expect(text('src/gateway/portal-renderer.js')).toContain('if (!disposed) assets.holdUploads(suspended);');
  });
});

describe('COS-V2-24 the package of the entrance', () => {
  const sha = (b) => createHash('sha256').update(b).digest('hex'); const m = (o) => new Map(Object.entries(o).map(([k, v]) => [k, Buffer.from(v)])); const first = '<link rel="stylesheet" href="./src/cosmos-v2/entry/entry.css"><script type="module" src="./src/cosmos-v2/entry/portal-entry.js"></script>';
  const was = m({ 'index.html': 'old', 'src/a.js': 'a', 'src/r.js': 'r1', 'src/cosmos-v2/entry/entry.css': 'c', 'src/cosmos-v2/entry/portal-entry.js': '', 'src/cosmos-v2/app/main.js': 'm', [PUBLIC_PAGE]: 'noindex' }); const online = new Map([['src/cosmos-v2/app/main.js', sha('m')], [PUBLIC_PAGE, sha('noindex')]]); const now = new Map([...was, ...m({ 'index.html': first, 'src/r.js': 'r2', [PUBLIC_PAGE]: 'indexed' })]);
  it('what main has of Living Cosmos and stage 1 did not upload goes up with the entrance, though it did not change', () => { const p = entranceFiles({ now, was, online, hash: sha }); expect([...p.fresh.keys()].sort()).toEqual(['index.html', PUBLIC_PAGE, 'src/cosmos-v2/entry/entry.css', 'src/cosmos-v2/entry/portal-entry.js', 'src/r.js']); expect(p.added).toEqual(['src/cosmos-v2/entry/entry.css', 'src/cosmos-v2/entry/portal-entry.js']); });
  it('the way back holds the files of before, and only those that were on the site', () => { const { back } = entranceFiles({ now, was, online, hash: sha }); expect(Object.fromEntries([...back].map(([k, v]) => [k, v.toString()]))).toEqual({ 'index.html': 'old', 'src/r.js': 'r1', [PUBLIC_PAGE]: 'noindex' }); });
  it('stops when stage 1 was made from other files', () => { expect(() => entranceFiles({ now, was, online: new Map([...online, [PUBLIC_PAGE, 'x']]), hash: sha })).toThrow(/stage 1/); });
});

describe('COS-V2-24 the check after the upload', () => {
  const body = Buffer.from('0123456789abcdef'); const sha = (b) => createHash('sha256').update(b).digest('hex'); const f = { path: 'assets/cosmos-v2/stars/a.0123456789abcdef.bin', bytes: 16, sha256: sha(body) }; const good = { 'cache-control': 'public, max-age=31536000, immutable', 'content-type': 'application/octet-stream' }; const r = (status, h, b = body) => ({ status, headers: new Headers(h), body: b });
  it('good answers pass', () => { expect(wrongWith(f, r(200, good))).toEqual([]); expect(wrongWith(f, r(206, { ...good, 'content-range': 'bytes 0-3/16' }, body.subarray(0, 4)), { start: 0, end: 4, sha256: sha(body.subarray(0, 4)) })).toEqual([]); expect(wrongWith({ path: 'living-cosmos.html', bytes: 16, sha256: sha(body) }, r(200, { 'cache-control': 'no-cache' }))).toEqual([]); });
  it('each thing that is wrong is said', () => { expect(wrongWith(f, r(404, {}))[0]).toMatch(/404/); expect(wrongWith(f, r(200, { ...good, 'content-encoding': 'br' }))[0]).toMatch(/compressed/); expect(wrongWith(f, r(200, {}))[0]).toMatch(/Cache-Control/); expect(wrongWith(f, r(200, good, Buffer.from('x')))[0]).toMatch(/SHA-256/); expect(wrongWith(f, r(200, good), { start: 0, end: 4, sha256: '' })[0]).toMatch(/200 instead of 206/); expect(wrongWith({ path: 'a.js', bytes: 16, sha256: sha(body) }, r(200, { 'cache-control': 'max-age=99' }))[0]).toMatch(/Cache-Control/); });
  it('a large file is asked for by samples, a small one whole', () => { expect(asks({ path: 'x.bin', bytes: 9e6, samples: [1, 2, 3] })).toEqual([1, 2, 3]); expect(asks({ ...f, bytes: 17 })).toEqual([null, { start: 0, end: 16 }]); expect(asks(f)).toEqual([null]); expect(asks({ path: 'a.js', bytes: 5 })).toEqual([null]); });
});
