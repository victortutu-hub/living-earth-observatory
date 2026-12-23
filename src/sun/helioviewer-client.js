// LOT 87 (SUN-03): SDO imagery for Living Sun through the proxy branch /helioviewer (LOT 86). The page never calls
// api.helioviewer.org itself (no CORS for our origin; check:origins declares it as a server-side origin). Requests go
// through a request runtime of the shared kind (per-key cache, in-flight dedupe, abort, stale-if-error). LOT 91: its cache
// is createBackgroundCache (src/sun/sun-cache.js): a picture is drawn first and written to the browser database after.
//   production: the same origin, `${location.origin}/nasaproxy` (luminomorphism.ro or www, both allowed by the proxy)
//   local:      ?proxyBase= a local http proxy (127.0.0.1 or localhost, any port), else the default local proxy below
import { classifyCacheRecord, persistentCache } from '../core/runtime/persistent-cache.js';
import { createRequestRuntime } from '../core/runtime/request-runtime.js';
import { runtimeControl } from '../core/runtime/runtime-control.js';
import { RUNTIME_STATE } from '../core/runtime/runtime-states.js';
import { createBackgroundCache } from './sun-cache.js?v=ins07';

const CACHE_MS = 30 * 86_400_000; // headers and tiles are immutable per image id

export const SUN_LOCAL_PROXY = 'http://127.0.0.1:8787';
// LOT 88: the first answer is waited for 8 s; later attempts (in the background) may take the proxy's full time.
export const SUN_FIRST_TIMEOUT_MS = 8_000;
export const SUN_RETRY_TIMEOUT_MS = 20_000;
export const SUN_TILE_PX = 512;
export const SUN_TILE_SCALES = Object.freeze([4.8, 2.4, 1.2]); // arcsec / px, Helioviewer frame (normalised to 1 au)
// The image field: 4096 px x 0.6"/px, tiles centred on the Sun (the proxy refuses anything outside this range).
const FIELD_ARCSEC = 4096 * 0.6;

// The six instruments, in the switch order. sourceId: Helioviewer data source (the proxy's allow-list).
export const SUN_INSTRUMENTS = Object.freeze([
  Object.freeze({ key: 'aia171', sourceId: 10, label: 'AIA 171 Å', short: '171', instrument: 'SDO/AIA', kind: 'euv', note: 'quiet corona and coronal loops (~0.6 MK)' }),
  Object.freeze({ key: 'aia193', sourceId: 11, label: 'AIA 193 Å', short: '193', instrument: 'SDO/AIA', kind: 'euv', note: 'corona and hot flare plasma; coronal holes dark' }),
  Object.freeze({ key: 'aia304', sourceId: 13, label: 'AIA 304 Å', short: '304', instrument: 'SDO/AIA', kind: 'euv', note: 'chromosphere and transition region; prominences' }),
  Object.freeze({ key: 'aia131', sourceId: 9, label: 'AIA 131 Å', short: '131', instrument: 'SDO/AIA', kind: 'euv', note: 'flaring regions (~10 MK) and transition region' }),
  Object.freeze({ key: 'hmiContinuum', sourceId: 18, label: 'HMI Continuum', short: 'HMI Ic', instrument: 'SDO/HMI', kind: 'continuum', note: 'visible-light photosphere: sunspots, limb darkening' }),
  Object.freeze({ key: 'hmiMagnetogram', sourceId: 19, label: 'HMI Magnetogram', short: 'HMI M', instrument: 'SDO/HMI', kind: 'magnetogram', note: 'line-of-sight magnetic field of the photosphere' }),
]);

// LOT 98 (SUN-07): SOHO/LASCO C2, the extended corona around the SDO disc (proxy allow-list: sourceId 4, tiles at 11.9"/px
// only: the 1024 px image is these 2 x 2 tiles). Off by default: nothing of it is asked for before the switch is turned on.
export const SUN_CORONA = Object.freeze({
  key: 'lascoC2', sourceId: 4, label: 'LASCO C2', instrument: 'SOHO/LASCO', kind: 'white-light', tileScale: 11.9,
  note: 'white-light coronagraph: sunlight scattered by coronal electrons, about 2.3 to 6 solar radii from the centre; coronal mass ejections leave through it',
});
export const SUN_CORONA_TILES = Object.freeze([[-1, -1], [0, -1], [-1, 0], [0, 0]].map(([x, y]) => Object.freeze({ x, y })));
// A C2 image farther than this from the scene time is not drawn around the disc: its time is said instead (C2 reaches
// Helioviewer days after SDO; LOT 98 measured about 3.7 days).
export const SUN_CORONA_MAX_OFFSET_MS = 3 * 3_600_000;
export const coronaProvenance = () => 'observed · SOHO/LASCO C2 white light, processed for display by the Helioviewer Project';

