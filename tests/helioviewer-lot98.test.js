// LOT 98 (SUN-07): SOHO/LASCO C2 (sourceId 4) on the allow-list of the proxy branch /helioviewer: closest-image,
// image-header (its own keywords), tile (11.9"/px only, 2 x 2 tiles) and frame (a 15 min gap), then the prewarm of its
// frames after every AIA step. The SDO rules stay as they were. No network: a fake fetch stands for Helioviewer.
import { afterEach, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import proxyModule from '../nasa-proxy-server.js';

const {
    createProxyServer, HELIOVIEWER_SOURCES, HELIOVIEWER_DEFAULTS, HELIOVIEWER_API_BASE, parseHelioviewerRequest, normalizeHelioviewerHeader,
    helioviewerFramePolicy, helioviewerSourceConfig, helioviewerSourceTiles, helioviewerFieldHalfRange, helioviewerTileHalfRange,
} = proxyModule;
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16, 1)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16, 2)]);
const TOKEN = 'only-for-this-test';
const NOW = Date.parse('2026-12-12T18:10:00Z');
const MIN = 60_000;
const NAMES = { 4: 'LASCO C2', 9: 'AIA 131', 10: 'AIA 171', 11: 'AIA 193', 13: 'AIA 304', 18: 'HMI Int', 19: 'HMI Mag' };

// The shape of a real LASCO C2 header (getJP2Header, image 194762182, 2026-12-11 12:00:34): no DATE-OBS, DSUN_OBS,
// RSUN_OBS, CRLN_OBS or CRLT_OBS; the occulter in the <helioviewer> block.
const C2_HEADER = `<?xml version="1.0" encoding="utf-8"?>
<meta><fits>
<SIMPLE>1</SIMPLE>
<NAXIS1>1024</NAXIS1>
<NAXIS2>1024</NAXIS2>
<DATE_OBS>2026/12/11</DATE_OBS>
<TIME_OBS>12:00:33.625</TIME_OBS>
<TELESCOP>SOHO</TELESCOP>
<INSTRUME>LASCO</INSTRUME>
<DETECTOR>C2</DETECTOR>
<FILTER>Orange</FILTER>
<POLAR>Clear</POLAR>
<EXPTIME>25.09</EXPTIME>
<CUNIT1>ARCSEC</CUNIT1>
<CDELT1>11.9</CDELT1>
<CDELT2>11.9</CDELT2>
<CRPIX1>511.2</CRPIX1>
<CRPIX2>507.5</CRPIX2>
<CRVAL1>0</CRVAL1>
<CRVAL2>0</CRVAL2>
<CROTA>173.259</CROTA>
<CROTA1>173.259</CROTA1>
<CROTA2>173.259</CROTA2>
<RSUN>0</RSUN>
<XCEN>0</XCEN>
<YCEN>0</YCEN>
<HISTORY>not kept</HISTORY>
</fits>
<helioviewer><HV_OBSERVATORY>SOHO</HV_OBSERVATORY><HV_DETECTOR>C2</HV_DETECTOR><HV_ROCC_INNER>2.30000</HV_ROCC_INNER><HV_ROCC_OUTER>8.00000</HV_ROCC_OUTER></helioviewer>
</meta>`;
const AIA_HEADER = `<meta><fits>
<DATE-OBS>2026-12-12T06:59:21.352</DATE-OBS>
<CDELT1>0.6</CDELT1>
<CRPIX1>2048.5</CRPIX1>
<DSUN_OBS>1.4734008e11</DSUN_OBS>
<RSUN_OBS>974.35022</RSUN_OBS>
<CRLN_OBS>61.173126</CRLN_OBS>
<CRLT_OBS>-0.52975106</CRLT_OBS>
</fits><helioviewer><HV_ROCC_INNER>9</HV_ROCC_INNER></helioviewer></meta>`;

const cleanups = [];
afterEach(async () => { for (const run of cleanups.splice(0).reverse()) await run(); });

