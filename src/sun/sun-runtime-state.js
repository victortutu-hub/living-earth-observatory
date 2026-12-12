// LOT 85 (SUN-01): runtime state of Living Sun from its own signals (pure functions, no DOM), the pattern of Living
// Protein (LOT 49) and Living Himalaya (LOT 21). Written through the module context (context.setRuntime) by
// sun-app.js; inside the Atlas the adapter mirrors it to the host page (child-runtime-mirror.js).
// Geometry only: the observational core (SDO imagery) is not there yet, so this module never claims LIVE.
//   LOADING  - the Astronomy Engine module is loading: FALLBACK, phase loading, reason geometry-loading.
//   FALLBACK - the disc geometry is drawn and the imagery is pending: phase ready, reasons geometry-only and
//              imagery-pending (SUN-02/03). The Astronomy Engine missing: phase ready, reason astronomy-engine-unavailable
//              (no geometry, the page says so).
//   OFFLINE  - only the module lifecycle (module-context.js: stop, destroy, failed start).
//   LIVE / STALE - not used in SUN-01.
import { RUNTIME_PHASE, RUNTIME_STATE } from '../core/runtime/runtime-states.js';

export const SUN_RUNTIME_REASONS = Object.freeze({
  loading: 'geometry-loading',
  geometry: 'geometry-only',
  imagery: 'imagery-pending',
  astronomy: 'astronomy-engine-unavailable',
});

/**
 * @param {{ astronomy?: 'loading'|'loaded'|'unavailable' }} s
 * @returns {{ state: string, phase: string, reasons: string[], reason: string }}
 */
export function sunRuntimeState(s = {}) {
  const R = SUN_RUNTIME_REASONS;
  if (s.astronomy === 'unavailable') return finish(RUNTIME_STATE.FALLBACK, RUNTIME_PHASE.READY, [R.astronomy, R.imagery]);
  if (s.astronomy !== 'loaded') return finish(RUNTIME_STATE.FALLBACK, RUNTIME_PHASE.LOADING, [R.loading]);
  return finish(RUNTIME_STATE.FALLBACK, RUNTIME_PHASE.READY, [R.geometry, R.imagery]);
}

function finish(state, phase, reasons) {
  return { state, phase, reasons, reason: reasons.join('; ') };
}

/**
 * The page's publisher: writes through `setRuntime` only when the derived state changes; nothing before start(),
 * nothing after stop() (DESTROYED_IS_TERMINAL is also enforced by the module context).
 * @param {(state: string, meta: object) => void} [setRuntime]
 */
export function createSunRuntimePublisher(setRuntime) {
  let signals = { astronomy: 'loading' };
  let key = null;
  let started = false;
  let stopped = false;
  function publish(force = false) {
    if (stopped || !started) return null;
    const next = sunRuntimeState(signals);
    const nextKey = [next.state, next.phase, next.reason].join('|');
    if (!force && nextKey === key) return null;
    key = nextKey;
    setRuntime?.(next.state, { phase: next.phase, reason: next.reason });
    return next;
  }
  return Object.freeze({
    update(patch = {}) { signals = { ...signals, ...patch }; return publish(); },
    start() { started = true; return publish(true); },
    stop() { stopped = true; },
    get state() { return sunRuntimeState(signals); },
  });
}
