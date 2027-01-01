// COS-V2-22: makes cosmos-entry-probe.html, the first page with the entrance into Living Cosmos, from index.html as it is now: three insertions, nothing else changed; the same three are
// what the launch adds to index.html (docs/cosmos-v2-entry.md). Local only: git ignores the page it makes. It stands in the root because the addresses in index.html are relative to it.
// Usage: node tools/cosmos-v2/build-entry-page.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const INSERTIONS = Object.freeze([
  { before: '</head>', line: '<link rel="stylesheet" href="./src/cosmos-v2/entry/entry.css?v=cosv26a">' },
  { before: '<a href="#manifesto" class="scroll-cue"', line: '<button id="cosmosEnter" class="cosmos-enter" type="button"><span class="cosmos-enter-name">Living Cosmos</span><span class="cosmos-enter-how">Step back</span></button>' },
  { before: '</body>', line: '<script type="module" src="./src/cosmos-v2/entry/portal-entry.js"></script>' },
]);
export const OUT = 'cosmos-entry-probe.html';
/** index.html with the insertions; each place must be there exactly once. Since the launch they are in index.html already: then it is the page itself. */
export function entryPage(html) {
  if (INSERTIONS.every(({ line }) => html.includes(line))) return html; const eol = html.includes('\r\n') ? '\r\n' : '\n'; let out = html;
  for (const { before, line } of INSERTIONS) { if (out.split(before).length !== 2) throw new Error(`index.html: ${before} is there ${out.split(before).length - 1} times, not once`); out = out.replace(before, () => `${line}${eol}${before}`); } return out;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(fileURLToPath(new URL('../../', import.meta.url))); const page = entryPage(fs.readFileSync(path.join(root, 'index.html'), 'utf8')); fs.writeFileSync(path.join(root, OUT), page); console.log(`${OUT}: ${page.length} characters, ${INSERTIONS.length} insertions`);
}
