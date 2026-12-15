// LOT 98 (SUN-07): the extended corona (SOHO/LASCO C2) of Living Sun, without network: the C2 frame from its own header,
// the agreement of the page with the proxy allow-list, the drawing (C2 under SDO, its Sun on the Sun of the SDO header,
// the occulter and the gap marked), the Fit of about 6 solar radii, the texts (observed, not simultaneous, SOHO credit,
// the latency said instead of a far image) and the time-lapse rules. Off by default: nothing of C2 before the switch.
import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import proxyModule from '../nasa-proxy-server.js';
import { SOURCE_DEFINITIONS } from '../src/config/source-registry.js';
import { platformRegistry } from '../src/core/platform-registry.js';
import { SUN_CORONA, SUN_CORONA_MAX_OFFSET_MS, SUN_CORONA_TILES, coronaProvenance } from '../src/sun/helioviewer-client.js';
import { HV_NOMINAL_RADIUS_ARCSEC, coronaFitZoom, coronaFrameFromHeader, discLayout } from '../src/sun/sun-imagery-geometry.js';
import { coronaMessage } from '../src/sun/sun-app.js';
import { coronaOutsideDay, lapseMessage } from '../src/sun/sun-timelapse-panel.js';
import { createLapseLoader, createLapsePlayer } from '../src/sun/sun-timelapse.js';

const text = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
afterEach(() => { vi.unstubAllGlobals(); });

// The keywords the proxy keeps for C2 image 194762182 (getJP2Header, observed 2026-12-11 12:00:34 UTC).
const C2_HEADER = { id: '194762182', keywords: {
  DATE_OBS: '2026/12/11', TIME_OBS: '12:00:33.625', TELESCOP: 'SOHO', INSTRUME: 'LASCO', DETECTOR: 'C2', FILTER: 'Orange', POLAR: 'Clear', EXPTIME: 25.0938,
  NAXIS1: 1024, NAXIS2: 1024, CUNIT1: 'ARCSEC', CDELT1: 11.9, CDELT2: 11.9, CRPIX1: 511.2, CRPIX2: 507.5, CRVAL1: 0, CRVAL2: 0,
  CROTA: 173.259, CROTA1: 173.259, CROTA2: 173.259, RSUN: 0, XCEN: 0, YCEN: 0, HV_ROCC_INNER: 2.3, HV_ROCC_OUTER: 8,
} };

describe('LOT 98: the C2 frame from its own header', () => {
  it('scale CDELT, the Sun at CRPIX from the middle of the raster (y down), the field of the 1024 px raster, the occulter of the header', () => {
    const f = coronaFrameFromHeader(C2_HEADER);
    expect(f.ok).toBe(true);
    expect(f.scale).toBe(11.9);
    expect(f.centre.x).toBeCloseTo(-0.8 * 11.9, 6); // measured on the delivered tiles: the occulter mask at (-0.5, +4.5) px
    expect(f.centre.y).toBeCloseTo(4.5 * 11.9, 6);
    expect(f.field).toEqual({ minX: -6092.8, maxX: 6092.8, minY: -6092.8, maxY: 6092.8 });
    expect(f.radius).toBe(HV_NOMINAL_RADIUS_ARCSEC);
    expect([f.occulterRadii, f.outerRadii, f.observedAt]).toEqual([2.3, 8, '2026-12-11T12:00:33.625Z']);
  });

  it('refuses what it cannot place: a missing keyword, non-square pixels, an unreadable date; an SDO header is not a C2 one', () => {
    const without = (key) => ({ keywords: Object.fromEntries(Object.entries(C2_HEADER.keywords).filter(([k]) => k !== key)) });
    expect(coronaFrameFromHeader(without('CRPIX2'))).toEqual({ ok: false, reason: 'header-missing-CRPIX2' });
    expect(coronaFrameFromHeader(without('TIME_OBS'))).toEqual({ ok: false, reason: 'header-missing-TIME_OBS' });
    expect(coronaFrameFromHeader({ keywords: { ...C2_HEADER.keywords, CDELT2: 12 } }).reason).toBe('header-pixels-not-square');
    expect(coronaFrameFromHeader({ keywords: { ...C2_HEADER.keywords, DATE_OBS: '11 Dec 2026' } }).reason).toBe('header-date-unreadable');
    expect(coronaFrameFromHeader({ keywords: { 'DATE-OBS': '2026-12-12T06:59:21', CDELT1: 0.6, CRPIX1: 2048.5, DSUN_OBS: 1.47e11 } }).ok).toBe(false);
    expect(coronaFrameFromHeader(null).ok).toBe(false);
  });

  it('the page asks the proxy only for what its allow-list holds: sourceId 4, its 4 tiles at 11.9"/px', () => {
    const { parseHelioviewerRequest, HELIOVIEWER_SOURCES } = proxyModule;
    expect(HELIOVIEWER_SOURCES[SUN_CORONA.sourceId].name).toBe('LASCO C2');
    expect(SUN_CORONA_TILES.map(({ x, y }) => [x, y])).toEqual([[-1, -1], [0, -1], [-1, 0], [0, 0]]);
    const now = Date.parse('2026-12-15T06:00:00Z');
    for (const { x, y } of SUN_CORONA_TILES) {
      expect(parseHelioviewerRequest('tile', new URLSearchParams({ id: '194762182', x: String(x), y: String(y), scale: String(SUN_CORONA.tileScale) }), now).ok).toBe(true);
    }
    expect(parseHelioviewerRequest('frame', new URLSearchParams({ date: '2026-12-11T12:00Z', sourceId: '4', width: '512' }), now).ok).toBe(true);
  });
});

