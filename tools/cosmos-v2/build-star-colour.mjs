// COS-V2-17: which stars are drawn with the B-V of Hipparcos and not with the BP-RP of Gaia DR4 (the rule: engine/tiles.js COLOUR_RULE, docs/cosmos-v2-colour.md).
// Local only, explicitly invoked, before pack-loading.mjs, build-constellations.mjs and build-diagram.mjs:
//
//   node tools/cosmos-v2/build-star-colour.mjs
//
// Reads the Gaia DR4 rows down to G 10 (tmp/cos-v2-11/raw), the published links from Hipparcos to DR4 (tmp/cos01/source), Hipparcos (tmp/cos-v2-16/cat)
// and the numbers of the stars of the level set (tmp/cos-v2-06). Writes tmp/cos-v2-17/star-colour.json; changes nothing else.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv, readVizier } from '../build-cosmos.mjs';
import { num } from '../cosmos-flux-map.mjs';
import { hipLinks } from '../cosmos-tiles-checks.mjs';
import { COLOUR_RULE, colourChoice } from '../../src/cosmos-v2/engine/tiles.js';
import { computedBpRp } from '../../src/cosmos-v2/engine/diagram.js';

export const STAR_COLOUR_FORMAT = 'luminomorphism.cosmos-v2-star-colour/1';
/** index.colourBV (engine/levels.js levelStarSink): the stars of the level set drawn with their B-V: [block, number in the block, B-V, HIP]. */
export function colourBVOf(index, made) {
  if (made.format !== STAR_COLOUR_FORMAT || made.levelsBuiltAt !== index.builtAt) throw new Error('run tools/cosmos-v2/build-star-colour.mjs first');
  const firsts = []; let n = 0; for (const b of index.blocks) { firsts.push(n); n += b.count; } return made.stars.filter((s) => s.from === 'bV' && s.k !== null).map((s) => { let b = firsts.length - 1; while (firsts[b] > s.k) b -= 1; return [b, s.k - firsts[b], s.bV, s.hip]; });
}
export const readHipparcos = (root) => new Map(readVizier(fs.readFileSync(path.join(root, 'tmp', 'cos-v2-16', 'cat', 'hipmain.tsv'), 'utf8')).map((r) => [r.HIP, { hip: Number(r.HIP), v: num(r.Vmag), bV: num(r['B-V']), vI: num(r['V-I']), ra: num(r.RAICRS), dec: num(r.DEICRS) }]));

function main() {
  const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url))); const at = (...p) => path.join(ROOT, ...p); const index = JSON.parse(fs.readFileSync(at('tmp', 'cos-v2-06', 'index.json'), 'utf8')); const hip = readHipparcos(ROOT);
  // two published links: the archive's, which lacks many of the brightest stars, and the one of Kervella et al. 2022 (HIP -> EDR3), taken on to DR4. A source with more than one HIP: the one whose V is nearest to its G
  const source = at('tmp', 'cos01', 'source'); const text = (f) => fs.readFileSync(path.join(source, f), 'utf8'); const links = hipLinks({ bestNeighbour: parseCsv(text('dr4-hip-all.csv')), kervella: readVizier(text('kervella2022-hip-edr3.tsv')), neighbourhood: [...parseCsv(text('dr4-kervella-xhip.csv')), ...parseCsv(text('dr4-figures-kervella.csv'))] });
  const hipsOf = new Map(); for (const [h, ids] of links) if (hip.has(h)) for (const id of ids) hipsOf.set(id, [...(hipsOf.get(id) ?? []), h]);
  // a star of Hipparcos with more than one source in DR4: the brightest of them
  const best = new Map(); const alone = []; const raw = at('tmp', 'cos-v2-11', 'raw'); for (const f of fs.readdirSync(raw)) if (/^(bright|mid)-G/.test(f)) for (const r of JSON.parse(fs.readFileSync(path.join(raw, f), 'utf8')).rows) {
    const g = num(r.phot_g_mean_mag); const h = (hipsOf.get(r.source_id) ?? []).sort((a, b) => Math.abs((hip.get(a).v ?? 99) - g) - Math.abs((hip.get(b).v ?? 99) - g))[0]; if (!h) { if (g < COLOUR_RULE.gBpRp) alone.push(r); continue; } put(h, r, g); }
  // a bright source in neither list: the star of Hipparcos at its place (within 20"; both lists lack 41 of G < 4 and each has just one there), unless the source is much fainter than that star, which is then the pair and this one of its two
  const placed = []; const pairs = []; for (const r of alone) { const [g, ra, dec] = [num(r.phot_g_mean_mag), num(r.ra), num(r.dec)]; const near = [...hip.values()].filter((s) => s.v !== null && s.v < 7 && s.ra !== null && 3600 * Math.hypot((s.ra - ra) * Math.cos((dec * Math.PI) / 180), s.dec - dec) < 20); if (near.length === 1 && g - near[0].v <= 0.5) { put(String(near[0].hip), r, g); placed.push(near[0].hip); } else pairs.push({ id: r.source_id, g, near: near.map((s) => s.hip) }); }
  function put(h, r, g) { const old = best.get(h); if (old && old.g <= g) return; const [bp, rp] = [num(r.phot_bp_mean_mag), num(r.phot_rp_mean_mag)];
    best.set(h, { id: r.source_id, g, bpRp: bp === null || rp === null ? null : bp - rp, ra: num(r.ra), dec: num(r.dec) });
  }
  const stars = []; for (const [h, s] of best) { const { bV, vI } = hip.get(h); const c = colourChoice({ g: s.g, bpRp: s.bpRp, bV }); const changed = c.from === 'bV'; const red = !changed && s.g < COLOUR_RULE.gBpRp && s.bpRp !== null; if (!changed && !red && c.why === null && s.bpRp !== null) continue; const x = computedBpRp(vI); stars.push({ hip: Number(h), ...s, k: null, bV, vI, computed: x === null ? null : Number(x.toFixed(4)), from: c.from, why: c.why ?? (s.bpRp === null ? 'none' : red ? 'red' : null) /* red: bright, but its BP-RP is kept */, trusted: c.trusted }); }
  const byId = new Map(stars.map((s) => [s.id, s])); const check = fs.readFileSync(at('tmp', 'cos-v2-06', 'tiles-check.bin')); const ids = new BigInt64Array(check.buffer.slice(check.byteOffset, check.byteOffset + 8 * index.counts.stars)); const want = new Set(stars.map((s) => BigInt(s.id))); for (let k = 0; k < ids.length; k += 1) if (want.has(ids[k])) byId.get(String(ids[k])).k = k;
  stars.sort((a, b) => a.g - b.g); const used = stars.filter((s) => s.from === 'bV'); const counts = { matched: best.size, bV: used.length, bright: used.filter((s) => s.why === 'bright').length, range: used.filter((s) => s.why === 'range').length, none: used.filter((s) => s.why === 'none').length, ofThePage: used.filter((s) => s.k !== null).length, red: stars.filter((s) => s.why === 'red').length, byPlace: placed.length, brightWithoutHipparcos: pairs.length, untrusted: stars.filter((s) => !s.trusted).length };
  fs.mkdirSync(at('tmp', 'cos-v2-17'), { recursive: true }); fs.writeFileSync(at('tmp', 'cos-v2-17', 'star-colour.json'), JSON.stringify({ format: STAR_COLOUR_FORMAT, levelsBuiltAt: index.builtAt, rule: COLOUR_RULE, counts, stars }, null, 1)); console.log(JSON.stringify(counts)); console.log(stars.filter((s) => !s.trusted), pairs);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
