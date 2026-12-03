// LOT 60: the pure part of the Living Himalaya tour adapter (testable in Node).
/** The Sentinel-2 status of the caption, from the page's own satellite state (the page does not write it in the
 *  source-status store). The acquisition date when the image is on screen; never "LIVE". */
export function sentinelStatus(satellite) {
  const base = { phase: null, reason: null, updated: null };
  if (satellite?.shown) return { ...base, state: 'ready', value: `image of ${satellite.selection?.pass?.datetime?.slice(0, 10) ?? satellite.pass?.slice(0, 10) ?? 'unknown date'}` };
  if (satellite?.status === 'error') return { ...base, state: 'fallback', value: 'FALLBACK', reason: satellite.error || 'image unavailable' };
  return { ...base, state: 'declared', value: satellite?.status === 'no-clear' ? 'not shown (no clear pass)' : 'not shown (loading)' };
}
