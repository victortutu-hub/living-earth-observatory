// LOT 106: deploy archive builder (DEPLOY-cPanel-WinSCP.md §0b), ported from tmp/lot105/build51.py.
//
//   node tools/build-deploy.mjs --lot 52                 -> exports/deploy-himalaya-52.{zip,manifest.txt,assets-himalaya.txt}
//   node tools/build-deploy.mjs --name deploy-himalaya-52
//   options: --out-dir <dir> (default exports), --previous <exports/deploy-himalaya-51> (default: newest numbered one)
//
// Rules (same as build51.py):
// - the files come from git HEAD (blob bytes, LF), never from the working tree; the working tree must
//   match HEAD on the deployed paths (an EOL-only difference is reported and the HEAD blob is shipped);
// - no dev/ path, no \r in a text file;
// - an existing archive, manifest or asset list is never overwritten;
// - manifest lines "<sha256>  <path>", sorted by path, each ending in \n;
// - assets list "<sha256> <bytes, width 10>  <path>" for assets/ and lib/ after a fixed header line;
// - DEPLOY-PREP-01: the files of DEPLOY_EXCLUDE (lab code, the lab page, the WebGPU build of three) are left out, and
//   the import graph fails if anything shipped depends on one of them;
// - the import graph (Regula 2) and the CSS ?v= guard (Regula 6) run before anything is written,
//   and a failure means nothing is written;
// - the difference against the previous archive is reported (added / modified / removed).
// No dependency: node:zlib for deflate, tools/lib/zip-read.mjs to re-read the written archive.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { deflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { readZipEntries } from './lib/zip-read.mjs';
import { checkCssCacheBust, parseManifest } from './check-css-cache-bust.mjs';
import { collectSpecifiers, collectFromHtml, readAttribute, tokenize, DEV_ONLY_IMPORTS } from './check-import-urls.mjs';

/** The deployed roots (DEPLOY §0b Regula 1). Root assets/ files and vendor/ are not in the archive. */
export const DEPLOY_ROOTS = Object.freeze([
  'src', 'styles', 'lib', 'sw.js', 'index.html', 'earth-eonet-relief.html',
  'living-himalaya.html', 'living-protein.html', 'living-sun.html',
  'living-cosmos.html', // Living Cosmos v2, byte for byte the public page (COS-V2-26); its data travel apart (docs/cosmos-v2-launch.md)
  'assets/himalaya', 'assets/sky', 'assets/moon', 'assets/earth', 'assets/fonts',
]);
export const DEPLOY_PAGES = Object.freeze(DEPLOY_ROOTS.filter((root) => root.endsWith('.html')));
const V1_ONLY = ['app', 'figures', 'hr-view', 'ids', 'panel', 'pick', 'scene'].map((n) => `src/cosmos/cosmos-${n}.js`).concat('styles/cosmos.css');
/**
 * DEPLOY-PREP-01: files under the deployed roots that are never shipped, as long as no shipped page imports them
 * (checkImportGraph stops the build if one does). A prefix ends in '/', anything else is one exact path.
 */
export const DEPLOY_EXCLUDE = Object.freeze([
  Object.freeze({ match: 'src/lab/', reason: 'lab probes (COS-V2-02, COS-V2-03): local measurements, no public page' }),
  Object.freeze({ match: 'lab/', reason: 'lab pages (not a deployed root; listed so the rule holds if one is ever added)' }),
  // COS-V2-26: v1 of Living Cosmos. Living Cosmos v2 uses ten modules of src/cosmos/; these are the others, and the page and the style sheet of v1
  Object.freeze({ match: 'living-cosmos-v1.html', reason: 'the page of v1, kept for local comparison (not a deployed root; listed so the rule holds if it is ever added)' }),
  ...V1_ONLY.map((match) => Object.freeze({ match, reason: 'only the page of v1 uses it, and that page is not published' })),
  // The data of Living Cosmos (670 MB) go to the site once, in archives of their own: an archive of the code never holds them
  Object.freeze({ match: 'assets/cosmos-v2/', reason: 'the data of Living Cosmos, already on the site (not a deployed root; listed so the rule holds if it is ever added)' }),
]);
export const isExcluded = (name, exclude = DEPLOY_EXCLUDE) => exclude.some(({ match }) => (match.endsWith('/') ? name.startsWith(match) : name === match));
/** @param {{path: string}[]} entries  @returns {{kept: object[], excluded: object[]}} */
export function splitExcluded(entries, exclude = DEPLOY_EXCLUDE) {
  const kept = []; const excluded = [];
  for (const entry of entries) (isExcluded(entry.path, exclude) ? excluded : kept).push(entry);
  return { kept, excluded };
}
export const ASSETS_LIST_HEADER = '# sha256  bytes  path (assets/himalaya, sky, moon, earth, fonts and lib/, promoted with src/styles/pages)\n';
const TEXT_EXTENSIONS = /\.(?:m?js|css|html|json|txt|md|svg|glsl|wgsl|csv|geojson)$/i;

