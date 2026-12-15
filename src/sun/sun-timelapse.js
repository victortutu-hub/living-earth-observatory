// LOT 93 (SUN-05): the time-lapse of Living Sun without its DOM: which steps, which requests, which frame is shown.
// Every frame is one SDO image as delivered (proxy branch /helioviewer/frame): nothing is drawn between two images and a
// step without an image stays empty. Frames are asked for only after the user opens the time-lapse, newest first, a few at
// a time. A refusal for rate (429) stops the whole queue for the time the proxy asks; after SUN_LAPSE_MAX_PAUSES pauses
// without one new frame the loader stops and says so (no endless loop). Failures in a row are treated alike, with two
// short waits (Helioviewer drops connections now and then). DESTROYED_IS_TERMINAL: after dispose() the
// requests are aborted, no timer is left and every decoded picture is closed.
import { RUNTIME_STATE } from '../core/runtime/runtime-states.js';

export const SUN_LAPSE_PLANS = Object.freeze({
  wide: Object.freeze({ stepMs: 30 * 60_000, count: 48, width: 1024, concurrency: 4 }),
  narrow: Object.freeze({ stepMs: 60 * 60_000, count: 24, width: 512, concurrency: 3 }),
});
export const SUN_LAPSE_SPEEDS = Object.freeze([2, 4, 8]); // frames per second
export const SUN_LAPSE_START_READY = 8; // playback may start with this many frames
export const SUN_LAPSE_MAX_PAUSES = 6;
export const SUN_LAPSE_MAX_WAIT_MS = 120_000; // a longer wait is told to the user instead of being waited for
export const SUN_LAPSE_DECODED = 12; // decoded pictures kept (1024 px: 4 MB each; all 48 would be 200 MB)
const DEFAULT_WAIT_MS = 15_000;
const FAILURES_IN_A_ROW = 4;
const MAX_ATTEMPTS = 3; // per frame
export const SUN_LAPSE_FAILURE_WAITS_MS = Object.freeze([5_000, 15_000]); // then the loader stops

/** The steps (ISO, ascending) of the last 24 h up to the scene time, on the proxy's half-hour steps. */
export function lapseSlots(sceneMs, plan, now = Date.now()) {
  const half = 30 * 60_000;
  const end = Math.min(sceneMs, now);
  const last = end - (end % half);
  return Array.from({ length: plan.count }, (_, i) => `${new Date(last - (plan.count - 1 - i) * plan.stepMs).toISOString().slice(0, 16)}Z`);
}

/**
 * Loads the frames of a sequence.
 * @param {{ slots: string[], plan: object, load: (slot: string, options: {signal: AbortSignal}) => Promise<object>,
 *   onChange?: () => void }} p  load: client.frame bound to the instrument ({ missing, imageId, observedAt, blob, state })
 * steps[i]: { slot, status: 'waiting'|'loading'|'ready'|'missing'|'failed', frame, error }
 * phase: 'loading' | 'paused' (429 or failures, until resumeAt) | 'done' | 'limited' | 'unavailable' | 'disposed'
 */
