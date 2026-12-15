// LOT 86 (SUN-02) — proxy branch /helioviewer/*, tested without network: a fake
// Helioviewer fetch answers from synthetic bodies shaped like the real ones
// (formats recorded in the SUN-00 audit, docs/living-sun-sun00-audit.md).
import { afterEach, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import proxyModule from '../nasa-proxy-server.js';

const {
    createProxyServer, HELIOVIEWER_API_BASE, HELIOVIEWER_USER_AGENT, HELIOVIEWER_SOURCES, HELIOVIEWER_DEFAULTS,
    helioviewerCorsOrigin, helioviewerClientKey, helioviewerClient, helioviewerTileHalfRange, parseHelioviewerRequest,
    normalizeHelioviewerClosest, normalizeHelioviewerHeader, normalizeHelioviewerSources, helioviewerImageType,
    fetchHelioviewer, createConcurrencyGate, pruneHelioviewerTiles, helioviewerFramePolicy,
} = proxyModule;

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16, 1)]);
const NAMES = { 4: 'LASCO C2', 9: 'AIA 131', 10: 'AIA 171', 11: 'AIA 193', 13: 'AIA 304', 18: 'HMI Int', 19: 'HMI Mag' };
const closestBody = (sourceId, id = String(194785000 + sourceId)) => JSON.stringify({
    id, date: '2026-12-12 06:59:21', name: NAMES[sourceId], scale: 0.5909445805153535, scaleCorrection: 1.0153,
    width: 4096, height: 4096, refPixelX: 2048.5, refPixelY: 2048.5, offsetX: 0, offsetY: 0, rotation: 0,
    rsun: 1623.9169, dsun: 147340080000, sunCenterOffsetParams: [], layeringOrder: 1,
});
const HEADER_XML = `<?xml version="1.0" encoding="utf-8"?>
<meta>
<fits>
<NAXIS1>4096</NAXIS1>
<TELESCOP>SDO</TELESCOP>
<INSTRUME>AIA_3</INSTRUME>
<DATE-OBS>2026-12-12T06:59:21.352</DATE-OBS>
<WAVELNTH>171</WAVELNTH>
<CDELT1>0.60000002</CDELT1>
<CRPIX1>2048.50</CRPIX1>
<DSUN_OBS>1.4734008e+11</DSUN_OBS>
<RSUN_REF>6.9600000e+08</RSUN_REF>
<RSUN_OBS>974.35022</RSUN_OBS>
<CRLN_OBS>61.173126</CRLN_OBS>
<CRLT_OBS>-0.52975106</CRLT_OBS>
<CAR_ROT>2318</CAR_ROT>
<HISTORY>not kept</HISTORY>
</fits>
<helioviewer><HV_ROTATION>0</HV_ROTATION></helioviewer>
</meta>`;
const leaf = (sourceId) => ({ name: 'x', label: 'Measurement', nickname: NAMES[sourceId], sourceId, layeringOrder: 1, start: '2010-06-02 00:05:36', end: '2026-12-12 07:01:05' });
const SOURCES_BODY = JSON.stringify({
    SOHO: { children: { EIT: { children: { 171: { nickname: 'EIT 171', sourceId: 0 } } }, LASCO: { children: { C2: { children: { 'white-light': leaf(4) } } } } } }, // LOT 98: + LASCO C2
    SDO: { children: {
        AIA: { children: { 131: leaf(9), 171: leaf(10), 193: leaf(11), 304: leaf(13), 335: { nickname: 'AIA 335', sourceId: 14 } } },
        HMI: { children: { continuum: leaf(18), magnetogram: leaf(19) } },
    } },
});

const servers = [];
const tempDirectories = [];
afterEach(async () => {
    await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
    await Promise.all(tempDirectories.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

/** Fake Helioviewer: records every URL; answers by endpoint. */
function fakeHelioviewer({ frame = JPEG, tile = PNG, tileType = 'image/png', fail = false, delayMs = 0, closest = closestBody } = {}) {
    const calls = [];
    const fn = async (url) => {
        calls.push(url);
        if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
        if (fn.fail || fail) return { ok: false, body: null, statusCode: 0, contentType: '', error: 'upstream timeout' };
        const u = new URL(url);
        const ok = (body, contentType) => ({ ok: true, body: Buffer.isBuffer(body) ? body : Buffer.from(body), statusCode: 200, contentType, error: null });
        if (u.pathname.endsWith('/getClosestImage/')) return ok(closest(Number(u.searchParams.get('sourceId'))), 'application/json');
        if (u.pathname.endsWith('/getJP2Header/')) return ok(HEADER_XML, 'text/xml');
        if (u.pathname.endsWith('/getTile/')) return ok(tile, tileType);
        if (u.pathname.endsWith('/downloadImage/')) return ok(frame, 'image/jpeg');
        if (u.pathname.endsWith('/getDataSources/')) return ok(SOURCES_BODY, 'application/json');
        return { ok: false, body: null, statusCode: 404, contentType: '', error: 'HTTP 404' };
    };
    fn.calls = calls;
    fn.fail = false;
    return fn;
}

/** A clock that runs with real time from an offset; tests move it with clock.t += ms. */
function makeClock(start = Date.now()) {
    let offset = start - Date.now();
    return { get t() { return Date.now() + offset; }, set t(value) { offset = value - Date.now(); } };
}

async function startProxy({ cacheDirectory = null, fetch = fakeHelioviewer(), clock = makeClock(), helioviewer = {}, ...options } = {}) {
    const dir = cacheDirectory || await fs.mkdtemp(path.join(os.tmpdir(), 'leo-helioviewer-'));
    if (!cacheDirectory) tempDirectories.push(dir);
    const log = [];
    const server = createProxyServer({
        cacheDirectory: dir,
        now: () => clock.t,
        helioviewer: { fetch, log: (line) => log.push(line), ...helioviewer },
        ...options,
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    servers.push(server);
    return { port: server.address().port, cacheDirectory: dir, fetch, clock, log };
}

function request(port, requestPath, { method = 'GET', headers = {} } = {}) {
    return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, path: requestPath, method, headers }, (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => {
                const raw = Buffer.concat(chunks);
                const body = res.headers['content-encoding'] === 'gzip' ? zlib.gunzipSync(raw) : raw;
                let json = null;
                try { json = JSON.parse(body.toString('utf8')); } catch { json = null; }
                resolve({ status: res.statusCode, headers: res.headers, body, json });
            });
        });
        req.on('error', reject);
        req.end();
    });
}