export const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

// ---------------------------------------------------------------- manifest / lists

/** @param {{path: string, hash: string}[]} entries */
export function formatManifest(entries) {
  return [...entries]
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map(({ hash, path: name }) => `${hash}  ${name}\n`).join('');
}

/** @param {{path: string, hash: string, size: number}[]} entries */
export function formatAssetsList(entries) {
  const rows = [...entries]
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .filter(({ path: name }) => name.startsWith('assets/') || name.startsWith('lib/'))
    .map(({ hash, size, path: name }) => `${hash} ${String(size).padStart(10)}  ${name}\n`);
  return ASSETS_LIST_HEADER + rows.join('');
}

/** Same order as the previous archives: each directory entry right before its first file. */
export function zipLayout(sortedPaths) {
  const seen = new Set();
  const order = [];
  for (const name of sortedPaths) {
    const parts = name.split('/');
    for (let i = 1; i < parts.length; i++) {
      const dir = `${parts.slice(0, i).join('/')}/`;
      if (!seen.has(dir)) { seen.add(dir); order.push(dir); }
    }
    order.push(name);
  }
  return order;
}

/** @param {Record<string,string>} previous path -> hash  @param {Record<string,string>} current */
export function diffManifests(previous, current) {
  const added = Object.keys(current).filter((name) => !(name in previous)).sort();
  const removed = Object.keys(previous).filter((name) => !(name in current)).sort();
  const modified = Object.keys(current).filter((name) => name in previous && previous[name] !== current[name]).sort();
  return { added, removed, modified };
}

export function assertNoOverwrite(files) {
  const existing = files.filter((file) => fs.existsSync(file));
  if (existing.length) throw new Error(`refusing to overwrite ${existing.join(', ')}`);
}

/**
 * Text files must be LF-only; dev/ never ships. Returns a list of problems.
 * The one exception to the \\r rule: a lib/ file whose sha256 is recorded in lib/MANIFEST.json is a
 * byte-exact copy of the npm tarball (tools/vendor-libs.mjs); e.g. satellite.js ships LICENSE.md with CRLF.
 */
export function contentProblems(entries) {
  const problems = [];
  const libManifest = entries.find((entry) => entry.path === 'lib/MANIFEST.json');
  const vendored = new Set(libManifest ? libManifest.data.toString('utf8').match(/\b[0-9a-f]{64}\b/g) || [] : []);
  for (const { path: name, data } of entries) {
    if (name.startsWith('dev/') || name.includes('/dev/')) problems.push(`dev path in archive: ${name}`);
    if (TEXT_EXTENSIONS.test(name) && data.includes(0x0d) && !(name.startsWith('lib/') && vendored.has(sha256(data)))) {
      problems.push(`\\r in text file: ${name}`);
    }
  }
  return problems;
}

/**
 * COS-V2-26: what the archive must hold of Living Cosmos, and what it must not: the public page is v2, reads its data from their public place, and the first page has the entrance. A list of problems.
 * @param {Map<string, Buffer>} files
 */
