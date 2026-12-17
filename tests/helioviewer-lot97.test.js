// LOT 97: connections kept to Helioviewer (one retry for a lost connection, never after an HTTP answer) and the
// prewarm route of the time-lapse. No network: a local server or a fake fetch stands for Helioviewer.
import { afterEach, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import proxyModule from '../nasa-proxy-server.js';

const { createProxyServer, fetchHelioviewer, prewarmTokenMatches, HELIOVIEWER_DEFAULTS } = proxyModule;
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16, 1)]);
const TOKEN = 'only-for-this-test';
const NOW = Date.parse('2026-12-12T18:10:00Z');
const MIN = 60_000;
const cleanups = [];
afterEach(async () => { for (const run of cleanups.splice(0).reverse()) await run(); });

const listen = async (server) => {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    cleanups.push(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
    return server.address().port;
};
const closestFor = (url) => {
    const u = new URL(url, 'http://x');
    const source = Number(u.searchParams.get('sourceId'));
    const date = u.searchParams.get('date');
    return JSON.stringify({ id: String(source * 1e8 + (Date.parse(date) / MIN) % 1e7), date: date.slice(0, 19).replace('T', ' '), name: { 10: 'AIA 171', 13: 'AIA 304' }[source] });
};

async function startProxy({ helioviewer = {}, ...options } = {}) {
    const cacheDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'leo-lot97-'));
    const clock = { t: NOW };
    const log = [];
    const server = createProxyServer({ cacheDirectory, now: () => clock.t, prewarmToken: TOKEN, helioviewer: { log: (line) => log.push(line), ...helioviewer }, ...options });
    cleanups.push(() => fs.rmSync(cacheDirectory, { recursive: true, force: true }));
    return { port: await listen(server), server, clock, log, cacheDirectory };
}