const DATE = '2026-12-12T06:59:21Z';
const closestPath = (sourceId = 10, date = DATE) => `/helioviewer/closest-image?date=${date}&sourceId=${sourceId}`;
const tilePath = (id, x = 0, y = 0, scale = '4.8') => `/helioviewer/tile?id=${id}&x=${x}&y=${y}&scale=${scale}`;
const NOW = Date.parse('2026-12-12T18:00:00Z');

describe('helioviewer: strict request validation (pure)', () => {
    const parse = (endpoint, query, now = NOW) => parseHelioviewerRequest(endpoint, new URLSearchParams(query), now);

    it('accepts the four endpoints with exactly their parameters; dates are rounded down to the minute', () => {
        expect(parse('closest-image', 'date=2026-12-12T15:36:59Z&sourceId=10')).toEqual({
            ok: true, endpoint: 'closest-image', date: '2026-12-12T15:36:00Z', source: HELIOVIEWER_SOURCES[10],
        });
        expect(parse('closest-image', 'date=2026-12-12T15:36Z&sourceId=18').date).toBe('2026-12-12T15:36:00Z');
        expect(parse('image-header', 'id=194785268')).toEqual({ ok: true, endpoint: 'image-header', id: '194785268' });
        expect(parse('tile', 'id=194785268&x=-1&y=0&scale=4.8')).toEqual({ ok: true, endpoint: 'tile', id: '194785268', x: -1, y: 0, scale: 4.8 });
        expect(parse('sources', '')).toEqual({ ok: true, endpoint: 'sources' });
    });

    it('the instrument list is exactly AIA 131/171/193/304, HMI continuum and HMI magnetogram (LOT 98: + LASCO C2)', () => {
        expect(Object.keys(HELIOVIEWER_SOURCES).map(Number)).toEqual([4, 9, 10, 11, 13, 18, 19]);
        expect(Object.values(HELIOVIEWER_SOURCES).map((s) => s.name)).toEqual(['LASCO C2', 'AIA 131', 'AIA 171', 'AIA 193', 'AIA 304', 'HMI Int', 'HMI Mag']);
        for (const id of ['0', '8', '12', '14', '17', '20', '100', 'abc', '10.0', '-10', ' 10', '010x']) {
            expect(parse('closest-image', `date=${DATE}&sourceId=${encodeURIComponent(id)}`).error, id).toBe('source-not-allowed');
        }
    });

    it('rejects malformed, impossible and out-of-range dates', () => {
        for (const date of ['2026-12-12 15:36', '2026-12-12T15:36', '2026-12-12T15:36:00+02:00', '2026-02-30T00:00Z', '2026-12-12T24:00Z',
            '2026-12-12T15:60Z', 'now', '1765554000000', 'http://evil.example/', '2026-12-12T15:36:00.000Z', '']) {
            expect(parse('closest-image', `date=${encodeURIComponent(date)}&sourceId=10`).error, date).toBe('invalid-date');
        }
        expect(parse('closest-image', 'date=2010-04-30T23:59Z&sourceId=10').error).toBe('date-out-of-range');
        expect(parse('closest-image', 'date=2026-12-12T18:11Z&sourceId=10').error).toBe('date-out-of-range'); // > now + 10 min
        expect(parse('closest-image', 'date=2026-12-12T18:09Z&sourceId=10').ok).toBe(true);
    });

    it('"now" requests (last 10 min or tolerated future) share a 5-minute bucket; explicit past dates keep the minute', () => {
        const date = (d) => parse('closest-image', `date=${d}&sourceId=10`).date;
        expect(HELIOVIEWER_DEFAULTS.recentWindowMs).toBe(10 * 60 * 1000);
        expect(HELIOVIEWER_DEFAULTS.recentBucketMs).toBe(5 * 60 * 1000);
        expect(date('2026-12-12T17:59:59Z')).toBe('2026-12-12T17:55:00Z');
        expect(date('2026-12-12T17:55Z')).toBe('2026-12-12T17:55:00Z');
        expect(date('2026-12-12T17:54:59Z')).toBe('2026-12-12T17:50:00Z');
        expect(date('2026-12-12T17:50Z')).toBe('2026-12-12T17:50:00Z'); // exactly 10 min ago: still "now"
        expect(date('2026-12-12T18:04Z')).toBe('2026-12-12T18:00:00Z'); // tolerated future
        expect(date('2026-12-12T17:49:59Z')).toBe('2026-12-12T17:49:00Z'); // past: minute
        expect(date('2026-12-12T17:43:30Z')).toBe('2026-12-12T17:43:00Z');
        expect(date('2026-12-12T15:36:59Z')).toBe('2026-12-12T15:36:00Z');
    });

    it('rejects unexpected, duplicate and missing parameters (no pass-through, no SSRF)', () => {
        expect(parse('closest-image', `date=${DATE}&sourceId=10&url=http://169.254.169.254/`).error).toBe('unexpected-parameter');
        expect(parse('tile', 'id=1&x=0&y=0&scale=4.8&imageScale=0.6').error).toBe('unexpected-parameter');
        expect(parse('sources', 'verbose=true').error).toBe('unexpected-parameter');
        expect(parse('image-header', 'id=1&id=2').error).toBe('duplicate-parameter');
        expect(parse('closest-image', `date=${DATE}`).error).toBe('missing-sourceId');
        expect(parse('tile', 'id=1&x=0&y=0').error).toBe('missing-scale');
        expect(parse('getTile', 'id=1').error).toBe('unknown-endpoint');
    });

    it('image ids are positive integers; tile scales and coordinates stay in their range', () => {
        for (const id of ['0', '-1', 'abc', '1e5', '1234567890123', '../1', '1%2F2', '01']) {
            expect(parse('image-header', `id=${id}`).error, id).toBe('invalid-id');
        }
        expect(HELIOVIEWER_DEFAULTS.tileScales).toEqual([1.2, 2.4, 4.8]);
        expect([1.2, 2.4, 4.8].map(helioviewerTileHalfRange)).toEqual([2, 1, 1]);
        for (const scale of ['0.6', '9.6', '0.59', '4.801']) expect(parse('tile', `id=1&x=0&y=0&scale=${scale}`).error, scale).toBe('scale-not-allowed');
        for (const scale of ['NaN', '-4.8', '4.8e0', 'Infinity', '', '4.80001']) expect(parse('tile', `id=1&x=0&y=0&scale=${scale}`).error, scale).toBe('invalid-scale');
        expect(parse('tile', 'id=1&x=-1&y=-1&scale=4.8').ok).toBe(true);
        expect(parse('tile', 'id=1&x=1&y=0&scale=4.8').error).toBe('tile-out-of-range');
        expect(parse('tile', 'id=1&x=-2&y=1&scale=1.2').ok).toBe(true);
        expect(parse('tile', 'id=1&x=-3&y=0&scale=1.2').error).toBe('tile-out-of-range');
        for (const c of ['0.5', '1e0', '+0', '', 'x']) expect(parse('tile', `id=1&x=${c}&y=0&scale=2.4`).error, c).toBe('tile-out-of-range');
    });
});

