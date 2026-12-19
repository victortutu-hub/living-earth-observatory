// HOOK-01: the PreToolUse guard blocks the project's forbidden shell patterns and lets ordinary commands through.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { check } from '../.claude/hooks/guard-bash.mjs';

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.claude', 'hooks', 'guard-bash.mjs');

const BLOCKED = [
  ['git log --oneline | head -5', /\| head/],
  ['npm test | tail -20', /\| tail/],
  ['cat x | sed s/a/b/', /\| sed/],
  ['rg foo | grep -v bar', /grep -v/],
  ['node x.js 2>/dev/null', /2>\/dev\/null/],
  ['npm ci > /dev/null 2>&1', /\/dev\/null/],
  ['git push || true', /\|\| true/],
  ['git add -A', /explicit/],
  ['git add .', /explicit/],
  ['git add --all', /explicit/],
  ['git commit -am "x"', /commit -a/],
  ['npm run verify:f0 ; git commit -m x', /chained with ;/],
  ['cat .env', /\.env/],
  ['type .env.local', /\.env/],
  ['echo $FIRMS_MAP_KEY', /FIRMS_MAP_KEY/],
  ['curl -k https://x', /TLS/],
  ['NODE_TLS_REJECT_UNAUTHORIZED=0 node a', /TLS/],
  ['Get-Content x 2>$null', /\$null/],
  ['npm run gate &>/dev/null', /\/dev\/null/],
];

const ALLOWED = [
  'npm run verify:f0 && npm run check:origins && git commit -m "INS-06: x"',
  'git add src/sun/a.js tests/b.test.js',
  'git push origin main',
  'rg -n "process.env" src',
  'node -e "console.log(process.env.HOME)"',
  'git status -sb',
  'git log --oneline -5',
  'grep -v foo file.txt',
  'git diff --stat',
  'curl https://jsoc.stanford.edu/x',
  'node tools/build-deploy.mjs --lot 53',
  'git commit -m "fix: tail of list | head"',
];

describe('HOOK-01 guard: check()', () => {
  it.each(BLOCKED)('blocks: %s', (command, why) => {
    expect(check(command).join('\n')).toMatch(why);
  });
  it.each(ALLOWED)('allows: %s', (command) => {
    expect(check(command)).toEqual([]);
  });
});

describe('HOOK-01 guard: as a process', () => {
  const run = (command) => spawnSync(process.execPath, [SCRIPT], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }), encoding: 'utf8',
  });
  it('a forbidden command exits 2 with the reason on stderr', () => {
    const r = run('git log | head -3');
    expect(r.status).toBe(2);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('Blocked by the project guard');
    expect(r.stderr).toContain('output filtered with | head');
  });
  it('an ordinary command exits 0 and prints nothing', () => {
    const r = run('git status');
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('');
    expect(r.stderr).toBe('');
  });
});
