// COS-V2-01: survey of the depth tiers of Living Cosmos v2 (100, 200, 300, 500, 750, 1000 pc) in Gaia DR4.
// Data and report only: the application is not changed. Every number comes from an aggregate computed BY THE ARCHIVE
// (COUNT over groups); no star is downloaded. Percentiles are read from those histograms here.
//
// Same archive as tools/build-cosmos.mjs (ESA Gaia Archive, TAP, async jobs; an explicitly invoked tool, as build-cosmos).
// - The ADQL of this archive has no CASE and no GROUP BY on an expression: a binned value is computed in a sub-query and
//   grouped by its alias (SELECT t.b, COUNT(*) FROM (SELECT FLOOR(...) AS b FROM ...) AS t GROUP BY t.b).
// - An anonymous job is stopped (ABORTED) after about a minute. A whole shell is too heavy (the 0–100 pc histogram, and even
//   its 10–20 mas half, were stopped), so each query is cut into source_id ranges, as build-cosmos does (gaia_source is
//   stored in source_id order, a position on the sky); a range the archive stops is halved. One query covers ALL shells:
//   it groups by FLOOR(20 / parallax), the 50 pc bin of the distance, and every tier edge is a multiple of 50 pc.
//
// Usage:
//   node tools/cosmos-tiers-survey.mjs            run the queries (raw answers kept in tmp/cosmos-tiers-survey/raw,
//                                                 reused on a new run), write tmp/cosmos-tiers-survey.json and
//                                                 docs/cosmos-tiers-survey.md
//   node tools/cosmos-tiers-survey.mjs --report   only rebuild the json and the report from the kept raw answers
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const TAP = 'https://gea.esac.esa.int/tap-server/tap';
const RAW_DIR = path.join(ROOT, 'tmp', 'cosmos-tiers-survey', 'raw');
const OUT_JSON = path.join(ROOT, 'tmp', 'cosmos-tiers-survey.json');
const OUT_DOC = path.join(ROOT, 'docs', 'cosmos-tiers-survey.md');
const ASSETS = path.join(ROOT, 'assets', 'cosmos'); // read only: the format of today
const PARALLEL = 3; // jobs at the archive at once
const ROW_LIMIT = 50000; // the archive cuts an answer at this many rows: an answer that long is refused, never used

// ---- The tiers. A shell is cut by parallax (mas): distance = 1000 / parallax, no prior (as build-cosmos).
export const SHELLS = Object.freeze([[0, 100], [100, 200], [200, 300], [300, 500], [500, 750], [750, 1000]]);
export const G_LIMIT = 20.7; // the faint limit of Gaia in G (approximate, as the task states it)
export const QUALITY = Object.freeze({ now: 20, wide: 5 }); // parallax_over_error thresholds: today, and a wider one
// The exclusion that the archive can apply, the same as build-cosmos: unreliable_astrometry not true.
const RELIABLE = "(unreliable_astrometry = 'false' OR unreliable_astrometry IS NULL)";
// Bins. parallax_over_error >= 5 in BIN_PER_FACTOR4 steps per factor 4 above 5: bin 0 starts at 5, bin BIN_PER_FACTOR4
// at exactly 20, so both thresholds fall on a bin edge. The relative error of the distance is 1 / parallax_over_error.
export const BIN_PER_FACTOR4 = 50;
export const MG_STEP = 0.1; // mag
export const D_STEP = 50; // pc: the distance bin d = FLOOR(1000 / D_STEP / parallax)

export const parallaxRange = ([near, far]) => [1000 / far, near === 0 ? null : 1000 / near]; // [low, high) in mas
/** The distance bins of a shell; d = 1000 / D_STEP exactly (parallax = 1 mas) belongs to the last shell. */
export const distanceBins = ([near, far]) => { const out = []; for (let d = near / D_STEP; d < far / D_STEP; d += 1) out.push(d); if (far === SHELLS[SHELLS.length - 1][1]) out.push(far / D_STEP); return out; };
const poeBin = (poe) => `FLOOR(${BIN_PER_FACTOR4}*LOG10((${poe})/5)/LOG10(4))`;
const dBin = (plx) => `FLOOR(${1000 / D_STEP}/${plx})`;
const MIN_PARALLAX = 1000 / SHELLS[SHELLS.length - 1][1];