describe('helioviewer: CORS policy, client key, normalizers (pure)', () => {
    it('ACAO only for https://luminomorphism.ro, https://www.luminomorphism.ro and http localhost / 127.0.0.1', () => {
        for (const o of ['https://luminomorphism.ro', 'https://www.luminomorphism.ro', 'http://localhost', 'http://localhost:8765', 'http://127.0.0.1:8797']) expect(helioviewerCorsOrigin(o), o).toBe(o);
        for (const o of ['http://www.luminomorphism.ro', 'https://www2.luminomorphism.ro', 'https://www.luminomorphism.ro.evil.example', 'http://luminomorphism.ro', 'https://luminomorphism.ro.evil.example', 'https://localhost:8765',
            'http://localhost.evil.example', 'http://127.0.0.1:8765/path', 'null', '', undefined]) expect(helioviewerCorsOrigin(o), String(o)).toBe(null);
    });

    it('client key: socket address; behind a loopback / Unix-socket proxy the last X-Forwarded-For entry', () => {
        const req = (remoteAddress, xff) => ({ socket: { remoteAddress }, headers: xff ? { 'x-forwarded-for': xff } : {} });
        expect(helioviewerClientKey(req('203.0.113.7', '1.2.3.4'))).toBe('203.0.113.7'); // not behind our proxy: XFF ignored
        expect(helioviewerClientKey(req('127.0.0.1', 'spoofed, 198.51.100.9'))).toBe('198.51.100.9');
        expect(helioviewerClientKey(req(undefined, '198.51.100.10'))).toBe('198.51.100.10'); // Passenger socket
        expect(helioviewerClientKey(req('::1'))).toBe('::1');
        expect(helioviewerClient(req('127.0.0.1', '198.51.100.9'))).toEqual({ key: '198.51.100.9', via: 'x-forwarded-for' });
        expect(helioviewerClient(req('203.0.113.7'))).toEqual({ key: '203.0.113.7', via: 'socket' });
    });

    it('closest-image keeps the image metadata and checks the instrument name', () => {
        const image = normalizeHelioviewerClosest(closestBody(10, '194785268'), HELIOVIEWER_SOURCES[10]);
        expect(image).toMatchObject({ id: '194785268', sourceId: 10, name: 'AIA 171', instrument: 'SDO/AIA', observedAt: '2026-12-12T06:59:21.000Z', width: 4096, rsun: 1623.9169 });
        expect(normalizeHelioviewerClosest(closestBody(11), HELIOVIEWER_SOURCES[10])).toBe(null); // AIA 193 answered for AIA 171
        expect(normalizeHelioviewerClosest('{"error":"No images"}', HELIOVIEWER_SOURCES[10])).toBe(null);
        expect(normalizeHelioviewerClosest(JSON.stringify({ id: '../x', name: 'AIA 171', date: '2026-12-12 06:59:21' }), HELIOVIEWER_SOURCES[10])).toBe(null);
    });

    it('image-header keeps only the listed FITS keywords (numbers as numbers) and requires the SDO position', () => {
        const header = normalizeHelioviewerHeader(HEADER_XML, '194785268');
        expect(header.keywords).toMatchObject({ 'DATE-OBS': '2026-12-12T06:59:21.352', CRLN_OBS: 61.173126, CRLT_OBS: -0.52975106, DSUN_OBS: 1.4734008e11, RSUN_OBS: 974.35022, CAR_ROT: 2318, INSTRUME: 'AIA_3' });
        expect(header.keywords.HISTORY).toBeUndefined();
        expect(normalizeHelioviewerHeader(HEADER_XML.replace(/<CRLN_OBS>.*<\/CRLN_OBS>\n/, ''), '1')).toBe(null);
        expect(normalizeHelioviewerHeader('<html>error</html>', '1')).toBe(null);
    });

    it('sources keeps only the six instruments; image type by signature', () => {
        const { sources } = normalizeHelioviewerSources(SOURCES_BODY);
        expect(sources.map((s) => s.sourceId)).toEqual([4, 9, 10, 11, 13, 18, 19]); // LOT 98: + LASCO C2
        expect(sources[2]).toMatchObject({ name: 'AIA 171', nickname: 'AIA 171', start: '2010-06-02 00:05:36' });
        expect(normalizeHelioviewerSources(JSON.stringify({ SDO: { AIA: leaf(10) } }))).toBe(null);
        expect(helioviewerImageType(PNG)).toBe('image/png');
        expect(helioviewerImageType(JPEG)).toBe('image/jpeg');
        expect(helioviewerImageType(Buffer.from('<html>error page</html>'))).toBe(null);
    });
});