/** Fake Helioviewer. c2At(slotMs): the observation time of the C2 image closest to a step (a gap: far from it). */
function fakeHelioviewer({ c2At = (ms) => ms + 6 * MIN } = {}) {
    const fn = async (url) => {
        fn.calls.push(url);
        fn.active += 1;
        await new Promise((r) => setTimeout(r, 1));
        fn.active -= 1;
        const u = new URL(url);
        const ok = (body, contentType) => ({ ok: true, body: Buffer.isBuffer(body) ? body : Buffer.from(body), statusCode: 200, contentType, error: null });
        if (u.pathname.endsWith('/getClosestImage/')) {
            const source = Number(u.searchParams.get('sourceId'));
            const ms = Date.parse(u.searchParams.get('date'));
            const at = source === 4 ? c2At(ms) : ms;
            return ok(JSON.stringify({ id: String(source * 1e8 + Math.floor(at / MIN) % 1e7), date: new Date(at).toISOString().slice(0, 19).replace('T', ' '), name: NAMES[source],
                scale: source === 4 ? 11.9 : 0.6, width: source === 4 ? 1024 : 4096, height: source === 4 ? 1024 : 4096, refPixelX: 511.2, refPixelY: 507.5 }), 'application/json');
        }
        if (u.pathname.endsWith('/getJP2Header/')) return ok(u.searchParams.get('id').startsWith('4') ? C2_HEADER : AIA_HEADER, 'text/xml');
        if (u.pathname.endsWith('/getTile/')) return ok(PNG, 'image/png');
        return ok(JPEG, 'image/jpeg');
    };
    return Object.assign(fn, { calls: [], active: 0 });
}

async function startProxy({ fake = {}, helioviewer = {} } = {}) {
    const cacheDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'leo-lot98-'));
    const clock = { t: NOW };
    const log = [];
    const fetch = fakeHelioviewer(fake);
    const server = createProxyServer({ cacheDirectory, now: () => clock.t, prewarmToken: TOKEN, helioviewer: { fetch, log: (line) => log.push(line), ...helioviewer } });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    cleanups.push(() => fs.rmSync(cacheDirectory, { recursive: true, force: true }));
    cleanups.push(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
    return { port: server.address().port, fetch, clock, log, cacheDirectory };
}

function request(port, requestPath, { headers = {} } = {}) {
    return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, path: requestPath, method: 'GET', headers, agent: false }, (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => {
                const bytes = Buffer.concat(chunks);
                const body = res.headers['content-encoding'] === 'gzip' ? zlib.gunzipSync(bytes) : bytes;
                let json = null;
                try { json = JSON.parse(body.toString('utf8')); } catch { json = null; }
                resolve({ status: res.statusCode, headers: res.headers, body, json });
            });
        });
        req.on('error', reject);
        req.end();
    });
}

const parse = (endpoint, query) => parseHelioviewerRequest(endpoint, new URLSearchParams(query), NOW);

