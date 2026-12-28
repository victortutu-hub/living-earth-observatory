// COS-V2-03: the format of the probe tiles (tools/cosmos-tiles-build.mjs writes them to tmp/cos-v2-03/, not versioned) and
// its reading. Pure (no DOM, no Node API): the tool and the lab probe use the same code. NOT DEPLOYED (the engine of Living Cosmos v2, COS-V2-10).
//
// One block per cube: the stars within 25 pc (a block of their own, always drawn as stars) and the leaves of a tree of cubes
// around the Sun (each cube cut in 8). In a block the stars are sorted by luminosity (M_G, brightest first; a star without M_G
// last). Per star 9 bytes, in planes: x, y, z relative to the cube [c - h, c + h] on 16 bits each (little-endian), then one
// byte each for the colour (BP-RP), M_G and the relative error of the distance (parallax_error / parallax).
// Format /2 (COS-V2-04): the same bytes; tiles.json adds the stars not from Gaia (nonGaia: block, index, source, HIP, B-V, whether
// their distance uncertainty is known) and, per block, `protected`: how many stars at its start are not from Gaia (always stars,
// never summed light). Their colour comes from B-V (they have no BP-RP), as in the app.

export const TILES_FORMAT = 'luminomorphism.cosmos-tiles/2';
export const BYTES_PER_STAR = 9;
// One byte each. 255: missing.
export const BYTE = Object.freeze({
  bpRp: Object.freeze({ min: -0.6, step: 0.028 }), // -0.6 .. 6.512
  absG: Object.freeze({ min: -5, step: 0.1 }), // -5 .. 20.4
  relErr: Object.freeze({ min: 1e-5, logStep: Math.log(0.2 / 1e-5) / 254 }), // as relErr of stars-100pc.bin
  missing: 255,
});
/** The M_G of a star without one, in the arrays given to the GPU (as NO_MAGNITUDE of cosmos-scene.js: over 90). */
export const NO_ABS_G = 99;

const clampByte = (q) => Math.min(254, Math.max(0, Math.round(q)));
export const encodeLinear = (v, { min, step }) => (v === null || v === undefined || !Number.isFinite(v) ? BYTE.missing : clampByte((v - min) / step));
export const decodeLinear = (b, { min, step }) => (b === BYTE.missing ? null : min + b * step);
export const encodeRelErr = (e) => (e === null || e === undefined || !(e > 0) ? BYTE.missing : clampByte(Math.log(e / BYTE.relErr.min) / BYTE.relErr.logStep));
export const decodeRelErr = (b) => (b === BYTE.missing ? null : BYTE.relErr.min * Math.exp(b * BYTE.relErr.logStep));
/** A coordinate inside a cube [c - h, c + h] on 16 bits, and back. */
export const encodeCoord = (v, c, h) => Math.min(65535, Math.max(0, Math.round(((v - (c - h)) / (2 * h)) * 65535)));
export const decodeCoord = (q, c, h) => c - h + (q / 65535) * 2 * h;
/** The largest position error the 16 bits can give in a cube of half side h (pc): half a step on each of the three axes. */
export const coordErrorMax = (h) => (Math.sqrt(3) / 2) * ((2 * h) / 65535);

/** Encodes one block of stars ({ x, y, z, bpRp, absG, relErr }) into a Uint8Array of count x 9 bytes. */
export function encodeBlock(stars, center, half) {
  const n = stars.length; const bytes = new Uint8Array(n * BYTES_PER_STAR); const view = new DataView(bytes.buffer);
  stars.forEach((s, i) => {
    view.setUint16(2 * i, encodeCoord(s.x, center[0], half), true);
    view.setUint16(2 * (n + i), encodeCoord(s.y, center[1], half), true);
    view.setUint16(2 * (2 * n + i), encodeCoord(s.z, center[2], half), true);
    bytes[6 * n + i] = encodeLinear(s.bpRp, BYTE.bpRp); bytes[7 * n + i] = encodeLinear(s.absG, BYTE.absG); bytes[8 * n + i] = encodeRelErr(s.relErr);
  });
  return bytes;
}

