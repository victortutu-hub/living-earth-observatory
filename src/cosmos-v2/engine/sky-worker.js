// COS-V2-15: unpacks the files of the background, of the dust and of the points outside the page's own thread, so that no frame waits for it. NOT DEPLOYED.
// In: { id, kind: 'first' | 'map' | 'points' | 'dust', bytes (ArrayBuffer, unpacked), ... }; out: { id, ... } or { id, error }.
import { pointArrays, decodeMap, decodePoints, splitParts, textureOf } from './sky-maps.js';
import { decodeGrid, toHalf } from './dust-grid.js';

const work = {
  // the first picture (sky-first.bin): its map and the brightest points, in arrays with room for all of them
  first({ bytes, w, h }) {
    const { head, parts } = splitParts(bytes); const t = textureOf(decodeMap(head.map, parts), head.nside, head.matrix, w, h); const out = pointArrays(head.points.all);
    decodePoints({ lon: parts.p_lon, z: parts.p_z, g: parts.p_g, colour: parts.p_colour, tier: parts.p_tier }, parts.palette, out, 0);
    return [{ texture: t, matrix: head.matrix, points: { count: head.points.count, all: head.points.all, ...out } }, [t.data.buffer, out.dir.buffer, out.absG.buffer, out.colour.buffer, out.tier.buffer]];
  },
  map({ bytes, matrix, w, h }) { const { head, parts } = splitParts(bytes); const t = textureOf(decodeMap(head.map, parts), head.nside, matrix, w, h); return [{ stats: head.stats ?? null, texture: t }, [t.data.buffer]]; },
  points({ bytes }) { const { head, parts } = splitParts(bytes); const out = pointArrays(head.count); decodePoints(parts, parts.palette, out, 0); return [{ count: head.count, ...out }, [out.dir.buffer, out.absG.buffer, out.colour.buffer, out.tier.buffer]]; },
  // the grid from its bytes: the numbers for the page (float32) and the same as half floats for the GPU
  dust({ bytes, meta, encoding }) { const half = new Uint16Array(meta.n ** 3); const u8 = new Uint8Array(bytes); const table = decodeBytes(meta, encoding); const data = new Float32Array(u8.length); const halves = Uint16Array.from(table, toHalf); for (let i = 0; i < u8.length; i += 1) { data[i] = table[u8[i]]; half[i] = halves[u8[i]]; } return [{ half, data }, [half.buffer, data.buffer]]; },
};
/** What every byte of an 8-bit encoding stands for (dust-grid.js decodeGrid). */
function decodeBytes(meta, encoding) { const cube = 8; const bytes = Uint8Array.from({ length: cube ** 3 }, (_, i) => i & 255); return decodeGrid({ n: cube, encodings: meta.encodings }, encoding, bytes).slice(0, 256); }
self.onmessage = ({ data: m }) => { try { const [out, moved] = work[m.kind](m); self.postMessage({ id: m.id, ...out }, moved); } catch (e) { self.postMessage({ id: m.id, error: String(e?.message ?? e) }); } };
