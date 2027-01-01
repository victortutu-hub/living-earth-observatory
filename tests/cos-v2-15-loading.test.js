// COS-V2-15: the weight of the page and its start: a flight that fails gives the camera back; parts of files, stopped at the first 200; the files under the
// hash of their content (never a new list with an old file); the compact maps, points and stars; the marks; the messages; the number of stars while moving.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFlightPlayer, within } from '../src/cosmos-v2/app/flight-player.js';
import { SLOWER, openingFlight, starFlight, waypoints } from '../src/cosmos-v2/app/flights.js';
import { OPENING, cameraOf } from '../src/cosmos-v2/app/opening.js';
import { DataChanged, FILES_FORMAT, createDataFiles, unpack } from '../src/cosmos-v2/app/data-files.js';
import { RangeRefused, fetchRange } from '../src/cosmos-v2/engine/range-fetch.js';
import { coarser, decodeMap, decodePoints, encodeMap, encodePoints, joinParts, packCodes, pointArrays, skyName, splitParts, textureOf, unpackCodes } from '../src/cosmos-v2/engine/sky-maps.js';
import { TIER_STARS_FORMAT, createTierStars, cubeFile } from '../src/cosmos-v2/engine/tier-stars.js';
import { RECORD_BYTES, createLevelLoader, levelStarSink } from '../src/cosmos-v2/engine/levels.js';
import { starArrays, starTables } from '../src/cosmos-v2/engine/tiles.js';
import { tierOfDistance } from '../src/cosmos-v2/engine/tiers.js';
import { MOVING, createMovingBudget } from '../src/cosmos-v2/engine/star-budget.js';
import { lumaOf } from '../src/cosmos-v2/engine/light.js';
import { legendTexts } from '../src/cosmos-v2/app/legend.js';
import * as v2Light from '../src/cosmos-v2/engine/v1-light.js';
import * as v1Scene from '../src/cosmos/cosmos-scene.js';
import { HASHED, createLaunchServer } from '../tools/cosmos-v2/launch-server.mjs';
import { createDevServer } from '../tools/dev-server.mjs';
import { isExcluded } from '../tools/build-deploy.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url)); const at = (p) => path.join(ROOT, p); const text = (p) => fs.readFileSync(at(p), 'utf8');
const fovDeg = 45; const from = { ...cameraOf(OPENING), fovDeg }; const star = starFlight({ from, star: { at: [12, -15, 6], absG: 5, name: 'A' }, neighbours: [], free: { left: -1, right: 0.7, bottom: -0.6, top: 0.6 }, fovDeg }); const opening = openingFlight({ fovDeg });
const later = (ms, v) => new Promise((r) => { setTimeout(() => r(v), ms); }); const never = () => new Promise(() => {});
let seed = 15; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };

