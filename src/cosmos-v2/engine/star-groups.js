// COS-V2-14: the stars of every cube drawn by one command, not one per cube. NOT DEPLOYED (the engine of Living Cosmos v2).
//
// What is drawn is a list of parts of the star arrays: the first `count` stars of a cube, `kFull` of them whole, the rest at the weight `fade`
// (lod.js). One command draws instances 0 .. n, so every instance must find its star: the parts are cut into chunks of CHUNK stars, one row of
// a small table per chunk (first star, stars in it, whole stars in it, fade), and instance i is star (i mod CHUNK) of chunk floor(i / CHUNK).
// The last chunk of a part is rarely full: its instances past the end draw nothing (at most CHUNK - 1 per cube).
// The star arrays are read by the shader from storage buffers (WebGPU) or from array textures (WebGL2, which has no storage buffers); both are
// views of the same arrays in memory, no second copy. The light of a star is unchanged: the same numbers go through the same material.
import * as THREE from '../../../lib/three@0.185.1/build/three.webgpu.js';

const { float, int, ivec2, vec3, vec4, select, storage, texture, instanceIndex, uint, uintBitsToFloat } = THREE.TSL;
export const CHUNK = 512; const SHIFT = Math.log2(CHUNK);
/** The rows a table needs at most: every star of `total`, cut into `parts` parts. */
export const chunksFor = (total, parts) => Math.ceil(total / CHUNK) + parts;
/** Array textures: LAYER x LAYER texels a layer; the star arrays are made this much longer (padded), so that a layer is always whole. */
export const LAYER = 128; export const LAYER_STARS = LAYER * LAYER; const LAYER_SHIFT = Math.log2(LAYER);
export const paddedStars = (total) => Math.max(1, Math.ceil(total / LAYER_STARS)) * LAYER_STARS;

/** Writes the rows of `parts` ([{ first, count, kFull, fade }]) in `table` (Uint32Array, 4 numbers a row; fade as the bits of a float32). Returns how many rows. */
export function fillTable(table, parts) {
  const bits = new Float32Array(table.buffer, table.byteOffset, table.length); let n = 0;
  for (const { first, count, kFull, fade } of parts) {
    for (let at = 0; at < count; at += CHUNK) {
      const o = n * 4; if (o + 4 > table.length) throw new Error('star groups: the table is full');
      const here = Math.min(CHUNK, count - at);
      table[o] = first + at; table[o + 1] = here; table[o + 2] = Math.max(0, Math.min(here, kFull - at)); bits[o + 3] = fade; n += 1;
    }
  }
  return n;
}
/** What instance i draws, as the shader finds it: { star, weight } (for the tests). */
export function instanceOf(table, i) {
  const o = Math.floor(i / CHUNK) * 4; const at = i % CHUNK; const fade = new Float32Array(table.buffer, table.byteOffset, table.length)[o + 3];
  return { star: table[o] + at, weight: at < table[o + 2] ? 1 : at < table[o + 1] ? fade : 0 };
}

/**
 * The buffers of the grouped drawing. stars: the arrays (starArrays, padded by paddedStars); parts: the most parts drawn at once; position: false
 * when the places are read elsewhere (the dust buffers). Returns { k, weight, position, range, colour, absG } (nodes of the vertex stage),
 * set(parts) -> instances, changed(from, to) (stars that arrived), at(k) -> the same nodes for star k (COS-V2-16b: a star drawn outside the table).
 */