describe('LOT 98: LASCO C2 on the allow-list (pure)', () => {
    it('sourceId 4 is LASCO C2 (SOHO/LASCO, white light); C3 and the other SOHO sources stay refused', () => {
        expect(HELIOVIEWER_SOURCES[4]).toMatchObject({ sourceId: 4, name: 'LASCO C2', instrument: 'SOHO/LASCO', measurement: 'white-light' });
        expect(parse('closest-image', 'date=2026-12-11T12:00Z&sourceId=4')).toMatchObject({ ok: true, source: { sourceId: 4 } });
        expect(parse('frame', 'date=2026-12-11T12:10Z&sourceId=4&width=1024')).toMatchObject({ ok: true, date: '2026-12-11T12:00:00Z', width: 1024 });
        expect(parse('frame', 'date=2026-12-11T12:10Z&sourceId=4&width=512').ok).toBe(true);
        for (const id of ['0', '1', '2', '3', '5', '6', '7']) expect(parse('closest-image', `date=2026-12-11T12:00Z&sourceId=${id}`).error, id).toBe('source-not-allowed');
    });

    it('C2 tiles: 11.9"/px only, the 1024 px image is 2 x 2 tiles; the SDO scales and ranges are unchanged', () => {
        expect(helioviewerSourceTiles(4)).toEqual({ scales: [11.9], fieldArcsec: 1024 * 11.9 });
        expect(helioviewerSourceTiles(10)).toEqual({ scales: [1.2, 2.4, 4.8], fieldArcsec: 4096 * 0.6 });
        expect(helioviewerFieldHalfRange(11.9, 1024 * 11.9)).toBe(1);
        expect([1.2, 2.4, 4.8].map((s) => helioviewerTileHalfRange(s))).toEqual([2, 1, 1]);
        for (const [x, y] of [[-1, -1], [-1, 0], [0, -1], [0, 0]]) expect(parse('tile', `id=1&x=${x}&y=${y}&scale=11.9`)).toMatchObject({ ok: true, scale: 11.9, x, y });
        for (const [x, y] of [[1, 0], [0, 1], [-2, 0], [0, -2]]) expect(parse('tile', `id=1&x=${x}&y=${y}&scale=11.9`).error).toBe('tile-out-of-range');
        for (const scale of ['11.8', '23.8', '5.95', '11.90001']) expect(parse('tile', `id=1&x=0&y=0&scale=${scale}`).error, scale).toMatch(/scale-not-allowed|invalid-scale/);
        expect(parse('tile', 'id=1&x=-2&y=1&scale=1.2').ok).toBe(true);
        expect(parse('tile', 'id=1&x=1&y=0&scale=4.8').error).toBe('tile-out-of-range');
    });

    it('the C2 header keeps its own keywords and the occulter of the <helioviewer> block; the SDO header is unchanged', () => {
        const c2 = normalizeHelioviewerHeader(C2_HEADER, '194762182', HELIOVIEWER_SOURCES[4]);
        expect(c2).toEqual({ id: '194762182', keywords: {
            DATE_OBS: '2026/12/11', TIME_OBS: '12:00:33.625', TELESCOP: 'SOHO', INSTRUME: 'LASCO', DETECTOR: 'C2', FILTER: 'Orange', POLAR: 'Clear', EXPTIME: 25.09,
            NAXIS1: 1024, NAXIS2: 1024, CUNIT1: 'ARCSEC', CDELT1: 11.9, CDELT2: 11.9, CRPIX1: 511.2, CRPIX2: 507.5, CRVAL1: 0, CRVAL2: 0,
            CROTA: 173.259, CROTA1: 173.259, CROTA2: 173.259, RSUN: 0, XCEN: 0, YCEN: 0, HV_ROCC_INNER: 2.3, HV_ROCC_OUTER: 8,
        } });
        expect(normalizeHelioviewerHeader(C2_HEADER, '1')).toBe(null); // the SDO rule: no DATE-OBS / DSUN_OBS
        expect(normalizeHelioviewerHeader(C2_HEADER.replace(/<TIME_OBS>.*<\/TIME_OBS>\n/, ''), '1', HELIOVIEWER_SOURCES[4])).toBe(null);
        const sdo = normalizeHelioviewerHeader(AIA_HEADER, '7');
        expect(normalizeHelioviewerHeader(AIA_HEADER, '7', HELIOVIEWER_SOURCES[10])).toEqual(sdo);
        expect(sdo.keywords.HV_ROCC_INNER).toBeUndefined();
    });

    it('C2 frames: settled within 15 min of the step (SDO: 5 min); a step without a near image is checked again after 2 h', () => {
        const slot = Date.parse('2026-12-12T12:00:00Z');
        const at = (minutes) => new Date(slot + minutes * MIN).toISOString();
        const c2 = helioviewerSourceConfig(4);
        expect(helioviewerSourceConfig(10)).toBe(HELIOVIEWER_DEFAULTS);
        expect(helioviewerFramePolicy(slot, at(12), NOW, c2)).toMatchObject({ settled: true, ttlMs: 30 * 86_400_000 });
        expect(helioviewerFramePolicy(slot, at(12), NOW)).toMatchObject({ settled: false, ttlMs: 5 * MIN });
        expect(helioviewerFramePolicy(slot, at(-40), NOW, c2)).toMatchObject({ settled: false, ttlMs: 2 * 60 * MIN, cacheControl: 'public, max-age=60' });
        expect(helioviewerFramePolicy(slot, at(4), NOW)).toMatchObject({ settled: true });
    });
});

