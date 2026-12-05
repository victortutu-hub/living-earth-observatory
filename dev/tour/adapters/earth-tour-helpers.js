// LOT 60: the pure parts of the Living Earth tour adapter (no three.js, testable in Node): the terminator at the equator
// and the EONET event of the tour.
import { editorialSelection } from '../../../src/earth/reel-timeline.js';
import { officialCategoryLabels } from '../../../src/earth/eonet-config.js';

const normLon = (lon) => ((lon + 540) % 360) - 180;

/** The terminator at the equator from the subsolar point: dawn (local 06:00) 90 deg west, dusk 90 deg east. */
export function terminatorAtEquator({ lon, lat }) {
  return { subsolarLon: lon, subsolarLat: lat, dawnLon: normLon(lon - 90), duskLon: normLon(lon + 90) };
}

/** The sunlit longitude nearest to the event (at most 50 deg from the subsolar meridian): the disc is in daylight and the
 *  move to the event that follows stays short. */
export function sunlitLon(subsolarLon, eventLon) {
  const offset = Number.isFinite(eventLon) ? Math.max(-50, Math.min(50, normLon(eventLon - subsolarLon))) : 0;
  return normLon(subsolarLon + offset);
}

/** The GIBS source status from the page's own surface signal (runtimeSignals().surface). The Earth page never writes
 *  'gibs' in the source-status store: the stored record there is only the gateway's initial FALLBACK. The surface is a
 *  static composite (Blue Marble), so it is never "LIVE". Null without the signal (then: status not reported). */
export function gibsStatus(surface, regional = null, observed = null) {
  if (!surface) return null;
  const base = { phase: null, reason: null, updated: null };
  if (viirsShown(observed) && (surface.kind === 'preview' || surface.kind === 'settled')) return { ...base, state: 'ready', value: 'Blue Marble static reference, only where the VIIRS day has no data' }; // LOT 78
  if (surface.kind === 'preview' || surface.kind === 'settled') return { ...base, state: 'ready', value: `Blue Marble static reference${regional && regional.state !== 'off' ? `, regional z${regional.level} (${regional.resident}/${regional.wanted} tiles)` : ''}` };
  if (surface.kind === 'unavailable') return { ...base, state: 'fallback', value: 'FALLBACK', reason: 'surface-fallback' };
  return { ...base, state: 'declared', value: 'loading (not yet received)' };
}

/** LOT 78: is yesterday's VIIRS day on the globe (the page's observedSurface signal)? */
export const viirsShown = (observed) => observed?.source === 'viirs' && observed.kind === 'ready';

/** LOT 78: the VIIRS surface (source gibsViirs), from the page's own signal; not asked for: not in use. */
export function viirsStatus(observed) {
  const base = { phase: null, reason: null, updated: null };
  if (!observed || observed.source !== 'viirs') return { ...base, state: 'declared', value: 'not in use (Blue Marble surface)' };
  if (observed.kind === 'ready') return { ...base, state: 'ready', value: `VIIRS ${observed.date}, ${(observed.coverage * 100).toFixed(1)}% of the globe observed, lighting as captured` };
  if (observed.kind === 'unavailable') return { ...base, state: 'fallback', value: 'FALLBACK', reason: `viirs-unavailable (Blue Marble shown): ${observed.reason || 'no reason'}` };
  return { ...base, state: 'declared', value: 'loading (not yet received)' };
}

/** LOT 61: the Terrarium relief on the globe, from the page's own signal; off = not in use at this distance. */
export function terrainStatus(terrain) {
  const base = { phase: null, reason: null, updated: null };
  if (!terrain || terrain.state === 'off') return { ...base, state: 'declared', value: 'not shown at this distance' };
  if (terrain.state === 'unavailable') return { ...base, state: 'fallback', value: 'FALLBACK', reason: 'relief-detail-fallback (ETOPO shown)' };
  return { ...base, state: 'ready', value: `z${terrain.level} (${terrain.resident}/${terrain.wanted} tiles)` };
}

/** Is the Himalaya in daylight (Sun at least 15 deg up) for a subsolar point? */
export function himalayaSunlit({ lon, lat }, place = { lon: 86.92521, lat: 27.98806 }) {
  const r = Math.PI / 180;
  return Math.sin(lat * r) * Math.sin(place.lat * r) + Math.cos(lat * r) * Math.cos(place.lat * r) * Math.cos((lon - place.lon) * r) > Math.sin(15 * r);
}

/** LOT 77: where the EONET shot opens - the event's direction turned `maxDeg` toward the camera of the shot before (the move
 *  goes on the way it was going), at most the whole angle. Plain vectors (any length); a unit vector out. */