describe('helioviewer: upstream fetch, concurrency gate, tile pruning', () => {
    function fakeGet({ status = 200, headers = {}, chunks = [PNG] } = {}) {
        const seen = [];
        const get = (url, options, onResponse) => {
            seen.push({ url, options });
            const req = new EventEmitter();
            req.destroy = () => { req.destroyed = true; };
            req.setTimeout = () => req;
            const res = new EventEmitter();
            res.statusCode = status;
            res.headers = headers;
            res.resume = () => {};
            setImmediate(() => {
                onResponse(res);
                for (const chunk of chunks) res.emit('data', chunk);
                res.emit('end');
            });
            return req;
        };
        get.seen = seen;
        return get;
    }

    it('sends the Living Sun User-Agent, returns a Buffer, refuses redirects and oversize bodies', async () => {
        expect(HELIOVIEWER_USER_AGENT).toMatch(/luminomorphism\.ro/);
        expect(HELIOVIEWER_USER_AGENT).toMatch(/Living Sun/);
        const get = fakeGet({ headers: { 'content-type': 'image/png' } });
        const ok = await fetchHelioviewer(`${HELIOVIEWER_API_BASE}/getTile/?id=1&x=0&y=0&imageScale=4.8`, { get });
        expect(ok).toMatchObject({ ok: true, statusCode: 200, contentType: 'image/png' });
        expect(Buffer.isBuffer(ok.body) && ok.body.equals(PNG)).toBe(true);
        expect(get.seen[0].options.headers['User-Agent']).toBe(HELIOVIEWER_USER_AGENT);
        const redirect = await fetchHelioviewer(`${HELIOVIEWER_API_BASE}/getTile/`, { get: fakeGet({ status: 302, headers: { location: 'http://169.254.169.254/' } }) });
        expect(redirect).toMatchObject({ ok: false, statusCode: 302, error: 'HTTP 302' });
        const big = await fetchHelioviewer(`${HELIOVIEWER_API_BASE}/getTile/`, { get: fakeGet({ chunks: [Buffer.alloc(40), Buffer.alloc(40)] }), maxBytes: 64 });
        expect(big.ok).toBe(false);
        expect(big.error).toMatch(/exceeds 64 bytes/);
    });

    it('concurrency gate: runs at most max tasks, queues up to maxWaiting, refuses beyond', async () => {
        const gate = createConcurrencyGate({ max: 1, maxWaiting: 1 });
        let release;
        const blocker = new Promise((r) => { release = r; });
        const first = gate.run(() => blocker);
        const second = gate.run(async () => 'second');
        expect(gate.run(async () => 'third')).toBe(null);
        expect([gate.active, gate.waiting]).toEqual([1, 1]);
        release('first');
        expect(await first).toBe('first');
        expect(await second).toBe('second');
        expect([gate.active, gate.waiting]).toEqual([0, 0]);
    });

    it('tile pruning keeps the newest files within the count / byte limits', async () => {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'leo-hv-prune-'));
        tempDirectories.push(dir);
        for (let i = 0; i < 5; i += 1) {
            const file = path.join(dir, `tile_${i}.bin`);
            fsSync.writeFileSync(file, Buffer.alloc(100));
            fsSync.utimesSync(file, new Date(1000 * (i + 1)), new Date(1000 * (i + 1)));
        }
        fsSync.writeFileSync(path.join(dir, 'other.json'), '{}');
        expect(pruneHelioviewerTiles(dir, { maxFiles: 3, maxBytes: Infinity })).toBe(2);
        expect(fsSync.readdirSync(dir).sort()).toEqual(['other.json', 'tile_2.bin', 'tile_3.bin', 'tile_4.bin']);
        expect(pruneHelioviewerTiles(dir, { maxFiles: 10, maxBytes: 150 })).toBe(2);
        expect(fsSync.readdirSync(dir).sort()).toEqual(['other.json', 'tile_4.bin']);
    });
});

