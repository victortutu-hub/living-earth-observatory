// LOT 85 (SUN-01) + LOT 87 (SUN-03): the Living Sun page.
// Observational mode (SUN-03): the solar disc seen by SDO, from Helioviewer tiles through the proxy branch /helioviewer
// (src/sun/helioviewer-client.js), only the tiles in view, at the scale of the zoom (4.8 / 2.4 / 1.2 arcsec per px).
// Six instruments (AIA 171/193/304/131, HMI continuum, HMI magnetogram); the switch keeps the centre and the zoom.
// Each instrument shows its own observation time (DATE-OBS of its header) and age: the images are not simultaneous.
// The heliographic grid comes from the header of the displayed image (src/sun/sun-imagery-geometry.js, decision C).
// Sky mode turns the image by P on screen (Astronomy Engine at the image's observation time); the data are not changed.
// Stale-while-revalidate: a cached image is shown at once (marked stale cache) and replaced when the fresh one is ready.
// Without imagery or cache (no proxy, no network, refused) the page goes back to the LOT 85 computed geometry and says so.
// LOT 88: without an answer in 8 s the page says the image is delayed and goes on asking in the background (backoff); the
// browser cache of the images is bounded (src/sun/sun-cache.js). LOT 91: it is written after the picture is on screen.
// LOT 90: the geometry is drawn only when no image comes; until the first complete image the stage stays dark (holdStage),
// then pictures change by a crossfade (#sunStageFade). Space weather (NOAA SWPC): src/sun/space-weather-panel.js.
// LOT 93 (SUN-05): the time-lapse of the last 24 h (sun-timelapse-panel.js). While it is open the stage shows its frame: one
// whole image as delivered, never two mixed (no crossfade either); without a frame the still image stays.
// LOT 95 (SUN-06): the NOAA active regions, turned to the time of the image on the stage and projected with its header
// (active-regions.js, active-regions-panel.js); hidden while the time-lapse plays, back on a paused frame.
// LOT 96: the Sun comes first and alone. The images are asked for before anything of NOAA; the active regions and the space
// weather are asked for and drawn behind safely(): their failure leaves the disc on the stage. Without the ephemeris in
// 8 s the page goes on without it (a plain outline, or the image with solar north up) and takes it when it comes. After a
// 429 nothing is asked again before the time the proxy gave (Retry-After).
// Resources: listeners on the module signal; one AbortController per imagery load (aborted on time change, instrument
// change of its tiles, dispose); decoded tiles are ImageBitmaps in a bounded cache, closed on eviction and on dispose;
// the clock interval and the resize observers are released by the cleanup (NO_UNOWNED_ASYNC_RESOURCES); work finishing
// after dispose draws nothing and keeps nothing (DESTROYED_IS_TERMINAL).
import { loadAstronomyEngine } from '../earth/astronomy-runtime.js';
import { SOURCE_DEFINITIONS } from '../config/source-registry.js';
import { validateObservatoryTime } from '../core/observatory/observatory-messages.js';
import { RUNTIME_STATE } from '../core/runtime/runtime-states.js';
import { heliographicGrid, projectHeliographic, solarDiscGeometry } from './solar-disc-geometry.js';
import { createSpaceWeatherPanel } from './space-weather-panel.js';
import { DAY_MS, sceneCoverage } from './space-weather.js';
import { regionsOnDisc, reportAt } from './active-regions.js';
import { createRegionsPanel, drawRegions, regionUnder } from './active-regions-panel.js';
import { createSunCacheKeeper } from './sun-cache.js';
import { SUN_LAPSE_NARROW, createLapsePanel } from './sun-timelapse-panel.js';
import { formatDuration, observationAge } from './sun-format.js';
import { createSunRuntimePublisher } from './sun-runtime-state.js';
import {
  SUN_FIRST_TIMEOUT_MS, SUN_INSTRUMENTS, SUN_RETRY_TIMEOUT_MS, SUN_TILE_PX, chooseTileScale, closestImageDate, createHelioviewerClient, instrumentProvenance,
  sunProxyBase, tilesForRect,
} from './helioviewer-client.js';
import { HV_NOMINAL_RADIUS_ARCSEC, discLayout, fieldEdge, imageFrameFromHeader, skyDirections, viewTransform } from './sun-imagery-geometry.js';
import { createSwpcClient } from './swpc-client.js';

export { formatDuration, observationAge };
export const SUN_CLOCK_INTERVAL_MS = 60_000;
export const SUN_SOURCES = Object.freeze(['helioviewerSdo', 'astronomy', 'swpcObserved', 'swpcForecast', 'swpcRegions']);
const REGION_FILE_MS = 32 * DAY_MS; // NOAA keeps about 30 days of region reports: nothing is asked for an older scene
const CLICK_PX = 6; // a longer move of the pointer is a drag
export const SUN_TILE_CACHE_LIMIT = 64;
export const SUN_ZOOM_STEP = 1.6;
/** The wait a refused request was given (HTTP 429), in ms; null for any other failure (pure; tested). */
export function rateLimitWaitMs(error) {
  for (let e = error; e; e = e.cause) if (e.status === 429) return Math.min(RATE_LIMIT_MAX_WAIT_MS, Number.isFinite(e.retryAfter) ? e.retryAfter : 0);
  return null;
}
export const SUN_RETRY_DELAYS_MS = Object.freeze([2_000, 5_000, 15_000, 30_000, 60_000]); // the last one repeats
const PAN_LIMIT_ARCSEC = 1300;
const RATE_LIMIT_MAX_WAIT_MS = 60 * 60_000; // the proxy's longest window is one hour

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

/** Rows of the displayed image, from its header frame and closest-image record (pure; tested). */
export function imageRows(instrument, image, frame, tileScale) {
  return [
    ['Instrument', `${instrument.label} (${instrument.instrument})`],
    ['Observed (DATE-OBS)', frame?.observedAt ? `${frame.observedAt.slice(0, 19).replace('T', ' ')} UTC` : '–'],
    ['L0 of the image (CRLN_OBS, seen from SDO)', frame?.ok ? `${fmt(frame.grid.l0Deg, 2)}°` : '–'],
    ['B0 of the image (CRLT_OBS)', frame?.ok ? `${signed(frame.grid.b0Deg, 2)}°` : '–'],
    ['Disc radius (RSUN_OBS)', frame?.ok ? `${fmt(frame.rsunObsArcsec, 1)}″` : '–'],
    ['Carrington rotation (CAR_ROT)', frame?.carringtonRotation ? `CR ${frame.carringtonRotation}` : '–'],
    ['Tiles shown', tileScale ? `${tileScale}″/px (Helioviewer frame, 1 au)` : '–'],
    ['Helioviewer image id', image?.id || '–'],
  ];
}

/** Spread of the observation times of the loaded images (pure; tested): they are never simultaneous. */
export function observationSpread(times) {
  const values = times.map((t) => Date.parse(t)).filter(Number.isFinite);
  if (values.length < 2) return null;
  return Math.max(...values) - Math.min(...values);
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

function prepareCanvas(canvas) {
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
  return { ctx, dpr, width, height };
}

// LOT 85: the computed geometry alone (no image), the fallback of the observational mode.
function drawDisc(canvas, g, { rotateP, panelRect, headerRect, footerRect, claim = 'GEOMETRY ONLY — IMAGERY PENDING' }) {
  const { ctx, width, height } = prepareCanvas(canvas);
  const { cx, cy, radius } = discLayout(width, height, { panelRect, headerRect, footerRect });
  delete canvas.dataset.discCx;
  const write = () => { // the claim, on the disc itself
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(253, 230, 138, 0.82)';
    ctx.font = `${Math.max(11, Math.min(15, radius * 0.07))}px Inter, system-ui, sans-serif`;
    ctx.fillText(claim, cx, cy + radius * 0.62);
  };
  if (!g) { // LOT 96: no ephemeris: only the outline, without any direction or grid
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.9)';
    ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.stroke();
    write();
    return;
  }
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

  write();
}