describe('LOT 98: drawing (C2 under SDO, the occulter and the gap marked)', () => {
  function fakeCanvas(width = 1200, height = 800) {
    const calls = [];
    const ctx = {
      calls, lineWidth: 1, strokeStyle: '', fillStyle: '', font: '', textAlign: '', textBaseline: '', imageSmoothingEnabled: true, imageSmoothingQuality: '',
      setTransform: () => {}, clearRect: () => {}, save: () => calls.push(['save']), restore: () => calls.push(['restore']),
      drawImage: (img, x, y, w, h) => calls.push(['drawImage', img.name, x, y, w, h]),
      createLinearGradient: () => ({ addColorStop: () => {} }), fillRect: () => {}, beginPath: () => {}, moveTo: () => {}, lineTo: () => {}, stroke: () => {},
      arc: (x, y, r) => calls.push(['arc', x, y, r]), setLineDash: (d) => calls.push(['dash', d.length]), measureText: (t) => ({ width: t.length * 6 }),
      fillText: (t, x, y) => calls.push(['text', t, x, y]),
    };
    return { clientWidth: width, clientHeight: height, width: 0, height: 0, dataset: {}, getContext: () => ctx, ctx };
  }

  it('the C2 tiles come first, shifted so that their Sun (CRPIX) lands on the Sun of the SDO header; the occulter is 2.3 R of C2', async () => {
    vi.stubGlobal('window', { devicePixelRatio: 1 });
    const { drawImagery } = await import('../src/sun/sun-imagery-draw.js');
    const canvas = fakeCanvas();
    const image = { id: 'aia', scale: 0.6, refPixelX: 2048, refPixelY: 2048, width: 4096, height: 4096 };
    const frame = { ok: true, centre: { x: 3, y: -2 }, radius: 960, grid: { pAngleDeg: 0, b0Deg: 0, l0Deg: 0 }, observedAt: '2026-12-11T12:00:00Z' };
    const aiaTiles = new Map([['t', { imageId: 'aia', scale: 4.8, x: 0, y: 0, bitmap: { name: 'aia' } }]]);
    const c2 = coronaFrameFromHeader(C2_HEADER);
    const coronaTiles = SUN_CORONA_TILES.map(({ x, y }) => ({ x, y, scale: 11.9, bitmap: { name: `c2 ${x},${y}` } }));
    const t = drawImagery(canvas, { view: { zoom: 0.25, centre: { x: 0, y: 0 } }, layoutOptions: {}, frame, tiles: aiaTiles, image, showGrid: false, pAngleDeg: 10, rotateP: true,
      corona: { frame: c2, tiles: coronaTiles } });
    const draws = canvas.ctx.calls.filter((c) => c[0] === 'drawImage');
    expect(draws.map((c) => c[1])).toEqual(['c2 -1,-1', 'c2 0,-1', 'c2 -1,0', 'c2 0,0', 'aia']);
    const dx = 3 - c2.centre.x; const dy = -2 - c2.centre.y;
    expect(draws[0][2]).toBeCloseTo(-6092.8 + dx, 6);
    expect(draws[0][3]).toBeCloseTo(-6092.8 + dy, 6);
    // the C2 Sun (tile frame) + shift = the SDO Sun
    expect(c2.centre.x + dx).toBeCloseTo(frame.centre.x, 9);
    const occulter = canvas.ctx.calls.filter((c) => c[0] === 'arc').at(-1);
    expect(occulter[3]).toBeCloseTo(2.3 * HV_NOMINAL_RADIUS_ARCSEC * t.pxPerArcsec, 6);
    expect(Number(canvas.dataset.coronaOcculterR)).toBeCloseTo(occulter[3], 2);
    const labels = canvas.ctx.calls.filter((c) => c[0] === 'text').map((c) => c[1]);
    expect(labels).toEqual(expect.arrayContaining(['gap · no data', 'C2 occulter · 2.3 R☉']));
  });

  it('without the corona the drawing is that of LOT 99 (same calls, no mark)', async () => {
    vi.stubGlobal('window', { devicePixelRatio: 1 });
    const { drawImagery } = await import('../src/sun/sun-imagery-draw.js');
    const run = (corona) => {
      const canvas = fakeCanvas();
      drawImagery(canvas, { view: { zoom: 1, centre: { x: 0, y: 0 } }, layoutOptions: {}, image: { id: 'aia', scale: 0.6, refPixelX: 2048, refPixelY: 2048 },
        frame: { ok: true, centre: { x: 0, y: 0 }, radius: 960, grid: { pAngleDeg: 0, b0Deg: 0, l0Deg: 0 } }, tiles: new Map(), showGrid: true, pAngleDeg: 5, rotateP: true, corona });
      return { calls: canvas.ctx.calls, dataset: canvas.dataset };
    };
    const plain = run(null);
    expect(plain.calls.some((c) => c[0] === 'text' && /occulter|no data/.test(c[1]))).toBe(false);
    expect(plain.dataset.coronaOcculterR).toBeUndefined();
    expect(run(undefined).calls).toEqual(plain.calls);
  });

  it('the direction labels keep a few pixels off the limb on a small disc (C2 fit) and keep their radii on a large one', async () => {
    vi.stubGlobal('window', { devicePixelRatio: 1 });
    const { drawImagery } = await import('../src/sun/sun-imagery-draw.js');
    const labelsAt = (zoom) => {
      const canvas = fakeCanvas();
      drawImagery(canvas, { view: { zoom, centre: { x: 0, y: 0 } }, layoutOptions: {}, image: { id: 'aia', scale: 0.6, refPixelX: 2048, refPixelY: 2048 },
        frame: { ok: true, centre: { x: 0, y: 0 }, radius: 960, grid: { pAngleDeg: 0, b0Deg: 0, l0Deg: 0 } }, tiles: new Map(), showGrid: false, pAngleDeg: 0, rotateP: false });
      const R = Number(canvas.dataset.discR); const cx = Number(canvas.dataset.discCx); const cy = Number(canvas.dataset.discCy);
      const at = Object.fromEntries(canvas.ctx.calls.filter((c) => c[0] === 'text').map((c) => [c[1], Math.hypot(c[2] - cx, c[3] - cy) - R]));
      return { R, at };
    };
    const small = labelsAt(0.2);
    expect(small.R).toBeLessThan(60);
    expect(small.at['Solar N']).toBeGreaterThanOrEqual(14 - 0.5);
    expect(small.at['Celestial N']).toBeGreaterThanOrEqual(34 - 0.5);
    expect(small.at['Celestial N'] - small.at['Solar N']).toBeGreaterThanOrEqual(16); // the two boxes (16 px high) do not overlap
    expect(small.at.E).toBeGreaterThanOrEqual(12 - 0.5);
    const large = labelsAt(1);
    expect(large.R).toBeGreaterThan(150);
    expect(large.at['Solar N']).toBeCloseTo(0.12 * large.R, 1);
    expect(large.at['Celestial N']).toBeCloseTo(0.3 * large.R, 1);
  });

  it('a page-wide panel is below the disc even when a long footer lifts its top above 45 % of the height', () => {
    const lifted = discLayout(390, 844, { panelRect: { top: 360, left: 0, width: 390 }, headerRect: { bottom: 120 }, footerRect: { top: 760 } });
    expect(lifted.area.w).toBe(390);
    expect(lifted.area.h).toBe(360);
    expect(lifted.cx).toBe(195);
    const side = discLayout(1920, 1080, { panelRect: { top: 70, left: 1494, width: 400 }, headerRect: { bottom: 160 } });
    expect(side.area.w).toBe(1494);
  });

  it('Fit with the corona: about 6 solar radii to the nearest side of the free area, never closer than the disc fit', () => {
    const wide = discLayout(1920, 1080, { panelRect: { top: 70, left: 1494, width: 400 }, headerRect: { bottom: 160 }, footerRect: { top: 1046 } });
    const z = coronaFitZoom(wide);
    const room = Math.min(wide.cx - wide.area.x, wide.area.x + wide.area.w - wide.cx, wide.cy - wide.top, wide.area.y + wide.area.h - wide.cy);
    expect(z * wide.radius * 6).toBeCloseTo(room, 6);
    expect(z).toBeLessThan(0.3);
    const phone = discLayout(390, 844, { panelRect: { top: 465, left: 0, width: 390 }, footerRect: { top: 760 } });
    expect(coronaFitZoom(phone)).toBeGreaterThan(0.05);
    expect(coronaFitZoom({ cx: 100, cy: 100, radius: 1, area: { x: 0, y: 0, w: 200, h: 200 } })).toBe(1);
  });
});

