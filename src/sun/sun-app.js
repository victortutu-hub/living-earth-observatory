// LOT 85 (SUN-01): the Living Sun page. Geometry only: the solar disc seen from the Earth at the scene time (P, B0,
// Carrington L0, apparent radius) drawn as an outline, rotation axis and heliographic grid on a 2D canvas, marked
// "geometry only - imagery pending". Nothing on the page is an observation (provenance: physical-model).
// Resources: the shared Astronomy Engine runtime (src/earth/astronomy-runtime.js); every listener is tied to the module
// signal, the clock interval and the resize observer are released by the returned cleanup (NO_UNOWNED_ASYNC_RESOURCES);
// an Astronomy Engine load finishing after the module was disposed draws nothing (DESTROYED_IS_TERMINAL).
import { loadAstronomyEngine } from '../earth/astronomy-runtime.js';
import { SOURCE_DEFINITIONS } from '../config/source-registry.js';
import { validateObservatoryTime } from '../core/observatory/observatory-messages.js';
import { heliographicGrid, projectHeliographic, solarDiscGeometry } from './solar-disc-geometry.js';
import { createSunRuntimePublisher } from './sun-runtime-state.js';

export const SUN_CLOCK_INTERVAL_MS = 60_000;
export const SUN_SOURCES = Object.freeze(['astronomy']);

const fmt = (value, digits) => (Number.isFinite(value) ? value.toFixed(digits) : '–');
const signed = (value, digits) => (Number.isFinite(value) ? `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(digits)}` : '–');

/** Text of the readout rows, from a geometry record (pure; tested). */
export function geometryRows(g) {
  return [
    ['Scene time', `${g.time.slice(0, 16).replace('T', ' ')} UTC`],
    ['P (position angle of the solar north pole)', `${signed(g.pAngleDeg, 2)}°`],
    ['B0 (heliographic latitude of the disc centre)', `${signed(g.b0Deg, 2)}°`],
    ['L0 (Carrington longitude of the disc centre)', `${fmt(g.l0Deg, 2)}°`],
    ['Carrington rotation', `CR ${g.carringtonRotation}`],
    ['Apparent radius', `${fmt(g.apparentRadiusArcsec, 1)}″ (${fmt(g.apparentRadiusArcsec / 60, 2)}′)`],
    ['Sun–Earth distance', `${fmt(g.distanceAu, 5)} au · light time ${fmt(g.lightTimeS / 60, 2)} min`],
  ];
}

