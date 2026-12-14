// LOT 93 (SUN-05): the time-lapse box of Living Sun: the button that opens it, the time cursor, the messages. The requests
// and the playback are in sun-timelapse.js; the stage is drawn by sun-app.js from view().
// The grid is exact or absent: it comes from the header of the frame on screen, asked for only once playback is paused on
// it. While playing, the disc is placed with the geometry of the still image (or of the last frame whose header is known).
// Nothing is requested before the box is opened. dispose() / close() abort the requests, the timers and the pictures.
import { RUNTIME_STATE } from '../core/runtime/runtime-states.js';
import { SUN_RETRY_TIMEOUT_MS } from './helioviewer-client.js';
import { imageFrameFromHeader, imageRecordFromHeader } from './sun-imagery-geometry.js';
import { SUN_LAPSE_PLANS, SUN_LAPSE_START_READY, createLapseLoader, createLapsePlayer, cursorStep, lapseSlots, readyStep } from './sun-timelapse.js';

export const SUN_LAPSE_NARROW = '(max-width: 760px), (pointer: coarse) and (max-height: 500px)';
export const SUN_LAPSE_HEADER_DELAY_MS = 350; // moving the cursor over many frames asks for one header
const hm = (iso) => iso.slice(11, 16);
const utc = (iso) => `${iso.slice(0, 19).replace('T', ' ')} UTC`;

/** The message of the sequence (pure; tested). */
export function lapseMessage({ phase, ready, total, missing, failed, stale, resumeAt, waitReason, error }, now = Date.now()) {
  const wait = resumeAt ? Math.max(1, Math.ceil((resumeAt - now) / 1000)) : 0;
  const kept = ready ? `The ${ready} frames already loaded can be played.` : 'The still image stays on screen.';
  if (phase === 'paused' && waitReason === 'failures') return `The last frames did not arrive (${error}): trying again in about ${wait} s.`;
  if (phase === 'paused') return `The observatory proxy limits the request rate: loading goes on in about ${wait} s.`;
  if (phase === 'limited') return `Loading stopped: the request limit of the proxy is reached${wait > 60 ? ` (free again in about ${Math.ceil(wait / 60)} min)` : ''}. ${kept}`;
  if (phase === 'unavailable') return error ? `Time-lapse unavailable (${error}). ${kept}` : `No SDO image of this instrument in these 24 h. ${kept}`;
  if (phase === 'loading') return ready ? 'Loading, newest first…' : 'Loading the first frames…';
  const notes = [];
  if (stale) notes.push(`${stale} from a stale cache`);
  if (missing) notes.push(`${missing} steps without an SDO image (hollow marks)`);
  if (failed) notes.push(`${failed} could not be loaded (dotted marks)`);
  return `${ready} of ${total} frames loaded${notes.length ? `; ${notes.join('; ')}` : ''}.`;
}

/**
 * @param {{ client: object, instrument: () => object, sceneMs: () => number, onChange: () => void,
 *   stillGeometry: () => ({image: object, frame: object}|null), onFrameReady?: (imageId: string) => void, signal: AbortSignal }} p
 */
