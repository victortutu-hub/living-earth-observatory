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
export function gibsStatus(surface, regional = null) {
  if (!surface) return null;
  const base = { phase: null, reason: null, updated: null };
  if (surface.kind === 'preview' || surface.kind === 'settled') return { ...base, state: 'ready', value: `Blue Marble static reference${regional && regional.state !== 'off' ? `, regional z${regional.level} (${regional.resident}/${regional.wanted} tiles)` : ''}` };
  if (surface.kind === 'unavailable') return { ...base, state: 'fallback', value: 'FALLBACK', reason: 'surface-fallback' };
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

/** The EONET event of the tour: the first of editorialSelection over the page's filtered events (the reel's own
 *  choice), or the pinned id when it is among them. Reads the events from the page's ?debug state (existing hook). */
export function chooseEonetEvent({ events, pinnedId = null, utils }) {
  if (!Array.isArray(events) || events.length === 0) return { status: 'no-events', chosen: null, candidates: 0, pinned: pinnedId };
  const pinned = pinnedId ? events.find((e) => e.id === pinnedId) : null;
  const picks = editorialSelection(events, 3, utils).filter((e) => utils.eventLonLat(e));
  const event = pinned || picks[0] || null;
  if (!event) return { status: 'no-located-event', chosen: null, candidates: events.length, pinned: pinnedId };
  const where = utils.eventLonLat(event);
  const date = event.geometry?.at?.(-1)?.date || event.geometry?.[0]?.date || null;
  const category = utils.eventCategory(event);
  return {
    status: pinned ? 'pinned' : pinnedId ? 'pin-not-found (editorial choice used)' : 'editorial-selection',
    chosen: { id: event.id, title: event.title, category, categoryLabel: officialCategoryLabels.get(category) || category, date, lon: where?.lon ?? null, lat: where?.lat ?? null, link: event.link || null },
    candidates: events.length,
    alternatives: picks.filter((e) => e !== event).map((e) => ({ id: e.id, title: e.title })),
    pinned: pinnedId,
  };
}
