// OPS-01: the limits of the proxy cache on the server: what is deleted, in which order and when. No network: a fake
// Helioviewer / feed answers; each test has its own temporary cache folder and a free port.
import { afterEach, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import proxyModule from '../nasa-proxy-server.js';

const { createProxyServer, filesOverLimit, pruneHelioviewerTiles, FIELD_DAY_DEFAULTS, FIRMS_DAY_DEFAULTS, HELIOVIEWER_DEFAULTS, LIVE_CACHE_LIMITS } = proxyModule;
const MIB = 1024 * 1024;
const MIN = 60_000;
const NOW = Date.parse('2027-01-02T12:10:00Z');
const KB = 1024;
const jpeg = (id) => { const b = Buffer.alloc(10 * KB, Number(id) % 251); b.set([0xff, 0xd8, 0xff, 0xe0]); return b; };
const cleanups = [];
afterEach(async () => { vi.restoreAllMocks(); for (const run of cleanups.splice(0).reverse()) await run(); });

const tempDir = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leo-ops01-')); cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; };
/** One file, written `age` minutes ago. */
const put = (dir, name, bytes, age) => { fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, name); fs.writeFileSync(f, Buffer.isBuffer(bytes) ? bytes : Buffer.alloc(bytes)); const t = new Date(Date.now() - age * MIN); fs.utimesSync(f, t, t); return f; };
const sizeOf = (dir) => fs.readdirSync(dir).reduce((sum, name) => sum + fs.statSync(path.join(dir, name)).size, 0);

/** Fake Helioviewer: the id of an image is its half-hour step. */
const fakeHelioviewer = () => {
  const fn = async (url) => {
    fn.calls.push(url);
    await new Promise((r) => setTimeout(r, 2));
    const q = new URL(url).searchParams;
    const ok = (body, contentType) => ({ ok: true, body, statusCode: 200, contentType, error: null });
    if (url.includes('/getClosestImage/')) return ok(Buffer.from(JSON.stringify({ id: String(Date.parse(q.get('date')) / (30 * MIN)), date: q.get('date').slice(0, 19).replace('T', ' '), name: 'AIA 171' })), 'application/json');
    return ok(jpeg(q.get('id')), 'image/jpeg');
  };
  fn.calls = [];
  return fn;
};

async function start({ cacheDirectory = tempDir(), helioviewer = {}, ...options } = {}) {
  const fetch = fakeHelioviewer();
  let cleaned; const startup = new Promise((resolve) => { cleaned = resolve; });
  const server = createProxyServer({ cacheDirectory, now: () => NOW, onStartupCleanup: cleaned, helioviewer: { fetch, log: () => {}, upstreamPerMinute: 1000, clientPerMinute: 10_000, upstreamMaxWaiting: 1000, ...helioviewer }, ...options });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const stop = () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
  cleanups.push(() => (server.listening ? stop() : null));
  return { port: server.address().port, cacheDirectory, fetch, startup, stop, frames: path.join(cacheDirectory, 'helioviewer-frames'), tiles: path.join(cacheDirectory, 'helioviewer-tiles') };
}
const get = (port, requestPath) => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port, path: requestPath, agent: false }, (res) => { const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) })); }).on('error', reject);
});
const stepDate = (i) => new Date(Date.parse('2027-01-02T12:00:00Z') - i * 30 * MIN).toISOString().slice(0, 16);
const stepId = (i) => Date.parse(`${stepDate(i)}:00Z`) / (30 * MIN);
const framePath = (i) => `/helioviewer/frame?date=${stepDate(i)}Z&sourceId=10&width=1024`;

