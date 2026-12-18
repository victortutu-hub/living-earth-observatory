// INS-01: builds src/sun/data/sun-interior.json, the data of "Inside the Sun", from two public sources kept OUT of git:
//   - Model S (Christensen-Dalsgaard et al. 1996, Science 272, 1286), GONG format, corrected file l5bi.d.15, from the
//     author's page; read from tmp/ins01/source/ and checked against the sha256 recorded below (refused if it differs);
//   - the HMI 2D RLS inversions of the internal rotation (JSOC series hmi.V_sht_2drls, 72-day sets), read from
//     tmp/ins01/hmi/<T_START>/{rot.2d,err.2d,rmesh.orig} and listed in tmp/ins01/hmi/manifest.json.
// Only extracted values go into git, with their citation. No new dependency.
//
// Usage:
//   node tools/build-sun-interior.mjs --fetch          download the sources into tmp/ins01 (network; tools/ only)
//   node tools/build-sun-interior.mjs                  build the JSON from the local sources
//   node tools/build-sun-interior.mjs --model <file> --out <file>   (tests: another source file / output path)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const TMP = path.join(ROOT, 'tmp', 'ins01');
const HMI_DIR = path.join(TMP, 'hmi');

export const MODEL_S = Object.freeze({
  name: 'Model S (l5bi.d.15, GONG format)',
  pageUrl: 'https://users-phys.au.dk/jcd/solar_models/',
  url: 'https://users-phys.au.dk/jcd/solar_models/fgong.l5bi.d.15',
  formatNotesUrl: 'https://users-phys.au.dk/jcd/solar_models/file-format.pdf',
  file: 'fgong.l5bi.d.15',
  bytes: 1005638,
  sha256: '7882c788a9263f97fff3fc652a1024c2ed50c3a38c389feece82622cfd021570',
  citation: 'Christensen-Dalsgaard, J., Däppen, W., Ajukov, S. V., et al. 1996, The current state of solar modeling, Science 272, 1286-1292',
  // Searched on 2026-12-18: the author's page and the GitHub archive jcd11/LRSP_models (no LICENSE file, GitHub license: null,
  // no mention of licence, copyright or redistribution in its README). Only extracted values are distributed here.
  license: 'not stated',
});

export const HMI = Object.freeze({
  series: 'hmi.V_sht_2drls',
  seriesNote: '2d rls inversions for rotation',
  docUrl: 'http://jsoc.stanford.edu/HMI/Global_products.html',
  listUrl: 'http://jsoc.stanford.edu/cgi-bin/ajax/jsoc_info?ds=hmi.V_sht_2drls[][][][138240][36]&op=rs_list&key=T_START,LMIN,LMAX,NDT,NACOEFF,RADEXP,LATEXP,TAG,VERSION,QUALITY&seg=rot,err,mesh',
  fileBase: 'http://jsoc.stanford.edu',
  selection: { NDT: 138240, NACOEFF: 36, note: 'NDT = 138240 cadences of 45 s = 72 days; 36 a-coefficients (the finest latitudinal resolution of the three published, 6/18/36)' },
  citation: 'Larson, T. P. & Schou, J. 2018, Global-Mode Analysis of Full-Disk Data from the Michelson Doppler Imager and the Helioseismic and Magnetic Imager, Solar Physics 293, 29; Schou, J. et al. 2012, Solar Physics 275, 229 (HMI)',
});

// The fixed values of the plan (INS-01), each with its method and source.
const MEASURED = Object.freeze({
  convectionZoneBase: { r: 0.713, uncertainty: 0.003, method: 'measured (helioseismic inversion of the sound speed)', source: 'Christensen-Dalsgaard, J., Gough, D. O. & Thompson, M. J. 1991, ApJ 378, 413' },
  tachocline: { r: 0.693, uncertainty: 0.003, latitudeDeg: 0, method: 'measured (helioseismic inversion of the rotation, at the equator)', source: 'Charbonneau, P., Christensen-Dalsgaard, J., Henning, R., et al. 1999, ApJ 527, 445' },
  photosphereTeff: { T: 5772, method: 'nominal', source: 'IAU 2015 Resolution B3 (nominal solar effective temperature)' },
});

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const sig = (x, n = 5) => (x === 0 || !Number.isFinite(x) ? x : Number(x.toPrecision(n)));

