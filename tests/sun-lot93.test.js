// LOT 93 (SUN-05): the SDO time-lapse: steps, gaps, the queue and its limits, the playback, the browser cache.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import { SUN_LAPSE_DECODED, SUN_LAPSE_MAX_PAUSES, SUN_LAPSE_PLANS, createLapseLoader, createLapsePlayer, cursorStep, lapseSlots, readyStep } from '../src/sun/sun-timelapse.js';
import { lapseMessage } from '../src/sun/sun-timelapse-panel.js';
import { cacheControlMs, createHelioviewerClient, frameIsMissing, frameUrl } from '../src/sun/helioviewer-client.js';
import { sunCacheVictims } from '../src/sun/sun-cache.js';
import { fieldEdge, imageFrameFromHeader, imageRecordFromHeader } from '../src/sun/sun-imagery-geometry.js';

const text = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const NOW = Date.parse('2026-12-14T10:47:12Z');
const flush = async () => { for (let i = 0; i < 30; i += 1) await Promise.resolve(); };
const http = (status, retryAfterMs = null) => Object.assign(new Error(`HTTP ${status}`), { status, retryAfterMs });
const frameOf = (slot, extra = {}) => ({ missing: false, imageId: slot, observedAt: slot, blob: { size: 1000 }, state: 'live', ...extra });

