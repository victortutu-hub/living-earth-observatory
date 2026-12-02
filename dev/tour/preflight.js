// LOT 59: the pre-flight before Play. One pass through every observatory of the scenario, one module at a time:
// each preset the scenario uses is applied, and the state of every cited source is listed as the captions will
// show it. Also: the EONET event the tour will name (editorialSelection, or the pinned id), the latest past sunrise
// on the Everest summit (computed, written on screen as such), and what Living Earth's "LIVE core-signals-ok" means
// when EONET / the GIBS surface are still pending.
import { loadAstronomyEngine } from '../../src/earth/astronomy-runtime.js';
import { OBSERVATORY_MODULES } from './scenario.js';
import { composeCaption, eonetEventText } from './captions.js';
import { latestEverestSunrise } from './tour-times.js';

export const EARTH_LIVE_NOTE = 'Living Earth publishes LIVE ("core-signals-ok") while a core signal is still pending inside its grace '
  + '(EONET 30 s, GIBS surface 60 s; src/earth/earth-runtime-state.js): pending does not lower the state, only a failure or the end of '
  + 'the grace does (FALLBACK core-timeout). The tour does not read the module runtime for a source: each cited source is shown with '
  + 'its own status, and a pending core signal is shown as "loading (not yet received)", never as LIVE.';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function runPreflight({ scenario, slots, recordedAt = new Date(), onStep = () => {}, eonetWaitMs = 12000 }) {
  const modules = [...new Set(scenario.beats.map((b) => b.module).filter((m) => OBSERVATORY_MODULES.includes(m)))];
  const rows = [];
  let eonet = null;
  let earthRuntime = null;
  for (const module of modules) {
    const slot = slots.create(module);
    try {
      onStep(`${module}: starting`);
      await slot.start();
      const presets = [...new Set(scenario.beats.filter((b) => b.module === module).map((b) => b.preset))];
      for (const preset of presets) {
        onStep(`${module}: ${preset}`);
        const t0 = performance.now();
        const result = await slot.goTo(preset);
        let frame = result.frame;
        if (module === 'living-earth' && result.ok) { // give EONET its time to answer (its grace is 30 s)
          const until = performance.now() + eonetWaitMs;
          while (performance.now() < until && !frame?.scene?.eonet?.chosen) { await wait(1000); frame = await slot.frameState(); }
          eonet = frame?.scene?.eonet || null;
          earthRuntime = { record: frame?.runtime || null, pending: frame?.scene?.runtime?.pending || [], reasons: frame?.scene?.runtime?.reasons || [] };
        }
        const beatsOf = scenario.beats.filter((b) => b.module === module && b.preset === preset);
        const cited = [...new Set(beatsOf.flatMap((b) => b.sources))];
        const caption = composeCaption({ beat: { ...beatsOf[0], sources: cited }, frame, recordedAt });
        rows.push({ module, preset, ok: result.ok, error: result.error || null, readyMs: Math.round(performance.now() - t0), sceneTime: frame?.scene?.sceneTime ?? null, runtime: frame?.runtime ? `${frame.runtime.state} (${frame.runtime.reason || '-'})` : 'none published', sources: caption.sources });
      }
    } catch (error) {
      rows.push({ module, preset: null, ok: false, error: String(error?.message || error), sources: [] });
    } finally {
      await slot.destroy();
    }
  }
  let sunrise = null;
  try { sunrise = latestEverestSunrise(await loadAstronomyEngine(), recordedAt); } catch (error) { sunrise = { iso: null, error: String(error?.message || error) }; }
  return {
    recordedAt: recordedAt.toISOString(),
    rows,
    eonet: eonet ? { ...eonet, caption: eonetEventText(eonet) } : null,
    everestSunrise: sunrise ? { ...sunrise, onScreen: sunrise.iso ? `Latest sunrise on the Everest summit before this recording: ${sunrise.iso.slice(0, 16).replace('T', ' ')} UTC (computed, Astronomy Engine)` : null } : null,
    earthLive: { ...earthRuntime, note: EARTH_LIVE_NOTE },
    ok: rows.every((r) => r.ok),
  };
}
