// COS-V2-21: the numbers of the menu "Explore", counted in the data and written to src/cosmos-v2/data/interface-facts.json (versioned), so the menu does not read 360 kB to say
// them. Never edited by hand; tests/cos-v2-21-interface.test.js counts them again. Local only, explicitly invoked: node tools/cosmos-v2/build-interface-facts.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hostsOf } from '../../src/cosmos-v2/app/planets.js';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
export const FACTS_FILE = path.join(ROOT, 'src', 'cosmos-v2', 'data', 'interface-facts.json');
/** A file of a local build, by its list. */
const packed = (dir, name) => { const at = path.join(ROOT, 'tmp', dir, 'data'); const { file } = JSON.parse(fs.readFileSync(path.join(at, 'files.json'), 'utf8')).files[name]; return JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(at, file)))); };
export function interfaceFacts() {
  const figures = packed('cos-v2-16', 'constellations.json'); const sky = packed('cos-v2-19', 'sky.json'); if (figures.levelsBuiltAt !== sky.levelsBuiltAt) throw new Error('the two files were made for different sets of stars');
  return { note: 'COS-V2-21: the numbers of the menu "Explore", written by tools/cosmos-v2/build-interface-facts.mjs from the data; never edited by hand', levelsBuiltAt: sky.levelsBuiltAt, constellations: figures.constellations.length, planetHosts: hostsOf(sky.planets.stars).length };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) { const facts = interfaceFacts(); fs.writeFileSync(FACTS_FILE, `${JSON.stringify(facts, null, 2)}\n`); console.log(facts); }