describe('OPS-01: the limits', () => {
  it('two Helioviewer limits of 150 MB; with every cache full the server keeps at least 300 MiB free', () => {
    const hv = HELIOVIEWER_DEFAULTS;
    expect([hv.tileMaxBytes, hv.frameMaxBytes]).toEqual([150 * MIB, 150 * MIB]);
    const smallJson = hv.closestMaxFiles + hv.headerMaxFiles + hv.knownMaxFiles + hv.frameIndexMaxFiles;
    const full = (hv.tileMaxBytes + hv.frameMaxBytes + FIRMS_DAY_DEFAULTS.diskMaxBytes + 2 * FIELD_DAY_DEFAULTS.diskMaxBytes + LIVE_CACHE_LIMITS.maxBytes) / MIB
      + (smallJson * 4) / 1024 // one block of 4 KiB each
      + 2 * (hv.tilePruneEvery - 1) * (hv.maxTileBytes / MIB) // written between two cleanups, at the largest size accepted
      + ((hv.tileMaxFiles + hv.frameMaxFiles) * 2) / 1024 // half a block lost per picture
      + 5; // volcanoes, SWPC, reports
    expect(780 + 190 - full).toBeGreaterThanOrEqual(300); // free on 1 January 2027 + the cache measured on the server
  });

  it('an image named by a kept answer stays known: its index is larger than the two that point to it', () => {
    const hv = HELIOVIEWER_DEFAULTS;
    expect(hv.knownMaxFiles).toBeGreaterThanOrEqual(hv.closestMaxFiles + hv.frameIndexMaxFiles);
  });

  it('24 h of the time-lapse fit whole: all 7 instruments, both widths, 48 steps, over a full cache of older frames', () => {
    const largest = [44_341, 126_331, 100_975, 82_858, 139_591, 52_406, 76_526]; // measured at 1024 px, bytes; 512 px is counted as large
    const day = Array.from({ length: 48 }, (_, i) => largest.flatMap((size) => [0, 1].map(() => ({ size, mtimeMs: NOW - i * 30 * MIN })))).flat();
    const older = Array.from({ length: 1500 }, (_, i) => ({ size: 100_000, mtimeMs: NOW - (49 + i) * 30 * MIN, older: true }));
    const over = filesOverLimit([...older, ...day], { maxFiles: HELIOVIEWER_DEFAULTS.frameMaxFiles, maxBytes: HELIOVIEWER_DEFAULTS.frameMaxBytes });
    expect(over.length).toBeGreaterThan(0);
    expect(over.every((f) => f.older)).toBe(true);
    expect(day.reduce((sum, f) => sum + f.size, 0) / MIB).toBeLessThan(60);
  });

  it('the oldest go first; a file larger than the whole limit goes alone', () => {
    const f = (name, size, mtimeMs) => ({ name, size, mtimeMs });
    expect(filesOverLimit([f('c', 40, 3), f('a', 40, 1), f('d', 40, 4), f('b', 40, 2)], { maxFiles: 9, maxBytes: 100 }).map((x) => x.name)).toEqual(['a', 'b']);
    expect(filesOverLimit([f('a', 40, 1), f('huge', 500, 2)], { maxFiles: 9, maxBytes: 100 }).map((x) => x.name)).toEqual(['huge']);
  });
});

describe('OPS-01: a cache over its limit', () => {
  const limits = { tileMaxBytes: 50 * KB, frameMaxBytes: 50 * KB };

  it('after a restart an old cache comes down by itself, without any request; what has its own limit is not touched', async () => {
    const cacheDirectory = tempDir();
    for (let i = 0; i < 12; i += 1) { put(path.join(cacheDirectory, 'helioviewer-tiles'), `tile_${i}.bin`, 10 * KB, i); put(path.join(cacheDirectory, 'helioviewer-frames'), `frame_${i}_1024.bin`, 10 * KB, i); }
    put(path.join(cacheDirectory, 'helioviewer-frames'), 'frame_9_512.bin.77.aa.tmp', 10 * KB, 120); // a write cut off two hours ago
    put(path.join(cacheDirectory, 'helioviewer-frames'), 'frame_8_512.bin.78.bb.tmp', 10 * KB, 1); // one under way
    const live = (n) => `firms_${String(n).repeat(32)}.json`;
    for (let i = 0; i < 4; i += 1) put(cacheDirectory, live(i), 10 * KB, i);
    put(cacheDirectory, 'firms_day_2026_11_11_MODIS_NRT.json', 90 * KB, 999); put(cacheDirectory, 'firms_availability_modis.json', 100, 999);
    const { startup, fetch, tiles, frames } = await start({ cacheDirectory, helioviewer: limits, liveCacheLimits: { maxFiles: 9, maxBytes: 25 * KB } });
    expect(await startup).toBe(7 + 7 + 1 + 2);
    expect(fs.readdirSync(tiles).sort()).toEqual([0, 1, 2, 3, 4].map((i) => `tile_${i}.bin`));
    expect(fs.readdirSync(frames).sort()).toEqual([...[0, 1, 2, 3, 4].map((i) => `frame_${i}_1024.bin`), 'frame_8_512.bin.78.bb.tmp'].sort());
    expect(fs.readdirSync(cacheDirectory).filter((n) => n.startsWith('firms')).sort()).toEqual([live(0), live(1), 'firms_availability_modis.json', 'firms_day_2026_11_11_MODIS_NRT.json']);
    expect(fetch.calls).toEqual([]);
  });

  it('filled by visitors it stays at the limit, plus what is written between two cleanups; a deleted frame is asked for again', async () => {
    const { port, frames, fetch } = await start({ helioviewer: limits });
    for (let i = 19; i >= 0; i -= 1) { // oldest step first, as time goes
      expect((await get(port, framePath(i))).headers['x-proxy-status']).toBe('live');
      expect(sizeOf(frames)).toBeLessThanOrEqual(50 * KB + (HELIOVIEWER_DEFAULTS.tilePruneEvery - 1) * 10 * KB);
    }
    expect((await get(port, framePath(0))).headers['x-proxy-status']).toBe('cache-fresh');
    const asked = fetch.calls.length;
    const again = await get(port, framePath(19));
    expect([again.status, again.headers['x-proxy-status'], again.body.equals(jpeg(stepId(19)))]).toEqual([200, 'live', true]);
    expect(fetch.calls.length).toBe(asked + 1); // the picture only: the chosen image is still known
  });

  it('requests at the same time as the cleanups: every answer is whole', async () => {
    const { port, frames } = await start({ helioviewer: limits });
    const answers = [];
    for (let round = 0; round < 4; round += 1) { // 60 at once: Windows keeps at most ~200 connections waiting
      answers.push(...await Promise.all(Array.from({ length: 60 }, (_, n) => get(port, framePath((n * 7 + round) % 30)).then((r) => [r, (n * 7 + round) % 30]))));
    }
    for (const [r, i] of answers) { expect(r.status).toBe(200); expect(r.body.equals(jpeg(stepId(i)))).toBe(true); }
    expect(sizeOf(frames)).toBeLessThanOrEqual(50 * KB + (HELIOVIEWER_DEFAULTS.tilePruneEvery - 1) * 10 * KB);
  });

  it('a file that cannot be deleted stops nothing: it is logged, the others go, the next cleanup takes it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const unlink = fs.unlinkSync;
    const cacheDirectory = tempDir();
    for (let i = 0; i < 8; i += 1) put(path.join(cacheDirectory, 'helioviewer-frames'), `frame_${i}_1024.bin`, 10 * KB, 10 + i);
    vi.spyOn(fs, 'unlinkSync').mockImplementation((f) => { if (String(f).includes('frame_7_')) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return unlink(f); });
    const { port, startup, frames } = await start({ cacheDirectory, helioviewer: limits });
    expect(await startup).toBe(2);
    expect((await get(port, framePath(0))).status).toBe(200);
    expect(fs.existsSync(path.join(frames, 'frame_7_1024.bin'))).toBe(true);
    expect(warn.mock.calls.flat().join(' ')).toContain('EBUSY');
    fs.unlinkSync.mockRestore();
    expect(pruneHelioviewerTiles(frames, { maxFiles: 99, maxBytes: 50 * KB })).toBe(1);
    expect(fs.existsSync(path.join(frames, 'frame_7_1024.bin'))).toBe(false);
  });

  it('a file gone between the list and its size does not stop the cleanup of the others', () => {
    const dir = tempDir();
    for (let i = 0; i < 4; i += 1) put(dir, `tile_${i}.bin`, 10 * KB, i);
    const stat = fs.statSync;
    vi.spyOn(fs, 'statSync').mockImplementation((f, ...rest) => { if (String(f).endsWith('tile_0.bin')) throw Object.assign(new Error('gone'), { code: 'ENOENT' }); return stat(f, ...rest); });
    expect(pruneHelioviewerTiles(dir, { maxFiles: 99, maxBytes: 20 * KB })).toBe(1);
  });

  it('a closed server deletes nothing more', async () => {
    const cacheDirectory = tempDir();
    for (let i = 0; i < 12; i += 1) put(path.join(cacheDirectory, 'helioviewer-tiles'), `tile_${i}.bin`, 10 * KB, i);
    const real = fs.promises.stat; let release; const held = new Promise((r) => { release = r; });
    vi.spyOn(fs.promises, 'stat').mockImplementation(async (...args) => { await held; return real(...args); });
    const { stop, startup, tiles } = await start({ cacheDirectory, helioviewer: limits });
    await stop(); release();
    expect(await startup).toBe(0);
    expect(fs.readdirSync(tiles)).toHaveLength(12);
  });
});

