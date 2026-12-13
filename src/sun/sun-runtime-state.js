// LOT 85 (SUN-01): runtime state of Living Sun from its own signals (pure functions, no DOM), the pattern of Living
// Protein (LOT 49) and Living Himalaya (LOT 21). Written through the module context (context.setRuntime) by
// sun-app.js; inside the Atlas the adapter mirrors it to the host page (child-runtime-mirror.js).
// LOT 87 (SUN-03): the observational core is the SDO imagery (through the proxy branch /helioviewer).
//   LIVE     - the displayed instrument's image, header and visible tiles loaded fresh (proxy live / cache-fresh and
//              request runtime LIVE): phase ready, reason observed-imagery.
//   STALE    - something on screen came from a stale cache (proxy stale-cache, or the request runtime's
//              stale-if-error): phase ready, reason imagery-stale-cache.
//   FALLBACK - some visible tiles failed (phase ready, imagery-incomplete: never LIVE with holes); imagery loading (phase loading, imagery-loading); no proxy / no network / refused (phase ready,
//              geometry-only; imagery-unavailable: the page goes back to the computed geometry and says so); before
//              any imagery request (geometry-only; imagery-pending, the LOT 85 state); the Astronomy Engine loading
//              (geometry-loading) or missing (astronomy-engine-unavailable).
//   OFFLINE  - only the module lifecycle (module-context.js: stop, destroy, failed start).
import { RUNTIME_PHASE, RUNTIME_STATE } from '../core/runtime/runtime-states.js';

export const SUN_RUNTIME_REASONS = Object.freeze({
  loading: 'geometry-loading',
  geometry: 'geometry-only',
  imagery: 'imagery-pending',
  astronomy: 'astronomy-engine-unavailable',
  imageryLoading: 'imagery-loading',
  observed: 'observed-imagery',
  stale: 'imagery-stale-cache',
  unavailable: 'imagery-unavailable',
  delayed: 'imagery-delayed',
  incomplete: 'imagery-incomplete',
});

/**
 * @param {{ astronomy?: 'loading'|'loaded'|'unavailable', imagery?: 'pending'|'loading'|'live'|'stale'|'partial'|'unavailable'|'delayed' }} s
 * @returns {{ state: string, phase: string, reasons: string[], reason: string }}
 */
export function sunRuntimeState(s = {}) {
  const R = SUN_RUNTIME_REASONS;
  if (s.imagery === 'live') return finish(RUNTIME_STATE.LIVE, RUNTIME_PHASE.READY, [R.observed]);
  if (s.imagery === 'stale') return finish(RUNTIME_STATE.STALE, RUNTIME_PHASE.READY, [R.stale]);
  if (s.imagery === 'partial') return finish(RUNTIME_STATE.FALLBACK, RUNTIME_PHASE.READY, [R.incomplete]);
  if (s.imagery === 'unavailable') {
    return finish(RUNTIME_STATE.FALLBACK, RUNTIME_PHASE.READY, s.astronomy === 'unavailable' ? [R.astronomy, R.unavailable] : [R.geometry, R.unavailable]);
  }
  // LOT 88: no answer within the first timeout; the geometry is the view, the requests go on in the background.
  if (s.imagery === 'delayed') {
    return finish(RUNTIME_STATE.FALLBACK, RUNTIME_PHASE.READY, s.astronomy === 'unavailable' ? [R.astronomy, R.delayed] : [R.geometry, R.delayed]);
  }
  if (s.imagery === 'loading') return finish(RUNTIME_STATE.FALLBACK, RUNTIME_PHASE.LOADING, [R.imageryLoading]);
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
