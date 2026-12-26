import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

// TEST-02: one check per file in its own node process, at most MAX_PARALLEL processes at a time. Measured in
// COS-V2-07d: 566 processes started serially took 37 s warm and 105 s cold. The report does not depend on which
// process finishes first: the failures are printed sorted by path, and the exit code is 0 only when every file passes.
export const MAX_PARALLEL = 6;

// TEST-03: every file is checked the way it actually runs. TEST-02 showed that `node --check x.js` exits 0 WITHOUT
// checking when x.js has module syntax in a package without "type" (Node detects the module and then skips it).
// - .mjs: module, `node --check <file>` (Node checks .mjs as a module, as before);
// - .cjs: script, `node --check <file>` (as before);
// - .js (ambiguous, package.json has no "type"): Node's own syntax detection, replayed with Node itself:
//   1. `node --no-experimental-detect-module --check <file>` compiles it as CommonJS (the CJS wrapper, the real path).
//      Passes: it is a script and it is valid (Node never tries a module when CommonJS compiles).
//   2. Fails with a message of ESM_SYNTAX_ERRORS (import / export statement, import.meta): it is a module; checked
//      with `node --check --input-type=module` on stdin, the path put back into the message.
//   3. Fails with a message of CJS_ONLY_ERRORS (top-level await, a redeclared CommonJS wrapper variable): Node retries
//      as a module and keeps the module only if it compiles. Same here: module check passes -> module, valid;
//      it fails -> script, and the CommonJS error is reported (as Node reports it).
//   4. Any other error: a script with that error, reported by `node --check <file>` (the message of TEST-02).
// The two lists are the messages Node's detection uses (src/node_contextify.cc, Node 22-24), checked against what
// Node 24 does when it runs such files (tests/test-03-check-syntax-modes.test.js).
export const ESM_SYNTAX_ERRORS = Object.freeze([
  'Cannot use import statement outside a module',
  "Unexpected token 'export'",
  "Cannot use 'import.meta' outside a module",
]);
export const CJS_ONLY_ERRORS = Object.freeze([
  "Identifier 'module' has already been declared",
  "Identifier 'exports' has already been declared",
  "Identifier 'require' has already been declared",
  "Identifier '__filename' has already been declared",
  "Identifier '__dirname' has already been declared",
  'await is only valid in async functions and the top level bodies of modules',
]);

/** The message of the first "SyntaxError: ..." line of node's stderr, or null. */
export function syntaxErrorMessage(stderr) {
  const m = /^SyntaxError: (.*)$/m.exec(stderr ?? '');
  return m ? m[1].trim() : null;
}

/** 'module' | 'script' | 'detect', from the extension (the package has no "type"). */
export function modeOfExtension(file) {
  if (file.endsWith('.mjs')) return 'module';
  if (file.endsWith('.cjs')) return 'script';
  return 'detect';
}

/** One node process; resolves to { status, error, stderr }. `input` (a Buffer) goes to stdin when given. */
export function runNode(args, { cwd = root, input } = {}) {
  return new Promise((resolve) => {
    let stderr = '';
    let done = false;
    const finish = (status, error) => {
      if (done) return;
      done = true;
      resolve({ status, error, stderr });
    };
    // --check parses only: checking this script does not execute it recursively.
    const child = spawn(process.execPath, args, { cwd, stdio: [input ? 'pipe' : 'ignore', 'ignore', 'pipe'] });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => finish(null, error));
    child.on('close', (status) => finish(status, undefined));
    if (input) {
      child.stdin.on('error', () => {}); // a child that dies early closes the pipe; its status says why
      child.stdin.end(input);
    }
  });
}

/** `node --check --input-type=module` on the file's bytes; "[stdin]" in the message becomes the file's path. */
export async function checkAsModule(file, { cwd = root } = {}) {
  let bytes = await fs.readFile(path.resolve(cwd, file));
  // Node strips a UTF-8 BOM when it loads a file; stdin would keep it, so it is stripped here the same way.
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) bytes = bytes.subarray(3);
  const r = await runNode(['--check', '--input-type=module'], { cwd, input: bytes.length ? bytes : Buffer.from('\n') });
  const where = path.resolve(cwd, file);
  return { ...r, stderr: r.stderr.replace(/^\[stdin\](?=:\d)/gm, where) };
}

