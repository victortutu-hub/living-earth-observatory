// INS-03: the observed images of "Inside the Sun" (shells 5-9), the same frames as the page.
//
// Requests: the page's own Helioviewer client abstraction (src/sun/helioviewer-client.js: the observatory proxy only, the
// shared request runtime, the browser cache of the Living Sun images under sun:hv:, bounded by the page's 30 MB LRU).
// What the page already holds is read from that cache first (closest-image record, header, tiles); only what is missing
// goes to the proxy, under its limits. A picture that does not come leaves its shell plain, marked "not loaded": no
// error, the scene goes on. Imported by the interior controller only (dynamic, at the click on "Inside the Sun").
//
// The scene time is the page's: INS-04, given by sun-app.js (getSceneTime); read from its time field and its "Now"
// button (never changed) only when it is not given.
import { SUN_CORONA, SUN_CORONA_MAX_OFFSET_MS, SUN_CORONA_TILES, SUN_INSTRUMENTS, SUN_TILE_PX, closestImageDate } from './helioviewer-client.js';
import { coronaFrameFromHeader, imageFrameFromHeader } from './sun-imagery-geometry.js';
import { observationAge } from './sun-format.js?v=ins07';
import { OBSERVED_SHELLS, coronaTooFar, observedResolution, tilePictureGeometry } from './sun-interior-projection.js?v=ins07';

/** INS-04: what the detail panel reads from the image's own header: its wavelength (Å) and filter, when given. */
export function headerFacts(header) {
  const k = header?.keywords || {};
  const out = {};
  if (typeof k.WAVELNTH === 'number' && Number.isFinite(k.WAVELNTH) && k.WAVELNTH > 0) out.wavelength = k.WAVELNTH;
  if (typeof k.FILTER === 'string' && k.FILTER.trim()) out.filter = k.FILTER.trim();
  return out;
}

const SDO_TILES = Object.freeze([[-1, -1], [0, -1], [-1, 0], [0, 0]].map(([x, y]) => Object.freeze({ x, y })));

