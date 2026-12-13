// LOT 88: bounded browser cache of the Living Sun images (headers and tiles are immutable per image id, so without a
// limit a page left on "Now" keeps every image it ever showed). Least recently used IMAGES go first, whole (tiles,
// header and the "last shown" record that points to them); the displayed image is never removed.
// The records live in the shared persistent cache (src/core/runtime/persistent-cache.js); only keys under sun:hv: are
// read or removed here. DESTROYED_IS_TERMINAL: nothing runs after dispose().
import { persistentCache } from '../core/runtime/persistent-cache.js';

const MB = 1024 * 1024;
export const SUN_CACHE_PREFIX = 'sun:hv:';
export const SUN_CACHE_MAX_BYTES = 30 * MB;
// Pruned down to this, so the tiles of one more view arriving together stay under the maximum.
export const SUN_CACHE_TARGET_BYTES = 22 * MB;
export const SUN_CACHE_MAX_CLOSEST = 240; // closest-image records (about 0.5 KB each)
export const SUN_CACHE_PRUNE_DELAY_MS = 400;

/** Image id of a cache key or record (null: not tied to one image). */
function imageIdOf({ key, value }) {
  const parts = key.slice(SUN_CACHE_PREFIX.length).split(':');
  if (parts[0] === 'tile' || parts[0] === 'header') return parts[1];
  if (parts[0] === 'shown') return String(value?.id ?? '');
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
