// LOT 59: the tour director. Driven by tick(): the page calls it every animation frame with nothing else; the time is
// the score's position (clock.now(), dev/tour/audio-clock.js), never a frame count. Dependencies are injected
// (clock, slot factory, ui) so the timing rules are tested with a manual clock (tests/tour-lot59.test.js).
//
// Rules (owner, LOT 59):
//   - crossfade mode (desktop): the next module starts hidden 4 s before its cut (prepare; a beat's leadSec overrides, LOT 62), crossfades in over
//     >= 1.5 s, then the old one is destroyed. At most 2 observatory slots draw, and 2 only around a crossfade.
//   - LOT 71: a beat with preroll starts with the first one, before the music, and is parked (not drawn) until PARK_SEC before
//     its cut; with `still`, nothing starts or ends in this page during the beat (both stall the GPU process): the module before
//     it, faded out and parked, is destroyed at the first card after it. At most 3 slots exist then.
//   - LOT 73: with scenario.release, nothing starts or ends in this page during the clip: every observatory slot is prepared
//     in the preroll (before the music) and parked until its cut (a match beat waits drawn whole, as before); a module whose
//     beats are over is retired (not drawn, still mounted); from release.at the slots of another process are destroyed one
//     every release.stepSec; a slot of this page's process (slot.inPage) stays retired until the end of the clip (its
//     teardown, 50+ ms on this main thread, measured in LOT 73).
//     At most HOLD_LIVE_SLOTS slots exist.
//   - card mode (phone): no overlap - a neutral card covers the cut, the old module is destroyed, then the next one
//     starts; the card lifts when it is ready.
//   - the same module with another preset: a dip (fade out, goTo, fade in when ready).
//   - a module not ready at its cut: a neutral "loading" card says so, the music goes on, the beat is logged as
//     missed; the module fades in when it becomes ready (logged late).
//   - captions: composed from the scenario and the frame state of each cited source (dev/tour/captions.js), refreshed
//     every second while the beat is on screen.
import { clipEndSec, DEFAULT_CHROME, OBSERVATORY_MODULES } from './scenario.js';
import { composeCaption, creditLines, primaryProblem, rollBlocks, typingPlan } from './captions.js';
import { CONSTELLATION_PORTRAIT, constellationLayout } from './constellation.js';

export const TOUR_TIMING = Object.freeze({ leadSec: 4, crossfadeSec: 1.6, dipSec: 0.6, cardFadeSec: 0.5, refreshSec: 1, destroyGraceSec: 0.2, matchSec: 0.6, matchHoldSec: 1.5 });
export const MAX_LIVE_SLOTS = 3; // 2 that draw, one parked (LOT 71)
export const PARK_SEC = 0.7;
export const HOLD_LIVE_SLOTS = 4; // LOT 73: every module mounted for the whole clip
export const OBSERVATORY_TITLES = Object.freeze({ 'living-earth': 'Living Earth', 'living-himalaya': 'Living Himalaya', 'living-protein': 'Living Protein', moon: 'Moon' });

const isObservatory = (beat) => OBSERVATORY_MODULES.includes(beat?.module);
// LOT 60: every observatory beat asks for its frame: the page's interface hidden unless the scenario says otherwise.
export const chromeOf = (beat) => beat.chrome || DEFAULT_CHROME;
const EPS = 1e-6;

//   - LOT 74 (card:roll last): one typed line per shot (captions.js typingPlan: whole 3 s before the next cut); the roll is built
//     from 3 s before its cut, one block per frame (hidden), shown at the cut; the clip ends at clipEndSec (the roll, then its closing card).
export const ROLL_PREPARE_SEC = 3;
//   - TOUR-FIX-02: preroll() answers for every module prepared in it, not for the first one; `confirm` (dev/tour/readiness.js) may refuse a
//     module whose page answered "ready" without what its shot shows. The page starts the music only when all of them are ready.
export const PREROLL_LIMIT_MS = 120000;