export function createStarGroups({ webgpu, stars, parts, position = true }) {
  const total = stars.absG.length; const rows = chunksFor(stars.count, parts);
  const chunk = instanceIndex.shiftRight(uint(SHIFT)); const at = instanceIndex.bitAnd(uint(CHUNK - 1));
  let row; let nodes; let nodesAt; let uploadTable; let changed; let table;
  if (webgpu) {
    table = new Uint32Array(rows * 4); const tableB = new THREE.StorageBufferAttribute(table, 4); row = storage(tableB, 'uvec4', rows).toReadOnly().element(chunk);
    const kept = []; const buffer = (array, size, type) => { const a = new THREE.StorageBufferAttribute(array, size); kept.push([a, array.length / total]); return storage(a, type, array.length / size).toReadOnly(); };
    const k = row.x.add(at); const colour32 = new Uint32Array(stars.colour.buffer, stars.colour.byteOffset, total);
    const r = buffer(stars.range, 2, 'vec2'); const c = buffer(colour32, 1, 'uint'); const m = buffer(stars.absG, 1, 'float'); const p = position ? buffer(stars.position, 1, 'float') : null;
    nodesAt = (k) => {
      const c4 = c.element(k); const byte = (s) => float(c4.shiftRight(uint(s)).bitAnd(uint(255))).div(255); const k3 = k.mul(uint(3));
      return { k, range: r.element(k), colour: vec4(byte(0), byte(8), byte(16), byte(24)), absG: m.element(k), position: p ? vec3(p.element(k3), p.element(k3.add(uint(1))), p.element(k3.add(uint(2)))) : null };
    }; nodes = nodesAt(k);
    uploadTable = (n) => { tableB.clearUpdateRanges(); tableB.addUpdateRange(0, n * 4); tableB.needsUpdate = true; };
    changed = (from, to) => { for (const [a, size] of kept) { a.addUpdateRange(from * size, (to - from) * size); a.needsUpdate = true; } };
  } else {
    if (total % LAYER_STARS) throw new Error('star groups: the star arrays are not padded to whole layers');
    const W = 256; const H = Math.ceil(rows / W); table = new Uint32Array(W * H * 4);
    const plain = (t) => { t.minFilter = THREE.NearestFilter; t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.unpackAlignment = 1; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true; return t; };
    const tableT = plain(new THREE.DataTexture(table, W, H, THREE.RGBAIntegerFormat, THREE.UnsignedIntType));
    const load = (t, uv) => texture(t, uv).setSampler(false);
    row = load(tableT, ivec2(int(chunk.bitAnd(uint(W - 1))), int(chunk.shiftRight(uint(8))))).toVar();
    const kept = []; const k = row.x.add(at).toVar();
    const array = (data, format, type) => { const t = plain(new THREE.DataArrayTexture(data, LAYER, LAYER, total / LAYER_STARS)); t.format = format; t.type = type; kept.push(t); return t; };
    const p = position ? array(stars.position, THREE.RGBFormat, THREE.FloatType) : null;
    const r = array(stars.range, THREE.RGFormat, THREE.FloatType); const c = array(stars.colour, THREE.RGBAFormat, THREE.UnsignedByteType); const m = array(stars.absG, THREE.RedFormat, THREE.FloatType);
    nodesAt = (n) => { const uv = ivec2(int(n.bitAnd(uint(LAYER - 1))), int(n.shiftRight(uint(LAYER_SHIFT)).bitAnd(uint(LAYER - 1)))); const layer = int(n.shiftRight(uint(2 * LAYER_SHIFT))); const of = (t) => load(t, uv).depth(layer); return { k: n, range: of(r).xy, colour: of(c), absG: of(m).x, position: p ? of(p).xyz : null }; };
    nodes = nodesAt(k);
    uploadTable = () => { tableT.needsUpdate = true; };
    changed = (from, to) => { for (const t of kept) { for (let l = Math.floor(from / LAYER_STARS); l * LAYER_STARS < to; l += 1) t.addLayerUpdate(l); t.needsUpdate = true; } };
  }
  return {
    ...nodes, table, changed, at: nodesAt,
    weight: select(at.lessThan(row.z), float(1), select(at.lessThan(row.y), uintBitsToFloat(row.w), float(0))),
    /** The parts to draw; returns the instances of the one command. */
    set(list) { const n = fillTable(table, list); if (n) uploadTable(n); return n * CHUNK; },
  };
}
