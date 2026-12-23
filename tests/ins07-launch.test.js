// INS-07: the launch branch of "Inside the Sun". The interior is on by default (tests/ins02: no flag); the Sun's modules
// carry a new ?v= token, one URL per file (tools/check-import-urls.mjs); the corona band is named for what covers it; the
// rotation periods are sidereal; the HMI source and its sets are recorded in the data JSON, not in code.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createSunInteriorModel } from '../src/sun/sun-interior-model.js';
import { createInteriorFacts } from '../src/sun/sun-interior-facts.js';
import { INTERIOR_DATA_URL } from '../src/sun/sun-interior-controller.js';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const text = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const TOKEN = 'ins07';
const SUN = 'src/sun';
const data = JSON.parse(text('src/sun/data/sun-interior.json'));

const jsFiles = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? jsFiles(`${dir}/${e.name}`) : e.name.endsWith('.js') ? [`${dir}/${e.name}`] : []));
const specifiers = (src) => [...src.matchAll(/(?:from\s*|(?<!typeof )import\()'([^']+)'/g)].map((m) => m[1]);

describe('INS-07 cache bust: one token for the Sun', () => {
  it('the page links its module and stylesheet with ?v=ins07', () => {
    const html = text('living-sun.html');
    expect(html).toContain(`./src/sun/living-sun-module.js?v=${TOKEN}`);
    expect(html).toContain(`./styles/sun.css?v=${TOKEN}`);
    expect(html).not.toMatch(/sunLot96/);
  });

  it('every import between Sun modules carries ?v=ins07, except the files also imported from outside src/sun', () => {
    const outside = new Set();
    for (const file of jsFiles('src').filter((f) => path.posix.dirname(f) !== SUN)) {
      for (const spec of specifiers(text(file))) {
        const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), spec.split('?')[0]));
        if (path.posix.dirname(target) === SUN) outside.add(path.posix.basename(target));
      }
    }
    // Imported by src/gateway/sun-flight.js and src/atlas (not touched here): one URL per file keeps them without a token.
    expect([...outside].sort()).toEqual(['helioviewer-client.js', 'living-sun-atlas-module.js', 'solar-disc-geometry.js', 'sun-imagery-draw.js', 'sun-imagery-geometry.js']);
    let versioned = 0;
    for (const file of jsFiles(SUN).filter((f) => path.posix.dirname(f) === SUN)) {
      for (const spec of specifiers(text(file)).filter((s) => s.startsWith('./'))) {
        const [name, query] = spec.slice(2).split('?');
        if (outside.has(name)) expect(query, `${file}: ${spec}`).toBeUndefined();
        else { expect(query, `${file}: ${spec}`).toBe(`v=${TOKEN}`); versioned += 1; }
      }
    }
    expect(versioned).toBeGreaterThan(40);
  });

  it('the interior data is asked for with the same token', () => {
    expect(INTERIOR_DATA_URL).toMatch(new RegExp(`/src/sun/data/sun-interior\\.json\\?v=${TOKEN}$`));
  });

  it('sw.js: the shell cache is renamed (the old one is deleted on activate); it lists no Sun module', () => {
    const sw = text('sw.js');
    expect(sw).toContain("const SHELL_CACHE = 'lea-shell-v2';");
    expect(sw).not.toMatch(/lea-shell-v1|living-sun|src\/sun/);
  });
});

describe('INS-07 texts', () => {
  const facts = createInteriorFacts(data, createSunInteriorModel(data));

  it('the band between the SDO field and the C2 occulter says what does not cover it', () => {
    const draw = text('src/sun/sun-imagery-draw.js');
    expect(draw).toContain("label('middle corona · not covered by SDO or C2', ");
    expect(draw).not.toContain('gap · no data');
  });

  it('the rotation periods are sidereal (the HMI inversions give Ω relative to the stars)', () => {
    const rows = Object.fromEntries(facts.shell(4, { rotation: true }).rows);
    expect(rows['Ω at the equator']).toMatch(/ nHz · sidereal period \d+\.\d days/);
    expect(rows['Ω at 60°']).toMatch(/ nHz · sidereal period \d+\.\d days/);
    expect(rows.Period).toBe('sidereal (relative to the stars): 1 / (Ω × 86 400 s)');
  });
});

describe('INS-07 HMI sources in the data JSON', () => {
  const source = data.rotation.source;

  it('the series, its documentation, the list query and the file base are in the JSON', () => {
    expect(source.series).toBe('hmi.V_sht_2drls');
    expect(source.doc).toBe('http://jsoc.stanford.edu/HMI/Global_products.html');
    expect(source.list).toBe('http://jsoc.stanford.edu/cgi-bin/ajax/jsoc_info?ds=hmi.V_sht_2drls[][][][138240][36]&op=rs_list&key=T_START,LMIN,LMAX,NDT,NACOEFF,RADEXP,LATEXP,TAG,VERSION,QUALITY&seg=rot,err,mesh');
    expect(source.fileBase).toBe('http://jsoc.stanford.edu');
    expect(source.selection).toMatchObject({ NDT: 138240, NACOEFF: 36 });
  });

  it('the 83 sets, 2010-2026, agree with the summary recorded before (count, first, last, versions, rot.2d hashes)', () => {
    const sets = source.setList;
    expect(sets).toHaveLength(source.sets);
    expect(sets).toHaveLength(83);
    expect(sets[0].tStart).toBe(source.firstStart);
    expect(sets.at(-1).tStart).toBe(source.lastStart);
    expect([sets[0].tStart.slice(0, 4), sets.at(-1).tStart.slice(0, 4)]).toEqual(['2010', '2026']);
    expect([...new Set(sets.map((s) => s.version))]).toEqual(source.version);
    expect([...new Set(sets.map((s) => s.quality))]).toEqual(source.quality);
    const rotHashes = crypto.createHash('sha256').update(sets.map((s) => s.files['rot.2d'].sha256).join('\n')).digest('hex');
    expect(rotHashes).toBe(source.rotFilesSha256);
    expect(sets.reduce((sum, s) => sum + Object.values(s.files).reduce((a, f) => a + f.bytes, 0), 0)).toBe(source.downloadedBytes);
  });

  it('the build tool holds no HMI source of its own: it reads the JSON', () => {
    const tool = text('tools/build-sun-interior.mjs');
    expect(tool).not.toMatch(/jsoc_info\?ds=|export const HMI|fileBase: 'http/);
    expect(tool).toContain("const hmiSource = () => JSON.parse(fs.readFileSync(DATA_JSON, 'utf8')).rotation.source;");
  });
});
