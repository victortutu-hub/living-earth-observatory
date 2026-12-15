// LOT 98 (SUN-07), follow-up: the hard edge of the SOHO/LASCO C2 field, softened over a narrow band, from the image itself.
// The field of a C2 image as Helioviewer delivers it is not one shape: the square of the detector turned by its roll
// (~6.7 deg), cut by the edges of the raster, and at the corners by Helioviewer's own round mask (about 7.7 solar radii,
// not given by the header). None of it is guessed here: along each direction from the raster centre, the outermost run of
// data is found in the pixels, and only the last band inside it fades out (as the SDO field does since LOT 88). Nothing
// is added, nothing beyond the field is drawn, the occulter and everything inside the band stay as delivered.
// Pure functions on RGBA bytes (tested), and one browser helper that applies them to a decoded picture.
import { HV_NOMINAL_RADIUS_ARCSEC } from './sun-imagery-geometry.js';
import { SUN_CORONA } from './helioviewer-client.js';

export const CORONA_EDGE_FADE_SOLAR_RADII = 0.15; // ~12 px of a 1024 px C2 picture
const ANGLES = 4096;

/** The fade band, in pixels of a C2 picture `width` px wide (the whole field: 1024 px at 11.9"/px). */
export const coronaEdgeBandPx = (width) => CORONA_EDGE_FADE_SOLAR_RADII * HV_NOMINAL_RADIUS_ARCSEC / (SUN_CORONA.tileScale * 1024 / width);

/**
 * Where the data end, along `angles` directions from the raster centre: the radius (px) just past the last pixel brighter
 * than `threshold` (r+g+b; above the noise of a JPEG black) before `run` dark pixels in a row or the edge of the raster. The march starts at `start` of the
 * half side, beyond the occulter (2.4 solar radii, ~0.38 of the half side) and inside the field (>= 6.3 solar radii, ~0.99).
 * @param {Uint8ClampedArray|Uint8Array} rgba
 */
export function coronaFieldEdge(rgba, width, height, { start = 0.5, threshold = 18, run = Math.max(4, Math.round(width / 85)), angles = ANGLES, median = 9 } = {}) {
  const cx = width / 2; const cy = height / 2;
  const r0 = start * Math.min(width, height) / 2;
  const edge = new Float32Array(angles);
  for (let i = 0; i < angles; i += 1) {
    const a = (i / angles) * Math.PI * 2;
    const c = Math.cos(a); const s = Math.sin(a);
    let last = r0; let dark = 0;
    for (let r = r0; ; r += 1) {
      const x = Math.floor(cx + r * c); const y = Math.floor(cy + r * s);
      if (x < 0 || y < 0 || x >= width || y >= height) break;
      const p = (y * width + x) * 4;
      if (rgba[p] + rgba[p + 1] + rgba[p + 2] > threshold) { last = r + 1; dark = 0; } else if ((dark += 1) >= run) break;
    }
    edge[i] = last;
  }
  // A running median over a few directions (~1 px of arc at the edge per direction): the 8 px blocks of a JPEG picture
  // leave a ragged last pixel along a straight side; the sides and corners of the field stay where they are.
  if (median > 1) {
    const half = Math.floor(median / 2);
    const out = new Float32Array(angles);
    const win = new Float32Array(2 * half + 1);
    for (let i = 0; i < angles; i += 1) {
      for (let j = -half; j <= half; j += 1) win[j + half] = edge[(i + j + angles) % angles];
      win.sort();
      out[i] = win[half];
    }
    return out;
  }
  return edge;
}

/**
 * Fades the alpha of the last `bandPx` inside the field edge (smoothstep, 1 inside, 0 at the edge) and clears what lies
 * beyond it (the black outside the field). Returns the edge and its range, in px.
 * @param {Uint8ClampedArray|Uint8Array} rgba changed in place
 */
export function featherCoronaField(rgba, width, height, bandPx, options = {}) {
  const edge = coronaFieldEdge(rgba, width, height, options);
  const n = edge.length;
  let min = Infinity; let max = 0;
  for (const e of edge) { if (e < min) min = e; if (e > max) max = e; }
  const inner = Math.max(0, min - bandPx - 1);
  const cx = width / 2; const cy = height / 2;
  for (let y = 0; y < height; y += 1) {
    const dy = y + 0.5 - cy;
    for (let x = 0; x < width; x += 1) {
      const dx = x + 0.5 - cx;
      const r2 = dx * dx + dy * dy;
      if (r2 < inner * inner) continue;
      const r = Math.sqrt(r2);
      let u = Math.atan2(dy, dx) / (Math.PI * 2);
      if (u < 0) u += 1;
      const f = u * n; const i0 = Math.floor(f) % n; const i1 = (i0 + 1) % n; const w = f - Math.floor(f);
      const d = edge[i0] * (1 - w) + edge[i1] * w - r;
      if (d >= bandPx) continue;
      const p = (y * width + x) * 4 + 3;
      if (d <= 0) { rgba[p] = 0; continue; }
      const t = d / bandPx;
      rgba[p] = Math.round(rgba[p] * t * t * (3 - 2 * t));
    }
  }
  return { edge, min, max };
}

/**
 * Browser: the C2 picture with its field edge softened, as a new ImageBitmap (the parts are not closed here).
 * parts: [{ bitmap, x, y }] drawn at (x, y) on a `width` x `height` raster (the 4 tiles of a still, or one whole frame).
 */
export async function featheredCoronaPicture(parts, width, height) {
  const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(width, height) : Object.assign(document.createElement('canvas'), { width, height });
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    for (const { bitmap, x, y } of parts) ctx.drawImage(bitmap, x, y);
    const pixels = ctx.getImageData(0, 0, width, height);
    featherCoronaField(pixels.data, width, height, coronaEdgeBandPx(width));
    ctx.putImageData(pixels, 0, 0);
    return await createImageBitmap(canvas);
  } finally {
    canvas.width = 0; canvas.height = 0; // the 4 MB of the raster are released at once
  }
}
