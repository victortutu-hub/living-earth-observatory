// COS-V2-17b: the times of the frames of every kind of flight, without a profiler, in Edge on this desktop (local only, explicitly invoked).
//   node tools/cosmos-v2/run-frames.mjs [--backend webgl2] [--vsync] [--version before]     --vsync: with the screen, as a visitor has it; else as fast as the page can
// Its own server (--port, default 8786) and Edge (--devtools, default 9496); it stops only those. Changes nothing.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLaunchServer } from './launch-server.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url))); const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; }; if (!process.argv.includes('--devtools')) process.argv.push('--devtools', '9496'); const { openEdge } = await import('./run-app.mjs');
const PORT = Number(arg('port', 8786)); const backend = arg('backend', 'webgpu'); const old = path.join(ROOT, 'tmp', 'cos-v2-17b', 'before'); const server = await createLaunchServer({ root: ROOT, port: PORT, overlay: arg('version', 'now') === 'before' ? [['/src/', old], ['/living-cosmos-v2.html', old]] : [] });
const b = await openEdge(path.join(ROOT, 'tmp', 'cos-v2-17b', `profile-edge-${arg('devtools')}`)); const page = (e) => b.evaluate(`Promise.resolve(${e}).then((v) => JSON.parse(JSON.stringify(v ?? null)))`);
try {
  await b.size(1920, 1080); await b.goto(`http://127.0.0.1:${PORT}/living-cosmos-v2.html?opening=0${backend === 'webgl2' ? '&backend=webgl2' : ''}`); for (let k = 0; k < 300 && !(await page('window.__cosmosV2 ? window.__cosmosV2.ready : null')); k += 1) await new Promise((r) => { setTimeout(r, 200); }); await page('window.__cosmosV2.calm()');
  for (const call of ["flight('figure', { target: 'Ori' })", "flight('tiers')", 'sortFlight(1)', 'sortFlight(0)', "flight('star', { target: 'Castor' })", "flight('star', { target: 'Sirius' })", "flight('lookback')", "flight('back')"]) { const ms = (await page(`window.__cosmosV2.${call}.then((f) => f.frames.map((x) => x.ms))`)).slice(1).sort((x, y) => x - y); console.log(backend, call, 'frames', ms.length, 'p95', ms[Math.floor(ms.length * 0.95)].toFixed(1), 'longest', ms.at(-1).toFixed(1)); }
} finally { b.close(); server.close?.(); } process.exit(0);
