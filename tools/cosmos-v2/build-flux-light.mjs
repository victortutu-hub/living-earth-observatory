// COS-V2-12: the summed light of the cubes in FLUX (NOT DEPLOYED; explicitly invoked). The packs of the level format (tmp/cos-v2-06) store
// only sums of compressed light (l, l^1.5, l^2 with l = flux^0.65): the sum of the fluxes cannot be had from them. This reads the
// stars back from the packs (the same bytes the app draws) and writes tmp/cos-v2-12/flux-light/: flux-light.bin (per leaf the levels
// lightFrom .. lightFrom + lightLevels - 1, first as observed, then with the dust taken away; FLUX_PER_LEVEL Float32 LE per level,
// engine/light.js summariseFlux) and flux-light.json. The packs are not changed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FLUX_LIGHT_FORMAT, FLUX_PER_LEVEL, summariseFlux } from '../../src/cosmos-v2/engine/light.js';
import { RECORD_BYTES, levelStarSink } from '../../src/cosmos-v2/engine/levels.js';
import { starArrays, starTables } from '../../src/cosmos-v2/engine/tiles.js';
import { coloursOf } from '../../src/cosmos-v2/engine/session.js';
import { colourBVOf } from './build-star-colour.mjs';
import { absGOf } from './bright-mag.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const LV = path.join(ROOT, 'tmp', 'cos-v2-06'); const OUT = path.join(ROOT, 'tmp', 'cos-v2-12', 'flux-light');
const t0 = Date.now(); const index = JSON.parse(fs.readFileSync(path.join(LV, 'index.json'), 'utf8'));
index.colourBV = colourBVOf(index, JSON.parse(fs.readFileSync(path.join(ROOT, 'tmp', 'cos-v2-17', 'star-colour.json'), 'utf8'))); // COS-V2-17: the stars drawn with their B-V
index.absG = absGOf(index, ROOT).list; // COS-V2-20: and with their exact M_G
const colours = coloursOf(JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'cosmos', 'cosmos-meta.json'), 'utf8')));
const parts = { observed: [], dustRemoved: [] }; const blocks = index.blocks.map(() => null); let bytes = 0;
index.blocks.forEach((b, i) => { if (b.kind !== 'leaf') return; blocks[i] = { offset: bytes, from: b.lightFrom, stored: b.lightLevels }; bytes += 2 * b.lightLevels * FLUX_PER_LEVEL * 4; });
const buf = new ArrayBuffer(bytes);
for (const which of Object.keys(parts)) {
  const stars = starArrays(index.counts.stars); const sink = levelStarSink(index, stars, starTables(colours.colourOf), colours.colourOfBV, { dust: which === 'observed' });
  let file = null; let pack = null;
  index.blocks.forEach((b, i) => {
    const f = index.packs[b.pack].file; if (f !== file) { file = f; pack = fs.readFileSync(path.join(LV, f)); }
    const { first } = sink.put(i, 0, pack.subarray(b.starsOffset, b.starsOffset + b.count * RECORD_BYTES));
    if (!blocks[i]?.stored) return;
    const { offset, from, stored } = blocks[i]; const n = stored * FLUX_PER_LEVEL;
    const sums = summariseFlux(stars, first, b.levels, b.center);
    new Float32Array(buf, offset + (which === 'observed' ? 0 : n * 4), n).set(sums.subarray(from * FLUX_PER_LEVEL, from * FLUX_PER_LEVEL + n));
  });
}
fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, 'flux-light.bin'), Buffer.from(buf));
fs.writeFileSync(path.join(OUT, 'flux-light.json'), `${JSON.stringify({ format: FLUX_LIGHT_FORMAT, builtAt: new Date().toISOString(), levelsBuiltAt: index.builtAt, perLevel: FLUX_PER_LEVEL, file: 'flux-light.bin', bytes, provenance: 'computed from the stars of the level set (Gaia DR4 G and BP-RP, the dust of COS-V2-08b): sums of flux', blocks })}\n`);
console.log(`flux-light.bin ${bytes} bytes (${(bytes / 1e6).toFixed(2)} MB; the compressed sums in the packs: ${(index.sizes.light / 1e6).toFixed(2)} MB of ${(index.sizes.packs / 1e6).toFixed(1)} MB), ${((Date.now() - t0) / 1000).toFixed(1)} s`);