// ---- Model S (GONG format: J. Christensen-Dalsgaard, "File format for GONG solar model project", 2005, sections 2.2-2.4).
/** Reads a GONG file: header (4 text records), nn/iconst/ivar/ivers, glob(iconst), var(ivar, nn), reals in fields of 16 columns. */
export function readGong(text) {
  const lines = text.split(/\r?\n/);
  const [nn, iconst, ivar, ivers] = lines[4].trim().split(/\s+/).map(Number);
  const nums = [];
  for (const line of lines.slice(5)) {
    const body = line.replace(/\s+$/, '');
    for (let i = 0; i < body.length; i += 16) { const s = body.slice(i, i + 16).trim(); if (s) nums.push(Number(s.replace(/[dD]/, 'E'))); }
  }
  if (nums.length !== iconst + nn * ivar) throw new Error(`GONG: ${nums.length} values, expected ${iconst + nn * ivar}`);
  const glob = nums.slice(0, iconst);
  const [M, R, L] = glob;
  const points = [];
  for (let n = 0; n < nn; n += 1) {
    const v = nums.slice(iconst + n * ivar, iconst + (n + 1) * ivar);
    // var(1) r [cm], var(2) ln q (q = m/M), var(3) T [K], var(4) p [dyn/cm^2], var(5) rho [g/cm^3], var(7) L(r) [erg/s],
    // var(15) A = (1/Gamma1) dlnp/dlnr - dlnrho/dlnr (positive where the stratification is stable)
    points.push({ x: v[0] / R, q: Math.exp(v[1]), T: v[2], P: v[3], rho: v[4], L: v[6] / L, A: v[14] });
  }
  points.sort((a, b) => a.x - b.x);
  return { name: lines[0].trim(), header: lines.slice(1, 4).map((l) => l.trim()).filter(Boolean), nn, iconst, ivar, ivers, M, R, L, age: glob[12], points };
}

/** Linear interpolation of points (sorted by x) at x; `log` interpolates the logarithm. */
function interp(points, key, x, log = false) {
  let lo = 0; let hi = points.length - 1;
  if (x <= points[0].x) return points[0][key];
  if (x >= points[hi].x) return points[hi][key];
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (points[mid].x <= x) lo = mid; else hi = mid; }
  const a = points[lo]; const b = points[hi];
  const t = (x - a.x) / (b.x - a.x);
  return log ? Math.exp(Math.log(a[key]) + t * (Math.log(b[key]) - Math.log(a[key]))) : a[key] + t * (b[key] - a[key]);
}

/** The radius (on the mesh) where f(point) first crosses `level` going outwards, linearly between the two mesh points. */
function crossing(points, f, level, from = 0) {
  for (let i = 1; i < points.length; i += 1) {
    if (points[i].x < from) continue;
    const a = f(points[i - 1]); const b = f(points[i]);
    if ((a - level) * (b - level) <= 0 && a !== b) return points[i - 1].x + ((level - a) / (b - a)) * (points[i].x - points[i - 1].x);
  }
  return null;
}

/** The sampled radii: every 0.01 R, every 0.0025 R from 0.66 to 0.76, and 41 points closing in on the surface (0.95 -> 0.9999). */
export function profileRadii() {
  const set = new Set();
  for (let i = 0; i <= 100; i += 1) set.add(Number((i / 100).toFixed(6)));
  for (let i = 0; i <= 40; i += 1) set.add(Number((0.66 + i * 0.0025).toFixed(6)));
  for (let i = 0; i <= 40; i += 1) set.add(Number((1 - 10 ** -(1.3 + (i * 2.7) / 40)).toFixed(6)));
  return [...set].sort((a, b) => a - b);
}

export function buildStructure(model) {
  const { points } = model;
  const profile = profileRadii().map((x) => [
    x, sig(interp(points, 'T', x, true)), sig(interp(points, 'rho', x, true)), sig(interp(points, 'P', x, true)), sig(interp(points, 'L', x), 6), sig(interp(points, 'q', x), 6),
  ]);
  const centre = points[0];
  const coreR = crossing(points, (p) => p.L, 0.99);
  // Base of the convection zone in the model: where A (var 15) falls to 0 going outwards above 0.5 R (the stratification
  // becomes neutral, nabla = nabla_ad).
  const czModel = crossing(points, (p) => p.A, 0, 0.5);
  return {
    profile, centre, coreR: sig(coreR, 5), czModel: sig(czModel, 5),
    Lmax: sig(Math.max(...points.map((p) => p.L)), 7),
  };
}