describe('LOT 98: LASCO C2 through the route (fake Helioviewer)', () => {
    it('closest-image, image-header, tile and frame work for C2; each image keeps the tile scales of its own source', async () => {
        const { port, fetch } = await startProxy();
        const closest = await request(port, '/helioviewer/closest-image?date=2026-12-11T12:00Z&sourceId=4');
        expect(closest.json.data).toMatchObject({ sourceId: 4, name: 'LASCO C2', instrument: 'SOHO/LASCO', measurement: 'white-light', scale: 11.9, width: 1024 });
        const id = closest.json.data.id;
        const header = await request(port, `/helioviewer/image-header?id=${id}`);
        expect(header.json.data.keywords).toMatchObject({ DATE_OBS: '2026/12/11', TIME_OBS: '12:00:33.625', HV_ROCC_INNER: 2.3, CDELT1: 11.9 });
        const tile = await request(port, `/helioviewer/tile?id=${id}&x=-1&y=0&scale=11.9`);
        expect([tile.status, tile.headers['content-type'], tile.body.equals(PNG)]).toEqual([200, 'image/png', true]);
        expect(fetch.calls.at(-1)).toBe(`${HELIOVIEWER_API_BASE}/getTile/?id=${id}&x=-1&y=0&imageScale=11.9`);
        const before = fetch.calls.length;
        expect((await request(port, `/helioviewer/tile?id=${id}&x=0&y=0&scale=4.8`)).json.proxyError).toBe('scale-not-allowed');
        const aia = (await request(port, '/helioviewer/closest-image?date=2026-12-11T12:00Z&sourceId=10')).json.data.id;
        expect((await request(port, `/helioviewer/tile?id=${aia}&x=0&y=0&scale=11.9`)).json.proxyError).toBe('scale-not-allowed');
        expect(fetch.calls.length).toBe(before + 1); // only the AIA closest-image went out
        const aiaHeader = await request(port, `/helioviewer/image-header?id=${aia}`);
        expect(aiaHeader.json.data.keywords).toEqual({ 'DATE-OBS': '2026-12-12T06:59:21.352', CDELT1: 0.6, CRPIX1: 2048.5, DSUN_OBS: 1.4734008e11, RSUN_OBS: 974.35022, CRLN_OBS: 61.173126, CRLT_OBS: -0.52975106 });
        const frame = await request(port, '/helioviewer/frame?date=2026-12-11T12:10Z&sourceId=4&width=1024');
        expect([frame.status, frame.headers['x-observed-at'], frame.headers['cache-control']]).toEqual([200, '2026-12-11T12:06:00.000Z', 'public, max-age=2592000']);
        expect(fetch.calls.slice(-2).map((u) => new URL(u).pathname.split('/')[2])).toEqual(['getClosestImage', 'downloadImage']);
    });

    it('a C2 image is not known before its closest-image: header and tile refused without asking Helioviewer', async () => {
        const { port, fetch } = await startProxy();
        expect((await request(port, '/helioviewer/tile?id=400000001&x=0&y=0&scale=11.9')).status).toBe(404);
        expect((await request(port, '/helioviewer/image-header?id=400000001')).status).toBe(404);
        expect(fetch.calls).toEqual([]);
    });
});