export function createLapseLoader({ slots, plan, load, onChange = () => {} }) {
  const steps = slots.map((slot) => ({ slot, status: 'waiting', frame: null, error: null, attempts: 0 }));
  const controller = new AbortController();
  let queue = slots.map((_, i) => i).reverse(); // newest first
  let phase = 'loading';
  let active = 0;
  let pauses = 0;
  let failures = 0; // in a row
  let failureWaits = 0;
  let waitReason = null; // 'rate' | 'failures'
  let timer = 0;
  let resumeAt = null;
  let lastError = null;

  const count = (status) => steps.filter((step) => step.status === status).length;
  function pump() {
    while (phase === 'loading' && active < plan.concurrency && queue.length) run(queue.shift());
    if (phase === 'loading' && !active && !queue.length) phase = count('ready') ? 'done' : 'unavailable';
  }
  function stop(next) { phase = next; clearTimeout(timer); timer = 0; resumeAt = null; }
  function pause(retryAfterMs) {
    if (phase !== 'loading') return; // the requests already on their way are refused together: one pause
    const ms = Math.max(1000, retryAfterMs ?? DEFAULT_WAIT_MS);
    pauses += 1;
    resumeAt = Date.now() + ms;
    if (ms > SUN_LAPSE_MAX_WAIT_MS || pauses > SUN_LAPSE_MAX_PAUSES) { const at = resumeAt; stop('limited'); resumeAt = at; return; }
    hold(ms, 'rate');
  }
  function hold(ms, reason) {
    phase = 'paused'; waitReason = reason; resumeAt = Date.now() + ms;
    timer = setTimeout(() => { timer = 0; resumeAt = null; phase = 'loading'; pump(); onChange(); }, ms);
  }
  function failed(error) {
    failures += 1;
    if (phase !== 'loading') return;
    if (error?.status && error.status < 500) { if (failures >= FAILURES_IN_A_ROW) stop('unavailable'); return; } // refused: asking again would not help
    if (failures < FAILURES_IN_A_ROW) return;
    if (failureWaits >= SUN_LAPSE_FAILURE_WAITS_MS.length) { stop('unavailable'); return; }
    failures = 0;
    hold(SUN_LAPSE_FAILURE_WAITS_MS[failureWaits], 'failures');
    failureWaits += 1;
  }
  async function run(index) {
    const step = steps[index];
    step.status = 'loading';
    active += 1;
    try {
      const frame = await load(step.slot, { signal: controller.signal });
      if (phase === 'disposed') return;
      // One image belongs to one step only: a second step with the same image has none of its own.
      const repeated = !frame.missing && steps.some((other) => other !== step && other.status === 'ready' && other.frame.imageId === frame.imageId);
      step.status = frame.missing || repeated ? 'missing' : 'ready';
      step.frame = frame;
      step.error = null;
      pauses = 0; failures = 0; failureWaits = 0;
    } catch (error) {
      if (phase === 'disposed') return;
      step.error = error?.message || String(error);
      if (error?.status === 429) {
        step.status = 'waiting';
        queue = [index, ...queue].sort((a, b) => b - a);
        pause(error.retryAfterMs);
      } else {
        lastError = step.error;
        step.attempts += 1;
        if (step.attempts < MAX_ATTEMPTS && (!error?.status || error.status >= 500)) { step.status = 'waiting'; queue.push(index); } // again, at the end
        else step.status = 'failed';
        failed(error);
      }
    } finally {
      active -= 1;
      if (phase !== 'disposed') { pump(); onChange(); }
    }
  }
  return Object.freeze({
    steps,
    start() { pump(); onChange(); },
    /** After 'limited' / 'unavailable' / failed steps: what is not there is asked for again, by the user only. */
    retry() {
      if (phase !== 'limited' && phase !== 'unavailable' && phase !== 'done') return;
      steps.forEach((step) => { if (step.status === 'failed') step.status = 'waiting'; step.attempts = 0; });
      queue = steps.map((_, i) => i).filter((i) => steps[i].status === 'waiting').reverse();
      pauses = 0; failures = 0; failureWaits = 0; resumeAt = null; phase = 'loading';
      pump(); onChange();
    },
    summary() {
      return {
        phase, total: steps.length, ready: count('ready'), missing: count('missing'), failed: count('failed'), resumeAt, waitReason, error: lastError,
        stale: steps.filter((step) => step.status === 'ready' && step.frame.state === RUNTIME_STATE.STALE).length,
        bytes: steps.reduce((sum, step) => sum + (step.status === 'ready' ? step.frame.blob.size + (step.frame.aia?.blob?.size || 0) : 0), 0), // LOT 98: + its AIA frame
      };
    },
    dispose() { stop('disposed'); queue = []; controller.abort(); },
  });
}

/** The nearest step with an image from `from` on (dir 1 / -1), itself included; -1 without one. */
export function readyStep(steps, from, dir) {
  for (let i = from; i >= 0 && i < steps.length; i += dir) if (steps[i].status === 'ready') return i;
  return -1;
}

/** The step shown for a cursor position: itself, else the next one in direction `dir`, else (dir 0) the nearest in time. */
export function cursorStep(steps, asked, dir = 0) {
  const after = readyStep(steps, asked, 1);
  const before = readyStep(steps, asked, -1);
  if (after < 0 || before < 0) return Math.max(after, before);
  if (dir) return dir > 0 ? after : before;
  return after - asked <= asked - before ? after : before;
}