/** On-screen provenance per instrument kind (LOT 87, point 6). */
export function instrumentProvenance(instrument) {
  const base = 'observed · processed for display by the Helioviewer Project';
  if (instrument?.kind === 'continuum') return `${base} · greyscale`;
  if (instrument?.kind === 'magnetogram') return `${base} · greyscale polarity: white positive (outward), black negative (inward)`;
  return `${base} · false colour (instrument standard)`;
}

const LOCAL_PROXY_BASE = /^http:\/\/(127\.0\.0\.1|localhost)(:\d{1,5})?$/;

/**
 * Base URL of the proxy for this page. A ?proxyBase override is accepted only for a local http proxy (development);
 * a public page always uses its own origin.
 * @param {{ search?: string, hostname?: string, origin?: string }} [loc]
 */
export function sunProxyBase(loc = window.location) {
  const override = new URLSearchParams(loc.search || '').get('proxyBase');
  const local = ['localhost', '127.0.0.1', '::1', '[::1]', ''].includes(loc.hostname || '');
  if (local && override && LOCAL_PROXY_BASE.test(override.replace(/\/+$/, ''))) return override.replace(/\/+$/, '');
  if (local) return SUN_LOCAL_PROXY;
  return `${loc.origin}/nasaproxy`;
}

/**
 * The time sent to closest-image: "now" in 5-minute buckets (the proxy's own rounding, so the browser cache key does
 * not change every minute), an explicit time to the minute.
 */
export function closestImageDate(date, { followNow = false } = {}) {
  const ms = new Date(date).getTime();
  const bucket = followNow ? 5 * 60_000 : 60_000;
  return `${new Date(ms - (ms % bucket)).toISOString().slice(0, 16)}Z`;
}

export const closestImageUrl = (base, sourceId, date) => `${base}/helioviewer/closest-image?${new URLSearchParams({ date, sourceId: String(sourceId) })}`;
export const imageHeaderUrl = (base, id) => `${base}/helioviewer/image-header?${new URLSearchParams({ id: String(id) })}`;
export const tileUrl = (base, id, x, y, scale) => `${base}/helioviewer/tile?${new URLSearchParams({ id: String(id), x: String(x), y: String(y), scale: String(scale) })}`;

export const frameUrl = (base, sourceId, date, width) => `${base}/helioviewer/frame?${new URLSearchParams({ date, sourceId: String(sourceId), width: String(width) })}`;

// LOT 93: an image belongs to a step of the time-lapse only within 15 min of it (half of the 30 min step). Farther, the
// step has no image of its own: a gap of SDO, or an image Helioviewer has not received yet. It is marked, never filled.
export const SUN_FRAME_MAX_OFFSET_MS = 15 * 60_000;
export const frameIsMissing = (slot, observedAt) => !(Math.abs(Date.parse(observedAt) - Date.parse(slot)) <= SUN_FRAME_MAX_OFFSET_MS);

/** How long the proxy lets an answer be reused (ms), from its Cache-Control; nothing said or no-store: not at all. */
export function cacheControlMs(value) {
  const seconds = /no-store/.test(value || '') ? null : /max-age=(\d+)/.exec(value || '');
  return seconds ? Number(seconds[1]) * 1000 : 0;
}

/**
 * One frame of the time-lapse: the JPEG and the headers that say which observation it is. Documented exception to the
 * shared request runtime (AGENTS.md, NO_DIRECT_FETCH): its answers carry no response headers, and here the observation
 * time, the image id and Retry-After exist only there. The offline control, the timeout and the abort are the same.
 */
