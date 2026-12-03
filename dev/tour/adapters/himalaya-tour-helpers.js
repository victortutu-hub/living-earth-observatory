// LOT 60: the pure part of the Living Himalaya tour adapter (testable in Node).
/** The Sentinel-2 status of the caption, from the page's own satellite state (the page does not write it in the
 *  source-status store). The acquisition date when the image is on screen; never "LIVE". */
export function sentinelStatus(satellite) {
  const base = { phase: null, reason: null, updated: null };
  if (satellite?.shown) return { ...base, state: 'ready', value: `image of ${satellite.selection?.pass?.datetime?.slice(0, 10) ?? satellite.pass?.slice(0, 10) ?? 'unknown date'}` };
  if (satellite?.status === 'error') return { ...base, state: 'fallback', value: 'FALLBACK', reason: satellite.error || 'image unavailable' };
  return { ...base, state: 'declared', value: satellite?.status === 'no-clear' ? 'not shown (no clear pass)' : 'not shown (loading)' };
}

// LOT 61: the sunrise time-lapse. 5 minutes of scene time per second of score; the sunrise falls 5 s into the beat (37 s).
export const SUNRISE_LAPSE = Object.freeze({ atSec: 5, minutesPerSec: 5, beatSec: 8 });
const iso = (ms) => new Date(ms).toISOString();

/** Scene instant (ms) at `t` seconds of the beat, held at both ends of the beat. */
export function lapseMs(sunriseIso, t, lapse = SUNRISE_LAPSE) {
  const clamped = Math.min(lapse.beatSec, Math.max(0, t));
  return Date.parse(sunriseIso) + (clamped - lapse.atSec) * lapse.minutesPerSec * 60000;
}

export function lapseSpan(sunriseIso, lapse = SUNRISE_LAPSE) {
  return { iso: sunriseIso, from: iso(lapseMs(sunriseIso, 0, lapse)), to: iso(lapseMs(sunriseIso, lapse.beatSec, lapse)) };
}
