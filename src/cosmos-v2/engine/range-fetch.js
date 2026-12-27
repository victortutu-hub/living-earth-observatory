// COS-V2-15: a part of a file (HTTP Range), stopped the moment the server shows it does not send parts. NOT DEPLOYED (Living Cosmos v2).
//
// A documented exception to "no direct fetch when the shared request runtime applies" (AGENTS.md; docs/cosmos-v2-loading.md): the shared runtime
// (core/runtime/request-runtime.js) reads the whole body before it says anything, so a server that answers a range with 200 would send up to 305 MB
// first. Here the status is looked at before the body, and the request is aborted. The offline switch of the runtime (runtime-control.js) is obeyed.
// The browser's cache is used as for any file (no 'no-store'): the names hold the hash of the content, so a part never goes stale.
import { runtimeControl } from '../../core/runtime/runtime-control.js';

/** The server answered a range with the whole file (or with something else than the range). */
export class RangeRefused extends Error { constructor(url) { super('this server does not send parts of files (HTTP Range)'); this.name = 'RangeRefused'; this.url = url; } }

/** Bytes [start, end) of url as an ArrayBuffer. One more try after a network error or a 5xx. */
export async function fetchRange(url, start, end, { timeout = 60_000, retries = 1, signal = null, cache = 'default', fetchImpl = (...a) => fetch(...a), control = runtimeControl, pause = 400 } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    const stop = new AbortController(); const onAbort = () => stop.abort(signal.reason); if (signal?.aborted) onAbort(); else signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => stop.abort(new DOMException(`no answer in ${Math.round(timeout / 1000)} s`, 'TimeoutError')), timeout);
    try {
      control.assertNetworkAllowed(String(url));
      const res = await fetchImpl(url, { headers: { Range: `bytes=${start}-${end - 1}` }, cache, signal: stop.signal });
      if (res.status === 200) { stop.abort(new DOMException('the whole file, not the part asked for', 'AbortError')); throw new RangeRefused(String(url)); }
      if (res.status !== 206) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
      const said = /^bytes (\d+)-(\d+)\//.exec(res.headers.get('content-range') ?? ''); if (said && (Number(said[1]) !== start || Number(said[2]) !== end - 1)) { stop.abort(); throw new RangeRefused(String(url)); }
      const buf = await res.arrayBuffer(); if (buf.byteLength !== end - start) throw Object.assign(new Error(`${buf.byteLength} bytes instead of ${end - start}`), { mismatch: true }); return buf;
    } catch (e) {
      if (e instanceof RangeRefused || e.mismatch || signal?.aborted || (e.status && e.status < 500) || e.simulatedOffline || attempt >= retries) throw e;
      await new Promise((r) => { setTimeout(r, pause); });
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }
  }
}
