// LOT 91: proxy branch /swpc/* (fallback of src/sun/swpc-client.js), tested without network: a fake SWPC answers.
import { afterEach, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import proxyModule from '../nasa-proxy-server.js';
import { SWPC_SERIES, createSwpcClient } from '../src/sun/swpc-client.js';
import { compactFlareRegions, compactRegions } from '../src/sun/active-regions.js';
import { compactKp, compactWind } from '../src/sun/space-weather.js';

const { createProxyServer, HELIOVIEWER_DEFAULTS, SWPC_API_BASE, SWPC_DEFAULTS, SWPC_PRODUCTS, normalizeSwpc } = proxyModule;
const raw = JSON.parse(readFileSync(new URL('./fixtures/swpc-2026-12-13.json', import.meta.url), 'utf8'));
const MIN = 60_000;
const SCALES = '/swpc/products/noaa-scales.json';
const RTSW = '/swpc/json/rtsw/rtsw_wind_1m.json';
const cleanups = [];
afterEach(async () => { vi.unstubAllGlobals(); for (const run of cleanups.splice(0).reverse()) await run(); });

function fakeSwpc({ body = raw.scales, delayMs = 0 } = {}) {
    const fn = async (url, options) => {
        fn.calls.push(url);
        fn.options = options;
        if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
        if (fn.fail) return { ok: false, body: null, statusCode: 0, contentType: '', error: 'upstream timeout' };
        return { ok: true, body: Buffer.from(typeof fn.body === 'string' ? fn.body : JSON.stringify(fn.body)), statusCode: 200, contentType: 'application/json', error: null };
    };
    return Object.assign(fn, { calls: [], body, fail: false });
}

async function startProxy({ fetch = fakeSwpc(), swpc = {} } = {}) {
    const cacheDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'leo-swpc-'));
    const clock = { offset: 0 };
    const server = createProxyServer({ cacheDirectory, now: () => Date.now() + clock.offset, swpc: { fetch, log: () => {}, ...swpc } });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    cleanups.push(
        () => fs.rm(cacheDirectory, { recursive: true, force: true }),
        () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }),
    );
    return { port: server.address().port, fetch, clock, cacheDirectory };
}

function request(port, requestPath, { method = 'GET', headers = {} } = {}) {
    return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, path: requestPath, method, headers }, (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => {
                const bytes = Buffer.concat(chunks);
                const body = res.headers['content-encoding'] === 'gzip' ? zlib.gunzipSync(bytes) : bytes;
                resolve({ status: res.statusCode, headers: res.headers, json: body.length ? JSON.parse(body.toString('utf8')) : null });
            });
        });
        req.on('error', reject);
        req.end();
    });
}

describe('swpc proxy: the allow-list', () => {
    it('is exactly what the client asks for, each with the client refresh rhythm (at most 10 min, regions 30, events 15)', () => {
        const series = Object.values(SWPC_SERIES);
        const daily = { 'json/solar_regions.json': 30 * MIN, 'json/edited_events.json': 15 * MIN }; // LOT 97
        expect([...SWPC_PRODUCTS.keys()].sort()).toEqual(series.map((s) => s.path).sort());
        for (const { path: product, ttl } of series) {
            expect(SWPC_PRODUCTS.get(product), product).toBe(daily[product] ?? Math.min(ttl, 10 * MIN));
            if (daily[product]) expect(ttl).toBe(daily[product]);
        }
        for (const key of ['upstreamConcurrency', 'upstreamMaxWaiting', 'upstreamPerMinute', 'upstreamPerHour', 'clientPerMinute']) expect(SWPC_DEFAULTS[key], key).toBe(HELIOVIEWER_DEFAULTS[key]);
        expect(normalizeSwpc('[]')).toBe(null);
        expect(normalizeSwpc('"down"')).toBe(null);
    });

    it('everything else is refused without an upstream request', async () => {
        const { port, fetch } = await startProxy();
        for (const p of ['/swpc', '/swpc/', '/swpc/products/', '/swpc/products/alerts.json', '/swpc/json/ovation_aurora_latest.json', `${SCALES}/`, '/swpc/products%2Fnoaa-scales.json',
            '/swpc//products/noaa-scales.json', '/swpc/https://evil.example/x.json', '/swpc/products/NOAA-scales.json', '/swpc/toString', '/nasaproxy/swpc/constructor']) {
            const r = await request(port, p);
            expect([r.status, r.json.proxyError, r.headers['cache-control']], p).toEqual([404, 'unknown-product', 'no-store']);
        }
        const query = await request(port, `${SCALES}?url=http://169.254.169.254/`);
        expect([query.status, query.json.proxyError]).toEqual([400, 'unexpected-parameter']);
        const post = await request(port, SCALES, { method: 'POST' });
        expect([post.status, post.headers.allow]).toEqual([405, 'GET, HEAD, OPTIONS']);
        expect((await request(port, `/altceva${SCALES}`)).json.proxyError).toMatch(/^Unknown route/);
        expect(fetch.calls).toEqual([]);
    });
});