export function createLapsePanel({ client, instrument, sceneMs, onChange, stillGeometry, onFrameReady = () => {}, signal }) {
  const $ = (id) => document.getElementById(id);
  const toggle = $('sunLapseToggle'); const body = $('sunLapseBody'); const timeText = $('sunLapseTime'); const stepsBox = $('sunLapseSteps');
  const cursor = $('sunLapseCursor'); const playButton = $('sunLapsePlay'); const speed = $('sunLapseSpeed'); const loop = $('sunLapseLoop');
  const progress = $('sunLapseProgress'); const countText = $('sunLapseCount'); const status = $('sunLapseStatus'); const retry = $('sunLapseRetry'); const note = $('sunLapseNote');
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let session = null; // { plan, loader, player, controller, autoplay, headers: Map id -> {image, frame} | {error}, reference, pickNote }
  let headerTimer = 0;
  let disposed = false;

  function open({ autoplay = !reducedMotion() } = {}) {
    if (disposed) return;
    endSession();
    const plan = window.matchMedia(SUN_LAPSE_NARROW).matches ? SUN_LAPSE_PLANS.narrow : SUN_LAPSE_PLANS.wide;
    const { sourceId } = instrument();
    const mine = { plan, autoplay, headers: new Map(), reference: null, asking: null, pickNote: '', controller: new AbortController() };
    mine.loader = createLapseLoader({
      slots: lapseSlots(sceneMs(), plan), plan, onChange: () => { if (session === mine) loaded(); },
      load: async (slot, options) => {
        const frame = await client.frame(sourceId, slot, plan.width, options);
        if (!frame.missing) onFrameReady(frame.imageId);
        return frame;
      },
    });
    mine.player = createLapsePlayer({ steps: mine.loader.steps, onShow: () => { if (session === mine) shown(); } });
    mine.player.setSpeed(Number(speed.value));
    mine.player.setLoop(loop.checked);
    session = mine;
    stepsBox.replaceChildren(...mine.loader.steps.map(() => document.createElement('i')));
    cursor.max = String(plan.count - 1);
    cursor.value = cursor.max;
    progress.max = plan.count;
    note.textContent = `Real images at ${plan.stepMs / 60_000} min intervals; the motion between them is not shown. Frames of ${plan.width} px: zooming in adds no detail. The grid is hidden while playing; on a paused frame it comes from the header of that frame.`;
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
  function plan() {
    window.clearTimeout(headerTimer); headerTimer = 0;
    const { player, loader, headers } = session;
    const step = loader.steps[player.index];
    if (!step?.frame) return;
    const needed = !reference();
    if (!needed && (player.playing || session.autoplay)) return;
    if (needed && headerErrors(session) >= 3) return; // said in the status; no request per frame
    const id = step.frame.imageId;
    if (headers.get(id)?.frame || session.asking === id) return;
    headerTimer = window.setTimeout(() => { headerTimer = 0; askHeader(session, id); }, needed ? 0 : SUN_LAPSE_HEADER_DELAY_MS);
  }
  async function askHeader(mine, id) {
    mine.asking = id;
    let entry;
    try {
      const result = await client.imageHeader(id, { signal: mine.controller.signal, timeout: SUN_RETRY_TIMEOUT_MS });
      const image = imageRecordFromHeader(id, result.data);
      const frame = result.data ? imageFrameFromHeader(image, result.data) : null;
      entry = frame?.ok ? { image, frame } : { error: frame?.reason || result.proxyError || 'no header' };
    } catch (error) {
      entry = { error: error?.runtime?.error || error?.message || String(error) };
    }
    if (session !== mine) return;
    if (mine.asking === id) mine.asking = null;
    mine.headers.set(id, entry);
    if (entry.frame) mine.reference = entry;
    draw();
    onChange();
  }
  const headerErrors = (s) => [...s.headers.values()].filter((entry) => entry.error).length;
  const reference = () => session.reference || stillGeometry();

  /** What the stage shows now, or null (the still image): { step, picture, image, frame, exact, playing, state, observedAt }. */
  function view() {
    if (!session) return null;
    const { player, loader, headers } = session;
    const frame = loader.steps[player.index]?.frame;
    const picture = player.bitmap;
    if (!frame || !picture) return null;
    const own = headers.get(frame.imageId);
    const geometry = own?.frame ? own : reference();
    if (!geometry) return null;
    const exact = Boolean(own?.frame);
    return {
      picture, image: geometry.image, frame: geometry.frame, exact, playing: player.playing, headerError: own?.error || null,
      id: frame.imageId, observedAt: frame.observedAt, state: frame.state, width: session.plan.width,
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
    if (step?.frame) {
      const tag = document.createElement('span'); tag.className = 'sun-tag'; tag.textContent = 'observed';
      timeText.append(tag, ` ${utc(step.frame.observedAt)}${step.frame.state === RUNTIME_STATE.STALE ? ' · stale cache' : ''}`);
      cursor.setAttribute('aria-valuetext', `observed ${utc(step.frame.observedAt)}, frame ${player.index + 1} of ${count}`);
    } else timeText.textContent = 'No frame yet.';
    progress.value = sum.ready + sum.missing + sum.failed;
    countText.textContent = `${sum.ready} of ${sum.total} frames · ${(sum.bytes / 1e6).toFixed(1)} MB${sum.missing ? ` · ${sum.missing} without image` : ''}${sum.failed ? ` · ${sum.failed} failed` : ''}`;
    const noHeader = !player.playing && step?.frame && session.headers.get(step.frame.imageId)?.error;
    const message = !reference() && headerErrors(session) ? 'The frames cannot be placed on the disc: no image header could be loaded. The still image stays on screen.'
      : `${session.pickNote || lapseMessage(sum)}${noHeader ? ' No grid: the header of this frame could not be loaded.' : ''}`;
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
      : `${state === 'missing' ? 'No SDO image' : state === 'failed' ? 'The frame could not be loaded' : 'The frame is not loaded yet'} for the ${hm(slot)} UTC step; the ${oneStep ? 'next' : 'nearest'} one is shown.`;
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
