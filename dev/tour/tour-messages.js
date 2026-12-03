// LOT 58: the message contract of the manifest tour, between the director page (dev/tour/tour.html) and an observatory
// page mounted in its iframe with ?tour=1 (src/core/tour-gate.js). Same rules as the Atlas contract
// (src/core/observatory/observatory-messages.js + acceptObservatoryMessage): exact keys, the same origin, and the
// expected window as the source.
//
// director -> observatory (commands):  goTo {preset} · pause · resume · frameState (a query)
// observatory -> director (replies):   ack {ok, error?, effect?}  - every command, at once, same id (the confirmation)
//                                       ready {preset, ok, error?, frame} - goTo, after the first frame drawn with the
//                                                                          preset's data (or ok:false with the reason)
//                                       frameState {frame}               - the answer to a frameState query
// Every message: { type: 'lumi:tour/<kind>', v: 1, id, observatory }. A reply carries the id of its command.
import { PROVENANCE_TYPES } from '../../src/config/source-registry.js';
import { RUNTIME_STATE } from '../../src/core/runtime/runtime-states.js';
import { TOUR_OBSERVATORIES, tourPreset } from './tour-presets.js';

export const TOUR_MESSAGE_PREFIX = 'lumi:tour/';
export const TOUR_PROTOCOL_VERSION = 1;
export const TOUR_DIRECTION = Object.freeze({ COMMAND: 'command', REPLY: 'reply' });
export const TOUR_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

const BASE = ['type', 'v', 'id', 'observatory'];
// kind -> { required, optional } per direction.
const SHAPES = Object.freeze({
  command: Object.freeze({
    goTo: { required: [...BASE, 'preset'], optional: ['chrome'] }, // LOT 60: chrome { mode: 'none' | 'default', labels }
    pause: { required: BASE, optional: [] },
    resume: { required: BASE, optional: [] },
    frameState: { required: BASE, optional: [] },
    cue: { required: [...BASE, 't'], optional: [] }, // LOT 61: seconds of the beat on the score clock
  }),
  reply: Object.freeze({
    ack: { required: [...BASE, 'ok'], optional: ['error', 'effect'] },
    ready: { required: [...BASE, 'preset', 'ok', 'frame'], optional: ['error'] },
    frameState: { required: [...BASE, 'frame'], optional: [] },
  }),
});

export const TOUR_COMMANDS = Object.freeze(Object.keys(SHAPES.command));
export const TOUR_REPLIES = Object.freeze(Object.keys(SHAPES.reply));

const RUNTIME_STATES = Object.freeze(Object.values(RUNTIME_STATE));
const isText = (v) => typeof v === 'string' && v.length > 0;
const isTextOrNull = (v) => v === null || typeof v === 'string';
const isIso = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v)) && /Z$/.test(v);
const fail = (error, detail = null) => Object.freeze({ ok: false, error, detail });
export const CHROME_MODES = Object.freeze(['none', 'default']);
const chromeValid = (c) => Boolean(c) && typeof c === 'object' && !Array.isArray(c) && CHROME_MODES.includes(c.mode)
  && Object.keys(c).every((k) => k === 'mode' || k === 'labels') && (c.labels === undefined || typeof c.labels === 'boolean');

/** Shape of the frame an observatory reports (dev/tour/frame-state.js). Returns null when valid, else the problem. */
export function frameStateProblem(frame, observatory) {
  if (!frame || typeof frame !== 'object' || Array.isArray(frame)) return 'frame is not an object';
  if (frame.observatory !== observatory) return 'frame.observatory differs from the message';
  if (!isIso(frame.at)) return 'frame.at must be an ISO UTC time';
  if (!(frame.preset === null || tourPreset(observatory, frame.preset))) return 'frame.preset unknown';
  if (typeof frame.paused !== 'boolean') return 'frame.paused must be a boolean';
  const r = frame.runtime;
  if (r !== null && (!r || typeof r !== 'object' || !RUNTIME_STATES.includes(r.state) || !isTextOrNull(r.phase ?? null)
    || !isTextOrNull(r.reason ?? null) || !(r.updated === null || isIso(r.updated)))) return 'frame.runtime must be null or { state, phase, reason, updated }';
  if (!Array.isArray(frame.sources) || frame.sources.length === 0) return 'frame.sources must list the observatory sources';
  for (const s of frame.sources) {
    if (!s || !isText(s.id) || !PROVENANCE_TYPES.includes(s.provenance) || !isText(s.provenanceLabel)) return `frame.sources: ${s?.id ?? '?'} needs id, provenance and provenanceLabel`;
    const st = s.status;
    if (st !== null && (!st || typeof st !== 'object' || !isText(st.state) || !isTextOrNull(st.value ?? null) || !(st.updated === null || isIso(st.updated)))) {
      return `frame.sources: ${s.id} status must be null or { value, state, updated }`;
    }
  }
  if (!frame.scene || typeof frame.scene !== 'object' || Array.isArray(frame.scene)) return 'frame.scene must be an object';
  return null;
}