async function fetchFrame(url, { signal, timeout }) {
  runtimeControl.assertNetworkAllowed(url);
  const controller = new AbortController();
  const abort = () => controller.abort(signal.reason);
  if (signal?.aborted) abort(); else signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => controller.abort(new DOMException(`Timeout after ${timeout}ms`, 'TimeoutError')), timeout);
  try {
    const response = await fetch(url, { mode: 'cors', signal: controller.signal });
    if (!response.ok) {
      const retryAfter = Number(response.headers.get('retry-after') || NaN);
      throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status, retryAfterMs: Number.isFinite(retryAfter) ? retryAfter * 1000 : null });
    }
    const observedAt = response.headers.get('x-observed-at');
    const imageId = response.headers.get('x-image-id');
    if (!imageId || !Number.isFinite(Date.parse(observedAt || ''))) throw Object.assign(new Error('frame without its observation time'), { status: 422 });
    return {
      blob: await response.blob(), imageId, observedAt: new Date(observedAt).toISOString(),
      stale: response.headers.get('x-proxy-status') === 'stale-cache', reuseMs: cacheControlMs(response.headers.get('cache-control')),
    };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

/** Largest tile index on each side of the Sun's centre at a scale: indices run over [-half, half - 1]. */
export function tileHalfRange(scale) {
  return Math.ceil(FIELD_ARCSEC / scale / 2 / SUN_TILE_PX);
}

/**
 * The tile scale for a zoom: the coarsest scale whose tiles are not magnified more than `maxUpsample` times on the
 * device (fewer pixels on a small screen; 1.2"/px when zoomed in).
 * @param {number} cssPxPerArcsec
 * @param {number} dpr
 */
export function chooseTileScale(cssPxPerArcsec, dpr = 1, maxUpsample = 1.5) {
  const devicePxPerArcsec = cssPxPerArcsec * dpr;
  return SUN_TILE_SCALES.find((scale) => scale * devicePxPerArcsec <= maxUpsample) ?? SUN_TILE_SCALES.at(-1);
}

/**
 * Tiles intersecting a rectangle of the Helioviewer frame (arcsec from the Sun's centre, x west, y down = south).
 * @param {{minX: number, maxX: number, minY: number, maxY: number}} rect
 * @param {number} scale
 * @param {number} [margin] extra tiles on every side (never outside the image: the source has no such tiles)
 * @returns {Array<{x: number, y: number}>}
 */
export function tilesForRect(rect, scale, margin = 0) {
  const span = SUN_TILE_PX * scale;
  const half = tileHalfRange(scale);
  const clamp = (value) => Math.max(-half, Math.min(half - 1, value));
  const x0 = clamp(Math.floor(rect.minX / span) - margin);
  const x1 = clamp(Math.floor(rect.maxX / span) + margin);
  const y0 = clamp(Math.floor(rect.minY / span) - margin);
  const y1 = clamp(Math.floor(rect.maxY / span) + margin);
  if (rect.maxX < -half * span || rect.minX > half * span || rect.maxY < -half * span || rect.minY > half * span) return [];
  const tiles = [];
  for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) tiles.push({ x, y });
  return tiles;
}

/**
 * Helioviewer requests for one page (one base, one signal per call). Each result carries the request runtime state
 * (LIVE / STALE) and, for JSON, the proxy's own status (live / cache-fresh / stale-cache).
 */