// ---- HMI rotation (rot.2d: rows = every 4th radius of rmesh.orig, columns = latitude 90 - i*15/8 deg, nHz; err.2d alike).
const readTable = (file) => fs.readFileSync(file, 'utf8').trim().split(/\r?\n/).map((l) => l.trim().split(/\s+/).map(Number));

export function readHmiSet(dir) {
  const mesh = fs.readFileSync(path.join(dir, 'rmesh.orig'), 'utf8').trim().split(/\s+/).map(Number).filter((_, i) => i % 4 === 0);
  const rot = readTable(path.join(dir, 'rot.2d'));
  const err = readTable(path.join(dir, 'err.2d'));
  if (rot.length !== mesh.length || err.length !== mesh.length || rot.some((r) => r.length !== 49) || err.some((r) => r.length !== 49)) throw new Error(`HMI set ${dir}: unexpected shape`);
  return { mesh, rot, err };
}

/** Bilinear value of a native table (rows on `mesh`, 49 latitude columns) at radius x, latitude lat (deg). */
function tableAt(table, mesh, x, lat) {
  let i = 0; while (i < mesh.length - 2 && mesh[i + 1] < x) i += 1;
  const tr = Math.min(1, Math.max(0, (x - mesh[i]) / (mesh[i + 1] - mesh[i])));
  const c = ((90 - lat) * 8) / 15; const j = Math.min(47, Math.floor(c)); const tc = c - j;
  const row = (k) => table[k][j] * (1 - tc) + table[k][j + 1] * tc;
  return row(i) * (1 - tr) + row(i + 1) * tr;
}

export const ROTATION_GRID = Object.freeze({ r: { from: 0.5, to: 1.0, step: 0.01 }, latDeg: { from: 0, to: 90, step: 5 } });
// Validity of the averaged inversion (written into the JSON). The RLS inversion of the odd a-coefficients sees only the
// part of the rotation symmetric about the equator and loses resolution near the pole and deep inside; a grid point is
// kept when the formal error of a single 72-day set there is at most maxErrNhz and its latitude is at most maxLatDeg.
// Below r = 0.5 nothing is given at all ("not resolved").
export const VALIDITY = Object.freeze({ minR: 0.5, maxLatDeg: 75, maxErrNhz: 5 });

export function buildRotation(sets) {
  const mesh = sets[0].mesh;
  for (const s of sets) if (s.mesh.length !== mesh.length || s.mesh.some((v, i) => Math.abs(v - mesh[i]) > 1e-6)) throw new Error('HMI sets on different radial meshes');
  const mean = mesh.map((_, i) => Array.from({ length: 49 }, (__, j) => sets.reduce((sum, s) => sum + s.rot[i][j], 0) / sets.length));
  const errMedian = mesh.map((_, i) => Array.from({ length: 49 }, (__, j) => { const v = sets.map((s) => s.err[i][j]).sort((a, b) => a - b); return v[v.length >> 1]; }));
  const radii = []; for (let k = 0; k <= 50; k += 1) radii.push(Number((0.5 + k * 0.01).toFixed(2)));
  const lats = []; for (let k = 0; k <= 18; k += 1) lats.push(k * 5);
  const omega = radii.map((x) => lats.map((lat) => Number(tableAt(mean, mesh, x, lat).toFixed(1))));
  const err = radii.map((x) => lats.map((lat) => Number(tableAt(errMedian, mesh, x, lat).toFixed(2))));
  const valid = radii.map((x, a) => lats.map((lat, b) => (x >= VALIDITY.minR && lat <= VALIDITY.maxLatDeg && err[a][b] <= VALIDITY.maxErrNhz ? 1 : 0)));
  return { radii, lats, omega, err, valid };
}

// ---- Download (only with --fetch; the page never asks these servers).
async function download(url, file) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buf);
  return buf;
}