describe('helioviewer: route (fake upstream)', () => {
    it('closest-image: upstream URL built from validated values; live, then served from cache (0 upstream calls)', async () => {
        const { port, fetch, log } = await startProxy();
        const first = await request(port, closestPath(10, '2026-12-12T06:59:21Z'));
        expect(first.status).toBe(200);
        expect(first.json).toMatchObject({ proxySource: 'helioviewer-closest', proxyStatus: 'live', data: { id: '194785010', name: 'AIA 171', observedAt: '2026-12-12T06:59:21.000Z' } });
        expect(first.headers['cache-control']).toBe('public, max-age=60');
        expect(fetch.calls).toEqual([`${HELIOVIEWER_API_BASE}/getClosestImage/?date=2026-12-12T06:59:00Z&sourceId=10`]);
        const again = await request(port, closestPath(10, '2026-12-12T06:59:45Z')); // same minute
        expect(again.json.proxyStatus).toBe('cache-fresh');
        expect(fetch.calls).toHaveLength(1);
        expect(log).toHaveLength(1);
        expect(log[0]).toMatch(/^\[helioviewer\] upstream \/v2\/getClosestImage\/\?date=2026-12-12T06:59:00Z&sourceId=10 -> 200 \d+ ms \d+ B$/);
    });

    it('closest-image cache is short (5 min); after it, an upstream failure serves the stale copy, marked', async () => {
        const clock = makeClock(NOW);
        const { port, fetch } = await startProxy({ clock });
        expect((await request(port, closestPath(13))).json.proxyStatus).toBe('live');
        clock.t += 4 * 60 * 1000;
        expect((await request(port, closestPath(13))).json.proxyStatus).toBe('cache-fresh');
        clock.t += 2 * 60 * 1000;
        fetch.fail = true;
        const stale = await request(port, closestPath(13));
        expect(stale.json).toMatchObject({ proxyStatus: 'stale-cache', proxyError: 'upstream timeout' });
        expect(stale.headers['cache-control']).toBe('no-store');
        expect(fetch.calls).toHaveLength(2);
    });

    it('tiles: only for images resolved by closest-image; live then from disk; immutable 30-day cache', async () => {
        const { port, fetch, cacheDirectory } = await startProxy({ clock: makeClock(Date.now() + 1000) }); // a file time has fractions of a ms: just written, it can be ahead of Date.now()
        expect((await request(port, tilePath('194785010'))).json).toMatchObject({ proxyStatus: 'error', proxyError: 'unknown-image' });
        expect((await request(port, '/helioviewer/image-header?id=194785010')).status).toBe(404);
        expect(fetch.calls).toEqual([]);

        const { json } = await request(port, closestPath(10));
        const tile = await request(port, tilePath(json.data.id, -1, 0));
        expect(tile.status).toBe(200);
        expect(tile.headers['content-type']).toBe('image/png');
        expect(tile.headers['x-proxy-status']).toBe('live');
        expect(tile.headers['cache-control']).toBe('public, max-age=2592000, immutable');
        expect(tile.body.equals(PNG)).toBe(true);
        expect(fetch.calls.at(-1)).toBe(`${HELIOVIEWER_API_BASE}/getTile/?id=194785010&x=-1&y=0&imageScale=4.8`);
        expect(fsSync.readdirSync(path.join(cacheDirectory, 'helioviewer-tiles'))).toEqual(['tile_194785010_4p8_m1_0.bin']);

        const cached = await request(port, tilePath(json.data.id, -1, 0));
        expect(cached.headers['x-proxy-status']).toBe('cache-fresh');
        expect(cached.body.equals(PNG)).toBe(true);
        const head = await request(port, tilePath(json.data.id, -1, 0), { method: 'HEAD' });
        expect(head.status).toBe(200);
        expect(head.body.length).toBe(0);
        expect(fetch.calls).toHaveLength(2);
    });

    it('tiles: a non-image answer is refused (502) and never cached; concurrent identical tiles share one upstream call', async () => {
        const html = fakeHelioviewer({ tile: Buffer.from('<html>error</html>'), tileType: 'text/html' });
        const a = await startProxy({ fetch: html });
        const { json } = await request(a.port, closestPath(18));
        const bad = await request(a.port, tilePath(json.data.id));
        expect(bad.status).toBe(502);
        expect(bad.json.proxyError).toBe('not-an-image');
        expect(fsSync.existsSync(path.join(a.cacheDirectory, 'helioviewer-tiles'))).toBe(false);

        const slow = fakeHelioviewer({ delayMs: 30 });
        const b = await startProxy({ fetch: slow });
        const id = (await request(b.port, closestPath(19))).json.data.id;
        const results = await Promise.all([1, 2, 3].map(() => request(b.port, tilePath(id, 0, -1))));
        expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
        expect(slow.calls.filter((u) => u.includes('/getTile/'))).toHaveLength(1);
    });

    it('tiles: after 30 days a failing upstream serves the old tile as stale-cache', async () => {
        const clock = makeClock();
        const { port, fetch } = await startProxy({ clock });
        const id = (await request(port, closestPath(11))).json.data.id;
        expect((await request(port, tilePath(id))).headers['x-proxy-status']).toBe('live');
        clock.t += 31 * 86400000;
        fetch.fail = true;
        const stale = await request(port, tilePath(id));
        expect(stale.status).toBe(200);
        expect(stale.headers['x-proxy-status']).toBe('stale-cache');
        expect(stale.headers['cache-control']).toBe('no-store');
    });

    it('known images survive a restart (disk index); image-header and sources are normalized JSON', async () => {
        const first = await startProxy();
        const id = (await request(first.port, closestPath(10))).json.data.id;
        const second = await startProxy({ cacheDirectory: first.cacheDirectory });
        const header = await request(second.port, `/helioviewer/image-header?id=${id}`);
        expect(header.json).toMatchObject({ proxySource: 'helioviewer-header', proxyStatus: 'live', data: { id, keywords: { CRLN_OBS: 61.173126, CAR_ROT: 2318 } } });
        expect(header.headers['cache-control']).toBe('public, max-age=2592000, immutable');
        expect(second.fetch.calls).toEqual([`${HELIOVIEWER_API_BASE}/getJP2Header/?id=${id}`]);
        const sources = await request(second.port, '/helioviewer/sources');
        expect(sources.json.data.sources.map((s) => s.sourceId)).toEqual([4, 9, 10, 11, 13, 18, 19]);
        expect(sources.headers['cache-control']).toBe('public, max-age=3600');
        expect(second.fetch.calls.at(-1)).toBe(`${HELIOVIEWER_API_BASE}/getDataSources/?verbose=true`);
        expect((await request(second.port, '/helioviewer/sources')).json.proxyStatus).toBe('cache-fresh');
        expect(second.fetch.calls).toHaveLength(2);
    });

    it('refusals: unknown endpoints, Helioviewer names, smuggled URLs and bad parameters never reach upstream', async () => {
        const { port, fetch } = await startProxy();
        const cases = [
            ['/helioviewer', 404, 'unknown-endpoint'],
            ['/helioviewer/', 404, 'unknown-endpoint'],
            ['/helioviewer/getTile?id=1&x=0&y=0&imageScale=4.8', 404, 'unknown-endpoint'],
            ['/helioviewer/getJP2Image?id=1', 404, 'unknown-endpoint'],
            ['/helioviewer/https://evil.example/x', 404, 'unknown-endpoint'],
            ['/helioviewer/tile%2F..%2Fsources', 404, 'unknown-endpoint'],
            ['/helioviewer/closest-image?date=2026-12-12T06:59Z&sourceId=10&url=http://169.254.169.254/', 400, 'unexpected-parameter'],
            ['/helioviewer/closest-image?date=2026-12-12T06:59Z&sourceId=14', 400, 'source-not-allowed'],
            ['/helioviewer/closest-image?date=yesterday&sourceId=10', 400, 'invalid-date'],
            ['/helioviewer/tile?id=1&x=0&y=0&scale=0.6', 400, 'scale-not-allowed'],
            ['/helioviewer/tile?id=1&x=5&y=0&scale=4.8', 400, 'tile-out-of-range'],
            ['/helioviewer/image-header?id=http://evil.example', 400, 'invalid-id'],
            ['/helioviewer/sources?verbose=true', 400, 'unexpected-parameter'],
        ];
        for (const [p, status, error] of cases) {
            const r = await request(port, p);
            expect([r.status, r.json?.proxyError], p).toEqual([status, error]);
            expect(r.headers['cache-control'], p).toBe('no-store');
        }
        expect((await request(port, '/helioviewer/sources', { method: 'POST' })).status).toBe(405);
        expect((await request(port, '/helioviewer/sources', { method: 'DELETE' })).headers.allow).toBe('GET, HEAD, OPTIONS');
        expect(fetch.calls).toEqual([]);
    });

    it('CORS: production (with and without www) and localhost get ACAO; other origins (even ALLOWED_ORIGINS_EXTRA ones) get 403; no Origin is served without ACAO', async () => {
        const { port, fetch } = await startProxy({ allowedOrigins: ['https://partner.example'] });
        for (const origin of ['https://luminomorphism.ro', 'https://www.luminomorphism.ro', 'http://localhost:8765', 'http://127.0.0.1:8797']) {
            const r = await request(port, '/helioviewer/sources', { headers: { Origin: origin } });
            expect([r.status, r.headers['access-control-allow-origin']], origin).toEqual([200, origin]);
            expect(r.headers['access-control-allow-methods']).toBe('GET, HEAD, OPTIONS');
            expect(r.headers['access-control-expose-headers']).toBe('X-Proxy-Status, Retry-After');
        }
        for (const origin of ['http://www.luminomorphism.ro', 'https://partner.example', 'https://evil.example', 'null']) {
            const r = await request(port, '/helioviewer/sources', { headers: { Origin: origin } });
            expect([r.status, r.json.proxyError, r.headers['access-control-allow-origin']], origin).toEqual([403, 'origin-not-allowed', undefined]);
        }
        const plain = await request(port, '/helioviewer/sources');
        expect([plain.status, plain.headers['access-control-allow-origin']]).toEqual([200, undefined]);
        const preflight = await request(port, tilePath('1'), { method: 'OPTIONS', headers: { Origin: 'https://luminomorphism.ro', 'Access-Control-Request-Method': 'GET' } });
        expect([preflight.status, preflight.headers['access-control-allow-origin'], preflight.headers['access-control-max-age']]).toEqual([204, 'https://luminomorphism.ro', '600']);
        expect(fetch.calls).toHaveLength(1);
    });

    it('global upstream rate limit: misses beyond the budget get 429 + Retry-After; cache hits are still served', async () => {
        const { port, fetch } = await startProxy({ helioviewer: { upstreamPerMinute: 2 } });
        expect((await request(port, closestPath(9))).status).toBe(200);
        expect((await request(port, closestPath(10))).status).toBe(200);
        const limited = await request(port, closestPath(11));
        expect([limited.status, limited.json.proxyError]).toEqual([429, 'upstream-rate-limited']);
        expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
        expect((await request(port, closestPath(9))).json.proxyStatus).toBe('cache-fresh');
        expect(fetch.calls).toHaveLength(2);
    });

    it('per-client limit: a client over its budget gets 429; another client (forwarded by the loopback proxy) does not', async () => {
        const { port } = await startProxy({ helioviewer: { clientPerMinute: 3 } });
        const as = (ip) => ({ headers: { 'X-Forwarded-For': ip } });
        for (let i = 0; i < 3; i += 1) expect((await request(port, '/helioviewer/sources', as('198.51.100.1'))).status).toBe(200);
        const limited = await request(port, '/helioviewer/sources', as('198.51.100.1'));
        expect([limited.status, limited.json.proxyError]).toEqual([429, 'client-rate-limited']);
        expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
        expect((await request(port, '/helioviewer/sources', as('198.51.100.2'))).status).toBe(200);
    });

    it('client-key log (HELIOVIEWER_LOG_CLIENT_KEYS=1 on the server): off by default; when on, once per new client, with its source', async () => {
        const off = await startProxy();
        await request(off.port, '/helioviewer/sources', { headers: { 'X-Forwarded-For': '198.51.100.7' } });
        expect(off.log.filter((l) => l.includes('client key'))).toEqual([]);
        expect(HELIOVIEWER_DEFAULTS.logClientKeys).toBe(false);
        const on = await startProxy({ helioviewer: { logClientKeys: true } });
        for (let i = 0; i < 2; i += 1) await request(on.port, '/helioviewer/sources', { headers: { 'X-Forwarded-For': 'spoofed, 198.51.100.7' } });
        await request(on.port, '/helioviewer/sources');
        expect(on.log.filter((l) => l.includes('client key'))).toEqual(['[helioviewer] client key 198.51.100.7 (via x-forwarded-for)', '[helioviewer] client key 127.0.0.1 (via socket)']);
    });

    it('client-key log goes to stderr (cPanel keeps only stderr.log); the upstream lines stay on stdout', async () => {
        const out = vi.spyOn(console, 'log').mockImplementation(() => {});
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            const { port } = await startProxy({ helioviewer: { logClientKeys: true, log: undefined } });
            await request(port, '/helioviewer/sources', { headers: { 'X-Forwarded-For': '198.51.100.7' } });
            expect(err.mock.calls).toEqual([['[helioviewer] client key 198.51.100.7 (via x-forwarded-for)']]);
            expect(out.mock.calls.map(([line]) => line)).toEqual([expect.stringMatching(/^\[helioviewer\] upstream /)]);
        } finally { out.mockRestore(); err.mockRestore(); }
    });

    it('concurrency: with the gate and its queue full, the extra request fails fast as upstream-busy', async () => {
        const slow = fakeHelioviewer({ delayMs: 60 });
        const { port } = await startProxy({ fetch: slow, helioviewer: { upstreamConcurrency: 1, upstreamMaxWaiting: 1 } });
        const results = await Promise.all([9, 10, 11].map((s) => request(port, closestPath(s))));
        expect(results.map((r) => r.status).sort()).toEqual([200, 200, 502]);
        expect(results.find((r) => r.status === 502).json.proxyError).toBe('upstream-busy');
    });

    it('works under the Passenger base path; the existing routes answer as before', async () => {
        const { port } = await startProxy();
        expect((await request(port, '/nasaproxy/helioviewer/sources')).status).toBe(200);
        expect((await request(port, '/altceva/helioviewer/sources')).json.proxyError).toMatch(/^Unknown route/);
        const none = await request(port, '/nasa-proxy?source=none');
        expect([none.status, none.json.proxyError]).toEqual([400, "Unknown or missing 'source' parameter. Use source=eonet|gdacs|firms|firms-day|wind-day|currents-day|gvp."]);
        const legacy = await request(port, '/nasa-proxy?source=none', { headers: { Origin: 'http://127.0.0.1:8765' } });
        expect(legacy.headers['access-control-allow-methods']).toBe('GET, POST, OPTIONS');
    });
});