/** The page's scene time: its time field ("YYYY-MM-DD HH:MM UTC") and its Now button (aria-pressed). */
export function pageScene(doc, now = Date.now()) {
  const followNow = doc?.getElementById?.('sunTimeNow')?.getAttribute?.('aria-pressed') === 'true';
  const m = /^\s*(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/.exec(doc?.getElementById?.('sunTime')?.value || '');
  const ms = m ? Date.parse(`${m[1]}T${m[2]}:00Z`) : NaN;
  if (followNow || !Number.isFinite(ms)) return { sceneMs: now, followNow: true };
  return { sceneMs: ms, followNow: false };
}

/** The instrument of an observed shell: { key, sourceId, label, instrument }. */
export function shellInstrument(id) {
  const key = OBSERVED_SHELLS[id]?.key;
  if (!key) return null;
  return key === SUN_CORONA.key ? SUN_CORONA : SUN_INSTRUMENTS.find((item) => item.key === key) || null;
}

/** "HMI Continuum · 13:20:07 UTC · observed 16 min before the scene time" (as in the page's instrument list). */
export function observedLine(result, { now = Date.now(), sceneMs, followNow }) {
  const label = shellInstrument(result.id)?.label || '';
  if (result.status === 'far') {
    return `${label}: none within ${SUN_CORONA_MAX_OFFSET_MS / 3_600_000} h of the scene time · latest at Helioviewer ${result.observedAt.slice(0, 16).replace('T', ' ')} UTC`;
  }
  if (result.status !== 'ready') return `${label} · not loaded`;
  const age = observationAge(result.observedAt, { now, sceneTime: new Date(sceneMs).toISOString(), followNow });
  return `${label} · ${result.observedAt.slice(11, 19)} UTC · ${age}${result.partial ? ` · ${result.partial} tile${result.partial > 1 ? 's' : ''} missing` : ''}`;
}

/**
 * Loads the picture of each observed shell.
 * @param {{ client: ReturnType<typeof import('./helioviewer-client.js').createHelioviewerClient>, scene: { sceneMs: number, followNow: boolean },
 *   compact: boolean, signal?: AbortSignal, makeCanvas: (size: number) => HTMLCanvasElement,
 *   decode?: (blob: Blob) => Promise<ImageBitmap> }} options
 */
export function createObservedLoader({ client, scene, compact, signal = null, makeCanvas, decode = (blob) => createImageBitmap(blob) }) {
  const date = closestImageDate(new Date(scene.sceneMs), { followNow: scene.followNow });

  async function closestOf(sourceId) {
    // The page's record first (no network); else the proxy.
    const cached = await client.cachedClosest?.(sourceId, date, { followNow: scene.followNow }).catch(() => null);
    if (cached) return cached;
    const answer = await client.closestImage(sourceId, date, { signal });
    return answer.data;
  }

  async function picture(id, tiles, scale, geo) {
    const canvas = makeCanvas(geo.size);
    const ctx = canvas.getContext('2d');
    let drawn = 0;
    await Promise.all(tiles.map(async ({ x, y }) => {
      try {
        const { blob } = await client.tile(id, x, y, scale, { signal });
        const bitmap = await decode(blob);
        ctx?.drawImage(bitmap, (x + 1) * SUN_TILE_PX - geo.crop, (y + 1) * SUN_TILE_PX - geo.crop);
        bitmap.close?.();
        drawn += 1;
      } catch (_) { /* a missing tile stays dark; counted below */ }
    }));
    return { canvas, drawn };
  }

  /** @returns {Promise<{ id: number, status: 'ready'|'far'|'not loaded', observedAt?: string, canvas?: HTMLCanvasElement, geo?: object, frame?: object, partial?: number }>} */
  async function load(id) {
    const item = shellInstrument(id);
    if (!item) return { id, status: 'not loaded' };
    try {
      const image = await closestOf(item.sourceId);
      if (!image?.id) return { id, status: 'not loaded' };
      if (item === SUN_CORONA) {
        // The page's rule: a C2 image farther than 3 h from the scene time is not drawn; its time is said instead.
        if (coronaTooFar(image.observedAt, scene.sceneMs, SUN_CORONA_MAX_OFFSET_MS)) return { id, status: 'far', observedAt: image.observedAt };
        const header = (await client.imageHeader(image.id, { signal })).data;
        const frame = coronaFrameFromHeader(header);
        if (!frame.ok) return { id, status: 'not loaded' };
        const geo = tilePictureGeometry(frame, SUN_CORONA.tileScale, 2 * SUN_TILE_PX);
        const { canvas, drawn } = await picture(image.id, SUN_CORONA_TILES, SUN_CORONA.tileScale, geo);
        if (!drawn) return { id, status: 'not loaded' };
        return { id, status: 'ready', observedAt: frame.observedAt, canvas, geo, frame, partial: SUN_CORONA_TILES.length - drawn, ...headerFacts(header) };
      }
      const header = (await client.imageHeader(image.id, { signal })).data;
      const frame = imageFrameFromHeader(image, header);
      if (!frame.ok) return { id, status: 'not loaded' };
      const { scale, size } = observedResolution({ compact });
      const geo = tilePictureGeometry(frame, scale, size);
      const { canvas, drawn } = await picture(image.id, SDO_TILES, scale, geo);
      if (!drawn) return { id, status: 'not loaded' };
      return { id, status: 'ready', observedAt: frame.observedAt || image.observedAt, canvas, geo, frame, partial: SDO_TILES.length - drawn, ...headerFacts(header) };
    } catch (_) {
      return { id, status: 'not loaded' };
    }
  }
  return Object.freeze({ date, load, ids: Object.keys(OBSERVED_SHELLS).map(Number) });
}
