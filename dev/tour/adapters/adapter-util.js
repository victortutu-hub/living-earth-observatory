// LOT 58: waiting helpers of the tour adapters (the perf harness keeps its own inside createScenarioHarness).
import { nextFrame } from '../../../src/core/perf/perf-harness.js';

// The perf runs' readiness limit (src/core/perf/perf-harness.js READY_TIMEOUT_MS, not exported).
export const READY_TIMEOUT_MS = 60000;

export function abortError(signal) {
  return signal?.reason instanceof Error ? signal.reason : new DOMException(String(signal?.reason || 'aborted'), 'AbortError');
}

/** Polls `condition` once per frame; true when it held, false at the timeout; rejects when `signal` aborts. */
export async function waitUntil(condition, timeoutMs = READY_TIMEOUT_MS, signal = null) {
  const start = performance.now();
  for (;;) {
    if (signal?.aborted) throw abortError(signal);
    if (condition()) return true;
    if (performance.now() - start >= timeoutMs) return false;
    await nextFrame();
  }
}

export async function settle(frames = 10, signal = null) {
  for (let i = 0; i < frames; i++) {
    if (signal?.aborted) throw abortError(signal);
    await nextFrame();
  }
}