describe('swpc proxy: cache, limits, CORS', () => {
    it('live, then from the cache for the series TTL; a failed refresh serves the old copy, marked', async () => {
        const { port, fetch, clock } = await startProxy();
        const first = await request(port, `/nasaproxy${SCALES}`);
        expect(first.json).toMatchObject({ proxySource: 'swpc', proxyStatus: 'live', data: raw.scales });
        expect(first.headers['cache-control']).toBe('public, max-age=60');
        expect(fetch.calls).toEqual([`${SWPC_API_BASE}/products/noaa-scales.json`]);
        expect(fetch.options).toMatchObject({ maxBytes: 12 * 1024 * 1024, timeoutMs: 7000 });
        clock.offset = 4.9 * MIN;
        expect((await request(port, SCALES)).json.proxyStatus).toBe('cache-fresh');
        expect(fetch.calls).toHaveLength(1);
        clock.offset = 5.1 * MIN;
        fetch.fail = true;
        const stale = await request(port, SCALES);
        expect([stale.status, stale.json.proxyStatus, stale.json.proxyFetchedAt, stale.headers['cache-control']]).toEqual([200, 'stale-cache', first.json.proxyFetchedAt, 'no-store']);
        expect((await request(port, RTSW)).status).toBe(502); // nothing saved: an error, not a value
    });

    it('a maintenance page is not cached; concurrent questions share one upstream request', async () => {
        const html = await startProxy({ fetch: fakeSwpc({ body: '<html>maintenance</html>' }) });
        expect((await request(html.port, SCALES)).status).toBe(502);
        expect(await fs.readdir(html.cacheDirectory)).toEqual([]);
        const slow = await startProxy({ fetch: fakeSwpc({ delayMs: 50 }), swpc: { upstreamPerMinute: 1 } });
        expect((await Promise.all([1, 2, 3].map(() => request(slow.port, SCALES)))).map((r) => r.status)).toEqual([200, 200, 200]);
        expect(slow.fetch.calls).toHaveLength(1);
        const limited = await request(slow.port, RTSW);
        expect([limited.status, limited.json.proxyError]).toEqual([429, 'upstream-rate-limited']);
        expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    });

    it('per-client limit; a busy gate refuses the extra request', async () => {
        const { port } = await startProxy({ swpc: { clientPerMinute: 2 } });
        const as = (ip) => ({ headers: { 'X-Forwarded-For': ip } });
        for (let i = 0; i < 2; i += 1) expect((await request(port, SCALES, as('198.51.100.1'))).status).toBe(200);
        expect((await request(port, SCALES, as('198.51.100.1'))).json.proxyError).toBe('client-rate-limited');
        expect((await request(port, SCALES, as('198.51.100.2'))).status).toBe(200);
        const busy = await startProxy({ fetch: fakeSwpc({ delayMs: 60 }), swpc: { upstreamConcurrency: 1, upstreamMaxWaiting: 0 } });
        const both = await Promise.all([SCALES, RTSW].map((p) => request(busy.port, p)));
        expect(both.map((r) => r.status).sort()).toEqual([200, 502]);
    });

    it('CORS as on /helioviewer: production and localhost only', async () => {
        const { port } = await startProxy();
        for (const origin of ['https://luminomorphism.ro', 'https://www.luminomorphism.ro', 'http://localhost:8765', 'http://127.0.0.1:8797']) {
            const r = await request(port, SCALES, { headers: { Origin: origin } });
            expect([r.status, r.headers['access-control-allow-origin']], origin).toEqual([200, origin]);
        }
        for (const origin of ['http://luminomorphism.ro', 'https://evil.example', 'null']) {
            const r = await request(port, SCALES, { headers: { Origin: origin } });
            expect([r.status, r.json.proxyError, r.headers['access-control-allow-origin']], origin).toEqual([403, 'origin-not-allowed', undefined]);
        }
        const preflight = await request(port, SCALES, { method: 'OPTIONS', headers: { Origin: 'https://luminomorphism.ro' } });
        expect([preflight.status, preflight.headers['access-control-allow-methods']]).toEqual([204, 'GET, HEAD, OPTIONS']);
    });
});

