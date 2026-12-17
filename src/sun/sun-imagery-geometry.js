// LOT 87 (SUN-03): geometry of the displayed SDO image, from ITS OWN HEADER (roadmap decision C), never from the
// geocentric ephemeris. Pure functions, no DOM.
//
// Frames
//   FITS image (header): arcsec = CRVAL + CDELT (pixel - CRPIX), pixel rows going north (CROTA2 = 0: solar north up).
//   Helioviewer frame: the tiles' frame, arcsec normalised to 1 au (Helioviewer rescales every image to the size it
//     would have seen from 1 au: closest-image `scale` = CDELT x DSUN_OBS / 1 au), x west, y DOWN (south), origin at
//     the image reference pixel (refPixelX / refPixelY of the closest-image record). A tile (x, y) at scale s covers
//     [x, x + 1] x [y, y + 1] times 512 s arcsec.
//   Screen: CSS px. Sky mode turns the image by the position angle P (a rotation on screen, the data are not changed).
// The grid uses the SDO position from the header: L0 = CRLN_OBS, B0 = CRLT_OBS, disc radius = RSUN_OBS / CDELT1
// image pixels (RSUN_OBS is asin(RSUN_REF / DSUN_OBS), the Sun seen from SDO), centre where the FITS arcsec are 0.

export const AU_M = 149_597_870_700;
// The solar radius of the SDO headers (RSUN_REF = 696 000 km) seen from 1 au: the disc radius in the Helioviewer frame.
export const HV_NOMINAL_RADIUS_ARCSEC = Math.asin(696_000_000 / AU_M) * (180 / Math.PI) * 3600;

const REQUIRED = Object.freeze(['DATE-OBS', 'CDELT1', 'CDELT2', 'CRPIX1', 'CRPIX2', 'RSUN_OBS', 'DSUN_OBS', 'CRLN_OBS', 'CRLT_OBS']);
const finite = (value) => typeof value === 'number' && Number.isFinite(value);

/**
 * The displayed image's frame from its header and its closest-image record.
 * @param {{scale: number, refPixelX: number, refPixelY: number}} image closest-image data
 * @param {{keywords: object}} header image-header data
 * @returns {{ok: true, centre: {x: number, y: number}, radius: number, grid: {pAngleDeg: number, b0Deg: number, l0Deg: number},
 *   observedAt: string, carringtonRotation: number|null, radiusFromDistanceArcsec: number, rsunObsArcsec: number}
 *   | {ok: false, reason: string}}
 */
export function imageFrameFromHeader(image, header) {
  const k = header?.keywords || {};
  const missing = REQUIRED.filter((key) => key === 'DATE-OBS' ? typeof k[key] !== 'string' : !finite(k[key]));
  if (missing.length) return { ok: false, reason: `header-missing-${missing.join(',')}` };
  if (!finite(image?.scale) || !finite(image?.refPixelX) || !finite(image?.refPixelY)) return { ok: false, reason: 'image-record-incomplete' };
  // Helioviewer delivers SDO with solar north up; a rotated image would need its own rotation convention: refused.
  if (Math.abs(k.CROTA2 || 0) > 0.01) return { ok: false, reason: 'header-rotation-not-zero' };
  const sunPxX = k.CRPIX1 - (k.CRVAL1 || 0) / k.CDELT1;
  const sunPxY = k.CRPIX2 - (k.CRVAL2 || 0) / k.CDELT2;
  const hvPerPx = image.scale;
  const observedMs = Date.parse(/[zZ]$|[+-]\d\d:\d\d$/.test(k['DATE-OBS']) ? k['DATE-OBS'] : `${k['DATE-OBS']}Z`);
  return {
    ok: true,
    centre: { x: (sunPxX - image.refPixelX) * hvPerPx, y: -(sunPxY - image.refPixelY) * hvPerPx },
    radius: (k.RSUN_OBS / k.CDELT1) * hvPerPx,
    grid: { pAngleDeg: 0, b0Deg: k.CRLT_OBS, l0Deg: k.CRLN_OBS },
    observedAt: Number.isFinite(observedMs) ? new Date(observedMs).toISOString() : null,
    carringtonRotation: finite(k.CAR_ROT) ? k.CAR_ROT : null,
    radiusFromDistanceArcsec: finite(k.RSUN_REF) ? Math.asin(k.RSUN_REF / k.DSUN_OBS) * (180 / Math.PI) * 3600 : null,
    rsunObsArcsec: k.RSUN_OBS,
  };
}