describe('LOT 98: what the page says', () => {
  const image = { id: '194762182', observedAt: '2026-12-11T12:00:34.000Z' };
  const base = { on: true, error: null, image, far: false, headerError: null, tiles: 4, shown: true, sdo: '2026-12-11T12:30:10.000Z', sdoLabel: 'AIA 171 Å', sceneMs: Date.parse('2026-12-11T12:30:00Z') };

  it('shown: observed, its own time, not simultaneous with the SDO image, the SOHO credit', () => {
    const m = coronaMessage(base);
    expect(m.observed).toBe(true);
    expect(m.text).toContain('SOHO/LASCO C2 white light, processed for display by the Helioviewer Project');
    expect(m.text).toContain('observed 2026-12-11 12:00:34 UTC · not simultaneous with AIA 171 Å (30 min apart)');
    expect(m.text).toContain('SOHO (ESA/NASA)');
    expect(coronaMessage({ ...base, tiles: 3 }).text).toContain('1 of its 4 tiles could not be loaded (dark)');
    expect(coronaProvenance()).toMatch(/^observed · SOHO\/LASCO C2/);
  });

  it('a far image is not drawn: its time and its distance from the scene time are said, and the page offers to go there', () => {
    const m = coronaMessage({ ...base, far: true, shown: false, sceneMs: Date.parse('2026-12-15T05:20:00Z') });
    expect(m.observed).toBe(false);
    expect(m.text).toContain(`No LASCO C2 image within ${SUN_CORONA_MAX_OFFSET_MS / 3_600_000} h of the scene time`);
    expect(m.text).toContain('observed 2026-12-11 12:00:34 UTC, 3 d 17 h before it');
    expect(m.text).toContain('Nothing is drawn around the disc');
    expect(m.offerTime).toBe(image.observedAt);
  });

  it('off: nothing; errors and loading are said as such', () => {
    expect(coronaMessage({ on: false })).toEqual({ text: '', observed: false, offerTime: null });
    expect(coronaMessage({ ...base, image: null, error: 'HTTP 502' }).text).toBe('LASCO C2 unavailable (HTTP 502). Turn the switch off and on to try again.');
    expect(coronaMessage({ ...base, image: null }).text).toMatch(/^Loading LASCO C2/);
    expect(coronaMessage({ ...base, headerError: 'no header', shown: false }).text).toContain('the image header could not be loaded (no header)');
    expect(coronaMessage({ ...base, shown: false, tiles: 2 }).text).toBe('Loading LASCO C2 (2 of 4 tiles)…');
  });

  it('the time-lapse: C2 steps said as such; a C2 image beyond the 24 h leaves the sequence to AIA alone', () => {
    expect(lapseMessage({ phase: 'done', ready: 30, total: 48, missing: 18, failed: 0, stale: 0, subject: 'LASCO C2' })).toBe('30 of 48 frames loaded; 18 steps without a LASCO C2 image (hollow marks).');
    expect(lapseMessage({ phase: 'done', ready: 30, total: 48, missing: 18, failed: 0, stale: 0 })).toBe('30 of 48 frames loaded; 18 steps without an SDO image (hollow marks).');
    expect(lapseMessage({ phase: 'unavailable', ready: 0, subject: 'LASCO C2' })).toBe('No LASCO C2 image in these 24 h. The still image stays on screen.');
    const end = Date.parse('2026-12-15T05:30:00Z');
    expect(coronaOutsideDay('2026-12-11T13:36:41Z', end)).toBe(true);
    expect(coronaOutsideDay('2026-12-14T05:20:00Z', end)).toBe(false); // 24 h 10 min: within the 15 min of the first step
    expect(coronaOutsideDay('2026-12-14T05:00:00Z', end)).toBe(true);
    expect(coronaOutsideDay(null, end)).toBe(false); // not known yet: the C2 frames are asked for
  });

  it('a C2 step and its AIA frame: decoded together, counted together, closed together', async () => {
    const closed = [];
    const blob = (name, size) => ({ name, size });
    const loader = createLapseLoader({ slots: ['2026-12-11T12:00Z'], plan: { stepMs: 1800000, count: 1, width: 512, concurrency: 1 },
      load: async () => ({ missing: false, imageId: 'c2', observedAt: '2026-12-11T12:06:00Z', blob: blob('c2', 30), state: 'live', aia: { imageId: 'aia', observedAt: '2026-12-11T12:00:05Z', blob: blob('aia', 70) } }) });
    loader.start();
    await vi.waitFor(() => expect(loader.summary().phase).toBe('done'));
    expect(loader.summary().bytes).toBe(100);
    const decode = async (b, frame) => ({ corona: b.name, aia: frame.aia.blob.name, close: () => closed.push('both') });
    const player = createLapsePlayer({ steps: loader.steps, decode, onShow: () => {}, raf: () => 0, caf: () => {} });
    await player.show(0);
    expect(player.bitmap).toMatchObject({ corona: 'c2', aia: 'aia' });
    player.dispose();
    expect(closed).toEqual(['both']);
  });
});