describe('swpc client with NOAA blocked: the data come through the real proxy server', () => {
    const memoryCache = () => {
        const records = new Map();
        return {
            records, get: async (key) => records.get(key) || null, remove: async (key) => records.delete(key), listPrefix: async () => [],
            set: async (key, value, meta) => { const r = { ...meta, key, value, storedAt: Date.now() }; records.set(key, r); return r; },
        };
    };
    it('LOT 97: the active regions and the events come through the proxy too, the same as direct', async () => {
        const regions = JSON.parse(readFileSync(new URL('./fixtures/swpc-regions-2026-12-14.json', import.meta.url), 'utf8'));
        const { port, fetch: upstream, clock } = await startProxy();
        const network = globalThis.fetch;
        vi.stubGlobal('fetch', async (url, options) => {
            if (String(url).startsWith(SWPC_API_BASE)) throw new TypeError('Failed to fetch');
            return network(url, options);
        });
        for (const [series, body, compact, ttlMin] of [['regions', regions.regions, compactRegions, 30], ['flareRegions', regions.events, compactFlareRegions, 15]]) {
            upstream.body = body;
            const ask = () => createSwpcClient({ cache: memoryCache(), proxyBase: `http://127.0.0.1:${port}/nasaproxy` }).fetch(series);
            expect(await ask(), series).toMatchObject({ state: 'live', via: 'proxy', data: compact(body) });
            const calls = upstream.calls.length;
            clock.offset += (ttlMin - 1) * MIN;
            await ask();
            expect(upstream.calls.length, series).toBe(calls);
            clock.offset += 2 * MIN;
            await ask();
            expect(upstream.calls.length, series).toBe(calls + 1);
        }
    });

    it('same values as direct; a stale copy of the proxy stays stale and is not kept as fresh', async () => {
        const { port, fetch: upstream, clock } = await startProxy({ fetch: fakeSwpc({ body: raw.kp }) });
        const network = globalThis.fetch;
        const asked = [];
        vi.stubGlobal('fetch', async (url, options) => {
            asked.push(new URL(url).host);
            if (String(url).startsWith(SWPC_API_BASE)) throw new TypeError('Failed to fetch');
            return network(url, options);
        });
        const proxyBase = `http://127.0.0.1:${port}/nasaproxy`;
        const cache = memoryCache();
        const answer = await createSwpcClient({ cache, proxyBase }).fetch('kp');
        expect(answer).toMatchObject({ state: 'live', via: 'proxy', data: compactKp(raw.kp) });
        expect(asked).toEqual(['services.swpc.noaa.gov', `127.0.0.1:${port}`]);
        await vi.waitFor(() => expect(cache.records.get('sun:swpc:kp').value).toEqual(compactKp(raw.kp)));

        upstream.body = raw.wind;
        await createSwpcClient({ cache: memoryCache(), proxyBase }).fetch('wind');
        clock.offset = 30 * MIN;
        upstream.fail = true;
        const empty = memoryCache();
        const old = await createSwpcClient({ cache: empty, proxyBase }).fetch('wind');
        expect(old).toMatchObject({ state: 'stale', via: 'proxy', error: 'upstream timeout', data: compactWind(raw.wind) });
        expect(Number.isFinite(old.fetchedAt)).toBe(true);
        expect(empty.records.size).toBe(0);
    });
});
