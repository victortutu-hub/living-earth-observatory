// LOT 90 (SUN-04): the "Space weather" panel of Living Sun (NOAA SWPC). Values come from space-weather.js, requests from
// swpc-client.js. One timer for the whole panel asks each series again on its own rhythm (2-10 min), with a growing
// wait after a failure, never while the page is hidden and never because of a drawn frame. The large X-ray day and the
// list that names the spacecraft are asked for only once the panel is opened. A past scene uses the 3- or 7-day files;
// outside them nothing is requested and the panel says so.
// LOT 95: extraSeries are asked for on the same timer for the active regions on the disc (sun-app.js), whose days go back
// further than those of this panel; the flare list shows the region where NOAA's edited event list names one.
// DESTROYED_IS_TERMINAL: dispose() aborts the requests and nothing is drawn after it.
import { RUNTIME_STATE } from '../core/runtime/runtime-states.js';
import { formatDuration } from './sun-format.js?v=ins07';
import { SWPC_SERIES } from './swpc-client.js?v=ins07';
import { flareRegion, regionName } from './active-regions.js?v=ins07';
import {
  DAY_MS, HOUR_MS, KP_INTERVAL_MS, L1_DISTANCE_KM, gScale, kpAt, mergeRows, rowAt, sceneCoverage, spacecraftAt, windAt, xrayAt, xrayClass,
} from './space-weather.js?v=ins07';

export const SWPC_TICK_MS = 15_000;
export const SWPC_RETRY_MS = Object.freeze([10_000, 30_000, 60_000, 300_000]); // the last one repeats
const HISTORY = ['xray3d', 'xray7d', 'wind7d'];
const NOT_AVAILABLE = 'Not available for this date.';
const SVG_NS = 'http://www.w3.org/2000/svg';

