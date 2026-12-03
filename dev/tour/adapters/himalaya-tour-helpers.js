// LOT 60: the pure part of the Living Himalaya tour adapter (testable in Node).
/** "2026-12-02 05:01 UTC" of an ISO datetime, or null. */
export function acquisitionText(iso) {
  const d = new Date(iso ?? NaN);
  return Number.isFinite(d.getTime()) ? `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)} UTC` : null;
}

/** The Sentinel-2 status of the caption, from the page's own satellite state (the page does not write it in the
 *  source-status store). The acquisition date when the image is on screen; never "LIVE". */
export function sentinelStatus(satellite) {
  const base = { phase: null, reason: null, updated: null };
  if (satellite?.shown) return { ...base, state: 'ready', value: `acquired ${acquisitionText(satellite.selection?.pass?.datetime ?? satellite.pass) ?? 'at an unknown date'}` };
  if (satellite?.status === 'error') return { ...base, state: 'fallback', value: 'FALLBACK', reason: satellite.error || 'image unavailable' };
  return { ...base, state: 'declared', value: satellite?.status === 'no-clear' ? 'not shown (no clear pass)' : 'not shown (loading)' };
}

// LOT 62: the approach of the everest-observed beat, on the score clock (cue). In the Western Cwm, inside the 20 x 20 km
// image patch, below the skyline (only the image on GLO-30 and the sky in the frame). The speed is largest at 5 s of the
// beat (37 s of the score, the climax) and never zero; the path ends after the crossfade out of the beat (8 + 1.6 s).
export const EVEREST_APPROACH = Object.freeze({
  from: Object.freeze({ target: [582.3, 6.65, 376.15], camera: [575.75, 7.13, 376.15] }),
  to: Object.freeze({ target: [582.3, 6.8, 375.9], camera: [576.4, 7.2, 376.2] }),
  peakSec: 5, spanSec: 10,
});

/** Fraction of the path at `t` seconds of the beat (0..1, held at both ends). */
export function approachFraction(t, { peakSec, spanSec } = EVEREST_APPROACH) {
  const c = Math.min(spanSec, Math.max(0, t));
  const w = (2 * Math.PI) / spanSec;
  const s = (x) => x + (0.8 / w) * Math.sin(w * (x - peakSec));
  return (s(c) - s(0)) / (s(spanSec) - s(0));
}

export function approachView(t, path = EVEREST_APPROACH) {
  const k = approachFraction(t, path);
  const mix = (a, b) => a.map((v, i) => v + (b[i] - v) * k);
  return { target: mix(path.from.target, path.to.target), camera: mix(path.from.camera, path.to.camera) };
}

/** Is the summit image of the beat on screen? { done, ok, error }: 20 m level shown (or 40 m kept after a failed upgrade).
 *  An error or no clear pass ends the wait - never the grey terrain as a substitute. */
export function observedImageState(satellite, upgradeFailed = false) {
  if (satellite?.status === 'error') return { done: true, ok: false, error: `Sentinel-2 image unavailable (${satellite.error || 'error'})` };
  if (satellite?.status === 'no-clear') return { done: true, ok: false, error: 'no clear Sentinel-2 pass in the last 30 days' };
  const ok = Boolean(satellite?.shown) && (satellite.level === 1 || upgradeFailed);
  return { done: ok, ok, error: null };
}
