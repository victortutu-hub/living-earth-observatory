// COS-02: the cinematic opening, pure (no DOM, no three.js): where the camera is, where it looks and what is shown at every
// moment. Real stars at their measured places; only the path of the camera is staged (interpretive).
//   a) in the Sun, a wide field: the sky looks flat, as from the Earth;
//   b) the camera rises and slides sideways: the near stars run, the far ones hardly move (parallax);
//   c) the Sun stays behind and becomes a point among the others;
//   d) the rings of 10, 25, 50 and 100 pc appear one after the other.
// ~10 s the first time in the session, then ~2 s (the end of the same path); with reduced motion none. Whatever ends it
// (time, Skip, Esc, the guard) ends on the same final view.
import { FOV_DEG, cameraPosition, direction } from './cosmos-camera.js';

export const OPENING = Object.freeze({ fullMs: 10000, shortMs: 2000, shortFrom: 0.8, guardMs: 1500, maxStepMs: 100, wideFovDeg: 75 });
export const PARALLAX_TEXT = 'parallax: how Gaia measures distance';
const SESSION_KEY = 'cosmos-opening-seen';

/** 'none' with reduced motion, 'full' the first time in the session (and marks it), 'short' after. */
export function openingMode({ storage = null, reducedMotion = false } = {}) {
  if (reducedMotion) return 'none';
  try {
    if (storage.getItem(SESSION_KEY)) return 'short';
    storage.setItem(SESSION_KEY, '1');
  } catch (_) { /* a storage that refuses: the full opening, unmarked */ }
  return 'full';
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * t * (t * (6 * t - 15) + 10); };
const mix = (a, b, t) => a + (b - a) * t;
const unit = (v) => { const n = Math.hypot(...v); return v.map((c) => c / n); };
const GROWTH = 7.5; // the distance from the Sun grows exponentially: the first parsecs take as long as the last hundred
const RING_STARTS_S = [6.6, 7.3, 8.0, 8.7];

/**
 * The opening at u = 0..1, for a final view (cosmos-camera.js).
 * @returns {{ position: number[], forward: number[], fovDeg: number, settle: number, sun: number, rings: number[], text: number }}
 *   settle: 0 a centred picture .. 1 the framing of the final view; sun, rings, text: how much of each is shown
 */
export function openingState(u, final) {
  const seconds = clamp01(u) * (OPENING.fullMs / 1000);
  const end = direction(final.az, final.el);
  if (u >= 1) return { position: cameraPosition(final), forward: end.map((v) => -v), fovDeg: FOV_DEG, settle: 1, sun: 1, rings: [1, 1, 1, 1], text: 0 };
  const s = smooth(1.8, 9.4, seconds);
  const r = final.distance * (Math.expm1(GROWTH * s) / Math.expm1(GROWTH));
  const turn = smooth(0.15, 0.9, s); // the Sun comes into the picture at about 5.5 s
  const sideways = (250 * Math.PI) / 180; // to the right of the first look, so that the whole sky slides
  const way = direction(mix(sideways, final.az, turn), mix(0.5, final.el, turn));
  const look = smooth(0.1, 0.72, s);
  const first = direction((-18 * Math.PI) / 180, 0.03); // the Milky Way ahead, Alpha Centauri (1.3 pc) in the field
  return {
    position: way.map((v, k) => v * r + final.target[k] * s),
    forward: unit(first.map((v, k) => mix(v, -end[k], look))),
    fovDeg: mix(OPENING.wideFovDeg, FOV_DEG, s), settle: s,
    sun: smooth(0.05, 0.6, r),
    rings: RING_STARTS_S.map((t) => smooth(t, t + 0.8, seconds)),
    text: smooth(2.6, 3.1, seconds) * (1 - smooth(5.3, 5.8, seconds)),
  };
}

/**
 * Plays it. begin() starts the guard: without a first picture in 1.5 s the final view comes at once. frame(now) gives the
 * progress for the picture to draw, drawn() says that it was drawn. onEnd(reason) is called once:
 * 'finished' | 'skip' | 'guard' | 'none'.
 */
export function createOpening({ mode, onEnd = () => {}, setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (id) => clearTimeout(id) }) {
  const durationMs = mode === 'full' ? OPENING.fullMs : mode === 'short' ? OPENING.shortMs : 0;
  const from = mode === 'full' ? 0 : mode === 'short' ? OPENING.shortFrom : 1;
  let elapsed = 0; let last = null; let guard = null; let ended = null;
  const end = (reason) => {
    if (ended) return;
    ended = reason;
    if (guard !== null) { clearTimer(guard); guard = null; }
    onEnd(reason);
  };
  return {
    mode, durationMs,
    get done() { return ended !== null; },
    get reason() { return ended; },
    get progress() { return ended ? 1 : from + (1 - from) * clamp01(elapsed / durationMs); },
    begin() { if (ended) return; if (!durationMs) end('none'); else guard = setTimer(() => { guard = null; end('guard'); }, OPENING.guardMs); },
    frame(now) {
      if (ended) return 1;
      if (last !== null) elapsed += Math.min(OPENING.maxStepMs, Math.max(0, now - last)); // a stall slows it, never cuts it
      last = now;
      if (elapsed >= durationMs) end('finished');
      return this.progress;
    },
    drawn() { if (guard !== null) { clearTimer(guard); guard = null; } },
    skip() { end('skip'); },
  };
}
