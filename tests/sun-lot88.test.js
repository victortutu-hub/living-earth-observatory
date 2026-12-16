// LOT 88: before the first Living Sun deploy - bounded image cache, delayed image message with background retries,
// the title as a card, and the field edge softened only along the detector's own square.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { SUN_CACHE_MAX_BYTES, SUN_CACHE_MAX_CLOSEST, SUN_CACHE_TARGET_BYTES, createSunCacheKeeper, sunCacheVictims } from '../src/sun/sun-cache.js';
import { SUN_FIRST_TIMEOUT_MS, SUN_RETRY_TIMEOUT_MS, createHelioviewerClient } from '../src/sun/helioviewer-client.js';
import { FIELD_FADE_SOLAR_RADII, fieldEdge, skyDirections, viewTransform } from '../src/sun/sun-imagery-geometry.js';
import { sunRuntimeState } from '../src/sun/sun-runtime-state.js';
import { SUN_RETRY_DELAYS_MS } from '../src/sun/sun-app.js';
import { createPersistentCache } from '../src/core/runtime/persistent-cache.js';

const text = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const KB = 1024;

/** A cache in memory with the sizes of the records it is given. */
function fakeCache() {
  const records = new Map();
  return {
    records,
    put(key, sizeBytes, value = null) { records.set(key, { key, sizeBytes, value, storedAt: Date.now() }); },
    listPrefix: async (prefix) => [...records.values()].filter((r) => r.key.startsWith(prefix)),
    remove: async (key) => records.delete(key),
    total: () => [...records.values()].filter((r) => r.key.startsWith('sun:hv:')).reduce((s, r) => s + r.sizeBytes, 0),
  };
}
const image = (id, at, tiles = 4, size = 250 * KB) => [
  ...Array.from({ length: tiles }, (_, i) => ({ key: `sun:hv:tile:${id}:2.4:${i}:0`, sizeBytes: size, storedAt: at })),
  { key: `sun:hv:header:${id}`, sizeBytes: KB, storedAt: at },
];

describe('LOT 88: bounded image cache', () => {
  it('the maximum is 30 MB, with room between the target and the maximum for one more view', () => {
    expect(SUN_CACHE_MAX_BYTES).toBe(30 * KB * KB);
    expect(SUN_CACHE_MAX_BYTES - SUN_CACHE_TARGET_BYTES).toBeGreaterThanOrEqual(16 * 256 * KB);
  });

  it('whole images go, least recently used first; the displayed one stays; a "shown" record goes with its image', () => {
    const records = [...image('a', 1), ...image('b', 2), ...image('c', 3), { key: 'sun:hv:shown:10', sizeBytes: 400, storedAt: 1, value: { id: 'a' } }];
    const victims = sunCacheVictims(records, { targetBytes: 2100 * KB });
    expect(victims.sort()).toEqual([...image('a', 1).map((r) => r.key), 'sun:hv:shown:10'].sort());
    // Used again in this page: a is now the most recent, b goes first.
    expect(sunCacheVictims(records, { targetBytes: 2100 * KB, used: new Map([['a', 10]]) })).toContain('sun:hv:header:b');
    const kept = sunCacheVictims(records, { targetBytes: 0, keepId: 'a' });
    expect(kept.some((key) => key.includes(':a') || key.endsWith('shown:10'))).toBe(false);
    expect(sunCacheVictims(records, { targetBytes: 100 * KB * KB })).toEqual([]);
  });

  it('old closest-image records are bounded by number', () => {
    const records = Array.from({ length: SUN_CACHE_MAX_CLOSEST + 5 }, (_, i) => ({ key: `sun:hv:closest:10:${i}`, sizeBytes: 500, storedAt: i }));
    expect(sunCacheVictims(records).sort()).toEqual(['0', '1', '2', '3', '4'].map((i) => `sun:hv:closest:10:${i}`));
  });

  it('"Now" for 2 h (a new image of all six instruments every 5 min, 1.2"/px): the cache never passes 30 MB', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-13T08:00:00Z') });
    try {
      const cache = fakeCache();
      cache.put('eonet:other-observatory', 5 * KB * KB);
      let displayed = null;
      const keeper = createSunCacheKeeper({ cache, displayedId: () => displayed });
      let peak = 0; let stored = 0;
      for (let step = 0; step < 24; step += 1) {
        for (let sid = 0; sid < 6; sid += 1) {
          displayed = `${sid}-${step}`;
          cache.put(`sun:hv:closest:${sid}:${step}`, 500);
          for (let i = 0; i < 16; i += 1) {
            cache.put(`sun:hv:tile:${displayed}:1.2:${i}:0`, 240 * KB); stored += 240 * KB;
            keeper.schedule();
            peak = Math.max(peak, cache.total());
            await vi.advanceTimersByTimeAsync(60);
          }
          await vi.advanceTimersByTimeAsync(1000);
        }
        await vi.advanceTimersByTimeAsync(5 * 60_000 - 12_000);
      }
      expect(stored).toBeGreaterThan(500 * KB * KB);
      expect(peak).toBeLessThanOrEqual(SUN_CACHE_MAX_BYTES);
      expect(cache.total()).toBeLessThanOrEqual(SUN_CACHE_TARGET_BYTES + 16 * 240 * KB);
      expect([...cache.records.keys()].filter((key) => key.includes(`tile:${displayed}:`))).toHaveLength(16);
      expect(cache.records.has('eonet:other-observatory')).toBe(true);
      keeper.dispose();
      cache.put('sun:hv:tile:late:1.2:0:0', 60 * KB * KB); keeper.schedule();
      await vi.advanceTimersByTimeAsync(5000);
      expect(cache.records.has('sun:hv:tile:late:1.2:0:0')).toBe(true); // nothing runs after dispose
    } finally { vi.useRealTimers(); }
  });

  it('the shared cache lists one prefix with sizes', async () => {
    const cache = createPersistentCache();
    await cache.set('sun:hv:header:1', { a: 1 });
    await cache.set('eonet:x', { a: 1 });
    expect((await cache.listPrefix('sun:hv:')).map((r) => [r.key, r.sizeBytes])).toEqual([['sun:hv:header:1', 7]]);
    await expect(cache.listPrefix('')).rejects.toThrow(/prefix/);
  });
});