async function fetchSources() {
  const modelFile = path.join(TMP, 'source', MODEL_S.file);
  if (!fs.existsSync(modelFile)) await download(MODEL_S.url, modelFile);
  console.log(`Model S: ${modelFile} ${fs.statSync(modelFile).size} B sha256 ${sha256(fs.readFileSync(modelFile))}`);
  const list = await (await fetch(HMI.listUrl.replace(/\[/g, '%5B').replace(/\]/g, '%5D'))).json();
  if (list.status !== 0) throw new Error(`JSOC list: status ${list.status}`);
  const key = (name) => list.keywords.find((k) => k.name === name).values;
  const seg = (name) => list.segments.find((s) => s.name === name).values;
  const sets = key('T_START').map((tStart, i) => ({ tStart, version: key('VERSION')[i], quality: key('QUALITY')[i], paths: { 'rot.2d': seg('rot')[i], 'err.2d': seg('err')[i], 'rmesh.orig': seg('mesh')[i] } }));
  let bytes = 0;
  for (const set of sets) {
    set.files = {};
    for (const [name, p] of Object.entries(set.paths)) {
      const file = path.join(HMI_DIR, set.tStart.slice(0, 10), name);
      const buf = fs.existsSync(file) ? fs.readFileSync(file) : await download(`${HMI.fileBase}${p}`, file);
      bytes += buf.length;
      set.files[name] = { bytes: buf.length, sha256: sha256(buf) };
    }
  }
  fs.writeFileSync(path.join(HMI_DIR, 'manifest.json'), `${JSON.stringify({ series: HMI.series, listed: new Date().toISOString(), selection: HMI.selection, sets, bytes }, null, 1)}\n`);
  console.log(`HMI: ${sets.length} sets, ${bytes} B, first ${sets[0].tStart}, last ${sets.at(-1).tStart}`);
}