// ---- Sky slices, as build-cosmos: source_id ranges of 0.2e18 (the largest source_id is below 6.92e18).
const STEP = 200000000000000000n;
export const SKY = Array.from({ length: 35 }, (_, i) => [STEP * BigInt(i), STEP * BigInt(i + 1)]);

/** The queries, each over a source_id range (the NSS joins too: asked whole, the archive stopped them). */
export function queries([a, b] = ['<a>', '<b>']) {
  const s = `source_id >= ${a} AND source_id < ${b}`;
  const nss = (table, types, origin) => `SELECT t.d, t.c, COUNT(*) AS n FROM (SELECT ${dBin('a.parallax')} AS d, ${poeBin('a.parallax/a.parallax_error')} AS c FROM gaiadr4.${table} AS a JOIN gaiadr4.gaia_source AS g ON g.source_id = a.source_id WHERE a.source_id >= ${a} AND a.source_id < ${b} AND a.parallax >= ${MIN_PARALLAX} AND a.parallax/a.parallax_error >= 5 AND a.solution_type IN (${types}) AND g.astrometry_origin = '${origin}' AND g.parallax IS NULL) AS t GROUP BY t.d, t.c`;
  return {
    sliced: {
      totals: `SELECT t.d, t.u, COUNT(*) AS n FROM (SELECT ${dBin('parallax')} AS d, unreliable_astrometry AS u FROM gaiadr4.gaia_source WHERE ${s} AND parallax >= ${MIN_PARALLAX}) AS t GROUP BY t.d, t.u`,
      quality: `SELECT t.d, t.u, t.o, t.b, COUNT(*) AS n, COUNT(t.rv) AS nrv FROM (SELECT ${dBin('parallax')} AS d, unreliable_astrometry AS u, astrometry_origin AS o, ${poeBin('parallax_over_error')} AS b, radial_velocity AS rv FROM gaiadr4.gaia_source WHERE ${s} AND parallax >= ${MIN_PARALLAX} AND parallax_over_error >= 5) AS t GROUP BY t.d, t.u, t.o, t.b`,
      absMag: `SELECT t.d, t.m, t.c, COUNT(*) AS n FROM (SELECT ${dBin('parallax')} AS d, FLOOR((phot_g_mean_mag + 5*LOG10(parallax) - 10)/${MG_STEP}) AS m, FLOOR(LOG10(parallax_over_error/5)/LOG10(4)) AS c FROM gaiadr4.gaia_source WHERE ${s} AND parallax >= ${MIN_PARALLAX} AND parallax_over_error >= 5 AND ${RELIABLE}) AS t GROUP BY t.d, t.m, t.c`,
      nssAcceleration: nss('nss_acceleration_astro', "'JerkColour'", 'nss_acceleration_astro'),
      nssOrbit: nss('nss_two_body_orbit', "'OrbitalPoorlyConstrained', 'AstroSpectroSB2'", 'nss_two_body_orbit'),
    },
    whole: {},
  };
}

// ---- CSV of the archive (numbers, booleans and short names; no quoted commas in these answers).
export function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/); const head = lines.shift().split(',');
  return lines.filter(Boolean).map((l) => Object.fromEntries(l.split(',').map((v, i) => [head[i], v.replace(/^"|"$/g, '')])));
}
const num = (v) => (v === '' || v === undefined || v === 'null' ? null : Number(v));

// ---- Histograms → percentiles. A bin is [lo, hi); inside a bin the value is spread evenly.
/** The value below which the fraction q of the counts lie; bins: [{ lo, hi, n }] sorted by lo. */
export function percentile(bins, q) {
  const total = bins.reduce((s, b) => s + b.n, 0); if (!total) return null;
  const want = q * total; let seen = 0;
  for (const b of bins) { if (seen + b.n >= want) return b.lo + (b.hi - b.lo) * ((want - seen) / b.n); seen += b.n; }
  return bins[bins.length - 1].hi;
}
/** parallax_over_error bin k → its range of relative distance error [lo, hi) (1 / parallax_over_error, reversed). */
export const relErrRange = (k) => [1 / (5 * 4 ** ((k + 1) / BIN_PER_FACTOR4)), 1 / (5 * 4 ** (k / BIN_PER_FACTOR4))];
/** The smallest poe bin of a threshold: 5 → 0, 20 → BIN_PER_FACTOR4. */
export const binOf = (threshold) => Math.round(BIN_PER_FACTOR4 * Math.log10(threshold / 5) / Math.log10(4));
/** The coarse class of the absMag query (one step per factor 4 above 5): 5 → 0, 20 → 1. */
export const classOf = (threshold) => Math.round(Math.log10(threshold / 5) / Math.log10(4));
/** Absolute magnitude reachable at the distance d (pc) by a star of apparent magnitude G_LIMIT. */
export const faintLimit = (d) => G_LIMIT - 5 * Math.log10(d) + 5;

