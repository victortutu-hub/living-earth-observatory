// LOT 99: the drawing of the SDO image on the stage of Living Sun, moved unchanged out of sun-app.js (LOT 87, 93) so that
// the flight towards the Sun (src/gateway/sun-flight.js) ends on the same pixels as the page: the same transform (Fit:
// discLayout + viewTransform, sky mode turned by P), the same tiles, the same softened detector edge, the same labels.
// Pure 2D canvas, no DOM beyond the canvas it is given, no network.
import { heliographicGrid, projectHeliographic } from './solar-disc-geometry.js';
import { SUN_TILE_PX } from './helioviewer-client.js';
import { discLayout, fieldEdge, skyDirections, viewTransform } from './sun-imagery-geometry.js';

export function prepareCanvas(canvas) {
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

// LOT 107: the direction labels (Solar N, Celestial N, E, W) are kept inside the free area of the stage: below the title card,
// left of (or above) the panel, above the footer, off the edges. A label stays on its own direction from the disc centre;
// beyond the visible area it stops at its edge and a chevron says the direction goes on.
const LABEL_HALF_HEIGHT = 8;
const LABEL_ARROW_ROOM = 12;

/** The free area of the stage for the labels (CSS px): the discLayout area below its top, `margin` px off its sides. */
export function freeArea(layout, width, height, margin = 8) {
  const { area } = layout;
  return {
    x0: Math.max(0, area.x) + margin, y0: Math.max(margin, layout.top ?? area.y),
    x1: Math.min(width, area.x + area.w) - margin, y1: Math.min(height, area.y + area.h) - margin,
  };
}

/**
 * Where a direction label goes: on the ray from `from` (disc centre) through `at` (its place off the limb), its box (text width
 * + 8, 16 px high) inside `free`; drawn at `at` when it fits, else at the last point of the ray inside the area (clamped,
 * room for the chevron when `arrow`). The point of the ray stays inside its box: near a side the box slides along that side
 * instead of leaving the area. Moved inwards along its ray off the boxes in `taken`. Null when no point of the ray is in the area.
 */
export function placeDirectionLabel(ctx, { text, at, from, free, taken = [], arrow = true }) {
  const want = Math.hypot(at.x - from.x, at.y - from.y);
  if (!(want > 0)) return null;
  const ux = (at.x - from.x) / want; const uy = (at.y - from.y) / want;
  const textWidth = ctx.measureText(text).width;
  const h = LABEL_HALF_HEIGHT;
  const span = (hw, hh) => { // the distances along the ray at which a box (half sizes hw, hh) centred on it lies inside the area
    let lo = 0; let hi = Infinity;
    for (const [p, u, a, b] of [[from.x, ux, free.x0 + hw, free.x1 - hw], [from.y, uy, free.y0 + hh, free.y1 - hh]]) {
      if (a > b) return null;
      if (Math.abs(u) < 1e-9) { if (p < a || p > b) return null; continue; }
      const s1 = (a - p) / u; const s2 = (b - p) / u;
      lo = Math.max(lo, Math.min(s1, s2)); hi = Math.min(hi, Math.max(s1, s2));
    }
    return lo <= hi ? [lo, hi] : null;
  };
  const rangeFor = (w) => span(w / 2, h) ?? span(0, 0); // centred if it can be, else the point inside and the box slid
  let w = textWidth + 8;
  if (w > free.x1 - free.x0 || 2 * h > free.y1 - free.y0) return null;
  let range = rangeFor(w);
  if (!range) return null;
  let s = want;
  let clamped = false;
  if (s > range[1]) {
    clamped = arrow;
    if (arrow && w + LABEL_ARROW_ROOM <= free.x1 - free.x0) { w += LABEL_ARROW_ROOM; range = rangeFor(w); }
  }
  s = Math.min(Math.max(s, range[0]), range[1]);
  const box = (d) => {
    const px = from.x + ux * d; const py = from.y + uy * d;
    const x0 = Math.min(Math.max(px - w / 2, free.x0), free.x1 - w);
    const y0 = Math.min(Math.max(py - h, free.y0), free.y1 - 2 * h);
    return { x: x0 + w / 2, y: y0 + h, x0, x1: x0 + w, y0, y1: y0 + 2 * h, ray: { x: px, y: py } };
  };
  const hits = (b) => taken.some((q) => b.x0 < q.x1 && b.x1 > q.x0 && b.y0 < q.y1 && b.y1 > q.y0);
  let b = box(s);
  while (hits(b) && s - 2 >= range[0]) { s -= 2; b = box(s); }
  return { text, ...b, ux, uy, clamped, textX: clamped ? b.x - LABEL_ARROW_ROOM / 2 : b.x, arrowX: b.x1 - LABEL_ARROW_ROOM / 2 - 2 };
}

/** The view of an image: where its frame lands on the canvas (also used before anything is drawn, to ask for its tiles). */
export function imageryTransform(canvas, { view, layoutOptions, pAngleDeg, rotateP }) {
  const layout = discLayout(canvas.clientWidth, canvas.clientHeight, layoutOptions);
  const t = viewTransform({ anchor: { x: layout.cx, y: layout.cy }, fitRadiusPx: layout.radius, zoom: view.zoom, centre: view.centre, pAngleDeg: rotateP ? pAngleDeg ?? 0 : 0 });
  return { layout, t };
}

// LOT 87: the SDO image (tiles), the grid from its header, the direction labels.
// pAngleDeg: P of the image (the labels, in both orientations); rotateP: whether the view is turned by it (sky).
// LOT 93: picture: a whole frame of the time-lapse instead of the tiles, over the same field (fieldEdge).
// LOT 98: corona: a SOHO/LASCO C2 image under the SDO one ({ frame: coronaFrameFromHeader(), tiles: [{x, y, scale, bitmap}]
// or picture: a whole frame }), placed with its own header: its Sun (CRPIX) on the Sun of the SDO header, at its own
// scale. Nothing is drawn between the edge of the SDO field and the C2 occulter: that gap stays dark and is marked.
// LOT 101: labels = false: the image alone (no direction labels, no C2 marks), for the flight's approach texture.
export function drawImagery(canvas, { view, layoutOptions, frame, tiles, picture = null, image, showGrid, pAngleDeg, rotateP, labelBoxes = [], corona = null, labels = true }) {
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
  const sun = frame?.ok ? frame.centre : { x: 0, y: 0 };
  if (corona?.frame?.ok) { // under everything of SDO
    const cf = corona.frame;
    const dx = sun.x - cf.centre.x; const dy = sun.y - cf.centre.y;
    if (corona.picture) ctx.drawImage(corona.picture, cf.field.minX + dx, cf.field.minY + dy, cf.field.maxX - cf.field.minX, cf.field.maxY - cf.field.minY);
    for (const tile of corona.picture ? [] : corona.tiles || []) {
      if (!tile.bitmap) continue;
      const span = SUN_TILE_PX * tile.scale;
      ctx.drawImage(tile.bitmap, tile.x * span + dx, tile.y * span + dy, span + tile.scale * 0.5, span + tile.scale * 0.5);
    }
  }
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

  if (!labels) return t;
  // Directions: solar north from the image (up in the image), celestial north turned by -P from it.
  const along = (ux, uyUp, r) => unitToScreen({ x: ux * r, y: uyUp * r });
  ctx.font = '12px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // At least `px` CSS pixels outside the limb: on a small disc (the C2 fit) the labels do not pile up on each other;
  // on a disc of ~120 px or more the radii are the same as before.
  const out = (radii, px) => Math.max(radii, 1 + px / Math.max(1e-6, R * k));
  // LOT 107: every label of the stage (directions and C2 marks) inside the free area, none over another.
  const free = freeArea(layout, width, height);
  const placedAll = [];
  const label = (text, at, colour, arrow = false) => {
    const placed = placeDirectionLabel(ctx, { text, at, from: limbCentre, free, taken: placedAll, arrow });
    if (!placed) return null;
    ctx.fillStyle = 'rgba(3, 6, 13, 0.8)'; // readable on the bright photosphere (contrast >= 4.5)
    ctx.fillRect(placed.x0, placed.y0, placed.x1 - placed.x0, placed.y1 - placed.y0);
    labelBoxes.push({ x0: placed.x0, y0: placed.y0, x1: placed.x1, y1: placed.y1 });
    placedAll.push(placed);
    ctx.fillStyle = colour;
    ctx.fillText(text, placed.textX, placed.y);
    if (placed.clamped) { // the direction goes on beyond the visible area: a small chevron pointing along it
      const { ux, uy } = placed; const px = -uy; const py = ux;
      const tipX = placed.arrowX + ux * 3.5; const tipY = placed.y + uy * 3.5;
      ctx.strokeStyle = colour;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(tipX - ux * 4 + px * 3.5, tipY - uy * 4 + py * 3.5);
      ctx.lineTo(tipX, tipY);
      ctx.lineTo(tipX - ux * 4 - px * 3.5, tipY - uy * 4 - py * 3.5);
      ctx.stroke();
    }
    return placed;
  };
  const directions = [];
  const direction = (text, at, colour) => { const placed = label(text, at, colour, true); if (placed) directions.push(placed); };
  // The outer label first: when both north labels meet at the edge, Solar N gives way inwards (the order of the Fit is kept).
  const sky = Number.isFinite(pAngleDeg) ? skyDirections(pAngleDeg) : null;
  if (sky) direction('Celestial N', along(sky.north.x, sky.north.y, out(1.3, 34)), 'rgba(207, 233, 245, 0.9)');
  direction('Solar N', along(0, 1, out(1.12, 14)), '#67e8f9');
  if (sky) {
    direction('E', along(sky.east.x, sky.east.y, out(1.1, 12)), 'rgba(207, 233, 245, 0.9)');
    direction('W', along(sky.west.x, sky.west.y, out(1.1, 12)), 'rgba(207, 233, 245, 0.9)');
  }
  canvas.dataset.labels = JSON.stringify(directions.map((d) => ({ text: d.text, x0: +d.x0.toFixed(1), y0: +d.y0.toFixed(1), x1: +d.x1.toFixed(1), y1: +d.y1.toFixed(1), clamped: d.clamped })));
  delete canvas.dataset.coronaOcculterR;
  if (corona?.frame?.ok && corona.frame.occulterRadii) {
    // The C2 occulter (HV_ROCC_INNER of its header, in solar radii), dashed; the band between it and the edge of the SDO field
    // is the real gap of the two instruments: nothing observed there is shown, nothing is filled in.
    const occ = corona.frame.occulterRadii;
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
    ctx.beginPath(); ctx.arc(limbCentre.x, limbCentre.y, occ * corona.frame.radius * k, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    canvas.dataset.coronaOcculterR = (occ * corona.frame.radius * k).toFixed(2);
    const edge = fieldEdge(image, frame);
    const fieldRadii = Math.min(edge.maxX - c.x, c.x - edge.minX, edge.maxY - c.y, c.y - edge.minY) / R; // SDO field, along its axes
    label('middle corona · not covered by SDO or C2', along(0, -1, (fieldRadii + occ) / 2), 'rgba(207, 233, 245, 0.9)');
    label(`C2 occulter · ${occ.toFixed(1)} R☉`, along(0, -1, occ + 0.24), 'rgba(253, 230, 138, 0.95)');
  }
  return t;
}
