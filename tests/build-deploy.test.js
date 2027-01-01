// LOT 106: tools/build-deploy.mjs (DEPLOY-cPanel-WinSCP.md §0b), the port of tmp/lot105/build51.py.
// Exported functions on small inputs, one temporary git repository, and the CLI's refusal to overwrite.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ASSETS_LIST_HEADER, DEPLOY_EXCLUDE, DEPLOY_PAGES, DEPLOY_ROOTS, assertNoOverwrite, isExcluded, splitExcluded, buildZip, checkImportGraph, contentProblems,
  diffManifests, formatAssetsList, formatManifest, parseArgs, readHeadFiles, sha256, workingTreeDrift, zipLayout,
} from '../tools/build-deploy.mjs';
import { readZipEntries } from '../tools/lib/zip-read.mjs';

const TOOL = fileURLToPath(new URL('../tools/build-deploy.mjs', import.meta.url));
const temps = [];
afterEach(() => { for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
const tempDir = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leo-lot106-')); temps.push(dir); return dir; };
const entry = (name, text) => { const data = Buffer.from(text); return { path: name, data, hash: sha256(data), size: data.length }; };

describe('LOT 106: what is deployed', () => {
  it('the six pages, living-sun.html and (COS-V2-24) Living Cosmos included, plus sw.js, src, styles, lib and the hashed asset folders', () => {
    expect(DEPLOY_PAGES).toEqual(['index.html', 'earth-eonet-relief.html', 'living-himalaya.html', 'living-protein.html', 'living-sun.html', 'living-cosmos.html']);
    expect(DEPLOY_ROOTS).toContain('living-sun.html');
    expect(DEPLOY_ROOTS).toEqual(['src', 'styles', 'lib', 'sw.js', ...DEPLOY_PAGES, 'assets/himalaya', 'assets/sky', 'assets/moon', 'assets/earth', 'assets/fonts']);
    expect(DEPLOY_ROOTS.some((root) => root === 'vendor' || root === 'assets' || root.startsWith('dev'))).toBe(false);
  });

  it('DEPLOY-cPanel-WinSCP.md §0b lists exactly the paths of the tool', () => {
    const deploy = fs.readFileSync(new URL('../DEPLOY-cPanel-WinSCP.md', import.meta.url), 'utf8');
    const start = deploy.indexOf('```text', deploy.indexOf('Căile urcate'));
    const listed = deploy.slice(start + 7, deploy.indexOf('```', start + 7)).split(/\s+/).filter(Boolean);
    expect([...listed].sort()).toEqual([...DEPLOY_ROOTS].sort());
    expect(deploy).toContain('npm run build:deploy -- --lot <N>');
  });
});

describe('LOT 106: manifest and lists', () => {
  const entries = [entry('src/b.js', 'b'), entry('assets/sky/x.bin', 'xx'), entry('index.html', '<html>'), entry('lib/a@1/A.js', 'a'), entry('src/B.js', 'B')];

  it('manifest: "<sha256>  <path>", sorted by path (byte order), LF after every line, no \\r', () => {
    const text = formatManifest(entries);
    const lines = text.split('\n');
    expect(lines.pop()).toBe(''); // ends with \n
    expect(lines.map((l) => l.split('  ')[1])).toEqual(['assets/sky/x.bin', 'index.html', 'lib/a@1/A.js', 'src/B.js', 'src/b.js']);
    for (const line of lines) expect(line).toMatch(/^[0-9a-f]{64} {2}\S+$/);
    expect(lines[1]).toBe(`${sha256(Buffer.from('<html>'))}  index.html`);
    expect(text).not.toContain('\r');
    expect(formatManifest([...entries].reverse())).toBe(text); // input order does not matter
  });

  it('assets list: fixed header, then assets/ and lib/ only, "<sha256> <bytes, width 10>  <path>"', () => {
    const text = formatAssetsList(entries);
    expect(text.startsWith(ASSETS_LIST_HEADER)).toBe(true);
    expect(text.slice(ASSETS_LIST_HEADER.length)).toBe(`${sha256(Buffer.from('xx'))}          2  assets/sky/x.bin\n${sha256(Buffer.from('a'))}          1  lib/a@1/A.js\n`);
  });

  it('zip layout: every directory right before its first file', () => {
    expect(zipLayout(['index.html', 'src/a/x.js', 'src/a/y.js', 'src/b.js'])).toEqual(['index.html', 'src/', 'src/a/', 'src/a/x.js', 'src/a/y.js', 'src/b.js']);
  });

  it('difference against the previous manifest: added, modified, removed', () => {
    expect(diffManifests({ a: '1', b: '2', c: '3' }, { a: '1', b: '9', d: '4' })).toEqual({ added: ['d'], removed: ['c'], modified: ['b'] });
  });
});

describe('LOT 106: content rules', () => {
  it('\\r in a text file and any dev/ path are refused; a lib/ file recorded byte-exact in lib/MANIFEST.json may keep its CRLF', () => {
    const crlf = Buffer.from('MIT\r\n');
    const lib = { path: 'lib/MANIFEST.json', data: Buffer.from(JSON.stringify({ files: [{ sha256: sha256(crlf) }] })) };
    expect(contentProblems([{ path: 'src/a.js', data: Buffer.from('a;\r\n') }, { path: 'src/dev/x.js', data: Buffer.from('') }, lib]))
      .toEqual(['\\r in text file: src/a.js', 'dev path in archive: src/dev/x.js']);
    expect(contentProblems([{ path: 'lib/p@1/LICENSE.md', data: crlf }, lib])).toEqual([]);
    expect(contentProblems([{ path: 'lib/p@1/LICENSE.md', data: Buffer.from('changed\r\n') }, lib])).toEqual(['\\r in text file: lib/p@1/LICENSE.md']);
    expect(contentProblems([{ path: 'assets/sky/x.ktx2', data: Buffer.from([13, 10, 0]) }])).toEqual([]); // binary
  });

  it('import graph (Regula 2): a missing module or an unmapped bare specifier fails, mapped ones pass', () => {
    const files = (extra = {}) => new Map(Object.entries({
      'index.html': '<script type="module" src="./src/main.js?v=1"></script>',
      'p.html': '<script type="importmap">{"imports":{"three":"./lib/t/three.js"}}</script><script type="module">import "./src/p.js";</script>',
      'src/main.js': "import { a } from './a.js'; const w = new Worker(new URL('./w.js', import.meta.url), { type: 'module' });",
      'src/a.js': 'export const a = 1;',
      'src/w.js': '',
      'src/p.js': "import * as T from 'three';",
      'lib/t/three.js': '',
      ...extra,
    }).map(([k, v]) => [k, Buffer.from(v)]));
    expect(checkImportGraph(files(), ['index.html', 'p.html'])).toMatchObject({ ok: true, errors: [], modules: 5 });
    const broken = files({ 'src/a.js': "import './gone.js';", 'src/p.js': "import 'three/addons/x.js';" });
    expect(checkImportGraph(broken, ['index.html', 'p.html']).errors).toEqual([
      'src/a.js:1: ./gone.js -> src/gone.js is not in the archive (index.html)',
      'src/p.js:1: bare specifier "three/addons/x.js" has no import-map entry in p.html',
    ]);
    const noWorker = files();
    noWorker.delete('src/w.js');
    expect(checkImportGraph(noWorker, ['index.html']).errors).toEqual(['src/main.js:1: ./w.js -> src/w.js is not in the archive (index.html)']);
  });
});

describe('LOT 106: zip and files from git HEAD', () => {
  it('the archive reads back with every file intact; an entry that deflate does not shrink is stored', () => {
    const random = Buffer.concat(Array.from({ length: 128 }, (_, i) => Buffer.from(sha256(Buffer.from(String(i))), 'hex'))); // 4 KB, incompressible
    const files = new Map([['a/x.txt', Buffer.from('x'.repeat(1000))], ['a/r.bin', random], ['b.txt', Buffer.from('')]]);
    const zip = buildZip(zipLayout(['a/r.bin', 'a/x.txt', 'b.txt']), files, new Date(2026, 11, 17, 9, 30, 0));
    const back = readZipEntries(zip);
    expect([...back.keys()]).toEqual(['a/r.bin', 'a/x.txt', 'b.txt']);
    for (const [name, data] of files) expect(back.get(name).equals(data), name).toBe(true);
    const methodOf = (name) => { const at = zip.indexOf(Buffer.from(name)); return zip.readUInt16LE(at - 30 + 8); };
    expect([methodOf('a/x.txt'), methodOf('a/r.bin')]).toEqual([8, 0]);
  });

  it('reads the HEAD blobs (LF), not the working tree; an EOL-only drift is reported, a content drift fails', () => {
    const repo = tempDir();
    const git = (...args) => {
      const r = spawnSync('git', ['-c', `safe.directory=${repo.replace(/\\/g, '/')}`, '-c', 'core.autocrlf=false', '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: repo, encoding: 'utf8' });
      expect(r.status, r.stderr).toBe(0);
      return r.stdout;
    };
    git('init', '-q');
    fs.mkdirSync(path.join(repo, 'src'));
    fs.writeFileSync(path.join(repo, 'src', 'a.js'), 'a;\nb;\n');
    fs.writeFileSync(path.join(repo, 'src', 'b.js'), 'b;\n');
    fs.writeFileSync(path.join(repo, 'other.txt'), 'not deployed\n');
    git('add', 'src', 'other.txt');
    git('commit', '-q', '-m', 'one');
    fs.writeFileSync(path.join(repo, 'src', 'a.js'), 'a;\r\nb;\r\n'); // CRLF in the working tree only
    fs.writeFileSync(path.join(repo, 'src', 'b.js'), 'changed;\n');
    const entries = readHeadFiles(repo, ['src']); // the temporary repository belongs to the current user
    expect(entries.map((e) => [e.path, e.data.toString()])).toEqual([['src/a.js', 'a;\nb;\n'], ['src/b.js', 'b;\n']]);
    expect(workingTreeDrift(repo, entries)).toEqual({ mismatch: ['src/b.js'], eolOnly: ['src/a.js'] });
  });
});

describe('LOT 106: never overwrites', () => {
  it('assertNoOverwrite names every existing output', () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, 'x.zip'), 'old');
    expect(() => assertNoOverwrite([path.join(dir, 'x.zip'), path.join(dir, 'x.manifest.txt')])).toThrow(/refusing to overwrite .*x\.zip$/);
    expect(() => assertNoOverwrite([path.join(dir, 'y.zip')])).not.toThrow();
  });

  it('the CLI stops before reading anything when the manifest already exists, and leaves it untouched', () => {
    const dir = tempDir();
    const manifest = path.join(dir, 'deploy-himalaya-999.manifest.txt');
    fs.writeFileSync(manifest, 'keep me\n');
    const r = spawnSync(process.execPath, [TOOL, '--lot', '999', '--out-dir', dir], { encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/refusing to overwrite .*deploy-himalaya-999\.manifest\.txt/);
    expect(fs.readFileSync(manifest, 'utf8')).toBe('keep me\n');
    expect(fs.readdirSync(dir)).toEqual(['deploy-himalaya-999.manifest.txt']);
  });

  it('arguments: --lot N or --name, never both, never a path', () => {
    expect(parseArgs(['--lot', '52'])).toEqual({ name: 'deploy-himalaya-52', outDir: 'exports', previous: null });
    expect(parseArgs(['--name', 'deploy-himalaya-52', '--out-dir', 'tmp/x']).outDir).toBe('tmp/x');
    expect(() => parseArgs([])).toThrow();
    expect(() => parseArgs(['--lot', '52', '--name', 'x'])).toThrow();
    expect(() => parseArgs(['--name', '../evil'])).toThrow();
  });
});

describe('DEPLOY-PREP-01: lab files stay out of the archive (since COS-V2-24 the WebGPU build of three ships with Living Cosmos)', () => {
  it('lists the exclusions explicitly: the lab, and (COS-V2-26) what only v1 of Living Cosmos uses, and its data', () => {
    expect(DEPLOY_EXCLUDE.map((e) => e.match)).toEqual(['src/lab/', 'lab/', 'living-cosmos-v1.html', ...['app', 'figures', 'hr-view', 'ids', 'panel', 'pick', 'scene'].map((n) => `src/cosmos/cosmos-${n}.js`), 'styles/cosmos.css', 'assets/cosmos-v2/']);
  });

  it('matches a prefix by its start and a file exactly, nothing else', () => {
    expect(isExcluded('src/lab/cosmos-probe/probe-app.js')).toBe(true);
    expect(isExcluded('lab/cosmos-webgpu-probe.html')).toBe(true);
    expect(isExcluded('lib/three@0.185.1/build/three.webgpu.js')).toBe(false); // COS-V2-24
    expect(isExcluded('lib/three@0.185.1/build/three.module.js')).toBe(false);
    expect(isExcluded('lib/three@0.185.1/build/three.webgpu.js.map')).toBe(false);
    expect(isExcluded('src/labels.js')).toBe(false);
    expect(isExcluded('src/cosmos/cosmos-app.js')).toBe(true); expect(isExcluded('src/cosmos/cosmos-data.js')).toBe(false); // COS-V2-26
    const { kept, excluded } = splitExcluded([{ path: 'src/a.js' }, { path: 'src/lab/x.js' }, { path: 'lab/y.html' }]);
    expect(kept.map((e) => e.path)).toEqual(['src/a.js']); expect(excluded.map((e) => e.path)).toEqual(['src/lab/x.js', 'lab/y.html']);
  });

  it('stops the build when a shipped page depends on an excluded file (import, dynamic import, import map)', () => {
    const files = (extra = {}) => new Map(Object.entries({
      'index.html': '<script type="module" src="./src/main.js"></script>',
      'src/main.js': "import './a.js';",
      'src/a.js': '',
      ...extra,
    }).map(([k, v]) => [k, Buffer.from(v)]));
    expect(checkImportGraph(files(), ['index.html'])).toMatchObject({ ok: true, errors: [] });
    expect(checkImportGraph(files({ 'src/a.js': "import './lab/x.js';" }), ['index.html']).errors).toEqual([
      'src/a.js:1: ./lab/x.js -> src/lab/x.js is excluded from the archive (DEPLOY_EXCLUDE) but a shipped page depends on it (index.html)',
    ]);
    expect(checkImportGraph(files({ 'src/a.js': "const m = () => import('./lab/probe.js');" }), ['index.html']).errors[0]).toMatch(/src\/lab\/probe\.js is excluded from the archive/);
    const mapped = files({ 'index.html': '<script type="importmap">{"imports":{"probe":"./src/lab/x.js"}}</script><script type="module" src="./src/main.js"></script>' });
    expect(checkImportGraph(mapped, ['index.html']).errors).toEqual(['index.html: import map probe -> ./src/lab/x.js is excluded from the archive (DEPLOY_EXCLUDE)']);
  });

  it('the repository: no deployed page reaches an excluded file, and the deployed roots hold some (the rule is not empty)', () => {
    const root = fileURLToPath(new URL('../', import.meta.url));
    const { kept, excluded } = splitExcluded(DEPLOY_ROOTS.flatMap(function walk(n) { const p = path.join(root, n); return fs.statSync(p).isDirectory() ? fs.readdirSync(p).flatMap((c) => walk(`${n}/${c}`)) : [{ path: n, data: fs.readFileSync(p) }]; })); // COS-V2-26: the working tree, so that the gate before a commit checks what will be committed
    expect(excluded.length).toBeGreaterThan(0);
    expect(excluded.every((e) => isExcluded(e.path))).toBe(true);
    const graph = checkImportGraph(new Map(kept.map((e) => [e.path, e.data])));
    expect(graph.errors).toEqual([]);
  });
});
