// LOT 95 (SUN-06): the NOAA active regions on the disc of Living Sun. Pure functions, no DOM, no network.
// Reported: json/solar_regions.json (NOAA SWPC, the records of the Solar Region Summary) and, for the flares,
//   json/edited_events.json, where NOAA names the region of an X-ray flare. A flare without one stays without one.
// The positions of a day D are valid at D 24:00 UTC, not at the hour of the observation: srs.txt says "Locations Valid at
//   13/2400Z", and sunspot_report.json has both (seen at W73 at 01:47, listed at W86). So the record of the current day is
//   a position in the future: it is used only once its time has passed.
// Computed here: the position at the time of the image. The reported distance from the central meridian becomes a Carrington
//   longitude with L0 at the time of the report; the region then drifts in the Carrington frame (14.1844 deg/day) by the
//   differential rotation of small magnetic features, Howard, Harvey & Forgach 1990 (Solar Physics 130, 295), sidereal:
//     omega = 2.894 - 0.428 sin^2(lat) - 0.370 sin^4(lat)  microrad/s
//   Seen from the Earth that is the synodic rate: L0 of the image falls by 14.1844 less the Earth's own motion (0.9856 deg/day
//   on average, 1.02 in early January), so the distance from the central meridian grows by omega less that motion.
//   It is projected with L0 and B0 of the image's own header, as the grid is (projectHeliographic).
//   NOAA gives whole degrees for the middle of the group: the label is as good as that, not better.
import { DAY_MS, swpcTime } from './space-weather.js?v=ins07';
import { projectHeliographic } from './solar-disc-geometry.js';

export const CARRINGTON_DEG_PER_DAY = 14.1844;
export const HOWARD_1990_MICRORAD_S = Object.freeze({ a: 2.894, b: -0.428, c: -0.370 });
export const REPORT_MAX_AGE_MS = 3 * DAY_MS; // the report is daily: an older one means days without an answer
const MICRORAD_S_TO_DEG_DAY = 1e-6 * (180 / Math.PI) * 86_400;
const RAD = Math.PI / 180;
const wrap360 = (deg) => ((deg % 360) + 360) % 360;
const wrap180 = (deg) => wrap360(deg + 180) - 180;

const fail = (what) => { throw new Error(`unexpected SWPC format: ${what}`); };
const whole = (value) => (Number.isFinite(value) ? value : null);
const word = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);

/** NOAA counts with four digits since 2002: 4588 is AR 14588. */
export const regionName = (region) => String(region < 10_000 ? region + 10_000 : region);
/** "N12W34" (west of the central meridian positive). */
export function locationText(latDeg, westDeg) {
  const two = (value) => String(Math.abs(Math.round(value))).padStart(2, '0');
  return `${Math.round(latDeg) < 0 ? 'S' : 'N'}${two(latDeg)}${Math.round(westDeg) < 0 ? 'E' : 'W'}${two(westDeg)}`;
}
const MAGNETIC = Object.freeze({ A: 'alpha (α)', B: 'beta (β)', G: 'gamma (γ)', D: 'delta (δ)', BG: 'beta-gamma (βγ)', BD: 'beta-delta (βδ)', GD: 'gamma-delta (γδ)', BGD: 'beta-gamma-delta (βγδ)' });
/** The Mount Wilson class of the report, in full; a code we do not know stays as NOAA wrote it. */
export const magneticText = (code) => (code ? MAGNETIC[code] || code : null);

/** days: [{ date, validAt, regions }], oldest first. NOAA's longitude counts east positive; here `west` is positive. */
export function compactRegions(json) {
  if (!Array.isArray(json) || !json.length) fail('solar regions');
  const days = new Map();
  for (const r of json) {
    const start = /^\d{4}-\d{2}-\d{2}$/.test(r?.observed_date || '') ? swpcTime(`${r.observed_date}T00:00:00`) : null;
    if (start === null || !Number.isInteger(r.region) || !(Math.abs(r.latitude) <= 90) || !(Math.abs(r.longitude) <= 180)) continue;
    if (!days.has(r.observed_date)) days.set(r.observed_date, { date: r.observed_date, validAt: start + DAY_MS, regions: [] });
    days.get(r.observed_date).regions.push({
      region: r.region, lat: r.latitude, west: -r.longitude, carrington: whole(r.carrington_longitude),
      area: whole(r.area), mcintosh: word(r.spot_class), spots: whole(r.number_spots), magnetic: word(r.mag_class),
      flares: [whole(r.c_xray_events), whole(r.m_xray_events), whole(r.x_xray_events)],
      chance: [whole(r.c_flare_probability), whole(r.m_flare_probability), whole(r.x_flare_probability)],
    });
  }
  if (!days.size) fail('solar region rows');
  return { days: [...days.values()].sort((a, b) => a.validAt - b.validAt) };
}

/** The GOES flares of the edited list for which NOAA names a region: [{ satellite, begin, peak, end, peakClass, region }]. */
export function compactFlareRegions(json) {
  if (!Array.isArray(json) || !json.length) fail('edited events');
  const xray = json.filter((r) => r?.type === 'XRA');
  const rows = xray.map((r) => ({
    satellite: Number(/^G(\d+)$/.exec(r.observatory || '')?.[1] ?? NaN), begin: swpcTime(r.begin_datetime), peak: swpcTime(r.max_datetime), end: swpcTime(r.end_datetime),
    peakClass: /^[ABCMX]\d/.test(r.particulars1 || '') ? r.particulars1 : null, region: Number.isInteger(r.region) ? r.region : null,
  })).filter((r) => r.begin !== null && Number.isFinite(r.satellite));
  if (xray.length && !rows.length) fail('edited event rows');
  return { flares: rows.filter((r) => r.region !== null).sort((a, b) => b.begin - a.begin) };
}

