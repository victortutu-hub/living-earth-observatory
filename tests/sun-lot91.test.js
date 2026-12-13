// LOT 91: the picture never waits for the browser database.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SUN_CACHE_READ_WAIT_MS, SUN_CACHE_WRITE_MAX_HOLD_MS, createBackgroundCache } from '../src/sun/sun-cache.js';
import { createHelioviewerClient } from '../src/sun/helioviewer-client.js';

/** A database in memory; `stuck` reads and writes do not answer until open(). */
function fakeDatabase({ stuck = false } = {}) {
  const records = new Map();
  let open;
  const gate = stuck ? new Promise((resolve) => { open = resolve; }) : Promise.resolve();
  return {
    records, writes: [], open: () => open?.(),
    get: vi.fn(async (key) => { await gate; return records.get(key) || null; }),
    async set(key, value, meta) { this.writes.push(key); await gate; const r = { ...meta, key, value, storedAt: Date.now() }; records.set(key, r); return r; },
  };
}

beforeEach(() => vi.useFakeTimers({ now: Date.parse('2026-12-13T12:00:00Z') }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('LOT 91: the background cache', () => {
  it('a record is usable at once; nothing is written before the picture is shown, then one at a time', async () => {
    const db = fakeDatabase();
    const cache = createBackgroundCache({ base: db });
    const stored = vi.fn(); cache.onStored(stored);
    await cache.set('a', 1); await cache.set('b', 2);
    expect((await cache.get('a')).value).toBe(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(db.writes).toEqual([]);
    cache.release();
    await vi.advanceTimersByTimeAsync(2000);
    expect(db.writes).toEqual(['a', 'b']);
    expect(cache.waiting).toBe(0);
    expect(stored).toHaveBeenCalledTimes(1);
    expect((await cache.get('b')).value).toBe(2);
  });

  it('without any picture the records are still written, late', async () => {
    const db = fakeDatabase(); const cache = createBackgroundCache({ base: db });
    await cache.set('a', 1);
    await vi.advanceTimersByTimeAsync(SUN_CACHE_WRITE_MAX_HOLD_MS + 100);
    expect(db.writes).toEqual(['a']);
  });

  it('a busy database costs one short wait in all, and its answer is still there for a failed request', async () => {
    const db = fakeDatabase({ stuck: true }); const cache = createBackgroundCache({ base: db });
    db.records.set('a', { key: 'a', value: 1, storedAt: Date.now() });
    const t0 = Date.now();
    const first = cache.get('a');
    await vi.advanceTimersByTimeAsync(SUN_CACHE_READ_WAIT_MS);
    expect(await first).toBeNull();
    const second = cache.get('b');
    await vi.advanceTimersByTimeAsync(1);
    expect(await second).toBeNull();
    expect(Date.now() - t0).toBeLessThan(SUN_CACHE_READ_WAIT_MS + 20);
    const late = cache.stored('a', { staleTtl: 60_000 });
    db.open();
    expect((await late).value).toBe(1);
  });

  it('nothing is written after dispose; a failed write is reported and does not stop the next', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const db = fakeDatabase(); const set = db.set.bind(db);
    db.set = async (key, ...rest) => { if (key === 'bad') throw new Error('quota'); return set(key, ...rest); };
    const cache = createBackgroundCache({ base: db }); cache.release();
    await cache.set('bad', 1); await cache.set('good', 2);
    await vi.advanceTimersByTimeAsync(2000);
    expect(db.writes).toEqual(['good']);
    expect(warn).toHaveBeenCalledTimes(1);
    await cache.set('late', 3); cache.dispose();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(db.writes).toEqual(['good']);
    warn.mockRestore();
  });
});

describe('LOT 91: the Helioviewer client over it', () => {
  const header = { proxyStatus: 'live', data: { id: '7', keywords: {} } };

  it('header and tile arrive while the database does not answer at all', async () => {
    const db = fakeDatabase({ stuck: true });
    vi.stubGlobal('fetch', vi.fn(async (url) => (url.includes('/tile') ? new Response(new Blob(['png'])) : new Response(JSON.stringify(header)))));
    const client = createHelioviewerClient({ base: 'http://127.0.0.1:8798', cache: db });
    const both = client.imageHeader('7').then(async (h) => [h, await client.tile('7', 0, 0, 4.8)]);
    await vi.advanceTimersByTimeAsync(SUN_CACHE_READ_WAIT_MS + 50);
    const [h, tile] = await both;
    expect([h.state, h.data.id, tile.state, tile.blob.size]).toEqual(['live', '7', 'live', 3]);
    expect(db.writes).toEqual([]);
    client.dispose();
  });

  it('offline with a slow database: the saved copy is shown as stale instead of an error', async () => {
    const db = fakeDatabase({ stuck: true });
    db.records.set('sun:hv:header:7', { key: 'sun:hv:header:7', value: header, storedAt: Date.now() - 86_400_000 });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    const client = createHelioviewerClient({ base: 'http://127.0.0.1:8798', cache: db });
    const answer = client.imageHeader('7');
    await vi.advanceTimersByTimeAsync(SUN_CACHE_READ_WAIT_MS + 10);
    db.open();
    expect(await answer).toMatchObject({ state: 'stale', data: { id: '7' }, meta: { error: 'offline' } });
    const failed = expect(client.tile('7', 0, 0, 4.8)).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(3000);
    await failed;
    client.dispose();
  });
});
