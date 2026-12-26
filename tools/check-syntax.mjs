import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

// TEST-02: the same check as before (one `node --check <file>` per file, the same files, the same messages), run
// with at most MAX_PARALLEL processes at a time instead of one after the other. Measured in COS-V2-07d: 566 processes
// started serially took 37 s warm and 105 s cold. The report does not depend on which process finishes first:
// the failures are printed sorted by path, and the exit code is 0 only when every file passes.
export const MAX_PARALLEL = 6;

/** `node --check <file>` in a child process; resolves to { file, status, error, stderr } like spawnSync gave. */
export function checkOne(file, { cwd = root } = {}) {
  return new Promise((resolve) => {
    let stderr = '';
    let done = false;
    const finish = (status, error) => {
      if (done) return;
      done = true;
      resolve({ file, status, error, stderr });
    };
    // --check parses only: checking this script does not execute it recursively.
    const child = spawn(process.execPath, ['--check', file], { cwd, stdio: ['ignore', 'ignore', 'pipe'] });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => finish(null, error));
    child.on('close', (status) => finish(status, undefined));
  });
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
  return { checked: files.length, failures: failed.map(failureMessage) };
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
  const { checked, failures } = await checkSyntax(files, { limit, check });
  for (const message of failures) error(message);
  log(`syntax checked=${checked} failed=${failures.length}`);
  return failures.length ? 1 : 0;
}

// Run only as the CLI (the tests import the functions). Windows paths compare without case (d: / D:).
const sameFile = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
if (process.argv[1] && sameFile(fileURLToPath(import.meta.url), path.resolve(process.argv[1]))) {
  process.exitCode = await main();
}
