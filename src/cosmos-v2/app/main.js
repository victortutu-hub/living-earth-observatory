// COS-V2-10: Living Cosmos v2, the app skeleton (living-cosmos-v2.html; local only, not linked, not deployed). The layout of the approved
// mockup docs/design/cosmos-v2/Main.dc.html, with the real data and the decisions taken after it (README.md there): the sky of the
// probe (the stars soft after the certainty of their distance, the rings of a missing measurement, the dust of the camera line, on by
// default), the distance rings labelled with the year the light left (from today's date), the depth strip (100 / 200 / 300 pc, each on
// or off; only 100 pc at the start; 300 pc only on a wide screen), the legend, and the probe's panel of a chosen star.
// The engine is src/cosmos-v2/engine/ (shared with the lab probe); the places of the data are in config.js.
//
// COS-V2-13: the app opens near the Sun, looking at the galactic centre (opening.js); a chosen star opens its panel (star-panel.js), a depth
// its sheet (tier-sheet.js); the first image is the light of the whole sky, the stars then come out of it.
//
// Query: ?star=<name | HIP n | Gaia DR4 number>, else ?view=<longitude>,<degrees above the plane>,<pc from the Sun>: opens there
//        ?debug=1 (the technical lines on the screen)  ?backend=webgl2 (force the fallback)  ?dust=0 | ?dustpath=sun (as the legend says)
//        ?tiers=100,200,300 (the tiers on at the start)
//        ?light=<0..1>: exactly the picture of that moment of "Light as time", every datum loaded (COS-V2-20); &stops=0: without the slowings at the known stars
//        ?light=cinematic, or &look=cinematic beside another ?light= (the cinematic look on at the start)  ?stars=<n> (the most stars drawn one by one, fixed: no adapting)
//        ?times=1 (the GPU's own timers on, for the runner: they cost time)
//        ?smooth=0 (the background as measured, not smoothed: for the comparison; it reads the files of the build)
//        ?grouped=0 (one drawing command per cube, as before COS-V2-14: for the comparison of light and time)
//        ?hdr=half|float (the numbers of the HDR image; half floats unless asked)
//        ?flight=<opening | star | lookback | back | tiers | cloud> plays that flight (COS-V2-14); with &t=<0..1>: exactly the picture of that moment,
//        every datum loaded, and nothing moves (&target=<name>: the star of star, lookback and back)  ?opening=0 (no opening flight)
//        ?constellation=<the three letters of the IAU, for example Ori> opens it (COS-V2-16); with &t=<0..1>: exactly the picture of that moment of the way to the side
//        ?sky=<name | HIP n | Gaia DR4 number | earth> opens the sky seen from that star (COS-V2-19); with &t=<0..1>: exactly the picture of that place on the way from the Earth (0) to the star (1)
//        ?view=hr opens the diagram of colour and brightness (COS-V2-17); with &t=<0..1>: exactly the picture of that moment of the way there; &removed=1: without the dust; with ?constellation=: its stars
//        ?diag=1: what the page draws with and how fast, in a corner (COS-V2-23, docs/cosmos-v2-phone-test.md)
//        ?entry=full | short | light: the entrance from the first page (COS-V2-22); ?entry=1&t=<seconds>: exactly the picture of that second of it (from 2: before that it is the first page's)
// COS-V2-17: the diagram (hr-mode.js, engine/diagram.js): code and data come when it is first opened.
// COS-V2-19: the sky from another star (sky-mode.js, sky.js) and the stars with planets (planets-mode.js): the same.
// COS-V2-20: "Light as time" (light-mode.js, light-time.js) and the names of the stars: the same.
// COS-V2-16: the constellations in depth (constellation-mode.js, constellations.js): code and data come when they are first opened, or at the first search.
// COS-V2-15: the start: the light of the whole sky in a small map as soon as it can be, then the finished map, the points and the stars come in over it by
// the same share, and the dust of the camera line last (docs/cosmos-v2-loading.md); start-data.js asks for the first picture before this file has come.
// COS-V2-12: the light is physical (engine/light.js): flux added linearly, one exposure and one curve on the finished image.
// For the runner (tools/cosmos-v2/run-app.mjs): window.__cosmosV2 = { state, ready, setTiers(on), measure(frames), view(), pick(arg), setView(v),
// setSkyOn(on) }. COS-V2-11: the background of the sky (engine/background.js), recomputed when the tiers change; the app follows a
// change of the window's size (and a turn of a phone) without loading again.
import { BUDGET, BUDGET_MIN, DATA, NARROW_MAX_PX } from './config.js';
import { DEFAULT_ON, chooseReach, forScreen, layerWords, stripCaption, tierButtons } from './tier-strip.js';
import { NARROW_LABELS_PC, inBand, lyOf, lyWords, placeLabels, ringLabel, ringsFor, ringsOnScreen } from './rings.js';
import { FLIGHT_MS, largestOn, outlineOf, wholeDistance, wholeInView } from './whole-sphere.js';
import { OPENING, askedView, cameraOf, ease, fovFor, orbitBetween, orbitOfStar, sameOrbit } from './opening.js';
import { createStarPanel } from './star-panel.js';
import { createStarSource } from './star-source.js';
import { createDataFiles } from './data-files.js'; import { NAMES_FORMAT } from './names.js';
import { createTierSheet } from './tier-sheet.js';
import { CINEMATIC, NEUTRAL, cinematicLabel, contrastOf, fluxScale } from '../engine/light.js';
import { createMovingBudget, createStarBudget } from '../engine/star-budget.js';
import { dustPlan, emptyDust, frameTimes, openLevels, orbitView } from '../engine/session.js';
import { createLodRenderer } from '../engine/lod.js';
import { files, first, measuredMbps, onRangesRefused, read, unpackIn } from './start-data.js';
import { RangeRefused } from '../engine/range-fetch.js';
import { skyName } from '../engine/sky-maps.js';
import { STAGED, backFlight, cloudFlight, filmExposure, filmMoments, lookBackFlight, openingFlight, orbitFromPose, speedAt, speedWords, starFlight, tiersFlight, waypoints } from './flights.js';
import { createFlightPlayer, within } from './flight-player.js';
import { createSearchBox } from './search.js';
import { openingMode } from '../../cosmos/cosmos-opening.js';
import { suddenStars } from '../engine/glide.js';
import { brightInBackground } from '../engine/background.js';
import { FIRST, legendTexts } from './legend.js';
import { createFingerChoice } from './finger-choice.js';
import { HINT_KEY, createMenus, farWords, firstVisit, hintWords, isFilmLink, megabytes, sphereWords } from './menus.js';
import { createPicking } from '../engine/picking.js';
import { TIERS_PC, cubeState, tierOfDistance, tiersOfCube } from '../engine/tiers.js';
import { projectPoint } from '../engine/select.js';
import { corners, sunMark } from './sun-mark.js';