beforeEach(() => vi.useFakeTimers({ now: NOW }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('LOT 93: steps and gaps', () => {
  it('48 steps of 30 min (24 of 1 h on a phone) up to the scene time, never after now', () => {
    const wide = lapseSlots(NOW, SUN_LAPSE_PLANS.wide, NOW);
    expect([wide.length, wide[0], wide.at(-1)]).toEqual([48, '2026-12-13T11:00Z', '2026-12-14T10:30Z']);
    const narrow = lapseSlots(Date.parse('2026-12-10T08:10:00Z'), SUN_LAPSE_PLANS.narrow, NOW);
    expect([narrow.length, narrow[0], narrow[1], narrow.at(-1)]).toEqual([24, '2026-12-09T09:00Z', '2026-12-09T10:00Z', '2026-12-10T08:00Z']);
    expect(lapseSlots(NOW + 3_600_000, SUN_LAPSE_PLANS.wide, NOW)).toEqual(wide);
    expect([SUN_LAPSE_PLANS.wide.width, SUN_LAPSE_PLANS.narrow.width]).toEqual([1024, 512]);
  });

  it('an image farther than 15 min from its step is not an image of that step', () => {
    expect(frameIsMissing('2026-12-12T12:00Z', '2026-12-12T11:59:38Z')).toBe(false);
    expect(frameIsMissing('2026-12-12T12:00Z', '2026-12-12T12:15:01Z')).toBe(true);
    expect(frameIsMissing('2026-12-12T12:00Z', '')).toBe(true);
  });
});

describe('LOT 93: the loader', () => {
  const plan = { ...SUN_LAPSE_PLANS.wide, count: 8 };
  const slots = lapseSlots(NOW, plan, NOW);

  it('nothing before start(); newest first, at most 4 at a time', async () => {
    const open = []; const asked = [];
    const loader = createLapseLoader({ slots, plan, load: (slot) => { asked.push(slot); return new Promise((resolve) => open.push(() => resolve(frameOf(slot)))); } });
    expect(asked).toEqual([]);
    loader.start();
    expect(asked).toEqual([...slots].reverse().slice(0, 4));
    open.shift()(); await flush();
    expect(asked).toHaveLength(5);
    while (open.length) { open.shift()(); await flush(); }
    expect(loader.summary()).toMatchObject({ phase: 'done', ready: 8, bytes: 8000 });
  });

  it('a step without an image, or with the image of another step, is missing: nothing takes its place', async () => {
    const loader = createLapseLoader({ slots, plan, load: async (slot) => (slot === slots[3] ? frameOf(slot, { missing: true, blob: null }) : frameOf(slot, slot === slots[5] ? { imageId: slots[6] } : {})) });
    loader.start(); await flush();
    expect(loader.steps.map((s) => s.status)).toEqual(['ready', 'ready', 'ready', 'missing', 'ready', 'missing', 'ready', 'ready']);
    expect(readyStep(loader.steps, 3, -1)).toBe(2);
    const gap = ['ready', 'missing', 'missing', 'missing', 'ready'].map((status) => ({ status }));
    expect([cursorStep(gap, 1), cursorStep(gap, 3), cursorStep(gap, 1, 1), cursorStep(gap, 3, -1), cursorStep(gap, 4), cursorStep(gap.slice(0, 3), 2, 1)]).toEqual([0, 4, 4, 0, 4, 0]);
    expect(lapseMessage(loader.summary())).toBe('6 of 8 frames loaded; 2 steps without an SDO image (hollow marks).');
  });

  it('429: the whole queue waits Retry-After once, then goes on; every frame arrives', async () => {
    let refuse = true; let calls = 0;
    const loader = createLapseLoader({ slots, plan, load: async (slot) => { calls += 1; if (refuse) throw http(429, 20_000); return frameOf(slot); } });
    loader.start(); await flush();
    expect(calls).toBe(4);
    expect(loader.summary().phase).toBe('paused');
    expect(lapseMessage(loader.summary())).toContain('loading goes on in about 20 s');
    refuse = false;
    await vi.advanceTimersByTimeAsync(19_000);
    expect(calls).toBe(4);
    await vi.advanceTimersByTimeAsync(1_100);
    expect([loader.summary().phase, loader.summary().ready, calls]).toEqual(['done', 8, 12]);
  });

  it('429 without end, or a long wait: the loader stops by itself and waits for the user', async () => {
    let calls = 0;
    const loader = createLapseLoader({ slots, plan, load: async () => { calls += 1; throw http(429, 1000); } });
    loader.start();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(loader.summary().phase).toBe('limited');
    expect(calls).toBe(4 * (SUN_LAPSE_MAX_PAUSES + 1));
    expect(vi.getTimerCount()).toBe(0);
    const long = createLapseLoader({ slots, plan, load: async () => { throw http(429, 1_800_000); } });
    long.start(); await flush();
    expect(long.summary().phase).toBe('limited');
    expect(lapseMessage(long.summary())).toBe('Loading stopped: the request limit of the proxy is reached (free again in about 30 min). The still image stays on screen.');
  });

  it('no proxy: stops after a few failures with a clear message; the retry is the user\'s', async () => {
    let down = true; let calls = 0;
    const loader = createLapseLoader({ slots, plan, load: async (slot) => { calls += 1; if (down) throw new Error('Failed to fetch'); return frameOf(slot); } });
    loader.start(); await flush();
    expect(calls).toBeLessThanOrEqual(7);
    expect(lapseMessage(loader.summary())).toBe('The last frames did not arrive (Failed to fetch): trying again in about 5 s.');
    await vi.advanceTimersByTimeAsync(600_000);
    expect(calls).toBeLessThanOrEqual(21); // three rounds, then silence
    expect(vi.getTimerCount()).toBe(0);
    expect(lapseMessage(loader.summary())).toBe('Time-lapse unavailable (Failed to fetch). The still image stays on screen.');
    down = false; loader.retry(); await flush();
    expect(loader.summary()).toMatchObject({ phase: 'done', ready: 8 });
  });

  it('four dropped connections together are only a short wait; a proxy without the route stops at once', async () => {
    let calls = 0;
    const loader = createLapseLoader({ slots, plan, load: async (slot) => { calls += 1; if (calls <= 4) throw http(502); return frameOf(slot); } });
    loader.start(); await vi.advanceTimersByTimeAsync(5_100);
    expect(loader.summary()).toMatchObject({ phase: 'done', ready: 8, failed: 0 });
    calls = 0;
    const old = createLapseLoader({ slots, plan, load: async () => { calls += 1; throw http(404); } });
    old.start(); await flush();
    expect([old.summary().phase, vi.getTimerCount()]).toEqual(['unavailable', 0]);
    expect(calls).toBeLessThanOrEqual(8);
  });

  it('one frame that fails is asked twice more, then marked', async () => {
    const asked = [];
    const loader = createLapseLoader({ slots, plan, load: async (slot) => { asked.push(slot); if (slot === slots[4]) throw http(502); return frameOf(slot); } });
    loader.start(); await flush();
    expect(asked.filter((s) => s === slots[4])).toHaveLength(3);
    expect(loader.steps[4].status).toBe('failed');
    expect(loader.summary()).toMatchObject({ phase: 'done', ready: 7, failed: 1 });
  });

  it('after dispose: aborted, no timer, no change', async () => {
    const onChange = vi.fn(); let aborted = null; let end;
    const loader = createLapseLoader({ slots, plan, onChange, load: (slot, { signal }) => { aborted = signal; return new Promise((resolve) => { end = () => resolve(frameOf(slot)); }); } });
    loader.start(); onChange.mockClear();
    loader.dispose(); end(); await flush();
    expect([aborted.aborted, onChange.mock.calls.length, vi.getTimerCount(), loader.summary().ready]).toEqual([true, 0, 0, 0]);
  });
});

describe('LOT 93: the playback', () => {
  function rig(statuses) {
    const steps = statuses.map((status, i) => ({ slot: String(i), status, frame: status === 'ready' ? { blob: i } : null }));
    const closed = []; const seen = []; let run = null; let t = 1000;
    const player = createLapsePlayer({ steps, onShow: () => seen.push(player.index), decode: async (i) => ({ i, close: () => closed.push(i) }), raf: (f) => { run = f; return 1; }, caf: () => { run = null; } });
    const step = async (ms) => { t += ms; const f = run; run = null; f?.(t); await flush(); };
    return { steps, player, closed, seen, step, get running() { return Boolean(run); } };
  }
  const order = (seen) => seen.filter((v, i) => v !== seen[i - 1]);

  it('plays only real frames, in time order; the gap is passed over; loop and end', async () => {
    const r = rig(['ready', 'missing', 'ready', 'ready', 'waiting']);
    await r.player.show(3);
    expect(r.player.bitmap.i).toBe(3);
    r.player.setLoop(false);
    r.player.play();
    for (let i = 0; i < 12; i += 1) await r.step(260);
    expect(order(r.seen)).toEqual([3, 0, 2, 3]);
    expect([r.player.playing, r.running]).toEqual([false, false]);
    r.seen.length = 0; r.player.setLoop(true); r.player.play();
    for (let i = 0; i < 9; i += 1) await r.step(260);
    expect(order(r.seen).slice(0, 6)).toEqual([3, 0, 2, 3, 0, 2]);
  });

  it('the speed is frames per second; a hidden page does not catch up', async () => {
    const r = rig(Array(40).fill('ready'));
    await r.player.show(0); r.player.setSpeed(8); r.player.play();
    for (let i = 0; i < 121; i += 1) await r.step(1000 / 60);
    expect(r.player.index).toBeGreaterThanOrEqual(14);
    expect(r.player.index).toBeLessThanOrEqual(16);
    const before = r.player.index;
    await r.step(60_000); await r.step(16);
    expect(r.player.index).toBe(before + 1);
  });

  it('few decoded pictures are kept; all are closed at the end', async () => {
    const r = rig(Array(30).fill('ready'));
    for (let i = 0; i < 30; i += 1) await r.player.show(i);
    expect(r.closed.length).toBe(30 - SUN_LAPSE_DECODED);
    r.player.dispose();
    expect(r.closed.length).toBe(30);
    expect(r.player.bitmap).toBeNull();
  });
});

describe('LOT 93: the frame request and the browser cache', () => {
  const memory = () => { const m = new Map(); return { m, get: async (k) => m.get(k) || null, set: async (k, value, meta) => { const r = { ...meta, key: k, value, storedAt: Date.now() }; m.set(k, r); return r; } }; };
  const reply = (headers = {}, status = 200) => new Response(status === 200 ? new Blob(['jpeg']) : '{}', { status, headers: { 'x-observed-at': '2026-12-12T12:00:09.000Z', 'x-image-id': '194791021', 'x-proxy-status': 'live', 'cache-control': 'public, max-age=2592000', ...headers } });

  it('the time shown is the one of the answer, not of the request; a second look asks for nothing', async () => {
    const fetch = vi.fn(async () => reply()); vi.stubGlobal('fetch', fetch);
    const client = createHelioviewerClient({ base: 'http://127.0.0.1:8787', cache: memory() });
    const first = await client.frame(10, '2026-12-12T12:00Z', 1024);
    expect(first).toMatchObject({ missing: false, imageId: '194791021', observedAt: '2026-12-12T12:00:09.000Z', state: 'live', cached: false });
    expect(fetch.mock.calls[0][0]).toBe(frameUrl('http://127.0.0.1:8787', 10, '2026-12-12T12:00Z', 1024));
    expect(await client.frame(10, '2026-12-12T12:00Z', 1024)).toMatchObject({ cached: true, observedAt: '2026-12-12T12:00:09.000Z' });
    expect(fetch).toHaveBeenCalledTimes(1);
    client.dispose();
  });

  it('a gap is said to be one, without a picture; an answer without its time is refused', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => (url.includes('T18') ? reply({ 'x-observed-at': '' }) : reply())));
    const client = createHelioviewerClient({ base: 'http://127.0.0.1:8787', cache: memory() });
    expect(await client.frame(10, '2026-12-12T14:00Z', 1024)).toMatchObject({ missing: true, blob: null });
    await expect(client.frame(10, '2026-12-12T18:00Z', 1024)).rejects.toThrow('without its observation time');
    client.dispose();
  });

  it('stale: from the proxy, or the browser copy when the network fails; 429 keeps its Retry-After', async () => {
    const cache = memory(); let next = () => reply({ 'cache-control': 'public, max-age=60' });
    vi.stubGlobal('fetch', vi.fn(async () => next()));
    const client = createHelioviewerClient({ base: 'http://127.0.0.1:8787', cache });
    await client.frame(10, '2026-12-12T12:00Z', 1024);
    vi.setSystemTime(NOW + 61_000);
    next = () => { throw new TypeError('offline'); };
    expect(await client.frame(10, '2026-12-12T12:00Z', 1024)).toMatchObject({ state: 'stale', cached: true });
    next = () => reply({ 'x-proxy-status': 'stale-cache', 'cache-control': 'no-store' });
    expect(await client.frame(10, '2026-12-12T12:00Z', 1024)).toMatchObject({ state: 'stale', cached: false });
    next = () => reply({ 'retry-after': '37' }, 429);
    await expect(client.frame(10, '2026-12-12T12:00Z', 1024)).rejects.toMatchObject({ status: 429, retryAfterMs: 37_000 });
    client.dispose();
    expect([cacheControlMs('public, max-age=60'), cacheControlMs('no-store'), cacheControlMs(null)]).toEqual([60_000, 0, 0]);
  });

  it('the frames live under the image limit: the least recently used go first, record and JPEG together', () => {
    const rec = (key, storedAt, sizeBytes, value) => ({ key: `sun:hv:${key}`, storedAt, sizeBytes, value });
    const records = [rec('framejpg:1:1024', 1, 100), rec('frame:10:a', 1, 1, { id: '1' }), rec('framejpg:2:1024', 2, 100), rec('frame:10:b', 2, 1, { id: '2' }), rec('tile:3:4.8:0:0', 3, 100)];
    expect(sunCacheVictims(records, { targetBytes: 210 })).toEqual(['sun:hv:framejpg:1:1024', 'sun:hv:frame:10:a']);
  });
});

