// LOT 88: bounded browser cache of the Living Sun images (headers and tiles are immutable per image id, so without a
// limit a page left on "Now" keeps every image it ever showed). Least recently used IMAGES go first, whole (tiles,
// header and the "last shown" record that points to them); the displayed image is never removed.
// The records live in the shared persistent cache (src/core/runtime/persistent-cache.js); only keys under sun:hv: are
// read or removed here. DESTROYED_IS_TERMINAL: nothing runs after dispose().
// LOT 93: the frames of the time-lapse are images like the others, under the same limit (48 frames: about 5 MB).
// LOT 91: the image never waits for the browser database (createBackgroundCache below): what arrived is kept in memory
// at once, written after the picture is on screen, one record at a time when the page is idle.
import { classifyCacheRecord, persistentCache } from '../core/runtime/persistent-cache.js';

const MB = 1024 * 1024;
export const SUN_CACHE_PREFIX = 'sun:hv:';
export const SUN_CACHE_MAX_BYTES = 30 * MB;
// Pruned down to this, so the tiles of one more view arriving together stay under the maximum.
export const SUN_CACHE_TARGET_BYTES = 22 * MB;
export const SUN_CACHE_MAX_CLOSEST = 240; // closest-image records (about 0.5 KB each)
export const SUN_CACHE_PRUNE_DELAY_MS = 400;
export const SUN_CACHE_READ_WAIT_MS = 400;
export const SUN_CACHE_WRITE_QUIET_MS = 500;  // after the last new record
export const SUN_CACHE_WRITE_MAX_HOLD_MS = 15_000; // nothing on screen yet: written anyway after this
const WRITES_PER_PRUNE = 16;

/** Image id of a cache key or record (null: not tied to one image). */
function imageIdOf({ key, value }) {
  const parts = key.slice(SUN_CACHE_PREFIX.length).split(':');
  if (parts[0] === 'tile' || parts[0] === 'header' || parts[0] === 'framejpg') return parts[1];
  if (parts[0] === 'shown' || parts[0] === 'frame') return String(value?.id ?? '');
  return null;
}

/**
 * Which keys to remove (pure; tested).
 * @param {Array<{key: string, storedAt: number, sizeBytes: number, value?: object}>} records
 * @param {{ used?: Map<string, number>, keepId?: string|null, targetBytes?: number, maxClosest?: number }} [options]
 *   used: image id -> last use in this page; an image not used here counts from its newest record.
 */
export function sunCacheVictims(records, { used = new Map(), keepId = null, targetBytes = SUN_CACHE_TARGET_BYTES, maxClosest = SUN_CACHE_MAX_CLOSEST } = {}) {
  let total = records.reduce((sum, record) => sum + record.sizeBytes, 0);
  const victims = [];
  const drop = (record) => { victims.push(record.key); total -= record.sizeBytes; };
  const images = new Map();
  const closest = [];
  for (const record of records) {
    const id = imageIdOf(record);
    if (id === null) { closest.push(record); continue; }
    const image = images.get(id) || { id, last: used.get(id) || 0, records: [] };
    image.last = Math.max(image.last, record.storedAt || 0);
    image.records.push(record);
    images.set(id, image);
  }
  closest.sort((a, b) => b.storedAt - a.storedAt).slice(maxClosest).forEach(drop);
  for (const image of [...images.values()].sort((a, b) => a.last - b.last)) {
    if (total <= targetBytes) break;
    if (image.id !== keepId) image.records.forEach(drop);
  }
  return victims;
}

/** Runs a small task when the page is idle (a plain timer where the browser has no idle callback). @returns {() => void} cancel */
function whenIdle(task) {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(task, { timeout: 2000 });
    return () => cancelIdleCallback(id);
  }
  const id = setTimeout(task, 0);
  return () => clearTimeout(id);
}

/**
 * The persistent cache behind the images, without its waits (for createRequestRuntime):
 *   get    a record waiting to be written answers at once; the database has SUN_CACHE_READ_WAIT_MS, then the answer is
 *          "nothing" and the request goes to the network. While a late read is still out, the next ones do not wait again.
 *   set    resolves at once. The writes start at release() (the picture is shown, or will not come), after a quiet moment.
 *   stored the full answer of the database, for a request that failed (the caller has nothing better to show).
 * @param {{ base?: object, idle?: typeof whenIdle }} [options]
 */