/**
 * LOT 93: the closest-image record of a frame known only by its header (the time-lapse route gives no record):
 * Helioviewer's scale is CDELT x DSUN_OBS / 1 au and its reference pixel is CRPIX (equal to the records of LOT 87).
 */
export function imageRecordFromHeader(id, header) {
  const k = header?.keywords || {};
  return { id: String(id), scale: (k.CDELT1 * k.DSUN_OBS) / AU_M, refPixelX: k.CRPIX1, refPixelY: k.CRPIX2, width: k.NAXIS1 || 4096, height: k.NAXIS2 || 4096 };
}

/**
 * LOT 98 (SUN-07): the frame of a SOHO/LASCO C2 image, from ITS OWN HEADER (keywords kept by the proxy for C2: DATE_OBS,
 * TIME_OBS, NAXIS, CDELT, CRPIX, HV_ROCC_INNER / HV_ROCC_OUTER). Measured on image 194762182 (2026-12-11 12:00 UTC):
 *   - Helioviewer delivers C2 turned to solar north up (the detector square appears tilted by 180 - CROTA = 6.7 deg);
 *   - its tiles (and the whole-field frame) are centred on the middle of the 1024 px raster, not on the Sun;
 *   - the Sun is at CRPIX (FITS rows going north): its black occulter mask is centred there (within 0.3 px).
 * Its header has no SOHO distance: the arcsec are those of SOHO (about 1 % closer to the Sun than 1 au), not normalised to
 * 1 au like SDO. The solar radius is Helioviewer's (rsun of closest-image: 959.6", the nominal radius at 1 au).
 * @param {{keywords: object}} header image-header data of a C2 image
 * @returns {{ok: true, scale: number, centre: {x: number, y: number}, radius: number, field: {minX: number, maxX: number, minY: number, maxY: number},
 *   occulterRadii: number|null, outerRadii: number|null, observedAt: string} | {ok: false, reason: string}}
 */
export function coronaFrameFromHeader(header) {
  const k = header?.keywords || {};
  const missing = ['DATE_OBS', 'TIME_OBS', 'NAXIS1', 'NAXIS2', 'CDELT1', 'CDELT2', 'CRPIX1', 'CRPIX2']
    .filter((key) => (key === 'DATE_OBS' || key === 'TIME_OBS' ? typeof k[key] !== 'string' : !finite(k[key])));
  if (missing.length) return { ok: false, reason: `header-missing-${missing.join(',')}` };
  if (Math.abs(k.CDELT1 - k.CDELT2) > 1e-6 || !(k.CDELT1 > 0)) return { ok: false, reason: 'header-pixels-not-square' };
  const date = /^(\d{4})[/-](\d{2})[/-](\d{2})$/.exec(k.DATE_OBS.trim());
  const observedMs = date ? Date.parse(`${date[1]}-${date[2]}-${date[3]}T${k.TIME_OBS.trim()}Z`) : NaN;
  if (!Number.isFinite(observedMs)) return { ok: false, reason: 'header-date-unreadable' };
  const s = k.CDELT1; const w = k.NAXIS1; const h = k.NAXIS2;
  return {
    ok: true,
    scale: s,
    centre: { x: (k.CRPIX1 - w / 2) * s, y: (h / 2 - k.CRPIX2) * s }, // the Sun, in the frame of the tiles (raster centre at 0, y down)
    radius: HV_NOMINAL_RADIUS_ARCSEC,
    field: { minX: -(w / 2) * s, maxX: (w / 2) * s, minY: -(h / 2) * s, maxY: (h / 2) * s },
    occulterRadii: finite(k.HV_ROCC_INNER) ? k.HV_ROCC_INNER : null,
    outerRadii: finite(k.HV_ROCC_OUTER) ? k.HV_ROCC_OUTER : null,
    observedAt: new Date(observedMs).toISOString(),
  };
}

/**
 * LOT 98: the zoom of the Fit frame when the extended corona is on: `solarRadii` from the disc centre to the nearest side
 * of the free area (the zoom of the disc fit is 1; never more than 1).
 * @param {{cx: number, cy: number, radius: number, area: {x: number, y: number, w: number, h: number}, top?: number}} layout discLayout()
 */
export function coronaFitZoom(layout, solarRadii = 6) {
  const { cx, cy, radius, area } = layout;
  const room = Math.min(cx - area.x, area.x + area.w - cx, cy - (layout.top ?? area.y), area.y + area.h - cy);
  return Math.max(0.05, Math.min(1, room / (solarRadii * radius)));
}

