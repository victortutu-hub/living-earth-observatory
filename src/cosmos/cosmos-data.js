// COS-01: reads the star data of Living Cosmos (assets/cosmos/, built by tools/build-cosmos.mjs). Pure: no DOM, no
// three.js, no request; the caller gives the parsed cosmos-meta.json, the bytes of one binary and cosmos-names.json.
//
// The binary is a set of columns, described by meta.binary: every column has `count` values of `type`, little-endian, with
// the bytes of equal weight stored together ("planes", which compresses better). The stars are sorted by distance, and the
// 25 pc file holds the first stars of the 100 pc file: an index means the same star in both.
// Positions: heliocentric galactic cartesian, parsecs; x towards the galactic centre, y along the rotation, z to the north pole.

import { colourChoice, temperatureDoubt } from './cosmos-colour.js';

const FORMAT = 'luminomorphism.cosmos/3';
const BYTES = { Uint8: 1, Uint16: 2, Uint32: 4, Float32: 4 };
const ARRAYS = { Uint8: Uint8Array, Uint16: Uint16Array, Uint32: Uint32Array, Float32: Float32Array };

/** One column of the binary as a typed array. */
export function readColumn(bytes, { offset, type }, count) {
  const size = BYTES[type];
  if (!size) throw new Error(`cosmos: unknown column type ${type}`);
  if (offset + size * count > bytes.length) throw new Error('cosmos: the binary is shorter than its schema');
  const view = new DataView(new ArrayBuffer(4));
  const out = new ARRAYS[type](count);
  for (let i = 0; i < count; i += 1) {
    if (size === 1) { out[i] = bytes[offset + i]; continue; }
    let word = 0;
    for (let b = size - 1; b >= 0; b -= 1) word = word * 256 + bytes[offset + b * count + i];
    if (type === 'Float32') { view.setUint32(0, word); out[i] = view.getFloat32(0); } else out[i] = word;
  }
  return out;
}

/** Unit vector of a direction stored on the octahedron (two values 0..65535). */
export function octToUnit(u, v) {
  let x = (u / 65535) * 2 - 1; let y = (v / 65535) * 2 - 1;
  const z = 1 - Math.abs(x) - Math.abs(y);
  if (z < 0) { const t = x; x = (1 - Math.abs(y)) * (t >= 0 ? 1 : -1); y = (1 - Math.abs(t)) * (y >= 0 ? 1 : -1); }
  const n = Math.hypot(x, y, z);
  return [x / n, y / n, z / n];
}

