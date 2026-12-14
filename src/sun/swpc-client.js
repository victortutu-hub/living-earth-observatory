// LOT 90 (SUN-04): NOAA SWPC for Living Sun, straight from the browser (services.swpc.noaa.gov answers every origin,
// ACAO *). Requests go through a request runtime of the shared kind (timeout, abort, dedupe, stale-if-error), over a
// cache that keeps the compact records instead of the raw products (an X-ray file is up to 4.6 MB).
// Fallback transport (LOT 91): the same paths under the observatory proxy (/nasaproxy/swpc/...), asked only when the
// direct request failed (CORS, network, 8 s without an answer). The proxy wraps the unchanged SWPC document in its usual
// envelope; a copy it marks stale-cache is shown as stale, with its own time, and is not kept as a fresh record.
import { persistentCache, classifyCacheRecord } from '../core/runtime/persistent-cache.js';
import { createRequestRuntime } from '../core/runtime/request-runtime.js';
import { RUNTIME_STATE } from '../core/runtime/runtime-states.js';
import { compactFlareRegions, compactRegions } from './active-regions.js';
import { compactFlares, compactKp, compactScales, compactSpacecraft, compactWind, compactXray } from './space-weather.js';

export const SWPC_ORIGIN = 'https://services.swpc.noaa.gov';
export const SWPC_PROXY_ENABLED = true;
export const SWPC_TIMEOUT_MS = 8_000;
export const SWPC_CACHE_PREFIX = 'sun:swpc:';
export const SWPC_CACHE_MAX_BYTES = 2 * 1024 * 1024;
const MIN = 60_000;
const CACHE_WAIT_MS = 400;
const STALE_MS = 7 * 86_400_000;

// directOnly (LOT 95): the proxy does not know these two products yet (its list of files is fixed), so it is not asked.
// ttl: how long an answer counts as fresh; the panel asks again on that rhythm (space-weather-panel.js).
export const SWPC_SERIES = Object.freeze({
  scales: { path: 'products/noaa-scales.json', ttl: 5 * MIN, compact: compactScales },
  kp: { path: 'products/noaa-planetary-k-index-forecast.json', ttl: 10 * MIN, compact: compactKp },
  wind: { path: 'products/geospace/propagated-solar-wind-1-hour.json', ttl: 2 * MIN, compact: compactWind },
  flares: { path: 'json/goes/primary/xray-flares-7-day.json', ttl: 5 * MIN, compact: compactFlares },
  xray6h: { path: 'json/goes/primary/xrays-6-hour.json', ttl: 5 * MIN, compact: compactXray },
  xray1d: { path: 'json/goes/primary/xrays-1-day.json', ttl: 5 * 60 * MIN, compact: compactXray }, // then 6-hour files on top
  spacecraft: { path: 'json/rtsw/rtsw_wind_1m.json', ttl: 6 * 60 * MIN, compact: compactSpacecraft },
  regions: { path: 'json/solar_regions.json', ttl: 30 * MIN, compact: compactRegions, directOnly: true }, // about 30 days of reports
  flareRegions: { path: 'json/edited_events.json', ttl: 15 * MIN, compact: compactFlareRegions, directOnly: true },
  // Only for a past scene.
  xray3d: { path: 'json/goes/primary/xrays-3-day.json', ttl: 30 * MIN, compact: compactXray },
  xray7d: { path: 'json/goes/primary/xrays-7-day.json', ttl: 30 * MIN, compact: compactXray },
  wind7d: { path: 'products/geospace/propagated-solar-wind.json', ttl: 30 * MIN, compact: compactWind },
});

export const swpcDirectUrl = (path) => `${SWPC_ORIGIN}/${path}`;
const isEnvelope = (data) => data?.proxySource === 'swpc';
export const swpcProxyUrl = (proxyBase, path) => `${proxyBase}/swpc/${path}`;

/** Keys to remove so that the rest fits (oldest first; pure). */
export function swpcCacheVictims(records, maxBytes = SWPC_CACHE_MAX_BYTES) {
  let total = records.reduce((sum, r) => sum + r.sizeBytes, 0);
  const victims = [];
  for (const r of [...records].sort((a, b) => a.storedAt - b.storedAt)) {
    if (total <= maxBytes) break;
    victims.push(r.key);
    total -= r.sizeBytes;
  }
  return victims;
}