describe('LOT 98: registry, page and frozen clip', () => {
  it('a source of its own (SOHO, observed, provisional credit), declared for Living Sun; the switch is off by default', () => {
    expect(SOURCE_DEFINITIONS.helioviewerLasco).toMatchObject({ provenance: 'observed', observatories: ['living-sun'], credit: expect.stringContaining('SOHO (ESA/NASA)') });
    expect(SOURCE_DEFINITIONS.helioviewerLasco.creditStatus).toMatch(/^provisional/);
    expect(platformRegistry.getObservatory('living-sun').sources).toContain('helioviewerLasco');
    const html = text('living-sun.html');
    expect(html).toMatch(/<input id="sunCorona" type="checkbox" aria-describedby="sunCoronaStatus">/); // no "checked"
    expect(html).toContain('Extended corona (LASCO C2)');
    expect(html).toMatch(/<div id="sunCoronaBox" class="sun-corona" hidden>/);
  });

  it('nothing of C2 is asked for before the switch: the only requests of sourceId 4 are behind coronaOn', () => {
    const app = text('src/sun/sun-app.js');
    expect(app).toContain('let coronaOn = false;');
    expect(app).toMatch(/async function loadCorona\(\) \{\n {4}if \(!coronaOn \|\| disposed\) return;/);
    expect(app.match(/SUN_CORONA\.sourceId/g)).toHaveLength(1);
    const panel = text('src/sun/sun-timelapse-panel.js');
    expect(panel).toContain('const wanted = corona();');
    expect(panel).toContain('if (!mine.corona) {');
  });

  it('Earth, Protein, Himalaya, the gateway and dev/tour import nothing of this lot', () => {
    const files = ['src/earth', 'src/protein', 'src/himalaya', 'src/gateway', 'dev/tour'].flatMap((dir) => (fs.existsSync(new URL(`../${dir}`, import.meta.url))
      ? fs.readdirSync(new URL(`../${dir}`, import.meta.url), { recursive: true }).filter((f) => /\.(m?js|html)$/.test(f)).map((f) => `${dir}/${f}`.replace(/\\/g, '/')) : []));
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) expect(text(file), file).not.toMatch(/coronaFrameFromHeader|SUN_CORONA|helioviewerLasco|coronaFitZoom/);
  });
});
