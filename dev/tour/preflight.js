// LOT 59: the pre-flight before Play. One pass through every observatory of the scenario, one module at a time:
// each preset the scenario uses is applied, and the state of every cited source is listed as the captions will
// show it. Also: the EONET event the tour will name (editorialSelection, or the pinned id) and what Living Earth's "LIVE core-signals-ok" means
// when EONET / the GIBS surface are still pending.
// LOT 60: it also warms the images, so the run starts from the browser cache: the EONET events first (the
// eonet-event preset needs them), the GIBS surface of Living Earth (until it is no longer pending, within the page's
// 60 s grace), the Sentinel-2 image of the summit and the Terrarium overview tiles of Living Himalaya. What was
// warmed (or not, and why) is reported; the pinned EONET event is the one the run will show.
import { OBSERVATORY_MODULES } from './scenario.js';
import { chromeOf } from './director.js';
import { composeCaption, eonetEventText } from './captions.js';

export const EARTH_LIVE_NOTE = 'Living Earth publishes LIVE ("core-signals-ok") while a core signal is still pending inside its grace '
  + '(EONET 30 s, GIBS surface 60 s; src/earth/earth-runtime-state.js): pending does not lower the state, only a failure or the end of '
  + 'the grace does (FALLBACK core-timeout). The tour does not read the module runtime for a source: each cited source is shown with '
  + 'its own status, and a pending core signal is shown as "loading (not yet received)", never as LIVE.';

export const WARM_LIMITS = Object.freeze({ eonetMs: 15000, surfaceMs: 60000, satelliteMs: 45000 });
// LOT 75: every step that could wait for ever has a deadline, so the pre-flight always ends with a report (LOT 73 f6 / f6b hung in
// it). A start covers the module host and the tour listener (30 s); a preset its ready (90 s, tour-client.js) and the warm polls.
export const STEP_LIMITS = Object.freeze({ startMs: 120000, presetMs: 150000, destroyMs: 20000 });