export function createSwpcClient({ cache = persistentCache, proxyBase = null, proxyEnabled = SWPC_PROXY_ENABLED, maxBytes = SWPC_CACHE_MAX_BYTES } = {}) {
  const compacted = new WeakMap(); // raw answer -> its compact record
  const seriesOf = (key) => SWPC_SERIES[key.slice(SWPC_CACHE_PREFIX.length)];
  const runtime = createRequestRuntime({
    cache: {
      // The browser database can be busy for seconds storing image tiles: these small requests do not wait for it.
      get: (key) => {
        let timer = 0;
        const late = new Promise((resolve) => { timer = setTimeout(resolve, CACHE_WAIT_MS, null); });
        return Promise.race([cache.get(key), late]).finally(() => clearTimeout(timer));
      },
      touch: (key) => cache.touch(key),
      async set(key, raw, meta) {
        const value = seriesOf(key).compact(isEnvelope(raw) ? raw.data : raw); // throws on an unexpected format: the request failed
        compacted.set(raw, value);
        if (isEnvelope(raw) && raw.proxyStatus === 'stale-cache') return { key, value, storedAt: Date.parse(raw.proxyFetchedAt), ...meta };
        void cache.set(key, value, meta).then(prune, (error) => console.warn('[Living Sun] Space-weather cache write failed.', error));
        return { key, value, storedAt: Date.now(), ...meta };
      },
    },
  });
  async function prune() {
    try {
      for (const key of swpcCacheVictims(await cache.listPrefix(SWPC_CACHE_PREFIX), maxBytes)) await cache.remove(key);
    } catch (error) {
      console.warn('[Living Sun] Space-weather cache pruning failed.', error);
    }
  }
  const transports = [{ via: 'direct', url: swpcDirectUrl }];
  if (proxyEnabled && proxyBase) transports.push({ via: 'proxy', url: (path) => swpcProxyUrl(proxyBase, path) });

  return Object.freeze({
    transports: Object.freeze(transports.map((t) => t.via)),
    /** @returns {Promise<{data: object, state: string, error: string|null, fetchedAt: number, via: string}>} LIVE or STALE; throws without any */
    async fetch(series, { signal, force = false } = {}) {
      const { path, ttl, directOnly } = SWPC_SERIES[series];
      let stale = null;
      let failure = null;
      for (const { via, url } of transports) {
        if (directOnly && via === 'proxy') continue;
        try {
          const result = await runtime.fetchResource({
            key: `${SWPC_CACHE_PREFIX}${series}`, url: url(path), ttl, staleTtl: STALE_MS, timeout: SWPC_TIMEOUT_MS, retries: 0, signal,
            forceRefresh: force, fetchOptions: { mode: 'cors', credentials: 'omit', priority: 'low' },
          });
          const oldCopy = isEnvelope(result.data) && result.data.proxyStatus === 'stale-cache';
          const answer = {
            data: compacted.get(result.data) || result.data, state: oldCopy ? RUNTIME_STATE.STALE : result.state,
            error: oldCopy ? result.data.proxyError || 'stale copy from the proxy' : result.meta.error,
            fetchedAt: Date.parse(result.meta.updated), via,
          };
          if (answer.state === RUNTIME_STATE.LIVE) return answer;
          if (!stale || answer.fetchedAt > stale.fetchedAt) stale = answer;
        } catch (error) {
          if (signal?.aborted) throw error;
          failure = error;
        }
      }
      if (stale) return stale;
      throw failure;
    },
    /** What the browser still has, without the network (shown as stale while the request runs). */
    async cached(series) {
      const record = await cache.get(`${SWPC_CACHE_PREFIX}${series}`);
      if (!classifyCacheRecord(record, { staleTtl: STALE_MS }).usable) return null;
      return { data: record.value, state: RUNTIME_STATE.STALE, error: null, fetchedAt: record.storedAt, via: 'cache' };
    },
    dispose() { runtime.abortAll('living-sun-disposed'); },
  });
}
