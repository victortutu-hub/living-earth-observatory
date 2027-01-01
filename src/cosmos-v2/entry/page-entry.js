// COS-V2-22: the entrance, on the Cosmos page (living-cosmos-v2.html?entry=...): loaded before the drawing code, and only for an entrance. Until everything the scene needs is there a cover
// stands over the page, black with the Sun where the page itself draws it (app/sun-mark.js), and "You are here"; then the scene is drawn under it, the cover goes, and the time goes on
// (entry-path.js). Whatever fails or is skipped ends in the page itself. The clock runs on the frames of the page: a hidden tab stands still. NOT DEPLOYED.
// ?entry=full | short | light (reduced motion) from the first page; ?entry=1: played here from the Sun on; ?entry=1&t=<seconds>: that moment, still.
import { sunMark } from '../app/sun-mark.js';
import { files } from '../app/start-data.js';
import { ENTRY, MESSAGE, WAIT, createEntryClock, filmedAt, pageAt, waitWords } from './entry-path.js';
import { skipButton } from './skip-button.js';

const FADE_MS = 450; const FREE_MS = 400; const SILENT_MS = 2500; const el = (tag, id, text = '') => { const e = document.createElement(tag); if (id) e.id = id; e.textContent = text; return e; };
const STYLE = `#cv2EntryCover { position: fixed; inset: 0; z-index: 40; background: #000; overflow: hidden; } #cv2EntryCover canvas { position: absolute; left: 0; top: 0; } #cv2EntryWords { position: fixed; left: 50%; top: calc(50% + 62px); transform: translateX(-50%); z-index: 41; width: min(420px, calc(100vw - 40px)); display: flex; flex-direction: column; align-items: center; gap: 14px; text-align: center; font-size: 15px; line-height: 21px; font-weight: 300; color: #eef1ff; pointer-events: none; }
#cv2EntryWords p { margin: 0; } #cv2EntryLine { width: 120px; height: 2px; border-radius: 1px; background: rgba(238, 241, 255, 0.14); opacity: 0; transition: opacity 0.4s; overflow: hidden; } #cv2EntryLine > i { display: block; width: 100%; height: 100%; background: #ffd9a0; transform-origin: 0 50%; transform: scaleX(0); transition: transform 0.3s linear; } #cv2EntrySlow { font-size: 13px; line-height: 19px; color: #b9bfdc; } #cv2EntryWords .cv2-pill { pointer-events: auto; background: rgba(5, 6, 14, 0.66); }
.cv2-entering :is(#cv2Head, #cv2Top, #cv2Bar) { opacity: var(--entry-controls, 0); pointer-events: none; transition: none; } .cv2-entering #cv2Annotations { opacity: var(--entry-controls, 0); } .cv2-entering #cv2Stage { pointer-events: none; } .cv2-entering #cv2Status { visibility: hidden; } .cv2-entering #cv2LightBar { background: none; } .cv2-entering #cv2LightBar > :not(p) { display: none !important; }`;