const q = new URLSearchParams(location.search); const filmLink = isFilmLink(q);
const debug = q.get('debug') === '1';
// COS-V2-22: the yellow frame of the focus is for the keyboard. A browser also shows it when the page itself moves the focus before anything was pressed: so it waits for a key, and goes with a press of the mouse or of a finger.
for (const [type, on] of [['keydown', true], ['pointerdown', false]]) addEventListener(type, (e) => { if (!on || !['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) document.documentElement.classList.toggle('cv2-keys', on); }, { capture: true });
const $ = (id) => document.getElementById(id);
const fixedStars = Number(q.get('stars')) || null; let budget = fixedStars ?? BUDGET;
const lines = [];
const state = { status: 'loading', backend: null, dustMode: null, tiers: null, drawn: null, firstFrameMs: null, opening: [], error: null, notes: [] };
let resolveReady; const ready = new Promise((r) => { resolveReady = r; });
window.__cosmosV2 = { state, ready };
function say(text) {
  lines.push(text); if (!debug) return;
  let pre = $('cv2Debug'); if (!pre) { pre = document.createElement('pre'); pre.id = 'cv2Debug'; document.body.append(pre); }
  pre.textContent = lines.join('\n');
}
let wanted = null; // COS-V2-25: the depths chosen and still loading (booleans); tierOn is what is drawn, so the page never says more than it shows
function status(text) { const words = text ?? (wanted ? `Loading ${lyOf(largestOn(wanted, TIERS_PC) ?? TIERS_PC[0])} light-years…` : ''); $('cv2Status').textContent = words; $('cv2Status').hidden = !words; }
/** COS-V2-15: something is missing, the page goes on: a short message that says what and why, closed by its button or with Esc. The same words are not said twice at once. */
function tell(text) {
  state.notes.push(text); say(`WARNING: ${text}`); let box = $('cv2Note');
  if (!box) { box = document.createElement('div'); box.id = 'cv2Note'; box.setAttribute('role', 'alert'); const x = document.createElement('button'); x.type = 'button'; x.className = 'cv2-pill cv2-round'; x.setAttribute('aria-label', 'Close this message'); x.textContent = '×'; x.addEventListener('click', () => { box.remove(); $('cv2Stage').focus({ preventScroll: true }); }); box.append(document.createElement('div'), x); document.body.append(box); }
  const list = box.firstChild; if (![...list.children].some((e) => e.textContent === text)) { const e = document.createElement('p'); e.textContent = text; list.append(e); } while (list.children.length > 3) list.firstChild.remove();
}
addEventListener('keydown', (e) => { const box = $('cv2Note'); if (e.key === 'Escape' && box && !document.querySelector('dialog[open]')) { box.remove(); e.stopImmediatePropagation(); } }, { capture: true });
/** Why something could not be read, in a few plain words. */
const why = (e) => (e instanceof RangeRefused || e?.cause instanceof RangeRefused ? 'this server does not send parts of files' : (e?.message ?? String(e)).replace(/^Resource unavailable: \S+$/, 'the server did not send the file'));

// ---- The camera: an orbit around the Sun (or around a star, for a link to it). COS-V2-13: it opens at opening.js OPENING; the whole sphere of
// the largest tier is seen from above the plane, as in the mockup (the rings are ellipses 0.62 as high as wide, so 38 degrees up).
const EL0 = Math.asin(0.62); const DIST_MAX = 2500; const DIST_MIN = 2; const DIST_MIN_STAR = 0.03; // pc; nearer to a star that was flown to (v1's nearest arrival)
let width = innerWidth; let height = innerHeight; const isNarrow = () => width <= NARROW_MAX_PX; let narrow = isNarrow();
const dpr = Math.min(Math.round((devicePixelRatio || 1) * 100) / 100, 2);
const lens = () => ({ fovDeg: fovFor(width / height), aspect: width / height });
const askedHr = q.get('view') === 'hr'; if (askedHr) q.delete('view'); const link = askedView(q); const orbit = { ...link.orbit };
const viewOf = (o = orbit) => ({ ...cameraOf(o), fovDeg: o.fovDeg ?? lens().fovDeg });
/** Puts the camera on another orbit; the axes, the field and the exact camera of a constellation do not stay behind (COS-V2-16). */
const LEVEL = Object.freeze({ axes: null, fovDeg: null, pose: null }); const setOrbit = (...o) => Object.assign(orbit, LEVEL, ...o);

/** COS-V2-15: under this the network is slow (Mbps, measured on what the page has just read): the view of the opening at once, no flight. */
const SLOW_MBPS = 6; const OPENING_WAIT_MS = 5000; const COME_IN_S = 0.9; // s: the finished picture over the first one, and the dust of the camera line

// ---- The tiers on.
const asked = (q.get('tiers') ?? '').split(',').map(Number).filter((v) => TIERS_PC.includes(v));
let tierOn = forScreen(asked.length ? TIERS_PC.map((pc) => asked.includes(pc)) : DEFAULT_ON.slice(), { narrow });
const wholeOrbit = (from = orbit, on = tierOn) => ({ ...from, ...LEVEL, at: OPENING.at, dist: wholeDistance(largestOn(on, TIERS_PC) ?? TIERS_PC[0], lens()) });
/** Where the camera is: 'opening', 'whole' (the sphere of the largest tier), 'free' (the visitor or a link put it there). */
let place = link.kind === 'opening' ? 'opening' : 'free';
if (place === 'opening' && (largestOn(tierOn, TIERS_PC) ?? 0) > TIERS_PC[0]) { Object.assign(orbit, { ...wholeOrbit(), el: EL0 }); place = 'whole'; } // a link with deeper tiers on

// ---- The overlay: the distance rings and the Sun (annotations, never light), and their labels.
const ringCanvas = $('cv2Rings'); const ratio = devicePixelRatio || 1;
function sizeRingCanvas() { ringCanvas.width = Math.round(width * ratio); ringCanvas.height = Math.round(height * ratio); ringCanvas.style.width = `${width}px`; ringCanvas.style.height = `${height}px`; }
sizeRingCanvas();
const today = new Date(); let placed = []; let boxes = []; let boxesAt = -1e9; let currentView = null;
/** What a label must not cover: the controls and the texts of the page (measured again at most 4 times a second). */
function obstacles() {
  const now = performance.now(); if (now - boxesAt < 250) return boxes; boxesAt = now;
  boxes = [...document.querySelectorAll('#cv2Head > *, #cv2Top > *, #cv2Flight, #cv2Cloud, #cv2Look, .cv2-menu, #cv2First, #cv2Places > *, #cv2Buttons .cv2-menu-button, #cv2Sheet, #cv2Figure, #cv2FigureBar, #cv2FigureList, #cv2Hr, #cv2HrBar, #cv2Sky, #cv2SkyBar, #cv2Planets, #cv2PlanetsList, #cv2LightCard, #cv2LightBar')].map((e) => e.getBoundingClientRect()).filter((b) => b.width > 0 && b.height > 0).map((b) => ({ x: b.x, y: b.y, w: b.width, h: b.height }));
  return boxes;
}
/** COS-V2-14: what a flight shows of the overlay: null (no flight: everything), or { rings(pc) -> 0..1 | null, labels }; sunDisc: 1 the mark of the Sun has a dot in it, 0 only its corners, around the light the Sun itself gives. */
let overlayOf = null; let sunDisc = 1; let sunWords = null;
let figures = null; // COS-V2-16: constellation-mode.js, once it is asked for
let hr = null; // COS-V2-17: hr-mode.js, the same
let sky2 = null; let planets = null; // COS-V2-19: sky-mode.js and planets-mode.js, the same (sky: the picture of the background)
let light = null; // COS-V2-20: light-mode.js, the same
function drawOverlay(r) {
  const ctx = ringCanvas.getContext('2d'); ctx.setTransform(ratio, 0, 0, ratio, 0, 0); ctx.clearRect(0, 0, width, height);
  const vp = r.viewProjection(); const open = figures?.on ?? null; const inSky = sky2?.on ?? false; const sorted = hr?.on && hr.t > 0 ? wayField(hr.t) : null; const timed = light?.on ? light.look : null; const share = sorted !== null ? () => sorted : timed ? () => timed.behind : overlayOf?.rings ?? (() => 1); const rings = open || inSky ? [] : ringsOnScreen(vp, width, height, ringsFor(tierOn).filter((pc) => share(pc) > 0.004));
  ctx.lineWidth = 1;
  const labels = []; const words = (pc) => ringLabel(pc, today, { short: narrow });
  for (const ring of rings) {
    ctx.strokeStyle = `rgba(238, 241, 255, ${0.16 * share(ring.pc)})`; ctx.beginPath(); let pen = false;
    for (const p of ring.points) { if (!p) { pen = false; continue; } if (pen) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); pen = true; }
    ctx.stroke();
  }
  // COS-V2-13: the outline of the sphere of the largest tier on: a thin line, an annotation as the rings are
  const edge = largestOn(tierOn, TIERS_PC); const outline = edge === null || !currentView || open || inSky ? [] : outlineOf(currentView.position, edge);
  if (outline.length) { ctx.strokeStyle = `rgba(238, 241, 255, ${0.34 * share(edge)})`; ctx.beginPath(); let pen = false; for (const p of outline) { const s = projectPoint(vp, ...p, width, height); if (!s) { pen = false; continue; } if (pen) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y); pen = true; } ctx.stroke(); }
  state.outline = outline.length ? edge : null;
  const sun = projectPoint(vp, 0, 0, 0, width, height);
  // COS-V2-12: the labels apart from each other, from the controls and from the band of the Milky Way; a line to the ring when away from it
  ctx.font = '12px Inter, system-ui, sans-serif'; const size = (ring) => { const l = words(ring.pc); return { w: Math.ceil(ctx.measureText(`${l.far}${l.pc} · ${l.text}`).width * 1.04) + 16, h: 20 }; };
  // COS-V2-22: on a small screen only the nearest and the farthest are named, at places that depend on the view alone (not on what is open): with a menu open they are hidden, not moved; never over a ring, of a distance or of a star
  const room = narrow && !timed && !hr?.on && !planets?.on ? smallRoom() : obstacles(); const some = narrow ? rings.filter((x) => NARROW_LABELS_PC.includes(x.pc)) : rings; const lines = narrow ? [...rings.map((x) => x.points), ...outlinePoints(vp, outline)] : []; const keep = narrow ? ringMarksNow().map((c) => ({ x: c.x - 10, y: c.y - 10, w: 20, h: 20 })) : [];
  placed = open || inSky || (overlayOf && !overlayOf.labels) || sorted !== null ? [] : placeLabels({ rings: some, size, lines, obstacles: [...room, ...keep, ...(sun ? [{ x: sun.x - 14, y: sun.y - 14, w: 60, h: 42 }] : [])], width, height, before: placed, band: currentView && state.background?.flux ? (x, y) => inBand(x, y, currentView, width, height) : undefined }); if (narrow && (menus.open || (sheet?.openAt ?? null) !== null)) placed = placed.map(() => null);
  for (const p of placed) {
    if (!p) continue; const l = words(p.pc); const el = document.createElement('div'); el.className = 'cv2-ring-label';
    el.style.left = `${p.box.x}px`; el.style.top = `${p.box.y}px`; el.style.width = `${p.box.w}px`; el.style.opacity = share(p.pc).toFixed(3);
    const b = document.createElement('b'); b.textContent = l.far; el.append(b, `${l.pc} · ${l.text}`); labels.push(el);
    if (p.line) { ctx.strokeStyle = `rgba(238, 241, 255, ${0.5 * share(p.pc)})`; ctx.beginPath(); ctx.moveTo(p.anchor.x, p.anchor.y); ctx.lineTo(Math.min(p.box.x + p.box.w, Math.max(p.box.x, p.anchor.x)), p.box.y > p.anchor.y ? p.box.y : p.box.y + p.box.h); ctx.stroke(); }
  }
  if (sorted !== null) { hr.draw(ctx, { labels, obstacles: obstacles(), corners }); $('cv2RingLabels').replaceChildren(...labels); state.rings = []; state.figure = null; return; } // the marks go with their stars
  if (sun && sun.x > -14 && sun.x < width + 14 && (!timed || timed.sun > 0)) { labels.push(sunMark(ctx, sun, { width, disc: sunDisc, alpha: timed ? timed.sun : 1, words: sunWords ?? 'Sun', faded: Boolean(timed) })); }
  const c = state.chosenStar; const away = c?.i === undefined ? null : figures?.placeOf(c.i); const cp = !c ? null : c.i === undefined ? c.position : away ? away.at : c.dir.map((v, i) => v * 1000 + (currentView?.position[i] ?? 0)); // a star that is a point of the background: at infinity
  const named = open ? figures.draw(ctx, { vp, width, height, obstacles: [...obstacles(), ...(sun ? [{ x: sun.x - 14, y: sun.y - 14, w: 60, h: 42 }] : [])], controls: obstacles(), labels, chosen: c?.i ?? (c ? figures.byK(c.k) : null), position: currentView.position }) : []; state.figure = open ? { ...figures.state(), names: named } : null;
  if (timed) state.lightNames = light.draw(ctx, { vp, project: (m, p) => projectPoint(m, ...p, width, height), width, height, obstacles: [...obstacles(), ...(sun ? [{ x: sun.x - 14, y: sun.y - 14, w: 56, h: 42 }] : []), ...placed.filter((p) => p && share(p.pc) > 0.004).map((p) => p.box)], labels, corners, chosen: c?.k ?? null, position: currentView.position });
  if (inSky) state.skyNames = sky2.draw(ctx, { vp, width, height, obstacles: obstacles(), labels, position: currentView.position, sun });
  const chosen = c ? projectPoint(vp, ...cp, width, height) : null; // the chosen star, marked and named
  if (chosen) { corners(ctx, chosen.x, chosen.y, 'rgba(238, 241, 255, 0.9)'); if (!named.some((n) => n.name === c.name)) { const el = document.createElement('div'); el.className = 'cv2-sun-label'; el.textContent = c.name; el.style.left = `${Math.round(chosen.x + 20)}px`; el.style.top = `${Math.round(chosen.y - 10)}px`; labels.push(el); } }
  drawHover(ctx, labels, vp); fingers?.draw(ctx);
  $('cv2RingLabels').replaceChildren(...labels);
  state.rings = rings.map((x) => { const p = placed.find((q) => q?.pc === x.pc); return { pc: x.pc, year: words(x.pc).text, share: share(x.pc), label: p ? { x: p.box.x, y: p.box.y, w: p.box.w, h: p.box.h } : null }; });
}
/** COS-V2-23: the star under the mouse, or under the finger: the four corners and its name. Only the overlay is drawn again for it. */
let hover = null; // { k | i, name, at: the place of a star of a figure }
function drawHover(ctx, labels, vp) {
  state.hover = null; if (!hover || hover.k === state.chosenStar?.k && hover.k !== undefined) return; const p = hover.at ? projectPoint(vp, ...hover.at, width, height) : hover.screen; if (!p) return;
  corners(ctx, p.x, p.y, 'rgba(238, 241, 255, 0.9)'); if (!hover.name) return; const el = document.createElement('div'); el.className = 'cv2-sun-label cv2-hover-label'; el.textContent = hover.name; ctx.font = '12px Inter, system-ui, sans-serif'; const w = Math.ceil(ctx.measureText(hover.name).width * 1.08) + 14;
  const left = p.x + 20 + w < width - 4 ? p.x + 20 : p.x - 20 - w; const up = hover.finger ? 56 : 10; el.style.left = `${Math.round(Math.max(4, hover.finger ? Math.min(width - 4 - w, p.x - w / 2) : left))}px`; el.style.top = `${Math.round(Math.max(4, p.y - up))}px`; labels.push(el); state.hover = { k: hover.k ?? null, i: hover.i ?? null, name: hover.name, x: p.x, y: p.y };
}
/** COS-V2-22: what the labels of a small screen keep clear of: the title and the buttons at the top, the buttons and the row of the first visit at the bottom, there or not. */
const smallRoom = () => { const low = height <= 500; const top = low ? 62 : 72; const foot = low ? 104 : 126; const more = ['cv2First', 'cv2Places'].map((id) => $(id).getBoundingClientRect()).filter((r) => r.height > 0).map((r) => ({ x: 0, y: r.y, w: width, h: r.height })); /* COS-V2-23: both may be there, one over the other */ return [{ x: 0, y: 0, w: width, h: top }, { x: 0, y: height - foot, w: width, h: foot }, ...more]; };
const outlinePoints = (vp, outline) => (outline.length ? [outline.map((p) => projectPoint(vp, ...p, width, height))] : []); let ringMarksNow = () => [];

/** What of the sky's own marks is left at the moment t of the way to the diagram (as the light: engine/diagram.js wayLook). */
const wayField = (t) => 1 - ease(t / 0.3);

// ---- The legend (the words of the probe) and the strip.
let postState = null; let legendBackground = null; let legendStats = null;
function showLegend(dustMode) {
  const texts = legendTexts({ dustMode, debug, background: legendBackground, stats: legendStats, post: postState?.() ?? null });
  const svg = (body) => `<svg width="28" height="16" viewBox="0 0 28 16" aria-hidden="true">${body}</svg>`;
  const icons = {
    sharp: svg('<circle cx="14" cy="8" r="3" fill="#eef1ff"/>'),
    soft: svg('<defs><radialGradient id="cv2Soft"><stop offset="0" stop-color="#eef1ff" stop-opacity="0.75"/><stop offset="1" stop-color="#eef1ff" stop-opacity="0"/></radialGradient></defs><circle cx="14" cy="8" r="7.5" fill="url(#cv2Soft)"/>'),
    ring: svg('<circle cx="14" cy="8" r="5.5" fill="none" stroke="#eef1ff" stroke-width="1.2"/>'),
    corners: svg('<path d="M8 6V2h4M16 2h4v4M20 10v4h-4M12 14H8v-4" fill="none" stroke="#eef1ff" stroke-width="1.4"/>'),
  };
  if (!signsNote.childElementCount) { const words = (kind) => { const e = document.createElement('span'); e.textContent = FIRST[kind]; const box = document.createElement('span'); box.innerHTML = icons[kind].replaceAll('cv2Soft', 'cv2SoftFirst'); return [box.firstChild, e]; }; signsNote.append(...words('sharp'), ...words('soft'), crossOf(() => { signsNote.hidden = true; signsNote.closest('dialog')?.querySelector('.cv2-bands').focus({ preventScroll: true }); })); }
  const rows = texts.rows.map((x) => [icons[x.kind], x.text]);
  const box = $('cv2LegendRows'); box.replaceChildren();
  for (const [icon, text] of rows) { const row = document.createElement('div'); row.className = 'cv2-legend-row'; row.innerHTML = icon; const t = document.createElement('span'); t.textContent = text; row.append(t); box.append(row); }
  for (const text of texts.notes) { const n = document.createElement('div'); n.className = 'cv2-legend-note'; n.textContent = text; box.append(n); }
  state.legend = { rows: texts.rows.map((x) => x.text), notes: texts.notes.slice() };
}
// ---- COS-V2-23: the hint of the first visit: how to look around, how to open a star. It comes once the stars are there and goes with its button or with the first star opened; once the view was turned only its second
// sentence is left. And what a sharp and a soft star mean, once, beside the panel of the first star opened (#cv2Prism). Neither on a link made to be filmed.
function crossOf(then) { const x = document.createElement('button'); x.type = 'button'; x.className = 'cv2-x'; x.setAttribute('aria-label', 'Close'); x.textContent = '×'; x.addEventListener('click', then); return x; }
const hint = firstVisit(undefined, HINT_KEY); const signs = firstVisit(); let wake = () => {}; let firstWaits = !filmLink && hint.due(); let turned = false; let touch = matchMedia('(pointer: coarse)').matches;
const signsNote = Object.assign(document.createElement('div'), { className: 'cv2-signs', hidden: true }); signsNote.setAttribute('role', 'note');
const firstWords = Object.assign(document.createElement('div'), { className: 'cv2-first-words' }); $('cv2First').append(firstWords, crossOf(() => { hintDone(); $('cv2Stage').focus({ preventScroll: true }); }));
function sayHint() { const words = hintWords({ touch, turned }); if (firstWords.childElementCount === words.length && firstWords.textContent === words.join(' ')) return; firstWords.replaceChildren(...words.flatMap((text, i) => { const e = document.createElement('span'); e.textContent = text; return i ? [' ', e] : [e]; })); boxesAt = -1e9; wake(); }
function showFirst() { firstWaits = false; sayHint(); $('cv2First').hidden = false; boxesAt = -1e9; state.first = 'shown'; wake(); }
function hintDone() { firstWaits = false; if (!filmLink) hint.seen(); if ($('cv2First').hidden) return; $('cv2First').hidden = true; boxesAt = -1e9; state.first = 'closed'; wake(); }
function showSigns() { const due = !filmLink && signs.due(); if (due) signs.seen(); signsNote.hidden = !due; } // beside the first star alone
addEventListener('pointerdown', (e) => { const now = e.pointerType === 'touch'; if (now !== touch) { touch = now; sayHint(); } }, { capture: true });
// ---- COS-V2-21: the menus (menus.js). The legend and the sources are opened from Help and take its place.
let fingers = null; // COS-V2-24: finger-choice.js, the names offered where a finger covers several stars
let onMenu = () => {};
const menus = createMenus({ items: [{ name: 'help', button: $('cv2HelpButton'), panel: $('cv2HelpMenu') }, { name: 'legend', button: $('cv2HelpButton'), panel: $('cv2Legend'), own: false }, { name: 'sources', button: $('cv2HelpButton'), panel: $('cv2Sources'), own: false }, { name: 'display', button: $('cv2DisplayButton'), panel: $('cv2DisplayMenu') }, { name: 'watch', button: $('cv2Watch'), panel: $('cv2WatchMenu') }, { name: 'explore', button: $('cv2Explore'), panel: $('cv2ExploreMenu') }, { name: 'far', button: $('cv2FarButton'), panel: $('cv2FarMenu') }],
  onChange(name) { boxesAt = -1e9; if (name) { sheet?.close(); fingers?.close(); } state.menu = name; onMenu(name); } });
$('cv2More').addEventListener('click', () => { menus.show('legend', { focus: true }); }); $('cv2SourcesButton').addEventListener('click', () => { menus.show('sources', { focus: true }); });
let onTiers = null; let sheet = null; let depthCosts = []; // COS-V2-23: the bytes each depth still has to bring, counted when the menu is opened
let holes = null; let fillHoles = () => {}; // COS-V2-25: the depths on with stars of this view that could not be loaded (booleans); asks for them again
const sameTiers = (a, b) => a.every((v, i) => v === b[i]);
function switchTier(i) {
  const t = chooseReach(tierOn, i, { narrow }); if (t.refused) { showStrip(t.refused); return; } if (sameTiers(t.on, wanted ?? tierOn)) { if (holes && !wanted) fillHoles(); return; }
  if (onTiers) onTiers(t.on, i > tierOn.lastIndexOf(true)); else { wanted = sameTiers(t.on, tierOn) ? null : t.on; showStrip(); } // before the page has its data: after them
}
function showStrip(message = null) {
  const host = $('cv2Tiers'); host.replaceChildren();
  tierButtons(tierOn, { narrow, wanted }).forEach((b, i) => {
    const el = document.createElement('button'); el.className = 'cv2-row cv2-tier'; el.type = 'button';
    el.setAttribute('aria-pressed', String(b.chosen)); el.dataset.tier = String(b.pc); const cost = b.available && !b.chosen && !b.pending ? megabytes(depthCosts[i] ?? 0) : null;
    const words = document.createElement('span'); words.className = 'cv2-words'; const far = document.createElement('span'); far.textContent = b.label; const small = document.createElement('small'); small.textContent = [b.small, b.note, b.pending ? 'loading…' : null, cost ? `downloads ${cost}` : null].filter(Boolean).join(' · '); words.append(far, ' ', small); const tick = document.createElement('span'); tick.className = 'cv2-on'; tick.setAttribute('aria-hidden', 'true'); tick.textContent = '✓'; el.append(words, tick);
    if (!b.available) { el.setAttribute('aria-disabled', 'true'); el.title = b.reason; } el.setAttribute('data-closes', '');
    el.addEventListener('click', () => { switchTier(i); if (menus.open === 'far') $('cv2Tiers').children[i].focus(); });
    host.append(el);
  });
  const whole = holes ? tierOn.map((v, i) => v && !holes[i]) : tierOn; const far = (short) => (holes && !whole.some(Boolean) ? 'stars missing' : farWords(whole, { short })); // COS-V2-25: a depth with a hole in it is not said to be there
  $('cv2Caption').textContent = message ?? `${holes ? `Stars ${layerWords(holes)} are missing: they could not be loaded. Choose the depth again to try once more. ` : ''}${stripCaption(tierOn)}`; $('cv2FarNow').textContent = far(narrow); $('cv2FarButton').setAttribute('aria-label', `How far: ${far(false)}`); sheet?.refresh();
}
showStrip();
function showSources(index) {
  const box = $('cv2SourcesText'); box.replaceChildren();
  const ul = document.createElement('ul');
  for (const s of [...(index.sources?.values ?? []), 'Edenhofer et al. 2024, 3D dust map (the dust of the camera line)', 'Gaia DR4: the light of all its stars, summed by the ESA Gaia Archive (the glow of the background), smoothed for the display where few stars make it, its total kept', 'Hipparcos (van Leeuwen 2007): the bright stars Gaia lacks, in the background', 'NASA Exoplanet Archive: the planets', 'The borders of the constellations: Roman 1987 (VizieR VI/42)']) { const li = document.createElement('li'); li.textContent = s; ul.append(li); }
  const link = (text, href) => { const a = document.createElement('a'); a.textContent = text; a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; }; // COS-V2-16
  { const li = document.createElement('li'); li.append('Constellation lines: Marc van der Sluys, ', link('ConstellationLines', 'https://doi.org/10.5281/zenodo.10401591'), ', ', link('CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/'), '. Adapted by us: matched with Gaia and Hipparcos'); const names = document.createElement('li'); names.textContent = 'Stars of the constellations: IAU Catalog of Star Names; Bright Star Catalogue (Hoffleit & Warren 1991); radial velocities of XHIP (Anderson & Francis 2012); the Ursa Major group of Mamajek et al. 2010'; ul.append(li, names); }
  const p = document.createElement('div'); p.textContent = `Data: ${DATA.provenance}.`;
  { const more = document.createElement('p'); more.append('Gaia and Hipparcos: ESA, ', link('CC BY-NC 3.0 IGO', 'https://creativecommons.org/licenses/by-nc/3.0/igo/'), ', non-commercial use. Dust map: ', link('Edenhofer et al. 2024', 'https://doi.org/10.5281/zenodo.8187943'), ', CC BY 4.0, adapted. ', link('All attributions and licences', DATA.notice.href)); box.append(ul, p, more); } // COS-V2-24
}

// ---- Start: WebGPU, else WebGL2 (as the probe: the dust of the Sun line there, said in the legend).
async function renderer(backend, canvas) {
  const plan = dustPlan(backend, { dust: q.get('dust') !== '0', dustPath: q.get('dustpath') === 'sun' ? 'sun' : 'camera', densityView: false });
  const dust = q.get('dust') !== '0' && plan.dustPath === 'camera' ? emptyDust() : null; // COS-V2-15: its grid comes after the first picture (never where the camera line is not drawn: WebGL2)
  const r = await createLodRenderer({ canvas, backend, dpr, width, height, certainty: true, dust, shells: true, light: 'physical', hdr: q.get('hdr') ?? 'auto', timestamps: q.get('times') === '1', grouped: q.get('grouped') !== '0' });
  if (plan.note) { say(`NOTE: ${plan.note}`); state.notes.push(plan.note); } return { r, plan, dust };
}
let entry = null; // COS-V2-22: the entrance from the first page (../entry/page-entry.js), only when the address asks for one
async function start() {
  if (q.has('entry')) { try { ({ entry } = await import('../entry/page-entry.js')); } catch (e) { document.documentElement.classList.remove('cv2-entry'); say(`WARNING: the entrance: ${e.message}`); } }
  let canvas = $('cv2Stage'); onRangesRefused(() => { state.rangeFallback = true; tell(`This server does not send parts of files (HTTP Range). The stars within ${lyOf(100)} light-years are all here; the measured values of a star cannot be shown, and the stars beyond ${lyOf(100)} light-years load slowly.`); });
  const want = q.get('backend') === 'webgl2' || !navigator.gpu ? 'webgl2' : 'webgpu';
  let opened;
  try { opened = await renderer(want, canvas); } catch (e) {
    if (want !== 'webgpu') throw e;
    say(`WebGPU failed (${e.message}): WebGL2`); state.notes.push(`WebGPU failed: ${e.message}`);
    const fresh = canvas.cloneNode(false); canvas.replaceWith(fresh); canvas = fresh; opened = await renderer('webgl2', canvas);
  }
  const { r, plan } = opened; Object.assign(state, { backend: r.backend, dustMode: plan.dustMode, tiers: TIERS_PC.filter((_, i) => tierOn[i]) });
  const shown = (what) => { state.opening.push({ what, ms: performance.now(), exposure: r.post.state.exposure }); };

  // ---- COS-V2-15, the first picture: the light of the whole sky (a small map with all of it, and the brightest points), from where the camera begins. No star yet.
  // COS-V2-14: the first opening of the session starts beside the Sun (a flight to the view of the opening); on a slow network that view is shown at once, without the flight.
  const askedFlight = q.get('flight'); const askedFigure = (q.get('constellation') ?? '').trim(); const askedSky = (q.get('sky') ?? '').trim(); const askedLight = /^\d*\.?\d+$/.test(q.get('light') ?? '') ? Math.min(1, Number(q.get('light'))) : null; const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches; let sky = null; let points = null;
  try { sky = await first; points = sky.points; } catch (e) { state.background = { error: e.message }; tell(`The glow of the Milky Way is missing: ${why(e)}.`); }
  state.mbps = measuredMbps(); state.slow = Boolean(navigator.connection?.saveData) || (state.mbps !== null && state.mbps < SLOW_MBPS);
  let opens = link.kind === 'opening' && link.bad === null && place === 'opening' && !askedFlight && !askedFigure && !askedSky && askedLight === null && q.get('opening') !== '0' && !entry && !state.slow && openingMode({ storage: safeStorage(), reducedMotion: reducedMotion() }) === 'full' ? openingFlight({ fovDeg: lens().fovDeg }) : null;
  const overlayFor = (f, u) => { overlayOf = { rings: f.rings ? f.rings(u) : null, labels: Boolean(f.rings) }; sunDisc = f.name === 'opening' ? ease((u - 0.7) / 0.3) : 0; sunWords = null; };
  let view = opens ? { ...opens.pose(0) } : viewOf(); currentView = view; if (opens) overlayFor(opens, 0);
  const weights = (on) => { const { count, tier } = points; const of = Float32Array.from({ length: 256 }, (_, t) => (brightInBackground(t, on) ? 1 : 0)); const out = new Float32Array(count); for (let i = 0; i < count; i += 1) out[i] = of[tier[i]]; return out; }; let firstOnes = 0;
  let pointWeights = null; // of every point, as if no constellation were open
  function putPoints(on) { if (!points) return; const before = new Float32Array(points.count); before.fill(1, 0, firstOnes); const after = weights(on); pointWeights = { before, after };
    r.setSkyStars({ ...points, n: points.count, before, after }); if (figures || sky2) movePoints(); }
  /** COS-V2-16: the stars of the open constellation are drawn at their place, not here too. COS-V2-16b: only those points are written, not all of them (that held the page for some 100 ms). */
  function movePoints() { if (!pointWeights) return; const { before, after } = pointWeights; const all = () => new Set([...(figures?.taken ?? []), ...(sky2?.taken ?? [])]); const was = all(); figures?.retake(after); sky2?.retake(after); const now = all(); r.setSkyWeights([...new Set([...was, ...now])].map((p) => (now.has(p) ? [p, 0, 0] : [p, before[p], after[p]]))); }
  r.setCamera(view);
  if (sky) { firstOnes = points.count; r.setSkyMap(sky.texture, 0); r.setSkyShare(0); putPoints(tierOn); await r.compile(); canvas.style.visibility = 'hidden'; try { r.render(); await r.post.settle(); r.render(); await r.finish(); } finally { canvas.style.visibility = ''; } drawOverlay(r); shown('the light of the sky'); state.skyDrawn = true; } // hidden meanwhile: the first frame has no exposure of its own yet (a dark flash)

  // ---- The rest, together: the lists, the finished map of the tiers on and the other points. What fails here leaves the first picture and says what is missing.
  /** The finished background of a set of tiers: { texture, stats } (sky-maps.js); with ?smooth=0 made here from the files of the build. */
  const skyComing = new Map(); // COS-V2-25: two asking for the same one at once share it (its bytes are given to the worker, once)
  const skyOf = (on) => { const name = skyName(on, TIERS_PC); if (!skyComing.has(name)) { const p = makeSky(on); skyComing.set(name, p); const drop = () => { skyComing.delete(name); }; p.then(drop, drop); } return skyComing.get(name); };
  const makeSky = async (on) => {
    if (q.get('smooth') === '0' && DATA.background) return rawSky(on); // COS-V2-24: those files are not published
    const { texture, stats } = await unpackIn('map', await files.whole(`sky-${skyName(on, TIERS_PC)}.bin`), { matrix: sky.matrix, w: 2048, h: 1024 }); return { texture, stats: { ...stats, sky: skyName(on, TIERS_PC) } };
  };
  let raw = null;
  async function rawSky(on) {
    raw ??= (async () => { const [{ createBackground }, { coloursOf }] = await Promise.all([import('../engine/background.js'), import('../engine/session.js')]); const meta = await read(new URL('background.json', DATA.background), 'json'); const [faint, bright, cosmosMeta] = await Promise.all([read(new URL(meta.faint.file, DATA.background), 'arrayBuffer'), read(new URL(meta.bright.file, DATA.background), 'arrayBuffer'), files.json('cosmos-meta.json')]); return createBackground(meta, faint, bright, { matrix: sky.matrix, ...coloursOf(cosmosMeta), smooth: false }); })();
    const bg = await raw; const stats = bg.recompute(on); return { texture: { ...bg.texture, data: bg.texture.data.slice() }, stats };
  }
  const quietly = (p) => { p.catch(() => {}); return p; }; // whoever waits for it answers for its failure
  let finished = quietly(sky ? skyOf(tierOn) : Promise.reject(new Error('no first picture'))); const otherPoints = quietly(sky ? files.whole('points.bin').then((bytes) => unpackIn('points', bytes)) : Promise.reject(new Error('no first picture')));
  const backgroundMeta = files.json('background.json').catch(() => null); const tierStars = await files.json('stars-100.json').catch(() => null);
  const get = files.get; const known = () => (files.ranges === null ? null : files.ranges ? 'range' : 'whole');
  const lv = await openLevels({ urls: DATA, keyPrefix: 'cosmos-v2', canvas, backend: r.backend, dpr, width, height, debug: false, certainty: true, budget: BUDGET, state, say,
    onNote: () => {}, dust: q.get('dust') !== '0', dustPath: plan.dustPath, shells: true, light: 'physical', grouped: q.get('grouped') !== '0', app: { get, range: files.range, whole: files.whole, known, r, dust: opened.dust, tierStars } });
  const { index } = lv; r.setSunStar(lv.sun); r.setShells(tierOn); if (!tierStars || !(tierOn[0] && !tierOn[1] && !tierOn[2])) await lv.loadLight();
  /** Puts the finished background of the tiers on ({ texture, stats }). */
  function applyBackground(on, made) {
    if (!made) return; r.setSkyMap(made.texture, 1); putPoints(on); state.background = { ...made.stats }; legendStats = made.stats; if (debug) showLegend(dustSaid());
  }
  postState = () => r.post?.state ?? null;
  say(`Living Cosmos v2 (COS-V2-12b) · ${r.backend} · ${width}x${height} CSS px, DPR ${dpr} · budget ${BUDGET.toLocaleString('en-US')} · data: ${DATA.provenance}`);
  legendBackground = await backgroundMeta;
  /** The dust as it is drawn now: until the grid has come, that of the Sun line. */
  const dustSaid = () => (plan.dustMode === 'camera' && r.dustPending ? 'sun' : plan.dustMode); state.dustMode = plan.dustMode;
  showLegend(dustSaid()); showSources(index); showStrip();

  let dirty = true; let paused = false; let loading = null; let again = false; let showTimer = 0; let timing = false; let held = false; let newView = false;
  let flight = null; let userMoved = link.kind !== 'opening'; let gliding = false; let sunIsStar = false; let movedAt = -1e9;
  const stars = createStarBudget({ max: BUDGET, min: BUDGET_MIN }); state.stars = stars.state; const moving = createMovingBudget({ min: BUDGET_MIN });
  const picking = createPicking({ r, stars: lv.stars, canvas, width, height, view, nonGaia: index.nonGaia, sourceIdOf: lv.sourceIdOf, state, show: lv.show, certainty: true,
    incomplete: index.nonGaiaChain?.incomplete ?? [], listen: false, layerId: 'cv2Annotations', boxId: 'cv2Selection',
    showBox: false, onChoice: (c) => chosen(c) }); ringMarksNow = () => picking.marks;
  const record = (c) => {
    state.drawn = { tiers: TIERS_PC.filter((_, i) => tierOn[i]), stars: Math.round(c.stars), instances: c.instances, blobs: c.blobs, missing: c.missing, lightMissing: c.lightMissing,
      overBudget: c.overBudget ?? false, cutBlocks: r.cutBlocks.length, nearHidden: r.nearHidden, requests: c.requests ?? null };
  };
  async function load(quiet = false) {
    if (!quiet) newView = true; // a new view: its number of stars is found again (a quiet load only brings more stars of the same one)
    if (loading) { again = true; return loading; }
    if (!quiet) status('Loading the stars…');
    loading = (async () => {
      do { again = false; const at = view; try { await lv.aheadAll(flight ? [flight.view, at] : [at], budget); setHoles(null); } catch (e) { setHoles(lv.missingOf([at], tierOn, budget)); tell(`${holes ? `Some stars ${layerWords(holes)}` : 'Some stars of this view'} are missing: ${why(e)}.`); } dirty = true; } while (again); // COS-V2-14: the frames draw what came, softly (glide.js)
      if (!player.active && !hr?.on && !(light?.on && !light.whole) && r.skyShare === 1) picking.drawRings(); status(null); loading = null; if (newView) { newView = false; stars.reset(); }
    })();
    return loading;
  }
  function setHoles(h) { const next = h?.some(Boolean) ? h : null; if (next === holes) return; holes = next; showStrip(); } fillHoles = () => { load(); };
  const scheduleLoad = () => { clearTimeout(showTimer); showTimer = setTimeout(() => { showTimer = 0; if (flight) scheduleLoad(); else load(); }, 180); }; // COS-V2-25: on a slow computer a frame of the way out takes longer than this: the places between are not asked for, the one it goes to is here
  function clearMarks() { picking.layer.getContext('2d').clearRect(0, 0, picking.layer.width, picking.layer.height); }
  function moved() { hover = null; fingers?.close(); movedAt = performance.now(); view = viewOf(); currentView = view; r.setCamera(view); if (sunIsStar) sunWords = sunSaid(); picking.setView(view); clearMarks(); dirty = true; scheduleLoad(); }
  /** turnedOn: the visitor switched a tier on (then the camera goes back to see its whole sphere, or the button offers it). */
  // COS-V2-15: what the new tiers need is there before anything changes on the screen (their background, the summed light, the stars of the cubes cut so far)
  let tiersDrawn = tierOn.slice(); let tierTurn = 0; const same = sameTiers;
  const madeFor = async (on, v = view) => { const [made] = await Promise.all([sky ? skyOf(on) : null, lv.readyFor(on, v, budget)]); return made; };
  /** COS-V2-25: for a depth that was chosen: its background, the summed light and every star of these views, or an error that says what is missing. One choice after another: what the last one was still reading is not asked for twice. */
  let bringing = Promise.resolve(); const MOST = fixedStars ?? BUDGET; // the most this screen may draw, not the number of the moment: what the menu says is then all that ever comes for that view
  async function bring(on, views, still) {
    let stopped = false; const before = bringing; const map = sky ? skyOf(on) : Promise.resolve(null); map.catch(() => { stopped = true; }); const stars = before.then(() => (still() ? lv.allFor(on, views, MOST, () => still() && !stopped) : null)); bringing = stars.catch(() => {});
    const [m, s] = await Promise.allSettled([map, stars]); if (!still()) return null; if (m.status === 'fulfilled' && s.status === 'fulfilled') return m.value; const e = s.reason ?? m.reason;
    const lost = (s.reason?.missing ?? []).map((v, i) => v && !tierOn[i]); const words = [m.reason ? 'the background that goes with it is missing' : null, s.reason?.light ? 'the summed light of its faintest stars is missing' : null, s.reason && !s.reason.light ? `the stars ${layerWords(lost.some(Boolean) ? lost : on)} are missing` : null].filter(Boolean);
    throw Object.assign(new Error(e.message, { cause: e }), { words: `${words.join(' and ')} (${why(e)})` });
  }
  function drawTiers(on, made) { tierOn = on.slice(); wanted = null; holes = null; lv.setTiers(on); applyBackground(on, made); tiersDrawn = on.slice(); state.tiers = TIERS_PC.filter((_, i) => on[i]); dirty = true; }
  /** Where the camera goes once those depths are on, or null. */
  const goesTo = (on) => (userMoved || hr?.on ? null : viewOf({ ...wholeOrbit(orbit, on), el: EL0 }));
  onTiers = async (on, farther = false) => {
    tierTurn += 1; const mine = tierTurn; const still = () => mine === tierTurn; wanted = same(on, tiersDrawn) ? null : on.slice(); showStrip(); status(null);
    try { await arrived; if (!still()) return; if (!same(on, tiersDrawn)) { const made = await bring(on, [view, farther ? goesTo(on) : null].filter(Boolean), still); if (!still()) return; drawTiers(on, made); } } catch (e) { if (!still()) return; wanted = null; showStrip(); status(null); tell(`${lyOf(largestOn(on, TIERS_PC) ?? TIERS_PC[0])} light-years could not be loaded: ${e.words ?? why(e)}. The sky stays as it was: ${farWords(tierOn)}.`); if (menus.open === 'far') sayDepths(); return; }
    showStrip(); status(null); if (farther && !userMoved && !hr?.on && !player.active) toWhole();
    picking.aim.stale(); showWhole(); await load(); hr?.changed(); planets?.tiersChanged(); if (menus.open === 'far') sayDepths();
  };

  // ---- COS-V2-12: the exposure and the cinematic look (off at the start), both on the finished image.
  let cinematic = false;
  function setCinematic(on) {
    cinematic = on; $('cv2Cinematic').setAttribute('aria-checked', String(on));
    const used = r.post.setLook(on ? CINEMATIC : NEUTRAL); const text = cinematicLabel(used);
    $('cv2Look').textContent = text ?? ''; $('cv2Look').hidden = !text; state.light = { mode: on ? 'cinematic' : 'physical', look: used, label: text }; dirty = true; return state.light;
  }
  const slider = $('cv2Exposure'); const showEv = () => { const v = Number(slider.value); $('cv2ExposureValue').textContent = v === 0 ? 'auto' : `auto ${v > 0 ? '+' : '−'}${Math.abs(v)}`; };
  slider.addEventListener('input', () => { r.post.setEv(Number(slider.value)); showEv(); dirty = true; }); showEv();
  $('cv2Cinematic').addEventListener('click', () => { setCinematic(!cinematic); });
  setCinematic([q.get('light'), q.get('look')].includes('cinematic'));

  // ---- COS-V2-13: the panel of a chosen star and the sheet of a depth.
  const hipBV = new Map((index.colourBV ?? []).map(([b, i, bV]) => [lv.stars.blocks[b].first + i, bV])); // COS-V2-17
  const source = createStarSource({ get, urls: DATA, levelsBuiltAt: index.builtAt, nonGaiaAt: picking.nonGaiaAt, namesOf: async () => { const d = await createDataFiles({ base: DATA.names, read }).json('names.json'); if (d.format !== NAMES_FORMAT || d.levelsBuiltAt !== index.builtAt) throw new Error('the names were made for another set of stars'); namesRead = true; return d.stars; }, bVAt: (k) => hipBV.get(k) ?? null, incompleteOf: picking.incompleteOf, matrix: index.matrixIcrsToGalactic, nameOfStar: (k) => { const i = figures?.byK(k) ?? -1; return i < 0 ? null : figures.entry(i); }, comparedOf: async (k) => { const [m, { comparedOf }] = await Promise.all([constellations(), import('./away-star.js')]); return comparedOf(m.data(), m.byK(k)); } });
  const panel = createStarPanel({ onClose: () => { signsNote.hidden = true; dirty = true; }, sky: { offered: () => skyOffer(state.panel?.k), go: () => { const { k } = state.panel; panel.close(); openSky(k); } }, fly: { offered: () => (state.panel?.removed !== undefined ? null : state.panel?.i === undefined ? flyOffer(state.panel?.k) : figureOffer(state.panel.i)), go: () => { hr?.leave(); const { k, i, name } = state.panel; panel.close(); if (i === undefined) flyToStar(k, name); else openFigure(figures.figureOf(i).abbr); } }, more: { label: 'See it in the diagram', offered: () => Boolean(state.chosenStar) && !hr?.on, go: () => { panel.close(); openDiagram(); } } }); let choice = 0;
  panel.box.querySelector('.cv2-prism-head').append(signsNote); let byLink = false; // true while a link (?star=) opens its star: nobody has opened one yet
  const openPanel = () => { menus.close(); fingers?.close(); setHover(null); if (!byLink) hintDone(); panel.open(); showSigns(); }; // COS-V2-21: the panel and a menu are never there together
  async function chosen(c) {
    choice += 1; const mine = choice; state.chosenStar = null; if (!c) { panel.close(); hr?.changed(); dirty = true; return; } openPanel(); state.panel = null;
    try {
      const model = await source.model(c.k, c.facts, c.sourceId); if (mine !== choice) return; state.panel = { k: c.k, name: model.name.text }; const v = (key) => model.raw.find((x) => x.key === key); state.chosenStar = { k: c.k, name: model.name.text, position: c.facts.position, values: { g: v('g')?.value ?? null, bpRp: v('bp_rp')?.value ?? null, distance: model.distance, ag: c.facts.dust?.ag ?? null } }; hr?.changed();
      dirty = true; if (panel.box.open) panel.show(model);
    } catch (e) { if (mine === choice) { state.panel = { error: e.message }; panel.fail(`Its values could not be read: ${why(e)}.${e instanceof RangeRefused ? '' : ' Choose the star again to try once more.'}`); } }
  }
  // ---- COS-V2-16: the constellations. Asked for once; after a failure, again at the next asking.
  let figuresCome = null;
  function constellations() {
    figuresCome ??= import('./constellation-mode.js').then(async ({ createConstellationMode, createFigureData }) => {
      const m = createConstellationMode({ load: createFigureData({ base: DATA.constellations, read, levelsBuiltAt: index.builtAt, points }), matrix: index.matrixIcrsToGalactic, points, r, arrived, putPoints: movePoints, free: () => !sky2?.taken && !planets?.held, size: () => ({ width, height, narrow }), fovDeg: () => lens().fovDeg, view: () => ({ ...view }), reduced: reducedMotion,
        toView(o) { setOrbit(o); place = 'figure'; userMoved = true; moved(); showWhole(); }, fly: (f) => { sheet?.close(); return fly(f); }, stop: () => { flyTurn += 1; flight = null; player.stop({ atOnce: true }); }, back: () => fly(backFlight({ from: viewOf(), fovDeg: lens().fovDeg })), dirty: () => { dirty = true; }, say: tell, boxes: () => { boxesAt = -1e9; dirty = true; }, diagram: () => openDiagram() });
      await m.ready(); figures = m; return m;
    }); figuresCome.catch(() => { figuresCome = null; }); return figuresCome;
  }
  /** Does something with them, or says why not. */
  async function withFigures(then) { status(figures ? null : 'Loading the constellations…'); try { const m = await constellations(); status(null); return await then(m); } catch (e) { status(null); tell(`The constellations could not be shown: ${why(e)}.`); return null; } }
  const openFigure = (abbr) => { hr?.leave(); light?.close(); return withFigures((m) => m.open(abbr)); };
  const figureOffer = (i) => { const c = figures.figureOf(i); return figures.on?.abbr === c.abbr ? null : { on: true, note: null, label: `See it in ${c.name}` }; };
  // ---- COS-V2-19: the sky from another star, and the stars with planets. Asked for once; after a failure, again at the next asking.
  let skyCome = null; let planetsCome = null; let skyData = null; const axes = () => figures ?? sky2; // the axes of a tilted view: either module has them
  const skyFile = async () => { const { createSkyData } = await import('./sky-mode.js'); skyData ??= createSkyData({ base: DATA.sky, read, levelsBuiltAt: index.builtAt, points }); return skyData(); };
  const starShown = (k) => tierOn[tierOfDistance(Math.hypot(...placeOfStar(k)))];
  function skies() {
    skyCome ??= import('./sky-mode.js').then(async ({ createSkyMode }) => {
      const m = createSkyMode({ load: skyFile, matrix: index.matrixIcrsToGalactic, points, r, lv, arrived, putPoints: movePoints, free: () => !figures?.taken, size: () => ({ width, height, narrow }), view: () => ({ ...view }), reduced: reducedMotion, sunAbsG: lv.sun.absG, figures: constellations,
        place: placeOfStar, shows: starShown, reaches: (c) => cubeState(c.center, c.half, tierOn) !== 'hidden', depthPc: () => largestOn(tierOn, TIERS_PC) ?? 0, at: (k) => place === 'star' && !player.active && orbit.at.every((v, i) => Math.abs(v - placeOfStar(k)[i]) < 1e-9), starFlight: (k, name, from) => starFlightOf(k, name, from),
        magnitudeOf: (k) => source.magnitudeOf(k), nameOf: async (k) => { const known = await source.nameOf(k); if (known) return known; const id = await lv.sourceIdOf(k).catch(() => null); return id ? `Gaia DR4 ${id}` : 'a star without a name'; }, here: () => ({ orbit: { ...orbit, at: orbit.at.slice() }, pose: viewOf(), place: place === 'figure' ? 'free' : place }),
        toView(o) { setOrbit(o); place = 'sky'; userMoved = true; flight = null; sunIsStar = true; sunDisc = 0; moved(); sunWords = sunSaid(); }, fly: (f) => { sheet?.close(); return fly(f); }, stop: () => { flyTurn += 1; flight = null; player.stop({ atOnce: true }); }, dirty: () => { dirty = true; }, say: tell, boxes: () => { boxesAt = -1e9; dirty = true; } });
      await m.ready(); sky2 = m; return m;
    }); skyCome.catch(() => { skyCome = null; }); return skyCome;
  }
  /** Opens the sky of star k ('sun': the sky from Earth), or says why not. */
  async function openSky(k) { hr?.leave(); light?.close(); planets?.close(); status('Loading the sky…'); try { const m = await skies(); status(null); return await m.open(k); } catch (e) { status(null); tell(`The sky from there could not be shown: ${why(e)}.`); return null; } }
  /** Whether the panel offers the sky of star k: a star of a depth that is on. */
  function skyOffer(k) { if (k === undefined || k === null || state.panel?.removed !== undefined) return null; const at = tierOfDistance(Math.hypot(...placeOfStar(k))); return tierOn[at] ? { on: true, note: null } : forScreen(TIERS_PC.map((_, n) => n === at), { narrow })[at] ? { on: false, note: `Switch on ${lyOf(TIERS_PC[at])} light-years in “How far” to see the sky from here.` } : null; }
  function planetStars() {
    planetsCome ??= import('./planets-mode.js').then(async ({ createPlanetsMode }) => { const m = createPlanetsMode({ load: skyFile, r, lv, arrived, free: () => !figures?.taken && (figures?.on ?? null) === null, reduced: reducedMotion, dirty: () => { dirty = true; }, say: tell, boxes: () => { boxesAt = -1e9; dirty = true; }, choose: chooseStar, near: () => tierOn[0] }); await m.ready(); planets = m; return m; }); planetsCome.catch(() => { planetsCome = null; }); return planetsCome;
  }
  async function chooseStar(k) { status('Loading the star…'); try { await lv.loadStar(k); } finally { status(null); } return picking.choose(k); }
  async function openPlanets() { status('Loading the stars with planets…'); try { const m = await planetStars(); figures?.close({ camera: false }); sheet?.close(); status(null); if (m.on) { m.list(); return m; } await m.open(); return m; } catch (e) { status(null); tell(`The stars with planets could not be shown: ${why(e)}.`); return null; } }
  $('cv2PlanetStars').addEventListener('click', () => { openPlanets(); }); $('cv2GoSky').addEventListener('click', () => { openSky('sun'); });
  // ---- COS-V2-20: "Light as time". Asked for once; after a failure, again at the next asking.
  let lightCome = null;
  /** The view the scene is made for: that of the opening, or with deeper depths on the one that holds the largest sphere. */
  const lightView = () => ((largestOn(tierOn, TIERS_PC) ?? 0) > TIERS_PC[0] ? { orbit: { ...wholeOrbit(), el: EL0 }, place: 'whole' } : { orbit: { ...OPENING }, place: 'opening' });
  /** Puts the camera there with everything loaded and all the light in, and holds the exposure of that finished view: the scene keeps it, so the light grows as the stars come. */
  async function lightBase({ still = false, wanted = () => true } = {}) {
    await complete; const to = lightView(); const n = still ? fixedStars ?? BUDGET : budget; await lv.aheadAll([viewOf({ ...to.orbit, ...LEVEL })], n); if (!wanted()) return false; if (!still && !entry?.covers) hold(); const was = paused; paused = true;
    try {
      flight = null; setOrbit(to.orbit); place = to.place; userMoved = false; sunIsStar = false; sunDisc = 1; sunWords = null; overlayOf = null; r.setReach(Infinity, 1); r.setSunKeep(1); moved(); clearTimeout(showTimer); showTimer = 0; if (still) r.renewDust();
      for (let k = 0; k < 900; k += 1) { record(r.update('lod', n)); r.render(); await r.finish(); if (r.dustSettled && !((r.dustStats?.absorbStale ?? 0) > 0)) break; } r.post.restart(); for (let k = 0; k < 4; k += 1) { r.render(); await r.post.settle(); }
    } finally { paused = was; dirty = true; showWhole(); } return true;
  }
  function lightTime() {
    lightCome ??= import('./light-mode.js').then(({ createLightMode }) => {
      light = createLightMode({ r, now: today, names: () => source.names(), load: (ks) => (ks.length ? lv.loadStars(ks) : Promise.resolve()), base: lightBase, maxPc: () => largestOn(tierOn, TIERS_PC) ?? TIERS_PC[0], place: placeOfStar, project: (p) => { const s = projectPoint(r.viewProjection(), ...p, width, height); return s && s.x > 0 && s.x < width && s.y > 0 && s.y < height ? s : null; },
        uncover, reduced: reducedMotion, dirty: () => { dirty = true; }, boxes: () => { boxesAt = -1e9; dirty = true; }, anew: () => { boxesAt = -1e9; placed = []; }, say: tell, choose: chooseStar, size: () => ({ width, height, narrow, fovDeg: lens().fovDeg }),
        camera: { dist: () => orbit.dist, set(dist) { flight = null; setOrbit({ dist }); place = 'free'; moved(); } }, home() { const to = lightView(); flyTo(to.orbit, to.place); }, whole: (on) => { if (on) picking.drawRings(); else clearMarks(); } }); return light;
    }); lightCome.catch(() => { lightCome = null; }); return lightCome;
  }
  /** What else is open goes first: the points and the dimming it holds go back. */
  async function onlyTheSky(atOnce = false) { hr?.leave(); sortTurn += 1; flyTurn += 1; player.stop({ atOnce: true }); flight = null; sheet?.close(); menus.close(); figures?.close({ camera: false }); sky2?.close({ atOnce }); planets?.close({ atOnce }); while (figures?.taken || sky2?.taken || planets?.held) await new Promise((res) => { setTimeout(res, 30); }); }
  async function openLight({ slow = q.get('stops') !== '0' } = {}) {
    status('Loading the names…'); try { await onlyTheSky(); await arrived; await picking.choose(null); const m = await lightTime(); return await m.open({ slow }); } catch (e) { light?.close(); held2d.hidden = true; tell(`“Light as time” could not be shown: ${why(e)}.`); return null; } finally { status(null); }
  }
  /** The picture of the moment t of the scene, as a visitor sees it there: the same exposure all along, that of the finished view. The loop stays stopped. */
  async function filmLight(t, { slow = q.get('stops') !== '0' } = {}) {
    await complete; await onlyTheSky(true); clearTimeout(showTimer); showTimer = 0; held2d.hidden = true; await useTiers(TIERS_PC.filter((_, i) => firstTiers[i])); state.chosenStar = null; const m = await lightTime(); await m.open({ still: true, slow }); paused = true; clearMarks(); const scene = m.still(t); record(r.update('lod', fixedStars ?? BUDGET)); r.render(); await r.finish(); status(null); placed = []; boxesAt = -1e9; document.body.classList.add('cv2-film', 'cv2-light-playing'); if (m.whole) picking.drawRings(); drawOverlay(r);
    return { t, ms: scene.ms, exposure: r.post.state.exposure, drawn: state.drawn, ...m.state() };
  }
  /** COS-V2-22: the entrance (../entry/page-entry.js keeps its time): "Light as time" without slowings, names and controls, made ready under its cover; the reduced one waits only for the finished view. */
  let entryDrawn = 0;
  async function enter() {
    try {
      if (await arrived === false) throw new Error('the stars did not come'); if (entry.mode === 'light') { await complete; if (!sky) throw new Error('no sky'); entry.ready({ at() {}, settled: () => true, end() {} }); return; }
      const m = await lightTime(); if (!await m.enter({ wanted: () => entry.on })) return; entryDrawn = 0;
      if (!entry.ready({ at: (share) => { m.at(share); }, settled: () => entryDrawn > 2, end(soft) { if (soft) hold(); m.close(); if (soft) dissolve().catch(() => { held2d.hidden = true; }); } })) m.close();
    } catch (e) { light?.close(); entry.fail(e); }
  }
  /** The picture of the second t of the entrance, as ?entry=1&t=. */
  async function filmEntry(t) {
    const m = await lightTime(); await m.enter({ still: true }); paused = true; const { pageAt } = await import('../entry/entry-path.js'); m.at(pageAt(t).share); record(r.update('lod', fixedStars ?? BUDGET)); r.render(); await r.finish(); status(null); document.body.classList.add('cv2-film'); entry.film({ keep: t < 2 || q.get('cover') === '1' }); if (pageAt(t).share >= 1) m.close(); m.anew(); drawOverlay(r); return { t, exposure: r.post.state.exposure, drawn: state.drawn };
  }
  $('cv2GoLight').addEventListener('click', () => { openLight(); });
  // ---- COS-V2-17: the diagram of colour and brightness. Asked for once; after a failure, again at the next asking. The camera stays where it is and the exposure is held, so the way back ends in the view it left.
  let diagramCome = null;
  function diagram() {
    diagramCome ??= import('./hr-mode.js').then(async ({ createHrMode, createDiagramData }) => {
      const cosmosMeta = await files.json('cosmos-meta.json'); const { coloursOf } = await import('../engine/session.js'); const colours = coloursOf(cosmosMeta); const other = new Map(index.nonGaia.map((e) => [lv.stars.blocks[e.block].first + e.index, e.bV ?? null]));
      const m = await createHrMode({ load: createDiagramData({ base: DATA.diagram, read, levelsBuiltAt: index.builtAt, index, colours, bVOf: (k) => hipBV.get(k) ?? other.get(k) ?? null }), r, colours, sun: { ...cosmosMeta.sun, colour: lv.sun.colour, words: 'Casagrande et al. 2021, MNRAS 507, 2684' }, relation: cosmosMeta.temperature.relation.points, on: () => tierOn, size: () => ({ width, height, narrow }), figures: () => figures, chosen: () => state.chosenStar ?? null, sky: { eye: () => view.position, sunG: () => r.sunMagnitude, absG: (k) => (lv.stars.absG[k] > 90 ? null : lv.stars.absG[k]), shows: (k) => tierOn[tierOfDistance(Math.hypot(...placeOfStar(k)))] }, skyRemoved: q.get('dust') === '0', reduced: reducedMotion, hold, dissolve,
        choose: async (k) => { status('Loading the star…'); try { await lv.loadStar(k); } finally { status(null); } return picking.choose(k); }, chooseFigure: (i) => chooseFigureStar(i), dirty: () => { dirty = true; }, boxes: () => { boxesAt = -1e9; }, entered() { figures?.unlist(); sheet?.close(); clearMarks(); menus.close(); }, left() { dirty = true; showWhole(); picking.drawRings(); canvas.focus({ preventScroll: true }); } });
      hr = m; return m;
    }); diagramCome.catch(() => { diagramCome = null; }); return diagramCome;
  }
  let sortTurn = 0;
  /** Opens it and lets the stars fly; the flight of the camera under way, if any, is stopped first. */
  async function openDiagram() {
    planets?.close(); light?.close(); if (sky2?.on) await sky2.back(); while (sky2?.busy || planets?.held || player.active) await new Promise((res) => { setTimeout(res, 30); }); // COS-V2-19: from the sky of another star, first back to the view before
    sortTurn += 1; const mine = sortTurn; flyTurn += 1; player.stop({ atOnce: true }); flight = null; if (!hr) status('Loading the diagram…');
    try { await arrived; const m = await diagram(); status(null); if (mine !== sortTurn) return null; if (player.active) player.stop({ atOnce: true }); return await m.go(1); } catch (e) { status(null); hr?.leave(); tell(`The diagram could not be shown: ${why(e)}.`); return null; }
  }
  $('cv2Sort').addEventListener('click', () => { openDiagram(); });
  $('cv2Constellations').addEventListener('click', () => withFigures((m) => m.list()));
  /** Star i of the constellations: one of the page has its own panel; for another, what we have of it. */
  async function chooseFigureStar(i) {
    const s = figures.star(i); if (s.k !== null) { status('Loading the star…'); try { await lv.loadStar(s.k); } finally { status(null); } return picking.choose(s.k); }
    await picking.choose(null); choice += 1; const mine = choice; openPanel(); state.panel = null;
    try { const { awayInput } = await import('./away-star.js'); const model = await source.away((common) => awayInput(figures.data(), i, common)); if (mine !== choice) return null; const dir = figures.directionOf(i); state.panel = { i, name: model.name.text }; state.chosenStar = { i, name: model.name.text, dir }; hr?.changed(); dirty = true; if (panel.box.open) panel.show(model); return state.panel; } catch (e) { if (mine === choice) { state.panel = { error: e.message }; panel.fail(`Its values could not be read: ${why(e)}.`); } return null; }
  }
  /** COS-V2-18: a star taken out of the depth (doubtful distance): what was measured. It has no place, so it is not marked in the sky, and there is no flight to it. */
  async function chooseRemoved({ removed, number }) {
    await picking.choose(null); choice += 1; const mine = choice; openPanel(); state.panel = null; state.chosenStar = null; hr?.changed();
    try { const model = await source.doubtful(removed, number); if (mine !== choice) return null; state.panel = { removed, name: model.name.text }; dirty = true; if (panel.box.open) panel.show(model); return state.panel; } catch (e) { if (mine === choice) { state.panel = { error: e.message }; panel.fail(`Its values could not be read: ${why(e)}.`); } return null; }
  }
  /** COS-V2-20: a star with a name that is neither in the depths nor in a figure. */
  const onlyAName = (title) => `${title} is a real star, but this page has no panel for it: its distance is beyond the depths or not known well enough, and it is in no figure of a constellation. Its light is in the background.`;
  read(new URL('../data/tier-facts.json', import.meta.url), 'json').then((facts) => {
    sheet = createTierSheet({ facts, tiers: () => tierButtons(tierOn, { narrow, wanted }), toggle: switchTier, onToggle: () => { boxesAt = -1e9; dirty = true; } }); $('cv2About').hidden = false;
    $('cv2About').addEventListener('click', () => { sheet.open(Math.max(0, tierOn.lastIndexOf(true))); });
  }).catch((e) => { state.notes.push(`the sheets of the depths could not be loaded: ${e.message}`); say(`WARNING: tier facts: ${e.message}`); });

  // ---- COS-V2-12b: the whole sphere of the largest tier in the view (whole-sphere.js). Switching a tier on moves the camera back there,
  // smoothly (at once with prefers-reduced-motion), unless the visitor has moved it: then a button offers it.
  // COS-V2-13: the button is there from the start; "Back to the Sun" goes back to the very view of the opening.
  const showWhole = () => { const pc = largestOn(tierOn, TIERS_PC); const at = flight ? flight.to : orbit; const out = pc !== null && at.at.every((v) => v === 0) && wholeInView(at.dist * 1.000001, pc, lens()); const whole = $('cv2Whole'); whole.disabled = pc === null || out; whole.querySelector('small').textContent = out ? 'You are seeing it now' : sphereWords(tierOn); $('cv2Back').hidden = sameOrbit(at, OPENING); $('cv2LookBack').hidden = place !== 'star'; };
  function flyTo(to, where) {
    hr?.leave(); sortTurn += 1; light?.close(); figures?.close({ camera: false }); sky2?.close(); place = where; player.stop({ atOnce: true }); sunIsStar = false; sunDisc = 1; sunWords = null; cloudBox(false); if (reducedMotion()) { flight = null; setOrbit(to); moved(); } else {
      const tilt = orbit.axes ? viewOf() : null; const from = tilt ? orbitFromPose(tilt, orbit.dist) : { ...orbit }; flight = { from, to, t0: performance.now(), view: viewOf(to), level: tilt ? axes().levelled({ pose: (u) => viewOf(orbitBetween(from, to, u)) }, tilt) : null }; // COS-V2-16: level: from the tilted view of a constellation
    }
    showWhole(); dirty = true;
  }
  function toWhole() { if (largestOn(tierOn, TIERS_PC) === null) return; flyTo({ ...wholeOrbit(), ...(userMoved ? {} : { el: EL0 }) }, 'whole'); }
  function visitorMoves() { userMoved = true; if (!turned) { turned = true; if (!$('cv2First').hidden) sayHint(); } flyTurn += 1; // a flight that still waits for its data does not start any more
    if (place !== 'star' && place !== 'lookback' && place !== 'figure') place = 'free'; flight = null; orbit.pose = null; figures?.turned(); light?.turned(); showWhole(); }
  const press = (id, then) => $(id).addEventListener('click', () => { then(); if ($(id).hidden) $('cv2Explore').focus({ preventScroll: true }); load(); });
  press('cv2Whole', toWhole); press('cv2Back', () => { fly(backFlight({ from: viewOf(), fovDeg: lens().fovDeg })); }); press('cv2LookBack', () => { fly(lookBackFlight({ from: viewOf(), fovDeg: lens().fovDeg })); });

  // ---- COS-V2-14: the flights (flights.js: where the camera is at each moment; flight-player.js: the clock and the interruption).
  let speedAtMs = -1e9; const motion = { recording: false, frames: [] }; const held2d = $('cv2Held');
  /** The picture as it is now, held over the page: what changes under it then comes in by a dissolve. */
  function hold() {
    r.update('lod', budget, { gliding: true }); r.render(); held2d.width = canvas.width; held2d.height = canvas.height; const ctx = held2d.getContext('2d'); ctx.drawImage(canvas, 0, 0); ctx.drawImage(ringCanvas, 0, 0, held2d.width, held2d.height);
    held2d.style.transition = 'none'; held2d.style.opacity = '1'; held2d.hidden = false;
  }
  function uncover() { held2d.getBoundingClientRect(); held2d.style.transition = 'opacity 0.5s linear'; held2d.style.opacity = '0'; clearTimeout(dissolve.timer); dissolve.timer = setTimeout(() => { held2d.hidden = true; }, 520); }
  async function dissolve() {
    record(r.update('lod', budget)); r.render(); await r.post.settle(); r.render(); drawOverlay(r); uncover();
  }
  function putCamera(v) { hover = null; fingers?.close(); movedAt = performance.now(); view = v; currentView = v; r.setCamera(v); picking.setView(v); dirty = true; }
  async function useTiers(pcs, v = view) { const next = forScreen(TIERS_PC.map((pc) => pcs.includes(pc)), { narrow }); await arrived; if (wanted) { tierTurn += 1; wanted = null; showStrip(); status(null); } if (same(next, tiersDrawn)) return; tierTurn += 1; const made = await madeFor(next, v); drawTiers(next, made); showStrip(); }
  $('cv2FlightStaged').textContent = STAGED;
  /** The short panel of the cloud, from the numbers measured on the dust grid (data/dark-cloud.json). */
  function fillCloud(c) {
    const h = document.createElement('h2'); h.textContent = 'A dark cloud in Ophiuchus'; const line = (text, tag = 'p') => { const e = document.createElement(tag); e.textContent = text; return e; };
    $('cv2Cloud').replaceChildren(h, line(`${lyWords(c.cloud.distancePc)} from the Sun (${Math.round(c.cloud.distancePc)} pc).`), line(`On the way of ${lyWords(c.lengthPc)} (${Math.round(c.lengthPc)} pc) its dust dims a star behind it by ${c.aG.way.toFixed(1)} magnitudes (A_G): it looks ${Math.round(10 ** (0.4 * c.aG.way))} times fainter, and redder.`), line(`Source: ${c.source}, ${c.grid.voxelPc.toFixed(1)} pc grid. The glow of the far Milky Way is as seen from the Sun: the cloud does not dim it here.`, 'small'));
  }
  const cloudBox = (on) => { $('cv2Cloud').hidden = !on; boxesAt = -1e9; };
  const sunSaid = () => (r.sunMagnitude === null || (sky2?.on && r.sunKeep === 0) ? null : `Sun · G ${r.sunMagnitude.toFixed(1)} from here`);
  const speedSaid = (pcPerS, f) => { $('cv2FlightSpeed').textContent = f.name === 'lookback' ? 'turning, not moving' : speedWords(pcPerS); };
  /** How the page is left when the flight f ended at its end (its orbit), or was interrupted at a pose. */
  function landed(f, orbitNow, where) {
    setOrbit(orbitNow, { at: orbitNow.at.slice() }); place = where; userMoved = where !== 'opening' && where !== 'whole'; if (where !== 'figure') figures?.close({ camera: false }); if (where !== 'sky') sky2?.close(); sunIsStar = where === 'star' || where === 'lookback' || where === 'sky'; overlayOf = null; sunDisc = sunIsStar ? 0 : 1; sunWords = sunIsStar ? sunSaid() : null;
    cloudBox(where === 'cloud'); state.flight = { name: f.name, landed: where }; moved(); if (sunIsStar) sunWords = sunSaid(); showWhole();
  }
  let afterFlight = null; // COS-V2-21: what follows a flight that ends where it was going
  const player = createFlightPlayer({
    reduced: reducedMotion,
    begin(f) { flight = null; fingers?.close(); clearTimeout(showTimer); showTimer = 0; clearMarks(); state.flight = { name: f.name }; document.body.classList.add('cv2-flying'); $('cv2FlightTitle').textContent = f.title; $('cv2FlightStop').textContent = f.finishes ? 'Skip' : 'Stop'; $('cv2FlightSpeed').textContent = 'getting the stars of the way…'; $('cv2Flight').hidden = false; menus.close(); if (f.place !== 'figure') afterFlight = null; cloudBox(false); boxesAt = -1e9; },
    async cut(f, pose) { hold(); if (f.tiers) await useTiers(f.tiers, pose); if (player.active?.flight !== f) return; putCamera(pose); overlayFor(f, player.active?.u ?? 0); cloudBox(f.name === 'cloud'); },
    ahead: (poses) => lv.aheadAll(poses, budget), reveal: dissolve,
    place(pose, u, f, pcPerS) {
      putCamera(pose); overlayFor(f, u); f.moved?.(u); if (f.name === 'lookback') sunWords = sunSaid(); const now = performance.now(); if (now - speedAtMs > 160 || u >= 1) { speedAtMs = now; speedSaid(pcPerS, f); }
    },
    arrive(f) { const next = afterFlight; afterFlight = null; if (next) queueMicrotask(next); f.moved?.(1); landed(f, f.end, f.place ?? { star: 'star', lookback: 'lookback', opening: 'opening', back: 'opening', tiers: 'whole', cloud: 'cloud' }[f.name]); },
    release(f, pose) { afterFlight = null; if (f.place === 'figure') { landed(f, figures.orbitOf(pose), 'figure'); return; } const reach = f.name === 'cloud' ? 40 : Math.max(DIST_MIN_STAR, Math.hypot(...pose.position.map((v, i) => v - f.target[i]))); landed(f, pose.up ? axes().tilted(pose, reach) : orbitFromPose(pose, reach), f.name === 'cloud' ? 'cloud' : 'free'); },
    /** COS-V2-15: the flight could not go on: the camera is free where the picture is, and the page says what happened. */
    fail(f, pose, e) { afterFlight = null; say(`WARNING: flight: ${e.stack}`); state.flightError = e.message; if (f.finishes || f.name === 'back') landed(f, f.end, 'opening'); else landed(f, orbitFromPose(view, 40), 'free'); tell(`The flight stopped: ${why(e)}.`); },
    end() { if (held2d.style.opacity !== '0') held2d.hidden = true; document.body.classList.remove('cv2-flying'); $('cv2Flight').hidden = true; boxesAt = -1e9; if (document.activeElement === document.body) canvas.focus({ preventScroll: true }); load(); },
  });
  /** Plays a flight. What other tiers need is brought first, while the camera is still the visitor's (COS-V2-15). */
  let flyTurn = 0;
  async function fly(f0) {
    hr?.leave(); sortTurn += 1; light?.close();
    if (f0.place === 'figure') planets?.close(); if (f0.place !== 'sky' && !f0.own) sky2?.close(); // COS-V2-19
    let f = f0; if (f.place !== 'figure') { figures?.close({ camera: false }); const from = viewOf(); if ((from.up || orbit.fovDeg) && !f.cut && !f.own) f = axes().levelled(f, from); } // COS-V2-16: from the tilted view of a constellation, level again on the way
    flyTurn += 1; const mine = flyTurn; if (f.name !== 'opening' && r.skyShare < 1) await arrived;
    if (f.tiers) { const next = forScreen(TIERS_PC.map((pc) => f.tiers.includes(pc)), { narrow }); if (!same(next, tiersDrawn)) { status('Getting the stars of the way…'); try { await madeFor(next, f.pose(0)); } catch (e) { tell(`The flight could not start: ${why(e)}.`); return 'failed'; } finally { status(null); } } }
    return mine === flyTurn ? player.start(f) : 'replaced';
  }
  $('cv2FlightStop').addEventListener('click', () => player.stop());
  addEventListener('keydown', (e) => { if (e.key !== 'Escape' || panel.box.open || e.defaultPrevented) return; if (fingers?.open) fingers.close({ focus: true }); else if (hr?.on) hr.escape(); else if (light?.on) { if (light.playing) light.finish(); else light.leave(); } else if (figures?.listed) figures.unlist(true); else if (planets?.listed) planets.unlist(true); else if (player.active) player.stop(); else if (figures?.on) figures.close(); else if (sky2?.on) sky2.back(); else if (planets?.on) planets.close(); });
  document.addEventListener('pointerdown', (e) => { if (player.active?.flight.finishes && e.target.id !== 'cv2FlightStop') player.stop(); }, { capture: true });
  const placeOfStar = (k) => [0, 1, 2].map((i) => lv.stars.position[k * 3 + i]); const absGOf = (k) => (lv.stars.absG[k] > 90 ? null : lv.stars.absG[k]);
  /** Whether the panel offers the flight to star k: not to the Sun's side of nothing, nor where this screen does not show the stars. */
  function flyOffer(k) {
    if (k === undefined || k === null) return null; const p = placeOfStar(k); if (place === 'star' && orbit.at.every((v, i) => Math.abs(v - p[i]) < 1e-9)) return null; const i = tierOfDistance(Math.hypot(...p));
    return forScreen(TIERS_PC.map((_, n) => n === i), { narrow })[i] ? { on: true, note: null } : { on: false, note: `It is beyond ${lyOf(TIERS_PC[1])} light-years: those stars are shown on a wide screen only.` };
  }
  /** The flight to star k: its neighbours (all of its cube, and those near the Sun) decide the side it is seen from, as in v1. */
  async function starFlightOf(k, name, from) {
    const [first, end] = await lv.loadCubeOf(k); const at = placeOfStar(k); const near = lv.stars.blocks.find((b) => b.kind === 'near'); const list = [];
    for (const [a, b] of [[first, end], ...(near && near.first !== first ? [[near.first, near.first + near.count]] : [])]) for (let n = a; n < b; n += 1) { const g = absGOf(n); if (n === k || g === null) continue; const p = placeOfStar(n); list.push({ at: p, d: Math.hypot(...p.map((v, i) => v - at[i])), weight: 0.3 + Math.min(1, 10 ** (-0.1 * (g - 8))) }); }
    list.sort((a, b) => a.d - b.d); const w = width / height; const free = narrow ? { left: -0.8 * w, right: 0.6 * w, bottom: -0.3, top: 0.45 } : { left: -0.6 * w, right: 0.4 * w, bottom: -0.6, top: 0.6 };
    const f = { star: { k, name, position: at }, ...starFlight({ from, star: { at, absG: absGOf(k), name }, neighbours: list.slice(0, 40), free, fovDeg: lens().fovDeg }) }; const i = tierOfDistance(Math.hypot(...at));
    return tierOn[i] ? f : { ...f, cut: true, tiers: TIERS_PC.filter((_, n) => tierOn[n] || n <= i) }; // its depth is off: it and those before it (COS-V2-25) come in by a dissolve
  }
  async function flyToStar(k, name) { status('Getting its neighbours…'); try { const f = await within(starFlightOf(k, name, viewOf()), 30000, 'its neighbours'); status(null); return await fly(f); } catch (e) { status(null); tell(`The flight to ${name} could not start: ${why(e)}.`); return null; } }
  const tiersDepths = () => (narrow ? TIERS_PC.slice(0, 2) : TIERS_PC.slice()); const cloudWhy = () => (plan.dustMode === 'camera' ? null : 'needs WebGPU: without it the dust is drawn as seen from the Sun, whatever the place of the camera');
  let cloudPath = null;
  async function flightNamed(name, target = 'Sirius') {
    if (name === 'sky') { light?.close(); const m = await skies(); if (figures?.on) figures.close({ camera: false }); await complete; let k = 'sun'; if (!['earth', 'sun'].includes(target.toLowerCase())) { k = await source.find(target); if (k === null) throw new Error(`no star called ${target}`); await lv.loadStar(k); if (!starShown(k)) throw new Error(`${target} is beyond the depths that are switched on`); } while (figures?.taken) await new Promise((res) => { setTimeout(res, 30); }); await m.open(k, { still: true }); return m.slide(); }
    if (name === 'figure') { sky2?.close({ atOnce: true }); planets?.close({ atOnce: true }); const m = await constellations(); const c = await m.open(target, { still: true }); return m.flight(1, { from: c.path.earth, u0: 0, on: true }); }
    const fovDeg = lens().fovDeg; if (name === 'opening') return openingFlight({ fovDeg });
    if (name === 'tiers') { const depths = tiersDepths(); const whole = depths.map((pc) => wholeDistance(pc, lens())); return tiersFlight({ whole, depths, end: { az: Math.PI, el: EL0, dist: whole[whole.length - 1], at: [0, 0, 0] }, fovDeg, narrow }); }
    if (name === 'cloud') { const no = cloudWhy(); if (no) throw new Error(`the flight through the cloud ${no}`); cloudPath ??= await read(new URL('../data/dark-cloud.json', import.meta.url), 'json'); fillCloud(cloudPath); return cloudFlight({ path: cloudPath, tiers: tiersDepths(), fovDeg }); }
    const k = await source.find(target); if (k === null) throw new Error(`no star called ${target}`); await lv.loadStar(k); const there = await starFlightOf(k, await source.nameOf(k) ?? target, viewOf(OPENING)); if (name === 'star') return there;
    const from = { ...there.pose(1) }; if (name === 'lookback') return lookBackFlight({ from, fovDeg }); if (name === 'back') return backFlight({ from, fovDeg }); throw new Error(`no flight called ${name}`);
  }
  // ---- COS-V2-21: the cards of "Watch" and the numbers of "Explore". COS-V2-15: “Through a dark cloud” is kept for later: only ?flight=cloud plays it
  function offerWatch() { const [title, words] = $('cv2GoTiers').querySelectorAll('span'); title.textContent = `From the Sun to ${lyOf(tiersDepths().at(-1))} light-years`; words.textContent = narrow ? 'As far as a small screen can show' : 'Out to the edge of our data'; }
  offerWatch();
  /** Orion as from its list, then to the side as its button does: two flights, one after the other. */
  async function orionInDepth() { afterFlight = () => { if (figures?.on?.abbr === 'Ori') fly(figures.flight(1)); }; if (await openFigure('Ori') === null) afterFlight = null; }
  $('cv2GoOrion').addEventListener('click', () => { orionInDepth(); });
  const listed = async (base) => Object.values((await createDataFiles({ base, read }).ready()).files).reduce((s, x) => s + x.bytes, 0); const wasRead = (name) => files.times.some((x) => x.name === name); let namesRead = false;
  /** The bytes each journey still brings, from the lists of the data: its own files, or the parts of the packs its way needs; 0 for what is here. */
  const costOf = {
    cv2GoLight: async () => (namesRead ? 0 : listed(DATA.names)), cv2GoOrion: async () => (figures ? 0 : listed(DATA.constellations)), cv2Sort: async () => (hr ? 0 : listed(DATA.diagram)),
    async cv2GoTiers() { const f = await flightNamed('tiers'); return stillToBring(waypoints(f), forScreen(TIERS_PC.map((pc) => f.tiers.includes(pc)), { narrow })); },
  };
  /** COS-V2-25: the bytes still to come for these views with those depths on: the background made for them, the summed light, and the stars (the parts of the packs, or the files of the first depth) not read yet. */
  async function stillToBring(views, on, stars = budget) {
    const l = await files.ready(); return [`sky-${skyName(on, TIERS_PC)}.bin`, ...(on.slice(1).some(Boolean) ? ['flux-light.json', 'flux-light.bin'] : []), ...lv.filesOf(views, on, stars)].filter((n) => l.files[n] && !wasRead(n)).reduce((s, n) => s + l.files[n].bytes, 0) + lv.costOf(views, on, stars);
  }
  async function sayCost(id) {
    const card = $(id); const old = card.querySelector('.cv2-journey-cost'); try { const words = megabytes(await costOf[id]()); old?.remove(); if (!words || card.querySelector('.cv2-journey-cost')) return; const e = document.createElement('span'); e.className = 'cv2-journey-cost'; e.textContent = `Downloads ${words}`; card.append(e); } catch (e) { old?.remove(); say(`WARNING: the size of a journey: ${e.message}`); }
  }
  /** COS-V2-23, COS-V2-25: what each choice of the menu would still download: all the depths out to there, for the view as it is and for the one the camera then goes to. */
  const depthBytes = () => Promise.all(TIERS_PC.map((pc, i) => { const t = chooseReach(tierOn, i, { narrow }); return t.refused || same(t.on, tierOn) ? 0 : stillToBring([view, i > tierOn.lastIndexOf(true) ? goesTo(t.on) : null].filter(Boolean), t.on, MOST); }));
  async function sayDepths() { try { depthCosts = await depthBytes(); } catch (e) { depthCosts = []; say(`WARNING: the size of a depth: ${e.message}`); } const at = [...$('cv2Tiers').children].indexOf(document.activeElement); showStrip(); if (at >= 0) $('cv2Tiers').children[at].focus({ preventScroll: true }); }
  let countsCome = null; const countsSaid = () => { countsCome ??= read(new URL('../data/interface-facts.json', import.meta.url), 'json').then((c) => { if (c.levelsBuiltAt !== index.builtAt) throw new Error('made for another set of stars'); $('cv2Constellations').querySelector('small').textContent = `Fly around Orion and ${(c.constellations - 1).toLocaleString('en-US')} others`; $('cv2PlanetStars').querySelector('small').textContent = `${c.planetHosts.toLocaleString('en-US')} stars with known planets`; }); countsCome.catch((e) => { countsCome = null; say(`WARNING: the numbers of the menu: ${e.message}`); }); };
  /** The pictures and the sizes are asked for when the menu is first opened, never at the start. */
  wake = () => { dirty = true; }; onMenu = (name) => {
    dirty = true; if (name) setHover(null); if (name === 'explore') countsSaid(); if (name === 'far') sayDepths(); if (name !== 'watch') return; for (const img of $('cv2WatchMenu').querySelectorAll('img[data-src]')) { img.src = new URL(`../images/journey-${img.dataset.src}.webp`, import.meta.url).href; img.removeAttribute('data-src'); } for (const id of Object.keys(costOf)) sayCost(id);
  };
  $('cv2GoTiers').addEventListener('click', async () => { try { await fly(await flightNamed('tiers')); } catch (e) { tell(`The flight could not start: ${why(e)}.`); } });

  // ---- COS-V2-14: the search. A pick opens the panel; the camera moves only by its button.
  const search = createSearchBox({ root: $('cv2Search'), find: (text) => source.search(text), onToggle: () => { boxesAt = -1e9; }, pick: async (x) => { player.stop(); if (x.removed !== undefined) { await chooseRemoved(x); return; } if (x.star === null) { tell(onlyAName(x.title)); return; } if (x.star !== undefined) { try { await constellations(); await chooseFigureStar(x.star); } catch (e) { tell(`${x.title} could not be loaded: ${why(e)}.`); } return; } status('Loading the star…'); try { await lv.loadStar(x.k); status(null); await picking.choose(x.k); } catch (e) { status(null); tell(`${x.title} could not be loaded: ${why(e)}.`); } } });

  /**
   * COS-V2-14: the picture of the moment u of a flight, always the same: the levels at once, the dust from the exact place of the camera, every
   * datum loaded, the exposure as the eye of the app would have it there (its adaptation played over the seconds before). The loop stays stopped.
   */
  const firstTiers = tierOn.slice(); // the tiers of the link: a filmed frame does not depend on what was seen before
  async function film(f, u) {
    await complete; hr?.leave(); light?.close(); paused = true; player.stop({ atOnce: true }); if (f.place !== 'sky') sky2?.close({ atOnce: true }); planets?.close({ atOnce: true }); f.moved?.(u); clearTimeout(showTimer); showTimer = 0; status(null); held2d.hidden = true; await useTiers(f.tiers ?? TIERS_PC.filter((_, i) => firstTiers[i]), f.pose(u)); clearMarks(); if (f.star) state.chosenStar = { ...f.star }; else state.chosenStar = null;
    const n = fixedStars ?? BUDGET; const moments = filmMoments(f, u).map((t) => ({ t, pose: f.pose(t) })); await lv.aheadAll(moments.map((m) => m.pose), n); const goals = []; let before = null;
    const still = async (pose) => { putCamera(pose); r.renewDust(); for (let k = 0; k < 900; k += 1) { record(r.update('lod', n)); r.render(); await r.finish(); if (r.dustSettled && !((r.dustStats?.absorbStale ?? 0) > 0)) break; } r.post.restart(); for (let k = 0; k < 4; k += 1) { r.render(); await r.post.settle(); } };
    for (const m of moments) { if (m.t !== before) { await still(m.pose); before = m.t; } goals.push(r.post.exposureOf(r.post.logMean)); }
    r.post.hold(filmExposure(goals)); r.render(); await r.finish(); overlayFor(f, u); if (f.name === 'lookback' || (f.name === 'star' && u >= 1) || f.name === 'sky') sunWords = sunSaid(); placed = []; boxesAt = -1e9; document.body.classList.add('cv2-flying', 'cv2-film'); $('cv2Flight').hidden = false; $('cv2FlightTitle').textContent = f.title; $('cv2FlightStop').hidden = true; cloudBox(f.name === 'cloud'); speedSaid(u <= 0 || u >= 1 ? 0 : speedAt(f, u), f); if (f.name === 'sky') { $('cv2Flight').hidden = true; await sky2.fill(); boxesAt = -1e9; } drawOverlay(r);
    return { flight: f.name, u, ms: f.ms, exposure: r.post.state.exposure, drawn: state.drawn, sun: r.sunMagnitude, rings: state.rings.map((x) => [x.pc, x.share, Boolean(x.label)]) };
  }

  // ---- COS-V2-11: a new size of the window (a phone turned too): the renderer, the overlay and the strip follow, nothing is loaded again
  // but what the new view draws. A screen that became narrow switches the 300 pc tier off (it is not offered there).
  let resizeTimer = 0;
  function resized() {
    const w = innerWidth; const h = innerHeight; if (w === width && h === height) return; fingers?.close(); player.stop({ atOnce: true });
    width = w; height = h; const wasNarrow = narrow; narrow = isNarrow();
    r.resize(w, h); sizeRingCanvas(); picking.resize(w, h);
    state.size = { width: w, height: h, dpr, narrow, resizes: (state.size?.resizes ?? 0) + 1 }; menus.close();
    if (narrow !== wasNarrow) {
      const now = wanted ?? tierOn; const next = forScreen(now, { narrow }); if (!same(next, now)) onTiers(next); else showStrip();
      showLegend(dustSaid()); offerWatch();
    }
    if (place === 'whole' && !flight) Object.assign(orbit, wholeOrbit()); if (figures?.on) figures.resized(); else if (sky2?.on) sky2.resized(); else if (light?.on) light.resized().catch((e) => { light.close(); held2d.hidden = true; tell(`“Light as time” stopped: ${why(e)}.`); }); else if (!flight) moved(); hr?.resized(); // the field of the view follows the shape of the screen
    showWhole(); dirty = true; scheduleLoad();
  }
  addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(resized, 120); });
  screen.orientation?.addEventListener?.('change', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(resized, 120); });

  // ---- COS-V2-15: what the first picture waits for, in this order: the stars of the first view, the finished map and the other points; then the dust grid.
  /** The stars of the first view, the finished background and all the points are there: they take over from the first picture, together (tick). */
  const arrived = (async () => {
    status('Loading the stars…'); const [starsCame, map, more] = await Promise.allSettled([lv.aheadAll([view], budget), finished, otherPoints]);
    if (starsCame.status === 'rejected') { tell(`The stars could not be loaded: ${why(starsCame.reason)}.${sky ? ' What you see is the light of the whole sky.' : ''}`); status(null); state.starsError = String(starsCame.reason?.message); if (sky) return false; }
    if (sky && more.status === 'fulfilled') { const n = points.count; const p = more.value; points.dir.set(p.dir, 3 * n); points.absG.set(p.absG, n); points.colour.set(p.colour, 4 * n); points.tier.set(p.tier, n); points.count = n + p.count; }
    if (sky && (more.status === 'rejected' || map.status === 'rejected')) { const e = map.status === 'rejected' ? map.reason : more.reason; state.background = { error: e.message }; tell(`Part of the glow of the Milky Way is missing: ${why(e)}.`); }
    if (map.status === 'fulfilled') applyBackground(tiersDrawn, map.value); else putPoints(tiersDrawn); shareGoes = true; if (!sky) r.setSkyShare(1); status(null); dirty = true; shown('the stars come in'); if (files.ranges === null) files.range('calspec.bin', 0, 16).catch(() => {}); return true; // 16 bytes: does the server send parts of files? If not it is said now, once (onRangesRefused)
  })();
  if (wanted) onTiers(wanted, true); // chosen before the data were there
  /** The dust grid (8 bits, square root: docs/cosmos-v2-loading.md): never asked for where the camera line is not drawn. */
  const dustCame = !opened.dust ? Promise.resolve(false) : arrived.then(async () => {
    try { const [meta, bytes] = await Promise.all([files.json('dust-grid.json'), files.whole('dust-grid.bin')]); const size = bytes.byteLength; const g = await unpackIn('dust', bytes, { meta, encoding: 'u8sqrt' }); r.dustArrived(g.half, g.data); state.dustGrid = { n: meta.n, voxelPc: meta.voxelPc, bytes: size, steps: opened.dust.steps }; dustGoes = 1; dirty = true; showLegend(dustSaid()); return true; } catch (e) { tell(`The dust is drawn as seen from the Sun: its map is missing (${why(e)}).`); return false; }
  });
  let shareGoes = false; let share = 0; let dustGoes = 0;
  /** One frame of what comes in: the finished picture over the first one, then the camera line of the dust over the Sun line. Returns whether something still does. */
  function comeIn(seconds) {
    if (shareGoes && r.skyShare < 1) { share = entry?.covers ? 1 : Math.min(1, share + Math.min(0.05, seconds) / COME_IN_S); /* under the cover of the entrance: at once */ r.setSkyShare(share < 1 ? ease(share) : 1); if (share === 1 && !player.active) picking.drawRings(); return true; }
    if (dustGoes > 0 && dustGoes < 4) { dustGoes += 1; return true; } // the passes over the new grid are asked for by the next choice
    if (dustGoes >= 4 && r.dustShare < 1 && r.dustSettled) { r.setDustShare(entry?.covers ? 1 : Math.min(1, r.dustShare + Math.min(0.05, seconds) / COME_IN_S)); return true; }
    return false;
  }

  /** The first view is complete: its stars, the finished background, the dust of the camera line. */
  const complete = (async () => { await arrived; await dustCame; while ((shareGoes && r.skyShare < 1) || (dustGoes > 0 && r.dustShare < 1)) await new Promise((res) => { setTimeout(res, 30); }); })();
  let left = false; // COS-V2-22: the first page has taken its place back
  r.onLost = (e) => { if (left) return; state.lost = e; if (entry?.on) entry.fail(e); tell(`The drawing stopped: the graphics card took it back (${e.message}). Load the page again to go on.`); if (parent !== window) parent.postMessage({ type: 'living-cosmos', step: 'lost' }, location.origin); };
  if (parent !== window && q.get('embedded') === 'atlas') import('../entry/return.js').then(({ addReturn }) => addReturn({ async release() { left = true; paused = true; await r.finish().catch(() => {}); r.dispose(); } })).catch((e) => say(`WARNING: the way back: ${e.message}`));
  if (q.get('diag') === '1') import('./diag.js').then(({ showDiag }) => showDiag({ renderer: r.stage.renderer, backend: r.backend, depth: () => farWords(tierOn), ready })).catch((e) => tell(`The measures could not be shown: ${e.message}.`)); // COS-V2-23: for the test on a phone
  let lastTick = 0; let inWork = 0; const mostInWork = r.backend === 'webgl2' ? 6 : Infinity; // COS-V2-16b: the frames the GPU has not finished, at most; more pile up there, and the page is then held (up to 110 ms) at the next reading or upload
  function tick(now) {
    if (left) return; requestAnimationFrame(tick);
    if (firstWaits && !entry?.on && !paused && r.skyShare === 1 && !opens && !flight && !player.active && !menus.open && !panel.box.open && (sheet?.openAt ?? null) === null && !(figures?.on || sky2?.on || light?.on || hr?.on || planets?.on)) showFirst();
    if (paused || timing || inWork >= mostInWork) return; const since = now - lastTick; lastTick = now; if (comeIn(since / 1000)) dirty = true; if (figures?.frame(now, since / 1000)) dirty = true; if (sky2?.frame(now, since / 1000)) dirty = true; if (planets?.frame(now, since / 1000)) dirty = true; if (light?.frame(now, since / 1000)) dirty = true;
    if (motion.turning) { orbit.az += motion.turning * Math.min(0.05, since / 1000); visitorMoves(); moved(); }
    const flying = player.frame(now);
    if (flight) { const t = (now - flight.t0) / FLIGHT_MS; const u = ease(t); setOrbit(orbitBetween(flight.from, flight.to, u)); if (flight.level && t < 1) { const p = flight.level.pose(u); orbit.pose = { ...p, up: p.up ?? [0, 0, 1] }; orbit.fovDeg = p.fovDeg; } if (t >= 1) flight = null; moved(); showWhole(); }
    const settling = !r.dustSettled || (r.dustStats?.absorbStale ?? 0) > 0;
    if (hr?.on && hr.frame(now, since / 1000)) dirty = true; const adapting = hr?.on || light?.on ? false : r.post.step(now);
    // COS-V2-12b: a frame with nothing under way is timed (star-budget.js); a still view is drawn on only until its number of stars is found
    const quiet = !(hr?.on || dirty || settling || loading || flight || showTimer || flying || gliding || light?.playing); const time = quiet && !fixedStars && !held && !stars.settled;
    const changes = dirty || loading || gliding || flying; if (!changes && mouse && !picking.aim.ready && picking.aim.step()) hoverAt(mouse.x, mouse.y); // COS-V2-23: the stars that can be pointed at, while nothing moves
    if (!(dirty || settling || loading || adapting || time || gliding)) return;
    const t0 = performance.now(); const inMotion = !fixedStars && !held && (flying || Boolean(flight) || now - movedAt < 200); const n = inMotion ? moving.of(budget) : budget; if (inMotion) dirty = true; else if (motion.was) dirty = true;
    const c = r.update('lod', n, { gliding: true }); gliding = c.gliding ?? false; if (changes) picking.aim.stale(); r.render(); if (entry?.covers) entryDrawn += 1; if (!hr?.on && !light?.on && (dirty || settling || loading || gliding)) r.post.meter(); drawOverlay(r); if (mostInWork < Infinity) { inWork += 1; r.frameDone().finally(() => { inWork -= 1; }); } dirty = inMotion && !flying && !flight; motion.was = inMotion;
    if (!loading) record(c); if (motion.recording && hr?.flying) motion.frames.push({ ms: since, u: hr.t, exposure: r.post.state.exposure, late: false }); else if (motion.recording && player.flying) motion.frames.push({ ms: since, u: player.active.u, exposure: r.post.state.exposure, missing: c.missing, late: player.active.late, sudden: appeared(), stars: Math.round(c.stars) });
    if (motion.turned) { timing = true; const row = { t: now, stars: Math.round(c.stars), n, sudden: appeared(), missing: c.missing, moving: inMotion }; motion.turned.push(row); const still = budget; r.frameDone().then(() => { row.ms = performance.now() - t0; if (inMotion) moving.sample(row.ms, still); }).finally(() => { timing = false; }); }
    else if (motion.gated && (player.flying || hr?.flying) && motion.frames.length) { timing = true; const row = motion.frames.at(-1); const still = budget; r.frameDone().then(() => { row.work = performance.now() - t0; if (inMotion) moving.sample(row.work, still); }).finally(() => { timing = false; }); } // measured one frame at a time: until the GPU has finished it
    else if (inMotion && !motion.pending) { motion.pending = true; const still = budget; r.frameDone().then(() => { moving.sample(performance.now() - t0, still); }).finally(() => { motion.pending = false; }); }
    state.moving = moving.state;
    if (time) { timing = true; r.frameDone().then(() => { const next = stars.sample(performance.now() - t0, !c.overBudget); if (next !== null) { const more = next > budget; budget = next; dirty = true; if (more) load(true); } state.stars = stars.state; }).finally(() => { timing = false; }); }
  }
  /** The stars on the screen that came or went at once since the frame before (glide.js SUDDEN); 0 is the rule. */
  function appeared() { const parts = r.drawnParts; const was = motion.parts; motion.parts = parts; if (!was) return 0; const vp = r.viewProjection(); const s = lv.stars.position; return suddenStars(was, parts, (k) => { const p = projectPoint(vp, s[k * 3], s[k * 3 + 1], s[k * 3 + 2], width, height); return Boolean(p) && p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height; }); }
  requestAnimationFrame(tick); if (entry?.on && entry.filmed === null) enter();
  // COS-V2-15: the opening flight starts when the stars of its first pictures are there; the rest of its way comes while it flies. If they take longer than
  // OPENING_WAIT_MS, or the visitor has moved, there is no flight: the view it would have ended at.
  if (opens) {
    const t0 = performance.now(); const wait = new Promise((res) => { setTimeout(() => res('late'), OPENING_WAIT_MS); });
    Promise.race([arrived, wait]).then((how) => { if (!opens || userMoved || player.active) return; const f = opens; opens = null; if (how === true) { state.openingFlight = 'played'; fly({ ...f, cut: false, first: 0.25 }); } else { state.openingFlight = `not played (${Math.round(performance.now() - t0)} ms without its first stars)`; hold(); landed(f, f.end, 'opening'); dissolve(); } });
  } else if (link.kind === 'opening') state.openingFlight = state.slow ? `not played (${state.mbps?.toFixed(1)} Mbps)` : 'not asked';
  const takeOver = () => { if (opens) { opens = null; overlayOf = null; Object.assign(orbit, orbitFromPose(view, OPENING.dist)); } }; // the visitor moves before it started

  // ---- Moving: drag turns the view around the Sun, the wheel brings it nearer or farther; a click (no drag) chooses a star.
  let drag = null; let mouse = null; // where the mouse rests over the sky (never a finger)
  /** COS-V2-23: what a press here opens: { i } of a figure, { k } of the page, or null; the star marked under the mouse is found by the same rule. */
  const mayPick = () => !hr?.on && !player.active && !(light?.on && !light.whole) && r.skyShare === 1;
  function meant(x, y, finger = false) {
    if (!mayPick()) return null; const i = figures?.hit(r.viewProjection(), x, y, width, height, finger ? 22 : 12) ?? null; if (i !== null) { const s = figures.on.stars.find((e) => e.i === i); return { i, name: s?.name ?? null, at: s?.at ?? null }; }
    if (finger) { const f = picking.fingerAt(x, y, { named: source.hasName }); return f?.offer ? { offer: f.offer } : f ? { k: f.open.k, name: null, screen: { x: f.open.x, y: f.open.y } } : null; }
    const s = picking.starAt(x, y, { finger, named: source.hasName }); return s ? { k: s.k, name: null, screen: { x: s.x, y: s.y } } : null;
  }
  function setHover(h) { if (h === hover || (h && hover && h.k === hover.k && h.i === hover.i && h.name === hover.name)) return; hover = h; canvas.style.cursor = h && !h.finger ? 'pointer' : ''; if (!paused && !left) drawOverlay(r); }
  let hoverTurn = 0;
  /** The mark of the star under the mouse or the finger; its name comes with the names (read once, at the first star pointed at). */
  function hoverAt(x, y, finger = false) {
    const h = menus.open || panel.box.open ? null : meant(x, y, finger); if (!h || h.offer) { hoverTurn += 1; setHover(null); return; } if (hover && h.k === hover.k && h.i === hover.i) return; h.finger = finger; hoverTurn += 1; const mine = hoverTurn; if (h.name) { setHover(h); return; } setHover({ ...h });
    source.nameOf(h.k).then((name) => { if (mine !== hoverTurn || !hover) return; if (meant(x, y, finger)?.k !== h.k) { setHover(null); hoverAt(x, y, finger); return; } /* the names have come and say another is meant */ setHover({ ...h, name: name ?? 'A star without a name' }); }, () => {});
  }
  const noHover = () => { mouse = null; hoverTurn += 1; setHover(null); };
  /** Opens what a press means. A finger needs the names more (they decide between stars close together): at the first press they are waited for, a little. */
  async function openMeant(x, y, finger) { if (finger) await Promise.race([source.names().catch(() => {}), new Promise((res) => { setTimeout(res, 700); })]); const h = meant(x, y, finger); noHover(); if (h?.offer) { if (!menus.open && !panel.box.open) fingers.show(h.offer, { x, y }); } else if (h?.i !== undefined) chooseFigureStar(h.i); else picking.choose(h?.k ?? null); }
  fingers = createFingerChoice({ root: document.body, canvas, size: () => ({ width, height }), taken: obstacles, about: (k) => ({ pc: Math.hypot(...placeOfStar(k)), hip: picking.nonGaiaAt(k)?.hip ?? null }), nameOf: (k) => source.nameOf(k), sourceIdOf: (k) => lv.sourceIdOf(k), choose: (k) => picking.choose(k), draw: () => { if (!paused && !left) drawOverlay(r); } });
  canvas.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') noHover(); });
  canvas.addEventListener('pointermove', (e) => { if (e.pointerType === 'touch') return; if (e.buttons) { noHover(); return; } mouse = { x: e.clientX, y: e.clientY }; if (picking.aim.ready || figures?.on) hoverAt(mouse.x, mouse.y); });
  canvas.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch' && e.isPrimary && !menus.dismissed(e) && !fingers.dismissed(e)) hoverAt(e.clientX, e.clientY, true); else if (!e.isPrimary) noHover(); });
  canvas.addEventListener('pointerdown', (e) => { const only = menus.dismissed(e) || fingers.dismissed(e); if (only && (hr?.on || sky2?.on)) return; if (hr?.on) { canvas.setPointerCapture(e.pointerId); hr.pointer(e); return; } takeOver(); if (light?.playing) light.stop(); if (player.active) { if (player.active.flight.finishes) return; player.stop({ atOnce: true }); } if (sky2?.on) { canvas.setPointerCapture(e.pointerId); sky2.pointer(e); return; } drag = { x: e.clientX, y: e.clientY, az: orbit.az, el: orbit.el, moved: false, only, slack: e.pointerType === 'touch' ? 10 : 4 }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (hr?.on) { hr.pointer(e); return; } if (sky2?.on) { sky2.pointer(e); return; }
    if (!drag) return; const dx = e.clientX - drag.x; const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < drag.slack) return; drag.moved = true; noHover(); visitorMoves();
    orbit.az = drag.az - dx * 0.005; orbit.el = Math.max(-1.5, Math.min(1.5, drag.el + dy * 0.005)); moved();
  });
  canvas.addEventListener('pointercancel', (e) => { noHover(); if (hr?.on) hr.pointer(e); else sky2?.pointer(e); }); canvas.addEventListener('pointerup', (e) => { if (hr?.on) { drag = null; hr.pointer(e); return; } if (sky2?.on) { drag = null; if (sky2.pointer(e) === 'click') openMeant(e.clientX, e.clientY, e.pointerType === 'touch'); else noHover(); return; } const d = drag; drag = null; if (!d || d.moved || d.only || (light?.on && !light.whole)) { if (e.pointerType === 'touch') noHover(); return; } openMeant(e.clientX, e.clientY, e.pointerType === 'touch'); });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); if (hr?.on) { hr.pointer(e); return; } setHover(null); takeOver(); if (player.active) { const { finishes } = player.active.flight; player.stop({ atOnce: true }); if (finishes) return; } if (sky2?.on) { sky2.pointer(e); return; } orbit.dist = Math.max(orbit.at.every((v) => v === 0) ? Math.min(DIST_MIN, orbit.dist) : DIST_MIN_STAR, Math.min(orbit.axes ? Math.max(DIST_MAX, orbit.dist) : DIST_MAX, orbit.dist * Math.exp(e.deltaY * 0.001))); visitorMoves(); moved(); }, { passive: false });

  // ---- COS-V2-13: a link to a star (?star=) or to a view (?view=).
  /** Turns the camera to star k, loads it and chooses it (its panel opens). */
  async function goToStar(k) {
    const to = orbitOfStar(await source.placeOf(k, index.matrixIcrsToGalactic)); hr?.leave(); light?.close(); place = 'free'; flight = null; figures?.close({ camera: false }); sky2?.close(); setOrbit(to); moved(); showWhole();
    await load(); await lv.loadStar(k); return picking.choose(k);
  }
  /** COS-V2-16: the same for a star of the constellations: one that is not among the stars of the page is looked at from beside the Sun. */
  async function goToFigureStar(i) { const s = figures.star(i); if (s.k !== null) return goToStar(s.k); const d = figures.directionOf(i); place = 'free'; userMoved = true; flight = null; light?.close(); figures.close({ camera: false }); sky2?.close(); setOrbit({ az: Math.atan2(-d[1], -d[0]), el: Math.asin(-d[2]), dist: DIST_MIN, at: [0, 0, 0] }); moved(); showWhole(); await load(); return chooseFigureStar(i); }
  if (link.bad !== null) state.notes.push(`the view asked by the link is not one: ${link.bad}`);
  // COS-V2-15: the sky is drawn: a star that cannot be read is said in a short message, and the page goes on
  byLink = true; if (link.kind === 'star') { try { const k = await source.find(link.star); const row = k === null ? await source.lookUp(link.star) : null; if (row && row.i !== null) { await constellations(); await goToFigureStar(row.i); } else if (row) tell(onlyAName(row.title)); else if (k === null) { const gone = await source.removedOf(link.star); if (gone) await chooseRemoved(gone); else tell(`No star called “${link.star}” is in the data of this page.`); } else await goToStar(k); } catch (e) { state.linkError = e.message; status(null); tell(`${link.star} could not be opened: its measured values could not be read (${why(e)}).`); } }
  byLink = false; state.link = link.kind;
  if (askedFlight) { try { const f = await flightNamed(askedFlight, q.get('target') ?? undefined); const t = q.get('t'); if (t === null) fly(f); else state.filmed = await film(f, Math.min(1, Math.max(0, Number(t) || 0))); } catch (e) { tell(`The flight could not be shown: ${why(e)}.`); } }

  /** COS-V2-17: the picture of the moment t of the way to the diagram: the sky of the link with everything loaded and its exposure, then the way at t. */
  async function filmDiagram(t, { removed = false } = {}) {
    const m = await diagram(); await complete; m.leave(); player.stop({ atOnce: true }); await load(); paused = true; status(null); held2d.hidden = true; document.body.classList.add('cv2-film'); const size = fixedStars ?? BUDGET; const still = async () => { for (let k = 0; k < 900; k += 1) { record(r.update('lod', size)); r.render(); await r.finish(); if (r.dustSettled && !((r.dustStats?.absorbStale ?? 0) > 0)) break; } };
    await still(); r.post.restart(); for (let k = 0; k < 4; k += 1) { r.render(); await r.post.settle(); } if (t !== null) await m.still(t, { dustRemoved: removed }); r.update('lod', size); r.render(); await r.finish(); boxesAt = -1e9; drawOverlay(r); return m.state();
  }
  if (entry && entry.filmed !== null) { try { state.filmed = await filmEntry(entry.filmed); } catch (e) { status(null); entry.fail(e); } }
  if (askedLight !== null) { try { state.filmed = await filmLight(askedLight); } catch (e) { status(null); tell(`“Light as time” could not be shown: ${why(e)}.`); } }
  if (askedHr) { try { const t = q.get('t'); if (askedFigure) { const c = await constellations(); await film(await flightNamed('figure', askedFigure), 0); document.body.classList.remove('cv2-flying'); $('cv2Flight').hidden = true; setOrbit(c.orbitOf(view)); } if (t === null) { paused = false; await openDiagram(); } else state.filmed = await filmDiagram(Math.min(1, Math.max(0, Number(t) || 0)), { removed: q.get('removed') === '1' }); } catch (e) { tell(`The diagram could not be shown: ${why(e)}.`); } }
  if (askedFigure && !askedHr) { try { const t = q.get('t'); const m = await constellations(); if (t === null) m.open(askedFigure).catch((e) => tell(`The constellation could not be shown: ${why(e)}.`)); else state.filmed = await film(await flightNamed('figure', askedFigure), Math.min(1, Math.max(0, Number(t) || 0))); } catch (e) { tell(`The constellation could not be shown: ${why(e)}.`); } }

  // COS-V2-19: the sky from a star: opened as from its panel, or filmed at a place of the slider
  if (askedSky && !askedHr && !askedFigure) { try { const t = q.get('t'); if (t !== null) state.filmed = await film(await flightNamed('sky', askedSky), Math.min(1, Math.max(0, Number(t) || 0))); else { const k = ['earth', 'sun'].includes(askedSky.toLowerCase()) ? 'sun' : await source.find(askedSky); if (k === null) tell(`No star called “${askedSky}” is in the depths of this page.`); else { if (k !== 'sun') { await lv.loadStar(k); if (!starShown(k)) throw new Error(`${askedSky} is beyond the depths that are switched on`); } complete.then(() => openSky(k)); } } } catch (e) { tell(`The sky from there could not be shown: ${why(e)}.`); } }

  // ---- For the runner.
  Object.assign(window.__cosmosV2, {
    /** Sets the tiers on (booleans or pc), loads what the view draws; returns what is drawn. */
    async setTiers(on) { light?.close();
      const want = Array.isArray(on) && typeof on[0] === 'number' ? TIERS_PC.map((pc) => on.includes(pc)) : on;
      await onTiers(forScreen(want, { narrow })); await load(); record(r.update('lod', budget)); r.render(); await r.finish(); drawOverlay(r);
      return state.drawn;
    },
    /** Waits until the dust passes and the absorption of the summed light are done for this place (for a capture). */
    async settle() { for (let k = 0; k < 600 && (!r.dustSettled || (r.dustStats?.absorbStale ?? 0) > 0); k += 1) { r.update('lod', budget); r.render(); await r.finish(); } r.render(); await r.post.settle(); r.render(); await r.finish(); boxesAt = -1e9; drawOverlay(r); picking.drawRings(); return r.post.state; },
    /** Frame times with the camera still and on the probe's slow orbit (engine/session.js orbitView), the loop paused meanwhile. */
    async measure(frames = 90) {
      paused = true;
      try {
        const v0 = view; const still = await frameTimes(r, () => r.update('lod', budget), frames);
        let step = 0; const moving = await frameTimes(r, () => { step += 1; r.setCamera(orbitView(v0, step)); r.update('lod', budget); r.post.step(performance.now()); r.post.meter(); }, frames);
        r.setCamera(v0); r.update('lod', budget); r.render(); await r.finish();
        return { still, moving, drawn: state.drawn, backend: r.backend, dustMode: plan.dustMode };
      } finally { paused = false; dirty = true; }
    },
    view: () => ({ ...view, orbit: { ...orbit } }),
    /** COS-V2-11: puts the camera at a view ({ position, forward, fovDeg }), loads what it draws (the comparison with v1). */
    async setView(v) { userMoved = true; flight = null; view = { position: v.position.slice(), forward: v.forward.slice(), fovDeg: v.fovDeg ?? lens().fovDeg, ...(v.up ? { up: v.up.slice() } : {}) }; currentView = view; r.setCamera(view); picking.setView(view); await load(); record(r.update('lod', budget)); r.render(); await r.finish(); drawOverlay(r); return state.drawn; },
    /** COS-V2-11: the background on or off (the timing without it); returns the stats of the background. */
    setSkyOn(on) { r.setSkyOn(on); dirty = true; return state.background; },
    resized: () => { resized(); return state.size; },
    /** The cubes drawn now: one draw each. */
    starDraws: () => r.info.starDraws,
    // ---- COS-V2-12b
    /** Waits until the camera has arrived, everything is loaded and the number of stars is found. */
    async calm() { for (let k = 0; k < 1200 && (wanted || flight || player.active || figures?.busy || sky2?.busy || planets?.busy || light?.playing || light?.busy || gliding || showTimer || loading || (!stars.settled && !fixedStars)); k += 1) await new Promise((res) => { setTimeout(res, 50); }); return { stars: stars.state, budget, drawn: state.drawn, dist: orbit.dist, place, wholeOffered: !$('cv2Whole').disabled, backOffered: !$('cv2Back').hidden, flying: Boolean(flight || player.active) }; },
    /** The luminance of the finished image at its percentiles (light.js contrastOf). */
    async contrast() { paused = true; try { r.update('lod', budget); r.render(); return contrastOf(await r.post.screen()); } finally { paused = false; dirty = true; } },
    /** What one step of the number of stars changes on the screen: the mean change of a channel and the largest (of 255), the share of pixels above 8 of 255. */
    async stepChange(from, to) {
      paused = true;
      try {
        const shot = async (n) => { r.update('lod', n); r.render(); return r.post.screen(); }; const a = await shot(from); const b = await shot(to); let sum = 0; let top = 0; let seen = 0;
        for (let i = 0; i < a.length; i += 4) { const d = 255 * Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])); sum += d; if (d > top) top = d; if (d > 8) seen += 1; }
        return { from, to, mean: sum / (a.length / 4), max: top, above8: seen / (a.length / 4) };
      } finally { paused = false; dirty = true; }
    },
    /** The frame times (camera still) with one part left out at a time: 'all' | 'stars' | 'sky' | 'present' | 'dust' (the part left out). */
    async measureWithout(part, frames = 60) {
      paused = true; const set = { stars: (v) => r.setStarsOn(v), sky: (v) => r.setSkyOn(v), present: (v) => r.setPresentOn(v), dust: (v) => r.setDustOn(v), all: () => {} }[part];
      try { set(false); return await frameTimes(r, () => r.update('lod', budget), frames); } finally { set(true); r.update('lod', budget); paused = false; dirty = true; }
    },
    /** The stars drawn that went into the summed light although nearer than pc to the Sun (must be 0). */
    summedNearerThan: (pc) => { r.update('lod', budget); return r.summedNearerThan(lv.stars, pc); },
    // ---- COS-V2-12, the checks on the HDR image (before the exposure and the curve) and the look
    setCinematic, setEv: (v) => { const got = r.post.setEv(v); $('cv2Exposure').value = String(got); $('cv2Exposure').dispatchEvent(new Event('input')); return got; },
    light: () => ({ ...state.light, post: r.post.state }),
    /** The flux of the image as loaded and chosen now; parts: 'all' | 'stars' | 'background'. */
    async hdrLight(parts = 'all') { paused = true; try { const sky = r.skyOn; r.setStarsOn(parts !== 'background'); r.setSkyOn(sky && parts !== 'stars'); r.update('lod', budget); const v = await r.hdrLight(); r.setStarsOn(true); r.setSkyOn(sky); return v; } finally { paused = false; dirty = true; } },
    /** The flux the star data give for the stars drawn one by one with their centre in the view (their dust: the Sun's line, so from the Sun). */
    dataFlux() {
      const vp = r.viewProjection(); const s = lv.stars; let flux = 0; let stars = 0;
      for (const part of r.drawnRanges()) for (let k = part.first; k < part.first + part.count; k += 1) {
        if (s.absG[k] > 90) continue; const x = s.position[k * 3]; const y = s.position[k * 3 + 1]; const z = s.position[k * 3 + 2]; const p = projectPoint(vp, x, y, z, width, height); if (!p || p.x < 0 || p.x > width || p.y < 0 || p.y > height) continue;
        flux += fluxScale(s.absG[k]) / ((x - view.position[0]) ** 2 + (y - view.position[1]) ** 2 + (z - view.position[2]) ** 2); stars += 1;
      }
      return { flux, stars };
    },
    /** The most stars drawn one by one (null: the app's; 'all': every star of the view, no summed light). */
    async setBudget(n) { held = n !== null; budget = n === null ? BUDGET : n === 'all' ? 1e9 : n; await load(); const c = r.update('lod', budget); record(c); return { stars: c.stars, blobs: c.blobs, missing: c.missing }; },
    /** Single stars, drawn alone, over a range of magnitudes: up to `count` stars near the middle of the view. */
    async measureStars(mags) {
      paused = true;
      try {
        const vp = r.viewProjection(); const out = []; const s = lv.stars; const best = mags.map(() => null);
        for (const part of r.drawnRanges()) for (let k = part.first; k < part.first + part.count; k += 1) {
          if (s.absG[k] > 90) continue; const x = s.position[k * 3]; const y = s.position[k * 3 + 1]; const z = s.position[k * 3 + 2]; const g = s.absG[k] + 5 * Math.log10(Math.hypot(x - view.position[0], y - view.position[1], z - view.position[2])) - 5;
          for (let i = 0; i < mags.length; i += 1) { const d = Math.abs(g - mags[i]); if (d > 0.5 || (best[i] && best[i].d <= d)) continue; const p = projectPoint(vp, x, y, z, width, height); if (p && Math.abs(p.x - width / 2) < width * 0.35 && Math.abs(p.y - height / 2) < height * 0.35) best[i] = { k, d }; }
        }
        for (const b of best) if (b) out.push(await r.measureStar(b.k)); return out;
      } finally { paused = false; dirty = true; }
    },
    pick: (arg) => picking.select(arg),
    // ---- COS-V2-14
    /** The picture of the moment t (0..1) of a flight, as ?flight=&t= (see film). */
    film: async (name, t, target) => film(await flightNamed(name, target), t),
    /** The filmed picture with the other look, nothing else changed. */
    async relook(on) { setCinematic(on); r.render(); await r.finish(); drawOverlay(r); return state.light.mode; },
    /** The light of the stars in the picture with the dust and without it (the same stars, the camera where it is): what the dust lets through, and the colours (red over blue). */
    async throughDust() {
      const was = paused; paused = true; const sky = r.skyOn; r.setSkyOn(false); const n = fixedStars ?? BUDGET; const one = async (on) => { r.setDustOn(on); for (let k = 0; k < 900; k += 1) { r.update('lod', n); r.render(); await r.finish(); if (r.dustSettled && !((r.dustStats?.absorbStale ?? 0) > 0)) break; } return r.hdrLight(); };
      const off = await one(false); const on = await one(true); r.setSkyOn(sky); r.update('lod', n); r.render(); paused = was; return { share: on.flux / off.flux, redOverBlue: on.rgb[0] / on.rgb[2], redOverBlueWithout: off.rgb[0] / off.rgb[2], };
    },
    /** Plays a flight and answers when it is over: every frame's time (ms), exposure, stars that came or went at once, stars asked for and not there yet; stopAt: interrupts it at that u. */
    async flight(name, { target, stopAt = null, atOnce = false, gated = false } = {}) {
      const f = await flightNamed(name, target); if (name !== 'opening' && !f.tiers) { const p = name === 'star' ? viewOf(OPENING) : f.pose(0); setOrbit(name === 'star' ? OPENING : p.up ? figures.orbitOf(p) : orbitFromPose(p, 1)); moved(); clearTimeout(showTimer); showTimer = 0; await load(); await new Promise((res) => { setTimeout(res, 1500); }); }
      Object.assign(motion, { recording: true, gated, frames: [], parts: null }); const t0 = performance.now(); const how = await fly(f); while (player.active) { if (stopAt !== null && player.active.u >= stopAt) player.stop({ atOnce }); await new Promise((res) => { setTimeout(res, 5); }); } motion.recording = false; motion.gated = false; const end = viewOf(); const last = f.pose(1);
      return { name: f.name, ms: f.ms, how, tookMs: performance.now() - t0, frames: motion.frames, atEnd: end.position.every((v, i) => v === last.position[i]) && end.forward.every((v, i) => v === last.forward[i]), place, orbit: { ...orbit }, sun: r.sunMagnitude };
    },
    flyTo: async (text) => { const k = await source.find(text); await lv.loadStar(k); return flyToStar(k, text); }, search: { type: (text) => search.type(text), choose: (i) => search.choose(i), close: () => search.close() },
    drawnShare: (k) => { const p = r.drawnParts.find((x) => k >= x.first && k < x.first + x.count); return !p ? 0 : k - p.first < p.kFull ? 1 : p.fade; },
    // ---- COS-V2-16
    /** The constellations (constellation-mode.js), read; the panel of one of their stars, by its name. */
    figures: () => constellations(), async figureStar(name) { const m = await constellations(); await chooseFigureStar(m.named(name)); return state.panel; }, figureStars: () => r.figureStars, setFigureShare: (v) => { r.setFigureShare(v); return v; },
    /** COS-V2-16b: the light of the picture now, of the stars of the figure alone and as put on the screen (arrays, for the page itself: run-constellations.mjs dim). */
    async lights() { paused = true; try { r.update('lod', fixedStars ?? budget); r.render(); await r.finish(); return { ...await r.post.lights(), exposure: r.post.state.exposure }; } finally { paused = false; dirty = true; } },
    // ---- COS-V2-19
    /** The sky from another star and the stars with planets (their modules, read); opened as a visitor does it, by the name of the star. */
    skies, planetStars, openPlanets, starOf: (text) => source.find(text), async sky(text) { const k = ['earth', 'sun'].includes(text.toLowerCase()) ? 'sun' : await source.find(text); if (k === null) throw new Error(`no star called ${text}`); if (k !== 'sun') await lv.loadStar(k); return openSky(k); }, skyState: () => sky2?.state() ?? null, planetsState: () => planets?.state() ?? null,
    /** COS-V2-25: the parts of the packs with the cubes that lie in depth i alone, or, where there is none, that reach no farther than it ([{ file, start, end }]), for the check of what the page says without them. */
    depthCosts: () => depthBytes(), async rangesOf(i) { const l = await files.ready(); const of = (f) => index.blocks.filter((b) => f(tiersOfCube(b.center, b.half))); const alone = of((t) => t.length === 1 && t[0] === i); return (alone.length ? alone : of((t) => t.at(-1) === i && t.length > 1)).flatMap((b) => { const e = l.files[index.packs[b.pack].file]; const end = b.offset + b.bytes; let at = 0; return (e.parts ?? [e]).flatMap((p) => { const from = at; at += p.bytes; return b.offset < at && end > from ? [{ file: p.file, start: Math.max(0, b.offset - from), end: Math.min(p.bytes, end - from) }] : []; }); }); },
    // ---- COS-V2-20
    lightTime, openLight, filmLight, lightState: () => light?.state() ?? null, names: () => source.names(), find: (text) => source.search(text),
    // ---- COS-V2-21
    /** What each journey would still bring (bytes); Orion in depth as its card starts it. */
    /** COS-V2-22: the graphics card takes the drawing back, for the check of what the page does then. */ loseDevice() { const { backend } = r.stage.renderer; if (backend.device) backend.device.destroy(); else backend.gl.getExtension('WEBGL_lose_context').loseContext(); r.stage.renderer.onDeviceLost({ message: 'taken back on purpose' }); return true; },
    /** COS-V2-24: the names offered under a finger, or null. */ choice: () => fingers?.state ?? null,
    /** COS-V2-24: the stars a press can mean, as the page has them for the view that stands still: { k, x, y, mag, ring, named }. */ aimList: () => picking.aim.all().map((s) => ({ ...s, named: source.hasName(s.k) })),
    /** COS-V2-23: where star k is and how bright, for the measure of how easily it is hit. */ placeOf: (k) => ({ p: placeOfStar(k), absG: lv.stars.absG[k] }),
    menus, orionInDepth, costs: async () => Object.fromEntries(await Promise.all(Object.entries(costOf).map(async ([k, f]) => [k, await f()]))),
    // ---- COS-V2-17
    /** The diagram (hr-mode.js), read; its filmed moments; the flight as a visitor starts it, every frame's time; the picture as numbers. */
    diagram, filmDiagram, openDiagram, hr: () => hr,
    async sortFlight(to = 1, { gated = false } = {}) { const m = await diagram(); if (to === 0 && !m.on) throw new Error('not on the diagram'); Object.assign(motion, { recording: true, gated, frames: [], parts: null }); const t0 = performance.now(); await (to ? openDiagram() : m.go(0)); while (m.flying) await new Promise((res) => { setTimeout(res, 5); }); motion.recording = false; motion.gated = false; return { frames: motion.frames, tookMs: performance.now() - t0, t: m.t, on: m.on }; },
    async pixels() { const was = paused; paused = true; try { r.render(); return await r.post.screen(); } finally { paused = was; dirty = true; } },
    // ---- COS-V2-13
    /** Goes to a star by its name, HIP or Gaia number and opens its panel; answers when the panel is filled. */
    async star(text) { const k = await source.find(text); const gone = k === null ? await source.removedOf(text) : null; if (k === null && !gone) throw new Error(`no star ${text}`); if (gone) await chooseRemoved(gone); else await goToStar(k); for (let i = 0; i < 400 && !state.panel; i += 1) await new Promise((res) => { setTimeout(res, 50); }); return { k, ...state.panel }; },
    panel: () => (panel.model ? { name: panel.model.name, bands: panel.model.bands.map(({ spectrum, ...b }) => ({ ...b, measured: Boolean(spectrum) })), raw: panel.model.raw, sources: panel.model.sources } : null), closePanel: () => panel.close(), showRaw: (on) => panel.showRaw(on),
    sheet: (i) => { if (i === null) sheet.close(); else sheet.open(i); return sheet.openAt; }, opening: () => ({ steps: state.opening, orbit: { ...orbit }, place, link: state.link, fovDeg: lens().fovDeg }),
    /** COS-V2-15: one flight as a visitor starts it, its time multiplied by `speed`; after stopAfter ms it is stopped ('stop') or taken over ('drag'). Answers how it closed, or 'stuck' when it did not in time. */
    async oneFlight(name, { target, speed = 1, stopAfter = null, by = 'stop' } = {}) {
      const f = await flightNamed(name, target); if (name !== 'star' && name !== 'tiers') { const p = f.pose(0); setOrbit(p.up ? figures.orbitOf(p) : orbitFromPose(p, 1)); moved(); } const t0 = performance.now(); let timer = 0; let waited = null;
      if (stopAfter !== null) timer = setTimeout(() => { waited = !player.flying; player.stop({ atOnce: by === 'drag' }); }, stopAfter); const how = await Promise.race([fly({ ...f, ms: f.ms * speed }), new Promise((res) => { setTimeout(() => res('stuck'), 40000); })]);
      while (player.active && performance.now() - t0 < 40000 + f.ms * speed) await new Promise((res) => { setTimeout(res, 20); }); clearTimeout(timer); return { how, open: Boolean(player.active), flying: document.body.classList.contains('cv2-flying'), interruptedWhileWaiting: waited, tookMs: Math.round(performance.now() - t0) };
    },
    /** COS-V2-15: turns the view as a drag does (rad/s) for `ms`, then lets it rest: every frame's time (to the GPU done), its stars, the stars that came or went at once. */
    async turn(ms, { rate = 0.12, rest = 1500 } = {}) {
      Object.assign(motion, { turning: rate, turned: [], parts: null }); await new Promise((res) => { setTimeout(res, ms); }); motion.turning = 0; const atRest = performance.now(); await new Promise((res) => { setTimeout(res, rest); }); const rows = motion.turned; motion.turned = null; return { rows, atRest, moving: moving.state, budget };
    },
    /** The flux of the image here with n stars drawn one by one, everything settled. */
    async lightWith(n) { paused = true; try { r.update('lod', n); const v = await r.hdrLight(); return { flux: v.flux, stars: r.update('lod', n).stars }; } finally { paused = false; dirty = true; } },
    files: () => ({ times: files.times, ranges: files.ranges, moving: moving.state, budget, mbps: state.mbps, openingFlight: state.openingFlight }), setMotion: (n) => { movedAt = performance.now() + n; dirty = true; },
    network: () => { const list = performance.getEntriesByType('resource').filter((e) => /\/data\//.test(e.name)); return { requests: list.length, bodyBytes: list.reduce((s, e) => s + e.encodedBodySize, 0) }; },
  });
  await complete; if (!opens && !player.active && !entry?.on) { record(r.update('lod', budget)); drawOverlay(r); if (!hr?.on) picking.drawRings(); } state.firstFrameMs = performance.now(); shown('complete'); say(`complete at ${state.firstFrameMs.toFixed(0)} ms: ${state.drawn?.stars.toLocaleString('en-US')} stars, ${state.drawn?.blobs} light blobs, missing ${state.drawn?.missing}`);
  state.status = 'ready'; resolveReady(state);
}

/** The storage of the session, or null where the browser refuses it. */
function safeStorage() { try { return sessionStorage; } catch (_) { return null; } }
performance.setResourceTimingBufferSize?.(100_000);
start().catch((e) => {
  entry?.fail(e); state.error = String(e?.stack ?? e); console.error(e); say(`ERROR: ${e?.message ?? e}`); status(null);
  // COS-V2-15: the large message only when there is no sky to look at; else what is missing, in the short one
  if (state.skyDrawn) { state.status = 'ready'; tell(`The stars are missing: ${why(e)}. What you see is the light of the whole sky.`); resolveReady(state); return; } state.status = 'error';
  const box = document.createElement('div'); box.id = 'cv2Error'; box.textContent = `The sky could not be drawn: ${why(e)}`; $('cv2Note').hidden = true; document.body.append(box);
  resolveReady(state);
});