export function createBackgroundCache({ base = persistentCache, idle = whenIdle } = {}) {
  const pending = new Map();
  let late = 0;
  let released = false;
  let writing = false;
  let disposed = false;
  let timer = 0;
  let cancelIdle = null;
  let sincePrune = 0;
  let onStored = null;
  const created = Date.now();

  function plan() {
    if (disposed || writing || !pending.size) return;
    clearTimeout(timer);
    cancelIdle?.(); cancelIdle = null;
    const delay = released ? SUN_CACHE_WRITE_QUIET_MS : Math.max(SUN_CACHE_WRITE_QUIET_MS, created + SUN_CACHE_WRITE_MAX_HOLD_MS - Date.now());
    timer = setTimeout(() => { timer = 0; cancelIdle = idle(writeOne); }, delay);
  }
  async function writeOne() {
    cancelIdle = null;
    if (disposed || writing || !pending.size) return;
    const [key, record] = pending.entries().next().value;
    writing = true;
    try {
      await base.set(key, record.value, record);
      sincePrune += 1;
    } catch (error) {
      console.warn('[Living Sun] Image cache write failed.', error);
    }
    writing = false;
    if (pending.get(key) === record) pending.delete(key);
    if (disposed) return;
    if (sincePrune && (!pending.size || sincePrune >= WRITES_PER_PRUNE)) { sincePrune = 0; onStored?.(); }
    if (pending.size) cancelIdle = idle(writeOne);
  }

  // A stored Blob can still be a file the browser has not read: its bytes are read here, under the same short wait.
  async function inMemory(record) {
    if (!(record?.value instanceof Blob)) return record;
    return { ...record, value: new Blob([await record.value.arrayBuffer()], { type: record.value.type }) };
  }

  async function get(key) {
    if (pending.has(key)) return pending.get(key);
    let timeout = 0;
    let answered = false;
    let counted = false;
    const read = Promise.resolve(base.get(key)).then(inMemory).finally(() => { answered = true; if (counted) late -= 1; });
    read.catch(() => {}); // a late failure belongs to nobody; an early one reaches the caller through the race
    const giveUp = new Promise((resolve) => {
      timeout = setTimeout(() => { if (!answered) { counted = true; late += 1; } resolve(null); }, late ? 0 : SUN_CACHE_READ_WAIT_MS);
    });
    try { return (await Promise.race([read, giveUp])) || pending.get(key) || null; } finally { clearTimeout(timeout); }
  }
  function set(key, value, meta = {}) {
    const record = { key, value, storedAt: Date.now(), sourceTime: meta.sourceTime || null, etag: meta.etag || null, lastModified: meta.lastModified || null, responseType: meta.responseType || 'json' };
    if (!disposed) { pending.set(key, record); plan(); }
    return Promise.resolve(record);
  }
  return Object.freeze({
    get,
    set,
    async touch(key) { const record = await get(key); return record ? set(key, record.value, record) : null; },
    async stored(key, { staleTtl = 0 } = {}) {
      const record = pending.get(key) || await base.get(key);
      return classifyCacheRecord(record, { staleTtl }).usable ? record : null;
    },
    release() { if (!released) { released = true; plan(); } },
    onStored(listener) { onStored = listener; },
    get waiting() { return pending.size; },
    dispose() { disposed = true; clearTimeout(timer); cancelIdle?.(); cancelIdle = null; pending.clear(); },
  });
}

/** One pruner per page: schedule() after anything was stored; the runs never overlap. */
export function createSunCacheKeeper({ cache = persistentCache, displayedId = () => null, delayMs = SUN_CACHE_PRUNE_DELAY_MS } = {}) {
  const used = new Map();
  let timer = 0;
  let running = null;
  let again = false;
  let disposed = false;

  async function run() {
    const records = await cache.listPrefix(SUN_CACHE_PREFIX);
    const keepId = displayedId();
    if (keepId) used.set(keepId, Date.now());
    const total = records.reduce((sum, record) => sum + record.sizeBytes, 0);
    const closestCount = records.filter((record) => record.key.startsWith(`${SUN_CACHE_PREFIX}closest:`)).length;
    if (total <= SUN_CACHE_TARGET_BYTES && closestCount <= SUN_CACHE_MAX_CLOSEST) return 0;
    const victims = sunCacheVictims(records, { used, keepId });
    for (const key of victims) { if (disposed) break; await cache.remove(key); }
    return victims.length;
  }
  function prune() {
    if (disposed) return Promise.resolve(0);
    if (running) { again = true; return running; }
    running = run().catch((error) => { console.warn('[Living Sun] Cache pruning failed.', error); return 0; })
      .finally(() => { running = null; if (again && !disposed) { again = false; schedule(); } });
    return running;
  }
  function schedule() {
    if (disposed || timer) return; // not restarted: a steady stream of tiles cannot postpone it
    timer = setTimeout(() => { timer = 0; prune(); }, delayMs);
  }
  return Object.freeze({
    touch(id) { if (id) used.set(String(id), Date.now()); },
    schedule,
    prune,
    dispose() { disposed = true; clearTimeout(timer); timer = 0; },
  });
}