// LOT 90: nothing observed to show yet and no reason to fall back: a dark stage with one quiet line.
function holdStage(canvas, text, layoutOptions) {
  const { ctx, width, height } = prepareCanvas(canvas);
  const { cx, cy } = discLayout(width, height, layoutOptions);
  ctx.font = '12px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(207, 233, 245, 0.7)';
  ctx.fillText(text, cx, cy);
  delete canvas.dataset.discCx;
}

/** The view of an image: where its frame lands on the canvas (also used before anything is drawn, to ask for its tiles). */
function imageryTransform(canvas, { view, layoutOptions, pAngleDeg, rotateP }) {
  const layout = discLayout(canvas.clientWidth, canvas.clientHeight, layoutOptions);
  const t = viewTransform({ anchor: { x: layout.cx, y: layout.cy }, fitRadiusPx: layout.radius, zoom: view.zoom, centre: view.centre, pAngleDeg: rotateP ? pAngleDeg ?? 0 : 0 });
  return { layout, t };
}

// LOT 87: the SDO image (tiles), the grid from its header, the direction labels.
// pAngleDeg: P of the image (the labels, in both orientations); rotateP: whether the view is turned by it (sky).
// LOT 93: picture: a whole frame of the time-lapse instead of the tiles, over the same field (fieldEdge).
function drawImagery(canvas, { view, layoutOptions, frame, tiles, picture = null, image, showGrid, pAngleDeg, rotateP, labelBoxes = [] }) {
  const { ctx, dpr, width, height } = prepareCanvas(canvas);
  const { layout, t } = imageryTransform(canvas, { view, layoutOptions, pAngleDeg, rotateP });
  const k = t.pxPerArcsec;
  const a = k * Math.cos(t.theta); const b = k * Math.sin(t.theta);
  const e = layout.cx - (a * view.centre.x - b * view.centre.y);
  const f = layout.cy - (b * view.centre.x + a * view.centre.y);

  // Tiles of the displayed image, coarse scales first (a finer tile covers a coarser one when both are there).
  ctx.save();
  ctx.setTransform(a * dpr, b * dpr, -b * dpr, a * dpr, e * dpr, f * dpr);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const rect = t.frameRect(0, 0, width, height);
  if (picture) { const f = fieldEdge(image, frame); ctx.drawImage(picture, f.minX, f.minY, f.maxX - f.minX, f.maxY - f.minY); }
  const ready = picture ? [] : [...tiles.values()].filter((tile) => tile.imageId === image.id && tile.bitmap)
    .sort((p, q) => q.scale - p.scale);
  for (const tile of ready) {
    const span = SUN_TILE_PX * tile.scale;
    const x0 = tile.x * span; const y0 = tile.y * span;
    if (x0 > rect.maxX || x0 + span < rect.minX || y0 > rect.maxY || y0 + span < rect.minY) continue;
    // A hair of overlap hides the seams between neighbouring tiles.
    ctx.drawImage(tile.bitmap, x0, y0, span + tile.scale * 0.5, span + tile.scale * 0.5);
  }
  // Only the last band of the detector's square is softened, in the image's own (turned) frame: no hard straight edge,
  // the corona and the corners stay as delivered.
  if (frame?.ok) {
    const { minX, maxX, minY, maxY, band } = fieldEdge(image, frame);
    const soften = (x0, y0, x1, y1, rx, ry, rw, rh) => {
      const shade = ctx.createLinearGradient(x0, y0, x1, y1);
      for (let i = 0; i <= 8; i += 1) { const u = i / 8; shade.addColorStop(u, `rgba(0, 0, 0, ${u * u * (3 - 2 * u)})`); }
      ctx.fillStyle = shade;
      ctx.fillRect(rx, ry, rw, rh);
    };
    const o = band; // a little beyond the side too
    soften(maxX - band, 0, maxX, 0, maxX - band, minY - o, band + o, maxY - minY + 2 * o);
    soften(minX + band, 0, minX, 0, minX - o, minY - o, band + o, maxY - minY + 2 * o);
    soften(0, maxY - band, 0, maxY, minX - o, maxY - band, maxX - minX + 2 * o, band + o);
    soften(0, minY + band, 0, minY, minX - o, minY - o, maxX - minX + 2 * o, band + o);
  }
  ctx.restore();

  if (!frame?.ok) return t;
  const R = frame.radius;
  const c = frame.centre;
  const unitToScreen = (p) => t.toScreen(c.x + p.x * R, c.y - p.y * R);
  const limbCentre = t.toScreen(c.x, c.y);
  canvas.dataset.discCx = limbCentre.x.toFixed(2);
  canvas.dataset.discCy = limbCentre.y.toFixed(2);
  canvas.dataset.discR = (R * k).toFixed(2);

  if (showGrid) {
    const grid = heliographicGrid(frame.grid, { rotateP: false });
    const strokeSegments = (segments) => segments.forEach((segment) => {
      ctx.beginPath();
      segment.forEach((p, i) => { const s = unitToScreen(p); if (i) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y); });
      ctx.stroke();
    });
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(253, 230, 138, 0.32)';
    grid.parallels.filter((line) => line.lat !== 0).forEach((line) => strokeSegments(line.segments));
    grid.meridians.forEach((line) => strokeSegments(line.segments));
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = 'rgba(253, 230, 138, 0.7)';
    grid.parallels.filter((line) => line.lat === 0).forEach((line) => strokeSegments(line.segments));
    const centralMeridian = [];
    for (let lat = -90; lat <= 90; lat += 2) centralMeridian.push(projectHeliographic(lat, frame.grid.l0Deg, frame.grid, { rotateP: false }));
    strokeSegments([centralMeridian.filter((p) => p.visible)]);
    // The limb of the header (RSUN_OBS): compared with the edge of the disc in the image (LOT 87 check).
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(103, 232, 249, 0.75)';
    ctx.beginPath(); ctx.arc(limbCentre.x, limbCentre.y, R * k, 0, Math.PI * 2); ctx.stroke();
  }

  // Directions: solar north from the image (up in the image), celestial north turned by -P from it.
  const along = (ux, uyUp, r) => unitToScreen({ x: ux * r, y: uyUp * r });
  ctx.font = '12px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const label = (text, at, colour) => {
    if (at.x < 8 || at.y < 8 || at.x > width - 8 || at.y > height - 8) return;
    ctx.fillStyle = 'rgba(3, 6, 13, 0.8)'; // readable on the bright photosphere (contrast >= 4.5)
    const w = ctx.measureText(text).width + 8;
    ctx.fillRect(at.x - w / 2, at.y - 8, w, 16);
    labelBoxes.push({ x0: at.x - w / 2, y0: at.y - 8, x1: at.x + w / 2, y1: at.y + 8 });
    ctx.fillStyle = colour;
    ctx.fillText(text, at.x, at.y);
  };
  label('Solar N', along(0, 1, 1.12), '#67e8f9');
  if (Number.isFinite(pAngleDeg)) {
    const { north, east, west } = skyDirections(pAngleDeg);
    label('Celestial N', along(north.x, north.y, 1.3), 'rgba(207, 233, 245, 0.9)');
    label('E', along(east.x, east.y, 1.1), 'rgba(207, 233, 245, 0.9)');
    label('W', along(west.x, west.y, 1.1), 'rgba(207, 233, 245, 0.9)');
  }
  return t;
}

/**
 * @param {object} p
 * @param {AbortSignal} p.signal module signal (context.signal)
 * @param {(state: string, meta: object) => void} [p.setRuntime] context.setRuntime
 * @param {boolean} [p.embedded] mounted in the Atlas
 * @param {string} [p.search] location.search (time / timeNote from the Atlas, proxyBase in development)
 * @param {() => Promise<object|null>} [p.loadAstronomy]
 * @param {object} [p.client] Helioviewer client (tests)
 * @param {object} [p.weatherClient] SWPC client (tests)
 * @returns {Promise<() => void>} cleanup
 */