describe('COS-V2-15 a flight that cannot go on gives the camera back', () => {
  function stage(hooks = {}, { reduced = false, limit = 40, wait = 20 } = {}) {
    const log = []; const player = createFlightPlayer({ reduced: () => reduced, begin: () => log.push('begin'), cut: async () => log.push('cut'), ahead: async () => log.push('ahead'), reveal: async () => log.push('reveal'), place: () => {}, arrive: () => log.push('arrive'), release: () => log.push('release'), fail: (f, p, e) => log.push(['fail', e.message]), end: () => log.push('end'), ...hooks }, { limit, wait: () => later(wait) }); return { log, player };
  }
  const closed = (s, how) => { expect(s.player.active).toBeNull(); expect(s.player.frame(1)).toBe(false); expect(s.log.at(-1)).toBe('end'); expect(s.log.filter((x) => x === 'end')).toHaveLength(1); if (how) expect(s.log.at(-2)).toEqual(how); };
  it('a request that fails before the start', async () => { const s = stage({ ahead: () => Promise.reject(new Error('HTTP 503')) }); expect(await s.player.start(star)).toBe('failed'); closed(s, ['fail', 'HTTP 503']); });
  it('each step that throws, at once or later', async () => {
    for (const step of ['cut', 'ahead', 'reveal']) for (const reduced of [false, true]) { const s = stage({ [step]: () => { throw new Error('no'); } }, { reduced }); expect(await s.player.start({ ...star, cut: true })).toBe('failed'); closed(s, ['fail', 'no']); }
  });
  it('a picture that is never read back: a limit, not a wait for ever', async () => { for (const step of ['cut', 'reveal']) { const s = stage({ [step]: never }); expect(await s.player.start({ ...star, cut: true })).toBe('failed'); closed(s); expect(s.log.at(-2)[1]).toMatch(/did not come within/); } const j = stage({ ahead: never }, { reduced: true }); expect(await j.player.start(star)).toBe('failed'); closed(j); });
  it('Stop, and the drag of the visitor, while it waits: at once, whatever comes later', async () => {
    for (const atOnce of [false, true]) for (const step of ['cut', 'ahead', 'reveal']) { let come; const s = stage({ [step]: () => new Promise((r) => { come = r; }) }, { limit: 1000, wait: 1000 }); const p = s.player.start({ ...star, cut: true }); await later(1); s.player.stop({ atOnce }); closed(s, 'release'); come(); expect(await p).toBe('interrupted'); closed(s, 'release'); }
    const o = stage({ ahead: never }); const p = o.player.start({ ...opening, cut: false }); o.player.stop(); closed(o, 'arrive'); expect(await p).toBe('interrupted'); // the opening ends at the opening
  });
  it('a frame that cannot be drawn', async () => { let n = 0; const s = stage({ place: () => { n += 1; if (n === 3) throw new Error('lost'); } }); await s.player.start(star); for (let t = 0; t < 100; t += 16) s.player.frame(t); closed(s, ['fail', 'lost']); });
  it('one that fails late does not touch the flight that replaced it', async () => { let no; let first = true; const s = stage({ ahead: () => { if (!first) return Promise.resolve(); first = false; return new Promise((_, r) => { no = r; }); } }); const a = s.player.start(star); const b = s.player.start(star); no(new Error('late')); expect(await a).toBe('replaced'); expect(await b).toBe('started'); expect(s.player.flying).toBe(true); });
  it('200 flights, some failing, some stopped at a moment of chance (fixed seed): none stays', async () => {
    let stuck = 0; const chance = () => { const v = rnd(); return v < 0.1 ? Promise.reject(new Error('x')) : v < 0.15 ? never() : later(Math.floor(3 * rnd())); };
    await Promise.all(Array.from({ length: 200 }, async (_, i) => { const s = stage({ cut: chance, ahead: chance, reveal: chance }, { reduced: rnd() < 0.2, limit: 15, wait: 8 }); const p = s.player.start({ ...star, cut: i % 2 === 0 }); if (rnd() < 0.5) { await later(Math.floor(10 * rnd())); s.player.stop({ atOnce: rnd() < 0.5 }); } await p; let t = 0; while (s.player.active && t < 20000) { s.player.frame(t); t += 50; } if (s.player.active || s.log.at(-1) !== 'end') stuck += 1; })); expect(stuck).toBe(0);
  });
  it('the opening waits only for its first part, and flies at its own speed while the rest comes', async () => { const asked = []; const s = stage({ ahead: (p) => { asked.push(p.length); return asked.length === 1 ? Promise.resolve() : never(); } }); expect(await s.player.start({ ...opening, first: 0.25 })).toBe('started'); const all = waypoints(opening).length; expect(asked).toEqual([Math.ceil(all / 4), all]); expect(s.player.active.late).toBe(false); expect(SLOWER).toBeGreaterThan(1); });
  it('within: the value, or what did not come', async () => { expect(await within(later(1, 7), 50, 'it')).toBe(7); await expect(within(never(), 5, 'the picture')).rejects.toThrow('the picture did not come'); });
});

