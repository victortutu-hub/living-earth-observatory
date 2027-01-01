// COS-V2-24: which files the public page Living Cosmos is made of, and what is different in them on the public site. Used by launch-pack.mjs (the archives) and, at the launch of the entrance, by
// tools/build-deploy.mjs. Pure, but for the reading of the data. Local only, explicitly invoked.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { checkImportGraph } from '../build-deploy.mjs';
import { tokenize } from '../check-import-urls.mjs';

/** The public address of the page; in the repository that name is still the page of v1, which is never shipped. */
export const SOURCE_PAGE = 'living-cosmos-v2.html'; export const PUBLIC_PAGE = 'living-cosmos.html';
/** Where the data are on the site: config.js PUBLISHED gets this; nothing else knows it. */
export const DATA_HOME = 'assets/cosmos-v2/';
/** The folders of DATA_HOME and the builds they come from, each with its own files.json. */
export const DATA_FOLDERS = Object.freeze({ stars: 'tmp/cos-v2-15/data', constellations: 'tmp/cos-v2-16/data', diagram: 'tmp/cos-v2-17/data', sky: 'tmp/cos-v2-19/data', names: 'tmp/cos-v2-20/data' });
const NOINDEX = '  <meta name="robots" content="noindex">\n';
/** What changes in a file on the way to the site: [what is there exactly once, what takes its place]. */
export const CHANGES = Object.freeze({
  [SOURCE_PAGE]: [
    ['<title>Living Cosmos v2 · the Sun among its neighbours (local, not published)</title>', '<title>Living Cosmos · the Sun among its neighbours</title>'],
    ['./tmp/cos-v2-15/data/files.json', `./${DATA_HOME}stars/files.json`],
    [' Local only: not linked from any page, not in the deploy archive (tools/build-deploy.mjs).', ''],
  ],
  'src/cosmos-v2/app/config.js': [['const PUBLISHED = null;', `const PUBLISHED = '${DATA_HOME}';`]],
  'src/config/observatory-registry.js': [[`'./${SOURCE_PAGE}'`, `'./${PUBLIC_PAGE}'`, { may: true }]], // the files of before the launch do not have it
  'src/cosmos-v2/entry/portal-entry.js': [[`'../../../${SOURCE_PAGE}'`, `'../../../${PUBLIC_PAGE}'`]],
});
/** files: Map path -> Buffer, as in the repository. Returns the same as they are on the site. indexed: search engines may list the page (from stage 2 on). */
export function publicFiles(files, { indexed = false } = {}) {
  const out = new Map();
  for (const [name, data] of files) {
    if (name === PUBLIC_PAGE) continue; // the page of v1
    let text = null; for (const [from, to, { may = false } = {}] of CHANGES[name] ?? []) { text ??= data.toString('utf8'); const n = text.split(from).length - 1; if (may && n === 0) continue; if (n !== 1) throw new Error(`${name}: "${from.slice(0, 60)}" is there ${n} times, not once`); text = text.replace(from, () => to); }
    if (name === SOURCE_PAGE) { if (text.split(NOINDEX).length !== 2) throw new Error(`${name}: the robots line is not there once`); if (indexed) text = text.replace(NOINDEX, ''); }
    out.set(name === SOURCE_PAGE ? PUBLIC_PAGE : name, text === null ? data : Buffer.from(text, 'utf8'));
  }
  return out;
}
/** new URL('<a file>', import.meta.url) of anything but a module: what a module reads from beside itself. */
function besides(source) {
  const t = tokenize(source); const found = []; t.forEach((x, i) => { if (x.type === 'word' && x.value === 'URL' && t[i - 1]?.value === 'new' && t[i + 2]?.type === 'string' && t[i + 3]?.value === ',' && t[i + 4]?.value === 'import' && /\.[a-z0-9]+$/.test(t[i + 2].value) && !/\.(m?js|html|md)$/.test(t[i + 2].value)) found.push(t[i + 2].value); }); return found;
}
/** The files the page asks for, followed from the page itself: modules (also those asked for later and the workers), what they read from beside them, the pictures of "Watch", the licence of three. */
export function filesOfPage(files, page = PUBLIC_PAGE) {
  const html = files.get(page).toString('utf8'); const inScripts = [...html.matchAll(/\.src = '(\.\/[^']+\.js)'/g)].map((m) => `<link rel="modulepreload" href="${m[1]}">`).join(''); // the entrance, put in by the page's own script
  const graph = checkImportGraph(new Map(files).set(page, Buffer.from(html + inScripts)), [page], { exclude: [] }); const errors = graph.errors.filter((e) => !e.startsWith('declared exception')); if (errors.length) throw new Error(errors.join('\n'));
  const names = new Set([page, ...graph.reached, 'lib/three@0.185.1/LICENSE']);
  for (const m of graph.reached) if (m.startsWith('src/')) for (const b of besides(files.get(m).toString('utf8'))) names.add(path.posix.join(path.posix.dirname(m), b));
  for (const n of files.keys()) if (n.startsWith('src/cosmos-v2/images/')) names.add(n);
  for (const n of names) if (!files.has(n)) throw new Error(`${n} is asked for and is not there`); for (const n of names) if (/^(dev|tests|tools|tmp|docs)\//.test(n) || /(^|\/)\.env/.test(n)) throw new Error(`${n} must not be published`);
  return [...names].sort();
}
/**
 * What the entrance changes on the site. now: the deployed files of the branch; was: those of main; both as publicFiles gives them. online: Map path -> SHA-256 of what stage 1 put there.
 * Returns { fresh: what is uploaded, back: what puts the files of before in their place, added: files that were not on the site }. What main has of Living Cosmos is on the site only if stage 1 put it there.
 * page: the page whose files must all be there afterwards.
 */
export function entranceFiles({ now, was, online, hash, page = 'index.html' }) {
  const there = (n) => online.has(n) || (was.has(n) && !n.startsWith('src/cosmos-v2/')); const fresh = new Map(); const back = new Map(); const added = [];
  for (const [n, data] of now) { if (online.has(n) ? online.get(n) === hash(data) : there(n) && was.get(n).equals(data)) continue; fresh.set(n, data); if (there(n)) back.set(n, was.get(n)); else added.push(n); }
  const graph = checkImportGraph(now, [page], { exclude: [] }); const css = [...now.get(page).toString('utf8').matchAll(/<link rel="stylesheet" href="\.\/([^"?]+)/g)].map((m) => m[1]); for (const n of [...graph.reached, ...css]) if (!there(n) && !fresh.has(n)) throw new Error(`${n}: ${page} asks for it and it would not be on the site`);
  for (const [n, d] of back) if (online.has(n) && online.get(n) !== hash(d)) throw new Error(`${n}: what stage 1 put there is not what main gives`);
  return { fresh, back, added };
}
/**
 * COS-V2-25: what a newer page changes on the site after stage 1. now: Map path -> Buffer, the files of the page (launch-pack.mjs first()); online: Map path -> Buffer, those stage 1 put there (7-page.zip).
 * Returns { fresh: what is uploaded, back: the files of stage 1 it takes the place of, added, unused: files of before that nothing asks for any more (they stay) }. The lists of the data must be the same: the data are not uploaded again.
 */