/**
 * Shows the loaded frames one by one. `index` is the frame on screen (its picture is decoded), -1 before the first one.
 * Only frames with an image are shown; the empty steps are passed over and stay marked on the time cursor.
 * @param {{ steps: object[], decode?: (blob: Blob) => Promise<object>, onShow: () => void, raf?: Function, caf?: Function }} p
 */
export function createLapsePlayer({ steps, onShow, decode = (blob) => createImageBitmap(blob), raf = (f) => requestAnimationFrame(f), caf = (id) => cancelAnimationFrame(id) }) {
  const decoded = new Map(); // step index -> { bitmap, promise }, least recently used first
  let index = -1;
  let wanted = -1; // the last frame asked for: an older decode finishing later does not replace it
  let playing = false;
  let fps = 4;
  let loop = true;
  let handle = 0;
  let due = 0;
  let rewind = false; // play was pressed on the last frame, without the loop
  let disposed = false;

  function picture(i) {
    let entry = decoded.get(i);
    if (entry) { decoded.delete(i); decoded.set(i, entry); return entry; }
    entry = { bitmap: null, failed: false, promise: null };
    decoded.set(i, entry);
    entry.promise = decode(steps[i].frame.blob, steps[i].frame).then((bitmap) => { // LOT 98: the frame too (its AIA picture)
      if (disposed || decoded.get(i) !== entry) { bitmap.close?.(); return; }
      entry.bitmap = bitmap;
    }, (error) => { // not a picture: no image is shown for this step
      if (disposed) return;
      decoded.delete(i);
      steps[i].status = 'failed'; steps[i].error = `not decodable (${error?.message || error})`;
      if (wanted === i) wanted = index;
      onShow();
    });
    for (const [key, old] of decoded) {
      if (decoded.size <= SUN_LAPSE_DECODED) break;
      if (key !== index && key !== i && old.bitmap) { old.bitmap.close?.(); decoded.delete(key); }
    }
    return entry;
  }
  function put(i) { index = i; wanted = i; onShow(); }
  function next(from) {
    const after = readyStep(steps, from + 1, 1);
    return after < 0 && loop ? readyStep(steps, 0, 1) : after;
  }
  function tick(time) {
    handle = 0;
    if (disposed || !playing) return;
    if (!due) due = time + 1000 / fps;
    if (time >= due) {
      const i = next(rewind ? -1 : index);
      if (i < 0) { playing = false; due = 0; onShow(); return; } // the end, without the loop
      if (i !== index) {
        const entry = picture(i);
        if (entry.bitmap) { due = time - due > 1000 / fps ? time + 1000 / fps : due + 1000 / fps; rewind = false; put(i); } // not decoded yet: the frame on screen stays, none is skipped
      }
    }
    for (let i = index, n = 0; n < 3; n += 1) { i = next(i); if (i < 0 || i === index) break; picture(i); }
    handle = raf(tick);
  }
  return Object.freeze({
    get index() { return index; },
    get playing() { return playing; },
    get bitmap() { return decoded.get(index)?.bitmap || null; },
    /** Shows one frame as soon as it is decoded. @returns {Promise<void>} */
    async show(i) {
      if (disposed || steps[i]?.status !== 'ready') return;
      wanted = i;
      const entry = picture(i);
      if (!entry.bitmap) await entry.promise;
      if (!disposed && wanted === i && entry.bitmap) put(i);
    },
    play() {
      if (disposed || playing) return;
      const last = readyStep(steps, steps.length - 1, -1);
      if (last < 0) return;
      playing = true; due = 0;
      rewind = index === last && !loop;
      handle = raf(tick);
      onShow();
    },
    pause() { if (!playing) return; playing = false; due = 0; caf(handle); handle = 0; onShow(); },
    setSpeed(value) { if (SUN_LAPSE_SPEEDS.includes(value)) { fps = value; due = 0; } },
    setLoop(value) { loop = Boolean(value); },
    dispose() {
      disposed = true; playing = false; caf(handle); handle = 0;
      decoded.forEach((entry) => entry.bitmap?.close?.());
      decoded.clear(); index = -1;
    },
  });
}