describe('COS-V2-15 parts of files', () => {
  const answer = (status, body, headers = {}) => ({ status, headers: new Headers(headers), arrayBuffer: vi.fn(async () => body) }); const control = { assertNetworkAllowed() {} };
  it('206: the part; the cache of the browser is used', async () => { const seen = []; const buf = await fetchRange('http://x/a', 4, 8, { control, fetchImpl: async (u, o) => { seen.push(o); return answer(206, new ArrayBuffer(4), { 'content-range': 'bytes 4-7/100' }); } }); expect(buf.byteLength).toBe(4); expect(seen[0].headers.Range).toBe('bytes=4-7'); expect(seen[0].cache).toBe('default'); });
  it('200: the request is stopped before its body', async () => { let signal; const res = answer(200, new ArrayBuffer(1e6)); await expect(fetchRange('http://x/a', 0, 4, { control, fetchImpl: async (u, o) => { signal = o.signal; return res; } })).rejects.toBeInstanceOf(RangeRefused); expect(signal.aborted).toBe(true); expect(res.arrayBuffer).not.toHaveBeenCalled(); });
  it('another part than asked is refused, a short one is a mismatch, a 5xx is asked for once more, a 404 is not', async () => {
    await expect(fetchRange('u', 0, 4, { control, fetchImpl: async () => answer(206, new ArrayBuffer(4), { 'content-range': 'bytes 8-11/100' }) })).rejects.toBeInstanceOf(RangeRefused); await expect(fetchRange('u', 0, 4, { control, fetchImpl: async () => answer(206, new ArrayBuffer(3)) })).rejects.toMatchObject({ mismatch: true });
    let n = 0; await fetchRange('u', 0, 4, { control, pause: 1, fetchImpl: async () => { n += 1; return n === 1 ? answer(503) : answer(206, new ArrayBuffer(4)); } }); expect(n).toBe(2); n = 0; await expect(fetchRange('u', 0, 4, { control, pause: 1, fetchImpl: async () => { n += 1; return answer(404); } })).rejects.toMatchObject({ status: 404 }); expect(n).toBe(1);
  });
  it('against a real server without Range: a file of 40 MB is not downloaded', async () => {
    const dir = at('tmp/cos-v2-15/test-range'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'big.bin'), Buffer.alloc(40e6)); const server = await createDevServer({ root: dir, port: 0 }); server.noRange = true; let sent = 0; server.on('connection', (s) => { s.on('close', () => { sent += s.bytesWritten; }); });
    try { const url = `http://127.0.0.1:${server.address().port}/big.bin`; await expect(fetchRange(url, 0, 100, { control })).rejects.toBeInstanceOf(RangeRefused); server.closeAllConnections(); await later(50); expect(sent).toBeLessThan(20e6); server.noRange = false; expect((await fetchRange(url, 0, 100, { control })).byteLength).toBe(100); } finally { server.closeAllConnections(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('COS-V2-15 the files under the hash of their content', () => {
  const base = new URL('http://x/data/'); const gz = (s) => { const b = zlib.gzipSync(s); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
  const listOf = (build, name = 'a') => ({ format: FILES_FORMAT, build, files: { 'a.json': { file: `${name}.gz.bin`, bytes: 9, raw: 7 }, 'p.bin': { file: `p-${build}.bin`, bytes: 100 } } });
  function world({ lists, bodies, range }) { const asked = []; let n = 0; const read = async (url, type, o = {}) => { const f = url.pathname.split('/').pop(); asked.push([f, o.cache ?? null]); if (f === 'files.json') { const l = lists[Math.min(n, lists.length - 1)]; n += 1; return l; } const b = bodies[f]; if (!b) throw Object.assign(new Error('gone'), { cause: { status: 404 } }); return typeof b === 'function' ? b() : b; }; return { asked, files: createDataFiles({ base, read, range }) }; }
  it('a whole file: unpacked, its length checked; not packed: as it is', async () => { const w = world({ lists: [listOf('1')], bodies: { 'a.gz.bin': gz('{"v":1}') } }); expect(await w.files.json('a.json')).toEqual({ v: 1 }); expect(w.asked[0]).toEqual(['files.json', 'no-cache']); const plain = new TextEncoder().encode('{"v":1}').buffer; expect(await unpack(plain)).toBe(plain); });
  it('a file that is gone: the list is read again once; nothing used yet: the new one is taken', async () => { const w = world({ lists: [listOf('1', 'old'), listOf('2', 'new')], bodies: { 'new.gz.bin': gz('{"v":2}') } }); expect(await w.files.json('a.json')).toEqual({ v: 2 }); expect(w.asked.filter(([f]) => f === 'files.json')).toEqual([['files.json', 'no-cache'], ['files.json', 'reload']]); });
  it('never a new list with an old file: something was used already, so it is said', async () => { const w = world({ lists: [listOf('1', 'a'), listOf('2', 'a')], bodies: { 'a.gz.bin': gz('{"v":1}') }, range: async () => { throw Object.assign(new Error('HTTP 404'), { status: 404 }); } }); await w.files.json('a.json'); await expect(w.files.range('p.bin', 0, 4)).rejects.toBeInstanceOf(DataChanged); await expect(w.files.range('p.bin', 0, 4)).rejects.toBeInstanceOf(DataChanged); expect(w.asked.filter(([f]) => f === 'files.json')).toHaveLength(2); });
  it('the same list and still wrong: asked for once more past the cache, then the error', async () => { const w = world({ lists: [listOf('1')], bodies: { 'a.gz.bin': gz('{"v":12345}') } }); await expect(w.files.json('a.json')).rejects.toThrow(/a\.json: 11 bytes instead of 7/); expect(w.asked.filter(([f]) => f === 'a.gz.bin')).toEqual([['a.gz.bin', null], ['a.gz.bin', 'reload']]); });
  it('a server without Range is asked once, said once', async () => { let n = 0; let said = 0; const files = createDataFiles({ base, read: async () => listOf('1'), range: async () => { n += 1; throw new RangeRefused('p'); }, onRefused: () => { said += 1; } }); expect(files.ranges).toBeNull(); for (let i = 0; i < 3; i += 1) await expect(files.range('p.bin', 0, 4)).rejects.toBeInstanceOf(RangeRefused); expect([n, said, files.ranges]).toEqual([1, 1, false]); });
  it('the getter: the address says which file; a range stays a range', async () => { const got = []; const w = world({ lists: [listOf('1')], bodies: { 'a.gz.bin': gz('{"v":1}') }, range: async (u, a, b) => { got.push([u.pathname, a, b]); return new ArrayBuffer(b - a); } }); expect(await w.files.get('k', new URL('http://x/elsewhere/a.json'), 'json')).toEqual({ v: 1 }); await w.files.get('k', new URL('http://x/other/p.bin'), 'arrayBuffer', { headers: { Range: 'bytes=8-15' } }); expect(got).toEqual([['/data/p-1.bin', 8, 16]]); });
  it('the servers for the measurements: a hashed name is kept for a year, any other is asked for again', async () => {
    expect(HASHED.test('data/points.0123456789abcdef.gz.bin')).toBe(true); expect(HASHED.test('data/files.json')).toBe(false); const dir = at('tmp/cos-v2-15/test-launch'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'p.0123456789abcdef.bin'), Buffer.alloc(10)); fs.writeFileSync(path.join(dir, 'files.json'), '{}'); const s = await createLaunchServer({ root: dir, port: 0 });
    try { const u = `http://127.0.0.1:${s.address().port}/`; expect((await fetch(`${u}p.0123456789abcdef.bin`)).headers.get('cache-control')).toMatch(/immutable/); const l = await fetch(`${u}files.json`); expect(l.headers.get('cache-control')).toBe('no-cache'); expect(l.headers.get('etag')).toBeTruthy(); } finally { s.closeAllConnections(); s.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('COS-V2-15 the compact background', () => {
  const nside = 8; const n = 12 * nside * nside; const map = () => { const rgb = [0, 1, 2].map(() => new Float64Array(n)); for (let c = 0; c < n; c += 1) { if (c % 50 === 7) continue; const y = 10 ** (6 * rnd() - 5); const r = 0.5 + rnd(); const b = 0.5 + rnd(); rgb[0][c] = y * r; rgb[1][c] = y; rgb[2][c] = y * b; } return rgb; }; const light = (m) => m[0].reduce((s, _, c) => s + lumaOf(m[0][c], m[1][c], m[2][c]), 0);
  it('codes there and back, also over the ends', () => { const c = Uint16Array.of(0, 65535, 0, 1, 40000, 3, 65535, 65535); expect(Array.from(unpackCodes(packCodes(c)))).toEqual(Array.from(c)); });
  it('a map: every cell and channel within 0.35 %, the faint ones as the bright ones, no light stays none, the total exact; a file of parts', () => { const rgb = map(); const e = encodeMap(rgb); const { head, parts } = splitParts(joinParts({ map: e.head }, e.parts).buffer); const d = decodeMap(head.map, parts); for (let k = 0; k < 3; k += 1) for (let c = 0; c < n; c += 1) { if (rgb[k][c] === 0) expect(d[k][c]).toBe(0); else expect(Math.abs(d[k][c] / rgb[k][c] - 1)).toBeLessThan(0.0035); } expect(light(d) / light(rgb)).toBeCloseTo(1, 12); });
  it('one level smaller: the same light', () => { const rgb = map(); expect(light(coarser(rgb)) / light(rgb)).toBeCloseTo(1, 12); const t = textureOf(rgb, nside, [[1, 0, 0], [0, 1, 0], [0, 0, 1]], 16, 8); expect(t.data).toHaveLength(16 * 8 * 4); expect(t.cellSr).toBeCloseTo((4 * Math.PI) / n, 12); });
  it('the points: the direction within 20 arcsec, G within 0.0003 mag, the very colour and tier', () => {
    const list = Array.from({ length: 500 }, () => { const z = 2 * rnd() - 1; const a = 2 * Math.PI * rnd(); const s = Math.sqrt(1 - z * z); return { dir: [s * Math.cos(a), s * Math.sin(a), z], g: -1 + 11 * rnd(), rgb: [255, Math.floor(rnd() * 3), 9], tier: [0, 1, 2, 255][Math.floor(4 * rnd())] }; }).sort((a, b) => a.g - b.g); const colours = [...new Set(list.map((p) => p.rgb.join(',')))]; const out = pointArrays(500); decodePoints(encodePoints(list, new Map(colours.map((c, i) => [c, i]))), Uint8Array.from(colours.flatMap((c) => c.split(',').map(Number))), out, 0);
    list.forEach((p, i) => { const off = Math.hypot(...p.dir.map((v, k) => v - out.dir[3 * i + k])); expect(off * 206265).toBeLessThan(20); expect(Math.abs(out.absG[i] + 10 - p.g)).toBeLessThan(3e-4); expect([...out.colour.subarray(4 * i, 4 * i + 4)]).toEqual([...p.rgb, 0]); expect(out.tier[i]).toBe(p.tier); });
  });
  it('the name of a map', () => { expect([skyName([true, false, false], [100, 200, 300]), skyName([true, true, true], [100, 200, 300]), skyName([false, false, false], [100, 200, 300])]).toEqual(['100', '100-200-300', 'none']); });
  const has = fs.existsSync(at('tmp/cos-v2-15/encodings.json'));
  it.skipIf(!has)('on the real sky: the first picture holds the light of the whole sky, once', () => { const f = JSON.parse(text('tmp/cos-v2-15/encodings.json')).first; expect(Math.abs(f.error)).toBeLessThan(1e-6); expect(f.pointsLight).toBeGreaterThan(0); expect(f.laterPointsInTheMap).toBeGreaterThan(0); });
});

describe('COS-V2-15 the stars of the first tier alone', () => {
  const blk = (center, count) => ({ kind: 'leaf', center, half: 60, count, protected: 0, pack: 0, offset: 0, starsOffset: 0, lightBytes: 0, levels: [0, count] }); const index = { builtAt: 'x', blocks: [blk([60, 60, 60], 40), blk([-60, 60, -60], 9)], packs: [{ file: 'p', bytes: 1 }] };
  const colourOf = () => [1, 1, 1]; const make = () => { const out = starArrays(49); return { out, sink: levelStarSink(index, out, starTables(colourOf)) }; };
  const records = index.blocks.map((b) => Uint8Array.from({ length: b.count * RECORD_BYTES }, () => Math.floor(254 * rnd()))); const all = make(); records.forEach((r, b) => all.sink.put(b, 0, r)); const inside = (k) => tierOfDistance(Math.hypot(...all.out.position.subarray(3 * k, 3 * k + 3))) === 0;
  const packed = records.map((r, b) => { const first = b ? 40 : 0; const n = index.blocks[b].count; const bits = new Uint8Array(Math.ceil(n / 8)); const kept = []; for (let i = 0; i < n; i += 1) if (inside(first + i)) { bits[i >> 3] |= 1 << (i & 7); kept.push(...r.subarray(i * RECORD_BYTES, (i + 1) * RECORD_BYTES)); } return { bits, kept: Uint8Array.from(kept) }; });
  it('the same stars at the same numbers; the others without light and outside the tier', () => { const some = make(); packed.forEach((p, b) => some.sink.putSome(b, p.bits, p.kept)); let there = 0; for (let k = 0; k < 49; k += 1) { if (inside(k)) { there += 1; expect(some.out.absG[k]).toBe(all.out.absG[k]); expect([...some.out.position.subarray(3 * k, 3 * k + 3)]).toEqual([...all.out.position.subarray(3 * k, 3 * k + 3)]); expect([...some.out.dust.subarray(3 * k, 3 * k + 3)]).toEqual([...all.out.dust.subarray(3 * k, 3 * k + 3)]); } else { expect(some.out.absG[k]).toBeGreaterThan(90); expect(tierOfDistance(Math.hypot(...some.out.position.subarray(3 * k, 3 * k + 3)))).toBeGreaterThan(0); } } expect(there).toBeGreaterThan(5); expect(there).toBeLessThan(49); });
  it('what the packs brought before is kept', () => { const some = make(); some.sink.put(0, 0, records[0].subarray(0, 10 * RECORD_BYTES)); some.sink.putSome(0, packed[0].bits, packed[0].kept, 10); for (let k = 0; k < 10; k += 1) expect(some.out.absG[k]).toBe(all.out.absG[k]); });
  it('one file per cube, read whole, each once; a file of another length is refused; stars of another build are refused', async () => {
    const meta = { format: TIER_STARS_FORMAT, levelsBuiltAt: 'x', recordBytes: RECORD_BYTES, cubes: packed.map((p, b) => ({ block: b, stars: p.kept.length / RECORD_BYTES })) }; const files = new Map(packed.map((p, b) => [cubeFile(b), Uint8Array.from([...p.bits, ...p.kept])]));
    const asked = []; const some = make(); const t = createTierStars({ meta, index, whole: async (f) => { asked.push(f); return files.get(f).slice().buffer; }, put: (b, bits, r) => some.sink.putSome(b, bits, r) }); await Promise.all([t.ensure([1, 0]), t.ensure([0])]); await t.ensure([0, 1]); expect(asked.sort()).toEqual(['stars-100-0.bin', 'stars-100-1.bin']); expect([...t.held].sort()).toEqual([0, 1]); for (let k = 0; k < 49; k += 1) if (inside(k)) expect(some.out.absG[k]).toBe(all.out.absG[k]);
    const short = createTierStars({ meta, index, whole: async () => new ArrayBuffer(5), put() {} }); await expect(short.ensure([0])).rejects.toThrow(/stars-100-0\.bin: 5 bytes/); await expect(short.ensure([0])).rejects.toThrow(/5 bytes/); expect(() => createTierStars({ meta: { ...meta, levelsBuiltAt: 'y' }, index, whole() {}, put() {} })).toThrow(/another set of stars/);
  });
  it('the loader of the packs starts from what is known of the server', async () => { const whole = []; const l = createLevelLoader({ index: { blocks: [blk([0, 0, 0], 4)], packs: [{ file: 'p', bytes: 44 }] }, fetchRange: async () => { throw new Error('asked for a range'); }, fetchWhole: async (f) => { whole.push(f); return new ArrayBuffer(44); }, onLight() {}, onRecords() {}, known: () => 'whole' }); await l.ensure(new Map([[0, { stars: 4, light: false }]])); expect(whole).toEqual(['p']); });
});

describe('COS-V2-15 the marks, the messages, the start', () => {
  const main = text('src/cosmos-v2/app/main.js'); const page = text('living-cosmos-v2.html');
  it('the ring means a missing measurement and nothing else: the Sun and the chosen star have four corners, which the legend explains', () => { expect(main.match(/ corners\(ctx, chosen\.x/g)).toHaveLength(1); expect(main).toMatch(/sunMark\(ctx, /); expect(text('src/cosmos-v2/app/sun-mark.js')).toMatch(/ corners\(ctx, sun\.x/); expect(main).not.toMatch(/ctx\.arc\([^)]*\); ctx\.stroke\(\)/); const t = legendTexts({ dustMode: 'camera' }); expect(t.rows.map((r) => r.kind)).toEqual(['sharp', 'soft', 'ring', 'corners']); expect(t.rows[2].text).toMatch(/measurement is missing/); expect(t.rows[3].text).toMatch(/Sun, or the star you chose/); });
  it('“Through a dark cloud” is not in the menu; its flight is kept', () => { expect(page).not.toMatch(/dark cloud</); expect(main).toMatch(/name === 'cloud'/); expect(fs.existsSync(at('src/cosmos-v2/data/dark-cloud.json'))).toBe(true); });
  it('the large message only when no sky was drawn', () => { expect(main.match(/The sky could not be drawn/g)).toHaveLength(1); expect(main).toMatch(/if \(state\.skyDrawn\) \{ state\.status = 'ready'; tell\(/); });
  it('v2 takes four numbers of v1 without its drawing code', () => { for (const k of ['BRIGHTNESS', 'HALO', 'POINT_PX', 'DISC_LIGHT']) expect(v2Light[k]).toEqual(v1Scene[k]); for (const f of fs.readdirSync(at('src/cosmos-v2/engine')).filter((x) => x.endsWith('.js'))) expect(text(`src/cosmos-v2/engine/${f}`)).not.toMatch(/from '[^']*cosmos-scene\.js'/); });
  it('the first picture is asked for without the drawing code', () => { const seen = new Set(); const walk = (f) => { if (seen.has(f)) return; seen.add(f); for (const m of text(f).matchAll(/^import .*?from '(\.[^']+)'/gm)) walk(path.posix.join(path.posix.dirname(f), m[1])); }; walk('src/cosmos-v2/app/start-data.js'); walk('src/cosmos-v2/engine/sky-worker.js'); expect([...seen].filter((f) => /three/.test(f))).toEqual([]); expect(page.indexOf('start-data.js')).toBeLessThan(page.lastIndexOf('main.js')); });
  it('every module of the page is asked for from its head: the list is the graph of the imports, no more, no less', () => {
    const seen = new Set(); const walk = (f) => { if (seen.has(f)) return; seen.add(f); for (const m of text(f).matchAll(/^\s*(?:import|export)\s[^;]*?from\s*['"](\.[^'"]+)['"]/gm)) walk(path.posix.join(path.posix.dirname(f), m[1])); }; walk('src/cosmos-v2/app/start-data.js'); walk('src/cosmos-v2/app/main.js');
    const links = [...page.matchAll(/rel="modulepreload" href="\.\/([^"]+)"/g)].map((m) => m[1]); expect(links.slice().sort()).toEqual([...seen].sort()); expect(links.indexOf('lib/three@0.185.1/build/three.core.js')).toBeGreaterThan(0);
  });
  it('it ships since COS-V2-24', () => { for (const f of ['app/data-files.js', 'app/start-data.js', 'engine/range-fetch.js', 'engine/sky-maps.js', 'engine/sky-worker.js', 'engine/tier-stars.js', 'engine/v1-light.js']) expect(isExcluded(`src/cosmos-v2/${f}`)).toBe(false); });
});

describe('COS-V2-15 the number of stars while the camera moves', () => {
  it('slow frames: fewer, in proportion, never under the least; quick ones: more, never over the still number', () => { const m = createMovingBudget({ min: 300 }); expect(m.of(1000)).toBe(1000 * MOVING.start); for (let i = 0; i < 200; i += 1) m.sample(40, 1000); expect(m.of(1000)).toBe(300); expect(m.of(200)).toBe(200); for (let i = 0; i < 2000; i += 1) m.sample(5, 1000); expect(m.of(1000)).toBe(1000); });
  it('it settles where the time is right', () => { const m = createMovingBudget({ min: 300 }); const cost = () => 4 + (12 * m.of(1000)) / 1000; for (let i = 0; i < 2000; i += 1) m.sample(cost(), 1000); expect(cost()).toBeLessThanOrEqual(MOVING.high); expect(cost()).toBeGreaterThanOrEqual(MOVING.low); });
});
afterEach(() => { vi.restoreAllMocks(); });
