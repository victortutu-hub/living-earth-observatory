// LOT 95 (SUN-06): the active regions of Living Sun on screen: markers and labels on the stage, the list and the details in
// the panel. What is shown comes from active-regions.js through sun-app.js; nothing is requested here.
import { flaresOfRegion, locationText, magneticText, placeLabels, regionName } from './active-regions.js?v=ins07';
import { formatDuration } from './sun-format.js?v=ins07';

const utc = (ms) => `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
const MARKER_PX = 4.5;
const MAX_FLARES = 6;
const FONT = '11px Inter, system-ui, sans-serif';

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) if (value !== null && value !== undefined && value !== false) node.setAttribute(key, value === true ? '' : String(value));
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}
const tag = (kind) => el('span', { class: 'sun-tag', 'data-kind': kind }, kind);

/**
 * Draws the regions on the stage. A region with sunspots has a small ring, one without (a plage) a dashed one; the ring is
 * open, so the spot under it stays visible. Numbers only where the stage is narrow.
 * @param {HTMLCanvasElement} canvas
 * @param {{ regions: object[], toScreen: (p: object) => {x: number, y: number}, selected: number|null, short: boolean, obstacles: object[] }} p
 * @returns {Array<{region: number, x: number, y: number, box: object|null}>} what can be clicked
 */
export function drawRegions(canvas, { regions, toScreen, selected, short, obstacles }) {
  const ctx = canvas.getContext('2d');
  ctx.save();
  try { return draw(ctx, canvas.clientWidth, canvas.clientHeight, { regions, toScreen, selected, short, obstacles }); } finally { ctx.restore(); }
}
function draw(ctx, width, height, { regions, toScreen, selected, short, obstacles }) {
  ctx.font = FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const under = ({ x, y }) => obstacles.some((o) => x > o.x0 && x < o.x1 && y > o.y0 && y < o.y1);
  const items = regions.filter((r) => r.onDisc).map((r) => {
    const text = short ? regionName(r.region) : `AR ${regionName(r.region)}`;
    const at = toScreen(r);
    return { r, text, x: at.x, y: at.y, w: ctx.measureText(text).width + 8, h: 16, weight: r.region === selected ? Infinity : r.area ?? 0 };
  }).filter((i) => i.x > 0 && i.y > 0 && i.x < width && i.y < height && !under(i));
  const boxes = placeLabels(items, { bounds: { x0: 4, y0: 4, x1: width - 4, y1: height - 4 }, obstacles });
  items.forEach(({ r, text, x, y }, i) => {
    const colour = r.region === selected ? '#67e8f9' : '#fde68a';
    const box = boxes[i];
    const ring = (style, lineWidth) => { ctx.strokeStyle = style; ctx.lineWidth = lineWidth; ctx.beginPath(); ctx.arc(x, y, MARKER_PX, 0, Math.PI * 2); ctx.stroke(); };
    ctx.setLineDash([]);
    ring('rgba(3, 6, 13, 0.75)', 3.5);
    ctx.setLineDash(r.mcintosh ? [] : [2, 2]);
    ring(colour, r.region === selected ? 2 : 1.25);
    ctx.setLineDash([]);
    if (!box) return;
    // From the ring to the nearest point of the label.
    const nx = Math.max(box.x0, Math.min(box.x1, x)); const ny = Math.max(box.y0, Math.min(box.y1, y));
    const d = Math.hypot(nx - x, ny - y) || 1;
    if (d > MARKER_PX + 3) {
      ctx.strokeStyle = colour; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x + ((nx - x) / d) * (MARKER_PX + 1), y + ((ny - y) / d) * (MARKER_PX + 1)); ctx.lineTo(nx, ny); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(3, 6, 13, 0.82)'; // readable on the bright photosphere
    ctx.fillRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
    if (r.region === selected) { ctx.strokeStyle = colour; ctx.lineWidth = 1; ctx.strokeRect(box.x0 + 0.5, box.y0 + 0.5, box.x1 - box.x0 - 1, box.y1 - box.y0 - 1); }
    ctx.fillStyle = colour;
    ctx.fillText(text, (box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2 + 0.5);
  });
  return items.map(({ r, x, y }, i) => ({ region: r.region, x, y, box: boxes[i] }));
}

/** The region under a pointer: a label first, then the nearest marker within `reach` px; or null (pure; tested). */
export function regionUnder(hits, x, y, reach = 12) {
  const label = hits.find(({ box }) => box && x >= box.x0 - 2 && x <= box.x1 + 2 && y >= box.y0 - 2 && y <= box.y1 + 2);
  if (label) return label.region;
  let best = null;
  for (const hit of hits) { const d = Math.hypot(hit.x - x, hit.y - y); if (d <= reach && (!best || d < best.d)) best = { d, region: hit.region }; }
  return best?.region ?? null;
}

/**
 * The list and the details.
 * model(): { enabled, state: 'loading'|'live'|'stale'|'unavailable'|'none', range: [from, to]|null, report, regions, imageMs|null,
 *   sceneMs, playing, flares, flaresState }
 */
export function createRegionsPanel({ root, model, onSelect, signal }) {
  let selected = null;
  let drawn = '';
  const heading = el('h2', {}, 'Active regions', tag('reported'));
  const when = el('p', { class: 'sun-note sun-wx-when' });
  const list = el('ul', { class: 'sun-regions-list' });
  const detail = el('div', { id: 'sunRegionDetail', class: 'sun-region-detail', tabindex: -1, hidden: true });
  const method = el('p', { class: 'sun-note' }, tag('computed'), 'Positions at the image time: differential rotation (Howard, Harvey & Forgach 1990). NOAA gives whole degrees for the middle of a group.');
  root.replaceChildren(heading, when, list, detail, method);
  list.addEventListener('click', (event) => {
    const button = event.target.closest?.('button[data-region]');
    if (button) select(Number(button.dataset.region) === selected ? null : Number(button.dataset.region));
  }, { signal });

  const reportDay = (report) => new Date(`${report.date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const apart = (from, to) => `${formatDuration(Math.abs(to - from))} ${to >= from ? 'before' : 'after'}`;
  function whenText(m) {
    if (m.state === 'loading') return 'Loading the region report from NOAA SWPC…';
    if (m.state === 'unavailable') return 'Active regions unavailable. No answer from NOAA SWPC and nothing in the browser cache. No region is shown; retrying in the background.';
    if (m.state === 'none') return `Not available for this scene time${m.range ? `: NOAA’s file holds the reports valid from ${utc(m.range[0])} to ${utc(m.range[1])}` : ': NOAA’s file holds about the last 30 days'}. No region is shown.`;
    return `NOAA report of ${reportDay(m.report)}, positions valid at ${utc(m.report.validAt)}, ${m.imageMs === null ? `${apart(m.report.validAt, m.sceneMs)} the scene time` : `${apart(m.report.validAt, m.imageMs)} the image`} · ${m.state === 'stale' ? 'stale cache' : 'live'}${m.playing ? '. The labels return when the time-lapse is paused' : ''}.`;
  }
  const placeText = (r, m) => (m.imageMs === null ? `${locationText(r.lat, r.west)} in the report` : r.location === null ? 'no position' : r.onDisc ? r.location : 'beyond the limb at image time');

  function details(r, m) {
    const row = (label, value) => [el('dt', {}, label), el('dd', {}, value ?? 'not given')];
    const classes = ['C', 'M', 'X'];
    const counts = r.flares.every((n) => n === null) ? null : classes.map((c, i) => `${c} ${r.flares[i] ?? '–'}`).join(' · ');
    const chances = r.chance.every((n) => n === null) ? null : classes.map((c, i) => `${c} ${r.chance[i] === null ? '–' : `${r.chance[i]}%`}`).join(' · ');
    const flares = flaresOfRegion(m.flares, r.region, m.sceneMs);
    return [
      el('h3', {}, `AR ${regionName(r.region)}`),
      el('p', { class: 'sun-wx-sub' }, tag('reported'), `NOAA / USAF region summary, ${reportDay(m.report)}`),
      el('dl', { class: 'sun-rows' },
        ...row('Location in the report', `${locationText(r.lat, r.west)} at ${utc(m.report.validAt).slice(5)}`),
        ...row('Magnetic class (Mount Wilson)', magneticText(r.magnetic)),
        ...row('McIntosh class', r.mcintosh ?? 'none (no sunspots in the report)'),
        ...row('Sunspot area', r.area === null ? null : `${r.area} millionths of the hemisphere`),
        ...row('Sunspots', r.spots),
        ...row('X-ray flares on that day', counts)),
      el('p', { class: 'sun-wx-sub' }, tag('computed'), m.imageMs === null ? (m.playing ? 'Position at the image time: pause the time-lapse.' : 'Position at the image time: no image is shown.')
        : r.location === null ? 'No position: the report gives no longitude.' : `${r.location} at ${utc(m.imageMs)}${r.onDisc ? '' : ', beyond the limb'}`),
      el('p', { class: 'sun-wx-sub' }, tag('predicted'), `NOAA flare probabilities in this report: ${chances ?? 'not given'}`),
      el('p', { class: 'sun-wx-sub' }, tag('reported'), 'Flares NOAA attributes to this region'),
      m.flaresState === 'loading' ? el('p', { class: 'sun-note' }, 'Loading NOAA’s event list…')
        : m.flaresState === 'unavailable' ? el('p', { class: 'sun-note' }, 'NOAA’s event list did not answer; retrying in the background.')
        : flares.length ? el('table', { class: 'sun-wx-table' },
          el('thead', {}, el('tr', {}, ...['Class', 'Begin (UTC)', 'Peak'].map((h) => el('th', { scope: 'col' }, h)))),
          el('tbody', {}, ...flares.slice(0, MAX_FLARES).map((f) => el('tr', {}, el('th', { scope: 'row' }, f.peakClass || '–'), el('td', {}, utc(f.begin).slice(0, 16)), el('td', {}, f.peak === null ? '–' : utc(f.peak).slice(11, 16))))))
        : el('p', { class: 'sun-note' }, 'None in NOAA’s event list up to the scene time.'),
      el('p', { class: 'sun-note' }, `${flares.length > MAX_FLARES ? `Latest ${MAX_FLARES} of ${flares.length}. ` : ''}${m.flaresState === 'stale' ? 'Event list from a stale cache. ' : ''}Only the region numbers of NOAA’s edited event list are used; flares without one are not assigned.`),
    ];
  }

  /** Never throws (LOT 96): a failure is said here, and the Sun stays on the stage. */
  function render() {
    try { build(); } catch (error) {
      if (drawn !== 'failed') console.error('[Living Sun] Active regions failed; the Sun goes on without them.', error);
      drawn = 'failed';
      when.textContent = 'Active regions unavailable: the NOAA data could not be shown.';
      when.dataset.state = 'unavailable';
      list.replaceChildren(); detail.replaceChildren();
      detail.hidden = true; method.hidden = true;
    }
  }
  /** Rebuilt only when something changed: the stage is redrawn while panning and once per frame of the time-lapse. */
  function build() {
    const m = model();
    root.hidden = !m.enabled;
    if (!m.enabled) { drawn = ''; return; }
    if (selected !== null && m.report && !m.regions.some((r) => r.region === selected)) selected = null;
    const text = whenText(m);
    const key = JSON.stringify([text, m.state, selected, m.imageMs, m.flaresState, m.flares?.flares.length, m.flares?.flares[0]?.begin, m.regions.map((r) => [r.region, r.location, r.onDisc])]);
    if (key === drawn) return;
    drawn = key;
    when.textContent = text;
    when.dataset.state = m.state;
    const focused = list.contains(document.activeElement) ? document.activeElement.dataset.region : null;
    const order = [...m.regions].sort((a, b) => Number(m.imageMs !== null && !a.onDisc) - Number(m.imageMs !== null && !b.onDisc) || b.region - a.region);
    list.replaceChildren(...order.map((r) => el('li', {}, el('button', { class: 'sun-region', type: 'button', 'data-region': r.region, 'aria-expanded': String(r.region === selected), 'aria-controls': 'sunRegionDetail' },
      el('b', {}, `AR ${regionName(r.region)}`), el('span', {}, placeText(r, m))))));
    if (focused) list.querySelector(`[data-region="${focused}"]`)?.focus({ preventScroll: true });
    const record = m.regions.find((r) => r.region === selected);
    detail.hidden = !record;
    detail.replaceChildren(...(record ? details(record, m) : []));
    method.hidden = !m.regions.length;
  }
  function select(region) {
    selected = region;
    onSelect(region);
    render();
    if (region !== null) detail.scrollIntoView?.({ block: 'nearest' });
  }
  return Object.freeze({ render, select, get selected() { return selected; } });
}
