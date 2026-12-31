// TOUR-FIX-02: the EONET events of a run. The page asks NASA again when its kept answer is over 1 minute old (src/earth/earth-data-runtime.js:
// ttl 1 min, three attempts of 15 s), so the answer the pre-flight received was asked for a second time, and a slow NASA left the run
// without events for 47 s. Here: the page's own request has `liveWaitMs`; then the page is told, for the length of one load, that it has
// no network (its own runtime control), and it falls at once to the answer it kept in the pre-flight. Nothing is invented or re-dated:
// it is the page's own stored answer with the time NASA's answer was received, used only while that is at most `maxAgeMin` old.
import { waitUntil } from './adapter-util.js';

// The page does not ask again by itself once its three attempts have failed: here it does, until `limitMs` (the pre-flight: `warmLimitMs`).
export const EONET_ANSWER = Object.freeze({ liveWaitMs: 8000, maxAgeMin: 30, limitMs: 60000, warmLimitMs: 100000 });
const ageMin = (iso, now) => (now - Date.parse(iso ?? '')) / 60000;
export const answerUsable = (iso, now = Date.now(), limits = EONET_ANSWER) => { const age = ageMin(iso, now); return age >= 0 && age <= limits.maxAgeMin; };

/**
 * page: { count(): events in the page, status(): the page's record of the source { state, updated }, load(): its own load of the events,
 * control: { setSimulatedOffline } }. receivedAt: when the pre-flight received its answer (null in the pre-flight itself).
 * -> { ok, from: 'network' | 'pre-flight', receivedAt } or { ok: false, error }.
 */
export async function eventsReady({ page, receivedAt = null, signal, limits = EONET_ANSWER, now = () => Date.now(), until = waitUntil }) {
  const live = () => page.count() > 0 && page.status()?.state === 'live';
  const began = now(); const network = () => ({ ok: true, from: 'network', receivedAt: page.status()?.updated ?? null });
  if (await until(live, limits.liveWaitMs, signal)) return network();
  const again = () => { Promise.resolve(page.load()).catch(() => {}); }; // its end is seen in the page's record
  let lastFailure = null;
  const liveOrAsk = () => { // a load that ended in a failure: asked again, once for each failure
    if (live()) return true;
    const s = page.status();
    if (['offline', 'stale'].includes(s?.state) && s.updated !== lastFailure) { lastFailure = s.updated; again(); }
    return false;
  };
  let why = 'no answer of a pre-flight to use';
  if (answerUsable(receivedAt, now(), limits)) {
    page.control.setSimulatedOffline(true, 'tour: the EONET answer of the pre-flight');
    let failed = null;
    // The load replaces the page's own request, still waiting for NASA; the first one can end with it, empty-handed: once more then.
    try { for (let k = 0; k < 5 && page.count() === 0; k += 1) { if (k) await until(() => false, 100, signal); await page.load(); } } catch (error) { failed = String(error?.message || error); } finally { page.control.setSimulatedOffline(false, 'tour: done'); }
    if (signal?.aborted) throw signal.reason;
    const kept = page.status();
    if (!failed && page.count() > 0 && answerUsable(kept?.updated, now(), limits)) return { ok: true, from: 'pre-flight', receivedAt: kept.updated };
    why = failed ? `the answer of the pre-flight is not in the page's store (${failed})` : page.count() > 0 ? `the kept answer is of ${kept?.updated ?? 'an unknown time'}` : 'the answer of the pre-flight could not be used';
    again(); // the network (that load replaced the page's own)
  } else if (receivedAt) why = `the answer of the pre-flight is over ${limits.maxAgeMin} min old`;
  if (await until(liveOrAsk, Math.max(0, limits.limitMs - (now() - began)), signal)) return network();
  return { ok: false, error: `the EONET events did not arrive within ${Math.round(limits.limitMs / 1000)} s; ${why}` };
}

/** The status of the source for the tour: the reused answer said with the time it was received, never as a new one. */
export function keptAnswerStatus(kept, status) {
  if (kept?.from !== 'pre-flight' || status?.state !== 'stale' || status.updated !== kept.receivedAt) return null;
  return { state: 'ready', value: `answer received ${kept.receivedAt.slice(0, 16).replace('T', ' ')} UTC (pre-flight)`, phase: null, reason: null, updated: kept.receivedAt };
}
