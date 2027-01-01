// COS-V2-17b: v1 (living-cosmos-v1.html) in Edge on this desktop, for the comparison before / after the colour rule (local only, explicitly invoked):
//   node tools/cosmos-v2/run-v1.mjs [--version before] [--port 8788] [--devtools 9498]
// The opening view, the diagram and the panels of ten stars; captures to tmp/cos-v2-17b/captures/v1-<version>/, words and counts to tmp/cos-v2-17b/run/v1-<version>.json. Stops only its own server and Edge.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLaunchServer } from './launch-server.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url))); const OUT = path.join(ROOT, 'tmp', 'cos-v2-17b'); const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
if (!process.argv.includes('--devtools')) process.argv.push('--devtools', '9498'); const { openEdge } = await import('./run-app.mjs'); const VERSION = arg('version', 'now'); const PORT = Number(arg('port', 8788)); const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
export const TEN = ['Alkaid', 'Merak', 'Alphecca', 'Vega', 'HIP 9236', 'Tabit', 'HIP 2021', 'HIP 16537', 'Arcturus', 'Regulus']; // HIP 9236 is alpha Hydri, 2021 beta Hydri, 16537 epsilon Eridani
const LIST = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'cosmos', 'cosmos-star-colour.json'), 'utf8')).stars; const byHip = (name) => LIST.find((s) => `HIP ${s[2]}` === name)?.[0] ?? null;
const overlay = VERSION === 'before' ? [['/src/', path.join(OUT, 'before')], ['/living-cosmos-v1.html', path.join(OUT, 'before')], ['/assets/', path.join(OUT, 'before')]] : [];
const server = await createLaunchServer({ root: ROOT, port: PORT, overlay }); const b = await openEdge(path.join(OUT, `profile-edge-${arg('devtools')}`)); const dir = path.join(OUT, 'captures', `v1-${VERSION}`); fs.mkdirSync(dir, { recursive: true }); const out = { version: VERSION, browser: b.version, panels: {} }; const A = 'window.LUMINOMORPHISM_COSMOS';
try {
  await b.size(1920, 1080); await b.goto(`http://127.0.0.1:${PORT}/living-cosmos-v1.html`); for (let k = 0; k < 200 && !(await b.evaluate(`Boolean(${A}?.loaded)`)); k += 1) await sleep(200); await b.evaluate(`${A}.loaded.then(() => 1)`); await b.evaluate(`${A}.opening?.skip?.(); 1`); await sleep(2500);
  out.count = await b.evaluate("document.getElementById('cosmosCount').textContent"); await b.capture(path.join(dir, 'opening.png'));
  for (const name of TEN) { const i = byHip(name) ?? await b.evaluate(`(async () => { window.__names ??= (await (await fetch('./assets/cosmos/cosmos-names.json')).json()); const n = ${JSON.stringify(name)}.toLowerCase(); const e = [...window.__names.entries, ...(window.__names.supplement?.entries ?? [])].find((x) => [x.name, ...(x.aliases ?? [])].some((a) => a.toLowerCase() === n)); return e ? e.i : null; })()`); if (i === null) { out.panels[name] = null; console.log(name, 'not in v1'); continue; }
    await b.evaluate(`${A}.choose(${i}); 1`); await sleep(500); out.panels[name] = await b.evaluate("[...document.querySelectorAll('#cosmosStarName, #cosmosStarType, #cosmosStarFacts > div, #cosmosStarWarning:not([hidden])')].map((e) => e.innerText.replace(/\\s+/g, ' ')).join(' | ')"); await b.capture(path.join(dir, `panel-${name.replace(/ /g, '-')}.png`)); console.log(name, i, out.panels[name]); }
  await b.evaluate(`${A}.choose(null); ${A}.show(1); 1`); await sleep(6000); out.diagram = await b.evaluate("document.getElementById('cosmosHrPanel').innerText"); await b.capture(path.join(dir, 'diagram.png'));
} catch (e) { console.error(e); out.error = String(e.stack); process.exitCode = 1; }
out.console = b.consoleLines.slice(0, 10); console.log(out.count, out.console); b.close(); server.close?.(); fs.writeFileSync(path.join(OUT, 'run', `v1-${VERSION}.json`), JSON.stringify(out, null, 1)); process.exit(process.exitCode ?? 0);
