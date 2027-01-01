// COS-V2-24: writes the archives of the launch of Living Cosmos in releases/cosmos-v2-launch/ (git ignored), for cPanel. Nothing is uploaded. docs/cosmos-v2-launch.md says what is done with them.
//   node tools/cosmos-v2/launch-pack.mjs --stage 1            the page and its data, with no link from any page (on main)
//   node tools/cosmos-v2/launch-pack.mjs --stage 3 --name 9-front-page --since <commit>     COS-V2-26: the deployed files that changed since that commit, which the site has; and the archive that takes them back, its files
//                                                             read from the site itself (GET only, --base <address>). It stops when the site has anything else than that commit. (Stages 2 and update were made by COS-V2-25.)
//   --out <folder>   another folder; an archive that exists is never overwritten
// The code comes from git HEAD (LF), never from the working tree; the data from tmp/, only what their files.json name, each checked against the hash in its name.
// Beside each archive: <name>.zip.sha256. For launch-check.mjs: stage-<n>.manifest.json (path, bytes, SHA-256, samples of the large files; was: the SHA-256 of the file it takes the place of; needs: files that must be on the site before).
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DEPLOY_ROOTS, buildZip, isExcluded, readHeadFiles, sha256, zipLayout } from '../build-deploy.mjs';
import { readZipEntries } from '../lib/zip-read.mjs';
import { ARCHIVES, DATA_HOME, PUBLIC_PAGE, archiveOf, filesOfPage, noticeOf, publicData, updateFiles } from './launch-files.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url))); const arg = (n, d = null) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const OUT = path.resolve(ROOT, arg('out', 'releases/cosmos-v2-launch')); export const MOST = 200 * 1024 * 1024; const LARGE = 2 * 1024 * 1024; const SAMPLE = 65536; const AT_ONCE = 3;
const git = (...a) => { const r = spawnSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 }); if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`); return r.stdout; };
/** One line of the manifest. */
export function lineOf(name, data) { const samples = data.length > LARGE ? [0, Math.floor((data.length - SAMPLE) / 2), data.length - SAMPLE].map((start) => ({ start, end: start + SAMPLE, sha256: sha256(data.subarray(start, start + SAMPLE)) })) : undefined; return { path: name, bytes: data.length, sha256: sha256(data), ...(samples ? { samples } : {}) }; }
function write(name, files) {
  const names = [...files.keys()].sort(); const zip = buildZip(zipLayout(names), files); if (zip.length > MOST) throw new Error(`${name}: ${zip.length} bytes, over ${MOST}`); const file = path.join(OUT, `${name}.zip`); fs.writeFileSync(file, zip, { flag: 'wx' });
  const back = readZipEntries(fs.readFileSync(file)); if (back.size !== names.length) throw new Error(`${name}: ${back.size} files read back of ${names.length}`); for (const n of names) if (sha256(back.get(n)) !== sha256(files.get(n))) throw new Error(`${name}: ${n} read back differs`);
  fs.writeFileSync(`${file}.sha256`, `${sha256(zip)}  ${name}.zip\n`, { flag: 'wx' }); return { archive: `${name}.zip`, bytes: zip.length, unzipped: names.reduce((s, n) => s + files.get(n).length, 0), sha256: sha256(zip), files: names.map((n) => lineOf(n, files.get(n))) };
}
const headFiles = (roots) => new Map(readHeadFiles(ROOT, roots).map((e) => [e.path, e.data]));
function save(stage, archives, more = {}) {
  const manifest = { format: 'luminomorphism.cosmos-v2-launch/1', stage, commit: git('rev-parse', 'HEAD').trim(), at: new Date().toISOString(), archives: archives.map(({ files, ...a }) => ({ ...a, files: files.length })), files: archives.flatMap((a) => a.files.map((f) => ({ ...f, archive: a.archive }))), ...more };
  fs.writeFileSync(path.join(OUT, `stage-${stage}.manifest.json`), JSON.stringify(manifest, null, 1), { flag: 'wx' }); for (const a of manifest.archives) console.log(`${a.archive.padEnd(46)} ${String(a.bytes).padStart(11)} zip ${String(a.unzipped).padStart(11)} unzipped ${String(a.files).padStart(4)} files`);
  console.log(`stage ${stage}: ${archives.length} archives, ${archives.reduce((s, a) => s + a.bytes, 0)} bytes zipped, ${archives.reduce((s, a) => s + a.unzipped, 0)} unzipped, commit ${manifest.commit.slice(0, 7)}, in ${OUT}`);
}
function clean() { const s = git('status', '--porcelain', '--untracked-files=no'); if (s.trim()) throw new Error(`the working tree differs from HEAD:\n${s}`); }
function first() {
  clean(); const site = headFiles(['src', 'lib', PUBLIC_PAGE]); const names = filesOfPage(site); const app = new Map(names.map((n) => [n, site.get(n)])); const { lists } = publicData(ROOT); // every file of the data is checked here
  for (const [n, b] of lists) app.set(n, b); app.set(`${DATA_HOME}NOTICE.txt`, Buffer.from(noticeOf(headFiles(['NOTICE.md']).get('NOTICE.md').toString('utf8')))); return app;
}
async function stage1() {
  const app = first(); const todo = ARCHIVES.map((_, i) => i); const made = [];
  // each archive of the data in a process of its own, three at once
  const one = (i) => new Promise((ok, no) => { const p = spawn(process.execPath, [fileURLToPath(import.meta.url), '--part', String(i), '--out', OUT], { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'] }); let text = ''; p.stdout.on('data', (d) => { text += d; }); p.on('close', (code) => (code === 0 ? ok(JSON.parse(text)) : no(new Error(`${ARCHIVES[i]}: exit ${code}`)))); });
  await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (todo.length) { const i = todo.shift(); made[i] = await one(i); } }));
  save(1, [...made.map((m) => m), write('7-page', app)]);
}
const manifestOf = (stage) => JSON.parse(fs.readFileSync(path.join(OUT, `stage-${stage}.manifest.json`), 'utf8'));
/** The links to style sheets of a page: path -> what follows the "?". */
const sheets = (html) => new Map([...html.toString('utf8').matchAll(/<link rel="stylesheet" href="\.\/([^"?]+)(?:\?([^"]*))?"/g)].map((m) => [m[1], m[2] ?? null]));
/** COS-V2-26: what changed since a commit the site has, and the way back, taken from the site as it is now. */
async function since(stage, name, commit) {
  clean(); const base = arg('base', 'https://luminomorphism.ro').replace(/\/$/, ''); const head = headFiles(DEPLOY_ROOTS); const old = (n) => { const r = spawnSync('git', ['-c', 'core.autocrlf=false', 'show', `${commit}:${n}`], { cwd: ROOT, maxBuffer: 1 << 28 }); return r.status === 0 ? r.stdout : null; };
  const names = git('diff', '--name-only', commit, 'HEAD', '--', ...DEPLOY_ROOTS).split('\n').filter((n) => n && !isExcluded(n)); const gone = names.filter((n) => !head.has(n)); if (gone.length) throw new Error(`no longer deployed: ${gone.join(', ')}`); const online = new Map();
  for (const n of names) { const r = await fetch(`${base}/${n.split('/').map(encodeURIComponent).join('/')}`, { cache: 'no-store' }); const is = old(n); if (r.status === 404 && !is) continue; const data = Buffer.from(await r.arrayBuffer()); if (r.status !== 200 || !is?.equals(data)) throw new Error(`${n}: the site (status ${r.status}, ${data.length} bytes) does not have the file of ${commit}`); online.set(n, data); }
  const { fresh, back, added } = updateFiles({ now: new Map(names.map((n) => [n, head.get(n)])), online });
  for (const [page, html] of head) if (/^[^/]+\.html$/.test(page)) { const before = sheets(old(page) ?? ''); for (const [css, v] of sheets(html)) if (back.has(css) && before.has(css) && before.get(css) === v) throw new Error(`${page}: ${css} changed and its ?v= did not (browsers keep a style sheet for 7 days)`); }
  const earlier = ['3', '4', '5', '6', '7', '8', '9'].filter((s) => s < stage && fs.existsSync(path.join(OUT, `stage-${s}.manifest.json`))); // a file that two packages have: as the later one left it
  const out = [write(name, fresh), write(`${name}-BACK`, back)]; for (const f of out[0].files) if (back.has(f.path)) f.was = sha256(back.get(f.path)); const needs = new Map(['update', '2', ...earlier].flatMap((s) => manifestOf(s).files).filter((f) => !fresh.has(f.path)).map(({ path: p, bytes, sha256: s }) => [p, { path: p, bytes, sha256: s }]));
  save(stage, [out[0]], { since: git('rev-parse', commit).trim(), needs: [...needs.values()] }); console.log(`taken back by ${name}-BACK.zip (${out[1].bytes} bytes, ${out[1].unzipped} unzipped), its files read from ${base}: ${[...back.keys()].join(', ')}\nnew files: ${added.join(', ') || 'none'}`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.mkdirSync(OUT, { recursive: true }); const part = arg('part');
  if (part !== null) { const { entries } = publicData(ROOT, { check: false }); console.log(JSON.stringify(write(ARCHIVES[part], new Map(entries.filter((e) => archiveOf(e) === ARCHIVES[part]).map((e) => [e.path, e.read()]))))); }
  else if (arg('stage') === '1') await stage1(); else if (arg('since') && arg('name') && /^[3-9]$/.test(arg('stage', ''))) await since(arg('stage'), arg('name'), arg('since')); else { console.error('--stage 1, or --stage <3..9> --name <archive> --since <commit>'); process.exitCode = 1; }
}