describe('LOT 93: geometry and page', () => {
  it('a frame is placed from its own header: the same record and disc as Helioviewer gives', () => {
    const keywords = { 'DATE-OBS': '2026-12-12T12:00:09.349', NAXIS1: 4096, NAXIS2: 4096, CDELT1: 0.60000002, CDELT2: 0.60000002, CRPIX1: 2048.5, CRPIX2: 2048.5, CRVAL1: 0, CRVAL2: 0, CROTA2: 0, DSUN_OBS: 147314310000, RSUN_OBS: 974.52064, RSUN_REF: 696000000, CRLN_OBS: 58.43528, CRLT_OBS: -0.54557836 };
    const image = imageRecordFromHeader(194791021, { keywords });
    expect(image.scale).toBeCloseTo(0.5908412234258238, 9); // the closest-image record of the same image (LOT 91 cache)
    expect([image.refPixelX, image.refPixelY, image.width, image.id]).toEqual([2048.5, 2048.5, 4096, '194791021']);
    const frame = imageFrameFromHeader(image, { keywords });
    const edge = fieldEdge(image, frame);
    // The disc in a 1024 px frame: its centre in the middle, RSUN_OBS / CDELT1 / 4 px wide.
    const px = 1024 / (edge.maxX - edge.minX);
    expect((frame.centre.x - edge.minX) * px).toBeCloseTo(512.125, 3);
    expect(frame.radius * px).toBeCloseTo(974.52064 / 0.60000002 / 4, 3);
    expect(imageFrameFromHeader(imageRecordFromHeader(1, {}), {}).ok).toBe(false);
  });

  it('the page: controls, the honest note, no crossfade around frames, the grid only on a paused exact frame', () => {
    const html = text('living-sun.html'); const app = text('src/sun/sun-app.js'); const panel = text('src/sun/sun-timelapse-panel.js');
    for (const id of ['sunLapseToggle', 'sunLapseCursor', 'sunLapsePlay', 'sunLapseSpeed', 'sunLapseLoop', 'sunLapseProgress', 'sunLapseStatus', 'sunLapseRetry']) expect(html).toContain(`id="${id}"`);
    expect(panel).toContain('min intervals; the motion between them is not shown.');
    expect(panel).toContain("autoplay = !reducedMotion()");
    expect(app).toContain("shown !== 'lapse' && kind !== shown");
    expect(app).toContain('showGrid: showGrid && frame.exact && !frame.playing');
  });
});
