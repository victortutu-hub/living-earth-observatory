// COS-V2-15: asks for the first picture before the drawing code has come (this module does not load three.js), and unpacks what is large in a worker.
// NOT DEPLOYED (Living Cosmos v2). main.js takes `files` (data-files.js) and `first` from here.
import { DATA } from './config.js';
import { createDataFiles } from './data-files.js';
import { createRequestRuntime } from '../../core/runtime/request-runtime.js';

const NO_COPY = Object.freeze({ get: async () => null, set: async (key, value, meta = {}) => ({ key, value, storedAt: Date.now(), ...meta }), touch: async () => null }); // the browser's own cache keeps the files (their names hold their hash)
const runtime = createRequestRuntime({ cache: NO_COPY });
export const read = async (url, responseType, fetchOptions = {}) => (await runtime.fetchResource({ key: `cosmos-v2:${url.href}:${fetchOptions.headers?.Range ?? ''}`, url: url.href, responseType, ttl: 0, staleTtl: 0, timeout: 300_000, retries: 1, fetchOptions })).data;
const refused = []; let tell = null;
export const files = createDataFiles({ base: DATA.files, read, onRefused: () => { if (tell) tell(); else refused.push(true); } });
/** f() when the server is found not to send parts of files (once; at once if it is known already). */
export function onRangesRefused(f) { tell = f; if (refused.length) f(); }

// ---- The worker (engine/sky-worker.js): one for the page, ended with it.
let worker = null; let id = 0; const waiting = new Map();
/** Does one piece of work outside the page's thread; bytes is given away. */
export function unpackIn(kind, bytes, rest = {}) {
  if (!worker) {
    worker = new Worker(new URL('../engine/sky-worker.js', import.meta.url), { type: 'module' }); worker.onmessage = ({ data }) => { const w = waiting.get(data.id); waiting.delete(data.id); if (data.error) w?.no(new Error(data.error)); else w?.yes(data); };
    worker.onerror = (e) => { for (const w of waiting.values()) w.no(new Error(e.message || 'the unpacking stopped')); waiting.clear(); };
    addEventListener('pagehide', (e) => { if (!e.persisted) { worker?.terminate(); worker = null; } });
  }
  id += 1; const mine = id; return new Promise((yes, no) => { waiting.set(mine, { yes, no }); worker.postMessage({ id: mine, kind, bytes, ...rest }, [bytes]); });
}

/** The first picture, unpacked: { texture, points: { count, all, dir, absG, colour, tier }, palette, matrix }. */
export const first = files.whole('sky-first.bin').then((bytes) => unpackIn('first', bytes, { w: 1024, h: 512 }));
first.catch(() => {}); // main.js answers for it
/** The network as this start has met it, in Mbps: the bytes that came over the network, over the time it was busy; null when nearly all came from the cache. */
export function measuredMbps(entries = performance.getEntriesByType('resource')) {
  const list = entries.filter((e) => e.transferSize > 0 && e.responseEnd > 0).sort((a, b) => a.requestStart - b.requestStart); let bytes = 0; let busy = 0; let end = 0;
  for (const e of list) { bytes += e.transferSize; const from = Math.max(end, e.requestStart); if (e.responseEnd > from) { busy += e.responseEnd - from; end = e.responseEnd; } } return bytes < 200_000 || busy <= 0 ? null : (bytes * 8) / busy / 1000;
}
