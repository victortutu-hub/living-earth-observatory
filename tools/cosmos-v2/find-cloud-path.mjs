// COS-V2-14: the way of the flight "Through a dark cloud", chosen from the dust grid (Edenhofer et al. 2024, the grid the app draws), not by
// hand. Explicitly invoked; writes src/cosmos-v2/data/dark-cloud.json.
//   1. the cloud: in the box of the Ophiuchus complex (galactic longitude 345 to 360, latitude 10 to 25 degrees, 100 to 180 pc), the voxel whose
//      3 x 3 x 3 mean density is the highest;
//   2. the way: a straight line through that voxel. Of 4,000 directions, evenly spread, the one with the most dust in the CORE pc in the middle and the
//      least in the parts before and after it, where the camera starts and ends in the clear; stars must be left beyond the end.
// Usage: node tools/cosmos-v2/find-cloud-path.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GRID_SIZE, agAt, decodeGrid, integrateA0Fine, makeGrid } from '../../src/cosmos-v2/engine/dust-grid.js';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url))); const dir = path.join(ROOT, 'tmp', 'cos-v2-09', 'grid');
export const BOX = Object.freeze({ l: [345, 360], b: [10, 25], pc: [100, 180] }); export const WAY = Object.freeze({ before: 55, core: 30, after: 45, beyond: 90 });
/** The typical star the A_G is said for: BP-RP 1.0 (a star like the Sun is 0.82). */
export const TYPICAL_BP_RP = 1;
export function findPath(g) {
  const { n, size, half, data } = g; const at = (i) => (i + 0.5) * size - half; let best = null;
  for (let z = 1; z < n - 1; z += 1) for (let y = 1; y < n - 1; y += 1) for (let x = 1; x < n - 1; x += 1) {
    const p = [at(x), at(y), at(z)]; const d = Math.hypot(...p); if (d < BOX.pc[0] || d > BOX.pc[1]) continue; const b = (Math.asin(p[2] / d) * 180) / Math.PI; if (b < BOX.b[0] || b > BOX.b[1]) continue; const l = ((Math.atan2(p[1], p[0]) * 180) / Math.PI + 360) % 360; if (l < BOX.l[0] || l > BOX.l[1]) continue;
    let s = 0; for (let k = -1; k <= 1; k += 1) for (let j = -1; j <= 1; j += 1) for (let i = -1; i <= 1; i += 1) s += data[x + i + n * (y + j + n * (z + k))]; if (!best || s > best.s) best = { s, p, l, b, d };
  }
  const on = (dir3, a) => best.p.map((v, i) => v + a * dir3[i]); const N = 4000; let way = null;
  for (let i = 0; i < N; i += 1) {
    const z = 1 - (2 * i + 1) / N; const r = Math.sqrt(1 - z * z); const t = Math.PI * (1 + Math.sqrt(5)) * i; const v = [r * Math.cos(t), r * Math.sin(t), z];
    const c = WAY.core / 2; const from = on(v, -c - WAY.before); const to = on(v, c + WAY.after); if (Math.hypot(...on(v, c + WAY.after + WAY.beyond)) > 290) continue;
    const core = integrateA0Fine(g, on(v, -c), on(v, c), 0.5); const rest = integrateA0Fine(g, from, on(v, -c), 0.5) + integrateA0Fine(g, on(v, c), to, 0.5); const score = core - 2 * rest; if (!way || score > way.score) way = { score, dir: v, from, to, core, rest };
  }
  return { cloud: best, way };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const meta = JSON.parse(fs.readFileSync(path.join(dir, `grid-${GRID_SIZE}.json`), 'utf8')); const g = makeGrid(meta.n, decodeGrid(meta, 'f16', fs.readFileSync(path.join(dir, meta.encodings.f16.file))), meta.half); const { cloud, way } = findPath(g);
  const a0 = integrateA0Fine(g, way.from, way.to); const round = (v) => v.map((x) => Number(x.toFixed(4))); const len = Math.hypot(...way.to.map((v, i) => v - way.from[i]));
  const out = { task: 'COS-V2-14', what: 'the way of the camera through a dark cloud of the Ophiuchus complex, chosen from the dust grid by tools/cosmos-v2/find-cloud-path.mjs', source: 'Edenhofer et al. 2024, 3D dust map', grid: { size: GRID_SIZE, voxelPc: Number(g.size.toFixed(3)) },
    cloud: { at: round(cloud.p), longitudeDeg: Number(cloud.l.toFixed(1)), latitudeDeg: Number(cloud.b.toFixed(1)), distancePc: Number(cloud.d.toFixed(1)) }, from: round(way.from), to: round(way.to), lengthPc: Number(len.toFixed(1)),
    a0: { way: Number(a0.toFixed(2)), core: Number(way.core.toFixed(2)), outside: Number(way.rest.toFixed(2)) }, aG: { way: Number(agAt(TYPICAL_BP_RP, a0, false).toFixed(2)), forBpRp: TYPICAL_BP_RP } };
  fs.writeFileSync(path.join(ROOT, 'src/cosmos-v2/data/dark-cloud.json'), `${JSON.stringify(out, null, 1)}\n`); console.log(JSON.stringify(out, null, 1));
  const prof = []; for (let s = 0; s < len; s += 5) { const p = (a) => way.from.map((v, i) => v + ((way.to[i] - v) * a) / len); prof.push(`${s}:${integrateA0Fine(g, p(s), p(s + 5), 0.5).toFixed(2)}`); } console.log('A0 per 5 pc', prof.join(' ')); console.log('A_G from the Sun to the cloud', agAt(1, integrateA0Fine(g, [0, 0, 0], cloud.p), false).toFixed(2), 'distances from the Sun', Math.hypot(...way.from).toFixed(0), Math.hypot(...way.to).toFixed(0));
}