function createPageEntry() {
  const q = new URLSearchParams(location.search); const filmed = filmedAt(q); const embedded = parent !== window && q.get('embedded') === 'atlas'; const mode = ['short', 'light'].includes(q.get('entry')) ? q.get('entry') : 'full'; const root = document.documentElement; const { body } = document;
  const tell = (step, more = {}) => { if (embedded) parent.postMessage({ type: MESSAGE, step, ...more }, location.origin); };
  const style = el('style', '', STYLE); document.head.append(style); const cover = el('div', 'cv2EntryCover'); const canvas = el('canvas'); const label = el('div'); cover.append(canvas, label);
  const words = el('div', 'cv2EntryWords'); const here = el('p', '', 'You are here'); const line = el('div', 'cv2EntryLine'); line.setAttribute('aria-hidden', 'true'); line.append(el('i')); const slow = el('p', 'cv2EntrySlow'); slow.setAttribute('role', 'status'); const straight = el('button', '', 'Go straight in'); straight.type = 'button'; straight.className = 'cv2-pill'; straight.hidden = true; straight.addEventListener('click', () => skip('straight')); words.append(here, line, slow, straight);
  body.classList.add('cv2-entering'); body.append(cover, words); root.classList.remove('cv2-entry'); const parts = ['cv2Head', 'cv2Top', 'cv2Bar'].map((id) => document.getElementById(id)); for (const e of parts) e.inert = true; const skipper = embedded || filmed !== null ? null : skipButton(document, () => skip('button')); if (skipper) body.append(skipper);
  let on = true; let started = !embedded; let scene = null; let covered = true; let shown = 0; let last = null; let how = null; let bytes = { got: 0, all: 0 }; let asked = 0; let drawn = null; const clock = createEntryClock({ short: mode === 'short' }); const log = []; let frames = 0; let seenAt = performance.now(); let missed = 0;
  const note = (what) => { log.push({ what, ms: Math.round(performance.now()), t: Number(clock.t.toFixed(3)) }); };

  // COS-V2-25: "Skip" stands where the commands come: it goes first. On the first page's side they wait for its answer ('cleared'); should none come, FREE_MS.
  let free = !embedded; let freeAsked = false; const onFree = []; const toStage = () => { if (document.activeElement === body || !document.activeElement) document.getElementById('cv2Stage')?.focus({ preventScroll: true }); };
  function freed() { if (free) return; free = true; toStage(); for (const f of onFree.splice(0)) f(); }
  function skipGoes(then = null) { if (skipper?.isConnected) { skipper.remove(); toStage(); } if (free) { then?.(); return; } if (then) onFree.push(then); if (freeAsked) return; freeAsked = true; tell('controls'); setTimeout(freed, FREE_MS); }

  /** The Sun alone, by the page's own mark. */
  function drawSun(alpha) {
    const w = innerWidth; const h = innerHeight; const ratio = devicePixelRatio || 1; const key = `${w}x${h}:${ratio}:${alpha}`; if (key === drawn) return; drawn = key; canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio); canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
    const ctx = canvas.getContext('2d'); ctx.setTransform(ratio, 0, 0, ratio, 0, 0); ctx.clearRect(0, 0, w, h); if (alpha > 0) label.replaceChildren(sunMark(ctx, { x: w / 2, y: h / 2 }, { width: w, alpha, faded: true })); else label.replaceChildren();
  }
  /** What the scene needs, of the list of the data. There is no first picture to hurry for here: all of it is asked for at once, the small files first. */
  const wanted = files.ready().then((l) => Object.keys(l.files).filter((n) => /^(stars-100|sky-first|sky-100\.bin|points\.bin)/.test(n) || (/^dust-grid/.test(n) && navigator.gpu && q.get('backend') !== 'webgl2')).map((name) => ({ name, bytes: l.files[name].bytes })).sort((a, b) => a.bytes - b.bytes));
  wanted.then((l) => { files.ahead(l.map((x) => x.name).filter((n) => n !== 'sky-first.bin')); }, () => {}); /* sky-first: start-data.js has asked for it */ if (mode !== 'light') import('../app/light-mode.js').catch(() => {});
  /** The bytes that have come and all of them. */
  async function count() { try { const l = await wanted; const come = new Set(files.times.map((x) => x.name)); bytes = { got: l.reduce((s, x) => s + (come.has(x.name) ? x.bytes : 0), 0), all: l.reduce((s, x) => s + x.bytes, 0) }; } catch (_) { /* the page itself says what is missing */ } }
  function say() {
    const { t } = clock; const p = pageAt(t); const w = waitWords(clock.waited, bytes.got, bytes.all); const quiet = mode !== 'full' && !w.sign; words.style.opacity = quiet ? '0' : mode === 'full' ? p.here.toFixed(3) : clock.waiting ? '1' : '0'; line.style.opacity = clock.waiting && w.sign ? '1' : '0';
    if (w.share !== null) line.firstChild.style.transform = `scaleX(${w.share.toFixed(3)})`; if (clock.waiting && w.text) { slow.textContent = w.text; straight.hidden = false; } else if (slow.textContent) { slow.textContent = ''; straight.hidden = true; } body.style.setProperty('--entry-controls', free ? p.controls.toFixed(3) : '0');
  }
  function frame(now) {
    if (!on) return; requestAnimationFrame(frame); const since = last === null ? 0 : (now - last) / 1000; last = now; seenAt = now; frames += 1; if (!started) return;
    if (now - asked > 250 && clock.t >= ENTRY.sun && !clock.done && covered) { asked = now; count(); }
    if (mode === 'light') { clock.step(since); drawSun(1); say(); if (scene) finish('light'); return; }
    // under the cover the scene is drawn for the very moment the cover shows; then the cover goes, and only then the time may go on past the Sun
    if (scene && covered && clock.t >= ENTRY.sun + 0.5) { scene.at(pageAt(clock.t).share); shown += 1; if (shown > 3 && scene.settled()) { cover.remove(); covered = false; clock.allow(); note('uncovered'); tell('seen'); } }
    clock.step(since); const p = pageAt(clock.t); if (clock.t >= ENTRY.skipOut) skipGoes(); if (!free) p.controls = 0; if (covered) drawSun(p.sun); else scene.at(p.share, p.controls); say(); if (clock.done) finish('played');
  }
  /** The end, once, whatever led to it: the page as it is without an entrance. */
  function finish(reason) {
    if (!on) return; on = false; how = reason; note(`end: ${reason}`); clearInterval(watch); const soft = covered || (reason !== 'played' && scene); if (scene) scene.end(!covered && soft); words.remove();
    if (covered) { const over = cover.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, fill: 'forwards' }); cover.style.pointerEvents = 'none'; const gone = () => { cover.remove(); style.remove(); }; over.finished.then(gone, gone); setTimeout(gone, 2 * FADE_MS); }
    skipGoes(() => { body.classList.remove('cv2-entering'); for (const e of parts) e.inert = false; body.style.removeProperty('--entry-controls'); if (!covered) style.remove(); toStage(); tell('done', { how: reason }); });
  }
  function skip(by) { if (on && filmed === null) finish(`skip: ${by}`); }
  addEventListener('keydown', (e) => { if (!on || e.key !== 'Escape' || filmed !== null) return; e.preventDefault(); e.stopImmediatePropagation(); skip('Esc'); }, { capture: true });
  if (embedded) addEventListener('message', (e) => { if (e.origin !== location.origin || e.source !== parent || e.data?.type !== MESSAGE) return; if (e.data.step === 'sun') { started = true; note('sun'); } if (e.data.step === 'skip') skip('host'); if (e.data.step === 'cleared') freed(); });
  // no frame for a while with the tab in sight: the entrance gives way to the page
  const watch = setInterval(() => { if (document.visibilityState !== 'visible') { seenAt = performance.now(); return; } missed = performance.now() - seenAt > SILENT_MS ? missed + 1 : 0; if (missed > 2) finish('no frames'); /* a page that was held for a while draws again before the third look */ }, 500);
  if (filmed !== null) { clearInterval(watch); const p = pageAt(filmed); if (filmed < ENTRY.sun) body.classList.add('cv2-film'); drawSun(p.sun); words.style.opacity = p.here.toFixed(3); body.style.setProperty('--entry-controls', p.controls.toFixed(3)); } else requestAnimationFrame(frame);
  tell('here');
  return {
    get on() { return on; }, /** Nothing of the page is to be seen yet. */ get covers() { return on && covered; }, filmed, mode,
    /** The scene is there: { at(share, controls): draws that moment; settled(): it is on the screen; end(soft): the page as it is. } */
    ready(s) { if (!on) return false; scene = s; note('ready'); return true; },
    /** Something went wrong: the page is shown as it is, with what it says itself. */
    fail(e) { if (!on) return; console.warn(`[Living Cosmos] the entrance gives way to the page: ${e?.message ?? e}`); finish('failed'); },
    /** A filmed moment is under the cover: only the words stay over it. cover: the picture of the cover itself is wanted (before the scene, or to compare). */
    film({ keep = false } = {}) { if (!keep) { cover.remove(); covered = false; } if (filmed >= ENTRY.end) { words.remove(); body.classList.remove('cv2-entering'); } body.dataset.entryFilmed = String(filmed); tell('filmed'); },
    state: () => ({ on, how, t: clock.t, waited: clock.waited, waiting: clock.waiting, covered, started, mode, frames, bytes, log, limitS: WAIT.saidS }),
  };
}
export const entry = createPageEntry();
window.__cosmosEntry = entry;
