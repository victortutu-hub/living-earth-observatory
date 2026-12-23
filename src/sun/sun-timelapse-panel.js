// LOT 93 (SUN-05): the time-lapse box of Living Sun: the button that opens it, the time cursor, the messages. The requests
// and the playback are in sun-timelapse.js; the stage is drawn by sun-app.js from view().
// The grid is exact or absent: it comes from the header of the frame on screen, asked for only once playback is paused on
// it. While playing, the disc is placed with the geometry of the still image (or of the last frame whose header is known).
// Nothing is requested before the box is opened. dispose() / close() abort the requests, the timers and the pictures.
// LOT 98 (SUN-07): with the extended corona on, the steps are SOHO/LASCO C2 frames (a step without a C2 image within 15 min
// stays empty); each shows, under it, the AIA frame of the same step: the AIA frame nearest to it on the 30 min grid,
// never simultaneous (both times are shown). When the nearest C2 image of the scene time is farther than the 24 h of the
// sequence, no C2 frame is asked for: the sequence is AIA alone and says why.
import { RUNTIME_STATE } from '../core/runtime/runtime-states.js';
import { SUN_CORONA, SUN_FRAME_MAX_OFFSET_MS, SUN_RETRY_TIMEOUT_MS } from './helioviewer-client.js';
import { coronaFrameFromHeader, imageFrameFromHeader, imageRecordFromHeader } from './sun-imagery-geometry.js';
import { featheredCoronaPicture } from './sun-corona-edge.js?v=ins07';
import { SUN_LAPSE_PLANS, SUN_LAPSE_START_READY, createLapseLoader, createLapsePlayer, cursorStep, lapseSlots, readyStep } from './sun-timelapse.js?v=ins07';

export const SUN_LAPSE_NARROW = '(max-width: 760px), (pointer: coarse) and (max-height: 500px)';
export const SUN_LAPSE_HEADER_DELAY_MS = 350; // moving the cursor over many frames asks for one header
const hm = (iso) => iso.slice(11, 16);
const utc = (iso) => `${iso.slice(0, 19).replace('T', ' ')} UTC`;

const DAY_MS = 86_400_000;

/** The message of the sequence (pure; tested). subject: whose images make the steps ('SDO', or 'LASCO C2' with the corona). */
export function lapseMessage({ phase, ready, total, missing, failed, stale, resumeAt, waitReason, error, subject = 'SDO' }, now = Date.now()) {
  const wait = resumeAt ? Math.max(1, Math.ceil((resumeAt - now) / 1000)) : 0;
  const kept = ready ? `The ${ready} frames already loaded can be played.` : 'The still image stays on screen.';
  if (phase === 'paused' && waitReason === 'failures') return `The last frames did not arrive (${error}): trying again in about ${wait} s.`;
  if (phase === 'paused') return `The observatory proxy limits the request rate: loading goes on in about ${wait} s.`;
  if (phase === 'limited') return `Loading stopped: the request limit of the proxy is reached${wait > 60 ? ` (free again in about ${Math.ceil(wait / 60)} min)` : ''}. ${kept}`;
  if (phase === 'unavailable') return error ? `Time-lapse unavailable (${error}). ${kept}` : subject === 'SDO' ? `No SDO image of this instrument in these 24 h. ${kept}` : `No ${subject} image in these 24 h. ${kept}`;
  if (phase === 'loading') return ready ? 'Loading, newest first…' : 'Loading the first frames…';
  const notes = [];
  if (stale) notes.push(`${stale} from a stale cache`);
  if (missing) notes.push(`${missing} steps without ${subject === 'SDO' ? 'an SDO' : `a ${subject}`} image (hollow marks)`);
  if (failed) notes.push(`${failed} could not be loaded (dotted marks)`);
  return `${ready} of ${total} frames loaded${notes.length ? `; ${notes.join('; ')}` : ''}.`;
}

/** LOT 98: whether a C2 image nearest to the scene time leaves the 24 h of the sequence without any C2 frame (pure; tested). */
export function coronaOutsideDay(nearestIso, endMs) {
  return Boolean(nearestIso) && !(Math.abs(Date.parse(nearestIso) - endMs) <= DAY_MS + SUN_FRAME_MAX_OFFSET_MS);
}

