// COS-V2-07: a local static server for development that answers HTTP Range requests (206), with no dependencies. Local only,
// explicitly invoked; not part of the deploy archive (tools/ is not packed). It serves the repository root on 127.0.0.1.
//
// Usage: node tools/dev-server.mjs [--port 8768]     then open the address it prints; Ctrl+C stops it.
//
// One byte range (bytes=a-b, a-, -n) is answered 206 with Content-Range; a range outside the file 416; no Range header (or
// several ranges) 200 with the whole file. Nothing is cached (no-store). Paths with a part that starts with a dot (.env, .git,
// .claude, ...) are never served (404), nor anything outside the root.
// COS-V2-26: assets/cosmos-v2/ (the public place of the data of Living Cosmos) is answered from the builds in tmp/.
// The probe runner (tools/cosmos-probe/run-probe.mjs) uses the same server, with its log and a switch that ignores Range.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { localData } from './cosmos-v2/data-home.mjs';

export const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
export const DEV_PORT = 8768;
export const TYPES = Object.freeze({ '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.bin': 'application/octet-stream', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.webm': 'video/webm', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8' });

/** One byte range of a file of `size` bytes: { start, end } (inclusive), { unsatisfiable: true }, or null (no single range). */
export function rangeOf(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header ?? ''); if (!m || (m[1] === '' && m[2] === '')) return null;
  let start; let end;
  if (m[1] === '') { start = Math.max(0, size - Number(m[2])); end = size - 1; } else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
  return start > end || start >= size ? { unsatisfiable: true } : { start, end };
}

/** The file a request path names under `root`, or null (outside the root, or a part starting with a dot). */
export function fileOf(root, pathname) {
  let rel; try { rel = decodeURIComponent(pathname).replace(/^\/+/, ''); } catch (_) { return null; }
  if (rel.split(/[\\/]/).some((part) => part.startsWith('.'))) return null;
  const file = path.resolve(root, localData(root, rel) ?? (rel || 'index.html')); const back = path.relative(root, file);
  if (back.startsWith('..') || path.isAbsolute(back)) return null;
  return { rel, file };
}

/**
 * Starts the server. Resolves with the node server, plus server.log (one entry per answer: path, range, status, bytes) and
 * server.noRange (true: every Range is answered 200 with the whole file, as a server that ignores Range).
 */
export function createDevServer({ root = ROOT, port = DEV_PORT, host = '127.0.0.1', keepLog = true } = {}) {
  const log = [];
  const note = (e) => { if (keepLog) log.push(e); };
  const server = http.createServer((req, res) => {
    const found = fileOf(root, new URL(req.url, 'http://x').pathname);
    let size = -1; if (found) { try { const st = fs.statSync(found.file); if (st.isFile()) size = st.size; } catch (_) { /* missing */ } }
    if (size < 0) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('not found'); note({ path: found?.rel ?? req.url, status: 404, bytes: 0 }); return; }
    const { rel, file } = found;
    const headers = { 'content-type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-store', 'accept-ranges': server.noRange ? 'none' : 'bytes' };
    const r = server.noRange ? null : rangeOf(req.headers.range, size);
    if (r?.unsatisfiable) { res.writeHead(416, { ...headers, 'content-range': `bytes */${size}` }); res.end(); note({ path: rel, range: req.headers.range, status: 416, bytes: 0 }); return; }
    if (req.method === 'HEAD') { res.writeHead(200, { ...headers, 'content-length': size }); res.end(); note({ path: rel, range: null, status: 200, bytes: 0 }); return; }
    if (r) {
      res.writeHead(206, { ...headers, 'content-range': `bytes ${r.start}-${r.end}/${size}`, 'content-length': r.end - r.start + 1 });
      fs.createReadStream(file, { start: r.start, end: r.end }).pipe(res); note({ path: rel, range: req.headers.range, status: 206, bytes: r.end - r.start + 1 }); return;
    }
    res.writeHead(200, { ...headers, 'content-length': size });
    fs.createReadStream(file).pipe(res); note({ path: rel, range: req.headers.range ?? null, status: 200, bytes: size });
  });
  server.log = log; server.noRange = false;
  return new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, () => resolve(server)); });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--port'); const port = i > 0 ? Number(process.argv[i + 1]) : DEV_PORT;
  createDevServer({ port, keepLog: false }).then(() => {
    console.log(`dev server: http://127.0.0.1:${port}/  (root ${ROOT}; HTTP Range answered with 206; Ctrl+C stops it)`);
    console.log(`cosmos probe (level format): http://127.0.0.1:${port}/lab/cosmos-webgpu-probe.html?lod=1&format=levels`);
  }, (err) => { console.error(`dev server: cannot listen on 127.0.0.1:${port}: ${err.message}`); process.exitCode = 1; });
}