// LOT 91: one whole frame for the SUN-05 time-lapse (getClosestImage + downloadImage).
const framePath = (sourceId = 10, date = DATE, width = 1024) => `/helioviewer/frame?date=${date}&sourceId=${sourceId}&width=${width}`;
const closestAt = (iso) => (sourceId) => JSON.stringify({ ...JSON.parse(closestBody(sourceId)), date: iso.replace('T', ' ').slice(0, 19) });

describe('helioviewer/frame: validation and cache policy (pure)', () => {
    const parse = (query) => parseHelioviewerRequest('frame', new URLSearchParams(query), NOW);

    it('three parameters, each from its list; the date goes down to the 30-minute step', () => {
        expect(parse('date=2026-12-12T15:59:59Z&sourceId=19&width=512')).toEqual({
            ok: true, endpoint: 'frame', slotMs: Date.parse('2026-12-12T15:30:00Z'), date: '2026-12-12T15:30:00Z', width: 512, source: HELIOVIEWER_SOURCES[19],
        });
        expect(parse('date=2026-12-12T17:59Z&sourceId=10&width=1024').date).toBe('2026-12-12T17:30:00Z'); // "now" too
        for (const width of ['256', '2048', '4096', '1024.0', '-512', '', 'x']) expect(parse(`date=${DATE}&sourceId=10&width=${width}`).error, width).toBe('width-not-allowed');
        expect(parse(`date=${DATE}&sourceId=14&width=512`).error).toBe('source-not-allowed');
        expect(parse('date=2026-12-13T00:00Z&sourceId=10&width=512').error).toBe('date-out-of-range');
        expect(parse('date=2010-04-30T23:59Z&sourceId=10&width=512').error).toBe('date-out-of-range');
        expect(parse(`date=${DATE}&sourceId=10`).error).toBe('missing-width');
        for (const extra of ['layers=[10,1,100]', 'type=png', 'scale=1', 'id=1', 'events=all']) expect(parse(`date=${DATE}&sourceId=10&width=512&${extra}`).error, extra).toBe('unexpected-parameter');
        expect(parse(`date=${DATE}&sourceId=10&width=512&width=1024`).error).toBe('duplicate-parameter');
    });

    it('days for a settled frame, minutes while a closer image may still arrive', () => {
        const at = (hoursAgo, gapMin) => { const slot = NOW - hoursAgo * 3600000; return helioviewerFramePolicy(slot, new Date(slot - gapMin * 60000).toISOString(), NOW); };
        expect(at(3, 1)).toEqual({ settled: true, ttlMs: 30 * 86400000, cacheControl: 'public, max-age=2592000' });
        expect(at(0.5, 0)).toEqual({ settled: false, ttlMs: 300000, cacheControl: 'public, max-age=60' });
        expect(at(3, 40).settled).toBe(false);       // HMI late or an SDO gap: asked again
        expect(at(8 * 24, 40).settled).toBe(true);   // a week later the gap is final
    });
});