/** Decodes one block (bytes: a Uint8Array of the block alone) into plain values (null for a missing one). */
export function decodeBlock(bytes, count, center, half) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); const n = count;
  const out = { x: new Float64Array(n), y: new Float64Array(n), z: new Float64Array(n), bpRp: new Array(n), absG: new Array(n), relErr: new Array(n) };
  for (let i = 0; i < n; i += 1) {
    out.x[i] = decodeCoord(view.getUint16(2 * i, true), center[0], half);
    out.y[i] = decodeCoord(view.getUint16(2 * (n + i), true), center[1], half);
    out.z[i] = decodeCoord(view.getUint16(2 * (2 * n + i), true), center[2], half);
    out.bpRp[i] = decodeLinear(bytes[6 * n + i], BYTE.bpRp); out.absG[i] = decodeLinear(bytes[7 * n + i], BYTE.absG); out.relErr[i] = decodeRelErr(bytes[8 * n + i]);
  }
  return out;
}

/**
 * Reads every block of the tiles into the arrays the GPU takes (stars of one block contiguous, in the order of the file):
 * position (pc, Float32 x3), range (dist16 / dist50, dist84 / dist50: Float32 x2), colour (linear sRGB on 8 bits + 255, x4),
 * absG (Float32, NO_ABS_G when missing). colourOf(bpRp | null) gives a linear sRGB [r, g, b] (0..1); colourOfBV(bV), if given,
 * the colour of a star not from Gaia with a B-V (meta.nonGaia). meta: tiles.json; buffer: tiles.bin (ArrayBuffer). Returns the
 * arrays and the blocks with their first star and their protected count.
 */
export function readTiles(meta, buffer, colourOf, colourOfBV = null) {
  if (meta.format !== TILES_FORMAT) throw new Error(`tiles: format ${meta.format}, expected ${TILES_FORMAT}`);
  const total = meta.blocks.reduce((s, b) => s + b.count, 0);
  const out = starArrays(total); const t = starTables(colourOf);
  const blocks = []; let first = 0;
  for (const b of meta.blocks) {
    const n = b.count; const bytes = new Uint8Array(buffer, b.offset, b.bytes); const view = new DataView(buffer, b.offset, b.bytes);
    for (let i = 0; i < n; i += 1) {
      putStar(out, first + i, t, b.center, b.half, view.getUint16(2 * i, true), view.getUint16(2 * (n + i), true), view.getUint16(2 * (2 * n + i), true), bytes[6 * n + i], bytes[7 * n + i], bytes[8 * n + i]);
    }
    blocks.push({ kind: b.kind, center: b.center, half: b.half, depth: b.depth, count: n, first, protected: b.protected ?? 0 });
    first += n;
  }
  if (colourOfBV) for (const e of meta.nonGaia ?? []) putColourBV(out, blocks[e.block].first + e.index, e.bV, colourOfBV);
  return { count: total, ...out, blocks };
}

// ---- Shared by readTiles and the level format (levels.js, COS-V2-06): the same values from the same bytes.
/** The arrays the GPU takes, for `total` stars. */
export const starArrays = (total) => ({ position: new Float32Array(total * 3), range: new Float32Array(total * 2), colour: new Uint8Array(total * 4), absG: new Float32Array(total) });
/** The tables per byte: colour (linear sRGB on 8 bits) from BP-RP, M_G (NO_ABS_G when missing), relErr (null when missing). */
export function starTables(colourOf) {
  return {
    colourByte: Array.from({ length: 256 }, (_, b) => colourOf(decodeLinear(b, BYTE.bpRp)).map((v) => Math.round(255 * Math.min(1, Math.max(0, v))))),
    absByte: Float32Array.from({ length: 256 }, (_, b) => decodeLinear(b, BYTE.absG) ?? NO_ABS_G),
    errByte: Array.from({ length: 256 }, (_, b) => decodeRelErr(b)),
  };
}
/** Puts star k from its quantised values (x, y, z on 16 bits in the cube [c - h, c + h]; the bytes of BP-RP, M_G, relErr). */
export function putStar(out, k, t, center, half, xq, yq, zq, bpRpB, absGB, relErrB) {
  out.position[k * 3] = decodeCoord(xq, center[0], half); out.position[k * 3 + 1] = decodeCoord(yq, center[1], half); out.position[k * 3 + 2] = decodeCoord(zq, center[2], half);
  // COS-V2-07: the fourth colour byte says whether the distance uncertainty is known (255) or not (0: relErr byte missing; the
  // probe draws such a star as a ring, never with an invented spread). Not a colour: the shaders use only the first three.
  const c = t.colourByte[bpRpB]; out.colour[k * 4] = c[0]; out.colour[k * 4 + 1] = c[1]; out.colour[k * 4 + 2] = c[2]; out.colour[k * 4 + 3] = relErrB === BYTE.missing ? 0 : 255;
  out.absG[k] = t.absByte[absGB];
  const e = t.errByte[relErrB]; // dist16 / dist50 = parallax / (parallax + error) = 1 / (1 + e); dist84: 1 / (1 - e)
  out.range[k * 2] = e === null ? 1 : 1 / (1 + e); out.range[k * 2 + 1] = e === null || e >= 1 ? 1 : 1 / (1 - e);
}
/** COS-V2-04: the colour of a star not from Gaia from its B-V (none: the colour of its BP-RP byte stays). */
export function putColourBV(out, k, bV, colourOfBV) {
  if (bV === null || bV === undefined) return;
  const c = colourOfBV(bV);
  for (let j = 0; j < 3; j += 1) out.colour[k * 4 + j] = Math.round(255 * Math.min(1, Math.max(0, c[j])));
}