export function createHelioviewerClient({ base = sunProxyBase(), fetchJson = null, fetchBlob = null, cache: store = persistentCache } = {}) {
  const cache = createBackgroundCache({ base: store });
  const runtime = createRequestRuntime({ cache });
  const through = (responseType) => async (key, url, options) => {
    try {
      return await runtime.fetchResource({ key, url, responseType, fetchOptions: { mode: 'cors' }, ...options });
    } catch (error) {
      // The database may have been too slow before the request: without an answer, what it holds is worth the wait.
      if (options.signal?.aborted) throw error;
      const record = await cache.stored(key, options);
      if (!record || options.signal?.aborted) throw error;
      return { data: record.value, state: RUNTIME_STATE.STALE, meta: { error: error?.runtime?.error || error?.message || String(error), updated: new Date(record.storedAt).toISOString() } };
    }
  };
  fetchJson ||= through('json');
  fetchBlob ||= through('blob');
  const json = async (key, url, ttl, signal, timeout) => {
    const result = await fetchJson(key, url, { ttl, staleTtl: 30 * 86_400_000, timeout, retries: 0, signal });
    const body = result.data || {};
    return { data: body.data || null, proxyStatus: body.proxyStatus || 'unknown', proxyError: body.proxyError || null, state: result.state, meta: result.meta, url };
  };
  return Object.freeze({
    base,
    closestImage(sourceId, date, { signal, timeout = SUN_FIRST_TIMEOUT_MS } = {}) {
      return json(`sun:hv:closest:${sourceId}:${date}`, closestImageUrl(base, sourceId, date), 60_000, signal, timeout);
    },
    imageHeader(id, { signal, timeout = SUN_FIRST_TIMEOUT_MS } = {}) {
      return json(`sun:hv:header:${id}`, imageHeaderUrl(base, id), 30 * 86_400_000, signal, timeout);
    },
    /**
     * Stale-while-revalidate: the closest-image record already in the browser cache, without the network. An explicit
     * time accepts only its own record; "now" accepts the last image that was shown live (its age is displayed).
     */
    async cachedClosest(sourceId, date, { followNow = false } = {}) {
      const record = await cache.get(followNow ? `sun:hv:shown:${sourceId}` : `sun:hv:closest:${sourceId}:${date}`);
      if (!classifyCacheRecord(record, { staleTtl: CACHE_MS }).usable) return null;
      return (followNow ? record.value : record.value?.data) || null;
    },
    /** Remembers the image shown live for "now": its header and tiles are in the cache too. */
    rememberShown(sourceId, image) {
      return cache.set(`sun:hv:shown:${sourceId}`, image, { sourceTime: image.observedAt, responseType: 'json' });
    },
    async tile(id, x, y, scale, { signal } = {}) {
      const url = tileUrl(base, id, x, y, scale);
      const ask = () => fetchBlob(`sun:hv:tile:${id}:${scale}:${x}:${y}`, url,
        { ttl: 30 * 86_400_000, staleTtl: 30 * 86_400_000, timeout: 20_000, retries: 0, signal });
      // One more try at once; not after a refusal (4xx). LOT 96: the wait of a 429 is the page's, which shows the geometry and says so.
      const result = await ask().catch((error) => { const code = error?.cause?.status; if (signal?.aborted || (code >= 400 && code < 500)) throw error; return ask(); });
      return { blob: result.data, state: result.state, meta: result.meta, url };
    },
    /**
     * LOT 93: the frame of one step (30 min) of the time-lapse. In the browser cache: a small record per step (image id,
     * observation time, how long the choice holds) and the JPEG per image id, pruned together with that image.
     * @returns {Promise<{missing: boolean, imageId: string, observedAt: string, blob: Blob|null, state: string, cached: boolean}>}
     */
    async frame(sourceId, slot, width, { signal, timeout = SUN_RETRY_TIMEOUT_MS } = {}) {
      const key = `sun:hv:frame:${sourceId}:${slot}`;
      const jpegKey = (id) => `sun:hv:framejpg:${id}:${width}`;
      const result = async (value, read, state) => {
        const about = { missing: frameIsMissing(slot, value.observedAt), imageId: value.id, observedAt: value.observedAt, state, cached: true };
        if (about.missing) return { ...about, blob: null };
        const jpeg = await read(jpegKey(value.id));
        return jpeg?.value ? { ...about, blob: jpeg.value } : null;
      };
      const record = await cache.get(key);
      if (record?.value?.freshUntil > Date.now()) {
        const held = await result(record.value, (k) => cache.get(k), RUNTIME_STATE.LIVE);
        if (held) return held;
      }
      signal?.throwIfAborted();
      let answer;
      try {
        answer = await fetchFrame(frameUrl(base, sourceId, slot, width), { signal, timeout });
      } catch (error) {
        if (signal?.aborted || error?.status === 429) throw error; // asked again after the wait
        const old = await cache.stored(key, { staleTtl: CACHE_MS });
        const held = old && await result(old.value, (k) => cache.stored(k, { staleTtl: CACHE_MS }), RUNTIME_STATE.STALE);
        if (!held) throw error;
        return held;
      }
      const { blob, imageId, observedAt, stale, reuseMs } = answer;
      const missing = frameIsMissing(slot, observedAt);
      if (!stale) {
        if (!missing) cache.set(jpegKey(imageId), blob, { sourceTime: observedAt, responseType: 'blob' });
        cache.set(key, { id: imageId, observedAt, freshUntil: Date.now() + reuseMs }, { sourceTime: observedAt, responseType: 'json' });
      }
      return { missing, imageId, observedAt, blob: missing ? null : blob, state: stale ? RUNTIME_STATE.STALE : RUNTIME_STATE.LIVE, cached: false };
    },
    /** The picture is on screen (or will not come): the records that arrived may be written to the browser database. */
    storeInBackground() { cache.release(); },
    /** @param {() => void} listener called after records were written (the cache is pruned then) */
    onStored(listener) { cache.onStored(listener); },
    dispose() { runtime.abortAll('living-sun-disposed'); cache.dispose(); },
  });
}
