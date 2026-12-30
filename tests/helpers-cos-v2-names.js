// The names of the stars as the page reads them (tools/cosmos-v2/build-names.mjs, a local build), for the tests that need a star by its name.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const DIR = path.join(fileURLToPath(new URL('../', import.meta.url)), 'tmp', 'cos-v2-20', 'data');
export const hasNames = fs.existsSync(path.join(DIR, 'files.json'));
export const namesData = () => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(DIR, JSON.parse(fs.readFileSync(path.join(DIR, 'files.json'), 'utf8')).files['names.json'].file))));
export const namesOf = async () => namesData().stars;
