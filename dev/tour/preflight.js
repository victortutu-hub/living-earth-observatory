// LOT 59: the pre-flight before Play. One pass through every observatory of the scenario, one module at a time:
// each preset the scenario uses is applied, and the state of every cited source is listed as the captions will
// show it. Also: the EONET event the tour will name (editorialSelection, or the pinned id), the latest past sunrise
// on the Everest summit (computed, written on screen as such), and what Living Earth's "LIVE core-signals-ok" means
// when EONET / the GIBS surface are still pending.
// LOT 60: it also warms the images, so the run starts from the browser cache: the EONET events first (the
// eonet-event preset needs them), the GIBS surface of Living Earth (until it is no longer pending, within the page's
// 60 s grace), the Sentinel-2 image of the summit and the Terrarium overview tiles of Living Himalaya. What was
// warmed (or not, and why) is reported; the pinned EONET event is the one the run will show.
import { loadAstronomyEngine } from '../../src/earth/astronomy-runtime.js';
import { OBSERVATORY_MODULES } from './scenario.js';
import { chromeOf } from './director.js';
import { composeCaption, eonetEventText } from './captions.js';
import { latestEverestSunrise } from './tour-times.js';

export const EARTH_LIVE_NOTE = 'Living Earth publishes LIVE ("core-signals-ok") while a core signal is still pending inside its grace '
  + '(EONET 30 s, GIBS surface 60 s; src/earth/earth-runtime-state.js): pending does not lower the state, only a failure or the end of '
  + 'the grace does (FALLBACK core-timeout). The tour does not read the module runtime for a source: each cited source is shown with '
  + 'its own status, and a pending core signal is shown as "loading (not yet received)", never as LIVE.';

export const WARM_LIMITS = Object.freeze({ eonetMs: 15000, surfaceMs: 60000, satelliteMs: 45000 });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function pollFrame(slot, until, limitMs) {
  const t0 = performance.now();
  let frame = await slot.frameState();
  while (!until(frame) && performance.now() - t0 < limitMs) { await wait(1000); frame = await slot.frameState(); }
  return { frame, ok: until(frame), ms: Math.round(performance.now() - t0) };
}

export async function runPreflight({ scenario, slots, recordedAt = new Date(), onStep = () => {}, limits = WARM_LIMITS }) {
  const modules = [...new Set(scenario.beats.map((b) => b.module).filter((m) => OBSERVATORY_MODULES.includes(m)))];
  const rows = [];
  const warm = [];
  let eonet = null;
  let earthRuntime = null;
  for (const module of modules) {
    const slot = slots.create(module);
    try {
      onStep(`${module}: starting`);
      await slot.start();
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
        const result = await slot.goTo(preset, chromeOf(beatsOf[0]));
        let frame = result.frame;
        if (module === 'living-himalaya' && result.ok && !['overview', 'everest-sunrise'].includes(preset)) {
          const r = await pollFrame(slot, (f) => f?.scene?.satellite?.shown === true || ['error', 'no-clear'].includes(f?.scene?.satellite?.status), limits.satelliteMs);
          frame = r.frame;
          const s = frame?.scene?.satellite;
          warm.push({ module, what: `Sentinel-2 image (${preset})`, ok: s?.shown === true, ms: r.ms, detail: s ? `status ${s.status}${s.pass ? `, pass ${s.pass}` : ''}${s.reason ? `, ${s.reason}` : ''}` : 'no satellite state' });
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
        const caption = composeCaption({ beat: { ...beatsOf[0], sources: cited }, frame, recordedAt });
        rows.push({ module, preset, ok: result.ok, error: result.error || null, readyMs: Math.round(performance.now() - t0), sceneTime: frame?.scene?.sceneTime ?? null, runtime: frame?.runtime ? `${frame.runtime.state} (${frame.runtime.reason || '-'})` : 'none published', line: caption.line, sources: caption.sources });
      }
      if (module === 'living-earth') {
        const r = await pollFrame(slot, (f) => f?.sources?.find((s) => s.id === 'gibs')?.status?.state === 'ready', limits.surfaceMs);
        const gibs = r.frame?.sources?.find((s) => s.id === 'gibs')?.status || null;
        warm.push({ module, what: 'GIBS surface', ok: r.ok, ms: r.ms, detail: `pending ${JSON.stringify(r.frame?.scene?.runtime?.pending || [])}, GIBS ${gibs ? `${gibs.state} ${gibs.value || ''} ${gibs.reason || ''}`.trim() : 'no status'}` });
        earthRuntime = { record: r.frame?.runtime || null, pending: r.frame?.scene?.runtime?.pending || [], reasons: r.frame?.scene?.runtime?.reasons || [] };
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
    warm,
    eonet: eonet ? { ...eonet, caption: eonetEventText(eonet) } : null,
    everestSunrise: sunrise ? { ...sunrise, onScreen: sunrise.iso ? `Latest sunrise on the Everest summit before this recording: ${sunrise.iso.slice(0, 16).replace('T', ' ')} UTC (computed, Astronomy Engine)` : null } : null,
    earthLive: { ...earthRuntime, note: EARTH_LIVE_NOTE },
    ok: rows.every((r) => r.ok),
  };
}
