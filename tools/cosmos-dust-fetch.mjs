// COS-V2-08a: download the Edenhofer et al. 2024 3D dust map (A&A 685, A82; arXiv:2308.01295) from its Zenodo record
// (doi:10.5281/zenodo.8187943, v1.0) into tmp/cos-v2-08/map/ (NOT versioned; tmp/ is ignored by git).
// Resumable: the bytes go to <file>.part and an interrupted download continues from its size (HTTP Range); a server that
// ignores Range (200 instead of 206) makes the tool stop rather than append a second copy. Zenodo drops long transfers
// every ~100 MB, so the tool keeps resuming while attempts make progress and stops after MAX_STALLED attempts in a row
// that add no byte. The write stream is closed (flushed) before the next attempt reads the size of the .part file. When complete, the md5 published
// by Zenodo is checked (Zenodo publishes md5 only) and the sha256 computed; both go to tmp/cos-v2-08/map/fetch.json.
// The expected sizes and md5 are pinned below (read from https://zenodo.org/api/records/8187943 on 2026-12-26) and
// compared with the record again before downloading. TLS as normal (Node's fetch).
// Usage: node tools/cosmos-dust-fetch.mjs [--only <file>] [--check]   (--check: hash what is there, download nothing)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
export const MAP_DIR = path.join(ROOT, 'tmp/cos-v2-08/map');
export const RECORD = 'https://zenodo.org/api/records/8187943';
export const DUST_FILES = Object.freeze([
  Object.freeze({ file: 'mean_and_std_healpix.fits', bytes: 3252715200, md5: '10c823a5fcf81b47b6e15530bcdf54dc' }),
  Object.freeze({ file: 'samples_healpix.fits', bytes: 19516121280, md5: 'aa0aa435e013784fe18a5cb24e379b05' }),
]);
const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : null; };
const CHECK = process.argv.includes('--check');
const HEADERS = Object.freeze({ 'User-Agent': 'luminomorphism-data-tools/1.0 (dust map fetch)' });
const fmt = (n) => `${(n / 1e9).toFixed(2)} GB`;
const MAX_STALLED = 20;
const closeStream = (out) => new Promise((resolve, reject) => {
  if (out.closed) { resolve(); return; }
  out.once('error', reject);
  out.end(() => resolve());
});

async function hashFile(file) {
  const md5 = crypto.createHash('md5'); const sha = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file, { highWaterMark: 8 << 20 })) { md5.update(chunk); sha.update(chunk); }
  return { md5: md5.digest('hex'), sha256: sha.digest('hex') };
}

async function download(spec, url) {
  const target = path.join(MAP_DIR, spec.file); const part = `${target}.part`;
  if (fs.existsSync(target)) { console.log(`${spec.file}: already complete`); return; }
  let stalled = 0; let previous = -1;
  for (let attempt = 1; stalled < MAX_STALLED; attempt += 1) {
    const have = fs.existsSync(part) ? fs.statSync(part).size : 0;
    stalled = have > previous ? 0 : stalled + 1; previous = have;
    if (have === spec.bytes) break;
    if (have > spec.bytes) throw new Error(`${part}: ${have} bytes, more than the ${spec.bytes} expected`);
    console.log(`${spec.file}: attempt ${attempt}, from byte ${have} (${fmt(have)} of ${fmt(spec.bytes)})`);
    let out = null;
    try {
      const response = await fetch(url, { headers: have ? { ...HEADERS, Range: `bytes=${have}-` } : HEADERS });
      if (have && response.status !== 206) throw new Error(`HTTP ${response.status} to a Range request: the server does not resume; stopping`);
      if (!have && response.status !== 200) throw new Error(`HTTP ${response.status}`);
      out = fs.createWriteStream(part, { flags: 'a' });
      let got = have; let lastLog = Date.now();
      for await (const chunk of response.body) {
        if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
        got += chunk.length;
        if (Date.now() - lastLog > 60000) { lastLog = Date.now(); console.log(`${spec.file}: ${fmt(got)} of ${fmt(spec.bytes)}`); }
      }
      await closeStream(out); out = null;
    } catch (error) {
      if (out) await closeStream(out);
      if (/does not resume/.test(error.message)) throw error;
      console.log(`${spec.file}: interrupted (${error.message}); resuming in 10 s`);
      await new Promise((r) => setTimeout(r, 10000));
    }
  }
  if (fs.statSync(part).size !== spec.bytes) throw new Error(`${spec.file}: incomplete: ${MAX_STALLED} attempts in a row without progress`);
  fs.renameSync(part, target);
}

async function main() {
  fs.mkdirSync(MAP_DIR, { recursive: true });
  const wanted = DUST_FILES.filter((f) => !arg('only') || f.file === arg('only'));
  const recordResponse = await fetch(RECORD, { headers: { ...HEADERS, Accept: 'application/json' } });
  const recordText = await recordResponse.text();
  if (!recordResponse.ok || !recordText.trimStart().startsWith('{')) throw new Error(`the Zenodo record answered HTTP ${recordResponse.status}, ${recordResponse.headers.get('content-type')}: ${recordText.slice(0, 200)}`);
  const record = JSON.parse(recordText);
  for (const spec of wanted) {
    const entry = record.files.find((f) => f.key === spec.file);
    if (!entry || entry.size !== spec.bytes || entry.checksum !== `md5:${spec.md5}`) throw new Error(`${spec.file}: the Zenodo record no longer matches the pinned size / md5 (${JSON.stringify(entry && { size: entry.size, checksum: entry.checksum })})`);
    if (!CHECK) await download(spec, entry.links.self);
  }
  const reportFile = path.join(MAP_DIR, 'fetch.json');
  const report = fs.existsSync(reportFile) ? JSON.parse(fs.readFileSync(reportFile, 'utf8')) : { record: RECORD, doi: '10.5281/zenodo.8187943', files: {} };
  for (const spec of wanted) {
    const file = path.join(MAP_DIR, spec.file);
    if (!fs.existsSync(file)) { console.log(`${spec.file}: missing`); continue; }
    const size = fs.statSync(file).size; const h = await hashFile(file);
    const ok = size === spec.bytes && h.md5 === spec.md5;
    report.files[spec.file] = { bytes: size, md5: h.md5, md5Published: spec.md5, md5Matches: h.md5 === spec.md5, sha256: h.sha256, checkedAt: new Date().toISOString() };
    console.log(`${spec.file}: ${size} bytes, md5 ${h.md5} (${ok ? 'matches Zenodo' : 'DIFFERS from Zenodo'}), sha256 ${h.sha256}`);
    if (!ok) process.exitCode = 1;
  }
  fs.writeFileSync(reportFile, JSON.stringify(report, null, 1));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((error) => { console.error(error); process.exitCode = 1; });