/**
 * LOT 107: the Fit frame when a C2 image is drawn: moderate, not the whole C2 field. The disc has a diameter of
 * `diameterShare` (40 %) of the short side of the free area (below the header, left of / above the panel, above the footer).
 * The two wishes of the request meet only along the long side: a disc of 40 % of the short side leaves at most 2.5 R☉ to
 * the short side (the disc in its middle), so ~3 R☉ and more of corona are seen along the long side (3.4-4.5 R☉ on
 * 1920x1080, 1366x768 and 390x844), about 2.3-2.7 R☉ along the short one (the C2 occulter, 2.3 R☉, stays in view).
 * Never closer than the disc fit (1), never wider than coronaFitZoom (the whole field, reachable by zooming out).
 * @param {{cx: number, cy: number, radius: number, area: {x: number, y: number, w: number, h: number}, top?: number}} layout discLayout()
 */
export function coronaModerateZoom(layout, { diameterShare = 0.4 } = {}) {
  const { radius, area } = layout;
  const shortSide = Math.min(area.w, area.y + area.h - (layout.top ?? area.y));
  return Math.max(coronaFitZoom(layout), Math.min(1, (diameterShare * shortSide) / 2 / radius));
}

// LOT 100b: 0.04 solar radii (LOT 88) left the straight sides of the field visible where the corona is bright at the edge
// (Fit, scales 2.4 and 4.8"/px, page and flight final frame alike): the band is wider, still only along the sides.
export const FIELD_FADE_SOLAR_RADII = 0.15;

/**
 * The square of the detector in the Helioviewer frame (its sides about 1.26 solar radii from the disc centre for SDO):
 * nothing was observed beyond it. The page softens only a narrow band inside its sides (display only, said in the
 * panel); the corners and everything inside the band are shown as delivered (LOT 88: no circular limit).
 * @param {{scale: number, refPixelX: number, refPixelY: number, width?: number, height?: number}} image
 * @param {{radius: number}} frame
 * @returns {{minX: number, maxX: number, minY: number, maxY: number, band: number}} arcsec, x west, y down
 */
export function fieldEdge(image, frame) {
  const w = image.width || 4096; const h = image.height || 4096;
  return {
    minX: -image.refPixelX * image.scale, maxX: (w - image.refPixelX) * image.scale,
    minY: -(h - image.refPixelY) * image.scale, maxY: image.refPixelY * image.scale,
    band: frame.radius * FIELD_FADE_SOLAR_RADII,
  };
}

/**
 * Where the disc goes when it fits the free area (LOT 85 layout): left of the panel on a wide screen, above it on a
 * narrow one, below the header, above the provenance footer; room for the labels above and below the disc.
 */
export function discLayout(width, height, { panelRect = null, headerRect = null, footerRect = null } = {}) {
  let area = { x: 0, y: 0, w: width, h: footerRect && footerRect.top > 0 ? Math.min(height, footerRect.top) : height };
  if (panelRect && panelRect.width > 0) {
    // A panel as wide as the page is below the disc, wherever its top is (LOT 98: a taller footer once put it "beside").
    if (panelRect.top > height * 0.45 || (panelRect.width >= width * 0.9 && panelRect.top > (headerRect?.bottom || 0) + 120)) area = { x: 0, y: 0, w: width, h: Math.min(area.h, panelRect.top) };
    else area = { x: 0, y: 0, w: Math.max(width * 0.45, panelRect.left), h: area.h };
  }
  const top = (headerRect?.bottom || 0) + 6;
  const radius = Math.max(40, Math.min(area.w * 0.36, (area.h - top - 8) / 2.75));
  const cx = area.x + area.w / 2;
  const cy = top + radius * 1.48 + Math.max(0, (area.h - top - 8 - radius * 2.75) / 2);
  return { cx, cy, radius, area, top };
}

/**
 * Screen transform of the Helioviewer frame. The view keeps its centre (a Helioviewer point) on the anchor (the fitted
 * disc centre) and its zoom (1 = the disc fits) when the instrument changes; sky mode turns the frame by P on screen
 * (counter-clockwise for P > 0, the solar north pole towards the east).
 * @param {{anchor: {x: number, y: number}, fitRadiusPx: number, zoom: number, centre: {x: number, y: number}, pAngleDeg: number}} v
 */