/** Absolute magnitude from the apparent one and the distance in pc (no extinction). */
/** Temperature of a colour index on a relation [[colour, Teff, ...], ...], linear between its rows; null outside it. */
export function relationTeff(points, colour) {
  if (colour === null || colour < points[0][0] || colour > points[points.length - 1][0]) return null;
  let i = 1; while (points[i][0] < colour) i += 1;
  const [a, b] = [points[i - 1], points[i]];
  return a[1] + ((colour - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
}

export const absoluteMagnitude = (mag, distPc) => mag - 5 * Math.log10(distPc) + 5;

const normalise = (name) => String(name).toLowerCase().replace(/[\s'’.*-]+/g, ' ').trim();

/** The stored step of the colours, without the noise of the floating point (it matters at the ends of the relation). */
const thousandths = (value) => (value === null ? null : Math.round(value * 1000) / 1000);

/**
 * COS-V2-17b: cosmos-star-colour.json, the B-V of Hipparcos of the stars whose BP-RP of Gaia cannot be used (cosmos-colour.js colourChoice): index -> [B-V, HIP].
 * The indices are those of one stars-100pc.bin, named by its sha256: with any other file the list is refused, never applied to the wrong stars.
 */
export const COLOUR_FORMAT = 'luminomorphism.cosmos-star-colour/1';
export function starColoursOf(meta, json) {
  if (json?.format !== COLOUR_FORMAT) throw new Error(`cosmos: star colours in the format ${json?.format}`);
  if (json.starsSha256 !== meta.binary.files['stars-100pc'].sha256) throw new Error('cosmos: the star colours belong to another set of stars');
  return new Map(json.stars.map(([i, bV, hip]) => [i, [bV, hip]]));
}

export function createCosmosData(meta, buffer, names = null, set = 'stars-100pc', colours = null) {
  if (meta.format !== FORMAT) throw new Error(`cosmos: format ${meta.format}, this reader needs ${FORMAT}`);
  const schema = meta.binary.files[set];
  if (!schema) throw new Error(`cosmos: no set ${set}`);
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.length !== schema.bytes) throw new Error(`cosmos: ${bytes.length} bytes, the schema says ${schema.bytes}`);
  const count = schema.count;
  const { fields } = meta.binary;
  const col = Object.fromEntries(Object.keys(fields).map((k) => [k, readColumn(bytes, { offset: schema.offsets[k], type: fields[k].type }, count)]));
  const scaled = (k, i) => { const raw = col[k][i]; const f = fields[k]; return raw === f.missing ? null : f.offset + raw * f.scale; };

  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const [ux, uy, uz] = octToUnit(col.dirU[i], col.dirV[i]); const d = col.dist50[i];
    positions[i * 3] = ux * d; positions[i * 3 + 1] = uy * d; positions[i * 3 + 2] = uz * d;
  }

  // COS-06g: the supplement of cosmos-names.json (the Gliese names of CNS3) is found by the index of the star: the binaries have
  // no nameIndex for it.
  const supplementOf = (next) => new Map((next?.supplement?.entries ?? []).map((e) => [e.i, e]));
  let entries = names ? names.entries : []; let extra = supplementOf(names);
  let index = null;
  const buildIndex = () => {
    index = new Map();
    for (const e of [...entries, ...extra.values()]) for (const n of [e.name, ...(e.aliases || [])]) if (!index.has(normalise(n))) index.set(normalise(n), e.i);
  };

  const starCount = () => count;
  /** The names may come after the stars. */
  const setNames = (next) => { entries = next.entries; extra = supplementOf(next); index = null; };
  /** The entry of cosmos-names.json of a star (names, HIP, planets), or null. */
  const entryAt = (i) => entries[col.nameIndex[i] - 1] ?? extra.get(i) ?? null;

  const starAt = (i) => {
    if (!Number.isInteger(i) || i < 0 || i >= count) return null;
    const dist50 = col.dist50[i];
    const rawErr = col.relErr[i]; const f = fields.relErr;
    const e = rawErr === f.missing ? null : f.min * Math.exp(rawErr * f.logStep); // standard error of the parallax / parallax
    const gMag = scaled('gMag', i);
    const flags = col.flags[i];
    const bits = meta.binary.flags;
    const entry = entryAt(i);
    const colorSource = bits.colorSource.values[(flags >> bits.colorSource.shift) & bits.colorSource.mask];
    const bpRp = thousandths(scaled('bpRp', i)); const teff = scaled('teff', i);
    // The colour to draw: a temperature read from the measured colour index, not the Gaia temperature (teff); null when colorSource is 'none' or
    // 'outside-relation' (colorLabel then says which).
    const colorTeff = colorSource === 'bpRp' ? relationTeff(meta.temperature.relation.points, bpRp) : colorSource === 'bV' ? teff : null;
    const absG = gMag === null ? null : absoluteMagnitude(gMag, dist50); const teffSource = bits.teffSource.values[(flags >> bits.teffSource.shift) & bits.teffSource.mask];
    const base = {
      x: positions[i * 3], y: positions[i * 3 + 1], z: positions[i * 3 + 2],
      dist16: e === null ? null : dist50 / (1 + e), dist50, dist84: e === null ? null : dist50 / (1 - e),
      bpRp, colorSource, colorTeff, colorLabel: bits.colorSource.labels[colorSource] ?? null, gMag, absG,
      teff, teffSource,
      source: bits.source.values[(flags >> bits.source.shift) & bits.source.mask],
      teffConflict: Boolean((flags >> bits.teffConflict.shift) & 1),
      name: entry ? entry.name : null, planets: entry?.planets || [],
    };
    // COS-V2-17b: its BP-RP cannot be used, its B-V of Hipparcos is: the colour drawn, the temperature, and whether that is to be trusted. bpRp and colorSource stay as in the
    // binary: the diagram, whose axis is the measured BP-RP, is as it was.
    const other = colours?.get(i); const pick = other ? colourChoice({ g: gMag, bpRp, bV: other[0] }) : null; if (pick?.from !== 'bV') return base;
    const kelvin = relationTeff(meta.temperature.relationBV.points, pick.colour);
    return { ...base, colorLabel: null, colorTeff: kelvin, bV: pick.colour, hip: other[1], notUsed: pick.why, tempDoubt: temperatureDoubt({ from: 'bV', colour: pick.colour, absG }), teffConflict: teffSource === 'Gaia DR4 teff' && kelvin !== null && Math.abs(teff / kelvin - 1) > 0.25 };
  };

  /** Indices of the n stars nearest to a point (pc), nearest first. */
  const nearest = (x, y, z, n = 1) => {
    const best = []; // sorted [squared distance, index]
    for (let i = 0; i < count; i += 1) {
      const d = (positions[i * 3] - x) ** 2 + (positions[i * 3 + 1] - y) ** 2 + (positions[i * 3 + 2] - z) ** 2;
      if (best.length === n && d >= best[n - 1][0]) continue;
      let k = best.length; while (k > 0 && best[k - 1][0] > d) k -= 1;
      best.splice(k, 0, [d, i]);
      if (best.length > n) best.pop();
    }
    return best.map(([, i]) => i);
  };

  /** Index of a named star, or null (also when the star lies outside this set). */
  const byName = (name) => {
    if (!index) buildIndex();
    const i = index.get(normalise(name));
    return i === undefined || i >= count ? null : i;
  };

  return { starCount, starAt, entryAt, setNames, nearest, byName, positions, columns: col };
}