describe('helioviewer/frame: route (fake upstream)', () => {
    it('one JPEG with the observation time of the image; two upstream calls, then none', async () => {
        const { port, fetch, cacheDirectory } = await startProxy({ clock: makeClock(NOW), fetch: fakeHelioviewer({ closest: closestAt('2026-12-12T06:30:09Z') }) });
        const first = await request(port, framePath(), { headers: { Origin: 'https://luminomorphism.ro' } });
        expect([first.status, first.headers['content-type'], first.headers['x-proxy-status']]).toEqual([200, 'image/jpeg', 'live']);
        expect(first.body.equals(JPEG)).toBe(true);
        expect(first.headers).toMatchObject({
            'x-observed-at': '2026-12-12T06:30:09.000Z', 'x-frame-date': '2026-12-12T06:30:00Z', 'x-image-id': '194785010', 'cache-control': 'public, max-age=2592000',
            'access-control-allow-origin': 'https://luminomorphism.ro', 'access-control-expose-headers': 'X-Proxy-Status, Retry-After, X-Observed-At, X-Image-Id, X-Frame-Date',
        });
        expect(fetch.calls).toEqual([
            `${HELIOVIEWER_API_BASE}/getClosestImage/?date=2026-12-12T06:30:00Z&sourceId=10`,
            `${HELIOVIEWER_API_BASE}/downloadImage/?id=194785010&width=1024&type=jpg`,
        ]);
        expect(fsSync.readdirSync(path.join(cacheDirectory, 'helioviewer-frames'))).toEqual(['frame_194785010_1024.bin']);
        const again = await request(port, framePath(10, '2026-12-12T06:31:00Z')); // same step
        expect(again.headers['x-proxy-status']).toBe('cache-fresh');
        expect(fetch.calls).toHaveLength(2);
        await request(port, framePath(10, DATE, 512)); // the same image, another width: one call
        expect(fetch.calls.slice(2)).toEqual([`${HELIOVIEWER_API_BASE}/downloadImage/?id=194785010&width=512&type=jpg`]);
        expect((await request(port, '/helioviewer/image-header?id=194785010')).status).toBe(200); // its grid is available
    });

    it('a recent step is asked again after 5 min, the picture only if the image changed; offline it is stale-cache', async () => {
        const clock = makeClock(NOW);
        const { port, fetch } = await startProxy({ clock, fetch: fakeHelioviewer({ closest: closestAt('2026-12-12T17:40:00Z') }) });
        const recent = framePath(18, '2026-12-12T17:59Z');
        expect((await request(port, recent)).headers['cache-control']).toBe('public, max-age=60');
        clock.t += 6 * 60 * 1000;
        expect((await request(port, recent)).headers['x-proxy-status']).toBe('cache-fresh');
        expect(fetch.calls.map((u) => new URL(u).pathname.split('/')[2])).toEqual(['getClosestImage', 'downloadImage', 'getClosestImage']);
        clock.t += 6 * 60 * 1000;
        fetch.fail = true;
        const stale = await request(port, recent);
        expect([stale.status, stale.headers['x-proxy-status'], stale.headers['cache-control']]).toEqual([200, 'stale-cache', 'no-store']);
        expect((await request(port, framePath(9))).status).toBe(502);
    });

    it('a non-JPEG answer is refused and not kept; identical concurrent frames share their upstream calls', async () => {
        const bad = await startProxy({ fetch: fakeHelioviewer({ frame: PNG }) });
        const r = await request(bad.port, framePath());
        expect([r.status, r.json.proxyError]).toEqual([502, 'not-an-image']);
        expect(fsSync.existsSync(path.join(bad.cacheDirectory, 'helioviewer-frames'))).toBe(false);
        const slow = await startProxy({ fetch: fakeHelioviewer({ delayMs: 30 }) });
        expect((await Promise.all([1, 2, 3].map(() => request(slow.port, framePath())))).map((x) => x.status)).toEqual([200, 200, 200]);
        expect(slow.fetch.calls).toHaveLength(2);
    });

    it('the limits are the shared ones: global budget, client budget, concurrency; foreign origins get 403', async () => {
        const { port } = await startProxy({ helioviewer: { upstreamPerMinute: 2 } });
        expect((await request(port, framePath(10))).status).toBe(200);
        const limited = await request(port, framePath(11));
        expect([limited.status, limited.json.proxyError]).toEqual([429, 'upstream-rate-limited']);
        expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
        const b = await startProxy({ helioviewer: { clientPerMinute: 1 } });
        await request(b.port, framePath());
        expect((await request(b.port, framePath())).json.proxyError).toBe('client-rate-limited');
        expect((await request(port, framePath(), { headers: { Origin: 'https://evil.example' } })).status).toBe(403);
        const c = await startProxy({ fetch: fakeHelioviewer({ delayMs: 60 }), helioviewer: { upstreamConcurrency: 1, upstreamMaxWaiting: 0 } });
        expect((await Promise.all([9, 10].map((s) => request(c.port, framePath(s))))).map((x) => x.status).sort()).toEqual([200, 502]);
    });
});
