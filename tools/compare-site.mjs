// COS-V2-26: compares every file of a deploy archive with the public site (GET only, six at once, nothing is written there): identical, different, not on the site. For each that is not identical: the commits that
// changed it since the version the site has, so that what a deploy would publish is known before it is made. Local only, explicitly invoked.
//   node tools/compare-site.mjs --manifest exports/<name>.manifest.txt [--base https://luminomorphism.ro] [--json <file>]
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseManifest } from './check-css-cache-bust.mjs';

const sha = (b) => createHash('sha256').update(b).digest('hex'); const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
/** mine: path -> SHA-256; site: path -> { status, hash }. */
export function sortOut(mine, site) { const out = { identical: [], different: [], missing: [], unclear: [] }; for (const n of Object.keys(mine).sort()) { const s = site.get(n); (s?.status === 404 ? out.missing : s?.status !== 200 ? out.unclear : s.hash === mine[n] ? out.identical : out.different).push(n); } return out; }
async function main() {
  const arg = (n, d = null) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; }; const base = arg('base', 'https://luminomorphism.ro').replace(/\/$/, ''); const mine = parseManifest(fs.readFileSync(arg('manifest'), 'utf8')); const names = Object.keys(mine); const site = new Map(); let next = 0;
  await Promise.all(Array.from({ length: 6 }, async () => { while (next < names.length) { const n = names[next]; next += 1; try { const r = await fetch(`${base}/${n.split('/').map(encodeURIComponent).join('/')}`, { cache: 'no-store' }); const b = Buffer.from(await r.arrayBuffer()); site.set(n, { status: r.status, hash: sha(b) }); } catch (e) { site.set(n, { status: 0, error: String(e.cause?.message ?? e.message) }); } } }));
  const git = (...a) => spawnSync('git', ['-c', 'core.autocrlf=false', ...a], { cwd: ROOT, maxBuffer: 1 << 28 }).stdout; const out = sortOut(mine, site); const why = {};
  for (const n of [...out.different, ...out.missing]) { const log = git('log', '--first-parent', '--format=%h %ad %s', '--date=short', '--', n).toString('utf8').split('\n').filter(Boolean); const since = []; let found = false; for (const l of log) { if (out.different.includes(n) && sha(git('show', `${l.split(' ')[0]}:${n}`)) === site.get(n).hash) { found = true; break; } since.push(l); } why[n] = { since, known: out.missing.includes(n) ? 'new' : found }; }
  for (const k of ['different', 'missing', 'unclear']) for (const n of out[k]) { console.log(`${k}: ${n}${why[n]?.known === false ? '  (the version of the site is in no commit of this branch)' : ''}`); for (const l of why[n]?.since ?? []) console.log(`    ${l}`); }
  console.log(`${base}: ${names.length} files; ${out.identical.length} identical, ${out.different.length} different, ${out.missing.length} not on the site, ${out.unclear.length} without a clear answer`); if (arg('json')) fs.writeFileSync(arg('json'), JSON.stringify({ base, at: new Date().toISOString(), ...out, why }, null, 1)); process.exitCode = out.unclear.length ? 1 : 0;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