/** The time field (LOT 85 review): ISO, 24-hour, UTC, never the browser's locale format - "2026-12-12 15:36 UTC". */
export function toUtcInputValue(date) {
  return `${new Date(date).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

/** The time field read as UTC ("YYYY-MM-DD HH:MM", optional "T" and " UTC"), validated with the shared observatory window. */
export function fromUtcInputValue(value, now = new Date()) {
  const m = typeof value === 'string' ? /^\s*(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?:\s*UTC)?\s*$/i.exec(value) : null;
  return m ? validateObservatoryTime(`${m[1]}T${m[2]}Z`, now) : null;
}

function drawDisc(canvas, g, { rotateP, panelRect, headerRect, footerRect }) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  if (!g) return;

  // The free area: left of the panel on a wide screen, above it on a narrow one.
  // The provenance footer is not part of the free area.
  let area = { x: 0, y: 0, w: width, h: footerRect && footerRect.top > 0 ? Math.min(height, footerRect.top) : height };
  if (panelRect && panelRect.width > 0) {
    if (panelRect.top > height * 0.45) area = { x: 0, y: 0, w: width, h: Math.min(area.h, panelRect.top) };
    else area = { x: 0, y: 0, w: Math.max(width * 0.45, panelRect.left), h: area.h };
  }
  // Below the header; the labels reach 1.48 R above the centre ("Celestial N") and 1.25 R below it ("S").
  const top = (headerRect?.bottom || 0) + 6;
  const radius = Math.max(40, Math.min(area.w * 0.36, (area.h - top - 8) / 2.75));
  const cx = area.x + area.w / 2;
  const cy = top + radius * 1.48 + Math.max(0, (area.h - top - 8 - radius * 2.75) / 2);
  const toCanvas = (p) => [cx + p.x * radius, cy - p.y * radius];

  // Disc: outline only, with a faint flat fill (not an image).
  ctx.fillStyle = 'rgba(251, 191, 36, 0.035)';
  ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.fill();

  const grid = heliographicGrid(g, { rotateP });
  const strokeSegments = (segments) => segments.forEach((segment) => {
    ctx.beginPath();
    segment.forEach((p, i) => { const [x, y] = toCanvas(p); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.stroke();
  });
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(253, 230, 138, 0.22)';
  grid.parallels.filter((line) => line.lat !== 0).forEach((line) => strokeSegments(line.segments));
  grid.meridians.forEach((line) => strokeSegments(line.segments));
  // Equator and central meridian (L0) emphasised.
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = 'rgba(253, 230, 138, 0.55)';
  grid.parallels.filter((line) => line.lat === 0).forEach((line) => strokeSegments(line.segments));
  const centralMeridian = [];
  for (let lat = -90; lat <= 90; lat += 2) centralMeridian.push(projectHeliographic(lat, g.l0Deg, g, { rotateP }));
  strokeSegments([centralMeridian.filter((p) => p.visible)]);

  ctx.lineWidth = 1.6;
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.9)';
  ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.stroke();

  // Rotation axis: through both poles, extended beyond the limb; a far-side pole is drawn dashed.
  const north = projectHeliographic(90, 0, g, { rotateP });
  const south = projectHeliographic(-90, 0, g, { rotateP });
  const axisLength = Math.hypot(north.x, north.y) || 1;
  const ux = north.x / axisLength; const uy = north.y / axisLength;
  ctx.strokeStyle = 'rgba(103, 232, 249, 0.85)';
  ctx.lineWidth = 1.4;
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(...toCanvas({ x: ux * 1.18, y: uy * 1.18 }));
  ctx.lineTo(...toCanvas({ x: ux * 1.0, y: uy * 1.0 }));
  ctx.moveTo(...toCanvas({ x: -ux * 1.0, y: -uy * 1.0 }));
  ctx.lineTo(...toCanvas({ x: -ux * 1.12, y: -uy * 1.12 }));
  ctx.stroke();
  ctx.setLineDash([4, 4]);
  ctx.beginPath(); ctx.moveTo(...toCanvas(south)); ctx.lineTo(...toCanvas(north)); ctx.stroke();
  ctx.setLineDash([]);

  ctx.font = '12px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#67e8f9';
  ctx.fillText('Solar N', ...toCanvas({ x: ux * 1.27, y: uy * 1.27 }));
  ctx.fillText('S', ...toCanvas({ x: -ux * 1.19, y: -uy * 1.19 }));

  // Sky directions (east left, west right). With solar north up the sky frame is turned by -P.
  const turn = rotateP ? 0 : -g.pAngleDeg * Math.PI / 180;
  const sky = (x, y) => ({ x: x * Math.cos(turn) - y * Math.sin(turn), y: x * Math.sin(turn) + y * Math.cos(turn) });
  ctx.fillStyle = 'rgba(207, 233, 245, 0.75)';
  ctx.fillText('Celestial N', ...toCanvas(sky(0, 1.42)));
  ctx.fillText('E', ...toCanvas(sky(-1.16, 0)));
  ctx.fillText('W', ...toCanvas(sky(1.16, 0)));
  ctx.strokeStyle = 'rgba(207, 233, 245, 0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(...toCanvas(sky(0, 1.07))); ctx.lineTo(...toCanvas(sky(0, 1.34))); ctx.stroke();

  // The claim, on the disc itself.
  ctx.fillStyle = 'rgba(253, 230, 138, 0.82)';
  ctx.font = `${Math.max(11, Math.min(15, radius * 0.07))}px Inter, system-ui, sans-serif`;
  ctx.fillText('GEOMETRY ONLY — IMAGERY PENDING', cx, cy + radius * 0.62);
}

/**
 * @param {object} p
 * @param {AbortSignal} p.signal module signal (context.signal)
 * @param {(state: string, meta: object) => void} [p.setRuntime] context.setRuntime
 * @param {boolean} [p.embedded] mounted in the Atlas
 * @param {string} [p.search] location.search (time / timeNote from the Atlas)
 * @param {() => Promise<object|null>} [p.loadAstronomy]
 * @returns {Promise<() => void>} cleanup
 */
export async function startSunApp({ signal, setRuntime, embedded = false, search = window.location.search, loadAstronomy = loadAstronomyEngine } = {}) {
  const $ = (id) => document.getElementById(id);
  const canvas = $('sunStage');
  const panel = $('sunPanel');
  const header = document.querySelector('.sun-header');
  const footer = document.querySelector('.sun-provenance');
  const rows = $('sunReadout');
  const status = $('sunStatus');
  const timeInput = $('sunTime');
  const nowButton = $('sunTimeNow');
  const timeNote = $('sunTimeNote');
  const sources = $('sunSources');
  document.body.classList.toggle('is-atlas-embedded', embedded);

  const publisher = createSunRuntimePublisher(setRuntime);
  const params = new URLSearchParams(search || '');
  const startTime = validateObservatoryTime(params.get('time'));
  let followNow = !startTime;
  let sceneTime = startTime ? new Date(startTime) : new Date();
  let rotateP = true;
  let astronomy = null;
  let geometry = null;
  let clock = 0;
  let disposed = false;

  if (startTime) {
    timeNote.textContent = 'Scene time received from the Atlas.';
    timeNote.hidden = false;
  } else if (params.get('timeNote') === 'not-restored') {
    timeNote.textContent = 'The previous scene time was not restored; showing now.';
    timeNote.hidden = false;
  }

  sources.replaceChildren(...SUN_SOURCES.map((id) => {
    const source = SOURCE_DEFINITIONS[id];
    const item = document.createElement('li');
    const title = document.createElement('strong');
    title.textContent = `${source.title} (${source.provenance})`;
    const text = document.createElement('span');
    text.textContent = `${source.license}`;
    item.append(title, text);
    return item;
  }));

  const render = () => {
    if (disposed) return;
    drawDisc(canvas, geometry, { rotateP, panelRect: panel?.getBoundingClientRect(), headerRect: header?.getBoundingClientRect(), footerRect: footer?.getBoundingClientRect() });
  };

  const update = () => {
    if (disposed || !astronomy) return;
    if (followNow) sceneTime = new Date();
    geometry = solarDiscGeometry(astronomy, sceneTime);
    rows.replaceChildren(...geometryRows(geometry).flatMap(([label, value]) => {
      const dt = document.createElement('dt'); dt.textContent = label;
      const dd = document.createElement('dd'); dd.textContent = value;
      return [dt, dd];
    }));
    if (document.activeElement !== timeInput) timeInput.value = toUtcInputValue(sceneTime);
    nowButton.setAttribute('aria-pressed', String(followNow));
    canvas.setAttribute('aria-label', `Solar disc geometry seen from the Earth at ${geometry.time.slice(0, 16).replace('T', ' ')} UTC: P ${signed(geometry.pAngleDeg, 2)}°, B0 ${signed(geometry.b0Deg, 2)}°, L0 ${fmt(geometry.l0Deg, 2)}°. Geometry only, imagery pending.`);
    render();
  };

  timeInput.addEventListener('change', () => {
    const value = fromUtcInputValue(timeInput.value);
    timeInput.setAttribute('aria-invalid', String(!value));
    if (!value) { timeInput.value = toUtcInputValue(sceneTime); return; }
    followNow = false;
    sceneTime = new Date(value);
    timeNote.hidden = true;
    update();
  }, { signal });
  nowButton.addEventListener('click', () => { followNow = true; timeNote.hidden = true; update(); }, { signal });
  document.querySelectorAll('input[name="sunOrientation"]').forEach((input) => {
    input.addEventListener('change', () => { rotateP = input.value === 'sky'; update(); }, { signal });
  });
  window.addEventListener('resize', render, { signal });
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(render) : null;
  if (panel) observer?.observe(panel);

  publisher.start();
  status.textContent = 'Loading the ephemeris module…';
  astronomy = await loadAstronomy();
  if (signal?.aborted) {
    disposed = true;
    observer?.disconnect();
    publisher.stop();
    return () => {};
  }
  if (!astronomy) {
    publisher.update({ astronomy: 'unavailable' });
    status.textContent = 'Astronomy Engine unavailable: no geometry can be computed. Imagery is pending as well.';
    status.dataset.state = 'unavailable';
  } else {
    publisher.update({ astronomy: 'loaded' });
    status.textContent = 'Geometry only — imagery pending. Computed from an ephemeris (physical model); nothing here is an observation.';
    status.dataset.state = 'geometry';
    update();
    clock = window.setInterval(() => { if (followNow) update(); }, SUN_CLOCK_INTERVAL_MS);
  }

  return () => {
    disposed = true;
    window.clearInterval(clock);
    observer?.disconnect();
    publisher.stop();
  };
}
