// TEST-02: tools/check-syntax.mjs runs `node --check` per file with at most 6 processes at a time;
// the report (failures sorted by path) and the exit code do not depend on which process finishes first.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MAX_PARALLEL, checkOne, checkSyntax, failureMessage, main, runLimited } from '../tools/check-syntax.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A fake check that records how many run at once; `delayOf` decides when each file finishes. */
function trackedCheck({ delayOf = () => 1, fails = () => false } = {}) {
  const state = { inFlight: 0, peak: 0, started: [] };
  const check = async (file) => {
    state.inFlight += 1;
    state.peak = Math.max(state.peak, state.inFlight);
    state.started.push(file);
    await sleep(delayOf(file));
    state.inFlight -= 1;
    return fails(file)
      ? { file, status: 1, error: undefined, stderr: `\n${file}:1\nSyntaxError: Unexpected token\n` }
      : { file, status: 0, error: undefined, stderr: '' };
  };
  return { check, state };
}

const FILES = Array.from({ length: 20 }, (_, i) => `src/f${String(i).padStart(2, '0')}.js`);

describe('TEST-02: limited parallelism', () => {
  it('at most 6 checks at a time, and 6 are really used when there are more files', async () => {
    expect(MAX_PARALLEL).toBe(6);
    const { check, state } = trackedCheck({ delayOf: (f) => 2 + (f.charCodeAt(6) % 5) });
    const r = await checkSyntax(FILES, { check });
    expect(state.peak).toBe(6);
    expect(state.started.length).toBe(FILES.length);
    expect(r).toEqual({ checked: 20, modules: 0, scripts: 0, failures: [] });
  });

  it('a smaller limit is respected; fewer files than the limit start them all', async () => {
    const a = trackedCheck();
    await checkSyntax(FILES, { check: a.check, limit: 2 });
    expect(a.state.peak).toBe(2);
    const b = trackedCheck();
    await checkSyntax(FILES.slice(0, 3), { check: b.check });
    expect(b.state.peak).toBe(3);
  });

  it('runLimited keeps the results in the order of the items and refuses a bad limit', async () => {
    const out = await runLimited([30, 1, 20, 2], 3, async (ms) => { await sleep(ms); return ms * 10; });
    expect(out).toEqual([300, 10, 200, 20]);
    await expect(runLimited([1], 0, async (x) => x)).rejects.toThrow('limit must be an integer >= 1, got 0');
    await expect(runLimited([1], 1.5, async (x) => x)).rejects.toThrow('limit must be an integer >= 1');
    expect(await runLimited([], 6, async (x) => x)).toEqual([]);
  });
});

describe('TEST-02: stable report', () => {
  const failing = new Set(['src/f03.js', 'src/f11.js', 'src/f17.js', 'tools/a.mjs']);
  const files = [...FILES, 'tools/a.mjs'].sort();

  it('the failures come sorted by path whatever the finishing order', async () => {
    const reports = [];
    for (const delayOf of [
      (f) => 40 - files.indexOf(f), // the last file finishes first
      (f) => files.indexOf(f), // in order
      (f) => (files.indexOf(f) * 7) % 13, // mixed
    ]) {
      const { check } = trackedCheck({ delayOf, fails: (f) => failing.has(f) });
      reports.push(await checkSyntax(files, { check }));
    }
    expect(reports[0].failures.map((m) => m.split(':')[0])).toEqual(['src/f03.js', 'src/f11.js', 'src/f17.js', 'tools/a.mjs']);
    expect(reports[1]).toEqual(reports[0]);
    expect(reports[2]).toEqual(reports[0]);
    expect(reports[0].checked).toBe(21);
  });

  it('the message is the one of the serial tool: error message, else stderr trimmed, else the exit status', () => {
    expect(failureMessage({ file: 'a.js', status: null, error: new Error('spawn ENOENT'), stderr: 'x' })).toBe('a.js: spawn ENOENT');
    expect(failureMessage({ file: 'a.js', status: 1, error: undefined, stderr: '\n  SyntaxError: x \n' })).toBe('a.js: SyntaxError: x');
    expect(failureMessage({ file: 'a.js', status: 3, error: undefined, stderr: '' })).toBe('a.js: exit 3');
    expect(failureMessage({ file: 'a.js', status: null, error: undefined, stderr: '' })).toBe('a.js: exit null');
  });
});

describe('TEST-02: exit code', () => {
  const run = async (opts) => {
    const out = [];
    const err = [];
    const code = await main({ ...opts, log: (m) => out.push(m), error: (m) => err.push(m) });
    return { code, out, err };
  };

  it('0 only when every file passes', async () => {
    const ok = await run({ list: () => ({ files: FILES }), check: trackedCheck().check });
    expect(ok).toEqual({ code: 0, out: ['syntax checked=20 module=0 script=0 failed=0'], err: [] });
    const one = await run({ list: () => ({ files: FILES }), check: trackedCheck({ fails: (f) => f === 'src/f19.js' }).check });
    expect(one.code).toBe(1);
    expect(one.out).toEqual(['syntax checked=20 module=0 script=0 failed=1']);
    expect(one.err).toEqual(['src/f19.js: src/f19.js:1\nSyntaxError: Unexpected token']);
  });

  it('1 when the listing fails or is empty, without checking anything', async () => {
    const { check, state } = trackedCheck();
    expect(await run({ list: () => ({ error: 'Cannot enumerate repository code: boom' }), check })).toEqual({ code: 1, out: [], err: ['Cannot enumerate repository code: boom'] });
    expect(await run({ list: () => ({ files: [] }), check })).toEqual({ code: 1, out: [], err: ['No repository code found to syntax-check.'] });
    expect(state.started).toEqual([]);
  });
});

describe('TEST-02: the real node --check', () => {
  let dir;
  afterEach(() => { if (dir) fs.rmSync(dir, { recursive: true, force: true }); dir = undefined; });

  it('a broken file fails with the SyntaxError of node, a good one passes', async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'test02-'));
    fs.writeFileSync(path.join(dir, 'bad.js'), 'const x = ;\nmodule.exports = x;\n');
    fs.writeFileSync(path.join(dir, 'good.js'), 'const x = 1;\nmodule.exports = x;\n');
    fs.writeFileSync(path.join(dir, 'bad.mjs'), 'export function f( { return 1; }\n');
    const bad = await checkOne('bad.js', { cwd: dir });
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain("SyntaxError: Unexpected token ';'");
    expect((await checkOne('bad.mjs', { cwd: dir })).status).toBe(1);
    expect(await checkOne('good.js', { cwd: dir })).toEqual({ file: 'good.js', mode: 'script', status: 0, error: undefined, stderr: '' });
    const r = await checkSyntax(['good.js', 'bad.mjs', 'bad.js'], { check: (f) => checkOne(f, { cwd: dir }) });
    expect(r.failures.map((m) => m.split(':')[0])).toEqual(['bad.js', 'bad.mjs']);
  });
});