describe('OPS-01: the live sources, which had no limit', () => {
  it('FIRMS with many areas stays at the limit; the answers keep their headers and their form', async () => {
    const csv = `latitude,longitude,frp\n${Array.from({ length: 300 }, (_, i) => `${i}.5,20.5,12.5`).join('\n')}`;
    const fetchUpstream = async () => ({ ok: true, body: csv, statusCode: 200, error: null });
    const { port, cacheDirectory } = await start({ fetchUpstream, firmsMapKey: 'test-key', liveCacheLimits: { maxFiles: 100, maxBytes: 60 * KB } });
    put(cacheDirectory, 'firms_day_2026_11_11_MODIS_NRT.json', 90 * KB, 999);
    for (let i = 0; i < 12; i += 1) {
      await new Promise((r) => setTimeout(r, 20)); // two files written in the same tick of the clock have no order
      const r = await get(port, `/nasa-proxy?source=firms&area=${i},0,10,10&days=1`);
      expect([r.status, r.headers['cache-control']]).toEqual([200, undefined]);
      expect(JSON.parse(r.body)).toMatchObject({ proxySource: 'firms', proxyStatus: 'live', data: { count: 300 } });
    }
    const files = fs.readdirSync(cacheDirectory).filter((n) => /^firms_[0-9a-f]{32}\.json$/.test(n));
    expect(files.length).toBeGreaterThan(1);
    expect(files.reduce((sum, n) => sum + fs.statSync(path.join(cacheDirectory, n)).size, 0)).toBeLessThanOrEqual(60 * KB);
    expect(JSON.parse((await get(port, '/nasa-proxy?source=firms&area=11,0,10,10&days=1')).body).proxyStatus).toBe('cache-fresh');
    expect(fs.existsSync(path.join(cacheDirectory, 'firms_day_2026_11_11_MODIS_NRT.json'))).toBe(true);
  });
});