export function createDirector({ scenario, clock, slots, ui, mode = 'crossfade', portrait = false, timing = {}, recordedAt = new Date(), observatories = undefined, simulatedAt = null, shotOn = 'not reported', captureFps = 60, onEvent = () => {}, confirm = null, prerollLimitMs = PREROLL_LIMIT_MS }) {
  const T = { ...TOUR_TIMING, ...timing };
  const beats = scenario.beats;
  const states = beats.map(() => ({ slot: null, prepareAt: null, preparing: false, ready: null, readyAt: null, cutAt: null, shownAt: null, missed: false, lateMs: null, frame: null, error: null, dipAt: null, waitingReveal: false, nextRefresh: null, askedAt: null, settledAt: null, mainLayer: null }));
  const live = new Set();
  const destroyed = new WeakSet();
  const hold = mode === 'crossfade' && scenario.release ? scenario.release : null; // LOT 73
  const slotLimit = mode === 'card' ? 1 : hold ? HOLD_LIVE_SLOTS : MAX_LIVE_SLOTS; // phone: never two modules at once
  const pendingRetire = [];
  let released = false;
  const pendingDestroy = [];
  const events = [];
  let current = -1;
  let phase = 'idle';
  let maxLive = 0;
  let budgetDeferrals = 0;
  const format = portrait ? '9x16' : '16x9';
  const rollIndex = beats.findIndex((b) => b.module === 'card:roll'); // LOT 74
  const documentary = rollIndex === beats.length - 1 && rollIndex >= 0;
  let rollInfo = null;
  const typedLogged = new Set();

  const log = (type, data = {}) => { const e = { t: clock.now(), type, ...data }; events.push(e); onEvent(e); return e; };
  const titleOf = (beat) => OBSERVATORY_TITLES[beat.module] || beat.module;

  // Which beats start a new slot: an observatory beat whose previous beat is another module.
  const needsNewSlot = (i) => isObservatory(beats[i]) && beats[i - 1]?.module !== beats[i].module;
  beats.forEach((b, i) => {
    if (!needsNewSlot(i)) return;
    const at = mode === 'crossfade' ? (b.preroll || hold ? 0 : b.t0 - (b.leadSec ?? T.leadSec)) : b.t0;
    states[i].prepareAt = i === 0 || at <= EPS ? -Infinity : at; // LOT 67: due at the start = in the preroll, before the music
  });

  function trackLive() { maxLive = Math.max(maxLive, live.size); }

  function setCaptionFor(i, frame) {
    const beat = beats[i];
    states[i].frame = frame || states[i].frame;
    if (beat.caption.primary && states[i].frame) { // TOUR-FIX-02: was the main layer on screen, over the whole shot?
      const problem = primaryProblem(beat.caption.primary, states[i].frame); const m = states[i].mainLayer ??= { frames: 0, bad: 0, problem: null };
      m.frames += 1; if (problem) { m.bad += 1; m.problem ??= problem; }
    }
    const c = composeCaption({ beat, frame: states[i].frame, recordedAt, observatories, simulatedAt });
    if (!documentary) { ui.setCaption(c); return; }
    const plan = typingPlan(beat, c.text);
    ui.setCaption({ ...c, at: plan.at, cps: plan.cps });
    if (!typedLogged.has(i)) { typedLogged.add(i); log('typed', { beat: i, at: plan.at, cps: Math.round(plan.cps * 10) / 10, wholeAt: +plan.wholeAt.toFixed(3), cutAt: beat.t1, marginSec: +(beat.t1 - plan.wholeAt).toFixed(3), chars: [...c.text].length }); }
  }

  /** LOT 74: the roll: every source the shown beats cited, the scenario's chapters, over the constellation. */
  function rollFor(i) {
    const beat = beats[i];
    return {
      blocks: rollBlocks({ shown: shownBeats(), credits: scenario.credits, recordedAt, simulatedAt, observatories, shotOn, captureFps }),
      drawing: constellationLayout(observatories, undefined, portrait ? CONSTELLATION_PORTRAIT : undefined),
      final: { title: beat.caption.en, signature: beat.signature || null },
      t0: beat.t0, sec: beat.roll.sec[format], finalSec: beat.roll.finalSec, visibleSec: beat.roll.visibleSec, format,
    };
  }
  function prepareRoll() {
    if (rollInfo || !ui.prepareRoll) return;
    rollInfo = ui.prepareRoll(rollFor(rollIndex)) || {};
    log('roll-prepared', { ...rollInfo });
  }

  function prepare(i) {
    const st = states[i];
    if (st.preparing) return true;
    if (live.size >= slotLimit) {
      if (!st.budgetLogged) { st.budgetLogged = true; budgetDeferrals += 1; log('budget-defer', { beat: i, live: live.size }); }
      return false;
    }
    st.preparing = true;
    st.askedAt = performance.now();
    const slot = slots.create(beats[i].module, beats[i]);
    st.slot = slot;
    live.add(slot);
    trackLive();
    log('prepare', { beat: i, module: beats[i].module, preset: beats[i].preset, live: live.size });
    Promise.resolve()
      .then(() => slot.start())
      .then(() => slot.goTo(beats[i].preset, chromeOf(beats[i])))
      .then((result) => (confirm ? confirm({ slot, beat: beats[i], result }) : result))
      .then((result) => onReady(i, result), (error) => onReady(i, { ok: false, error: String(error?.message || error), frame: null }));
    return true;
  }

  function onReady(i, result) {
    const st = states[i];
    if (phase === 'ended' || phase === 'stopped') return;
    st.ready = result;
    st.settledAt = performance.now();
    st.readyAt = clock.now();
    st.frame = result.frame || null;
    if (!result.ok) st.error = result.error;
    log(result.ok ? 'ready' : 'not-ready', { beat: i, error: result.error || null });
    if ((beats[i].preroll || (hold && !beats[i].match)) && mode === 'crossfade' && current < i && !(st.readyAt > beats[i].t0 - PARK_SEC)) { st.parked = true; st.slot.park?.(true); }
    if (st.waitingReveal && i === current) reveal(i, { late: true });
  }

  /** LOT 61: the beat's own time on the score clock, for a preset that plays with the music (sent at the cut, then every
   *  refresh so it cannot drift). */
  function cue(i) {
    Promise.resolve(states[i].slot?.cue?.(clock.now() - beats[i].t0)).catch((error) => log('cue-failed', { beat: i, error: String(error?.message || error) }));
  }

  function scheduleDestroy(slot, at, gradual = false) {
    if (!slot || destroyed.has(slot) || pendingDestroy.some((d) => d.slot === slot)) return;
    if (hold) { if (!pendingRetire.some((d) => d.slot === slot)) pendingRetire.push({ slot, at }); return; } // LOT 73: retired, not destroyed
    pendingDestroy.push({ slot, at, gradual });
  }

  /** LOT 73: a module whose beats are over is not drawn any more (still mounted); from release.at the slots go one by one. */
  function retireAndRelease(now) {
    for (let k = pendingRetire.length - 1; k >= 0; k--) {
      if (now + EPS < pendingRetire[k].at) continue;
      const { slot } = pendingRetire.splice(k, 1)[0];
      slot.retire?.();
      log('retire', { module: slot.module });
    }
    if (released || now + EPS < hold.at) return;
    released = true;
    const done = [...live].filter((s) => !states.some((st, i) => i >= current && st.slot === s && isObservatory(beats[i])));
    done.forEach((slot) => { pendingRetire.splice(0, pendingRetire.length, ...pendingRetire.filter((d) => d.slot !== slot)); slot.retire?.(); });
    const order = done.filter((s) => !s.inPage); // this page's own: at end()
    order.forEach((slot, k) => pendingDestroy.push({ slot, at: hold.at + k * hold.stepSec, gradual: false }));
    log('release', { slots: order.map((s) => s.module), atEnd: done.filter((s) => s.inPage).map((s) => s.module) });
  }

  function destroyDue(now) {
    for (let k = pendingDestroy.length - 1; k >= 0; k--) {
      if (now + EPS < pendingDestroy[k].at) continue;
      const { slot, gradual } = pendingDestroy.splice(k, 1)[0];
      destroyed.add(slot);
      live.delete(slot);
      log('destroy', { module: slot.module, live: live.size });
      Promise.resolve(slot.destroy({ gradual })).catch((error) => log('destroy-failed', { module: slot.module, error: String(error?.message || error) }));
    }
  }

  function previousSlot(i) {
    for (let k = i - 1; k >= 0; k--) if (states[k].slot) return destroyed.has(states[k].slot) ? null : states[k].slot;
    return null;
  }

  /** The beat's module on screen (its frame ready): fade it in, caption it. */
  function reveal(i, { late = false } = {}) {
    const st = states[i];
    st.waitingReveal = false;
    if (!st.ready.ok) {
      ui.showCard({ kind: 'unavailable', lines: [titleOf(beats[i]), `not shown: ${st.ready.error}`] }, T.cardFadeSec);
      log('unavailable', { beat: i, error: st.ready.error });
      return;
    }
    const fade = mode === 'card' ? T.cardFadeSec : beats[i].match ? T.matchSec : T.crossfadeSec;
    st.slot.setVisible(1, mode === 'card' ? 0 : fade);
    if (ui.cardShown()) ui.hideCard(fade);
    st.shownAt = clock.now();
    if (late) { st.lateMs = Math.round((st.shownAt - beats[i].t0) * 1000); log('late-ready', { beat: i, lateMs: st.lateMs }); }
    setCaptionFor(i, st.ready.frame);
    st.nextRefresh = st.shownAt + T.refreshSec;
    cue(i);
  }

  function cut(i, now) {
    const beat = beats[i];
    const st = states[i];
    const prev = states[i - 1];
    st.cutAt = now;
    log('cut', { beat: i, module: beat.module, preset: beat.preset, transition: beat.transition, t0: beat.t0, deviationMs: Math.round((now - beat.t0) * 1000) });

    if (i === 0) {
      if (isObservatory(beat)) { if (st.ready) reveal(0); else { st.missed = true; st.waitingReveal = true; ui.showCard({ kind: 'loading', lines: [titleOf(beat), 'loading — not ready at 0.0 s'] }, 0); log('missed', { beat: 0 }); } }
      else ui.showCard(cardFor(i), 0);
      return;
    }

    if (beat.transition === 'none') {
      st.slot = prev.slot; st.ready = prev.ready; st.frame = prev.frame; st.shownAt = now;
      if (st.slot && st.ready?.ok) { setCaptionFor(i, prev.frame); st.nextRefresh = now; }
      return;
    }

    if (beat.transition === 'dip') {
      st.slot = prev.slot;
      ui.setCaption(null);
      st.slot?.setVisible(0, T.dipSec);
      st.dipAt = now + T.dipSec;
      return;
    }

    if (beat.transition === 'move') { // LOT 60: the same module, the camera moves on screen (no fade)
      st.slot = prev.slot;
      ui.setCaption(null);
      st.dipAt = now;
      st.noFade = true;
      return;
    }

    // crossfade: another module or a card.
    ui.setCaption(null);
    const old = previousSlot(i);
    if (beat.module === 'card:roll') { // LOT 74: the roll fades in by itself (its own clock), over the old view
      prepareRoll();
      if (old) { old.setVisible(0, T.crossfadeSec); scheduleDestroy(old, now + T.crossfadeSec + T.destroyGraceSec); }
      st.shownAt = now;
      return;
    }
    if (!isObservatory(beat)) {
      ui.showCard(cardFor(i), mode === 'card' ? T.cardFadeSec : T.crossfadeSec);
      if (old) { old.setVisible(0, T.crossfadeSec); scheduleDestroy(old, now + T.crossfadeSec + T.destroyGraceSec); }
      st.shownAt = now;
      return;
    }
    if (mode === 'card') {
      ui.showCard({ kind: 'neutral', lines: [titleOf(beat)] }, T.cardFadeSec);
      if (old) scheduleDestroy(old, now + T.cardFadeSec + T.destroyGraceSec);
      st.waitingReveal = true; // prepare() starts once the old slot is gone; reveal on ready
      return;
    }
    if (st.ready?.ok) {
      reveal(i);
      if (old && beat.match) scheduleDestroy(old, now + T.matchSec + T.matchHoldSec, true); // LOT 67: whole beneath the new view; LOT 68: removed clear of the crossfade
      else if (old) {
        const card = beat.still ? beats.find((b) => b.t0 > beat.t0 && !isObservatory(b)) : null;
        old.setVisible(0, T.crossfadeSec);
        scheduleDestroy(old, card ? card.t0 + T.crossfadeSec + 1.5 : now + T.crossfadeSec + T.destroyGraceSec); // LOT 71: clear of the slot that the card itself ends
      }
      return;
    }
    // Not ready at the cut: declared loading card, the music goes on.
    st.missed = !st.ready; // a ready-but-failed module is "unavailable", not "missed"
    if (st.ready && !st.ready.ok) { reveal(i); }
    else {
      st.waitingReveal = true;
      ui.showCard({ kind: 'loading', lines: [titleOf(beat), `loading — not ready at ${beat.t0.toFixed(1)} s`] }, T.cardFadeSec);
      log('missed', { beat: i });
    }
    if (old) { old.setVisible(0, T.cardFadeSec); scheduleDestroy(old, now + T.cardFadeSec + T.destroyGraceSec); }
  }

  function shownBeats() {
    return beats.map((beat, i) => ({ beat, frame: states[i].frame, shown: states[i].shownAt !== null && isObservatory(beat) }))
      .filter((x) => x.shown);
  }

  function cardFor(i) {
    const beat = beats[i];
    const { line } = composeCaption({ beat, recordedAt, observatories, simulatedAt });
    if (beat.module === 'card:end') {
      return { kind: 'end', lines: [line], signature: beat.signature || null, credits: creditLines({ shown: shownBeats(), score: scenario.credits.score, recordedAt, simulatedAt, grouped: portrait }) };
    }
    return { kind: 'constellation', drawing: constellationLayout(observatories, undefined, portrait ? CONSTELLATION_PORTRAIT : undefined), lines: [line] };
  }

  function refresh(i, now) {
    const st = states[i];
    if (!st.slot || st.nextRefresh === null || now < st.nextRefresh || !st.ready?.ok) return;
    st.nextRefresh = now + T.refreshSec;
    cue(i);
    Promise.resolve(st.slot.frameState()).then((frame) => {
      if (current !== i || phase !== 'playing' || !frame) return;
      const before = JSON.stringify(composeCaption({ beat: beats[i], frame: st.frame, recordedAt, observatories }).sources);
      setCaptionFor(i, frame);
      const after = JSON.stringify(composeCaption({ beat: beats[i], frame, recordedAt, observatories }).sources);
      if (before !== after) log('source-change', { beat: i, sources: JSON.parse(after).map((s) => s.text) });
    }, (error) => log('refresh-failed', { beat: i, error: String(error?.message || error) }));
  }

  function tick() {
    if (phase !== 'playing') return;
    const now = clock.now();
    if (now === null) return;
    if (hold) retireAndRelease(now);
    destroyDue(now);
    beats.forEach((b, i) => {
      const st = states[i];
      if (st.prepareAt !== null && !st.preparing && now + EPS >= st.prepareAt && (mode === 'crossfade' || i <= current)) prepare(i);
      if (st.parked && now + EPS >= b.t0 - PARK_SEC) { st.parked = false; st.slot.park?.(false); }
      if (st.dipAt !== null && now + EPS >= st.dipAt && !st.dipStarted) {
        st.dipStarted = true;
        Promise.resolve(st.slot.goTo(b.preset, chromeOf(b))).then((result) => {
          st.ready = result; st.readyAt = clock.now(); st.frame = result.frame || null; if (!result.ok) st.error = result.error;
          log(result.ok ? 'ready' : 'not-ready', { beat: i, error: result.error || null });
          if (current !== i || phase !== 'playing') return;
          if (!result.ok) { ui.showCard({ kind: 'unavailable', lines: [titleOf(b), `not shown: ${result.error}`] }, T.cardFadeSec); return; }
          if (ui.cardShown()) ui.hideCard(T.dipSec); // LOT 67: the card of a preset that could not be shown
          if (!st.noFade) st.slot.setVisible(1, T.dipSec);
          st.shownAt = clock.now(); setCaptionFor(i, result.frame); st.nextRefresh = st.shownAt + T.refreshSec;
        }, (error) => { st.error = String(error?.message || error); log('not-ready', { beat: i, error: st.error }); });
      }
    });
    if (documentary && mode === 'crossfade' && now + EPS >= beats[rollIndex].t0 - ROLL_PREPARE_SEC) prepareRoll();
    while (current + 1 < beats.length && now + EPS >= beats[current + 1].t0) { current += 1; cut(current, now); }
    if (current >= 0) refresh(current, now);
    if (now + EPS >= clipEndSec(scenario, format)) end('completed'); // LOT 63: the end card is held in silence; LOT 74: the roll
  }

  function end(reason) {
    if (phase === 'ended' || phase === 'stopped') return;
    phase = reason === 'completed' ? 'ended' : 'stopped';
    ui.setCaption(null);
    // LOT 73: at the end of the clip the slots of this page's process are kept (retired) until dispose(), after the recording.
    const keep = hold && reason === 'completed';
    for (const slot of [...live]) { if (keep && slot.inPage) { slot.retire?.(); continue; } live.delete(slot); destroyed.add(slot); Promise.resolve(slot.destroy()).catch(() => {}); }
    pendingDestroy.length = 0;
    log('end', { reason, kept: [...live].map((s) => s.module) });
  }

  /** LOT 73: destroys what end() kept; the page calls it once the recording is stopped (and stop() calls it). */
  function dispose() {
    for (const slot of [...live]) { live.delete(slot); destroyed.add(slot); Promise.resolve(slot.destroy()).catch(() => {}); }
  }

  /** TOUR-FIX-02: the modules of the preroll, one row each: ready, loading (seconds so far) or failed (the reason). */
  const prerollRows = () => states.flatMap((s, i) => (s.prepareAt !== -Infinity ? [] : [{
    module: beats[i].module, preset: beats[i].preset, title: titleOf(beats[i]), state: !s.ready ? 'loading' : s.ready.ok ? 'ready' : 'failed',
    error: s.ready && !s.ready.ok ? s.ready.error : null, seconds: s.askedAt === null ? 0 : ((s.settledAt ?? performance.now()) - s.askedAt) / 1000,
  }]));

  return Object.freeze({
    prerollRows,
    /** Before the music: the first beat's module is started and shown, so t = 0 has a frame; the modules due at the start too.
     *  -> { ok, error, rows }: ok only when every one of them is ready (TOUR-FIX-02). */
    async preroll() {
      phase = 'preroll';
      if (!isObservatory(beats[0])) return { ok: true, error: null, rows: [] };
      const due = states.map((s, i) => i).filter((i) => states[i].prepareAt === -Infinity);
      for (const i of due) prepare(i);
      const st = states[0];
      for (let k = 0; phase === 'preroll' && k < prerollLimitMs / 50 && due.some((i) => states[i].preparing && !states[i].ready); k++) await new Promise((r) => setTimeout(r, 50));
      if (phase !== 'preroll') return { ok: false, error: 'stopped', rows: prerollRows() };
      if (st.ready?.ok) st.slot.setVisible(1, 0);
      if (documentary && ui.warmRoll) log('roll-warmed', await ui.warmRoll({ drawing: rollFor(rollIndex).drawing, format })); // LOT 74
      const rows = prerollRows().map((r) => (r.state === 'loading' ? { ...r, error: `not ready within ${Math.round(prerollLimitMs / 1000)} s` } : r));
      const bad = rows.filter((r) => r.state !== 'ready');
      return { ok: bad.length === 0, error: bad.length ? bad.map((r) => `${r.title}: ${r.error}`).join('; ') : null, rows };
    },
    start() { phase = 'playing'; log('start'); },
    tick,
    async pause() { await clock.pause(); for (const slot of live) await slot.pause?.(); log('pause'); },
    async resume() { for (const slot of live) await slot.resume?.(); await clock.resume(); log('resume'); },
    stop: () => { end('stopped'); dispose(); },
    dispose,
    get phase() { return phase; },
    get current() { return current; },
    get liveSlots() { return live.size; },
    /** Per-beat timing and the run's figures. */
    report() {
      const rows = beats.map((b, i) => {
        const s = states[i];
        return { beat: i, module: b.module, preset: b.preset, transition: b.transition, t0: b.t0, t1: b.t1,
          prepareAt: s.prepareAt === -Infinity ? 'preroll' : s.prepareAt, readyAt: s.readyAt, cutAt: s.cutAt,
          deviationMs: s.cutAt === null ? null : Math.round((s.cutAt - b.t0) * 1000), shownAt: s.shownAt,
          missed: s.missed, lateMs: s.lateMs, error: s.error, mainLayer: s.mainLayer, ...(b.preset === 'eonet-event' ? { eonet: s.frame?.scene?.eonet?.chosen?.id ?? null, eonetAnswer: s.frame?.scene?.eonetAnswer ?? null } : {}) };
      });
      const devs = rows.filter((r) => r.deviationMs !== null).map((r) => Math.abs(r.deviationMs));
      return { mode, timing: T, release: hold, format, clipEndSec: clipEndSec(scenario, format), roll: (ui.roll?.()?.measure && { ...ui.roll().measure, lightTimes: ui.roll().lightTimes() }) || rollInfo, rows, maxAbsCutDeviationMs: devs.length ? Math.max(...devs) : null, maxLiveSlots: maxLive, budgetDeferrals, missedBeats: rows.filter((r) => r.missed).map((r) => r.beat), events: [...events] };
    },
  });
}
