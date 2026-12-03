// LOT 67: the Moon tour adapter. Presets: 'schickard' (0 - 5.10 s of the tour) and 'flight' (5.10 - 8.95 s), one camera path on the
// score clock (the director's cue). The instant is taken once, when the first preset is asked for: the run's own time, or
// the simulated one (?at=).
import { MOON_TIMELINE } from '../moon/moon-camera.js';
import { settle } from './adapter-util.js';

export const MOON_SOURCE_STATUS = Object.freeze({
  moonWacEmp643: 'bundled dataset', moonSldem2015: 'bundled dataset', moonKitGrey: 'bundled dataset',
  earthBlueMarbleLocal: 'bundled dataset', earthCloudsStatic: 'static image, not of this day', earthNightLightsLocal: 'bundled dataset', astronomy: 'computed for the scene time',
});
const STATUS = Object.freeze(Object.fromEntries(Object.entries(MOON_SOURCE_STATUS).map(([id, value]) => [id, Object.freeze({ state: 'ready', value, phase: null, reason: null, updated: null })])));

export function createTourAdapter(api) {
  let scene = null; let preset = null; let started = false; let resumeAfter = false;
  async function apply(p, signal) {
    scene = await api.ready;
    if (signal?.aborted) throw signal.reason;
    if (!scene.date) await scene.setTime(api.simulatedAt ?? new Date());
    const following = preset === 'schickard' && p.id === 'flight' && started;
    preset = p.id;
    if (!following) { started = false; scene.hold(p.id === 'flight' ? MOON_TIMELINE.flightAt : 0); } // else the same path goes on
    await settle(following ? 1 : 3, signal);
    return { ok: true };
  }
  return Object.freeze({
    applyPreset: (p, { signal } = {}) => apply(p, signal),
    setFrameProbe: (probe) => scene?.setFrameProbe(probe),
    setChrome: ({ mode }) => ({ mode, labels: false }), // no interface
    cue(t) { if (t > 100) scene?.release(); else if (scene && preset) { started = true; scene.play(t + (preset === 'flight' ? MOON_TIMELINE.flightAt : 0)); } },
    sourceStatus: () => STATUS,
    scene: () => ({ sceneTime: scene?.date?.toISOString() ?? null, simulated: Boolean(api.simulatedAt), site: scene?.site() ?? null, T: scene?.T ?? null, last: scene?.lastDraw() ?? null }),
    pause() { resumeAfter = started; scene?.pause(); return { ok: true, effect: ['camera'] }; },
    resume() { if (resumeAfter) scene?.play(scene.T); resumeAfter = false; return { ok: true, effect: ['camera'] }; },
    dispose() { scene?.setFrameProbe(null); },
  });
}