/** Checks one file the way it runs; resolves to { file, mode: 'module' | 'script', status, error, stderr }. */
export async function checkOne(file, { cwd = root } = {}) {
  const byExtension = modeOfExtension(file);
  if (byExtension !== 'detect') return { file, mode: byExtension, ...(await runNode(['--check', file], { cwd })) };
  const asScript = await runNode(['--no-experimental-detect-module', '--check', file], { cwd });
  if (asScript.error) return { file, mode: 'script', ...asScript };
  if (asScript.status === 0) return { file, mode: 'script', status: 0, error: undefined, stderr: '' };
  const message = syntaxErrorMessage(asScript.stderr);
  if (ESM_SYNTAX_ERRORS.includes(message)) return { file, mode: 'module', ...(await checkAsModule(file, { cwd })) };
  if (CJS_ONLY_ERRORS.includes(message)) {
    const asModule = await checkAsModule(file, { cwd });
    if (asModule.status === 0 && !asModule.error) return { file, mode: 'module', ...asModule };
  }
  // A script with an error: reported by the command of TEST-02, so the message is the one it always was.
  return { file, mode: 'script', ...(await runNode(['--check', file], { cwd })) };
}

/** Runs worker(item) over items with at most `limit` in flight; results keep the order of items. */
export async function runLimited(items, limit, worker) {
  if (!(Number.isInteger(limit) && limit >= 1)) throw new Error(`limit must be an integer >= 1, got ${limit}`);
  const results = new Array(items.length);
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await worker(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  return results;
}

/** The message of a failed file, exactly as the serial tool printed it. */
export function failureMessage(r) {
  return `${r.file}: ${r.error?.message || r.stderr.trim() || `exit ${r.status}`}`;
}

/** Checks the files; failures are sorted by path (code-unit order, as Array#sort sorted the file list). */
export async function checkSyntax(files, { limit = MAX_PARALLEL, check = checkOne } = {}) {
  const results = await runLimited(files, limit, (file) => check(file));
  const failed = results
    .filter((r) => r.error || r.status !== 0)
    .sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  const modules = results.filter((r) => r.mode === 'module').length;
  const scripts = results.filter((r) => r.mode === 'script').length;
  return { checked: files.length, modules, scripts, failures: failed.map(failureMessage) };
}

/** The git listing of the repository code, filtered exactly as before. */
export function repositoryFiles() {
  // Include pending, non-ignored code as well as tracked code so the gate works
  // before staging. Git's ignore rules exclude generated/cache directories.
  const listing = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', 'src', 'tests', 'tools', 'dev', 'nasa-proxy-server.js', 'sw.js'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  if (listing.error || listing.status !== 0) {
    return { error: `Cannot enumerate repository code: ${listing.error?.message || listing.stderr.trim()}` };
  }
  const files = [...new Set(listing.stdout.split('\0').filter(file =>
    /^(?:src|tests|dev)\/.*\.js$/.test(file) // LOT 58: + dev/ (the manifest tour)
    || /^tools\/.*\.mjs$/.test(file)
    || file === 'nasa-proxy-server.js'
    || file === 'sw.js'
  ))].sort();
  return { files };
}

/** The whole tool; returns the exit code (0 only when every file passes). */
export async function main({ list = repositoryFiles, check = checkOne, limit = MAX_PARALLEL, log = console.log, error = console.error } = {}) {
  const { files, error: listError } = list();
  if (listError) {
    error(listError);
    return 1;
  }
  if (!files.length) {
    error('No repository code found to syntax-check.');
    return 1;
  }
  const { checked, modules, scripts, failures } = await checkSyntax(files, { limit, check });
  for (const message of failures) error(message);
  log(`syntax checked=${checked} module=${modules} script=${scripts} failed=${failures.length}`);
  return failures.length ? 1 : 0;
}

// Run only as the CLI (the tests import the functions). Windows paths compare without case (d: / D:).
const sameFile = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
if (process.argv[1] && sameFile(fileURLToPath(import.meta.url), path.resolve(process.argv[1]))) {
  process.exitCode = await main();
}