describe('LOT 98: prewarm extended to C2 (1024 and 512 px), after every AIA step, within the same limits', () => {
    const prewarm = (port) => request(port, '/nasaproxy/helioviewer/prewarm', { headers: { 'X-Prewarm-Token': TOKEN } });
    const finished = (log, n = 1) => vi.waitFor(() => expect(log.filter((l) => l.includes('] prewarm ') && l.includes(' requests,'))).toHaveLength(n), { timeout: 8000 });

    it('the AIA steps come first, exactly as in LOT 97; C2 follows, at most 30 requests per call', async () => {
        const { port, fetch, log } = await startProxy();
        const r = await prewarm(port);
        expect(r.json).toMatchObject({ proxyStatus: 'prewarm-started', maxRequests: 30, frames: { total: 288, cached: 0, missing: 288, gaps: 0 } });
        await finished(log);
        expect(fetch.calls).toHaveLength(30);
        expect(fetch.calls.filter((u) => u.includes('sourceId=4'))).toEqual([]);
        expect(fetch.calls.slice(0, 2).map((u) => new URL(u).search)).toEqual(['?date=2026-12-12T18:00:00Z&sourceId=10', '?date=2026-12-12T18:00:00Z&sourceId=13']);
    });

    it('fills the day: AIA, then C2 at 1024 and 512 px; then nothing more is asked', async () => {
        const { port, fetch, log } = await startProxy({ helioviewer: { prewarmSlots: 8, prewarmMaxRequests: 1000, upstreamPerMinute: 1000, upstreamPerHour: 10000 } });
        await prewarm(port); await finished(log); // one run with room for everything: the order of the whole day
        const done = await prewarm(port);
        expect(done.json.frames).toMatchObject({ total: 48, cached: 48, missing: 0, gaps: 0 }); // 8 steps: AIA 2 x 8 x 2 widths, C2 8 x 2
        const c2 = fetch.calls.filter((u) => u.includes('sourceId=4') || /downloadImage\/\?id=4\d{8}/.test(u));
        expect(c2.filter((u) => u.includes('getClosestImage'))).toHaveLength(8);
        expect(c2.filter((u) => u.includes('width=1024'))).toHaveLength(8);
        expect(c2.filter((u) => u.includes('width=512'))).toHaveLength(8);
        const firstC2 = fetch.calls.findIndex((u) => u.includes('sourceId=4'));
        expect(fetch.calls.slice(firstC2).filter((u) => /sourceId=1[03]/.test(u))).toEqual([]); // no AIA step after the first C2 one
        await vi.waitFor(() => expect(fetch.active).toBe(0));
        const before = fetch.calls.length;
        expect((await request(port, '/helioviewer/frame?date=2026-12-12T16:00Z&sourceId=4&width=512')).headers['x-proxy-status']).toBe('cache-fresh');
        expect(fetch.calls.length).toBe(before);
    });

    it('C2 days behind (a data gap): the steps are checked, no picture is downloaded, and they wait 2 h before the next check', async () => {
        const latest = Date.parse('2026-12-11T13:36:41Z');
        const { port, fetch, log, clock } = await startProxy({ fake: { c2At: () => latest }, helioviewer: { prewarmSlots: 8, prewarmMaxRequests: 400, upstreamPerMinute: 1000, upstreamPerHour: 10000 } });
        await prewarm(port); await finished(log);
        const c2Pictures = fetch.calls.filter((u) => /downloadImage\/\?id=4\d{8}/.test(u));
        expect(c2Pictures).toEqual([]);
        expect(fetch.calls.filter((u) => u.includes('sourceId=4'))).toHaveLength(8);
        clock.t += MIN;
        const again = await prewarm(port);
        expect(again.json).toMatchObject({ proxyStatus: 'prewarm-complete', frames: { total: 32, cached: 32, missing: 0, gaps: 8 } });
        clock.t += 2 * 60 * MIN; // the C2 gaps are asked again, the AIA steps keep their own rule
        const later = await prewarm(port);
        expect(later.json.frames.gaps).toBe(4); // the 4 newest steps of the moved window are not known yet
        await finished(log, 2);
        expect(fetch.calls.filter((u) => u.includes('sourceId=4'))).toHaveLength(16); // every C2 step checked again after 2 h
        expect(fetch.calls.filter((u) => /downloadImage\/\?id=4\d{8}/.test(u))).toEqual([]);
    });
});