export function approachStart(fromDir, toDir, maxDeg = 20) {
  const n = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  const a = n(toDir); const b = n(fromDir);
  const cos = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
  const angle = Math.acos(cos);
  if (angle < 1e-6) return a;
  const t = Math.min(1, (maxDeg * Math.PI / 180) / angle);
  if (Math.PI - angle < 1e-6) { const side = n(Math.abs(a[1]) < 0.9 ? [a[2], 0, -a[0]] : [1, 0, 0]); const g = t * angle; return n(a.map((x, i) => x * Math.cos(g) + side[i] * Math.sin(g))); }
  const s = Math.sin(angle);
  return n(a.map((x, i) => (Math.sin((1 - t) * angle) / s) * x + (Math.sin(t * angle) / s) * b[i]));
}

/** LOT 76: the event is shown on the live globe at the time of the recording (eonet-event sets the real time): it must be in
 *  daylight then. Sun at least 10 deg up at the event, now and 35 min on (a pre-flight is valid 30 min, the clip ~2 min). */
export const EONET_DAYLIGHT = Object.freeze({ minSunDeg: 10, aheadMin: 35 });

/** LOT 76: the Sun's altitude (deg, refracted) at a place and instant, with Astronomy Engine (`A`: the module the page loads). */
export function sunAltitudeDeg(A, at, lon, lat) {
  const observer = new A.Observer(lat, lon, 0);
  const eq = A.Equator(A.Body.Sun, at, observer, true, true);
  return A.Horizon(at, observer, eq.ra, eq.dec, 'normal').altitude;
}

/** LOT 76: the Sun at a place now and at the end of the window (the lower one decides). */
export function eventDaylight(A, at, { lon, lat }, daylight = EONET_DAYLIGHT) {
  const now = sunAltitudeDeg(A, at, lon, lat);
  const ahead = sunAltitudeDeg(A, new Date(at.getTime() + daylight.aheadMin * 60000), lon, lat);
  return { sunAltDeg: +now.toFixed(1), sunAltAheadDeg: +ahead.toFixed(1), lit: Math.min(now, ahead) >= daylight.minSunDeg };
}

/** The EONET event of the tour: the first of editorialSelection over the page's filtered events (the reel's own
 *  choice), or the pinned id when it is among them. Reads the events from the page's ?debug state (existing hook).
 *  LOT 76: with the Sun (`astronomy`, `at`), the events in daylight first (eventDaylight), then the editorial criteria among them;
 *  none in daylight: the editorial choice, said "night-side" (the pre-flight refuses it). The pinned id is kept as it is. */
export function chooseEonetEvent({ events, pinnedId = null, utils, astronomy = null, at = null, daylight = EONET_DAYLIGHT }) {
  if (!Array.isArray(events) || events.length === 0) return { status: 'no-events', chosen: null, candidates: 0, pinned: pinnedId };
  const pinned = pinnedId ? events.find((e) => e.id === pinnedId) : null;
  // LOT 76: located = a point on the globe (a polygon event's coordinates are rings: NaN here, as the eonet-event preset refuses them)
  const at_ = (e) => { const w = utils.eventLonLat(e); return w && Number.isFinite(w.lon) && Number.isFinite(w.lat) && Math.abs(w.lat) <= 90 ? w : null; };
  const located = events.filter((e) => at_(e));
  const sunOf = new Map();
  if (astronomy && at) for (const e of located) sunOf.set(e, eventDaylight(astronomy, at, at_(e), daylight));
  const lit = located.filter((e) => sunOf.get(e)?.lit);
  const picks = editorialSelection(astronomy && at && lit.length ? lit : located, 3, utils);
  const event = pinned || picks[0] || null;
  if (!event) return { status: 'no-located-event', chosen: null, candidates: events.length, pinned: pinnedId };
  const where = utils.eventLonLat(event);
  const date = event.geometry?.at?.(-1)?.date || event.geometry?.[0]?.date || null;
  const category = utils.eventCategory(event);
  const sun = at_(event) && astronomy && at ? (sunOf.get(event) || eventDaylight(astronomy, at, at_(event), daylight)) : null;
  const status = pinned ? 'pinned' : pinnedId ? 'pin-not-found (editorial choice used)' : !(astronomy && at) ? 'editorial-selection' : lit.length ? 'editorial-selection, in daylight' : 'night-side (no event in daylight)';
  return {
    status,
    chosen: { id: event.id, title: event.title, category, categoryLabel: officialCategoryLabels.get(category) || category, date, lon: where?.lon ?? null, lat: where?.lat ?? null, link: event.link || null, ...(sun || {}) },
    candidates: events.length,
    inDaylight: astronomy && at ? lit.length : null,
    daylight: astronomy && at ? { ...daylight, at: at.toISOString() } : null,
    alternatives: picks.filter((e) => e !== event).map((e) => ({ id: e.id, title: e.title })),
    pinned: pinnedId,
  };
}