export function updateFiles({ now, online }) {
  const fresh = new Map(); const back = new Map(); const added = []; for (const [n, data] of now) { const old = online.get(n); if (old?.equals(data)) continue; if (n.startsWith(DATA_HOME) && n.endsWith('/files.json')) throw new Error(`${n}: the data changed: an update of the page cannot bring them`); fresh.set(n, data); if (old) back.set(n, old); else added.push(n); }
  if (!fresh.size) throw new Error('nothing changed since stage 1'); return { fresh, back, added, unused: [...online.keys()].filter((n) => !now.has(n)) };
}
/** The part of NOTICE.md about the data of the page, as a text of its own beside the data. */
export function noticeOf(md) { const m = /## Living Cosmos v2 Data \(COS-V2\)\n[\s\S]*?(?=\n## )/.exec(md.replace(/\r\n/g, '\n')); if (!m) throw new Error('NOTICE.md: the part about Living Cosmos v2 is not there'); return `${m[0].trimEnd()}\n`; }

const short = (b) => crypto.createHash('sha256').update(b).digest('hex').slice(0, 16);
/** star-raw.bin is one file of 397 MB: on the site it is in parts, cut between two records, so that every archive stays under 200 MB (data-files.js reads them as one). */
export const CUT = Object.freeze({ 'star-raw.bin': Object.freeze({ parts: 3, record: 64 }) });
/**
 * The data as they go to the site: { entries: [{ path, key (its name in the list), bytes, read() }], lists: Map path -> Buffer (the files.json) }. Only what files.json names is taken; each file is checked
 * against the hash in its name. root: of the repository.
 */
export function publicData(root, { folders = DATA_FOLDERS, cut = CUT, check = true } = {}) {
  const entries = []; const lists = new Map();
  for (const [folder, from] of Object.entries(folders)) {
    const dir = path.join(root, from); const list = JSON.parse(fs.readFileSync(path.join(dir, 'files.json'), 'utf8')); const files = {};
    for (const [key, e] of Object.entries(list.files)) {
      const file = path.join(dir, e.file); if (fs.statSync(file).size !== e.bytes) throw new Error(`${e.file}: not of the length files.json gives`);
      const whole = check || cut[key] ? fs.readFileSync(file) : null; if (check) { const hash = short(e.raw === undefined ? whole : zlib.gunzipSync(whole)); if (!e.file.includes(`.${hash}.`)) throw new Error(`${e.file}: its content is not that of its name (${hash})`); }
      if (!cut[key]) { files[key] = e; entries.push({ path: `${DATA_HOME}${folder}/${e.file}`, key, folder, bytes: e.bytes, read: () => fs.readFileSync(file) }); continue; }
      const { parts, record } = cut[key]; const size = Math.ceil(e.bytes / record / parts) * record; const made = [];
      for (let at = 0; at < e.bytes; at += size) { const bytes = Math.min(size, e.bytes - at); const name = `${key.replace(/\.bin$/, '')}.${short(whole.subarray(at, at + bytes))}.bin`; const start = at; made.push({ file: name, bytes }); entries.push({ path: `${DATA_HOME}${folder}/${name}`, key: `${key}#${made.length}`, folder, bytes, read() { const b = Buffer.alloc(bytes); const h = fs.openSync(file, 'r'); try { fs.readSync(h, b, 0, bytes, start); } finally { fs.closeSync(h); } return b; } }); }
      files[key] = { file: e.file, bytes: e.bytes, parts: made };
    }
    const same = JSON.stringify(files) === JSON.stringify(list.files); lists.set(`${DATA_HOME}${folder}/files.json`, Buffer.from(JSON.stringify({ ...list, build: same ? list.build : short(Buffer.from(JSON.stringify(files))), files })));
  }
  return { entries, lists };
}
/** Which archive a file of the data goes into. Every depth is in the same packs (they are cut by regions of the sky), so 200 and 300 pc cannot be apart. */
export const ARCHIVES = Object.freeze(['1-data-first-view', '2-data-stars-all-depths', '3-data-values-a', '4-data-values-b', '5-data-values-c', '6-data-gaia-numbers']);
export function archiveOf({ key }) { const m = /^star-raw\.bin#(\d)$/.exec(key); if (m) return ARCHIVES[1 + Number(m[1])]; if (/^pack-\d+\.bin$/.test(key)) return ARCHIVES[1]; return ['gaia-index.bin', 'tiles-check.bin', 'removed.bin'].includes(key) ? ARCHIVES[5] : ARCHIVES[0]; }
