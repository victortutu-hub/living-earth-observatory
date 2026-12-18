// INS-03: how an observed image goes onto a shell of "Inside the Sun" without saying more than it shows. Pure, no DOM.
//
// An SDO or SOHO image is the disc as seen from the Earth side (the plane of the sky), not a map of the sphere. So:
//   - shells 5 and 6 (HMI continuum, AIA 304): the disc is laid on the hemisphere that faces the observer by the inverse
//     orthographic projection; the far hemisphere stays empty ("far side · not observed");
//   - shells 7 and 8 (AIA 171, AIA 193): the same for the disc; what lies beyond the limb (up to the edge of the image,
//     about 1.3 R) is a flat ring that faces the camera (the plane of the sky);
//   - shell 9 (LASCO C2): only a flat ring facing the camera, its occulter empty, never wrapped on a sphere.
// The geometry of each image comes from ITS OWN header (src/sun/sun-imagery-geometry.js: imageFrameFromHeader,
// coronaFrameFromHeader): disc centre, radius, the observer's B0 / L0. Helioviewer delivers the images solar north up;
// the shells are turned by the page's P exactly as the page turns its disc.
//
// Frames
//   disc: (u, v) in solar radii from the disc centre, u west (right), v north (up), the image turned by P (P > 0: the
//         solar north pole turned towards the east, counter-clockwise, as on the page in sky mode);
//   observer frame of a shell: x west, y solar north, z towards the observer (the Earth side);
//   heliographic: latitude, longitude (Carrington when L0 is CRLN_OBS) of a point of the sphere.

const RAD = Math.PI / 180;

/** Which instrument dresses each observed shell, and how (the shells of sun-interior-model.js, ids 5-9). */
export const OBSERVED_SHELLS = Object.freeze({
  5: Object.freeze({ key: 'hmiContinuum', mode: 'sphere' }),
  6: Object.freeze({ key: 'aia304', mode: 'sphere' }),
  7: Object.freeze({ key: 'aia171', mode: 'sphere+ring' }),
  8: Object.freeze({ key: 'aia193', mode: 'sphere+ring' }),
  9: Object.freeze({ key: 'lascoC2', mode: 'ring' }),
});
/** The label of each way of showing an image (after the OBSERVED tag). */
export const OBSERVED_MODE_LABEL = Object.freeze({
  sphere: 'Earth view, projected on the sphere',
  'sphere+ring': 'on-disc projected, off-limb in the plane of the sky',
  ring: 'plane of the sky',
});
export const FAR_SIDE_NOTE = 'far side · not observed';

/** (x, y) turned counter-clockwise by deg. */
export function turn(x, y, deg) {
  const a = deg * RAD; const c = Math.cos(a); const s = Math.sin(a);
  return { x: x * c - y * s, y: x * s + y * c };
}

/**
 * Inverse orthographic projection: a point of the disc (solar radii) to the sphere. null outside the disc.
 * @param {number} u west, solar radii @param {number} v north, solar radii
 * @param {{ b0Deg?: number, l0Deg?: number, pDeg?: number }} view B0 / L0 of the observer, P of the image
 * @returns {{ x: number, y: number, z: number, latDeg: number, lonDeg: number } | null}
 */
export function discToSphere(u, v, { b0Deg = 0, l0Deg = 0, pDeg = 0 } = {}) {
  const { x, y } = turn(u, v, -pDeg);
  const rr = x * x + y * y;
  if (rr > 1 + 1e-12) return null;
  const z = Math.sqrt(Math.max(0, 1 - rr));
  const b = b0Deg * RAD;
  const latDeg = Math.asin(Math.max(-1, Math.min(1, y * Math.cos(b) + z * Math.sin(b)))) / RAD;
  let lonDeg = l0Deg + Math.atan2(x, z * Math.cos(b) - y * Math.sin(b)) / RAD;
  lonDeg = ((lonDeg % 360) + 360) % 360;
  return { x, y, z, latDeg, lonDeg };
}

/**
 * Orthographic projection: a point of the sphere (heliographic) to the disc. visible: on the observer's side.
 * @returns {{ u: number, v: number, z: number, visible: boolean }}
 */
export function sphereToDisc(latDeg, lonDeg, { b0Deg = 0, l0Deg = 0, pDeg = 0 } = {}) {
  const lat = latDeg * RAD; const dl = (lonDeg - l0Deg) * RAD; const b = b0Deg * RAD;
  const x = Math.cos(lat) * Math.sin(dl);
  const y = Math.sin(lat) * Math.cos(b) - Math.cos(lat) * Math.cos(dl) * Math.sin(b);
  const z = Math.sin(lat) * Math.sin(b) + Math.cos(lat) * Math.cos(dl) * Math.cos(b);
  const { x: u, y: v } = turn(x, y, pDeg);
  return { u, v, z, visible: z >= 0 };
}

/**
 * Where the Sun is in a picture made of the 2 x 2 tiles around the reference pixel (tiles x, y in {-1, 0}, each 512 px at
 * `scale` arcsec / px, Helioviewer frame: x west, y down), cropped to `size` px around the picture's middle.
 * @param {{ centre: {x: number, y: number}, radius: number }} frame imageFrameFromHeader / coronaFrameFromHeader (arcsec)
 * @returns {{ size: number, cx: number, cy: number, r: number, scale: number, crop: number }} px of the picture (y down)
 */
export function tilePictureGeometry(frame, scale, size = 1024, tilePx = 512) {
  const crop = (2 * tilePx - size) / 2;
  return { size, scale, crop, cx: frame.centre.x / scale + tilePx - crop, cy: frame.centre.y / scale + tilePx - crop, r: frame.radius / scale };
}

/** Texture coordinates (0..1, v up) of a point of the disc (solar radii, u west, v north) in a picture. */
export function discUv(u, v, geo) {
  return [(geo.cx + u * geo.r) / geo.size, 1 - (geo.cy - v * geo.r) / geo.size];
}

/** The tile scale (arcsec / px) and picture size of the observed images: 1024 px on a desktop, 512 px on a phone. */
export function observedResolution({ compact }) {
  // 2.4"/px: 4 tiles = 1024 px, +-1229" (about 1.28 R): the edge of the image for shells 7 and 8.
  // 4.8"/px: the same field in the middle 512 px of its 4 tiles.
  return compact ? { scale: 4.8, size: 512 } : { scale: 2.4, size: 1024 };
}

/** Age of a C2 image that is too far from the scene time to be drawn (the page's rule: 3 h). */
export const coronaTooFar = (observedAt, sceneMs, maxOffsetMs) => !(Math.abs(Date.parse(observedAt) - sceneMs) <= maxOffsetMs);
