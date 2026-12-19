#!/usr/bin/env node
// PreToolUse guard for the Living Earth Observatory repo.
// Blocks shell commands that break the project's standing rules.
// Exit 2 = block (stderr is shown to Claude as the reason); exit 0 = no decision.
// Rules come from the lot prompts: no hidden errors, no filtered output,
// explicit-path commits, commit only after the gate (&&, never ;), no .env reads.

import { readFileSync } from 'node:fs';

const RULES = [
  { re: /\|\s*head\b/, why: 'output filtered with | head (forbidden: show full output)' },
  { re: /\|\s*tail\b/, why: 'output filtered with | tail (forbidden: show full output)' },
  { re: /\|\s*sed\b/, why: 'output filtered with | sed (forbidden: show full output)' },
  { re: /\|\s*grep\s+(-[a-zA-Z]*v|--invert-match)/, why: 'output filtered with | grep -v (forbidden)' },
  { re: /\b2>\s*\/dev\/null/, why: 'errors hidden with 2>/dev/null (forbidden)' },
  { re: /\b2>\s*&1[^|]*>\s*\/dev\/null|>\s*\/dev\/null\s+2>\s*&1|&>\s*\/dev\/null/, why: 'all output hidden with /dev/null (forbidden)' },
  { re: /\b2>\s*\$null|\|\s*Out-Null\b|>\s*\$null/i, why: 'output hidden with $null / Out-Null (forbidden)' },
  { re: /\|\|\s*true\b/, why: '|| true hides a failure (forbidden)' },
  { re: /\bgit\s+add\s+(-A\b|--all\b|\.(\s|$)|-u\b|--update\b)/, why: 'git add without explicit paths (use explicit file paths)' },
  { re: /\bgit\s+commit\s+(?:-[A-Za-z]*a[A-Za-z]*|--all)\b/, why: 'git commit -a stages everything (use explicit paths)' },
  { re: /;\s*git\s+commit\b/, why: 'commit chained with ; (commit only after the gate, chained with &&)' },
  { raw: true, re: /(^|[\s"'=/\\])\.env(\.[\w-]+)?(?=$|[\s"'`;|&)])/, why: 'touches a .env file (never read or print .env / the FIRMS key)' },
  { raw: true, re: /\bFIRMS_MAP_KEY\b/, why: 'references FIRMS_MAP_KEY (never read or print the key)' },
  { re: /\bcurl\b[^\n]*\s(-k|--insecure)\b|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*0|GIT_SSL_NO_VERIFY/, why: 'TLS verification disabled (keep TLS normal)' },
];

// Quoted text (commit messages, echo strings) is ignored by the pipe/redirect rules,
// so a message like "fix | head" is not a false positive. The .env / key rules read the raw command.
function stripQuoted(command) {
  return command.replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/'[^']*'/g, "''");
}

export function check(command) {
  const plain = stripQuoted(command);
  const hits = [];
  for (const r of RULES) if (r.re.test(r.raw ? command : plain)) hits.push(r.why);
  return hits;
}

function main() {
  let input = '';
  try { input = readFileSync(0, 'utf8'); } catch { process.exit(0); }
  let data;
  try { data = JSON.parse(input); } catch { process.exit(0); }
  const command = data?.tool_input?.command;
  if (typeof command !== 'string' || !command) process.exit(0);
  const hits = check(command);
  if (hits.length) {
    process.stderr.write(
      'Blocked by the project guard (.claude/hooks/guard-bash.mjs):\n- ' + hits.join('\n- ') +
      '\nRewrite the command without it. If this block is wrong, stop and report it; do not work around the guard.\n'
    );
    process.exit(2);
  }
  process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('guard-bash.mjs')) main();