/**
 * @param {{ client: object, instrument: () => object, sceneMs: () => number, onChange: () => void,
 *   stillGeometry: () => ({image: object, frame: object}|null), onFrameReady?: (imageId: string) => void, signal: AbortSignal,
 *   corona?: () => boolean, coronaGeometry?: () => object|null, coronaNearest?: () => string|null }} p
 */
export function createLapsePanel({ client, instrument, sceneMs, onChange, stillGeometry, onFrameReady = () => {}, signal, corona = () => false, coronaGeometry = () => null, coronaNearest = () => null }) {
  const $ = (id) => document.getElementById(id);
  const toggle = $('sunLapseToggle'); const body = $('sunLapseBody'); const timeText = $('sunLapseTime'); const stepsBox = $('sunLapseSteps');
  const cursor = $('sunLapseCursor'); const playButton = $('sunLapsePlay'); const speed = $('sunLapseSpeed'); const loop = $('sunLapseLoop');
  const progress = $('sunLapseProgress'); const countText = $('sunLapseCount'); const status = $('sunLapseStatus'); const retry = $('sunLapseRetry'); const note = $('sunLapseNote');
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let session = null; // { plan, loader, player, controller, autoplay, headers: Map id -> {image, frame, kind} | {error, kind}, reference, coronaReference, pickNote, corona }
  let headerTimer = 0;
  let disposed = false;

  function open({ autoplay = !reducedMotion() } = {}) {
    if (disposed) return;
    endSession();
    const plan = window.matchMedia(SUN_LAPSE_NARROW).matches ? SUN_LAPSE_PLANS.narrow : SUN_LAPSE_PLANS.wide;
    const { sourceId, label } = instrument();
    const wanted = corona();
    const nearest = wanted ? coronaNearest() : null;
    const outside = wanted && coronaOutsideDay(nearest, Math.min(sceneMs(), Date.now()));
    const mine = {
      plan, autoplay, headers: new Map(), reference: null, coronaReference: null, asking: new Set(), pickNote: '', controller: new AbortController(),
      corona: wanted && !outside, subject: wanted && !outside ? SUN_CORONA.label : 'SDO',
      coronaNote: outside ? `No ${SUN_CORONA.label} image in these 24 h (the nearest one was observed ${utc(nearest)}; C2 reaches Helioviewer days after SDO): the time-lapse shows ${label} alone. ` : '',
    };
    mine.loader = createLapseLoader({
      slots: lapseSlots(sceneMs(), plan), plan, onChange: () => { if (session === mine) loaded(); },
      load: async (slot, options) => {
        if (!mine.corona) {
          const frame = await client.frame(sourceId, slot, plan.width, options);
          if (!frame.missing) onFrameReady(frame.imageId);
          return frame;
        }
        // LOT 98: the C2 frame of the step makes it; the AIA frame of the same step goes under it (or is said missing).
        const frame = await client.frame(SUN_CORONA.sourceId, slot, plan.width, options);
        if (frame.missing) return frame;
        let aia = null;
        let aiaNote = null;
        try {
          aia = await client.frame(sourceId, slot, plan.width, options);
          if (aia.missing) { aiaNote = `no ${label} image within 15 min of this step`; aia = null; }
        } catch (error) {
          if (options.signal?.aborted || error?.status === 429) throw error; // the step is asked again (its C2 frame from the cache)
          aiaNote = `the ${label} frame could not be loaded (${error?.message || error})`;
        }
        onFrameReady(frame.imageId);
        if (aia) onFrameReady(aia.imageId);
        return { ...frame, aia, aiaNote };
      },
    });
    const decode = mine.corona ? async (blob, frame) => { // one C2 picture and its AIA picture, closed together
      const raw = await createImageBitmap(blob);
      // LOT 98: the edge of the C2 field softened over a narrow band, found in the picture itself; as delivered if it fails
      const c2 = await featheredCoronaPicture([{ bitmap: raw, x: 0, y: 0 }], raw.width, raw.height).then((soft) => { raw.close?.(); return soft; }, () => raw);
      const aia = frame.aia?.blob ? await createImageBitmap(frame.aia.blob).catch(() => null) : null;
      return { corona: c2, aia, close() { c2.close?.(); aia?.close?.(); } };
    } : undefined;
    mine.player = createLapsePlayer({ steps: mine.loader.steps, decode, onShow: () => { if (session === mine) shown(); } });
    mine.player.setSpeed(Number(speed.value));
    mine.player.setLoop(loop.checked);
    session = mine;
    stepsBox.replaceChildren(...mine.loader.steps.map(() => document.createElement('i')));
    cursor.max = String(plan.count - 1);
    cursor.value = cursor.max;
    progress.max = plan.count;
    note.textContent = mine.corona
      ? `Real ${SUN_CORONA.label} images at ${plan.stepMs / 60_000} min intervals, each with the ${label} frame of its step (the nearest one on the same grid, never simultaneous: both times are shown); the motion between them is not shown. A step without a C2 image within 15 min stays empty. Frames of ${plan.width} px: zooming in adds no detail. The grid is hidden while playing; on a paused frame it comes from the header of that ${label} frame.`
      : `Real images at ${plan.stepMs / 60_000} min intervals; the motion between them is not shown. Frames of ${plan.width} px: zooming in adds no detail. The grid is hidden while playing; on a paused frame it comes from the header of that frame.`;
    toggle.textContent = 'Close the time-lapse';
    toggle.setAttribute('aria-expanded', 'true');
    body.hidden = false;
    mine.loader.start();
  }
  function endSession() {
    window.clearTimeout(headerTimer); headerTimer = 0;
    if (!session) return;
    const old = session;
    session = null;
    old.controller.abort(); old.loader.dispose(); old.player.dispose();
  }
  function close() {
    if (!session) return;
    endSession();
    toggle.textContent = 'Time-lapse · last 24 h';
    toggle.setAttribute('aria-expanded', 'false');
    body.hidden = true;
    onChange();
  }

  function loaded() {
    const { loader, player, plan } = session;
    const sum = loader.summary();
    if (player.index < 0) {
      const last = readyStep(loader.steps, plan.count - 1, -1);
      if (last >= 0) player.show(last);
    }
    if (session.autoplay && sum.ready > 1 && (sum.ready >= SUN_LAPSE_START_READY || !['loading', 'paused'].includes(sum.phase))) { session.autoplay = false; player.play(); }
    draw();
  }
  function shown() { plan(); draw(); onChange(); }

  // The header: of the first frame when nothing else places the disc, then of the frame playback is paused on.
  // LOT 98: with the corona, the C2 header of the step (it places the C2 frame) and the header of its AIA frame.
  function plan() {
    window.clearTimeout(headerTimer); headerTimer = 0;
    const { player, loader, headers } = session;
    const step = loader.steps[player.index];
    if (!step?.frame) return;
    const asks = session.corona
      ? [{ id: step.frame.imageId, kind: 'corona' }, ...(step.frame.aia ? [{ id: step.frame.aia.imageId, kind: 'sdo' }] : [])]
      : [{ id: step.frame.imageId, kind: 'sdo' }];
    const due = asks.filter(({ id, kind }) => {
      const needed = !reference(kind);
      if (!needed && (player.playing || session.autoplay)) return false;
      if (needed && headerErrors(session, kind) >= 3) return false; // said in the status; no request per frame
      return !headers.get(id)?.frame && !session.asking.has(id);
    });
    if (!due.length) return;
    const mine = session;
    headerTimer = window.setTimeout(() => { headerTimer = 0; due.forEach(({ id, kind }) => askHeader(mine, id, kind)); },
      due.some(({ kind }) => !reference(kind)) ? 0 : SUN_LAPSE_HEADER_DELAY_MS);
  }
  async function askHeader(mine, id, kind = 'sdo') {
    mine.asking.add(id);
    let entry;
    try {
      const result = await client.imageHeader(id, { signal: mine.controller.signal, timeout: SUN_RETRY_TIMEOUT_MS });
      if (kind === 'corona') {
        const frame = result.data ? coronaFrameFromHeader(result.data) : null;
        entry = frame?.ok ? { frame, kind } : { error: frame?.reason || result.proxyError || 'no header', kind };
      } else {
        const image = imageRecordFromHeader(id, result.data);
        const frame = result.data ? imageFrameFromHeader(image, result.data) : null;
        entry = frame?.ok ? { image, frame, kind } : { error: frame?.reason || result.proxyError || 'no header', kind };
      }
    } catch (error) {
      entry = { error: error?.runtime?.error || error?.message || String(error), kind };
    }
    if (session !== mine) return;
    mine.asking.delete(id);
    mine.headers.set(id, entry);
    if (entry.frame && kind === 'corona') mine.coronaReference = entry;
    else if (entry.frame) mine.reference = entry;
    draw();
    onChange();
  }
  const headerErrors = (s, kind = 'sdo') => [...s.headers.values()].filter((entry) => entry.error && entry.kind === kind).length;
  const reference = (kind = 'sdo') => (kind === 'corona'
    ? session.coronaReference || (coronaGeometry() ? { frame: coronaGeometry() } : null)
    : session.reference || stillGeometry());

  /** What the stage shows now, or null (the still image): { step, picture, image, frame, exact, playing, state, observedAt }. */
  function view() {
    if (!session) return null;
    const { player, loader, headers } = session;
    const frame = loader.steps[player.index]?.frame;
    const picture = player.bitmap;
    if (!frame || !picture) return null;
    if (session.corona) return coronaView(frame, picture);
    const own = headers.get(frame.imageId);
    const geometry = own?.frame ? own : reference();
    if (!geometry) return null;
    const exact = Boolean(own?.frame);
    return {
      picture, image: geometry.image, frame: geometry.frame, exact, playing: player.playing, headerError: own?.error || null,
      id: frame.imageId, observedAt: frame.observedAt, state: frame.state, width: session.plan.width,
    };
  }

  /** LOT 98: a C2 step: its C2 picture placed with its header (or the reference one), its AIA picture under the SDO geometry. */
  function coronaView(frame, picture) {
    const { player, headers } = session;
    const c2own = headers.get(frame.imageId);
    const c2 = c2own?.frame ? c2own : reference('corona');
    const aia = frame.aia;
    const aiaOwn = aia ? headers.get(aia.imageId) : null;
    const geometry = aiaOwn?.frame ? aiaOwn : reference('sdo');
    if (!c2 || !geometry) return null;
    return {
      picture: picture.aia || null, image: geometry.image, frame: geometry.frame, exact: Boolean(aiaOwn?.frame), playing: player.playing,
      headerError: aiaOwn?.error || c2own?.error || null, id: aia?.imageId || frame.imageId, observedAt: aia?.observedAt || frame.observedAt,
      aiaObservedAt: aia?.observedAt || null, aiaNote: frame.aiaNote, state: frame.state, width: session.plan.width,
      corona: { picture: picture.corona, frame: c2.frame, id: frame.imageId, observedAt: frame.observedAt, exact: Boolean(c2own?.frame) },
    };
  }

  function draw() {
    if (!session) return;
    const { loader, player, plan: { count } } = session;
    const sum = loader.summary();
    const step = loader.steps[player.index];
    [...stepsBox.children].forEach((mark, i) => {
      mark.dataset.status = loader.steps[i].status;
      mark.toggleAttribute('data-current', i === player.index);
    });
    if (player.index >= 0) cursor.value = String(player.index);
    cursor.disabled = !sum.ready;
    playButton.disabled = sum.ready < 2;
    const playing = player.playing || session.autoplay;
    playButton.textContent = playing ? 'Pause' : 'Play';
    timeText.replaceChildren();
    if (step?.frame && session.corona) { // LOT 98: both times, never one for the other
      const tag = document.createElement('span'); tag.className = 'sun-tag'; tag.textContent = 'observed';
      const { aia } = step.frame;
      const apart = aia ? Math.abs(Date.parse(aia.observedAt) - Date.parse(step.frame.observedAt)) : null;
      const label = instrument().label;
      timeText.append(tag, ` ${SUN_CORONA.label} ${utc(step.frame.observedAt)}${step.frame.state === RUNTIME_STATE.STALE ? ' · stale cache' : ''} · ${aia
        ? `${label} ${utc(aia.observedAt)} (not simultaneous, ${Math.round(apart / 60_000)} min apart)` : step.frame.aiaNote || `no ${label} frame`}`);
      cursor.setAttribute('aria-valuetext', `${SUN_CORONA.label} observed ${utc(step.frame.observedAt)}, frame ${player.index + 1} of ${count}`);
    } else if (step?.frame) {
      const tag = document.createElement('span'); tag.className = 'sun-tag'; tag.textContent = 'observed';
      timeText.append(tag, ` ${utc(step.frame.observedAt)}${step.frame.state === RUNTIME_STATE.STALE ? ' · stale cache' : ''}`);
      cursor.setAttribute('aria-valuetext', `observed ${utc(step.frame.observedAt)}, frame ${player.index + 1} of ${count}`);
    } else timeText.textContent = 'No frame yet.';
    progress.value = sum.ready + sum.missing + sum.failed;
    countText.textContent = `${sum.ready} of ${sum.total} frames · ${(sum.bytes / 1e6).toFixed(1)} MB${sum.missing ? ` · ${sum.missing} without image` : ''}${sum.failed ? ` · ${sum.failed} failed` : ''}`;
    const noHeader = !player.playing && step?.frame && session.headers.get(step.frame.aia?.imageId ?? step.frame.imageId)?.error;
    const unplaced = (!reference() && headerErrors(session)) || (session.corona && !reference('corona') && headerErrors(session, 'corona'));
    const message = unplaced ? 'The frames cannot be placed on the disc: no image header could be loaded. The still image stays on screen.'
      : `${session.coronaNote}${session.pickNote || lapseMessage({ ...sum, subject: session.subject })}${noHeader ? ' No grid: the header of this frame could not be loaded.' : ''}`;
    if (status.textContent !== message) status.textContent = message;
    status.dataset.phase = sum.phase;
    retry.hidden = !(sum.phase === 'limited' || sum.phase === 'unavailable' || (sum.phase === 'done' && sum.failed));
  }

  toggle.addEventListener('click', () => { if (session) close(); else { if (reducedMotion()) loop.checked = false; open(); } }, { signal });
  playButton.addEventListener('click', () => {
    if (!session) return;
    session.pickNote = '';
    if (session.player.playing || session.autoplay) { session.autoplay = false; if (session.player.playing) session.player.pause(); else shown(); } else session.player.play();
  }, { signal });
  speed.addEventListener('change', () => session?.player.setSpeed(Number(speed.value)), { signal });
  loop.addEventListener('change', () => session?.player.setLoop(loop.checked), { signal });
  retry.addEventListener('click', () => session?.loader.retry(), { signal });
  cursor.addEventListener('input', () => {
    if (!session) return;
    const { player, loader } = session;
    const asked = Number(cursor.value); // before pause(): drawing puts the cursor back on the frame shown
    session.autoplay = false;
    player.pause();
    const oneStep = Math.abs(asked - player.index) === 1; // an arrow key: on over the gap, not back to where it came from
    const i = cursorStep(loader.steps, asked, oneStep ? asked - player.index : 0);
    const { status: state, slot } = loader.steps[asked];
    session.pickNote = i === asked || i < 0 ? ''
      : `${state === 'missing' ? `No ${session.subject} image` : state === 'failed' ? 'The frame could not be loaded' : 'The frame is not loaded yet'} for the ${hm(slot)} UTC step; the ${oneStep ? 'next' : 'nearest'} one is shown.`;
    if (i === player.index || i < 0) draw(); else player.show(i);
  }, { signal });

  return Object.freeze({
    view,
    get isOpen() { return Boolean(session); },
    close,
    /** Another instrument: the sequence starts again on it. */
    restart() { if (session) open({ autoplay: session.player.playing || session.autoplay }); },
    dispose() { disposed = true; endSession(); },
  });
}
