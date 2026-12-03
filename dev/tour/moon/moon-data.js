// LOT 67: the local Moon data (dev/tour/assets/moon) and the height drawn anywhere: pure, no three.js.
import { decodeRelief } from './relief-codec.js';
import { DEG, lerp } from './vec.js';
import { FEATHER_KM } from './moon-shaders.js';

export const smooth = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

async function get(url, kind) { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); return r[kind](); }
async function inflate(buffer) {
  return new Uint8Array(await new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
}

export async function loadMoonData(assets) {
  const [manifest, region] = await Promise.all([get(new URL('manifest.json', assets), 'json'), get(new URL('region.json', assets), 'json')]);
  const relief = async (meta, offsetM, quantumM) => {
    const q = decodeRelief(await inflate(await get(new URL(meta.file, assets), 'arrayBuffer')), meta.width, meta.height);
    return { heights: Float32Array.from(q, (v) => offsetM + v * quantumM), width: meta.width, height: meta.height };
  };
  const p = manifest.layers.relief;
  const patch = await relief(p, p.encoding.offsetM, p.encoding.quantumM);
  const around = await relief(region.relief, region.relief.offsetM, region.relief.quantumM);
  return { manifest, region, patch: { ...patch, bbox: manifest.bbox }, around: { ...around, bbox: region.bbox } };
}

/** Bilinear height (m) of a grid (row 0 north, pixel areas) at a longitude / latitude, clamped to the grid. */
export function gridHeight(g, lon, lat) {
  const b = g.bbox; const h = g.heights;
  const x = Math.min(g.width - 1.001, Math.max(0, ((lon - b.west) / (b.east - b.west)) * g.width - 0.5));
  const y = Math.min(g.height - 1.001, Math.max(0, ((b.north - lat) / (b.north - b.south)) * g.height - 0.5));
  const i = Math.floor(y) * g.width + Math.floor(x); const fx = x % 1; const fy = y % 1;
  return (h[i] * (1 - fx) + h[i + 1] * fx) * (1 - fy) + (h[i + g.width] * (1 - fx) + h[i + g.width + 1] * fx) * fy;
}

/** Distance (km) inside a box, negative outside. */
export const insideKm = (b, lon, lat) => Math.min(Math.min(lon - b.west, b.east - lon) * Math.cos(lat * DEG), lat - b.south, b.north - lat) * 30.3233;

/** The height drawn (m): the patch feathered into the region, the region into the reference sphere at its own edge. */
export function drawnHeight({ patch, around }, lon, lat) {
  const region = gridHeight(around, lon, lat) * smooth(insideKm(around.bbox, lon, lat) / 120);
  const w = smooth(insideKm(patch.bbox, lon, lat) / FEATHER_KM);
  return w > 0 ? lerp(region, gridHeight(patch, lon, lat), w) : region;
}