const utc = (ms) => `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
const hm = (ms) => new Date(ms).toISOString().slice(11, 16);
const dayLabel = (ms) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const val = (value, digits, unit) => (value === null || value === undefined ? '–' : `${value.toFixed(digits).replace('-', '−')} ${unit}`);

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) if (value !== null && value !== undefined && value !== false) node.setAttribute(key, value === true ? '' : String(value));
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}
function svg(tag, attrs = {}, text = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  if (text !== null) node.textContent = text;
  return node;
}
const tag = (kind) => el('span', { class: 'sun-tag', 'data-kind': kind }, kind);

/** Which series a view needs (pure; tested). */
export function neededSeries(coverage, { open, sceneMs, now }) {
  if (coverage === 'none') return [];
  if (coverage === 'now') return ['scales', 'kp', 'wind', 'xray6h', ...(open ? ['flares', 'xray1d', 'spacecraft'] : [])];
  if (!open) return ['kp']; // the past X-ray and wind files weigh about 1 MB together: only for an open panel
  return ['kp', 'flares', 'wind7d', now - (sceneMs - DAY_MS) <= 3 * DAY_MS - HOUR_MS ? 'xray3d' : 'xray7d', ...(now - sceneMs < DAY_MS ? ['spacecraft'] : [])];
}

/**
 * @param {object} p
 * @param {HTMLElement} p.strip the summary line
 * @param {HTMLElement} p.root the panel body
 * @param {object} p.client createSwpcClient()
 * @param {() => {sceneMs: number, followNow: boolean}} p.scene
 * @param {() => string[]} [p.extraSeries] series asked for besides those of the panel
 * @param {() => void} [p.onSeries] an answer came (or failed)
 */
export function createSpaceWeatherPanel({ strip, root, client, scene, now = () => Date.now(), extraSeries = () => [], onSeries = () => {} }) {
  const controller = new AbortController();
  const series = new Map(); // name -> { data, state, error, fetchedAt, nextAt, fails, loading }
  let open = false;
  let disposed = false;
  let timer = 0;
  let reading = false; // a pointer is on a chart: the body is not rebuilt under it, only marked
  let dirty = false;
  const entryOf = (name) => {
    if (!series.has(name)) series.set(name, { data: null, state: null, error: null, fetchedAt: null, nextAt: 0, fails: 0, loading: false, started: false });
    return series.get(name);
  };
  const view = () => {
    const s = scene();
    const t = s.followNow ? now() : s.sceneMs;
    return { t, live: s.followNow, coverage: sceneCoverage(t, { followNow: s.followNow, now: now() }) };
  };
  const needed = () => { const v = view(); return [...new Set([...neededSeries(v.coverage, { open, sceneMs: v.t, now: now() }), ...extraSeries()])]; };

  async function load(name) {
    const entry = entryOf(name);
    if (entry.loading) return;
    entry.loading = true;
    try {
      if (!entry.started) {
        entry.started = true;
        // Beside the request, not before it: whichever comes first is shown, an answer is never replaced by the cache.
        void client.cached(name).catch(() => null).then((cached) => {
          if (disposed || !cached || entry.data) return;
          Object.assign(entry, cached);
          render(); onSeries();
        });
      }
      const answer = await client.fetch(name, { signal: controller.signal });
      if (disposed) return;
      Object.assign(entry, answer);
      entry.fails = answer.state === RUNTIME_STATE.LIVE ? 0 : entry.fails + 1;
    } catch (error) {
      if (disposed || controller.signal.aborted) return;
      entry.fails += 1;
      entry.error = error?.runtime?.error || error?.message || String(error);
      entry.state = entry.data ? RUNTIME_STATE.STALE : RUNTIME_STATE.OFFLINE;
    } finally {
      entry.loading = false;
    }
    // The next question counts from the answer's own age, so a reload does not ask earlier than the rhythm.
    entry.nextAt = entry.fails
      ? now() + SWPC_RETRY_MS[Math.min(entry.fails - 1, SWPC_RETRY_MS.length - 1)]
      : Math.max(now() + SWPC_TICK_MS, entry.fetchedAt + SWPC_SERIES[name].ttl);
    render(); onSeries();
  }

  function tick() {
    if (disposed || document.hidden) return;
    const { t, coverage } = view();
    for (const name of needed()) {
      const entry = entryOf(name);
      // A past window already in hand does not change: its large file is not asked for again.
      const complete = coverage === 'past' && HISTORY.includes(name) && entry.state === RUNTIME_STATE.LIVE && entry.data.rows.at(-1)[0] >= t;
      if (!complete && entry.nextAt <= now()) void load(name);
    }
  }

  // ---- What is on screen.
  const worst = (...names) => {
    const entries = names.map(entryOf).filter((e) => e.state || e.loading);
    if (!entries.some((e) => e.data)) return entries.some((e) => e.state === RUNTIME_STATE.OFFLINE) ? 'unavailable' : 'loading';
    return entries.some((e) => e.data && e.state === RUNTIME_STATE.STALE) ? 'stale' : 'live';
  };
  const STATE_TEXT = { live: 'live', stale: 'stale cache', unavailable: 'unavailable', loading: 'loading…' };
  function seriesLine(state, time, { live, t, prefix = 'last measured' }) {
    const line = el('p', { class: 'sun-note sun-wx-when', 'data-state': state });
    const age = time === null ? '' : `${prefix} ${utc(time)} · ${live ? `${formatDuration(now() - time)} ago` : Math.abs(t - time) < 60_000 ? 'at the scene time' : `${formatDuration(t - time)} before the scene time`} · `;
    line.textContent = `${age}${STATE_TEXT[state]}`;
    return line;
  }
  const section = (title, kinds, ...children) => el('section', { class: 'sun-wx-section' }, el('h2', {}, title, ...kinds.map(tag)), ...children);
  const missing = (state) => el('p', { class: 'sun-note' }, state === 'loading' ? 'Loading from NOAA SWPC…' : 'No answer from NOAA SWPC and nothing in the browser cache. No value is shown; retrying in the background.');

  const xrayRows = (v) => {
    if (v.coverage === 'past') return (entryOf('xray3d').data || entryOf('xray7d').data)?.rows && mergeRows(entryOf('xray7d').data?.rows, entryOf('xray3d').data?.rows);
    const day = entryOf('xray1d').data; const recent = entryOf('xray6h').data;
    return day || recent ? mergeRows(day?.rows, recent?.rows, v.t - DAY_MS) : null;
  };

  function model() {
    const v = view();
    const xName = needed().find((n) => n.startsWith('xray')) || 'xray6h';
    const windName = v.coverage === 'past' ? 'wind7d' : 'wind';
    return {
      ...v,
      scales: v.coverage === 'now' ? entryOf('scales').data : null, scalesState: worst('scales'),
      xray: xrayAt(xrayRows(v), entryOf('flares').data?.flares, v.t, v), xrayState: worst(xName), flaresState: worst('flares'), flareRegions: entryOf('flareRegions').data,
      xrayDayLoading: v.coverage === 'now' && !entryOf('xray1d').data,
      satellite: (entryOf('xray6h').data || entryOf('xray3d').data || entryOf('xray7d').data)?.satellite ?? null,
      wind: windAt(entryOf(windName).data?.rows, v.t, v), windState: worst(windName),
      spacecraft: spacecraftAt(entryOf('spacecraft').data, v.t),
      kp: kpAt(entryOf('kp').data?.rows, v.t, v), kpState: worst('kp'),
    };
  }

  function renderStrip(m) {
    const item = (label, value, title) => el('span', { class: 'sun-wx-item', title }, el('b', {}, label), ` ${value}`);
    if (m.coverage === 'none') { strip.replaceChildren(el('span', { class: 'sun-wx-item' }, 'Space weather: not available for this date')); return; }
    const c = m.scales?.current;
    const scale = (name) => (c && c[name] !== null ? `${name}${c[name]}` : `${name}–`);
    const suffix = (state) => (state === 'stale' ? ' (stale)' : '');
    strip.replaceChildren(
      ...(m.live ? [item('Scales', c ? `${['R', 'S', 'G'].map(scale).join(' ')}${suffix(m.scalesState)}` : '–', 'NOAA scales now: radio blackouts, radiation storms, geomagnetic storms')] : []),
      ...(!m.live && !open ? [item('X-ray, wind', 'in Space weather', 'Loaded when the panel is opened')] : [
      item('X-ray', m.xray.value ? `${xrayClass(m.xray.value[1])}${suffix(m.xrayState)}` : '–', 'GOES 0.1–0.8 nm'),
      item('Wind', m.wind?.speed ? `${Math.round(m.wind.speed)} km/s${suffix(m.windState)}` : '–', 'Solar wind at L1')]),
      item('Kp', m.kp.current ? `${m.kp.current.kp.toFixed(1)}${suffix(m.kpState)}` : '–', 'Planetary K index, the 3 h of the scene'),
    );
  }

  function scalesSection(m) {
    if (!m.live) return section('NOAA scales R · S · G', [], el('p', { class: 'sun-note' }, `${NOT_AVAILABLE} NOAA publishes only the current scales and their forecast.`));
    if (!m.scales) return section('NOAA scales R · S · G', [], missing(m.scalesState));
    const { current, past24h, forecast } = m.scales;
    const tile = (letter, name) => el('div', { class: 'sun-wx-tile', 'data-level': current[letter] ?? 0 },
      el('strong', {}, current[letter] === null ? `${letter}–` : `${letter}${current[letter]}`), el('span', {}, name),
      el('span', { class: 'sun-note' }, `24 h max ${past24h[letter] === null ? '–' : letter + past24h[letter]}`));
    const pct = (value) => (value === null ? '–' : `${value}%`);
    const table = el('table', { class: 'sun-wx-table' },
      el('thead', {}, el('tr', {}, ...['Forecast', 'R1–R2', 'R3+', 'S1+', 'G'].map((h) => el('th', { scope: 'col' }, h)))),
      el('tbody', {}, ...forecast.map((d) => el('tr', {}, el('th', { scope: 'row' }, dayLabel(d.time)),
        ...[pct(d.rMinor), pct(d.rMajor), pct(d.sProb), d.G === null ? '–' : `G${d.G}`].map((x) => el('td', {}, x))))));
    return section('NOAA scales R · S · G', ['observed'],
      el('div', { class: 'sun-wx-tiles' }, tile('R', 'Radio blackouts'), tile('S', 'Radiation storms'), tile('G', 'Geomagnetic')),
      seriesLine(m.scalesState, current.time, { ...m, prefix: 'issued' }),
      el('p', { class: 'sun-wx-sub' }, tag('predicted'), 'Chance per UTC day; G is the expected level'), table);
  }

  // Width of the charts in CSS px: one SVG unit = one px, so the text keeps its size.
  const chartWidth = () => Math.max(260, Math.min(620, root.clientWidth || 340));

  /** A pointer / keyboard readout over a chart: nearest(x) -> { x, text } in SVG units. */
  function readout(chart, nearest, top, bottom, idle) {
    const line = svg('line', { y1: top, y2: bottom, class: 'sun-wx-cross', visibility: 'hidden' });
    const text = el('p', { class: 'sun-note sun-wx-readout' }, idle);
    chart.append(line);
    let x = null;
    const show = (at) => {
      if (!chart.isConnected) return;
      const hit = nearest(at);
      if (!hit) return;
      x = hit.x; line.setAttribute('x1', hit.x); line.setAttribute('x2', hit.x); line.setAttribute('visibility', 'visible');
      text.textContent = hit.text;
    };
    const hide = () => { reading = false; x = null; line.setAttribute('visibility', 'hidden'); text.textContent = idle; };
    const width = chartWidth();
    const point = (e) => { const r = chart.getBoundingClientRect(); reading = true; show(((e.clientX - r.left) / r.width) * width); };
    chart.addEventListener('pointermove', point);
    chart.addEventListener('pointerdown', point);
    chart.addEventListener('pointerleave', hide);
    chart.addEventListener('blur', hide);
    chart.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      show((x ?? width) + (e.key === 'ArrowLeft' ? -6 : 6));
    });
    return text;
  }

  const regionCell = (flare, m) => { const region = flareRegion(flare, m.flareRegions); return el('td', region ? {} : { title: 'position not given by GOES' }, region ? regionName(region) : '–'); };

  function xraySection(m) {
    const { rows, value, flares, from, to } = m.xray;
    if (!rows.length) return section('X-ray flux, 24 h', [], m.xrayState === 'live' || m.xrayState === 'stale' ? el('p', { class: 'sun-note' }, NOT_AVAILABLE) : missing(m.xrayState));
    const W = chartWidth(); const H = 148; const L = 8; const R = 24; const T = 8; const B = 18;
    const lo = -8; const top = -3; // A1 to X10 in W/m2, five decades; a larger flare is drawn at the top edge
    const X = (t) => L + ((t - from) / (to - from)) * (W - L - R);
    const Y = (f) => T + ((top - Math.min(top, Math.max(lo, Math.log10(f)))) / (top - lo)) * (H - T - B);
    const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'sun-wx-chart', role: 'img', tabindex: 0, 'aria-label': `GOES X-ray flux 0.1 to 0.8 nm over 24 hours to ${utc(to)}; ${value ? `now class ${xrayClass(value[1])}` : 'no value at the scene time'}. Arrow keys read values.` });
    ['A', 'B', 'C', 'M', 'X'].forEach((letter, i) => {
      const base = 10 ** (lo + i);
      chart.append(svg('line', { x1: L, x2: W - R, y1: Y(base), y2: Y(base), class: 'sun-wx-grid' }));
      chart.append(svg('text', { x: W - R + 7, y: (Y(base) + Y(base * 10)) / 2 + 4, class: 'sun-wx-axis' }, letter));
    });
    for (let t = Math.ceil(from / (6 * HOUR_MS)) * 6 * HOUR_MS; t <= to; t += 6 * HOUR_MS) {
      if (X(t) < L + 14 || X(t) > W - R - 10) continue;
      chart.append(svg('text', { x: X(t), y: H - 4, class: 'sun-wx-axis', 'text-anchor': 'middle' }, hm(t)));
    }
    let d = ''; let last = null;
    for (const [t, f] of rows) { d += `${last !== null && t - last <= 10 * 60_000 ? 'L' : 'M'}${X(t).toFixed(1)} ${Y(f).toFixed(1)}`; last = t; } // a gap stays a gap
    chart.append(svg('path', { d, class: 'sun-wx-line' }));
    for (const flare of flares) {
      const row = flare.peak !== null && flare.peak <= to ? rowAt(rows, flare.peak, 5 * 60_000) : null;
      if (row) chart.append(svg('circle', { cx: X(flare.peak), cy: Y(row[1]), r: 3.5, class: 'sun-wx-peak' }));
    }
    const text = readout(chart, (x) => {
      const t = from + ((x - L) / (W - L - R)) * (to - from);
      const row = rows.reduce((best, r) => (Math.abs(r[0] - t) < Math.abs(best[0] - t) ? r : best), rows[0]);
      return { x: X(row[0]), text: `${utc(row[0])} · ${xrayClass(row[1])} · ${row[1].toExponential(2)} W/m²` };
    }, T, H - B, `Log scale, classes A to X. Dots: flare peaks. Point at the chart to read a value.${m.xrayDayLoading ? ' The first 18 h are still loading.' : rows[0][0] - from > HOUR_MS ? ` The series starts at ${utc(rows[0][0])}.` : ''}`);
    const flareTable = flares.length
      ? el('table', { class: 'sun-wx-table' },
        el('thead', {}, el('tr', {}, ...['Flare', 'Begin', 'Peak', 'End', 'Region'].map((h) => el('th', { scope: 'col' }, h)))),
        el('tbody', {}, ...flares.slice(0, 6).map((f) => el('tr', {}, el('th', { scope: 'row' }, f.peakClass || '–'),
          el('td', {}, `${dayLabel(f.begin)} ${hm(f.begin)}`), el('td', {}, f.peak === null ? '–' : hm(f.peak)), el('td', {}, f.end === null ? 'in progress' : hm(f.end)), regionCell(f, m)))))
      : el('p', { class: 'sun-note' }, m.flaresState === 'live' || m.flaresState === 'stale' ? 'No flare listed by NOAA in these 24 h.' : missing(m.flaresState).textContent);
    return section('X-ray flux, 24 h', ['observed'],
      el('p', { class: 'sun-wx-value' }, el('strong', {}, value ? xrayClass(value[1]) : '–'), value ? ` class ${m.live ? 'now' : 'at the scene time'} · GOES-${m.satellite ?? '?'}, 0.1–0.8 nm` : ` ${m.live ? '' : 'no measurement at the scene time'}`),
      chart, text, seriesLine(m.xrayState, value?.[0] ?? null, m),
      el('p', { class: 'sun-wx-sub' }, `Flares begun in these 24 h${flares.length > 6 ? ` (latest 6 of ${flares.length})` : ''}, UTC${m.flaresState === 'stale' ? ' · stale cache' : ''}`), flareTable,
      el('p', { class: 'sun-note' }, `GOES measures the whole disc as one value: it does not give a flare’s position on the Sun. Region: ${m.flareRegions ? 'the number in NOAA’s edited event list (reported); “–” where it names none (position not given by GOES)' : 'NOAA’s edited event list is not loaded'}.`));
  }

  function windSection(m) {
    const w = m.wind;
    if (!w) return section('Solar wind at L1', [], m.windState === 'live' || m.windState === 'stale' ? el('p', { class: 'sun-note' }, 'No measurement at the scene time.') : missing(m.windState));
    const row = (label, value) => [el('dt', {}, label), el('dd', {}, value)];
    const craft = m.spacecraft ? `Spacecraft SWPC marks active: ${m.spacecraft.name} (as of ${hm(m.spacecraft.asOf)} UTC).` : 'This product does not name the spacecraft.';
    return section('Solar wind at L1', ['observed'],
      el('dl', { class: 'sun-rows' }, ...row('Speed', val(w.speed, 0, 'km/s')), ...row('Density', val(w.density, 1, 'cm⁻³')),
        ...row('Bz (GSM)', `${val(w.bz, 1, 'nT')}${w.bz === null ? '' : w.bz < 0 ? ' · south' : ' · north'}`), ...row('Field strength Bt', val(w.bt, 1, 'nT'))),
      seriesLine(m.windState, w.time, { ...m, prefix: 'measured' }),
      el('p', { class: 'sun-note' }, `${craft} Southward (negative) Bz couples best with the Earth’s field.`),
      el('p', { class: 'sun-wx-sub' }, tag('computed'), w.arrival === null ? 'No speed, so no travel time.' : `Reaches the Earth in about ${formatDuration(w.travelMs)}, near ${hm(w.arrival)} UTC`),
      el('p', { class: 'sun-note' }, `${(L1_DISTANCE_KM / 1e6).toFixed(1)} million km at the measured speed, held constant.${w.noaaArrival ? ` NOAA’s own propagation of the same measurement gives ${hm(w.noaaArrival)} UTC (${formatDuration(w.noaaArrival - w.time)}), by its own method.` : ''}`));
  }

  const KIND_TEXT = { observed: 'observed', estimated: 'estimated by NOAA (interval not finished)', predicted: 'NOAA forecast' };
  function kpSection(m) {
    const { bars, current, lastObserved } = m.kp;
    if (!bars.length) return section('Planetary Kp', [], m.kpState === 'live' || m.kpState === 'stale' ? el('p', { class: 'sun-note' }, NOT_AVAILABLE) : missing(m.kpState));
    const W = chartWidth(); const H = 130; const L = 4; const R = 34; const T = 18; const B = 18;
    const from = bars[0].time; const to = bars.at(-1).time + KP_INTERVAL_MS;
    const X = (t) => L + ((t - from) / (to - from)) * (W - L - R);
    const Y = (kp) => T + ((9 - kp) / 9) * (H - T - B);
    const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'sun-wx-chart', role: 'img', tabindex: 0, 'aria-label': `Kp per 3 hours${current ? `; now ${current.kp.toFixed(2)}` : ''}. Arrow keys read values.` });
    for (const kp of [0, 5, 9]) {
      chart.append(svg('line', { x1: L, x2: W - R, y1: Y(kp), y2: Y(kp), class: kp === 5 ? 'sun-wx-grid is-threshold' : 'sun-wx-grid' }));
      chart.append(svg('text', { x: W - R + 5, y: Y(kp) + 4, class: 'sun-wx-axis' }, kp === 5 ? '5 G1' : String(kp)));
    }
    for (let t = Math.ceil(from / DAY_MS) * DAY_MS; t < to; t += DAY_MS) {
      chart.append(svg('line', { x1: X(t), x2: X(t), y1: H - B, y2: H - B + 4, class: 'sun-wx-grid' }));
      if (X(t + DAY_MS / 2) < W - R - 8) chart.append(svg('text', { x: X(t + DAY_MS / 2), y: H - 4, class: 'sun-wx-axis', 'text-anchor': 'middle' }, String(new Date(t).getUTCDate())));
    }
    for (const bar of bars) {
      const inset = bar.kind === 'observed' ? 0 : 0.5;
      const y = Math.min(Y(bar.kp), Y(0) - 1.5);
      chart.append(svg('rect', { x: X(bar.time) + 1 + inset, y: y + inset, width: Math.max(1, X(bar.time + KP_INTERVAL_MS) - X(bar.time) - 2 - 2 * inset), height: Math.max(0.5, Y(0) - y - 2 * inset), class: `sun-wx-bar is-${bar.kind}` }));
    }
    if (m.live) {
      chart.append(svg('line', { x1: X(m.t), x2: X(m.t), y1: T - 4, y2: H - B, class: 'sun-wx-now' }));
      chart.append(svg('text', { x: X(m.t), y: T - 5, class: 'sun-wx-axis', 'text-anchor': 'middle' }, 'now'));
    }
    const text = readout(chart, (x) => {
      const t = from + ((x - L) / (W - L - R)) * (to - from);
      const bar = bars.reduce((best, b) => (Math.abs(b.time + KP_INTERVAL_MS / 2 - t) < Math.abs(best.time + KP_INTERVAL_MS / 2 - t) ? b : best), bars[0]);
      const g = gScale(bar.kp);
      return { x: X(bar.time + KP_INTERVAL_MS / 2), text: `${utc(bar.time).slice(0, 16)}–${hm(bar.time + KP_INTERVAL_MS)} UTC · Kp ${bar.kp.toFixed(2)}${g ? ` · G${g}` : ''} · ${KIND_TEXT[bar.source]}` };
    }, T, H - B, 'Days of the month, UTC. Point at a bar to read it.');
    const key = (kind, label) => el('span', {}, el('i', { class: `sun-wx-key is-${kind}`, 'aria-hidden': 'true' }), label);
    return section('Planetary Kp', m.live ? ['observed', 'predicted'] : ['observed'],
      el('p', { class: 'sun-wx-value' }, el('strong', {}, current ? current.kp.toFixed(2) : '–'), current ? ` Kp ${m.live ? 'now' : 'at the scene time'} (${hm(current.time)}–${hm(current.time + KP_INTERVAL_MS)} UTC), ${KIND_TEXT[current.source]}` : ''),
      chart, el('p', { class: 'sun-wx-legend' }, key('observed', 'observed'), key('estimated', 'estimated'), ...(m.live ? [key('predicted', 'NOAA forecast')] : [])), text,
      seriesLine(m.kpState, lastObserved ? lastObserved.time + (m.live ? KP_INTERVAL_MS : 0) : null, { ...m, prefix: `last observed interval ${m.live ? 'ended' : 'began'}` }),
      m.live ? null : el('p', { class: 'sun-note' }, 'A forecast is shown only for “Now”: NOAA keeps the current one, not the one issued then.'));
  }

  function render({ force = false } = {}) {
    if (disposed) return;
    dirty = reading && !force;
    const m = model();
    renderStrip(m);
    if (open && !dirty) {
      reading = false;
      const focused = root.contains(document.activeElement) ? [...root.querySelectorAll('[tabindex]')].indexOf(document.activeElement) : -1;
      const age = m.coverage === 'none'
        ? [el('p', { class: 'sun-wx-sub' }, 'Space weather is not available for this date.'), el('p', { class: 'sun-note' }, 'NOAA SWPC keeps about the last 7 days of these series. No values are shown and nothing is requested for this scene; choose “Now” or a time in the last 7 days.')]
        : [scalesSection(m), xraySection(m), windSection(m), kpSection(m)];
      root.replaceChildren(...age, el('p', { class: 'sun-note sun-wx-credit' }, 'Data: NOAA / NWS Space Weather Prediction Center (public domain, US Government). Times are UTC.'));
      if (focused >= 0) root.querySelectorAll('[tabindex]')[focused]?.focus({ preventScroll: true });
    }
  }

  const onVisible = () => { if (!document.hidden) { render(); tick(); } };
  document.addEventListener('visibilitychange', onVisible, { signal: controller.signal });
  let drawnMinute = 0; // the ages move with the minute
  timer = window.setInterval(() => {
    tick();
    const minute = Math.floor(now() / 60_000);
    if (!document.hidden && !reading && (dirty || minute !== drawnMinute)) { drawnMinute = minute; render(); }
  }, SWPC_TICK_MS);
  render();
  tick();

  return Object.freeze({
    /** A series as it stands: its compact record and 'live' | 'stale' | 'unavailable' | 'loading'. */
    series: (name) => ({ data: entryOf(name).data, state: worst(name) }),
    /** Asks now for what is needed and not in hand. */
    refresh() { tick(); },
    setOpen(value) { open = value; render({ force: true }); tick(); },
    /** The scene time changed, or the panel has a new width. */
    sceneChanged() { if (!disposed) { render({ force: true }); tick(); } },
    dispose() {
      disposed = true;
      window.clearInterval(timer);
      controller.abort();
      client.dispose?.();
    },
  });
}