/** Rejects with "<label>: not done within N s" if the promise has not settled by then. */
export function withDeadline(promise, ms, label, { setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let timer = null;
  const late = new Promise((_, reject) => { timer = setTimer(() => reject(new Error(`${label}: not done within ${Math.round(ms / 1000)} s`)), ms); });
  return Promise.race([promise, late]).finally(() => clearTimer(timer));
}

/** LOT 75: no recording without a pre-flight of this page that found everything ready, done less than 30 min ago (the warmed
 *  images and the pinned EONET event go stale). The reason when refused, else null. */
export const PREFLIGHT_MAX_AGE_MIN = 30;
export function recordingRefusal(report, at = new Date()) {
  if (!report) return 'run the pre-flight first';
  if (!report.ok) return `the pre-flight found something not ready: ${(report.missing || ['unknown']).join('; ')}`;
  const ageMin = (at.getTime() - new Date(report.finishedAt || report.recordedAt).getTime()) / 60000;
  if (!(ageMin <= PREFLIGHT_MAX_AGE_MIN)) return `the pre-flight is ${Math.round(ageMin)} min old (at most ${PREFLIGHT_MAX_AGE_MIN}): run it again`;
  return null;
}

/** LOT 75: what is not ready, one sentence per item (a preset not shown, an image or a feed not warmed). */
export function missingOf({ rows, warm }) {
  return [
    ...rows.filter((r) => !r.ok).map((r) => `${r.module}${r.preset ? ` ${r.preset}` : ''}: ${r.error || 'not ready'}`),
    ...warm.filter((w) => !w.ok).map((w) => `${w.module} ${w.what}: ${w.detail || 'not ready'}`),
  ];
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function pollFrame(slot, until, limitMs) {
  const t0 = performance.now();
  let frame = await slot.frameState();
  while (!until(frame) && performance.now() - t0 < limitMs) { await wait(1000); frame = await slot.frameState(); }
  return { frame, ok: until(frame), ms: Math.round(performance.now() - t0) };
}

export async function runPreflight({ scenario, slots, recordedAt = new Date(), simulatedAt = null, onStep: report = () => {}, limits = WARM_LIMITS, stepLimits = STEP_LIMITS, now = () => performance.now() }) {
  const began = now();
  const steps = []; // LOT 75: where the time went (ms from the start), and where it stopped if it did
  const onStep = (text) => { steps.push({ ms: Math.round(now() - began), text }); report(text); };
  const modules = [...new Set(scenario.beats.map((b) => b.module).filter((m) => OBSERVATORY_MODULES.includes(m)))];
  const rows = [];
  const warm = [];
  let eonet = null;
  let earthRuntime = null;
  for (const module of modules) {
    const slot = slots.create(module);
    try {
      onStep(`${module}: starting`);
      await withDeadline(slot.start(), stepLimits.startMs, `${module}: start`);
      onStep(`${module}: started`);
      if (module === 'living-earth') {
        const r = await pollFrame(slot, (f) => Boolean(f?.scene?.eonet?.chosen), limits.eonetMs);
        eonet = r.frame?.scene?.eonet || null;
        warm.push({ module, what: 'EONET events', ok: r.ok, ms: r.ms, detail: eonet ? `${eonet.candidates} events, ${eonet.status}` : 'none' });
      }
      const presets = [...new Set(scenario.beats.filter((b) => b.module === module).map((b) => b.preset))];
      for (const preset of presets) {
        onStep(`${module}: ${preset}`);
        const beatsOf = scenario.beats.filter((b) => b.module === module && b.preset === preset);
        const t0 = performance.now();
        const result = await withDeadline(slot.goTo(preset, chromeOf(beatsOf[0])), stepLimits.presetMs, `${module} ${preset}`);
        let frame = result.frame;
        if (module === 'living-himalaya' && result.ok && preset !== 'overview') {
          const r = await pollFrame(slot, (f) => f?.scene?.satellite?.shown === true || ['error', 'no-clear'].includes(f?.scene?.satellite?.status), limits.satelliteMs);
          frame = r.frame;
          const s = frame?.scene?.satellite;
          warm.push({ module, what: `Sentinel-2 image (${preset})`, ok: s?.shown === true, ms: r.ms, detail: s ? `status ${s.status}${s.pass ? `, pass ${s.pass}` : ''}${s.reason ? `, ${s.reason}` : ''}` : 'no satellite state' });
        }
        if (preset === 'everest-observed' && result.ok) { // LOT 71
          const image = frame?.scene?.image;
          warm.push({ module, what: 'Sentinel-2 10 m bands', ok: image?.res === 10, ms: image?.ms ?? null, detail: image?.error || `${image?.res} m shown` });
        }
        if (module === 'living-himalaya' && result.ok && preset === 'overview') {
          warm.push({ module, what: 'Terrarium overview tiles', ok: frame?.scene?.overviewIdle === true, ms: 0, detail: `overviewIdle ${frame?.scene?.overviewIdle}` });
        }
        if (preset === 'himalaya-descent' && result.ok) { // LOT 61: the regional tiles of the descent
          const active = (s) => s?.state === 'active';
          const r = await pollFrame(slot, (f) => active(f?.scene?.regional) && active(f?.scene?.terrain), limits.satelliteMs);
          frame = r.frame;
          const d = (s) => (s ? `${s.state} z${s.level} ${s.resident}/${s.wanted}` : 'no state');
          warm.push({ module, what: 'Himalaya regional tiles (Blue Marble, Terrarium)', ok: r.ok, ms: r.ms, detail: `Blue Marble ${d(frame?.scene?.regional)}, Terrarium ${d(frame?.scene?.terrain)}` });
        }
        const cited = [...new Set(beatsOf.flatMap((b) => b.sources))];
        const caption = composeCaption({ beat: { ...beatsOf[0], sources: cited }, frame, recordedAt, simulatedAt });
        rows.push({ module, preset, ok: result.ok, error: result.error || null, readyMs: Math.round(performance.now() - t0), sceneTime: frame?.scene?.sceneTime ?? null, runtime: frame?.runtime ? `${frame.runtime.state} (${frame.runtime.reason || '-'})` : 'none published', line: caption.line, sources: caption.sources });
      }
      if (module === 'living-earth') {
        const r = await pollFrame(slot, (f) => f?.sources?.find((s) => s.id === 'gibs')?.status?.state === 'ready', limits.surfaceMs);
        const gibs = r.frame?.sources?.find((s) => s.id === 'gibs')?.status || null;
        warm.push({ module, what: 'GIBS surface', ok: r.ok, ms: r.ms, detail: `pending ${JSON.stringify(r.frame?.scene?.runtime?.pending || [])}, GIBS ${gibs ? `${gibs.state} ${gibs.value || ''} ${gibs.reason || ''}`.trim() : 'no status'}` });
        earthRuntime = { record: r.frame?.runtime || null, pending: r.frame?.scene?.runtime?.pending || [], reasons: r.frame?.scene?.runtime?.reasons || [] };
      }
    } catch (error) {
      onStep(`${module}: failed (${String(error?.message || error)})`);
      rows.push({ module, preset: null, ok: false, error: String(error?.message || error), sources: [] });
    } finally {
      try { await withDeadline(slot.destroy(), stepLimits.destroyMs, `${module}: destroy`); onStep(`${module}: destroyed`); } catch (error) {
        onStep(`${module}: ${String(error?.message || error)}`);
        warm.push({ module, what: 'teardown', ok: false, ms: stepLimits.destroyMs, detail: String(error?.message || error) });
      }
    }
  }
  const missing = missingOf({ rows, warm });
  return {
    recordedAt: recordedAt.toISOString(),
    rows,
    warm,
    eonet: eonet ? { ...eonet, caption: eonetEventText(eonet) } : null,
    earthLive: { ...earthRuntime, note: EARTH_LIVE_NOTE },
    // LOT 75: ready only if every preset was shown and everything was warmed; else the list of what is missing (no recording)
    ok: missing.length === 0,
    missing,
    steps,
    durationMs: Math.round(now() - began),
    finishedAt: new Date(recordedAt.getTime() + (now() - began)).toISOString(),
  };
}