/**
 * Validates one message for one direction. Returns { ok: true, message } (the same object, frozen copy) or
 * { ok: false, error, detail } with error one of: not-an-object, unknown-type, wrong-direction, bad-version,
 * missing-id, bad-id, unknown-observatory, missing-key, unexpected-key, unknown-preset, bad-chrome, bad-time, bad-ok, bad-error,
 * bad-effect, bad-frame.
 */
export function validateTourMessage(data, direction) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return fail('not-an-object');
  if (typeof data.type !== 'string' || !data.type.startsWith(TOUR_MESSAGE_PREFIX)) return fail('unknown-type', data.type ?? null);
  const kind = data.type.slice(TOUR_MESSAGE_PREFIX.length);
  const shapes = SHAPES[direction];
  if (!shapes) throw new TypeError(`unknown tour message direction: ${direction}`);
  const shape = shapes[kind];
  if (!shape) {
    const other = SHAPES[direction === 'command' ? 'reply' : 'command'][kind];
    return fail(other ? 'wrong-direction' : 'unknown-type', kind);
  }
  if (data.v !== TOUR_PROTOCOL_VERSION) return fail('bad-version', data.v ?? null);
  if (!('id' in data) || data.id === undefined || data.id === null || data.id === '') return fail('missing-id');
  if (typeof data.id !== 'string' || !TOUR_ID_PATTERN.test(data.id)) return fail('bad-id', data.id);
  if (!TOUR_OBSERVATORIES.includes(data.observatory)) return fail('unknown-observatory', data.observatory ?? null);
  const missing = shape.required.filter((key) => !(key in data));
  if (missing.length) return fail('missing-key', missing.join(','));
  const extra = Object.keys(data).filter((key) => !shape.required.includes(key) && !shape.optional.includes(key));
  if (extra.length) return fail('unexpected-key', extra.join(','));
  if ('preset' in data && !tourPreset(data.observatory, data.preset)) return fail('unknown-preset', data.preset);
  if ('chrome' in data && !chromeValid(data.chrome)) return fail('bad-chrome');
  if ('t' in data && !(typeof data.t === 'number' && Number.isFinite(data.t))) return fail('bad-time');
  if ('ok' in data && typeof data.ok !== 'boolean') return fail('bad-ok');
  if ('error' in data && !(data.error === null || isText(data.error))) return fail('bad-error');
  if ('effect' in data && !(Array.isArray(data.effect) && data.effect.every(isText))) return fail('bad-effect');
  if ('frame' in data) {
    const problem = frameStateProblem(data.frame, data.observatory);
    if (problem) return fail('bad-frame', problem);
  }
  return Object.freeze({ ok: true, message: Object.freeze({ ...data }) });
}

/**
 * The receiving side (as acceptObservatoryMessage): the event must come from `origin` and from the `source` window
 * (the observatory iframe's contentWindow for replies; the parent window for commands), and pass the validator. When
 * `observatory` is given, the message must name it. Returns the message or null.
 */
export function acceptTourMessage(event, { origin, source, direction, observatory = null }) {
  if (!event || event.origin !== origin || !source || event.source !== source) return null;
  const result = validateTourMessage(event.data, direction);
  if (!result.ok) return null;
  if (observatory && result.message.observatory !== observatory) return null;
  return result.message;
}

/** Builds and validates a message; throws on an invalid one (a programming error on the sending side). */
export function tourMessage(direction, kind, fields) {
  const data = { type: `${TOUR_MESSAGE_PREFIX}${kind}`, v: TOUR_PROTOCOL_VERSION, ...fields };
  const result = validateTourMessage(data, direction);
  if (!result.ok) throw new TypeError(`invalid tour ${direction} ${kind}: ${result.error}${result.detail ? ` (${result.detail})` : ''}`);
  return result.message;
}
