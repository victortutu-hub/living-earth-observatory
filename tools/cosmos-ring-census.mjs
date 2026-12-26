// COS-V2-07c: the census of the rings on ALL the probe stars (the level format, tmp/cos-v2-06; local probe data, not versioned).
// Local only, explicitly invoked. Decodes every star as the probe does (probe-levels.js levelStarSink -> probe-tiles.js putStar)
// and applies the probe's own rules: the ring when a measurement is missing (probe-select.js missingOf -> probe-math.js
// missingMeasurements); the light of the certainty drawing (probe-math.js certaintyStyle, the choice the shader makes).
// Fails (exit 1) when any star would get a fixed stand-in light, or when a star without magnitude or distance error has no ring.
//
// Usage: node --max-old-space-size=8000 tools/cosmos-ring-census.mjs   -> prints JSON, writes tmp/cos-v2-07c/ring-census.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readLevelsFiles } from './cosmos-tiles-build.mjs';
import { RECORD_BYTES, levelStarSink } from '../src/lab/cosmos-probe/probe-levels.js';
import { starArrays, starTables } from '../src/lab/cosmos-probe/probe-tiles.js';
import { certaintyStyle } from '../src/lab/cosmos-probe/probe-math.js';
import { missingOf } from '../src/lab/cosmos-probe/probe-select.js';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const OUT = path.join(ROOT, 'tmp', 'cos-v2-07c');

/** The census of decoded star arrays: rings, lights, problems. keyOf: k -> name of a star not from Gaia. */
export function ringCensus(stars, count, keyOf = new Map()) {
  const rings = []; const light = { own: 0, none: 0, other: 0 }; const problems = [];
  for (let k = 0; k < count; k += 1) {
    const missing = missingOf(stars, k);
    const style = certaintyStyle({ magnitudeKnown: stars.absG[k] < 90, uncertaintyKnown: stars.colour[k * 4 + 3] > 0 });
    if (style.light === 'own') light.own += 1; else if (style.light === 'none') light.none += 1; else { light.other += 1; problems.push(`star ${k}: light ${style.light}`); }
    if (stars.absG[k] >= 90 && style.light !== 'none') problems.push(`star ${k}: no magnitude, light ${style.light}`);
    if (missing.length !== (style.ring ? style.missing.length : 0)) problems.push(`star ${k}: ring rule disagrees`);
    if (missing.length) rings.push({ k, key: keyOf.get(k) ?? null, missing });
  }
  return { stars: count, rings: rings.length, ringStars: rings, light, fixedLight: light.other, problems, pass: problems.length === 0 };
}

function main() {
  const { index, packs } = readLevelsFiles(path.join(ROOT, 'tmp', 'cos-v2-06'));
  const out = starArrays(index.counts.stars);
  const sink = levelStarSink(index, out, starTables(() => [0.5, 0.5, 0.5]));
  index.blocks.forEach((b, i) => { const buf = packs[b.pack]; sink.put(i, 0, new Uint8Array(buf.buffer, buf.byteOffset + b.starsOffset, b.count * RECORD_BYTES)); });
  const keyOf = new Map((index.nonGaia ?? []).map((e) => [sink.firsts[e.block] + e.index, e.key]));
  const census = ringCensus(out, index.counts.stars, keyOf);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'ring-census.json'), `${JSON.stringify(census, null, 1)}\n`);
  console.log(JSON.stringify(census, null, 1));
  if (!census.pass) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
