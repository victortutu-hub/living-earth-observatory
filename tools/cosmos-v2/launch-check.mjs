// COS-V2-24: compares the public site with the archives of the launch (GET only, four requests at once, nothing is written there).
//   node tools/cosmos-v2/launch-check.mjs --before --stage 1     before the upload: which files of the archives are already on the site, and whether any of them is different there
//   node tools/cosmos-v2/launch-check.mjs --stage 1              after it: the status, Cache-Control, the type, 206 with Content-Range, no compression of .bin, SHA-256 of every small file and of samples of the large
//   --stage update | 2 | 3: the same for the update of the page, the entrance (COS-V2-25) and the places on the first page (COS-V2-26). Each needs the ones before it: until they are on the site, --before says STOP
//   --base <address> (default https://luminomorphism.ro)   --manifest <file>   --archive <part of a name>: only the files of that archive, right after it was unpacked
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const sha = (b) => createHash('sha256').update(b).digest('hex'); const HASHED = /\.[0-9a-f]{16}\.(gz\.)?bin$/;
/** What is wrong with an answer: a list of words; empty when it is as it must be. f: a line of the manifest; r: { status, headers (get), body (Buffer) }; range: { start, end, sha256 } or null. */
export function wrongWith(f, r, range = null) {
  const out = []; const h = (n) => r.headers.get(n); const cache = h('cache-control') ?? ''; if (r.status !== (range ? 206 : 200)) return [`status ${r.status} instead of ${range ? 206 : 200}`];
  if (range) { if (h('content-range') !== `bytes ${range.start}-${range.end - 1}/${f.bytes}`) out.push(`Content-Range: ${h('content-range')}`); if (r.body.length !== range.end - range.start) out.push(`${r.body.length} bytes`); else if (sha(r.body) !== range.sha256) out.push('another content in the sample'); } else if (sha(r.body) !== f.sha256) out.push('another content (SHA-256)');
  if (f.path.endsWith('.bin')) { if (h('content-encoding')) out.push(`compressed by the server: ${h('content-encoding')}`); if (/^text\//.test(h('content-type') ?? '')) out.push(`type ${h('content-type')}`); }
  if (HASHED.test(f.path)) { if (!/max-age=31536000/.test(cache)) out.push(`Cache-Control: ${cache || 'none'}`); } else if (/\.(html|m?js|json)$/.test(f.path) && !/no-cache/.test(cache)) out.push(`Cache-Control: ${cache || 'none'}`);
  return out;
}
/** What is on the site before the upload. f.was: the file of today that this one replaces (it is in the archive of the way back). */
export function beforeIs(f, status, hash) { if (status === 404) return f.was ? 'MISSING (the one it replaces is not there: was the stage before uploaded?)' : 'new'; if (![200, 206].includes(status)) return `status ${status}`; return hash === (f.samples?.[0].sha256 ?? f.sha256) ? 'same' : f.was && hash === f.was ? 'replaced' : 'DIFFERENT'; }
/** COS-V2-25: a file another archive must have put there before. */
export const neededIs = (f, status, hash) => (status === 200 && hash === f.sha256 ? 'there' : 'NOT THERE YET (upload the package before this one first)');
/** The requests for a file: whole when it is small (and one range of a .bin), else its samples. */
export const asks = (f) => (f.samples ? f.samples : [null, ...(f.path.endsWith('.bin') && f.bytes > 16 ? [{ start: 0, end: 16 }] : [])]);
async function main() {
  const arg = (n, d = null) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; }; const root = path.resolve(fileURLToPath(new URL('../../', import.meta.url))); const base = arg('base', 'https://luminomorphism.ro').replace(/\/$/, ''); const before = process.argv.includes('--before');
  const manifest = JSON.parse(fs.readFileSync(arg('manifest', path.join(root, 'releases', 'cosmos-v2-launch', `stage-${arg('stage', '1')}.manifest.json`)), 'utf8')); const only = arg('archive'); const list = [...manifest.files.filter((f) => !only || f.archive.includes(only)), ...(before ? manifest.needs ?? [] : []).map((f) => ({ ...f, needed: true }))]; const rows = []; let next = 0;
  const ask = async (f, range) => { const r = await fetch(`${base}/${f.path.split('/').map(encodeURIComponent).join('/')}`, { cache: 'no-store', headers: { 'Accept-Encoding': 'gzip, br', ...(range ? { Range: `bytes=${range.start}-${range.end - 1}` } : {}) } }); if (range && r.status !== 206) { await r.body?.cancel(); return { status: r.status, headers: r.headers, body: Buffer.alloc(0) }; } return { status: r.status, headers: r.headers, body: Buffer.from(await r.arrayBuffer()) }; };
  await Promise.all(Array.from({ length: 4 }, async () => { while (next < list.length) { const f = list[next]; next += 1; try {
    if (before) { const r = await ask(f, f.samples?.[0] ?? null); rows.push({ path: f.path, is: (f.needed ? neededIs : beforeIs)(f, r.status, sha(r.body)) }); continue; }
    for (const range of asks(f)) { const r = await ask(f, range); const wrong = range && !range.sha256 ? wrongWith(f, r, { ...range, sha256: sha(r.body) }) : wrongWith(f, r, range); if (wrong.length) rows.push({ path: f.path, wrong: wrong.join('; ') }); }
  } catch (e) { rows.push({ path: f.path, wrong: String(e.cause?.message ?? e.message), is: 'no answer' }); } } }));
  rows.sort((a, b) => a.path.localeCompare(b.path));
  if (before) { const by = (is) => rows.filter((r) => r.is === is); console.log(`${base}: ${manifest.files.length} files of the archives; ${by('new').length} are not on the site, ${by('same').length} are there and the same, ${by('replaced').length} take the place of a file that is the one we know${manifest.needs?.length ? `; ${by('there').length} of ${manifest.needs.length} files of the packages before it are there` : ''}`); for (const r of by('replaced')) console.log(`  replaced: ${r.path}`); for (const r of by('same')) console.log(`  same: ${r.path}`); const bad = rows.filter((r) => !['new', 'same', 'replaced', 'there'].includes(r.is)); for (const r of bad) console.log(`  ${r.is}: ${r.path}`); console.log(bad.length ? 'STOP: do not upload before this is understood' : by('replaced').length ? 'PASS: only the files named above would change, and the way back has them' : 'PASS: nothing on the site would change'); process.exitCode = bad.length ? 1 : 0; return; }
  for (const r of rows) console.log(`  ${r.path}: ${r.wrong}`); console.log(`${base}: ${list.length} files checked, ${new Set(rows.map((r) => r.path)).size} with something wrong\n${rows.length ? 'FAIL' : 'PASS'}`); process.exitCode = rows.length ? 1 : 0;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