/** The last report valid at or before the scene time, or null. */
export function reportAt(record, sceneMs) {
  const day = (record?.days || []).filter((d) => d.validAt <= sceneMs).at(-1);
  return day && sceneMs - day.validAt <= REPORT_MAX_AGE_MS ? day : null;
}

export function siderealDegPerDay(latDeg) {
  const s2 = Math.sin(latDeg * RAD) ** 2;
  const { a, b, c } = HOWARD_1990_MICRORAD_S;
  return (a + b * s2 + c * s2 * s2) * MICRORAD_S_TO_DEG_DAY;
}
/** Carrington longitude after dtMs of differential rotation. */
export function driftCarrington(lonDeg, latDeg, dtMs) {
  return wrap360(lonDeg + ((siderealDegPerDay(latDeg) - CARRINGTON_DEG_PER_DAY) * dtMs) / DAY_MS);
}

/**
 * The regions of a report at the time of an image.
 * @param {{validAt: number, regions: object[]}} report
 * @param {{ imageMs: number, grid: {b0Deg: number, l0Deg: number}, reportL0Deg?: number|null }} p grid: of the image header;
 *   reportL0Deg: L0 at report.validAt (ephemeris). Without it, NOAA's own Carrington longitude is used.
 * @returns {Array<object>} the records with { lonDeg, westAtImage, location, x, y, onDisc }; x west, y north, in disc radii
 */
export function regionsOnDisc(report, { imageMs, grid, reportL0Deg = null }) {
  return report.regions.map((r) => {
    const start = Number.isFinite(reportL0Deg) ? reportL0Deg + r.west : r.carrington;
    if (start === null) return { ...r, lonDeg: null, westAtImage: null, location: null, x: null, y: null, onDisc: false };
    const lonDeg = driftCarrington(start, r.lat, imageMs - report.validAt);
    const p = projectHeliographic(r.lat, lonDeg, grid, { rotateP: false });
    const westAtImage = wrap180(lonDeg - grid.l0Deg);
    return { ...r, lonDeg, westAtImage, location: locationText(r.lat, westAtImage), x: p.x, y: p.y, onDisc: p.visible };
  });
}

/** The region NOAA gives for a flare of the GOES list: the same satellite and the same begin or peak, else null. */
export function flareRegion(flare, record) {
  return (record?.flares || []).find((e) => e.satellite === flare.satellite && (e.begin === flare.begin || (flare.peak !== null && e.peak === flare.peak)))?.region ?? null;
}
/** The flares NOAA gives to a region, begun before the scene time, newest first; each once (two GOES list the same flare). */
export function flaresOfRegion(record, region, sceneMs) {
  const out = [];
  for (const f of record?.flares || []) {
    if (f.region !== region || f.begin > sceneMs) continue;
    const same = out.findIndex((o) => Math.abs((o.peak ?? o.begin) - (f.peak ?? f.begin)) <= 2 * 60_000);
    if (same < 0) out.push(f); else if (f.satellite < out[same].satellite) out[same] = f;
  }
  return out;
}

/**
 * Places for the labels: beside the marker, without covering another label, another marker or an obstacle. The larger
 * regions choose first; a label without a free place is left out (the marker and the list stay).
 * @param {Array<{x: number, y: number, w: number, h: number, weight?: number}>} items marker position and label size, px
 * @param {{ bounds: {x0: number, y0: number, x1: number, y1: number}, obstacles?: object[], gap?: number, markerRadius?: number }} p
 * @returns {Array<{x0: number, y0: number, x1: number, y1: number}|null>} label boxes, in the order of the items
 */
export function placeLabels(items, { bounds, obstacles = [], gap = 9, markerRadius = 6 }) {
  const placed = items.map(() => null);
  const hit = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
  const markers = items.map(({ x, y }) => ({ x0: x - markerRadius, y0: y - markerRadius, x1: x + markerRadius, y1: y + markerRadius }));
  const order = items.map((_, i) => i).sort((a, b) => (items[b].weight ?? 0) - (items[a].weight ?? 0) || a - b);
  for (const i of order) {
    const { x, y, w, h } = items[i];
    const at = (cx, cy) => ({ x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 });
    const tries = [];
    for (const d of [gap, gap + h, gap + 2 * h]) {
      const dx = d + w / 2; const dy = d + h / 2;
      tries.push(at(x + dx, y), at(x - dx, y), at(x, y - dy), at(x, y + dy), at(x + dx, y - dy), at(x - dx, y - dy), at(x + dx, y + dy), at(x - dx, y + dy));
    }
    placed[i] = tries.find((box) => box.x0 >= bounds.x0 && box.y0 >= bounds.y0 && box.x1 <= bounds.x1 && box.y1 <= bounds.y1
      && !markers.some((m) => hit(box, m)) && !obstacles.some((o) => hit(box, o)) && !placed.some((p) => p && hit(box, p))) || null;
  }
  return placed;
}
