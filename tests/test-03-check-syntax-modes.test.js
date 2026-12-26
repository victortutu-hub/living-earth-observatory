// TEST-03: tools/check-syntax.mjs checks every file the way it runs: .mjs as a module, .cjs as a script, and .js by
// Node's own syntax detection (module syntax -> module, else script). TEST-02 showed that a plain `node --check x.js`
// exits 0 without checking when x.js has import / export in a package without "type".
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CJS_ONLY_ERRORS, ESM_SYNTAX_ERRORS, checkOne, checkSyntax, modeOfExtension, syntaxErrorMessage } from '../tools/check-syntax.mjs';

// The six probe files of TEST-02, and five more cases on the edges of Node's detection.
const CASES = {
  'a-missing-paren.js': { src: 'export function f( { return 1; }\n', mode: 'module', error: 'Unexpected number', line: 1 },
  'b-bad-import.js': { src: "import { a from './x.js';\nexport const b = a;\n", mode: 'module', error: "Unexpected identifier 'from'", line: 1 },
  'c-top-level-await.js': { src: 'const v = await Promise.resolve(1);\nconsole.log(v);\n', mode: 'module', error: null },
  'd-await-not-async.js': { src: 'export function g() { return await Promise.resolve(1); }\n', mode: 'module', error: 'Unexpected reserved word', line: 1 },
  'e-cjs-missing-paren.js': { src: 'function f( { return 1; }\nmodule.exports = f;\n', mode: 'script', error: 'Unexpected number', line: 1 },
  'f-cjs-missing-value.js': { src: 'const x = ;\nmodule.exports = x;\n', mode: 'script', error: "Unexpected token ';'", line: 1 },
  'g-redeclared-require.js': { src: "const require = 1;\nconsole.log('g', typeof module);\n", mode: 'module', error: null },
  'h-dynamic-import.js': { src: "import('node:path').then(() => console.log('h', typeof require));\n", mode: 'script', error: null },
  'i-await-and-with.js': { src: 'with (Math) {}\nawait 1;\n', mode: 'script', error: 'await is only valid in async functions and the top level bodies of modules', line: 2 },
  'j-import-meta.js': { src: 'console.log(typeof import.meta.url);\n', mode: 'module', error: null },
  'k-error-before-export.js': { src: 'const x = ;\nexport const y = 1;\n', mode: 'script', error: "Unexpected token ';'", line: 1 },
  'l-bom-module.js': { src: '\uFEFFexport const x = 1;\n', mode: 'module', error: null },
  'm-module.mjs': { src: 'export function f( { return 1; }\n', mode: 'module', error: 'Unexpected number', line: 1 },
  'n-script.cjs': { src: 'const x = 1;\nmodule.exports = x;\n', mode: 'script', error: null },
};

let dir;
const results = {};
beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'test03-'));
  fs.writeFileSync(path.join(dir, 'package.json'), '{}\n'); // no "type", like the repository: .js is ambiguous
  for (const [name, c] of Object.entries(CASES)) fs.writeFileSync(path.join(dir, name), c.src);
  const names = Object.keys(CASES);
  const all = await Promise.all(names.map((n) => checkOne(n, { cwd: dir })));
  names.forEach((n, i) => { results[n] = all[i]; });
}, 30_000);
afterAll(() => { if (dir) fs.rmSync(dir, { recursive: true, force: true }); });

describe('TEST-03: the mode of every file', () => {
  it('the extension decides for .mjs / .cjs; .js is detected', () => {
    expect(modeOfExtension('tools/x.mjs')).toBe('module');
    expect(modeOfExtension('a/b.cjs')).toBe('script');
    expect(modeOfExtension('src/x.js')).toBe('detect');
    expect(modeOfExtension('sw.js')).toBe('detect');
  });

  it('the lists are the messages of Node detection, nothing else', () => {
    expect(ESM_SYNTAX_ERRORS).toEqual(['Cannot use import statement outside a module', "Unexpected token 'export'", "Cannot use 'import.meta' outside a module"]);
    expect(CJS_ONLY_ERRORS).toHaveLength(6);
    expect(CJS_ONLY_ERRORS).toContain('await is only valid in async functions and the top level bodies of modules');
    expect(syntaxErrorMessage('x.js:1\nfoo\n\nSyntaxError: Unexpected token \'export\'\n    at y')).toBe("Unexpected token 'export'");
    expect(syntaxErrorMessage('no error here')).toBe(null);
  });

  it.each(Object.keys(CASES))('%s: mode and result', (name) => {
    const c = CASES[name];
    const r = results[name];
    expect(r.mode).toBe(c.mode);
    if (c.error === null) {
      expect(r).toMatchObject({ status: 0, error: undefined, stderr: '' });
    } else {
      expect(r.status).toBe(1);
      expect(syntaxErrorMessage(r.stderr)).toBe(c.error);
    }
  });

  it('a failure names the file with its line, also when the module was read from stdin', () => {
    for (const [name, c] of Object.entries(CASES)) {
      if (c.error === null) continue;
      expect(results[name].stderr).toContain(`${path.join(dir, name)}:${c.line}`);
      expect(results[name].stderr).not.toContain('[stdin]');
    }
  });

  it('the TEST-02 probes: a, b, d caught now, c passes, e, f caught as before', async () => {
    const probes = ['a-missing-paren.js', 'b-bad-import.js', 'c-top-level-await.js', 'd-await-not-async.js', 'e-cjs-missing-paren.js', 'f-cjs-missing-value.js'];
    const r = await checkSyntax(probes, { check: (f) => checkOne(f, { cwd: dir }) });
    expect(r.failures.map((m) => m.split(':')[0])).toEqual(['a-missing-paren.js', 'b-bad-import.js', 'd-await-not-async.js', 'e-cjs-missing-paren.js', 'f-cjs-missing-value.js']);
    expect(r).toMatchObject({ checked: 6, modules: 4, scripts: 2 });
  }, 30_000);
});

describe('TEST-03: the same decision as Node when it runs the file', () => {
  // Node 24 itself is the reference: run each case (they are tiny and have no side effects) and read whether Node
  // took it as a module (the reparse warning or the ESM compiler in the stack) or as a script.
  it.each(Object.keys(CASES).filter((n) => n.endsWith('.js') && !n.startsWith('l-')))('%s', (name) => {
    const run = spawnSync(process.execPath, [name], { cwd: dir, encoding: 'utf8' });
    const asModule = /Reparsing as ES module|compileSourceTextModule/.test(run.stderr);
    expect(asModule ? 'module' : 'script').toBe(results[name].mode);
    expect(run.status === 0 ? null : syntaxErrorMessage(run.stderr)).toBe(CASES[name].error);
  });
});