// ---- Archive.
async function ok(url, init) { const r = await fetch(url, init); if (!r.ok) throw new Error(`${url}: HTTP ${r.status} ${(await r.text()).slice(0, 400)}`); return r; }
async function runJob(query) {
  const t0 = Date.now();
  const created = await fetch(`${TAP}/async`, { method: 'POST', body: new URLSearchParams({ REQUEST: 'doQuery', LANG: 'ADQL', FORMAT: 'csv', PHASE: 'RUN', QUERY: query }), redirect: 'manual' });
  const job = created.headers.get('location');
  if (!job) throw new Error(`no job (HTTP ${created.status}) ${(await created.text()).slice(0, 400)}`);
  let phase;
  do { await new Promise((r) => setTimeout(r, 2000)); phase = (await (await ok(`${job}/phase`)).text()).trim(); } while (['PENDING', 'QUEUED', 'EXECUTING', 'RUN'].includes(phase));
  const seconds = (Date.now() - t0) / 1000;
  if (phase !== 'COMPLETED') {
    const detail = (await (await fetch(`${job}/error`)).text()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const e = new Error(`${phase} after ${seconds.toFixed(0)} s: ${detail.slice(0, 300)}`); e.parse = /Cannot parse/.test(detail); e.aborted = phase === 'ABORTED'; throw e;
  }
  return { text: await (await ok(`${job}/results/result`)).text(), seconds };
}

/** Runs one query (over a source_id range, or whole); a range the archive stops is halved (at most 6 times). */
async function ask(kind, range, log, depth = 0) {
  const key = range ? `${kind}-${range[0]}-${range[1]}` : kind;
  const file = path.join(RAW_DIR, `${key}.json`);
  if (fs.existsSync(file)) return [JSON.parse(fs.readFileSync(file, 'utf8'))];
  if (process.argv.includes('--report')) throw new Error(`${key}: no kept answer (run without --report)`);
  const q = queries(range ?? undefined); const query = range ? q.sliced[kind] : q.whole[kind];
  for (let attempt = 1; ; attempt += 1) {
    try {
      const { text, seconds } = await runJob(query);
      const rows = parseCsv(text);
      if (rows.length >= ROW_LIMIT) throw Object.assign(new Error(`${rows.length} rows: the answer may be cut`), { aborted: true });
      const kept = { kind, range: range && range.map(String), depth, query, seconds, at: new Date().toISOString(), rows };
      fs.mkdirSync(RAW_DIR, { recursive: true }); fs.writeFileSync(file, `${JSON.stringify(kept)}\n`);
      log(`  ${key}: ${seconds.toFixed(1)} s, ${rows.length} rows`);
      return [kept];
    } catch (err) {
      if (err.parse) throw new Error(`${key}: ${err.message}`);
      if (err.aborted && range && depth < 6) {
        const mid = (range[0] + range[1]) / 2n;
        log(`  ${key}: stopped (${err.message.slice(0, 120)}); halved at source_id ${mid}`);
        return [...await ask(kind, [range[0], mid], log, depth + 1), ...await ask(kind, [mid, range[1]], log, depth + 1)];
      }
      if (attempt >= 3) throw new Error(`${key}: ${err.message}`);
      log(`  ${key}: failed (${err.message.slice(0, 160)}); retry ${attempt}`);
      await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
  }
}

/** A small pool: at most PARALLEL tasks at once. */
async function pool(tasks) {
  const out = new Array(tasks.length); let next = 0;
  await Promise.all(Array.from({ length: PARALLEL }, async () => { while (next < tasks.length) { const i = next; next += 1; out[i] = await tasks[i](); } }));
  return out;
}

// ---- Summary of one shell from the rows of its distance bins.
export function summarise(shell, rows, bytes) {
  const totals = { all: 0, unreliableTrue: 0, unreliableFalse: 0, unreliableNull: 0 };
  for (const r of rows.totals) { const n = num(r.n); totals.all += n; totals[r.u === 'true' ? 'unreliableTrue' : r.u === 'false' ? 'unreliableFalse' : 'unreliableNull'] += n; }
  const reliableAll = totals.unreliableFalse + totals.unreliableNull;
  const q = rows.quality.map((r) => ({ reliable: r.u !== 'true', origin: r.o || 'null', b: num(r.b), n: num(r.n), nrv: num(r.nrv) }));
  const nssOf = (kind, threshold) => rows[kind].filter((r) => num(r.c) >= binOf(threshold)).reduce((s, r) => s + num(r.n), 0);
  const at = (threshold) => {
    const k0 = binOf(threshold); const c0 = classOf(threshold);
    const kept = q.filter((r) => r.reliable && r.b >= k0); const flagged = q.filter((r) => !r.reliable && r.b >= k0);
    const n = kept.reduce((s, r) => s + r.n, 0); const nrv = kept.reduce((s, r) => s + r.nrv, 0);
    const byOrigin = {}; for (const r of kept) byOrigin[r.origin] = (byOrigin[r.origin] ?? 0) + r.n;
    const byBin = new Map(); for (const r of kept) byBin.set(r.b, (byBin.get(r.b) ?? 0) + r.n);
    const relBins = [...byBin].map(([k, c]) => { const [lo, hi] = relErrRange(k); return { lo, hi, n: c }; }).sort((x, y) => x.lo - y.lo);
    const mgBins = new Map(); let noG = 0;
    for (const r of rows.absMag) { if (num(r.c) < c0) continue; if (r.m === '') { noG += num(r.n); continue; } mgBins.set(num(r.m), (mgBins.get(num(r.m)) ?? 0) + num(r.n)); }
    const mgSorted = [...mgBins].map(([m, c]) => ({ lo: m * MG_STEP, hi: (m + 1) * MG_STEP, n: c })).sort((x, y) => x.lo - y.lo);
    const nss = { acceleration: nssOf('nssAcceleration', threshold), orbit: nssOf('nssOrbit', threshold) };
    const environment = (byOrigin.gaia_source_environment ?? 0) + (byOrigin.crowded_field_source ?? 0);
    const stars = n + nss.acceleration + nss.orbit; // what the archive gives with the exclusions of today
    return {
      parallaxOverError: threshold, reliable: n, unreliableTrueDropped: flagged.reduce((s, r) => s + r.n, 0), byOrigin, nss,
      environmentOrCrowded: environment, stars, starsWithoutEnvironment: stars - environment,
      relErr: { median: percentile(relBins, 0.5), p90: percentile(relBins, 0.9) },
      radialVelocity: { n: nrv, fraction: n ? nrv / n : null },
      absMagG: { p99: percentile(mgSorted, 0.99), p50: percentile(mgSorted, 0.5), counted: mgSorted.reduce((s, b) => s + b.n, 0), noG },
      size: Object.fromEntries(Object.entries(bytes.perStar).map(([k, v]) => [k, stars * v])),
      sizeGzipEstimate: Math.round(stars * bytes.perStar.stars * bytes.gzipRatio),
    };
  };
  const now = at(QUALITY.now); const wide = at(QUALITY.wide);
  return {
    shellPc: shell, parallaxMas: parallaxRange(shell), distanceBins: distanceBins(shell), totals, reliableAnyQuality: reliableAll,
    loss: {
      // of the sources of the shell not flagged unreliable (any parallax quality), how many each threshold removes
      wide: { lost: reliableAll - wide.reliable, fraction: reliableAll ? 1 - wide.reliable / reliableAll : null },
      now: { lost: reliableAll - now.reliable, fraction: reliableAll ? 1 - now.reliable / reliableAll : null },
      nowAgainstWide: { lost: wide.reliable - now.reliable, fraction: wide.reliable ? 1 - now.reliable / wide.reliable : null },
    },
    faintLimitAtEdge: faintLimit(shell[1]), now, wide,
  };
}

/** The rows of a kind that fall in the distance bins of a shell. */
export const rowsOfShell = (rows, shell) => { const bins = new Set(distanceBins(shell)); return rows.filter((r) => bins.has(num(r.d))); };

/** The binary format of today, measured on the files of assets/cosmos (read only). */
function formatOfToday() {
  const meta = JSON.parse(fs.readFileSync(path.join(ASSETS, 'cosmos-meta.json'), 'utf8'));
  const n = meta.counts.total; const per = (f) => { const s = fs.statSync(path.join(ASSETS, f)).size; if (s % n) throw new Error(`${f}: ${s} bytes is not a whole number per star`); return s / n; };
  const stars = fs.readFileSync(path.join(ASSETS, 'stars-100pc.bin'));
  const perStar = { stars: per('stars-100pc.bin'), motion: per('cosmos-motion.bin'), ids: per('cosmos-ids.bin') };
  perStar.all = perStar.stars + perStar.motion + perStar.ids;
  return { starsInApp: n, perStar, gzipRatio: zlib.gzipSync(stars, { level: 9 }).length / stars.length, fields: Object.keys(meta.binary.fields), added: meta.selection.added, notConfirmed: meta.selection.notConfirmed, duplicatesDropped: meta.selection.duplicatesDropped, bySource: meta.counts.bySource };
}

// ---- Report.
const fmt = (n) => (n === null || n === undefined ? '–' : Math.round(n).toLocaleString('en-US'));
const pct = (f, d = 1) => (f === null || f === undefined ? '–' : `${(f * 100).toFixed(d)} %`);
const mb = (b) => `${(b / 1e6).toFixed(1)} MB`;
const mag = (m) => (m === null ? '–' : m.toFixed(1));
const shellName = (s) => `${s.shellPc[0]}–${s.shellPc[1]}`;

export function report(data) {
  const { shells, format, jobs } = data; const L = [];
  const cum = (key) => shells.map((_, i) => shells.slice(0, i + 1).reduce((s, x) => s + x[key].stars, 0));
  L.push('# Living Cosmos v2: survey of the depth tiers in Gaia DR4', '',
    `Measured on ${data.ranAt.slice(0, 10)} (UTC, archive answers from ${data.answersFrom.slice(0, 16)} to ${data.answersTo.slice(0, 16)}) by \`node tools/cosmos-tiers-survey.mjs\` (COS-V2-01). Data and report only: the application is not changed.`, '',
    `**Archive:** ESA Gaia Archive, TAP ${data.archive.tap} (async jobs, anonymous), the same archive as build-cosmos.`,
    `- Table \`gaiadr4.gaia_source\` of Gaia **Data Release 4** (${fmt(data.archive.gaiaSourceRows)} rows, by the archive's own tap_schema).`,
    `- The service declares ADQL ${data.archive.adql.join(' and ')}. It gives no other version number.`, '',
    '**Method.**',
    '- Every number is an aggregate the archive computes (`COUNT` over groups); no star is downloaded.',
    '- The medians and percentiles are read from those histograms, interpolated inside a bin.',
    `- The relative error is binned at ${BIN_PER_FACTOR4} steps per factor 4 of parallax_over_error (resolution about ${((4 ** (1 / BIN_PER_FACTOR4) - 1) * 100).toFixed(1)} %). Both thresholds, 5 and 20, fall on a bin edge.`,
    `- M_G is binned in steps of ${MG_STEP} mag.`, '',
    '**Shells and exclusions.**',
    `- A shell is cut by parallax: distance = 1000 / parallax, with no prior, as in build-cosmos.`,
    `- Each query groups by the ${D_STEP} pc bin FLOOR(20 / parallax). Every tier edge is a multiple of ${D_STEP} pc.`,
    '- The exclusions are those of today that the archive can apply:',
    '  - `unreliable_astrometry` not true;',
    '  - plus the sources whose parallax is missing from gaia_source, taken from `nss_acceleration_astro` (JerkColour) and `nss_two_body_orbit` (OrbitalPoorlyConstrained, AstroSpectroSB2), as ESA tells and as build-cosmos does.',
    '- The rule of today for `gaia_source_environment` and `crowded_field_source` cannot be applied beyond 100 pc. Such a source is taken only if GCNS confirms it, and GCNS stops at 100 pc. Their number is therefore given apart, as "env./crowded".',
    '', '## The tiers', '',
    '| Shell (pc) | Parallax (mas) | Sources in shell (all) | Not flagged unreliable | **poe ≥ 20 (today)** | poe ≥ 5 (wider) | of which env./crowded (≥ 20 / ≥ 5) |', '|---|---|---:|---:|---:|---:|---:|');
  for (const s of shells) L.push(`| ${shellName(s)} | ${s.parallaxMas[0].toFixed(3)}–${s.parallaxMas[1] === null ? '∞' : s.parallaxMas[1].toFixed(3)} | ${fmt(s.totals.all)} | ${fmt(s.reliableAnyQuality)} | **${fmt(s.now.stars)}** | ${fmt(s.wide.stars)} | ${fmt(s.now.environmentOrCrowded)} / ${fmt(s.wide.environmentOrCrowded)} |`);
  L.push('', '- "poe" is parallax_over_error.',
    '- Columns "poe ≥ 20" and "poe ≥ 5" count gaia_source stars not flagged unreliable, plus the NSS recoveries.',
    '- "Sources in shell (all)" means any parallax in the range, whatever its error or flag.', '',
    '### What each threshold loses', '', '| Shell (pc) | Lost by poe ≥ 5 | Lost by poe ≥ 20 | ≥ 20 against ≥ 5 | Flagged unreliable and dropped (≥ 20 / ≥ 5) |', '|---|---:|---:|---:|---:|');
  for (const s of shells) L.push(`| ${shellName(s)} | ${fmt(s.loss.wide.lost)} (${pct(s.loss.wide.fraction)}) | ${fmt(s.loss.now.lost)} (${pct(s.loss.now.fraction)}) | ${fmt(s.loss.nowAgainstWide.lost)} (${pct(s.loss.nowAgainstWide.fraction)}) | ${fmt(s.now.unreliableTrueDropped)} / ${fmt(s.wide.unreliableTrueDropped)} |`);
  L.push('', 'The losses are counted against the sources of the shell not flagged unreliable, whatever their parallax error. Many of the sources lost are faint, and their parallax is compatible with a larger or smaller distance. The loss of stars truly in the shell is not the same as these numbers.', '',
    '### Data quality', '', '| Shell (pc) | Distance error, median (≥ 20 / ≥ 5) | Distance error, 90th pct (≥ 20 / ≥ 5) | With radial velocity (≥ 20 / ≥ 5) | Faintest seen: M_G, 99th pct (≥ 20 / ≥ 5) | Limit from G = 20.7 at the outer edge |', '|---|---:|---:|---:|---:|---:|');
  for (const s of shells) L.push(`| ${shellName(s)} | ${pct(s.now.relErr.median, 2)} / ${pct(s.wide.relErr.median, 2)} | ${pct(s.now.relErr.p90, 2)} / ${pct(s.wide.relErr.p90, 2)} | ${pct(s.now.radialVelocity.fraction)} / ${pct(s.wide.radialVelocity.fraction)} | ${mag(s.now.absMagG.p99)} / ${mag(s.wide.absMagG.p99)} | ${mag(s.faintLimitAtEdge)} |`);
  L.push('', '- The distance error is parallax_error / parallax, the relative error of 1000 / parallax to first order.',
    '- The radial-velocity share counts gaia_source stars (not the NSS recoveries).',
    `- M_G = G + 5 log10(parallax / 100 mas), without extinction. Stars without G are not counted (${fmt(shells.reduce((t, s) => t + s.now.absMagG.noG, 0))} at ≥ 20, all shells).`,
    `- "Limit" is the M_G of a star with G = ${G_LIMIT} at the outer edge of the shell.`, '',
    '### File size, in the binary format of today', '',
    'Measured on assets/cosmos (read only):',
    `- **${format.perStar.stars} bytes per star** in the stars file (stars-100pc.bin; columns ${format.fields.join(', ')}).`,
    `- ${format.perStar.motion} more for the motion (cosmos-motion.bin) and ${format.perStar.ids} for the identifiers (cosmos-ids.bin): ${format.perStar.all} bytes per star in all.`,
    `- gzip -9 on stars-100pc.bin keeps ${pct(format.gzipRatio)} of it. For the farther shells that is only an estimate, if the file is served compressed.`, '',
    '| Shell (pc) | Stars file, poe ≥ 20 | gzip est. | Stars + motion + ids, poe ≥ 20 | Stars file, poe ≥ 5 | Stars + motion + ids, poe ≥ 5 |', '|---|---:|---:|---:|---:|---:|');
  for (const s of shells) L.push(`| ${shellName(s)} | ${mb(s.now.size.stars)} | ${mb(s.now.sizeGzipEstimate)} | ${mb(s.now.size.all)} | ${mb(s.wide.size.stars)} | ${mb(s.wide.size.all)} |`);
  const cn = cum('now'); const cw = cum('wide');
  L.push('', 'Cumulative tiers (everything within the radius):', '', '| Tier | Stars, poe ≥ 20 | Stars file | Stars + motion + ids | Stars, poe ≥ 5 | Stars file | Stars + motion + ids |', '|---|---:|---:|---:|---:|---:|---:|');
  shells.forEach((s, i) => L.push(`| ${s.shellPc[1]} pc | ${fmt(cn[i])} | ${mb(cn[i] * format.perStar.stars)} | ${mb(cn[i] * format.perStar.all)} | ${fmt(cw[i])} | ${mb(cw[i] * format.perStar.stars)} | ${mb(cw[i] * format.perStar.all)} |`));
  const c = data.comparison;
  L.push('', '## Comparison with the application (0–100 pc, poe ≥ 20)', '',
    `The archive gives **${fmt(c.archive)}** stars:`,
    `- ${fmt(c.reliable)} gaia_source sources not flagged unreliable;`,
    `- ${fmt(c.nss)} recovered from the NSS tables (the application has ${fmt(c.nssApp)}).`, '',
    `The application has **${fmt(c.app)}** stars, ${fmt(c.appGaia)} of them from Gaia DR4. The steps from one number to the other come from cosmos-meta.json:`, '',
    '| Step | Stars |', '|---|---:|',
    `| Archive (this survey) | ${fmt(c.archive)} |`,
    `| − environment solutions not confirmed by GCNS | −${fmt(c.notConfirmedEnv)} |`,
    `| − within 10 pc, confirmed neither by the DPAC sample nor by GCNS | −${fmt(c.notConfirmed10)} |`,
    `| + flagged unreliable but in gaiadr4.nearest_stars_dynamics | +${fmt(c.flaggedKept)} |`,
    `| − duplicates closer than 120 mas | −${fmt(c.duplicates)} |`,
    `| = Gaia DR4 stars expected | ${fmt(c.expectedGaia)} |`,
    `| Gaia DR4 stars in the application | ${fmt(c.appGaia)} |`,
    `| + Hipparcos, GCNS missing list, Kervella et al. (bright stars Gaia lacks) | +${fmt(c.app - c.appGaia)} |`,
    `| = application | ${fmt(c.app)} |`, '',
    c.difference === 0 ? 'The two counts agree exactly.' : `Difference left: ${c.difference > 0 ? '+' : ''}${fmt(c.difference)} (application minus expected). ${c.note}`, '',
    '## How the archive was asked', '',
    `- ${jobs.count} jobs in all, at most ${PARALLEL} at a time, ${jobs.seconds.toFixed(0)} s of archive time in total.`,
    `- Every query was cut into ${SKY.length} source_id ranges of 0.2e18, as in build-cosmos. The NSS joins were cut too: asked whole, the archive stopped them.`,
    `- A range the archive stopped was halved: ${jobs.halved.length ? `${jobs.halved.length} times (the ranges are listed in the json)` : 'never'}.`,
    `- No answer reached the ${fmt(ROW_LIMIT)}-row cut of the archive (an answer that long would be refused).`, '',
    '## Exact queries', '',
    'Every query is run for each source_id range [`<a>`, `<b>`), and the answers are added up.', '');
  const q = queries(); for (const [k, t] of Object.entries({ ...q.sliced, ...q.whole })) L.push(`**${k}**`, '', '```sql', t, '```', '');
  L.push('The same numbers are in tmp/cosmos-tiers-survey.json. That file is not versioned; this report is.', '');
  return L.join('\n');
}

async function main() {
  const log = (m) => console.log(m);
  const format = formatOfToday();
  const q = queries();
  const tasks = [
    ...Object.keys(q.whole).map((kind) => () => ask(kind, null, log)),
    ...Object.keys(q.sliced).flatMap((kind) => SKY.map((r) => () => ask(kind, r, log))),
  ];
  const kinds = [...Object.keys(q.whole), ...Object.keys(q.sliced).flatMap((k) => SKY.map(() => k))];
  const answers = await pool(tasks);
  const all = {}; for (const k of Object.keys({ ...q.sliced, ...q.whole })) all[k] = [];
  answers.forEach((parts, i) => all[kinds[i]].push(...parts));
  // every range of every sliced kind is covered exactly once
  for (const k of Object.keys(q.sliced)) {
    const covered = all[k].map((p) => p.range.map(BigInt)).sort((x, y) => (x[0] < y[0] ? -1 : 1));
    covered.forEach((r, i) => { const want = i === 0 ? 0n : covered[i - 1][1]; if (r[0] !== want) throw new Error(`${k}: ranges do not join at ${want}`); });
    if (covered[covered.length - 1][1] !== SKY[SKY.length - 1][1]) throw new Error(`${k}: ranges do not reach the end`);
  }
  const rows = Object.fromEntries(Object.entries(all).map(([k, parts]) => [k, parts.flatMap((p) => p.rows)]));
  const shells = SHELLS.map((shell) => summarise(shell, Object.fromEntries(Object.entries(rows).map(([k, r]) => [k, rowsOfShell(r, shell)])), format));
  for (const s of shells) log(`${shellName(s)} pc: poe>=20 ${s.now.stars}   poe>=5 ${s.wide.stars}`);
  const parts = Object.values(all).flat();
  const jobs = { count: parts.length, seconds: parts.reduce((s, p) => s + p.seconds, 0), halved: parts.filter((p) => p.depth > 0).map((p) => ({ kind: p.kind, range: p.range, depth: p.depth })) };
  const first = shells[0].now; const sel = format;
  const comparison = {
    archive: first.stars, reliable: first.reliable, nss: first.nss.acceleration + first.nss.orbit, nssApp: sel.added.recoveredFromNssAcceleration + sel.added.recoveredFromNssOrbit,
    notConfirmedEnv: sel.notConfirmed['gaia_source_environment solution not confirmed by GCNS'] ?? 0, notConfirmed10: sel.notConfirmed['within 10 pc, confirmed neither by the DPAC sample nor by GCNS'] ?? 0,
    flaggedKept: sel.added.flaggedButInNearestStarsDynamics, duplicates: sel.duplicatesDropped, appGaia: sel.bySource['Gaia DR4'], app: sel.starsInApp,
  };
  comparison.expectedGaia = comparison.archive - comparison.notConfirmedEnv - comparison.notConfirmed10 + comparison.flaggedKept - comparison.duplicates;
  comparison.difference = comparison.appGaia - comparison.expectedGaia;
  comparison.note = 'build-cosmos counts the parallax_over_error as parallax / parallax_error on the downloaded values, the archive by its own column; the bins of 50 pc put a star at exactly 100 pc (parallax 10 mas) in the next shell.';
  let caps = ''; let gaiaSourceRows = null;
  if (!process.argv.includes('--report')) {
    try { caps = await (await ok(`${TAP}/capabilities`)).text(); } catch (err) { log(`capabilities not read: ${err.message}`); }
    try { gaiaSourceRows = num(parseCsv((await runJob("SELECT size FROM tap_schema.tables WHERE table_name = 'gaiadr4.gaia_source'")).text)[0].size); } catch (err) { log(`table size not read: ${err.message}`); }
  } else if (fs.existsSync(OUT_JSON)) { const old = JSON.parse(fs.readFileSync(OUT_JSON, 'utf8')); caps = (old.archive.adql || []).map((v) => `ADQL#v${v}`).join(' '); gaiaSourceRows = old.archive.gaiaSourceRows; }
  const adql = [...caps.matchAll(/ADQL#v([\d.]+)/g)].map((m) => m[1]).filter((v, i, a) => a.indexOf(v) === i);
  const times = parts.map((p) => p.at).sort();
  const data = {
    task: 'COS-V2-01', ranAt: new Date().toISOString(), answersFrom: times[0], answersTo: times[times.length - 1],
    archive: { tap: TAP, release: 'Gaia DR4 (gaiadr4.gaia_source)', adql, gaiaSourceRows },
    method: { thresholds: QUALITY, binsPerFactor4: BIN_PER_FACTOR4, absMagStep: MG_STEP, distanceStepPc: D_STEP, gLimit: G_LIMIT, exclusions: RELIABLE },
    format: { starsInApp: format.starsInApp, perStar: format.perStar, gzipRatio: format.gzipRatio, fields: format.fields },
    shells, comparison, jobs, queries: { sliced: q.sliced, whole: q.whole },
  };
  fs.mkdirSync(path.dirname(OUT_JSON), { recursive: true });
  fs.writeFileSync(OUT_JSON, `${JSON.stringify(data, null, 1)}\n`);
  fs.writeFileSync(OUT_DOC, report(data));
  log(`written ${path.relative(ROOT, OUT_JSON)} and ${path.relative(ROOT, OUT_DOC)}`);
  log(JSON.stringify(comparison));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exitCode = 1; });
