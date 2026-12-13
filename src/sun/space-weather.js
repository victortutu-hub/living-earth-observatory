// LOT 90 (SUN-04): the NOAA SWPC products as compact records, and what they say at a scene time. Pure functions, no DOM,
// no network. A compactor throws on an unexpected format: the request then counts as failed and nothing is cached.
// Provenance: observed (GOES X-rays and flares, the solar wind at L1, finished Kp intervals), predicted (NOAA
// probabilities and Kp forecast; NOAA's "estimated" intervals keep that word), computed here (travel time).

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
export const KP_INTERVAL_MS = 3 * HOUR_MS;
export const SWPC_HISTORY_MS = 7 * DAY_MS; // what SWPC keeps in these products
export const L1_DISTANCE_KM = 1_500_000; // mean Sun-Earth L1 distance from the Earth, rounded
const XRAY_GAP_MS = 10 * 60_000;
const WIND_GAP_MS = 20 * 60_000;

const fail = (what) => { throw new Error(`unexpected SWPC format: ${what}`); };
const num = (value) => { const n = value === null || value === '' || value === undefined ? NaN : Number(value); return Number.isFinite(n) ? n : null; };
/** SWPC times are UTC; some products leave out the Z. */
export function swpcTime(value) {
  if (typeof value !== 'string') return null;
  const iso = value.trim().replace(' ', 'T');
  const ms = Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(iso) ? iso : `${iso}Z`);
  return Number.isFinite(ms) ? ms : null;
}
const rowsOf = (json, what) => (Array.isArray(json) && json.length ? json : fail(what));

export function compactScales(json) {
  const day = (key) => {
    const d = json?.[key];
    const time = swpcTime(`${d?.DateStamp}T${d?.TimeStamp}`);
    if (time === null || !d.R || !d.S || !d.G) fail(`noaa-scales "${key}"`);
    return {
      time, R: num(d.R.Scale), S: num(d.S.Scale), G: num(d.G.Scale),
      rMinor: num(d.R.MinorProb), rMajor: num(d.R.MajorProb), sProb: num(d.S.Prob),
    };
  };
  return { current: day('0'), past24h: day('-1'), forecast: [day('1'), day('2'), day('3')] };
}

/** rows: [interval start, Kp, 'observed' | 'estimated' | 'predicted']. */
export function compactKp(json) {
  const rows = rowsOf(json, 'Kp').map((r) => [swpcTime(r?.time_tag), num(r?.kp), r?.observed])
    .filter(([t, kp, kind]) => t !== null && kp !== null && ['observed', 'estimated', 'predicted'].includes(kind));
  if (!rows.length) fail('Kp rows');
  return { rows: rows.sort((a, b) => a[0] - b[0]) };
}

/** GOES long channel (0.1-0.8 nm), the one of the flare classes: rows [time, W/m2]. */
export function compactXray(json) {
  const list = rowsOf(json, 'X-ray').filter((r) => r?.energy === '0.1-0.8nm');
  const rows = list.map((r) => [swpcTime(r.time_tag), num(r.flux)]).filter(([t, f]) => t !== null && f > 0);
  if (!rows.length) fail('X-ray 0.1-0.8 nm');
  return { satellite: num(list.at(-1).satellite), rows: rows.sort((a, b) => a[0] - b[0]) };
}

export function compactFlares(json) {
  if (!Array.isArray(json)) fail('flares');
  const flares = json.map((r) => ({
    begin: swpcTime(r?.begin_time), peak: swpcTime(r?.max_time), end: swpcTime(r?.end_time),
    peakClass: typeof r?.max_class === 'string' && /^[ABCMX]\d/.test(r.max_class) ? r.max_class : null, satellite: num(r?.satellite),
  })).filter((f) => f.begin !== null);
  if (json.length && !flares.length) fail('flare rows');
  return { flares: flares.sort((a, b) => a.begin - b.begin) };
}

/** rows: [measured at L1, speed km/s, density /cm3, Bz nT, Bt nT, NOAA's propagated time]. */
export function compactWind(json) {
  const [head, ...body] = rowsOf(json, 'solar wind');
  const at = Array.isArray(head) ? ['time_tag', 'speed', 'density', 'bz', 'bt', 'propagated_time_tag'].map((name) => head.indexOf(name)) : [-1];
  if (at.includes(-1)) fail('solar wind columns');
  const rows = body.map((r) => [swpcTime(r[at[0]]), num(r[at[1]]), num(r[at[2]]), num(r[at[3]]), num(r[at[4]]), swpcTime(r[at[5]])])
    .filter((r) => r[0] !== null && (r[1] !== null || r[3] !== null));
  if (!rows.length) fail('solar wind rows');
  return { rows: rows.sort((a, b) => a[0] - b[0]) };
}