// ---- COS-V2-17: which colour of a star is used (docs/cosmos-v2-colour.md: measured on the Hipparcos stars of Gaia DR4 and on published temperatures).
/**
 * gBpRp: brighter than this the BP-RP of Gaia DR4 is off (its detectors saturate: up to +0.5 mag for a blue star of G 2; from G 4 on the stars scatter as the
 * fainter ones do). redBV: but for a star of this B-V or redder its BP-RP still gives the better temperature (within 4 to 10 %; B-V, which hardly changes any more, 10 to 25 %).
 * redBpRp: nor does a BP-RP this red need to be replaced: the error never passed +0.5 mag, so the star is red for certain, and the B-V of the reddest stars falls again (their molecules).
 * bpRp, bV: the ranges of the two tables of colours and temperatures (cosmos-meta.json).
 */
export const COLOUR_RULE = Object.freeze({ gBpRp: 4, redBV: 1.4, redBpRp: 2, bpRp: Object.freeze([-0.12, 5.1]), bV: Object.freeze([-0.33, 2.17]) });
const within = (v, [a, b]) => v !== null && v !== undefined && v >= a && v <= b;
/**
 * The colour a star is drawn with and its temperature is computed from, the same rule for every star: BP-RP where it can be trusted and the table has it; else the
 * B-V of Hipparcos; else what there is. { from: 'bpRp' | 'bV' | null, colour, why (null, 'bright': too bright for its BP-RP, 'range': no such BP-RP in the table), trusted }.
 */
export function colourChoice({ g = null, bpRp = null, bV = null }) {
  const red = (bV !== null && bV >= COLOUR_RULE.redBV) || (bpRp !== null && bpRp >= COLOUR_RULE.redBpRp); const bright = g !== null && g < COLOUR_RULE.gBpRp && !red; const inTable = within(bpRp, COLOUR_RULE.bpRp); const why = bpRp === null ? null : bright ? 'bright' : inTable ? null : 'range';
  if (inTable && !bright) return { from: 'bpRp', colour: bpRp, why, trusted: true };
  if (within(bV, COLOUR_RULE.bV)) return { from: 'bV', colour: bV, why, trusted: true };
  if (bpRp !== null) return { from: 'bpRp', colour: bpRp, why, trusted: false };
  return bV === null || bV === undefined ? { from: null, colour: null, why, trusted: false } : { from: 'bV', colour: bV, why, trusted: false };
}
/**
 * Where the temperature of a colour is not to be trusted: the tables are those of ordinary (dwarf) stars. The limits are those where one star in six is off by more
 * than 15 % from its published temperature (PASTEL). absG: M_G, without the dust where it is known. Returns null, 'luminous', 'hot', 'red' (B-V no longer
 * changes with the temperature) or 'distance' (no M_G: not known which kind of star it is).
 */
export const DOUBT = Object.freeze({ luminousAbsG: -2, hotAbsG: 0, hotColour: 0.8, redBV: 1.5 });
export function temperatureDoubt({ from, colour, absG }) {
  if (from === 'bV' && colour >= DOUBT.redBV) return 'red'; if (absG === null || absG === undefined) return 'distance';
  if (absG < DOUBT.luminousAbsG) return 'luminous'; return absG < DOUBT.hotAbsG && colour < DOUBT.hotColour ? 'hot' : null;
}
