// COS-V2-24: writes the archives of the launch of Living Cosmos in releases/cosmos-v2-launch/ (git ignored), for cPanel. Nothing is uploaded. docs/cosmos-v2-launch.md says what is done with them.
//   node tools/cosmos-v2/launch-pack.mjs --stage 1            the page and its data, with no link from any page (on main)
//   node tools/cosmos-v2/launch-pack.mjs --stage 2            the entrance from the first page (on the branch launch-cosmos); also the archive that takes it back
//   --out <folder>   another folder; an archive that exists is never overwritten
// The code comes from git HEAD (LF), never from the working tree; the data from tmp/, only what their files.json name, each checked against the hash in its name.
// Beside each archive: <name>.zip.sha256. For launch-check.mjs: stage-<n>.manifest.json (path, bytes, SHA-256, and samples of the large files).
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DEPLOY_EXCLUDE, DEPLOY_ROOTS, buildZip, isExcluded, readHeadFiles, sha256, zipLayout } from '../build-deploy.mjs';
import { readZipEntries } from '../lib/zip-read.mjs';
import { ARCHIVES, DATA_HOME, PUBLIC_PAGE, SOURCE_PAGE, archiveOf, filesOfPage, noticeOf, publicData, publicFiles } from './launch-files.mjs';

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
function save(stage, archives) {
  const manifest = { format: 'luminomorphism.cosmos-v2-launch/1', stage, commit: git('rev-parse', 'HEAD').trim(), at: new Date().toISOString(), archives: archives.map(({ files, ...a }) => ({ ...a, files: files.length })), files: archives.flatMap((a) => a.files.map((f) => ({ ...f, archive: a.archive }))) };
  fs.writeFileSync(path.join(OUT, `stage-${stage}.manifest.json`), JSON.stringify(manifest, null, 1), { flag: 'wx' }); for (const a of manifest.archives) console.log(`${a.archive.padEnd(46)} ${String(a.bytes).padStart(11)} zip ${String(a.unzipped).padStart(11)} unzipped ${String(a.files).padStart(4)} files`);
  console.log(`stage ${stage}: ${archives.length} archives, ${archives.reduce((s, a) => s + a.bytes, 0)} bytes zipped, ${archives.reduce((s, a) => s + a.unzipped, 0)} unzipped, commit ${manifest.commit.slice(0, 7)}, in ${OUT}`);
}
function clean() { const s = git('status', '--porcelain', '--untracked-files=no'); if (s.trim()) throw new Error(`the working tree differs from HEAD:\n${s}`); }
function first() {
  clean(); const site = publicFiles(headFiles(['src', 'lib', SOURCE_PAGE])); const names = filesOfPage(site); const app = new Map(names.map((n) => [n, site.get(n)])); const { lists } = publicData(ROOT); // every file of the data is checked here
  for (const [n, b] of lists) app.set(n, b); app.set(`${DATA_HOME}NOTICE.txt`, Buffer.from(noticeOf(headFiles(['NOTICE.md']).get('NOTICE.md').toString('utf8')))); return app;
}
async function stage1() {
  const app = first(); const todo = ARCHIVES.map((_, i) => i); const made = [];
  // each archive of the data in a process of its own, three at once
  const one = (i) => new Promise((ok, no) => { const p = spawn(process.execPath, [fileURLToPath(import.meta.url), '--part', String(i), '--out', OUT], { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'] }); let text = ''; p.stdout.on('data', (d) => { text += d; }); p.on('close', (code) => (code === 0 ? ok(JSON.parse(text)) : no(new Error(`${ARCHIVES[i]}: exit ${code}`)))); });
  await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (todo.length) { const i = todo.shift(); made[i] = await one(i); } }));
  save(1, [...made.map((m) => m), write('7-page', app)]);
}
/** What the entrance changes on the site: the files of the branch that are neither those of main nor already there from stage 1; and the archive that puts the files of before back. */
function stage2() {
  clean(); const base = arg('base', 'main'); const deployed = (files) => new Map([...files].filter(([n]) => !isExcluded(n))); const now = deployed(publicFiles(headFiles(DEPLOY_ROOTS), { indexed: true }));
  const names = git('ls-tree', '-r', '--name-only', base, '--', ...DEPLOY_ROOTS).split('\n').filter(Boolean); const before = new Map(); for (const n of names) { const r = spawnSync('git', ['-c', 'core.autocrlf=false', 'show', `${base}:${n}`], { cwd: ROOT, maxBuffer: 1 << 28 }); if (r.status !== 0) throw new Error(`git show ${base}:${n}`); before.set(n, r.stdout); }
  const was = publicFiles(before); const there = JSON.parse(fs.readFileSync(path.join(OUT, 'stage-1.manifest.json'), 'utf8')); const online = new Map(there.files.map((f) => [f.path, f.sha256]));
  const fresh = new Map(); const back = new Map(); const added = [];
  for (const [n, data] of now) { if (online.get(n) === sha256(data) || was.get(n)?.equals(data)) continue; fresh.set(n, data); if (n === PUBLIC_PAGE || (was.has(n) && !(n.startsWith('src/cosmos-v2/') && !online.has(n)))) back.set(n, was.get(n)); else added.push(n); }
  for (const [n, d] of back) if (online.has(n) && online.get(n) !== sha256(d)) throw new Error(`${n}: what stage 1 put there is not what ${base} gives`);
  for (const e of DEPLOY_EXCLUDE) if ([...fresh.keys()].some((n) => n === e.match)) throw new Error(e.match); const out = [write('8-entrance', fresh), write('8-entrance-BACK', back)]; save(2, [out[0]]); console.log(`taken back by 8-entrance-BACK.zip (${out[1].bytes} bytes): ${[...back.keys()].join(', ')}\nnew files that may stay: ${added.join(', ')}`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.mkdirSync(OUT, { recursive: true }); const part = arg('part');
  if (part !== null) { const { entries } = publicData(ROOT, { check: false }); console.log(JSON.stringify(write(ARCHIVES[part], new Map(entries.filter((e) => archiveOf(e) === ARCHIVES[part]).map((e) => [e.path, e.read()]))))); }
  else if (arg('stage') === '1') await stage1(); else if (arg('stage') === '2') stage2(); else { console.error('--stage 1 | 2'); process.exitCode = 1; }
}