export function viewTransform({ anchor, fitRadiusPx, zoom = 1, centre = { x: 0, y: 0 }, pAngleDeg = 0 }) {
  const k = (fitRadiusPx / HV_NOMINAL_RADIUS_ARCSEC) * zoom; // CSS px per arcsec
  const theta = -pAngleDeg * Math.PI / 180; // canvas y is down: a visual counter-clockwise turn is a negative angle
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const toScreen = (hx, hy) => {
    const dx = hx - centre.x; const dy = hy - centre.y;
    return { x: anchor.x + (dx * cos - dy * sin) * k, y: anchor.y + (dx * sin + dy * cos) * k };
  };
  const toFrame = (sx, sy) => {
    const X = (sx - anchor.x) / k; const Y = (sy - anchor.y) / k;
    return { x: centre.x + X * cos + Y * sin, y: centre.y - X * sin + Y * cos };
  };
  return Object.freeze({
    pxPerArcsec: k, theta, toScreen, toFrame,
    /** Bounding rectangle, in the Helioviewer frame, of a screen rectangle. */
    frameRect(x0, y0, x1, y1) {
      const corners = [toFrame(x0, y0), toFrame(x1, y0), toFrame(x0, y1), toFrame(x1, y1)];
      return {
        minX: Math.min(...corners.map((c) => c.x)), maxX: Math.max(...corners.map((c) => c.x)),
        minY: Math.min(...corners.map((c) => c.y)), maxY: Math.max(...corners.map((c) => c.y)),
      };
    },
  });
}

/**
 * Sky directions in the image's own frame (solar north up, x west, y up; unit vectors): celestial north is P away from
 * solar north, whatever the orientation on screen (the view turns image and directions together).
 */
export function skyDirections(pAngleDeg) {
  const p = pAngleDeg * Math.PI / 180;
  return { north: { x: Math.sin(p), y: Math.cos(p) }, east: { x: -Math.cos(p), y: Math.sin(p) }, west: { x: Math.cos(p), y: -Math.sin(p) } };
}

/**
 * Edge of the disc measured in an image (LOT 87 check of the grid limb): along `rays` rays from the expected centre,
 * the radius of the steepest brightness drop within [0.85, 1.15] x the expected radius. Returns the median deviation
 * from the expected radius, in pixels of the measured image, and `profileEdgePx`: the steepest drop of the azimuthal
 * median profile (robust where bright structures inside an EUV disc beat the limb on single rays). `luminance(x, y)`
 * reads the image.
 */
export function measureLimb(luminance, { cx, cy, radius, rays = 180, inner = 0.85, outer = 1.15 }) {
  const deviations = [];
  // The azimuthal median profile: robust where bright features inside the disc (EUV active regions)
  // give single rays a steeper drop than the limb itself.
  const steps = [];
  for (let r = radius * inner; r <= radius * outer; r += 0.5) steps.push({ r, values: [] });
  for (let i = 0; i < rays; i += 1) {
    const a = (2 * Math.PI * i) / rays;
    let best = null;
    let previous = null;
    for (let k = 0; k < steps.length; k += 1) {
      const r = steps[k].r;
      const value = luminance(cx + r * Math.cos(a), cy + r * Math.sin(a));
      if (value !== null && value !== undefined) steps[k].values.push(value);
      if (value === null || value === undefined) { previous = null; continue; }
      if (previous !== null) {
        const drop = previous.value - value;
        if (!best || drop > best.drop) best = { drop, r: r - 0.25 };
      }
      previous = { value };
    }
    if (best && best.drop > 0) deviations.push(best.r - radius);
  }
  if (!deviations.length) return null;
  const sorted = [...deviations].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const q1 = sorted[Math.floor(sorted.length / 4)];
  const q3 = sorted[Math.floor((3 * sorted.length) / 4)];
  const profile = steps.map(({ r, values }) => {
    const v = [...values].sort((x, y) => x - y);
    return { r, value: v.length ? v[Math.floor(v.length / 2)] : null };
  });
  let edge = null;
  for (let k = 1; k < profile.length; k += 1) {
    if (profile[k].value === null || profile[k - 1].value === null) continue;
    const drop = profile[k - 1].value - profile[k].value;
    if (!edge || drop > edge.drop) edge = { drop, r: profile[k].r - 0.25 };
  }
  return { medianPx: median, q1Px: q1, q3Px: q3, rays: deviations.length, profileEdgePx: edge && edge.drop > 0 ? edge.r - radius : null };
}
