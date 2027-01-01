// COS-V2-17b: the stars of v1 (living-cosmos-v1.html) whose BP-RP of Gaia DR4 cannot be used, with their B-V of Hipparcos: assets/cosmos/cosmos-star-colour.json.
// The rule is that of both versions (src/cosmos/cosmos-colour.js colourChoice); the links and the values are those of build-star-colour.mjs (tmp/cos-v2-17/star-colour.json), run first.
// A file of its own, bound by sha256 to the stars-100pc.bin whose indices it uses: no other data file of v1 changes. Local only, explicitly invoked:
//   node tools/cosmos-v2/build-v1-colour.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { COLOUR_FORMAT, createCosmosData } from '../../src/cosmos/cosmos-data.js';
import { createGaiaIds } from '../../src/cosmos/cosmos-ids.js';
import { COLOUR_RULE, colourChoice } from '../../src/cosmos/cosmos-colour.js';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url))); const asset = (f) => fs.readFileSync(path.join(ROOT, 'assets', 'cosmos', f));
const made = JSON.parse(fs.readFileSync(path.join(ROOT, 'tmp', 'cos-v2-17', 'star-colour.json'), 'utf8')); if (JSON.stringify(made.rule) !== JSON.stringify(COLOUR_RULE)) throw new Error('run tools/cosmos-v2/build-star-colour.mjs first');
const meta = JSON.parse(asset('cosmos-meta.json')); const bin = asset('stars-100pc.bin'); const starsSha256 = createHash('sha256').update(bin).digest('hex'); if (starsSha256 !== meta.binary.files['stars-100pc'].sha256) throw new Error('stars-100pc.bin is not the one of cosmos-meta.json');
const data = createCosmosData(meta, bin); const total = data.starCount(); const ids = createGaiaIds(asset('cosmos-ids.bin'), total); const byId = new Map(made.stars.filter((s) => s.from === 'bV').map((s) => [s.id, s])); const stars = []; const counts = { bright: 0, range: 0, none: 0 };
for (let i = 0; i < total; i += 1) { const s = byId.get(ids.at(i)); if (!s) continue; const star = data.starAt(i); if (star.colorSource === 'bV') continue; const pick = colourChoice({ g: star.gMag, bpRp: star.bpRp, bV: s.bV }); if (pick.from !== 'bV') { console.log('left out: the values kept in v1 do not ask for it', i, s.hip, star.gMag, star.bpRp); continue; } counts[pick.why ?? 'none'] += 1; stars.push([i, s.bV, s.hip]); }
const head = { format: COLOUR_FORMAT, note: 'Stars whose BP-RP of Gaia DR4 is not used for their colour and temperature (src/cosmos/cosmos-colour.js colourChoice): [index in stars-100pc.bin, B-V, HIP].', rule: COLOUR_RULE, starsSha256, counts: { stars: stars.length, ...counts },
  source: 'B-V: ESA 1997, The Hipparcos and Tycho Catalogues (VizieR I/239). Links from Hipparcos to Gaia DR4: the ESA archive; Kervella et al. 2022 (VizieR J/A+A/657/A7).', builtBy: 'tools/cosmos-v2/build-v1-colour.mjs' };
fs.writeFileSync(path.join(ROOT, 'assets', 'cosmos', 'cosmos-star-colour.json'), `${JSON.stringify({ ...head, stars: 0 }, null, 1).replace(/"stars": 0\n\}$/, `"stars": [\n${stars.map((s) => JSON.stringify(s)).join(',\n')}\n ]\n}`)}\n`); console.log(JSON.stringify(head.counts), total);
