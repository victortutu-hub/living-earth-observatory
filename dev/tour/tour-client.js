// LOT 58: the director side of the tour contract, for one observatory iframe. Sends commands with a unique id and
// resolves on the observatory's confirmation (ack) and, for goTo, on its `ready`. Replies are accepted only from the
// iframe's window and its one exact origin (this one; LOT 65: or its dev peer). Owns its listener and its timers; dispose() rejects what is
// pending. Used by tour.html (the LOT 58 probe) and by the director (LOT 59).
import { acceptTourMessage, tourMessage, TOUR_DIRECTION, TOUR_MESSAGE_PREFIX } from './tour-messages.js';

export const ACK_TIMEOUT_MS = 5000;
export const READY_TIMEOUT_MS = 90000;

export function createTourClient({ frame, observatory, win = window, origin = win.location.origin, ackTimeoutMs = ACK_TIMEOUT_MS, readyTimeoutMs = READY_TIMEOUT_MS }) {
  let sequence = 0;
  let disposed = false;
  const pending = new Map(); // id -> { kind, resolve, reject, timer, ack, waitReady }

  const nextId = () => `t${Date.now().toString(36)}-${(sequence += 1)}`;

  function settle(id, fn, value) {
    const entry = pending.get(id);
    if (!entry) return;
    win.clearTimeout(entry.timer);
    pending.delete(id);
    fn(value);
  }

  function onMessage(event) {
    const message = acceptTourMessage(event, { origin, source: frame.contentWindow, direction: TOUR_DIRECTION.REPLY, observatory });
    if (!message) return;
    const entry = pending.get(message.id);
    if (!entry) return;
    const kind = message.type.slice(TOUR_MESSAGE_PREFIX.length);
    if (kind === 'ack') {
      entry.ack = message;
      if (!message.ok || !entry.waitReady) { settle(message.id, entry.resolve, { ack: message }); return; }
      win.clearTimeout(entry.timer);
      entry.timer = win.setTimeout(() => settle(message.id, entry.reject, new Error(`${observatory}: no ready within ${readyTimeoutMs / 1000} s`)), readyTimeoutMs);
    } else if (kind === 'ready' && entry.kind === 'goTo') {
      settle(message.id, entry.resolve, { ack: entry.ack, ready: message });
    } else if (kind === 'frameState' && entry.kind === 'frameState') {
      settle(message.id, entry.resolve, { frame: message.frame });
    }
  }

  function send(kind, fields = {}) {
    if (disposed) return Promise.reject(new Error('tour client disposed'));
    const id = nextId();
    const message = tourMessage(TOUR_DIRECTION.COMMAND, kind, { id, observatory, ...fields });
    return new Promise((resolve, reject) => {
      const timer = win.setTimeout(() => settle(id, reject, new Error(`${observatory}: no answer to ${kind} within ${ackTimeoutMs / 1000} s`)), ackTimeoutMs);
      pending.set(id, { kind, resolve, reject, timer, ack: null, waitReady: kind === 'goTo' });
      frame.contentWindow.postMessage(message, origin);
    });
  }

  win.addEventListener('message', onMessage);
  return Object.freeze({
    goTo: (preset, chrome = null) => send('goTo', { preset, ...(chrome ? { chrome } : {}) }),
    cue: (t) => send('cue', { t }),
    pause: () => send('pause'),
    resume: () => send('resume'),
    frameState: () => send('frameState'),
    /** Sends raw data (tests of the refusal path). */
    sendRaw: (data) => frame.contentWindow.postMessage(data, origin),
    dispose() {
      disposed = true;
      win.removeEventListener('message', onMessage);
      for (const id of [...pending.keys()]) settle(id, pending.get(id).reject, new Error('tour client disposed'));
    },
  });
}
