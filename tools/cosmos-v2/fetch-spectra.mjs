// COS-V2-13: the mean BP/RP spectra of Gaia DR4 for the stars of the app that have a name or planets, at most MOST of them (NOT DEPLOYED;
// explicitly invoked). DR4 gives a mean spectrum as the coefficients of a curve, for every source with the data for it (all_source_flags.has_xp),
// through the archive's data server (RETRIEVAL_TYPE MEAN_SPECTRUM_XP); tools/cosmos-v2/calibrate-spectra.py turns them into absolute flux with
// GaiaXPy, the library of the Gaia consortium. COS-V2-14: MOST went from 2,000 to 2,500, so that every one of these stars is asked for. The answers are kept in tmp/cos-v2-13/spectra/ and reused. It stops at LIMIT_MB.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runJob, parseCsv } from '../cosmos-flux-map.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url))); const OUT = path.join(ROOT, 'tmp', 'cos-v2-13', 'spectra');
export const MOST = 2500; export const LIMIT_MB = 500; const BATCH = 5; const PARALLEL = 7;
const SERVER = 'https://gea.esac.esa.int/data-server/data';

/** The stars asked for: first those with planets, then the names of the IAU, then the lists of the nearest stars, then the Gliese names; the nearest first in each. */
export function choose(names, most = MOST) {
  const rank = (e) => (e.planets?.length ? 0 : e.nameSource.startsWith('IAU') ? 1 : e.nameSource.startsWith('Gaia DR4') ? 2 : 3);
  const all = [...names.entries, ...names.supplement.entries]; const withId = all.filter((e) => e.gaiaDr4).sort((a, b) => rank(a) - rank(b) || a.i - b.i);
  return { asked: withId.slice(0, most), overTheLimit: withId.slice(most), notInDr4: all.filter((e) => !e.gaiaDr4) };
}
async function main() {
  fs.mkdirSync(OUT, { recursive: true }); const t0 = Date.now(); const { asked, overTheLimit, notInDr4 } = choose(JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'cosmos', 'cosmos-names.json'), 'utf8')));
  const flagsFile = path.join(OUT, 'flags.json'); const flags = fs.existsSync(flagsFile) ? JSON.parse(fs.readFileSync(flagsFile, 'utf8')) : {};
  const unknown = asked.filter((e) => !(e.gaiaDr4 in flags)); // COS-V2-14: the flags kept are used again, only the stars added since are asked for
  if (unknown.length) {
    const parts = []; for (let i = 0; i < unknown.length; i += 1000) parts.push(unknown.slice(i, i + 1000));
    await Promise.all(parts.map(async (p) => { const { text } = await runJob(`SELECT source_id, has_xp FROM gaiadr4.all_source_flags WHERE source_id IN (${p.map((e) => e.gaiaDr4).join(',')})`); for (const r of parseCsv(text)) flags[r.source_id] = /^t/i.test(r.has_xp); }));
    fs.writeFileSync(flagsFile, JSON.stringify(flags));
  }
  const want = asked.filter((e) => flags[e.gaiaDr4]).map((e) => e.gaiaDr4); console.log(`asked ${asked.length}, with a mean spectrum in DR4 ${want.length}, over the limit ${overTheLimit.length}, not in DR4 ${notInDr4.length}`);
  const batches = []; for (let i = 0; i < want.length; i += BATCH) batches.push([i / BATCH, want.slice(i, i + BATCH)]);
  const size = () => fs.readdirSync(OUT).filter((f) => f.startsWith('batch-')).reduce((s, f) => s + fs.statSync(path.join(OUT, f)).size, 0) / 1e6;
  const only = process.argv.includes('--first') ? batches.slice(0, 1) : batches;
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (only.length) {
      const [n, ids] = only.shift(); const file = path.join(OUT, `batch-${String(n).padStart(4, '0')}.dat`); if (fs.existsSync(file)) continue;
      if (size() > LIMIT_MB) throw new Error(`the download passed ${LIMIT_MB} MB: stopped`);
      for (let attempt = 1; ; attempt += 1) {
        try {
          const r = await fetch(SERVER, { method: 'POST', body: new URLSearchParams({ RETRIEVAL_TYPE: 'MEAN_SPECTRUM_XP', ID: ids.join(','), RELEASE: 'Gaia DR4', DATA_STRUCTURE: 'DATAMODEL_GAIA', FORMAT: 'csv' }), signal: AbortSignal.timeout(280_000) });
          const b = Buffer.from(await r.arrayBuffer()); if (!r.ok) throw new Error(`HTTP ${r.status} ${b.toString().replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 400)}`);
          fs.writeFileSync(`${file}.part`, b); fs.renameSync(`${file}.part`, file); console.log(`batch ${n}: ${ids.length} stars, ${(b.length / 1e6).toFixed(2)} MB, starts ${JSON.stringify(b.subarray(0, 4).toString('latin1'))}`); break;
        } catch (e) { if (attempt >= 8) throw e; console.log(`batch ${n}: ${e.message.slice(0, 300)}: again (${attempt})`); await new Promise((res) => { setTimeout(res, 3000 * attempt); }); }
      }
    }
  }));
  console.log(`done in ${((Date.now() - t0) / 1000).toFixed(0)} s, ${size().toFixed(1)} MB kept`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exit(1); });