describe('LOT 88: a proxy that does not answer', () => {
  it('8 s for the first attempt, 20 s for the later ones, no hidden second attempt in the request runtime', async () => {
    const seen = [];
    const client = createHelioviewerClient({ base: 'http://127.0.0.1:8798', fetchJson: async (key, url, options) => { seen.push([options.timeout, options.retries]); return { state: 'live', data: {} }; } });
    await client.closestImage(10, '2026-12-12T16:00Z');
    await client.imageHeader('1', { timeout: SUN_RETRY_TIMEOUT_MS });
    expect(seen).toEqual([[SUN_FIRST_TIMEOUT_MS, 0], [SUN_RETRY_TIMEOUT_MS, 0]]);
    expect(SUN_FIRST_TIMEOUT_MS).toBe(8000);
    expect([...SUN_RETRY_DELAYS_MS]).toEqual([...SUN_RETRY_DELAYS_MS].sort((a, b) => a - b));
  });

  it('delayed is FALLBACK over the computed geometry, never loading and never live', () => {
    expect(sunRuntimeState({ astronomy: 'loaded', imagery: 'delayed' })).toMatchObject({ state: 'fallback', phase: 'ready', reason: 'geometry-only; imagery-delayed' });
    expect(text('src/sun/sun-app.js')).toContain("'SDO IMAGE DELAYED — GEOMETRY ONLY'");
  });
});

describe('LOT 88: field edge and title card', () => {
  it('only a narrow band inside the detector square (0.15 solar radii since LOT 100b), taken from the image record', () => {
    const img = { scale: 0.59, refPixelX: 2048.5, refPixelY: 2000, width: 4096, height: 4096 };
    const edge = fieldEdge(img, { radius: 960 });
    expect(FIELD_FADE_SOLAR_RADII).toBe(0.15);
    expect(edge.band).toBeCloseTo(144, 9);
    expect(edge.maxX - edge.minX).toBeCloseTo(4096 * 0.59, 9);
    expect(edge.maxY - edge.minY).toBeCloseTo(4096 * 0.59, 9);
    expect(edge.maxY).toBeCloseTo(2000 * 0.59, 9); // y down: the south side is refPixelY rows away
    expect(text('src/sun/sun-app.js')).not.toContain('createRadialGradient');
    expect(text('living-sun.html')).toContain('only its last 0.15 solar radii are faded to black for display');
  });

  it('Celestial N, E and W are P away from Solar N in both orientations', () => {
    const P = 11.2;
    const screenAngle = (dir, turn) => { // degrees clockwise from the top of the screen
      const t = viewTransform({ anchor: { x: 0, y: 0 }, fitRadiusPx: 100, pAngleDeg: turn });
      const s = t.toScreen(dir.x, -dir.y);
      return Math.atan2(s.x, -s.y) * 180 / Math.PI;
    };
    const { north, east, west } = skyDirections(P);
    const solar = { x: 0, y: 1 };
    // Sky: celestial north up, east left, west right, solar north P towards the east (left).
    expect([north, east, west, solar].map((d) => +screenAngle(d, P).toFixed(6))).toEqual([0, -90, 90, -P]);
    // Solar north up: the sky directions turned by P the other way.
    expect([north, east, west, solar].map((d) => +screenAngle(d, 0).toFixed(6))).toEqual([P, -90 + P, 90 + P, 0]);
  });

  it('the title uses the panel\'s card style, as large as its text, without a blurred scrim', () => {
    const css = text('styles/sun.css');
    expect(css).toMatch(/\.sun-brand \{ width: fit-content;[^}]*background: var\(--panel\); border: 1px solid var\(--line\); backdrop-filter: blur\(16px\); \}/);
    expect(css).not.toContain('.sun-brand::before');
  });
});