// ---- Build.
export function build({ modelPath = path.join(TMP, 'source', MODEL_S.file), outPath = path.join(ROOT, 'src', 'sun', 'data', 'sun-interior.json') } = {}) {
  const raw = fs.readFileSync(modelPath);
  const got = sha256(raw);
  if (got !== MODEL_S.sha256) throw new Error(`refused: ${modelPath} has sha256 ${got}, recorded ${MODEL_S.sha256}; nothing written`);
  const model = readGong(raw.toString('latin1'));
  const s = buildStructure(model);

  const manifest = JSON.parse(fs.readFileSync(path.join(HMI_DIR, 'manifest.json'), 'utf8'));
  const sets = manifest.sets.map((set) => {
    const dir = path.join(HMI_DIR, set.tStart.slice(0, 10));
    for (const [name, f] of Object.entries(set.files)) {
      const h = sha256(fs.readFileSync(path.join(dir, name)));
      if (h !== f.sha256) throw new Error(`refused: ${dir}/${name} differs from tmp/ins01/hmi/manifest.json; nothing written`);
    }
    return readHmiSet(dir);
  });
  const rotation = buildRotation(sets);
  const tStarts = manifest.sets.map((set) => set.tStart);
  const lastEnd = new Date(Date.parse(`${tStarts.at(-1).slice(0, 10).replace(/\./g, '-')}T00:00:00Z`) + 72 * 86400e3).toISOString().slice(0, 10);

  const data = {
    format: 'luminomorphism.sun-interior/1',
    note: 'Inside the Sun (INS-01). Interior values from Model S (computed, a published solar model); the base of the convection zone and the tachocline are helioseismic measurements; the rotation is the mean of the HMI 72-day 2D RLS inversions. Built by tools/build-sun-interior.mjs; the source files are not distributed.',
    source: {
      modelS: { name: MODEL_S.name, url: MODEL_S.url, page: MODEL_S.pageUrl, formatNotes: MODEL_S.formatNotesUrl, file: MODEL_S.file, bytes: MODEL_S.bytes, sha256: MODEL_S.sha256, citation: MODEL_S.citation, license: MODEL_S.license,
        header: [model.name, ...model.header], format: { nn: model.nn, iconst: model.iconst, ivar: model.ivar, ivers: model.ivers },
        columns: { r: 'var(1) r [cm]', m: 'var(2) ln q, q = m/M', T: 'var(3) T [K]', P: 'var(4) p [dyn/cm^2]', rho: 'var(5) rho [g/cm^3]', L: 'var(7) L(r) [erg/s]', A: 'var(15) (1/Gamma1) dlnp/dlnr - dlnrho/dlnr' },
        globals: { M_g: model.M, R_cm: model.R, L_erg_s: model.L, ageYr: model.age } },
      measured: MEASURED,
    },
    control: { centralT_K: centre(s).T, centralRho_g_cm3: centre(s).rho, centralP_dyn_cm2: centre(s).P, LmaxOverLsun: s.Lmax,
      note: 'values of the innermost mesh point of the source file, for the tests (the file itself is not in git)' },
    profile: {
      columns: ['r/R', 'T [K]', 'rho [g/cm^3]', 'P [dyn/cm^2]', 'L/Lsun', 'm/Msun'],
      provenance: 'COMPUTED (Model S)',
      sampling: 'every 0.01 R, every 0.0025 R from 0.66 to 0.76 R, 41 points from 0.95 to 0.9999 R; T, rho, P interpolated in log, L and m linearly, between the mesh points of the file',
      note: 'L(r) reaches its maximum ' + s.Lmax + ' Lsun inside the radiative zone and falls back to 1 at the surface (the gravitational energy term of the model); it is not a reading error.',
      points: s.profile,
    },
    layers: {
      convention: 'Shell 1 core: centre to the radius where L(r) reaches 99 % of the surface luminosity (computed from the file). Shell 2 radiative zone: core to the tachocline (0.693 R, measured at the equator). Shell 3 tachocline: the thin shear layer from 0.693 R to the measured base of the convection zone (0.713 R). Shell 4 convection zone: 0.713 R to the photosphere (1 R). Shell 5 and above: observed layers (r >= 1).',
      core: { r: s.coreR, method: 'computed: L(r) = 0.99 Lsun, linear between mesh points', source: MODEL_S.citation },
      tachocline: MEASURED.tachocline,
      convectionZoneBase: { ...MEASURED.convectionZoneBase, model: { r: s.czModel, method: 'computed: radius where var(15) falls to 0 going outwards (nabla = nabla_ad)', source: MODEL_S.citation } },
      photosphere: { r: 1, Teff: MEASURED.photosphereTeff.T, method: MEASURED.photosphereTeff.method, source: MEASURED.photosphereTeff.source },
    },
    rotation: {
      source: { series: HMI.series, note: HMI.seriesNote, doc: HMI.docUrl, selection: HMI.selection, sets: tStarts.length, version: [...new Set(manifest.sets.map((x) => x.version))], quality: [...new Set(manifest.sets.map((x) => x.quality))],
        firstStart: tStarts[0], lastStart: tStarts.at(-1), lastEnd, downloadedBytes: manifest.bytes,
        rotFilesSha256: sha256(Buffer.from(manifest.sets.map((x) => x.files['rot.2d'].sha256).join('\n'))), citation: HMI.citation },
      method: 'mean of the rotation rate of all sets on their native grid (rmesh.orig every 4th point x latitude 90 - i*15/8 deg), then bilinear on this grid. The inversion of the odd a-coefficients is symmetric about the equator: one hemisphere stands for both (the hemispheres are averaged by construction).',
      units: 'nHz',
      grid: { r: rotation.radii, latDeg: rotation.lats },
      omega: rotation.omega,
      errSingleSetNhz: rotation.err,
      valid: rotation.valid,
      validity: { rule: `valid when r >= ${VALIDITY.minR} R, latitude <= ${VALIDITY.maxLatDeg} deg and the median formal error of one 72-day set <= ${VALIDITY.maxErrNhz} nHz; below ${VALIDITY.minR} R no value is given (not resolved)`, ...VALIDITY,
        basis: 'a convention of this observatory: the formal RLS errors stay small near the pole and deep inside (at most ' + Math.max(...rotation.err.flat()) + ' nHz on this grid), but the resolution of the inversion is lost there, so the cut is made on latitude and depth; see Howe, R. 2009, Solar Interior Rotation and its Variation, Living Rev. Solar Phys. 6, 1' },
      provenance: 'COMPUTED from measurements (helioseismic inversion of HMI Doppler data)',
    },
  };
  const json = `${JSON.stringify(data)}\n`;
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, json);
  return { outPath, bytes: Buffer.byteLength(json), data };
}
const centre = (s) => ({ T: s.centre.T, rho: s.centre.rho, P: s.centre.P });

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
  try {
    if (process.argv.includes('--fetch')) await fetchSources();
    else {
      const { outPath, bytes, data } = build({ modelPath: arg('--model') ? path.resolve(arg('--model')) : undefined, outPath: arg('--out') ? path.resolve(arg('--out')) : undefined });
      const gz = (await import('node:zlib')).gzipSync(fs.readFileSync(outPath)).length;
      console.log(`wrote ${path.relative(ROOT, outPath)}: ${bytes} B, gzip ${gz} B; centre T ${data.control.centralT_K} K rho ${data.control.centralRho_g_cm3} g/cm3; core ${data.layers.core.r} R; CZ base model ${data.layers.convectionZoneBase.model.r} R vs measured 0.713; rotation ${data.rotation.source.sets} sets ${data.rotation.source.firstStart} .. ${data.rotation.source.lastEnd}`);
    }
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