/** Which spacecraft SWPC marks active: segments [from, to, source] (the propagated product does not name it). */
export function compactSpacecraft(json) {
  const rows = rowsOf(json, 'real-time solar wind').filter((r) => r?.active === true && typeof r.source === 'string')
    .map((r) => [swpcTime(r.time_tag), r.source]).filter(([t]) => t !== null).sort((a, b) => a[0] - b[0]);
  if (!rows.length) fail('active spacecraft');
  const segments = [];
  for (const [t, source] of rows) {
    const last = segments.at(-1);
    if (last && last[2] === source) last[1] = t; else segments.push([t, t, source]);
  }
  return { segments };
}

const SPACECRAFT = { SOLAR1: 'SOLAR-1 (SWFO-L1)', DSCOVR: 'DSCOVR', ACE: 'ACE', IMAP: 'IMAP' };
/** The spacecraft active at a time (within the list, or up to 7 h after it: the list is read every 6 h), or null. */
export function spacecraftAt(record, t) {
  const segments = record?.segments || [];
  const s = segments.find(([from, to]) => t >= from && t <= to)
    || (segments.length && t > segments.at(-1)[1] && t - segments.at(-1)[1] <= 7 * HOUR_MS ? segments.at(-1) : null);
  return s ? { name: SPACECRAFT[s[2]] || s[2], asOf: Math.min(t, s[1]) } : null;
}

const CLASSES = [['X', 1e-4], ['M', 1e-5], ['C', 1e-6], ['B', 1e-7], ['A', 1e-8]];
/** Flare class of a 0.1-0.8 nm flux, cut (not rounded) to one decimal as in SWPC's own flare list. */
export function xrayClass(flux) {
  if (!(flux > 0)) return null;
  const [letter, base] = CLASSES.find(([, b]) => flux >= b * (1 - 1e-9)) || CLASSES.at(-1);
  return `${letter}${(Math.floor((flux / base) * 10 + 1e-6) / 10).toFixed(1)}`;
}

/** The last row at or before t, if it is not older than maxGap. */
export function rowAt(rows, t, maxGap = Infinity) {
  let found = null;
  for (const row of rows || []) { if (row[0] > t) break; found = row; }
  return found && t - found[0] <= maxGap ? found : null;
}

/** Joins two compact row sets; the newer request wins on the same minute; rows before `from` are dropped. */
export function mergeRows(older, newer, from = -Infinity) {
  const byTime = new Map();
  for (const row of [...(older || []), ...(newer || [])]) if (row[0] >= from) byTime.set(row[0], row);
  return [...byTime.values()].sort((a, b) => a[0] - b[0]);
}

/** L1 to Earth at constant speed, in ms (computed here, not a NOAA value). */
export function travelTimeMs(speedKmS) {
  return speedKmS > 0 ? (L1_DISTANCE_KM / speedKmS) * 1000 : null;
}

/** 'now', 'past' (inside the ~7 days SWPC keeps) or 'none'. */
export function sceneCoverage(sceneMs, { followNow, now }) {
  if (followNow) return 'now';
  if (sceneMs > now + 60_000) return 'none';
  return now - sceneMs <= SWPC_HISTORY_MS ? 'past' : 'none';
}

/** The X-ray window of 24 h that ends at the scene: rows, the value there and the flares that began in it. */
export function xrayAt(rows, flares, t, { live = false } = {}) {
  const from = t - DAY_MS;
  const window = (rows || []).filter((r) => r[0] >= from && r[0] <= t);
  return {
    from, to: t, rows: window, value: rowAt(window, t, live ? Infinity : XRAY_GAP_MS),
    flares: (flares || []).filter((f) => f.begin >= from && f.begin <= t).sort((a, b) => b.begin - a.begin),
  };
}

/** Wind at the scene. For "now" the last measurement, whatever its age (the age is shown). */
export function windAt(rows, t, { live = false } = {}) {
  const row = rowAt(rows, t, live ? Infinity : WIND_GAP_MS);
  if (!row) return null;
  const [time, speed, density, bz, bt, noaaArrival] = row;
  const travel = travelTimeMs(speed);
  return { time, speed, density, bz, bt, travelMs: travel, arrival: travel === null ? null : time + travel, noaaArrival };
}

/**
 * Kp bars around the scene: 4 days before it and, for "now" only, NOAA's forecast (a forecast issued today says nothing
 * about a past scene). kind: an "estimated" interval that has not begun yet is drawn with the forecast.
 */
export function kpAt(rows, t, { live = false, before = 4 * DAY_MS } = {}) {
  const bars = (rows || []).filter((r) => r[0] + KP_INTERVAL_MS > t - before && (live || r[0] <= t))
    .map(([time, kp, kind]) => ({ time, kp, kind: kind === 'estimated' && time > t ? 'predicted' : kind, source: kind }));
  const current = bars.find((b) => b.time <= t && t < b.time + KP_INTERVAL_MS) || null;
  return { bars, current, lastObserved: bars.filter((b) => b.kind === 'observed' && b.time <= t).at(-1) || null };
}

/** NOAA G scale of a Kp (5- -> G1 ... 8 and 9- -> G4, 9 -> G5); null below storm level. */
export const gScale = (kp) => (kp >= 9 ? 5 : kp >= 4.66 ? Math.min(4, Math.round(kp) - 4) : null);
