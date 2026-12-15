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

/** The view of an image: where its frame lands on the canvas (also used before anything is drawn, to ask for its tiles). */
export function imageryTransform(canvas, { view, layoutOptions, pAngleDeg, rotateP }) {
  const layout = discLayout(canvas.clientWidth, canvas.clientHeight, layoutOptions);
  const t = viewTransform({ anchor: { x: layout.cx, y: layout.cy }, fitRadiusPx: layout.radius, zoom: view.zoom, centre: view.centre, pAngleDeg: rotateP ? pAngleDeg ?? 0 : 0 });
  return { layout, t };
}

// LOT 87: the SDO image (tiles), the grid from its header, the direction labels.
// pAngleDeg: P of the image (the labels, in both orientations); rotateP: whether the view is turned by it (sky).
// LOT 93: picture: a whole frame of the time-lapse instead of the tiles, over the same field (fieldEdge).
export function drawImagery(canvas, { view, layoutOptions, frame, tiles, picture = null, image, showGrid, pAngleDeg, rotateP, labelBoxes = [] }) {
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