function request(port, requestPath, { method = 'GET', headers = {} } = {}) {
    return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, path: requestPath, method, headers, agent: false }, (res) => {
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

describe('LOT 97: connections to Helioviewer', () => {
    /** Local Helioviewer; `serve(req, res, n)` sees the number of the request on its connection. */
    async function upstream(serve) {
        const seen = [];
        const perSocket = new WeakMap();
        const port = await listen(http.createServer((req, res) => {
            const n = (perSocket.get(req.socket) || 0) + 1;
            perSocket.set(req.socket, n);
            seen.push({ url: req.url, n });
            serve(req, res, n);
        }));
        const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
        cleanups.push(() => agent.destroy());
        const agents = [];
        // https.get towards the local http server; a kept https agent becomes a kept http agent
        const get = (url, options, onResponse) => {
            agents.push(options.agent);
            return http.get(`http://127.0.0.1:${port}${new URL(url).pathname}${new URL(url).search}`, { ...options, agent: options.agent === false ? false : agent }, onResponse);
        };
        return { seen, get, agents };
    }
    const answer = (req, res) => res.end(req.url.includes('getClosestImage') ? closestFor(req.url) : JPEG);
    const frame = (time) => `/helioviewer/frame?date=2026-12-12T${time}Z&sourceId=10&width=512`;

    it('a kept connection that the server has closed: the request goes once more, on a new connection, and succeeds', async () => {
        const up = await upstream((req, res, n) => (n > 1 ? req.socket.destroy() : answer(req, res)));
        const { port, log } = await startProxy({ upstreamGet: up.get });
        const r = await request(port, frame('06:30'));
        expect([r.status, r.headers['x-proxy-status'], r.body.equals(JPEG)]).toEqual([200, 'live', true]);
        expect(up.seen.map((s) => [s.url.split('/')[2], s.n])).toEqual([['getClosestImage', 1], ['downloadImage', 2], ['downloadImage', 1]]);
        expect(up.agents.map((a) => (a ? [a.options.keepAlive, a.options.timeout < 5000] : a))).toEqual([[true, true], [true, true], false]);
        expect(log.filter((line) => /socket hang up|ECONNRESET/.test(line))).toHaveLength(1); // the lost one stays in the log
    });

    it('one retry only; none after an HTTP answer of 4xx or 5xx, none after a timeout', async () => {
        const lost = await upstream((req) => req.socket.destroy());
        const a = await startProxy({ upstreamGet: lost.get });
        expect((await request(a.port, frame('06:30'))).status).toBe(502);
        expect(lost.seen).toHaveLength(2);
        for (const status of [403, 404, 429, 500, 503]) {
            const up = await upstream((req, res) => { res.statusCode = status; res.end('no'); });
            const p = await startProxy({ upstreamGet: up.get });
            expect((await request(p.port, frame('06:30'))).json.proxyError).toBe(`HTTP ${status}`);
            expect(up.seen, String(status)).toHaveLength(1);
        }
        const silent = await upstream(() => {});
        const t = await startProxy({ upstreamGet: silent.get, helioviewer: { timeoutMs: 1300 } });
        expect((await request(t.port, frame('06:30'))).json.proxyError).toBe('upstream timeout');
        expect(silent.seen).toHaveLength(1);
    });

    it('the retry is paid from the same budget, and a connection lost late is not retried beyond the total time', async () => {
        const lost = await upstream((req) => req.socket.destroy());
        const poor = await startProxy({ upstreamGet: lost.get, helioviewer: { upstreamPerMinute: 1 } });
        expect((await request(poor.port, frame('06:30'))).status).toBe(502);
        expect(lost.seen).toHaveLength(1);
        const late = await upstream((req) => setTimeout(() => req.socket.destroy(), 400));
        const p = await startProxy({ upstreamGet: late.get, helioviewer: { timeoutMs: 1200 } });
        expect((await request(p.port, frame('06:30'))).status).toBe(502);
        expect(late.seen).toHaveLength(1);
    });

    it('an idle connection is given up before the 5 s of the server; a slow answer is not cut by that limit', async () => {
        expect(HELIOVIEWER_DEFAULTS.keepAliveIdleMs).toBeLessThan(5000);
        const slow = http.createServer((req, res) => setTimeout(() => res.end(JPEG), 400));
        const port = await listen(slow);
        const agent = new http.Agent({ keepAlive: true, timeout: 150 });
        cleanups.push(() => agent.destroy());
        const r = await fetchHelioviewer(`http://127.0.0.1:${port}/`, { get: http.get, agent, timeoutMs: 3000 });
        expect(r.ok).toBe(true);
        await vi.waitFor(() => expect(Object.keys(agent.freeSockets)).toHaveLength(1));
        await vi.waitFor(() => expect(Object.keys(agent.freeSockets)).toHaveLength(0), { timeout: 2000 });
    });
});

describe('LOT 97: /helioviewer/prewarm', () => {
    function fakeHelioviewer() {
        const fn = async (url) => {
            fn.calls.push(url);
            fn.active += 1;
            fn.most = Math.max(fn.most, fn.active);
            await new Promise((r) => setTimeout(r, 1));
            fn.active -= 1;
            if (fn.fail) return { ok: false, body: null, statusCode: 503, contentType: '', error: 'HTTP 503' };
            const closest = url.includes('/getClosestImage/');
            return { ok: true, body: closest ? Buffer.from(closestFor(url)) : JPEG, statusCode: 200, contentType: closest ? 'application/json' : 'image/jpeg', error: null };
        };
        return Object.assign(fn, { calls: [], active: 0, most: 0, fail: false });
    }
    // LOT 98: these tests keep the AIA prewarm of LOT 97 alone; LASCO C2 after it: tests/helioviewer-lot98.test.js.
    const start = async (helioviewer = {}, options = {}) => { const fetch = fakeHelioviewer(); return { fetch, ...(await startProxy({ helioviewer: { fetch, prewarmLaterSources: [], ...helioviewer }, ...options })) }; };
    const prewarm = (port, headers = { 'X-Prewarm-Token': TOKEN }, method = 'GET') => request(port, '/nasaproxy/helioviewer/prewarm', { headers, method });
    const finished = (log, n = 1) => vi.waitFor(() => expect(log.filter((l) => l.includes('] prewarm ') && l.includes(' requests,'))).toHaveLength(n), { timeout: 5000 });

    it('403 without the token, with another one, or when the server has none; nothing is asked and the token is not written anywhere', async () => {
        const { port, fetch, log } = await start();
        for (const headers of [{}, { 'X-Prewarm-Token': '' }, { 'X-Prewarm-Token': `${TOKEN}x` }]) {
            const r = await prewarm(port, headers);
            expect([r.status, r.json.proxyError, r.headers['cache-control']]).toEqual([403, 'forbidden', 'no-store']);
        }
        expect((await request(port, `/helioviewer/prewarm?token=${TOKEN}`)).status).toBe(403); // an address ends up in access logs
        const none = await start({}, { prewarmToken: '' });
        for (let i = 0; i < 2; i += 1) expect((await prewarm(none.port, { 'X-Prewarm-Token': '' })).status).toBe(403);
        expect((await prewarm(none.port)).status).toBe(403);
        expect(none.log.filter((l) => l.includes('PREWARM_TOKEN is not set'))).toHaveLength(1);
        expect([...fetch.calls, ...none.fetch.calls]).toEqual([]);
        const ok = await prewarm(port);
        await finished(log);
        expect(JSON.stringify([ok.json, log])).not.toContain(TOKEN);
        expect([prewarmTokenMatches('a', 'a'), prewarmTokenMatches('a', 'b'), prewarmTokenMatches('', ''), prewarmTokenMatches(undefined, 'a')]).toEqual([true, false, false, false]);
    });

    it('other methods, parameters and foreign pages are refused; guessing is limited per client', async () => {
        const { port, fetch } = await start({ clientPerMinute: 4 });
        expect((await prewarm(port, { 'X-Prewarm-Token': TOKEN }, 'HEAD')).status).toBe(405);
        expect((await request(port, '/helioviewer/prewarm?x=1', { headers: { 'X-Prewarm-Token': TOKEN } })).status).toBe(400);
        expect((await prewarm(port, { 'X-Prewarm-Token': TOKEN, Origin: 'https://evil.example' })).status).toBe(403);
        await prewarm(port, {});
        await prewarm(port, {});
        expect((await prewarm(port, {})).json.proxyError).toBe('client-rate-limited');
        expect(fetch.calls).toEqual([]);
    });

    it('answers at once with a summary, then asks for at most 30, the newest first, two at a time', async () => {
        const { port, fetch, log, cacheDirectory } = await start();
        const r = await prewarm(port);
        expect(r.status).toBe(202);
        expect(r.json).toMatchObject({ proxyStatus: 'prewarm-started', maxRequests: 30, lastRun: null,
            frames: { from: '2026-12-11T18:30:00Z', to: '2026-12-12T18:00:00Z', total: 192, cached: 0, missing: 192, recheck: 0 } });
        await finished(log);
        expect(fetch.calls).toHaveLength(30);
        expect(fetch.most).toBe(2);
        expect(fetch.calls.slice(0, 2).map((u) => new URL(u).search)).toEqual(['?date=2026-12-12T18:00:00Z&sourceId=10', '?date=2026-12-12T18:00:00Z&sourceId=13']);
        expect(fs.readdirSync(path.join(cacheDirectory, 'helioviewer-frames'))).toHaveLength(20);
        const second = (await prewarm(port)).json;
        expect(second.frames).toMatchObject({ cached: 20, missing: 172 });
        expect(second.lastRun).toMatchObject({ requests: 30, saved: 20, failed: 0, stopped: 'prewarm-limit' });
    });

    it('repeated, it fills the day; then nothing is asked, and the page is served from the cache', async () => {
        const { port, fetch, log, clock } = await start();
        for (let i = 1; i <= 10; i += 1) { await prewarm(port); await finished(log, i); clock.t += MIN; }
        const done = await prewarm(port);
        expect(done.json.frames).toMatchObject({ cached: 192, missing: 0 });
        await vi.waitFor(() => expect(fetch.active).toBe(0));
        const before = fetch.calls.length;
        for (const width of [512, 1024]) for (const source of [10, 13]) {
            expect((await request(port, `/helioviewer/frame?date=2026-12-12T03:30Z&sourceId=${source}&width=${width}`)).headers['x-proxy-status']).toBe('cache-fresh');
        }
        expect(fetch.calls.length).toBe(before);
        clock.t += 30 * MIN; // the next call of the cron job: one new step, the recent ones again
        const next = await prewarm(port);
        expect(next.json.frames).toMatchObject({ missing: 4 });
        await finished(log, 11 + (done.status === 202 ? 1 : 0));
        expect(fetch.calls.length - before).toBeLessThanOrEqual(14);
        expect((await prewarm(port)).json).toMatchObject({ proxyStatus: 'prewarm-complete', frames: { missing: 0, recheck: 0 } });
    // LOT 106: explicit budget for this one test (no global timeout is raised). Its work is real disk work of the proxy:
    // up to 12 prewarm runs, each checking the 192 frames of the day on disk (existsSync) and writing up to 20 JPEGs + JSON
    // with writeFileSync/renameSync. Typically 2.5-3 s; on this Windows machine a synchronous file write sometimes
    // stalls for 2.5-5.5 s (tmp/lot106 profile: the same 10 runs took 1.7 s, then 4.6 s and 7.2 s, with the extra time
    // in one blocked write), which failed it at 5.2 s even when run alone. A fake timer cannot help (the time is not in
    // timers) and the heavy project would not either (it failed alone); 15 s keeps the margin, the assertions are unchanged.
    }, 15_000);

    it('leaves room for visitors, runs once at a time, and stops when Helioviewer does not answer', async () => {
        const a = await start({ upstreamPerMinute: 30 }); // 20 kept for visitors
        const both = await Promise.all([prewarm(a.port), prewarm(a.port)]);
        expect(both.map((r) => r.json.proxyStatus).sort()).toEqual(['prewarm-already-running', 'prewarm-started']);
        await finished(a.log);
        expect(a.fetch.calls).toHaveLength(10);
        expect((await prewarm(a.port)).json.lastRun.stopped).toBe('budget-reserved-for-visitors');
        expect((await request(a.port, '/helioviewer/closest-image?date=2026-12-12T06:00Z&sourceId=10')).status).toBe(200);
        const b = await start();
        b.fetch.fail = true;
        await prewarm(b.port);
        await finished(b.log);
        expect(b.fetch.calls.length).toBeLessThanOrEqual(4);
        expect(JSON.parse(fs.readFileSync(path.join(b.cacheDirectory, 'helioviewer_prewarm_last.json'), 'utf8'))).toMatchObject({ saved: 0, stopped: 'helioviewer-not-answering', lastError: 'HTTP 503' });
    });

    it('a closed server asks for nothing more', async () => {
        const { port, server, fetch } = await start();
        await prewarm(port);
        server.close(); server.closeAllConnections();
        await new Promise((r) => setTimeout(r, 100));
        expect(fetch.calls.length).toBeLessThan(10);
    });
});
