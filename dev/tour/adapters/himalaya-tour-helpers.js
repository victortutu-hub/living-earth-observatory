// LOT 60: the pure part of the Living Himalaya tour adapter (testable in Node).
/** "2026-12-02 05:01 UTC" of an ISO datetime, or null. */
export function acquisitionText(iso) {
  const d = new Date(iso ?? NaN);
  return Number.isFinite(d.getTime()) ? `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)} UTC` : null;
}

/** The Sentinel-2 status of the caption, from the page's own satellite state (the page does not write it in the
 *  source-status store). The acquisition date when the image is on screen; never "LIVE". */
export function sentinelStatus(satellite, res = null) {
  const base = { phase: null, reason: null, updated: null };
  if (satellite?.shown) return { ...base, state: 'ready', value: `acquired ${acquisitionText(satellite.selection?.pass?.datetime ?? satellite.pass) ?? 'at an unknown date'}${res ? ` · ${res} m bands` : ''}` };
  if (satellite?.status === 'error') return { ...base, state: 'fallback', value: 'FALLBACK', reason: satellite.error || 'image unavailable' };
  return { ...base, state: 'declared', value: satellite?.status === 'no-clear' ? 'not shown (no clear pass)' : 'not shown (loading)' };
}

/** LOT 71: selectionCacheKey of src/himalaya/sentinel-scene.js, not imported: this file is in the graph of every observatory page
 *  (npm run check:origins); tests/tour-lot71.test.js keeps the two equal. */
export const selectionKey = (peakId, asOf) => `lumi-himalaya:s2-selection:${peakId}:${asOf.toISOString().slice(0, 10)}`;

/** LOT 71: the status of the routes and camps in the caption. */
export const ROUTES_NOTE = 'reference list · approximate · typical spring-season positions · not occupied at recording';
export function routesStatus(shown, error = null) {
  const base = { phase: null, reason: null, updated: null };
  if (shown) return { ...base, state: 'ready', value: ROUTES_NOTE };
  return error ? { ...base, state: 'fallback', value: 'FALLBACK', reason: 'routes file not loaded' } : { ...base, state: 'declared', value: 'not shown' };
}

/** Is the summit image of the beat on screen? { done, ok, error }: 20 m level shown (or 40 m kept after a failed upgrade).
 *  An error or no clear pass ends the wait - never the grey terrain as a substitute. */
export function observedImageState(satellite, upgradeFailed = false) {
  if (satellite?.status === 'error') return { done: true, ok: false, error: `Sentinel-2 image unavailable (${satellite.error || 'error'})` };
  if (satellite?.status === 'no-clear') return { done: true, ok: false, error: 'no clear Sentinel-2 pass in the last 30 days' };
  const ok = Boolean(satellite?.shown) && (satellite.level === 1 || upgradeFailed);
  return { done: ok, ok, error: null };
}