export async function startSunApp({
  signal, setRuntime, embedded = false, search = window.location.search, loadAstronomy = loadAstronomyEngine,
  client = createHelioviewerClient({ base: sunProxyBase({ ...window.location, search, hostname: window.location.hostname, origin: window.location.origin }) }),
  cacheKeeper = null,
  weatherClient = createSwpcClient({ proxyBase: client.base }),
} = {}) {
  const $ = (id) => document.getElementById(id);
  const canvas = $('sunStage');
  const fadeCanvas = $('sunStageFade');
  const panel = $('sunPanel');
  const header = document.querySelector('.sun-header');
  const footer = document.querySelector('.sun-provenance');
  const rows = $('sunReadout');
  const imageReadout = $('sunImageReadout');
  const status = $('sunStatus');
  const claim = $('sunClaim');
  const timeInput = $('sunTime');
  const nowButton = $('sunTimeNow');
  const timeNote = $('sunTimeNote');
  const sources = $('sunSources');
  const instrumentList = $('sunInstruments');
  const spreadNote = $('sunSpread');
  const provenanceNote = $('sunImageProvenance');
  const legend = $('sunMagLegend');
  const gridToggle = $('sunGrid');
  const regionToggle = $('sunRegionsToggle');
  const zoomIn = $('sunZoomIn');
  const zoomOut = $('sunZoomOut');
  const zoomFit = $('sunZoomFit');
  document.body.classList.toggle('is-atlas-embedded', embedded);

  const publisher = createSunRuntimePublisher(setRuntime);
  const params = new URLSearchParams(search || '');
  const startTime = validateObservatoryTime(params.get('time'));
  const startInstrument = SUN_INSTRUMENTS.find((item) => item.key === params.get('instrument')) || SUN_INSTRUMENTS[0];
  let followNow = !startTime;
  let sceneTime = startTime ? new Date(startTime) : new Date();
  let rotateP = true;
  let showGrid = true;
  let astronomy = null;
  let astronomySettled = false;
  let rememberedId = null;
  const keeper = cacheKeeper || createSunCacheKeeper({ displayedId: () => selectedImage()?.id ?? null });
  client.onStored?.(() => keeper.schedule());
  // LOT 88: waiting for the selected image. delayed: the first timeout passed (or a request failed) without an image.
  let delayed = false;
  let waitTimer = 0;
  let retryTimer = 0;
  let retryCount = 0;
  let geometry = null;
  let clock = 0;
  let disposed = false;
  let instrument = startInstrument;
  const view = { zoom: 1, centre: { x: 0, y: 0 } };

  // Imagery state. closest: per instrument key -> { image, proxyStatus, state, error }; headers: per image id.
  let closestDate = null;
  let closestController = null;
  const closest = new Map();
  const headers = new Map();
  let headerController = null;
  const tiles = new Map(); // `${imageId}:${scale}:${x}:${y}` -> { imageId, scale, x, y, bitmap, state, error, controller, used }
  let tileUse = 0;
  let lastTransform = null;
  let currentScale = null;
  let revealedId = null; // the image that has been complete on screen: it stays drawn while sharper tiles load
  let shown = null; // 'hold' | 'geometry' | 'image:<id>'
  let weather = null;
  let regionsPanel = null;
  let showRegions = true;
  let regionHits = []; // what the pointer can pick on the stage
  let reportL0 = null; // { validAt, l0Deg } of the report in use
  let lapse = null;
  let firstView = false; // the stage has shown an image or the geometry: only then are the NOAA regions asked for
  let retryAt = 0; // when the next retry runs
  let waitUntil = 0; // after a 429: no retry before this time

  // LOT 96: what belongs to NOAA never stops the Sun. One message per part in the console (and in ?debug=1).
  const faults = new Set();
  function safely(part, task, fallback = null) {
    try { return task(); } catch (error) {
      if (!faults.has(part)) { faults.add(part); console.error(`[Living Sun] ${part} failed; the Sun goes on without it.`, error); }
      return fallback;
    }
  }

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
    text.textContent = source.credit ? `${source.credit}. Credit status: ${source.creditStatus}. ${source.license}` : source.license;
    item.append(title, text);
    return item;
  }));

  // The instrument switch: one radio per instrument, its observation time and age beside it.
  const instrumentRows = new Map();
  instrumentList.replaceChildren(...SUN_INSTRUMENTS.map((item) => {
    const label = document.createElement('label');
    label.className = 'sun-instrument';
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'sunInstrument';
    input.value = item.key;
    input.checked = item === instrument;
    const name = document.createElement('span');
    name.className = 'sun-instrument-name';
    name.textContent = item.label;
    const time = document.createElement('span');
    time.className = 'sun-instrument-time';
    time.textContent = '…';
    label.title = item.note;
    label.append(input, name, time);
    input.addEventListener('change', () => { if (input.checked) selectInstrument(item); }, { signal });
    instrumentRows.set(item.key, { input, time });
    return label;
  }));

  const layoutOptions = () => ({ panelRect: panel?.getBoundingClientRect(), headerRect: header?.getBoundingClientRect(), footerRect: footer?.getBoundingClientRect() });
  const selectedClosest = () => closest.get(instrument.key);
  const selectedImage = () => selectedClosest()?.image || null;
  const selectedFrame = () => { const image = selectedImage(); return image ? headers.get(image.id)?.frame || null : null; };
  // P at the observation time of the image on the stage; null when unknown (no sky directions are claimed then).
  const pForImage = () => {
    const observedAt = lapse?.view()?.observedAt || selectedFrame()?.observedAt;
    if (!astronomy || !observedAt) return geometry?.pAngleDeg ?? null;
    try { return solarDiscGeometry(astronomy, new Date(observedAt)).pAngleDeg; } catch (_) { return geometry?.pAngleDeg ?? null; }
  };

  const isTimeout = (error) => /timeout|timed out/i.test(String(error || ''));
  const displayedBitmaps = () => { const id = selectedImage()?.id; return Boolean(id) && [...tiles.values()].some((tile) => tile.imageId === id && tile.bitmap); };
  function imageryState() {
    const state = loadState();
    if (state === 'loading') return delayed ? 'delayed' : 'loading';
    if (state === 'unavailable' && isTimeout(selectedClosest()?.error || headers.get(selectedImage()?.id)?.error || firstTileError())) return 'delayed';
    return state;
  }
  const firstTileError = () => { const key = visibleTileKeys().find((item) => tiles.get(item)?.error); return key ? tiles.get(key).error : null; };

  function loadState() {
    const entry = selectedClosest();
    if (!entry) return 'loading';
    if (entry.error && !entry.image) return 'unavailable';
    const image = entry.image;
    if (!image) return 'loading';
    const head = headers.get(image.id);
    if (!head || head.loading) return 'loading';
    if (head.error && !head.frame) return 'unavailable';
    const visible = visibleTileKeys();
    if (!visible.length) return 'loading'; // not drawn yet: the first draw computes the view and asks for its tiles
    const states = visible.map((key) => tiles.get(key));
    if (states.some((tile) => !tile || tile.state === 'loading')) return 'loading';
    const loaded = states.filter((tile) => tile.bitmap);
    if (!loaded.length) return 'unavailable';
    const stale = entry.proxyStatus === 'stale-cache' || entry.state === RUNTIME_STATE.STALE
      || head.proxyStatus === 'stale-cache' || head.state === RUNTIME_STATE.STALE
      || loaded.some((tile) => tile.state === RUNTIME_STATE.STALE);
    if (stale) return 'stale';
    return loaded.length < states.length ? 'partial' : 'live';
  }

  // The tiles of the whole canvas, also behind the panel and the footer (no tile edge through the corona).
  // The rectangle is taken after the turn by P. margin: the neighbours loaded ahead (they do not hold the state back).
  function visibleTileKeys(imageId = selectedImage()?.id, margin = 0) {
    if (!imageId || !lastTransform || !currentScale) return [];
    const rect = lastTransform.frameRect(0, 0, canvas.clientWidth, canvas.clientHeight);
    return tilesForRect(rect, currentScale, margin).map(({ x, y }) => `${imageId}:${currentScale}:${x}:${y}`);
  }

  /** What belongs on the stage: the image once it is complete, the geometry only when no image comes, else a dark hold. */
  function stageKind(state = imageryState()) {
    if (!astronomySettled) return 'hold'; // P is needed first: never a first frame in the wrong orientation
    const image = selectedImage();
    if (state === 'unavailable') return 'geometry';
    if (image && selectedFrame()?.ok && displayedBitmaps()) {
      if (state !== 'loading') revealedId = image.id;
      if (revealedId === image.id) return `image:${image.id}`;
    }
    return state === 'delayed' ? 'geometry' : 'hold';
  }

  // The old picture fades over the new one. Started before the stage is redrawn; a fade still running is kept in it.
  function crossfade() {
    if (!fadeCanvas || !canvas.width || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const left = fadeCanvas.classList.contains('is-fading') ? Number(window.getComputedStyle(fadeCanvas).opacity) || 0 : 0;
    const copy = document.createElement('canvas');
    copy.width = canvas.width; copy.height = canvas.height;
    const c = copy.getContext('2d');
    c.fillStyle = '#000'; c.fillRect(0, 0, copy.width, copy.height);
    c.drawImage(canvas, 0, 0);
    if (left > 0.01) { c.globalAlpha = left; c.drawImage(fadeCanvas, 0, 0, copy.width, copy.height); }
    endFade();
    fadeCanvas.width = copy.width; fadeCanvas.height = copy.height;
    fadeCanvas.getContext('2d').drawImage(copy, 0, 0);
    fadeCanvas.hidden = false;
    void fadeCanvas.offsetWidth; // opacity 1 is laid out before the transition starts
    fadeCanvas.classList.add('is-fading');
  }
  function endFade() { if (fadeCanvas) { fadeCanvas.classList.remove('is-fading'); fadeCanvas.hidden = true; } }
  fadeCanvas?.addEventListener('transitionend', endFade, { signal });

  function publishImagery() {
    const state = imageryState();
    if (!lapse?.view()) publisher.update({ imagery: state });
    watchWait(state);
    if (astronomySettled && lapse?.view()) { publishLapse(); return; }
    const image = selectedImage();
    if (state === 'live' && followNow && image.id !== rememberedId) {
      rememberedId = image.id;
      client.rememberShown?.(instrument.sourceId, image)?.catch?.(() => { /* a full cache only loses the next quick start */ });
    }
    const frame = selectedFrame();
    if (state === 'unavailable') {
      const error = selectedClosest()?.error || headers.get(image?.id)?.error || firstTileError() || 'no tile could be loaded';
      const limited = waitUntil > Date.now();
      status.textContent = `SDO imagery unavailable (${limited ? 'too many requests, HTTP 429' : error}). ${geometry ? 'Showing the computed geometry instead (physical model, not an observation)' : 'Showing only an outline of the disc'}; ${limited ? `the next try is at ${new Date(Math.max(waitUntil, retryTimer ? retryAt : 0)).toISOString().slice(11, 19)} UTC, when the proxy allows it` : 'retrying in the background'}.`;
      status.dataset.state = 'unavailable';
    } else if (state === 'delayed') {
      status.textContent = displayedBitmaps()
        ? `${instrument.label}: the sharper tiles are delayed; the image already loaded stays on screen, still trying in the background.`
        : `${instrument.label} is delayed: no complete answer within ${SUN_FIRST_TIMEOUT_MS / 1000} s. Showing ${geometry ? 'the computed geometry meanwhile (physical model, not an observation)' : 'only an outline of the disc'}; still trying in the background.`;
      status.dataset.state = 'delayed';
    } else if (state === 'loading') {
      status.textContent = `Loading ${instrument.label} through the observatory proxy…`;
      status.dataset.state = 'loading';
    } else {
      status.textContent = state === 'stale'
        ? selectedClosest()?.revalidating
          ? `${instrument.label}: shown from the browser cache (stale) while a fresh image is requested.`
          : `${instrument.label}: shown from a stale cache (the proxy or the network could not refresh it).`
        : state === 'partial'
          ? `${instrument.label}: some tiles in view could not be loaded (shown dark).`
          : `${instrument.label}: SDO image loaded through the observatory proxy.`;
      status.dataset.state = state;
    }
    const kind = stageKind(state);
    const observed = kind.startsWith('image');
    claim.replaceChildren();
    const tag = document.createElement('span');
    tag.className = 'sun-tag';
    tag.textContent = observed ? 'observed' : 'physical-model';
    if (kind === 'hold') claim.append(document.createTextNode('Loading — no image shown yet.'));
    else if (!observed && !geometry) claim.append(document.createTextNode('Outline only — no ephemeris and no SDO image shown.'));
    else claim.append(tag, document.createTextNode(observed
      ? ` ${instrumentProvenance(instrument).replace(/^observed · /, '')}. Not calibrated radiance.`
      : ' Geometry only — no SDO image shown.'));
    provenanceNote.textContent = observed ? `${instrument.label}: ${instrument.note}.` : '';
    legend.hidden = !(observed && instrument.kind === 'magnetogram');
    const credit = SOURCE_DEFINITIONS.helioviewerSdo.credit;
    footer.textContent = observed && frame?.observedAt
      // The polarity key stays in the panel legend and the claim, so the footer keeps the same height on every instrument.
      ? `${instrument.label} · ${frame.observedAt.slice(0, 19).replace('T', ' ')} UTC · ${instrumentProvenance(instrument).replace(/ polarity:.*$/, '')} · ${credit} (credit provisional)`
      : kind === 'hold' ? 'Loading SDO imagery…'
      : geometry ? 'Geometry: Astronomy Engine 2.1.19 (MIT) · physical model, not an observation · SDO imagery not shown'
      : 'Outline of the disc only · no ephemeris · SDO imagery not shown';
    imageReadout.replaceChildren(...imageRows(instrument, image, frame, observed ? currentScale : null).flatMap(([labelText, value]) => {
      const dt = document.createElement('dt'); dt.textContent = labelText;
      const dd = document.createElement('dd'); dd.textContent = value;
      return [dt, dd];
    }));
    for (const button of [zoomIn, zoomOut, zoomFit]) button.disabled = !observed;
  }

  /** The texts of the page while a frame of the time-lapse is on the stage. */
  function publishLapse() {
    const frame = lapse.view();
    const stale = frame.state === RUNTIME_STATE.STALE;
    publisher.update({ imagery: stale ? 'stale' : 'live' });
    const text = stale ? `${instrument.label}, time-lapse: this frame comes from a stale cache.` : `${instrument.label}, time-lapse: SDO images loaded through the observatory proxy.`;
    if (status.textContent !== text) status.textContent = text; // a live region: not repeated at every frame
    status.dataset.state = stale ? 'stale' : 'live';
    const tag = document.createElement('span');
    tag.className = 'sun-tag';
    tag.textContent = 'observed';
    claim.replaceChildren(tag, ` ${instrumentProvenance(instrument).replace(/^observed · /, '')}. Not calibrated radiance.`);
    provenanceNote.textContent = `${instrument.label}: ${instrument.note}.`;
    legend.hidden = instrument.kind !== 'magnetogram';
    footer.textContent = `${instrument.label} · ${frame.observedAt.slice(0, 19).replace('T', ' ')} UTC · ${instrumentProvenance(instrument).replace(/ polarity:.*$/, '')} · ${SOURCE_DEFINITIONS.helioviewerSdo.credit} (credit provisional)`;
    imageReadout.replaceChildren(...imageRows(instrument, { id: frame.id }, frame.exact ? frame.frame : { observedAt: frame.observedAt }, null).flatMap(([labelText, value]) => {
      const dt = document.createElement('dt'); dt.textContent = labelText === 'Tiles shown' ? 'Frame shown' : labelText;
      const dd = document.createElement('dd'); dd.textContent = labelText === 'Tiles shown' ? `time-lapse, whole field, ${frame.width} px` : value;
      return [dt, dd];
    }));
    for (const button of [zoomIn, zoomOut, zoomFit]) button.disabled = false;
  }

  function updateInstrumentTimes() {
    const now = Date.now();
    const times = [];
    for (const item of SUN_INSTRUMENTS) {
      const entry = closest.get(item.key);
      const row = instrumentRows.get(item.key);
      if (!entry) { row.time.textContent = '…'; continue; }
      if (!entry.image) { row.time.textContent = entry.error ? 'unavailable' : '…'; continue; }
      const observedAt = headers.get(entry.image.id)?.frame?.observedAt || entry.image.observedAt;
      times.push(observedAt);
      const stale = entry.proxyStatus === 'stale-cache' || entry.state === RUNTIME_STATE.STALE ? ' · stale cache' : '';
      row.time.textContent = `${observedAt.slice(11, 19)} UTC · ${observationAge(observedAt, { now, sceneTime: sceneTime.toISOString(), followNow })}${stale}`;
    }
    const spread = observationSpread(times);
    spreadNote.textContent = spread === null ? ''
      : `Not simultaneous: each instrument shows its own nearest image; the observation times above span ${formatDuration(spread)} (HMI images reach Helioviewer later than AIA).`;
  }

  // ---- Active regions (LOT 95). The stage time is the observation time of the picture, never the scene time.
  function stageGeometry() {
    const frame = lapse?.view();
    if (frame) return { playing: frame.playing, grid: frame.exact && !frame.playing ? frame.frame : null };
    return { playing: false, grid: shown?.startsWith('image') ? selectedFrame() : null };
  }
  const sceneMs = () => (followNow ? Date.now() : sceneTime.getTime());
  const regionFileCovers = () => Date.now() - sceneMs() <= REGION_FILE_MS && sceneMs() <= Date.now() + 60_000;
  function regionModel() {
    const { playing, grid } = stageGeometry();
    // A paused frame of the time-lapse is its own moment: the report (and the flares) known then.
    const at = lapse?.view() && grid ? Math.min(sceneMs(), Date.parse(grid.observedAt)) : sceneMs();
    const base = { enabled: showRegions, report: null, regions: [], imageMs: null, sceneMs: at, playing, range: null, flares: null, flaresState: 'loading' };
    if (!weather || !regionFileCovers()) return { ...base, state: weather ? 'none' : faults.has('Space weather') ? 'unavailable' : 'loading' };
    const { data, state } = weather.series('regions');
    if (!data) return { ...base, state };
    const report = reportAt(data, at);
    if (!report) return { ...base, state: 'none', range: [data.days[0].validAt, data.days.filter((d) => d.validAt <= Date.now()).at(-1)?.validAt ?? data.days[0].validAt] };
    if (astronomy && reportL0?.validAt !== report.validAt) reportL0 = { validAt: report.validAt, l0Deg: solarDiscGeometry(astronomy, new Date(report.validAt)).l0Deg };
    const imageMs = grid?.observedAt ? Date.parse(grid.observedAt) : null;
    const events = weather.series('flareRegions');
    return {
      ...base, state, report, imageMs, flares: events.data, flaresState: events.state,
      regions: imageMs === null ? report.regions : regionsOnDisc(report, { imageMs, grid: grid.grid, reportL0Deg: reportL0?.l0Deg ?? null }),
    };
  }
  function paintRegions(labelBoxes) {
    regionHits = [];
    safely('Active regions on the disc', () => hitRegions(labelBoxes));
    canvas.dataset.regions = regionHits.map((h) => h.region).join(' ');
    regionsPanel?.render(); // a failure inside it is said in the panel
  }
  function hitRegions(labelBoxes) {
    const { grid } = stageGeometry();
    if (showRegions && grid?.ok && lastTransform) {
      const model = regionModel();
      const rects = [panel, header?.querySelector('.sun-brand'), header?.querySelector('.sun-return'), footer].map((node) => node?.getBoundingClientRect())
        .filter((r) => r?.width > 0).map((r) => ({ x0: r.left, y0: r.top, x1: r.right, y1: r.bottom }));
      if (model.imageMs !== null) {
        regionHits = drawRegions(canvas, {
          regions: model.regions, selected: regionsPanel?.selected ?? null, short: window.matchMedia(SUN_LAPSE_NARROW).matches, obstacles: [...rects, ...labelBoxes],
          toScreen: (p) => lastTransform.toScreen(grid.centre.x + p.x * grid.radius, grid.centre.y - p.y * grid.radius),
        });
      }
    }
  }

  function renderLapse(frame) {
    endFade();
    shown = 'lapse';
    client.storeInBackground?.();
    const pAngleDeg = pForImage();
    const labelBoxes = [];
    lastTransform = drawImagery(canvas, {
      labelBoxes, view, layoutOptions: layoutOptions(), frame: frame.frame, tiles, picture: frame.picture, image: frame.image, showGrid: showGrid && frame.exact && !frame.playing, pAngleDeg, rotateP,
    });
    Object.assign(canvas.dataset, { shown: 'lapse', imageId: frame.id, observedAt: frame.observedAt, pAngleDeg: pAngleDeg?.toFixed(3) ?? '', instrument: instrument.key, grid: String(showGrid && frame.exact && !frame.playing) });
    delete canvas.dataset.tileScale;
    paintRegions(labelBoxes);
    canvas.setAttribute('aria-label', `${instrument.label} images of the Sun by SDO, time-lapse${frame.playing ? ' (playing)' : `, frame observed ${frame.observedAt.slice(0, 16).replace('T', ' ')} UTC`}, processed for display by the Helioviewer Project.`);
  }

  const render = () => {
    if (disposed || !astronomySettled) return;
    const lapseFrame = lapse?.view();
    if (lapseFrame) { renderLapse(lapseFrame); return; }
    if (selectedImage() && selectedFrame()?.ok) { // the tiles in view are asked for before anything of the image is drawn
      lastTransform = imageryTransform(canvas, { view, layoutOptions: layoutOptions(), pAngleDeg: pForImage(), rotateP }).t;
      currentScale = chooseTileScale(lastTransform.pxPerArcsec, Math.min(window.devicePixelRatio || 1, 2));
      ensureTiles();
    }
    const state = imageryState();
    const kind = stageKind(state);
    const observed = kind.startsWith('image');
    delete canvas.dataset.observedAt; delete canvas.dataset.grid; // of a time-lapse frame
    if (shown !== null && shown !== 'lapse' && kind !== shown) crossfade();
    shown = kind;
    canvas.dataset.shown = kind.split(':')[0];
    if (kind !== 'hold') client.storeInBackground?.();
    const labelBoxes = [];
    if (observed) {
      keeper.touch(selectedImage().id);
      lastTransform = drawImagery(canvas, {
        labelBoxes, view, layoutOptions: layoutOptions(), frame: selectedFrame(), tiles, image: selectedImage(), showGrid, pAngleDeg: pForImage(), rotateP,
      });
      canvas.dataset.tileScale = String(currentScale);
      canvas.dataset.imageId = selectedImage().id;
      canvas.dataset.pAngleDeg = pForImage()?.toFixed(3) ?? '';
      canvas.dataset.instrument = instrument.key;
      canvas.dataset.view = `${view.zoom.toFixed(3)} ${view.centre.x.toFixed(1)} ${view.centre.y.toFixed(1)}`;
    } else {
      if (!selectedFrame()?.ok) lastTransform = null; // kept when only the tiles failed: their errors stay the state until the retry
      if (kind === 'hold') holdStage(canvas, `Loading ${instrument.label}…`, layoutOptions());
      else drawDisc(canvas, geometry, { rotateP, ...layoutOptions(), claim: !geometry ? 'OUTLINE ONLY — NO EPHEMERIS, NO IMAGE' : state === 'unavailable' ? 'IMAGERY UNAVAILABLE — GEOMETRY ONLY' : 'SDO IMAGE DELAYED — GEOMETRY ONLY' });
      canvas.dataset.instrument = instrument.key;
      delete canvas.dataset.imageId;
    }
    paintRegions(labelBoxes);
    if (kind !== 'hold' && !firstView) { firstView = true; safely('Space weather', () => weather?.refresh()); }
    canvas.setAttribute('aria-label', observed
      ? `${instrument.label} image of the Sun observed ${selectedFrame().observedAt.slice(0, 16).replace('T', ' ')} UTC by SDO, processed for display by the Helioviewer Project${showGrid ? ', with the heliographic grid from the image header' : ''}.`
      : kind === 'hold' ? `Loading the ${instrument.label} image of the Sun.`
      : 'Solar disc geometry seen from the Earth (computed). No SDO image shown.');
  };

  // ---- Tiles: only the visible ones, at the zoom's scale; decoded once, bounded cache, closed on eviction.
  function ensureTiles() {
    if (disposed) return;
    const image = selectedImage();
    if (!image || !lastTransform || !currentScale) return;
    let started = false;
    for (const key of new Set([...visibleTileKeys(), ...visibleTileKeys(image.id, 1)])) { // in view first, then one tile around
      const existing = tiles.get(key);
      if (existing) { existing.used = ++tileUse; continue; }
      const [, , x, y] = key.split(':');
      loadTile(image.id, currentScale, Number(x), Number(y), key);
      started = true;
    }
    if (started) publishImagery();
  }

  function evictTiles() {
    if (tiles.size <= SUN_TILE_CACHE_LIMIT) return;
    const keep = new Set(visibleTileKeys(undefined, 1));
    const candidates = [...tiles.entries()].filter(([key, tile]) => !keep.has(key) && tile.state !== 'loading').sort((p, q) => p[1].used - q[1].used);
    while (tiles.size > SUN_TILE_CACHE_LIMIT && candidates.length) {
      const [key, tile] = candidates.shift();
      tile.bitmap?.close?.();
      tiles.delete(key);
    }
  }

  function loadTile(imageId, scale, x, y, key) {
    const promise = requestTile(imageId, scale, x, y, key);
    const entry = tiles.get(key);
    if (entry) entry.promise = promise;
    return promise;
  }

  async function requestTile(imageId, scale, x, y, key) {
    const controller = new AbortController();
    const entry = { imageId, scale, x, y, bitmap: null, state: 'loading', error: null, controller, used: ++tileUse };
    tiles.set(key, entry);
    try {
      const result = await client.tile(imageId, x, y, scale, { signal: controller.signal });
      const bitmap = await createImageBitmap(result.blob);
      if (disposed || controller.signal.aborted || tiles.get(key) !== entry) { bitmap.close?.(); return; }
      entry.bitmap = bitmap;
      entry.state = result.state;
    } catch (error) {
      if (disposed || tiles.get(key) !== entry) return;
      entry.state = 'error';
      entry.error = error?.name === 'AbortError' ? 'aborted' : (error?.runtime?.error || error?.message || String(error));
      if (controller.signal.aborted) { tiles.delete(key); return; }
      scheduleRetry(error);
    }
    entry.controller = null;
    evictTiles();
    render();
    publishImagery();
  }

  function abortTilesOf(imageId) {
    for (const [key, tile] of tiles) {
      if (tile.imageId === imageId && tile.state === 'loading') { tile.controller?.abort(); tiles.delete(key); }
    }
  }

  // ---- Closest images (all six: their times are shown beside the switch) and the header of the displayed one.
  // keep: the "Now" refresh keeps the shown images until their successors arrive; an explicit time change clears them
  // (an image of another time is never shown under the new scene time).
  async function loadClosest({ keep = false } = {}) {
    const date = closestImageDate(sceneTime, { followNow });
    if (date === closestDate && closest.size) return;
    closestDate = date;
    closestController?.abort();
    cancelRetry();
    if (!keep) newWait();
    const controller = new AbortController();
    closestController = controller;
    if (!keep) {
      const previous = selectedImage()?.id;
      if (previous) abortTilesOf(previous);
      closest.clear();
    }
    publishImagery();
    updateInstrumentTimes();
    await Promise.all(SUN_INSTRUMENTS.map((item) => refreshClosest(item, date, controller)));
  }

  async function refreshClosest(item, date, controller, timeout = SUN_FIRST_TIMEOUT_MS) {
    const current = () => !disposed && controller === closestController;
    if (!closest.get(item.key)?.image) {
      const cached = await client.cachedClosest?.(item.sourceId, date, { followNow }).catch(() => null);
      if (!current()) return;
      if (cached && !closest.get(item.key)?.image) showClosest(item, { image: cached, proxyStatus: 'stale-cache', state: RUNTIME_STATE.STALE, error: null, revalidating: true });
    }
    let entry;
    let failure = null;
    try {
      const result = await client.closestImage(item.sourceId, date, { signal: controller.signal, timeout });
      entry = result.data ? { image: result.data, proxyStatus: result.proxyStatus, state: result.state, error: null }
        : { image: null, proxyStatus: result.proxyStatus, state: result.state, error: result.proxyError || 'no image' };
    } catch (error) {
      if (error?.name === 'AbortError' || controller.signal.aborted) return;
      failure = error;
      entry = { image: null, proxyStatus: 'error', state: RUNTIME_STATE.OFFLINE, error: error?.runtime?.error || error?.message || String(error) };
    }
    if (!current()) return;
    if (entry.error) scheduleRetry(failure);
    const shown = closest.get(item.key);
    const keepShown = () => showClosest(item, { ...shown, proxyStatus: 'stale-cache', state: RUNTIME_STATE.STALE, revalidating: false, error: entry.error });
    if (!entry.image && shown?.image) { keepShown(); return; }
    // The displayed image stays until its successor is complete (header and every tile in view).
    if (item.key === instrument.key && shown?.image && shown.image.id !== entry.image?.id
      && [...tiles.values()].some((tile) => tile.imageId === shown.image.id && tile.bitmap)) {
      const ready = await prepareImage(entry.image, controller.signal);
      if (!current()) return;
      if (!ready && item.key === instrument.key) { entry.error = 'the fresh image could not be loaded completely'; keepShown(); scheduleRetry(); return; }
      abortTilesOf(shown.image.id);
    }
    showClosest(item, entry);
  }

  // ---- Waiting and retrying (LOT 88). One timer says "delayed" after the first timeout; one timer retries what failed.
  function newWait() { delayed = false; window.clearTimeout(waitTimer); waitTimer = 0; }
  function watchWait(state) {
    if (disposed) return;
    if (state === 'loading') {
      if (!waitTimer) waitTimer = window.setTimeout(() => { waitTimer = 0; delayed = true; render(); publishImagery(); }, SUN_FIRST_TIMEOUT_MS);
      return;
    }
    window.clearTimeout(waitTimer); waitTimer = 0;
    if (state === 'live' || state === 'stale' || state === 'partial') delayed = false;
    else if (state === 'unavailable') delayed = true; // the next attempts run behind the message, not behind "Loading"
    if (state === 'live') { retryCount = 0; }
  }
  function cancelRetry() { window.clearTimeout(retryTimer); retryTimer = 0; }
  function scheduleRetry(error = null) {
    if (disposed) return;
    const asked = rateLimitWaitMs(error);
    if (asked !== null && Date.now() + asked > waitUntil) { waitUntil = Date.now() + asked; cancelRetry(); } // not before the proxy allows it
    if (retryTimer) return;
    const wait = Math.max(SUN_RETRY_DELAYS_MS[Math.min(retryCount, SUN_RETRY_DELAYS_MS.length - 1)], waitUntil - Date.now());
    retryAt = Date.now() + wait;
    retryTimer = window.setTimeout(() => { retryTimer = 0; retryCount += 1; retryFailed(); }, wait); // one step per round, however many requests failed in it
  }
  function retryFailed() {
    if (disposed || !closestController) return;
    const controller = closestController;
    for (const item of SUN_INSTRUMENTS) if (closest.get(item.key)?.error) refreshClosest(item, closestDate, controller, SUN_RETRY_TIMEOUT_MS);
    const image = selectedImage();
    if (!image) return;
    if (headers.get(image.id)?.error) loadHeader(SUN_RETRY_TIMEOUT_MS);
    let dropped = false;
    for (const [key, tile] of tiles) if (tile.imageId === image.id && tile.state === 'error') { tiles.delete(key); dropped = true; }
    if (dropped) render();
  }

  function showClosest(item, entry) {
    closest.set(item.key, entry);
    updateInstrumentTimes();
    if (item.key === instrument.key) loadHeader();
  }

  /** Loads the header and the tiles in view of an image that is not displayed yet. @returns {Promise<boolean>} complete */
  async function prepareImage(image, abortSignal) {
    const onAbort = () => abortTilesOf(image.id);
    abortSignal.addEventListener('abort', onAbort, { once: true });
    try {
      if (!headers.get(image.id)?.frame) {
        const result = await client.imageHeader(image.id, { signal: abortSignal });
        const frame = result.data ? imageFrameFromHeader(image, result.data) : null;
        if (disposed || abortSignal.aborted || !frame?.ok) return false;
        headers.set(image.id, { frame, proxyStatus: result.proxyStatus, state: result.state, loading: false });
      }
      const keys = visibleTileKeys(image.id);
      await Promise.all(keys.map((key) => {
        if (tiles.has(key)) return tiles.get(key).promise;
        const [, , x, y] = key.split(':');
        return loadTile(image.id, currentScale, Number(x), Number(y), key);
      }));
      const complete = !disposed && keys.every((key) => tiles.get(key)?.bitmap);
      if (!complete) for (const key of keys) if (tiles.get(key)?.state === 'error') tiles.delete(key); // may be retried
      return complete;
    } catch (_) {
      return false;
    } finally {
      abortSignal.removeEventListener('abort', onAbort);
    }
  }

  async function loadHeader(timeout = SUN_FIRST_TIMEOUT_MS) {
    const image = selectedImage();
    if (!image || disposed) { render(); publishImagery(); return; }
    const existing = headers.get(image.id);
    if (existing && (existing.frame || existing.loading)) { render(); publishImagery(); return; }
    headerController?.abort();
    const controller = new AbortController();
    headerController = controller;
    headers.set(image.id, { loading: true });
    publishImagery();
    let entry;
    let failure = null;
    try {
      const result = await client.imageHeader(image.id, { signal: controller.signal, timeout });
      const frame = result.data ? imageFrameFromHeader(image, result.data) : null;
      entry = frame?.ok
        ? { frame, proxyStatus: result.proxyStatus, state: result.state, loading: false }
        : { frame: null, error: frame?.reason || result.proxyError || 'no header', loading: false };
    } catch (error) {
      if (error?.name === 'AbortError' || controller.signal.aborted) { headers.delete(image.id); return; }
      failure = error;
      entry = { frame: null, error: error?.runtime?.error || error?.message || String(error), loading: false };
    }
    if (disposed) return;
    headers.set(image.id, entry);
    if (entry.error) scheduleRetry(failure);
    updateInstrumentTimes();
    render();
    publishImagery();
  }

  function selectInstrument(item) {
    if (item === instrument) return;
    const previous = selectedImage()?.id;
    newWait();
    instrument = item; // view (centre, zoom) unchanged: the same region with another instrument
    if (previous && previous !== selectedImage()?.id) abortTilesOf(previous);
    canvas.dataset.instrument = item.key;
    lapse?.restart();
    loadHeader();
  }

  const update = ({ keep = false } = {}) => {
    if (disposed) return;
    if (followNow) sceneTime = new Date();
    if (astronomy) {
      geometry = solarDiscGeometry(astronomy, sceneTime);
      rows.replaceChildren(...geometryRows(geometry).flatMap(([label, value]) => {
        const dt = document.createElement('dt'); dt.textContent = label;
        const dd = document.createElement('dd'); dd.textContent = value;
        return [dt, dd];
      }));
    }
    if (document.activeElement !== timeInput) timeInput.value = toUtcInputValue(sceneTime);
    nowButton.setAttribute('aria-pressed', String(followNow));
    updateInstrumentTimes();
    loadClosest({ keep });
    render();
    publishImagery();
    if (!keep) safely('Space weather', () => weather?.sceneChanged());
    regionsPanel?.render();
  };

  // ---- View: zoom about a screen point, pan by dragging; centre and zoom are kept across instruments.
  const maxZoom = () => {
    const layout = discLayout(canvas.clientWidth, canvas.clientHeight, layoutOptions());
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    return Math.max(1, (1 / 0.6) / dpr / (layout.radius / HV_NOMINAL_RADIUS_ARCSEC));
  };
  const clampCentre = () => {
    view.centre.x = Math.max(-PAN_LIMIT_ARCSEC, Math.min(PAN_LIMIT_ARCSEC, view.centre.x));
    view.centre.y = Math.max(-PAN_LIMIT_ARCSEC, Math.min(PAN_LIMIT_ARCSEC, view.centre.y));
  };
  function zoomAt(factor, sx, sy) {
    if (!lastTransform) return;
    endFade(); // the old picture does not follow the view
    const before = lastTransform.toFrame(sx, sy);
    view.zoom = Math.max(1, Math.min(maxZoom(), view.zoom * factor));
    if (view.zoom === 1) { view.centre = { x: 0, y: 0 }; render(); return; }
    const layout = discLayout(canvas.clientWidth, canvas.clientHeight, layoutOptions());
    const probe = viewTransform({ anchor: { x: layout.cx, y: layout.cy }, fitRadiusPx: layout.radius, zoom: view.zoom, centre: { x: 0, y: 0 }, pAngleDeg: rotateP ? pForImage() ?? 0 : 0 });
    const at = probe.toFrame(sx, sy);
    view.centre = { x: before.x - at.x, y: before.y - at.y };
    clampCentre();
    render();
  }
  const anchorPoint = () => { const l = discLayout(canvas.clientWidth, canvas.clientHeight, layoutOptions()); return [l.cx, l.cy]; };
  zoomIn.addEventListener('click', () => zoomAt(SUN_ZOOM_STEP, ...anchorPoint()), { signal });
  zoomOut.addEventListener('click', () => zoomAt(1 / SUN_ZOOM_STEP, ...anchorPoint()), { signal });
  zoomFit.addEventListener('click', () => { view.zoom = 1; view.centre = { x: 0, y: 0 }; render(); }, { signal });
  canvas.addEventListener('wheel', (event) => {
    if (!lastTransform) return;
    event.preventDefault();
    zoomAt(Math.exp(-event.deltaY * 0.0015), event.offsetX, event.offsetY);
  }, { signal, passive: false });
  let drag = null;
  let press = null; // where the pointer went down, to tell a click from a drag
  const pick = (x, y, touch) => regionUnder(regionHits, x, y, touch ? 22 : 12);
  canvas.addEventListener('pointerdown', (event) => {
    press = { x: event.clientX, y: event.clientY, touch: event.pointerType === 'touch' };
    if (!lastTransform || view.zoom <= 1) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.setPointerCapture?.(event.pointerId);
  }, { signal });
  canvas.addEventListener('click', (event) => {
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > CLICK_PX) return;
    const region = pick(event.clientX, event.clientY, press?.touch);
    if (region === null) return;
    openTab(0);
    regionsPanel?.select(region);
  }, { signal });
  canvas.addEventListener('pointermove', (event) => {
    if (!drag) canvas.style.cursor = pick(event.clientX, event.clientY, false) === null ? '' : 'pointer';
    if (!drag || event.pointerId !== drag.id || !lastTransform) return;
    const a = lastTransform.toFrame(drag.x, drag.y);
    const b = lastTransform.toFrame(event.clientX, event.clientY);
    view.centre = { x: view.centre.x + (a.x - b.x), y: view.centre.y + (a.y - b.y) };
    clampCentre();
    drag.x = event.clientX; drag.y = event.clientY;
    endFade();
    render();
  }, { signal });
  const endDrag = (event) => { if (drag && event.pointerId === drag.id) drag = null; };
  canvas.addEventListener('pointerup', endDrag, { signal });
  canvas.addEventListener('pointercancel', endDrag, { signal });

  timeInput.addEventListener('change', () => {
    const value = fromUtcInputValue(timeInput.value);
    timeInput.setAttribute('aria-invalid', String(!value));
    if (!value) { timeInput.value = toUtcInputValue(sceneTime); return; }
    followNow = false;
    sceneTime = new Date(value);
    timeNote.hidden = true;
    lapse.close();
    update();
  }, { signal });
  nowButton.addEventListener('click', () => { followNow = true; timeNote.hidden = true; lapse.close(); update(); }, { signal });
  document.querySelectorAll('input[name="sunOrientation"]').forEach((input) => {
    input.addEventListener('change', () => { rotateP = input.value === 'sky'; update(); }, { signal });
  });
  gridToggle.addEventListener('change', () => { showGrid = gridToggle.checked; render(); }, { signal });
  regionToggle.addEventListener('change', () => { showRegions = regionToggle.checked; render(); safely('Space weather', () => weather?.refresh()); }, { signal });
  window.addEventListener('resize', render, { signal });
  let panelWidth = 0;
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
    if (panel && panel.clientWidth !== panelWidth) { panelWidth = panel.clientWidth; safely('Space weather', () => weather?.sceneChanged()); } // the charts follow it
    document.body.style.setProperty('--sun-footer-h', `${Math.ceil(footer?.getBoundingClientRect().height || 0)}px`);
    render();
  }) : null;
  if (panel) observer?.observe(panel);
  if (footer) observer?.observe(footer);

  // The images are asked for before anything else of the page is built.
  publisher.start();
  status.textContent = 'Loading the ephemeris module…';
  holdStage(canvas, `Loading ${instrument.label}…`, layoutOptions()); // the page's code runs: never an empty black stage
  canvas.dataset.shown = 'hold';
  publishImagery();
  loadClosest();

  // ---- The two views of the panel; the scene time belongs to both, so its box moves to the open one.
  const tabs = [{ tab: $('sunTabImagery'), body: $('sunImageryView'), slot: $('sunTimeHome') }, { tab: $('sunTabWeather'), body: $('sunWeatherView'), slot: $('sunWeatherTime') }];
  let weatherOpen = false;
  function openTab(index, { focus = false } = {}) {
    tabs.forEach(({ tab, body, slot }, i) => {
      tab.setAttribute('aria-selected', String(i === index));
      tab.tabIndex = i === index ? 0 : -1;
      body.hidden = i !== index;
      if (i === index) slot.append($('sunTimeBox'));
    });
    if (focus) tabs[index].tab.focus();
    if (panel) panel.scrollTop = 0;
    weatherOpen = index === 1;
    safely('Space weather', () => weather?.setOpen(weatherOpen));
  }
  tabs.forEach(({ tab }, i) => {
    tab.addEventListener('click', () => openTab(i), { signal });
    tab.addEventListener('keydown', (event) => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') openTab(1 - i, { focus: true }); }, { signal });
  });
  weather = safely('Space weather', () => createSpaceWeatherPanel({
    strip: $('sunWeatherStrip'), root: $('sunWeather'), client: weatherClient, scene: () => ({ sceneMs: sceneTime.getTime(), followNow }),
    extraSeries: () => {
      const regions = firstView && showRegions && regionFileCovers();
      return [...(regions ? ['regions'] : []), ...((regions && regionsPanel?.selected) || (firstView && weatherOpen && sceneCoverage(sceneMs(), { followNow, now: Date.now() }) !== 'none') ? ['flareRegions'] : [])];
    },
    onSeries: () => { if (lapse?.view()?.playing) regionsPanel?.render(); else render(); },
  }));
  regionsPanel = safely('Active regions', () => createRegionsPanel({ root: $('sunRegions'), model: regionModel, signal, onSelect: () => { render(); safely('Space weather', () => weather?.refresh()); } }));

  lapse = createLapsePanel({
    client, signal, instrument: () => instrument, sceneMs: () => sceneTime.getTime(), onFrameReady: (id) => keeper.touch(id),
    stillGeometry: () => { const image = selectedImage(); const frame = selectedFrame(); return image && frame?.ok ? { image, frame } : null; },
    onChange: () => { render(); publishImagery(); },
  });

  let engineTimer = 0;
  const engine = Promise.resolve(loadAstronomy()).catch((error) => { console.error('[Living Sun] The ephemeris module failed.', error); return null; });
  astronomy = await Promise.race([engine, new Promise((resolve) => { engineTimer = window.setTimeout(resolve, SUN_FIRST_TIMEOUT_MS, null); })]);
  window.clearTimeout(engineTimer);
  astronomySettled = true;
  if (signal?.aborted || disposed) {
    disposed = true;
    observer?.disconnect();
    closestController?.abort();
    headerController?.abort();
    for (const tile of tiles.values()) { tile.controller?.abort(); tile.bitmap?.close?.(); }
    tiles.clear();
    window.clearTimeout(waitTimer);
    cancelRetry();
    keeper.dispose();
    client.dispose?.();
    weather?.dispose(); lapse.dispose();
    publisher.stop();
    return () => {};
  }
  publisher.update({ astronomy: astronomy ? 'loaded' : 'unavailable' });
  if (!astronomy) {
    timeNote.textContent = 'Astronomy Engine unavailable: no ephemeris geometry, and the sky orientation (P) cannot be computed; images are shown with solar north up.';
    timeNote.hidden = false;
    rotateP = false;
    engine.then((late) => { // it was only slow
      if (!late || disposed) return;
      astronomy = late;
      timeNote.hidden = true;
      rotateP = document.querySelector('input[name="sunOrientation"]:checked')?.value !== 'solar';
      publisher.update({ astronomy: 'loaded' });
      update();
    });
  }
  update();
  clock = window.setInterval(() => { if (followNow) update({ keep: true }); else updateInstrumentTimes(); }, SUN_CLOCK_INTERVAL_MS);

  return () => {
    disposed = true;
    window.clearInterval(clock);
    window.clearTimeout(waitTimer);
    cancelRetry();
    keeper.dispose();
    client.dispose?.();
    weather?.dispose(); lapse.dispose();
    endFade();
    observer?.disconnect();
    closestController?.abort();
    headerController?.abort();
    for (const tile of tiles.values()) { tile.controller?.abort(); tile.bitmap?.close?.(); }
    tiles.clear();
    publisher.stop();
  };
}