export function publicPageProblems(files) {
  const problems = []; const text = (name) => files.get(name)?.toString('utf8') ?? ''; const page = text('living-cosmos.html'); const first = text('index.html');
  if (!page.includes('id="cv2Stage"') || !page.includes('./src/cosmos-v2/app/main.js')) problems.push('living-cosmos.html is not Living Cosmos v2');
  if (page.includes('cosmosStage') || /src\/cosmos\/cosmos-app\.js|styles\/cosmos\.css/.test(page)) problems.push('living-cosmos.html is the page of v1');
  if (/name="robots"[^>]*noindex/.test(page)) problems.push('living-cosmos.html asks not to be listed');
  if (/\.\/tmp\//.test(page) || !page.includes('./assets/cosmos-v2/stars/files.json') || !text('src/cosmos-v2/app/config.js').includes("const PUBLISHED = 'assets/cosmos-v2/';")) problems.push('Living Cosmos does not read its data from assets/cosmos-v2/');
  for (const [what, part] of [['the button', 'id="cosmosEnter"'], ['its style sheet', './src/cosmos-v2/entry/entry.css'], ['its script', './src/cosmos-v2/entry/portal-entry.js']]) if (!first.includes(part)) problems.push(`index.html has no entrance into Living Cosmos (${what})`);
  if (!text('src/cosmos-v2/entry/portal-entry.js').includes("'../../../living-cosmos.html'")) problems.push('the entrance does not open living-cosmos.html');
  for (const name of files.keys()) if (/^(tmp|assets\/cosmos(-v2)?)\//.test(name) || isExcluded(name)) problems.push(`${name} must not be in the archive`);
  return problems;
}

// ---------------------------------------------------------------- zip writer

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(data) {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time, day };
}

/**
 * Writes the archive like build51.py (Python zipfile): directory entries (0o40755, MS-DOS dir bit),
 * files 0o644, deflate level 9 unless it does not shrink the entry, then stored.
 * @param {string[]} layout  @param {Map<string, Buffer>} files  @returns {Buffer}
 */
export function buildZip(layout, files, date = new Date()) {
  const { time, day } = dosDateTime(date);
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const name of layout) {
    const isDir = name.endsWith('/');
    const data = isDir ? Buffer.alloc(0) : files.get(name);
    if (!isDir && !data) throw new Error(`layout names ${name}, which has no content`);
    let method = 0;
    let stored = data;
    if (!isDir) {
      const packed = deflateRawSync(data, { level: 9 });
      if (packed.length < data.length) { method = 8; stored = packed; }
    }
    const crc = isDir ? 0 : crc32(data);
    const nameBytes = Buffer.from(name, 'utf8');
    const flags = /[^\x00-\x7f]/.test(name) ? 0x800 : 0;
    const version = 20; // as Python zipfile: 2.0 for every entry (stored, deflated, directory)
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(version, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(day, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(stored.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4); // made by: MS-DOS / zip 2.0, as Python zipfile on Windows
    central.writeUInt16LE(version, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(day, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(stored.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(isDir ? ((0o40755 << 16) | 0x10) >>> 0 : (0o644 << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, stored);
    centrals.push(central, nameBytes);
    offset += local.length + nameBytes.length + stored.length;
  }
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  if (offset > 0xffffffff || layout.length > 0xffff) throw new Error('archive too large for a non-ZIP64 writer');
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(layout.length, 8);
  end.writeUInt16LE(layout.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

// ---------------------------------------------------------------- Regula 2: import graph

/**
 * Declared exceptions to "a bare specifier must be mapped by the page's import map". Each one is a
 * literal dynamic import reached only statically: the importing code never runs it on that page.
 * The target must still resolve through the import map of at least one other deployed page.
 */
export const UNMAPPED_BARE_IMPORTS = Object.freeze([
  Object.freeze({
    importer: 'src/core/sky/sky-layer.js',
    specifier: 'three/addons/libs/zstddec.module.js',
    page: 'index.html',
    reason: 'default zstd loader of loadSkyLayer(); the gateway (src/gateway/sun-flight.js) passes its own zstd that never imports it',
  }),
]);

function stripQuery(specifier) {
  return /^([^?#]*)/.exec(specifier)[1];
}

function resolveFrom(importer, specifier) {
  return path.posix.normalize(path.posix.join(path.posix.dirname(importer), stripQuery(specifier)));
}

/** `new URL('<literal>.js', import.meta.url)` targets (module workers, runtime-built import URLs). */
export function collectModuleUrls(source) {
  const tokens = tokenize(source);
  const found = [];
  tokens.forEach((token, i) => {
    if (token.type !== 'word' || token.value !== 'URL' || tokens[i - 1]?.value !== 'new') return;
    const [open, literal, comma, imp, dot, meta] = tokens.slice(i + 1, i + 7);
    if (open?.value === '(' && literal?.type === 'string' && comma?.value === ','
      && imp?.value === 'import' && dot?.value === '.' && meta?.value === 'meta'
      && /\.m?js(?:[?#]|$)/.test(literal.value)) {
      found.push({ specifier: literal.value, line: literal.line });
    }
  });
  return found;
}

function importMapOf(html) {
  const maps = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
    .filter(([, attributes]) => readAttribute(attributes, 'type')?.toLowerCase() === 'importmap')
    .map(([, , body]) => JSON.parse(body).imports || {});
  return Object.assign({}, ...maps);
}

function mapBare(importMap, specifier) {
  if (importMap[specifier]) return importMap[specifier];
  const prefix = Object.keys(importMap).filter((key) => key.endsWith('/') && specifier.startsWith(key))
    .sort((a, b) => b.length - a.length)[0];
  return prefix ? importMap[prefix] + specifier.slice(prefix.length) : null;
}

/**
 * Regula 2: every module reachable from each deployed page resolves to a file in the archive.
 * Relative imports, literal dynamic imports, `new URL(..., import.meta.url)` modules, classic and
 * module <script src>, modulepreload links and import-map targets are checked; bare specifiers must
 * be mapped by the page's import map. Only DEV_ONLY_IMPORTS may point outside the archive.
 * @param {Map<string, Buffer>} files  @param {string[]} pages
 */
export function checkImportGraph(files, pages = DEPLOY_PAGES, { exclude = DEPLOY_EXCLUDE } = {}) {
  const errors = [];
  const exceptions = [];
  const visited = new Set();
  let edges = 0;
  let mapped = 0;
  let computed = 0;
  const text = (name) => files.get(name).toString('utf8');
  for (const page of pages) {
    if (!files.has(page)) { errors.push(`page ${page} is not in the archive`); continue; }
    const html = text(page);
    let importMap;
    try { importMap = importMapOf(html); } catch (error) { errors.push(`${page}: import map is not valid JSON (${error.message})`); continue; }
    for (const [key, target] of Object.entries(importMap)) {
      const resolved = resolveFrom(page, target);
      mapped += 1;
      if (!key.endsWith('/') && isExcluded(resolved, exclude)) { errors.push(`${page}: import map ${key} -> ${target} is excluded from the archive (DEPLOY_EXCLUDE)`); continue; }
      if (key.endsWith('/') ? ![...files.keys()].some((name) => name.startsWith(resolved.endsWith('/') ? resolved : `${resolved}/`)) : !files.has(resolved)) {
        errors.push(`${page}: import map ${key} -> ${target} is not in the archive`);
      }
    }
    const queue = [];
    const reach = (importer, specifier, line, dynamic = false) => {
      if (/^[a-z][a-z0-9+.-]*:/i.test(specifier)) return; // absolute URL: check:origins owns those
      let resolved;
      if (/^\.{0,2}\//.test(specifier)) {
        resolved = specifier.startsWith('/') ? stripQuery(specifier).slice(1) : resolveFrom(importer, specifier);
      } else {
        const target = mapBare(importMap, specifier);
        const declared = !target && UNMAPPED_BARE_IMPORTS.find((d) => d.importer === importer && d.specifier === specifier && d.page === page && dynamic);
        if (declared) { exceptions.push(`${importer}:${line} ${specifier} on ${page} (declared: ${declared.reason})`); return; }
        if (!target) { errors.push(`${importer}:${line}: bare specifier "${specifier}" has no import-map entry in ${page}`); return; }
        resolved = resolveFrom(page, target);
      }
      edges += 1;
      if (resolved.startsWith('dev/') && DEV_ONLY_IMPORTS.some((d) => d.importer === importer && d.module === resolved && d.dynamic === dynamic)) return;
      if (isExcluded(resolved, exclude)) { errors.push(`${importer}:${line}: ${specifier} -> ${resolved} is excluded from the archive (DEPLOY_EXCLUDE) but a shipped page depends on it (${page})`); return; }
      if (!files.has(resolved)) { errors.push(`${importer}:${line}: ${specifier} -> ${resolved} is not in the archive (${page})`); return; }
      if (/\.m?js$/.test(resolved) && !visited.has(`${page}|${resolved}`)) { visited.add(`${page}|${resolved}`); queue.push(resolved); }
    };
    const fromHtml = collectFromHtml(html);
    computed += fromHtml.computedDynamicImports;
    for (const { specifier, line, dynamic } of fromHtml.specifiers) reach(page, specifier, line, dynamic);
    for (const [, attributes] of html.matchAll(/<script\b([^>]*)>/gi)) {
      const type = readAttribute(attributes, 'type')?.toLowerCase();
      const src = readAttribute(attributes, 'src');
      if (src && type !== 'module') reach(page, src, 0);
    }
    while (queue.length) {
      const module = queue.shift();
      let found;
      try { found = collectSpecifiers(text(module)); } catch (error) { errors.push(`${module}: cannot scan (${error.message})`); continue; }
      computed += found.computedDynamicImports;
      for (const { specifier, line, dynamic } of found.specifiers) reach(module, specifier, line, dynamic);
      // Own code only: lib/ computes default URLs that src/ overrides at runtime
      // (e.g. KTX2Loader's transcoder path, set to vendor/basis/ by src/earth/ktx2-support.js).
      if (!module.startsWith('lib/')) for (const { specifier, line } of collectModuleUrls(text(module))) reach(module, specifier, line);
    }
  }
  const modules = new Set([...visited].map((key) => key.split('|')[1]));
  for (const d of UNMAPPED_BARE_IMPORTS) {
    if (!files.has(d.importer)) continue;
    const elsewhere = pages.some((page) => page !== d.page && files.has(page) && mapBare(importMapOf(text(page)), d.specifier)
      && files.has(resolveFrom(page, mapBare(importMapOf(text(page)), d.specifier))));
    if (!elsewhere) errors.push(`declared exception ${d.specifier} (${d.importer}) resolves on no deployed page`);
  }
  return { ok: errors.length === 0, errors, exceptions: [...new Set(exceptions)], edges, modules: modules.size, reached: [...modules].sort(), importMapTargets: mapped, computedDynamicImports: computed };
}

// ---------------------------------------------------------------- git / previous snapshot

function git(root, args, input) {
  const result = spawnSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd: root, input, maxBuffer: 1 << 30 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr.toString()}`);
  return result.stdout;
}

/** @returns {{path: string, data: Buffer}[]} HEAD blobs of the deployed roots, sorted by path. */
export function readHeadFiles(root, roots = DEPLOY_ROOTS) {
  const names = git(root, ['ls-tree', '-r', '--name-only', '-z', 'HEAD', '--', ...roots]).toString('utf8')
    .split('\0').filter(Boolean).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const batch = git(root, ['cat-file', '--batch'], names.map((name) => `HEAD:${name}\n`).join(''));
  const entries = [];
  let offset = 0;
  for (const name of names) {
    const eol = batch.indexOf(0x0a, offset);
    const header = batch.toString('utf8', offset, eol).split(' ');
    if (header[1] !== 'blob') throw new Error(`HEAD:${name} is not a blob (${header.join(' ')})`);
    const size = Number(header[2]);
    entries.push({ path: name, data: batch.subarray(eol + 1, eol + 1 + size) });
    offset = eol + 1 + size + 1;
  }
  return entries;
}

/** Working tree vs HEAD on the deployed paths: content differences fail, EOL-only ones are reported. */
export function workingTreeDrift(root, entries) {
  const mismatch = [];
  const eolOnly = [];
  for (const { path: name, data } of entries) {
    const file = path.join(root, name);
    if (!fs.existsSync(file)) { mismatch.push(name); continue; }
    const local = fs.readFileSync(file);
    if (local.equals(data)) continue;
    if (Buffer.from(local.toString('latin1').replace(/\r\n/g, '\n'), 'latin1').equals(data)) eolOnly.push(name);
    else mismatch.push(name);
  }
  return { mismatch, eolOnly };
}

/** Newest numbered deploy-himalaya-N[suffix] snapshot in dir, other than `exclude`. */
export function newestNumbered(dir, exclude) {
  const found = fs.readdirSync(dir)
    .map((name) => /^deploy-himalaya-(\d+)([a-z]*)\.manifest\.txt$/.exec(name))
    .filter(Boolean)
    .filter((match) => `deploy-himalaya-${match[1]}${match[2]}` !== exclude)
    .sort((a, b) => Number(b[1]) - Number(a[1]) || (b[2] > a[2] ? 1 : b[2] < a[2] ? -1 : 0));
  if (!found.length) throw new Error(`no previous deploy-himalaya-N manifest in ${dir}`);
  return path.join(dir, `deploy-himalaya-${found[0][1]}${found[0][2]}`);
}

export function parseArgs(argv) {
  const arg = (flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : null; };
  const lot = arg('--lot');
  const named = arg('--name');
  if (!lot === !named) throw new Error('give exactly one of --lot <N> or --name <deploy-name>');
  if (lot && !/^\d+[a-z]*$/.test(lot)) throw new Error(`--lot must look like 52 or 52b, got ${lot}`);
  const name = named || `deploy-himalaya-${lot}`;
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) throw new Error(`invalid archive name ${name}`);
  return { name, outDir: arg('--out-dir') || 'exports', previous: arg('--previous') };
}

// ---------------------------------------------------------------- main

function main(argv) {
  const root = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
  const { name, outDir: outArg, previous: previousArg } = parseArgs(argv);
  const outDir = path.resolve(root, outArg);
  const zipPath = path.join(outDir, `${name}.zip`);
  const manifestPath = path.join(outDir, `${name}.manifest.txt`);
  const assetsPath = path.join(outDir, `${name}.assets-himalaya.txt`);
  assertNoOverwrite([zipPath, manifestPath, assetsPath]);

  const head = git(root, ['rev-parse', 'HEAD']).toString('utf8').trim();
  const { kept: entries, excluded } = splitExcluded(readHeadFiles(root));
  console.log(`HEAD ${head}: ${entries.length} files under ${DEPLOY_ROOTS.length} roots; ${excluded.length} left out (DEPLOY_EXCLUDE)`);
  for (const entry of excluded) console.log(`  left out: ${entry.path}`);
  const missingPages = DEPLOY_PAGES.filter((page) => !entries.some((entry) => entry.path === page));
  if (missingPages.length) throw new Error(`pages missing from HEAD: ${missingPages.join(', ')}`);

  const problems = contentProblems(entries);
  if (problems.length) throw new Error(problems.join('; '));
  const drift = workingTreeDrift(root, entries);
  for (const file of drift.eolOnly) console.log(`EOL-only working-tree difference, shipping HEAD blob (LF): ${file}`);
  if (drift.mismatch.length) throw new Error(`working tree differs from HEAD in content: ${drift.mismatch.join(', ')}`);

  const wrong = publicPageProblems(new Map(entries.map((entry) => [entry.path, entry.data]))); if (wrong.length) throw new Error(wrong.join('; '));

  for (const entry of entries) { entry.hash = sha256(entry.data); entry.size = entry.data.length; }
  const files = new Map(entries.map((entry) => [entry.path, entry.data]));

  // Regula 2
  const graph = checkImportGraph(files);
  console.log(`Regula 2 (import graph): ${DEPLOY_PAGES.length} pages, ${graph.modules} modules, ${graph.edges} resolved imports, ${graph.importMapTargets} import-map entries, computed dynamic imports skipped=${graph.computedDynamicImports}`);
  for (const exception of graph.exceptions) console.log(`  exception: ${exception}`);
  for (const error of graph.errors) console.error(`  ERROR: ${error}`);

  // Previous snapshot + Regula 6
  const previousBase = previousArg ? path.resolve(root, previousArg) : newestNumbered(path.join(root, 'exports'), name);
  const previousHashes = parseManifest(fs.readFileSync(`${previousBase}.manifest.txt`, 'utf8'));
  if (!fs.existsSync(`${previousBase}.zip`)) throw new Error(`previous archive missing: ${previousBase}.zip`);
  const previousZipEntries = readZipEntries(fs.readFileSync(`${previousBase}.zip`));
  const previousHtml = Object.fromEntries([...previousZipEntries].filter(([file]) => file.endsWith('.html') && !file.includes('/')).map(([file, data]) => [file, data.toString('utf8')]));
  const css = checkCssCacheBust({ previousHashes, previousHtml, current: Object.fromEntries(files), previousLabel: path.basename(previousBase) });
  console.log(`Regula 6 (CSS ?v=) vs ${path.basename(previousBase)}: ${css.checked.length} links, ${css.ok ? 'ok' : 'FAILED'}`);
  for (const row of css.checked.filter((r) => r.status !== 'unchanged')) console.log(`  ${row.html} -> ${row.css}?v=${row.token ?? '(none)'}: ${row.status}`);
  for (const error of css.errors) console.error(`  ERROR: ${error}`);
  if (!graph.ok || !css.ok) throw new Error('verification failed (Regula 2 and/or Regula 6); nothing was written');

  const layout = zipLayout(entries.map((entry) => entry.path));
  const previousLayout = zipLayout(Object.keys(previousHashes).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
  const previousOrder = [...readZipNames(fs.readFileSync(`${previousBase}.zip`))];
  console.log(`layout rule reproduces previous order: ${JSON.stringify(previousLayout) === JSON.stringify(previousOrder)}`);

  fs.mkdirSync(outDir, { recursive: true });
  const zip = buildZip(layout, files);
  const manifest = formatManifest(entries);
  fs.writeFileSync(zipPath, zip, { flag: 'wx' });
  fs.writeFileSync(manifestPath, manifest, { flag: 'wx' });
  fs.writeFileSync(assetsPath, formatAssetsList(entries), { flag: 'wx' });

  // Re-verify what was written.
  const written = readZipEntries(fs.readFileSync(zipPath));
  const hashErrors = entries.filter((entry) => !written.has(entry.path) || sha256(written.get(entry.path)) !== entry.hash).map((entry) => entry.path);
  if (written.size !== entries.length || hashErrors.length) throw new Error(`written archive does not match the manifest: ${hashErrors.join(', ') || `${written.size} files`}`);
  const writtenManifest = fs.readFileSync(manifestPath);

  const diff = diffManifests(previousHashes, Object.fromEntries(entries.map((entry) => [entry.path, entry.hash])));
  console.log(`added vs ${path.basename(previousBase)}: ${JSON.stringify(diff.added)}`);
  console.log(`modified vs ${path.basename(previousBase)}: ${JSON.stringify(diff.modified)}`);
  console.log(`removed vs ${path.basename(previousBase)}: ${JSON.stringify(diff.removed)}`);
  console.log(`zip ${path.relative(root, zipPath)}: ${zip.length} bytes; entries ${layout.length}; files ${entries.length}; hash errors 0`);
  console.log(`manifest ${path.relative(root, manifestPath)}: ${entries.length} lines; sha256 ${sha256(writtenManifest)}`);
  console.log(`assets list ${path.relative(root, assetsPath)}`);
}

function readZipNames(buffer) {
  let eocd = -1;
  for (let i = buffer.length - 22; i >= 0; i--) if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  const count = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  const names = [];
  for (let n = 0; n < count; n++) {
    const nameLength = buffer.readUInt16LE(offset + 28);
    names.push(buffer.toString('utf8', offset + 46, offset + 46 + nameLength));
    offset += 46 + nameLength + buffer.readUInt16LE(offset + 30) + buffer.readUInt16LE(offset + 32);
  }
  return names;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (error) { console.error(`build-deploy failed: ${error.message}`); process.exitCode = 1; }
}
