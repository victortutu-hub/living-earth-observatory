// COS-V2-20: the stars drawn with their exact magnitude and not with the byte of the level format (engine/tiles.js BYTE.absG: from -5 on, in steps of 0.1: Canopus,
// M_G -5.53, was drawn 0.53 magnitudes too faint). Local only: used by pack-loading.mjs and build-flux-light.mjs; the packs are not changed.
//   index.absG: [block, number in the block, M_G]: every star with G < BRIGHT_G and every one more luminous than the byte can say. M_G is the one that gives the
//   published G at the distance the star is drawn at.
//   node tools/cosmos-v2/bright-mag.mjs    writes the check of every one of them to tmp/cos-v2-20/bright.json (before and after, against the published G)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RECORD_BYTES, recordAt } from '../../src/cosmos-v2/engine/levels.js';
import { RAW_BYTES } from '../../src/cosmos-v2/engine/star-raw.js';
import { BYTE, decodeCoord, decodeLinear } from '../../src/cosmos-v2/engine/tiles.js';

export const BRIGHT_G = 2; const G_AT = 28; // star-raw.js: G is the second Float32 after three Float64
/** packOf(block) -> the bytes of its pack; raw: star-raw.bin. Returns [{ k, block, index, g, absG, byteG, distPc }], byteG: the G the byte gives. */
export function brightStars(index, packOf, raw) {
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength); const out = []; let k = 0;
  index.blocks.forEach((b, block) => {
    const bytes = packOf(b).subarray(b.starsOffset, b.starsOffset + b.count * RECORD_BYTES);
    for (let i = 0; i < b.count; i += 1, k += 1) {
      const g = view.getFloat32(k * RAW_BYTES + G_AT, true); if (!(g < BRIGHT_G) && bytes[i * RECORD_BYTES + 7] > 0) continue; if (!Number.isFinite(g)) throw new Error(`star ${k}: no G`);
      const [x, y, z, , m] = recordAt(bytes, i); const distPc = Math.hypot(...[x, y, z].map((q, a) => decodeCoord(q, b.center[a], b.half))); const mod = 5 * Math.log10(distPc / 10);
      out.push({ k, block, index: i, g, absG: g - mod, byteG: decodeLinear(m, BYTE.absG) + mod, distPc });
    }
  });
  return out;
}
/** index.absG, from the builds of the earlier lots. */
export function absGOf(index, root = '.') {
  const at = (...p) => path.join(root, 'tmp', ...p); const packs = new Map(); const packOf = (b) => { if (!packs.has(b.pack)) packs.set(b.pack, fs.readFileSync(at('cos-v2-06', index.packs[b.pack].file))); return packs.get(b.pack); };
  const meta = JSON.parse(fs.readFileSync(at('cos-v2-13', 'star-raw', 'star-raw.json'), 'utf8')); if (meta.levelsBuiltAt !== index.builtAt) throw new Error('star-raw.bin was made for another set of stars'); const stars = brightStars(index, packOf, fs.readFileSync(at('cos-v2-13', 'star-raw', meta.file)));
  return { stars, list: stars.map((s) => [s.block, s.index, Number(s.absG.toFixed(5))]) };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(fileURLToPath(new URL('../../', import.meta.url))); const index = JSON.parse(fs.readFileSync(path.join(root, 'tmp', 'cos-v2-06', 'index.json'), 'utf8')); const { stars, list } = absGOf(index, root); const hip = new Map(index.nonGaia.map((e) => [`${e.block}:${e.index}`, e.hip]));
  const rows = stars.map((s, i) => ({ ...s, hip: hip.get(`${s.block}:${s.index}`) ?? null, before: s.byteG - s.g, after: list[i][2] + 5 * Math.log10(s.distPc / 10) - s.g })); const most = (key) => Math.max(...rows.map((r) => Math.abs(r[key]))); fs.mkdirSync(path.join(root, 'tmp', 'cos-v2-20'), { recursive: true });
  fs.writeFileSync(path.join(root, 'tmp', 'cos-v2-20', 'bright.json'), JSON.stringify({ levelsBuiltAt: index.builtAt, brighterThan: BRIGHT_G, most: { before: most('before'), after: most('after') }, stars: rows }, null, 1)); console.log(`${rows.length} stars; most off: before ${most('before').toFixed(4)}, after ${most('after').toFixed(6)} magnitudes`);
}
