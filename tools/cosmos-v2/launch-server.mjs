// COS-V2-15: a static server that behaves as the public server will at the launch of Living Cosmos v2 (docs/cosmos-v2-loading.md), for the
// measurements of tools/cosmos-v2/run-loading.mjs. Local only, explicitly invoked; not part of the deploy archive.
//
//   - text (html, js, json, css, svg) compressed, as the public server does today (br there; gzip here, a little larger), other files as they are;
//   - a file whose name holds the hash of its content (name.<16 hex>.ext) may be kept for a year (immutable), any other is asked for again
//     (no-cache) and answered 304 when its ETag is the same;
//   - one byte range: 206; ranges are never compressed. noRange: every range is answered 200 with the whole file.
// fail: a pattern; the paths it matches are answered 503. refuse: [{ file, start, end }]: a range that touches one of these parts is answered 503 (COS-V2-25).
// overlay: [[prefix of the path, folder]]: these paths come from another folder (the version before this lot, tmp/cos-v2-15/before).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { ROOT, TYPES, fileOf, rangeOf } from '../dev-server.mjs';

export const HASHED = /\.[0-9a-f]{16}\.[a-z0-9.]+$/;
const TEXT = new Set(['.html', '.js', '.mjs', '.json', '.css', '.svg']);
export function createLaunchServer({ root = ROOT, port, host = '127.0.0.1', overlay = [] }) {
  const log = []; const packed = new Map();
  const server = http.createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://x'); if (server.fail?.test(pathname)) { res.writeHead(503); res.end(); log.push({ path: pathname, status: 503, bytes: 0 }); return; } const over = server.overlay.find(([prefix]) => pathname.startsWith(prefix));
    const found = fileOf(over ? over[1] : root, pathname); let st = null; if (found) { try { st = fs.statSync(found.file); } catch (_) { /* missing */ } }
    if (!st?.isFile()) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-cache' }); res.end('not found'); log.push({ path: pathname, status: 404, bytes: 0 }); return; }
    const { file, rel } = found; const ext = path.extname(file).toLowerCase(); const etag = `"${st.size.toString(16)}-${Math.round(st.mtimeMs).toString(16)}"`;
    const headers = { 'content-type': TYPES[ext] ?? 'application/octet-stream', etag, 'cache-control': HASHED.test(rel) ? 'public, max-age=31536000, immutable' : 'no-cache', 'accept-ranges': server.noRange ? 'none' : 'bytes' };
    const note = (status, bytes) => log.push({ path: rel, range: req.headers.range ?? null, status, bytes }); const r = server.noRange ? null : rangeOf(req.headers.range, st.size);
    if (r && server.refuse?.some((x) => rel.endsWith(x.file) && r.start < x.end && r.end >= x.start)) { res.writeHead(503); res.end(); note(503, 0); return; }
    if (r?.unsatisfiable) { res.writeHead(416, { ...headers, 'content-range': `bytes */${st.size}` }); res.end(); note(416, 0); return; }
    if (r) { res.writeHead(206, { ...headers, 'content-range': `bytes ${r.start}-${r.end}/${st.size}`, 'content-length': r.end - r.start + 1 }); const s = fs.createReadStream(file, { start: r.start, end: r.end }); s.pipe(res); res.on('close', () => s.destroy()); note(206, r.end - r.start + 1); return; }
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); res.end(); note(304, 0); return; }
    if (TEXT.has(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
      let p = packed.get(file); if (p?.etag !== etag) { p = { etag, body: zlib.gzipSync(fs.readFileSync(file), { level: 9 }) }; packed.set(file, p); }
      res.writeHead(200, { ...headers, 'content-encoding': 'gzip', vary: 'Accept-Encoding', 'content-length': p.body.length }); res.end(p.body); note(200, p.body.length); return;
    }
    res.writeHead(200, { ...headers, 'content-length': st.size }); const s = fs.createReadStream(file); s.pipe(res); res.on('close', () => s.destroy()); note(200, st.size);
  });
  Object.assign(server, { log, noRange: false, fail: null, refuse: null, overlay });
  return new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, () => resolve(server)); });
}
