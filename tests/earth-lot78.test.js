// LOT 78: "Yesterday (VIIRS)" - the observed true colour of the latest complete UTC day as an opt-in Earth surface (Blue Marble
// stays the default), and the markers drawn only on the disc (the orange points in space of the tour's Himalaya shot).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { GIBS_LAYERS, gibsTileUrl } from '../src/earth/gibs-tiles.js';
import {
  VIIRS_SURFACE_LAYERS, VIIRS_SURFACE_LEVEL, VIIRS_SURFACE_POLICY, accumulateViirsMask, combineViirsTile, latestCompleteViirsDay,
  previousDay, viirsAreaCoverage, viirsNoDataFraction, viirsSurfaceStatus,
} from '../src/earth/gibs-surface.js';
import { EARTH_TEMPORAL_LAYERS, EARTH_TIME_CAPABILITIES } from '../src/earth/temporal-provenance.js';
import { INITIAL_SOURCE_STATUS, SOURCE_DEFINITIONS } from '../src/config/source-registry.js';
import { setCloudObservedMask } from '../src/earth/cloud-shaders.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

describe('LOT 78: the VIIRS layers (GIBS GetCapabilities 2026-12-05)', () => {
  it('NOAA-21 first, NOAA-20 to fill; EPSG:4326 250m, JPEG, daily, to level 8', () => {
    expect(VIIRS_SURFACE_LAYERS.map((l) => l.id)).toEqual(['VIIRS_NOAA21_CorrectedReflectance_TrueColor', 'VIIRS_NOAA20_CorrectedReflectance_TrueColor']);
    for (const l of VIIRS_SURFACE_LAYERS) expect([l.matrixSet, l.extension, l.temporal, l.maxZoom]).toEqual(['250m', 'jpg', true, 8]);
    expect(VIIRS_SURFACE_LEVEL).toBe(3);
    expect(gibsTileUrl(GIBS_LAYERS.viirsNoaa21TrueColor, '2026-12-04', 3, 9, 4))
      .toBe('https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/VIIRS_NOAA21_CorrectedReflectance_TrueColor/default/2026-12-04/250m/3/4/9.jpg');
    expect(() => gibsTileUrl(GIBS_LAYERS.viirsNoaa20TrueColor, null, 3, 0, 0)).toThrow(TypeError); // a day is required
  });
  it('the latest complete UTC day: the day before the UTC day of (now - 6 h)', () => {
    expect(latestCompleteViirsDay(new Date('2026-12-05T10:45:00Z'))).toBe('2026-12-04');
    expect(latestCompleteViirsDay(new Date('2026-12-05T05:59:59Z'))).toBe('2026-12-03'); // the last passes of Dec 4 may be missing
    expect(latestCompleteViirsDay(new Date('2026-12-05T06:00:00Z'))).toBe('2026-12-04');
    expect(latestCompleteViirsDay(new Date('2027-01-01T03:00:00Z'))).toBe('2026-12-30');
    expect(previousDay('2027-03-01')).toBe('2027-02-28');
  });
});

describe('LOT 78: one day from several passes', () => {
  const px = (...rgb) => [...rgb, 255];
  it('NOAA-21 where it has data, else NOAA-20, else a gap (alpha 0); counted', () => {
    const primary = new Uint8ClampedArray([...px(40, 60, 90), ...px(0, 0, 0), ...px(3, 9, 10), ...px(11, 0, 0)]);
    const secondary = new Uint8ClampedArray([...px(1, 1, 1), ...px(120, 110, 100), ...px(0, 0, 0), ...px(0, 0, 0)]);
    const out = new Uint8ClampedArray(16);
    expect(combineViirsTile(primary, secondary, out)).toEqual({ pixels: 4, covered: 3, fromSecondary: 1 });
    expect([...out]).toEqual([40, 60, 90, 255, 120, 110, 100, 255, 0, 0, 0, 0, 11, 0, 0, 255]);
    expect(combineViirsTile(primary, null, out).covered).toBe(2);
    expect(viirsNoDataFraction(primary)).toBe(0.5);
    expect(VIIRS_SURFACE_POLICY.secondaryGapFraction).toBe(0.002); // the second satellite only for tiles with gaps
  });
  it('the coverage mask and the share of the globe observed (cells weighted by cos latitude)', () => {
    const maskSize = { width: 4, height: 2 };
    const counts = new Uint32Array(8);
    const tile = new Uint8ClampedArray(2 * 2 * 4);
    for (let i = 0; i < 4; i++) tile[i * 4 + 3] = 255; // a tile of 2 x 2, all observed
    accumulateViirsMask(counts, maskSize, tile, { x: 0, y: 0, tileSize: 2, columns: 2, rows: 1 }); // the west half
    expect([...counts]).toEqual([1, 1, 0, 0, 1, 1, 0, 0]);
    expect(viirsAreaCoverage(counts, maskSize, 1)).toBeCloseTo(0.5, 12);
    // a band at the pole weighs less than its pixels: the northern row only, 8 rows
    const tall = { width: 1, height: 8 };
    expect(viirsAreaCoverage(new Uint32Array([1, 0, 0, 0, 0, 0, 0, 0]), tall, 1)).toBeLessThan(0.05);
  });
  it('the status line: the day, observed, several passes, what is not covered and how it is shown', () => {
    expect(viirsSurfaceStatus({ kind: 'ready', date: '2026-12-04', coverage: 0.921, resolution: '4096x2048' }).message)
      .toBe('Surface: VIIRS · 2026-12-04 · observed · daily mosaic of several passes · lighting as captured (NASA GIBS, NOAA-21 + NOAA-20, 4096x2048); not covered 7.9% of the globe; gap: Blue Marble surface and static clouds, reflectance convention as VIIRS, dimmed and hatched (interpretive)'); // LOT 79: as captured (LOT 80: day side; LOT 81: the static clouds over the gaps; LOT 82: one convention)
    expect(viirsSurfaceStatus({ kind: 'unavailable', date: '2026-12-04', reason: 'http' })).toEqual({ state: 'fallback', message: 'Surface: VIIRS 2026-12-04 unavailable (http) — Blue Marble static reference shown' });
    expect(viirsSurfaceStatus({ kind: 'loading', date: '2026-12-04' }).state).toBe('loading');
  });
});

describe('LOT 78: provenance', () => {
  it('observed, the latest complete day (not the scene day); its own source with the GIBS acknowledgement; NOTICE', () => {
    expect(EARTH_TEMPORAL_LAYERS.viirsSurface).toMatchObject({ temporalType: 'observed', sceneTimeCompatibility: 'latest-only' });
    expect(EARTH_TIME_CAPABILITIES.viirsSurface.kind).toBe('live-only');
    expect(SOURCE_DEFINITIONS.gibsViirs.provenance).toBe('observed');
    expect(SOURCE_DEFINITIONS.gibsViirs.provenanceNote).toMatch(/daily mosaic of several NOAA-21 and NOAA-20 VIIRS passes/);
    expect(SOURCE_DEFINITIONS.gibsViirs.license).toContain("We acknowledge the use of imagery provided by services from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS).");
    expect(INITIAL_SOURCE_STATUS.gibsViirs.state).toBe('declared');
    expect(read('src/config/observatory-registry.js')).toContain("'gibsViirs', // LOT 78");
    expect(read('NOTICE.md')).toMatch(/Surface "Yesterday \(VIIRS\)" \(LOT 78; the default since LOT 88\)/);
  });
});

describe('LOT 78: the page', () => {
  const layers = read('src/earth/earth-layers.js');
  it('the source: opened on initialSurfaceSource (LOT 88) or set by the button; a visual lock stays on Blue Marble', () => {
    expect(layers).toContain("let surfaceSource = 'blue-marble';");
    expect(layers).toContain("if (!surfaceVisualCase && initialSurfaceSource(window.location) === 'viirs') setSurfaceSource('viirs');");
    expect(layers).toContain("surfaceSource = next === 'viirs' && !surfaceVisualCase ? 'viirs' : 'blue-marble';");
    const html = read('earth-eonet-relief.html');
    expect(html).toContain('<button id="surfaceSourceBtn" type="button" aria-pressed="false"');
    expect(html).toContain('>Surface: Blue Marble</button>');
    expect(read('src/earth/control-panel.js')).toContain("byId('surfaceSourceBtn')?.addEventListener('click', () => {");
  });
  it('owned: loaded under the GIBS controller, never applied after dispose; its textures released', () => {
    expect(layers).toContain('signal: gibsController.signal,');
    // LOT 79: releaseViirsSurface disposes both textures and closes the worker's ImageBitmaps.
    expect(layers).toContain('if (layersDisposed) { releaseViirsSurface(result); return; } // DESTROYED_IS_TERMINAL');
    expect(layers).toContain('releaseViirsSurface(viirs); // LOT 78');
  });
  it('while it is shown: the static clouds masked by the coverage (day side), the regional Blue Marble detail suspended', () => {
    expect(layers).toContain('regionalSurface?.setSuspended(true);');
    expect(layers).toContain('regionalSurface?.setSuspended(false);');
    const shader = read('src/earth/cloud-shaders.js');
    expect(shader).toContain('float observed = uObservedOn * texture2D(uObservedMask, vec2(vUv.x + uObservedLonOffset, vUv.y)).r * lightTw;'); // LOT 81: globe UVs (LOT 82: the day/night line of the surface in VIIRS mode)
    const material = { uniforms: { uObservedMask: { value: null }, uObservedOn: { value: 0 } } };
    const mask = { isTexture: true };
    setCloudObservedMask(material, mask);
    expect([material.uniforms.uObservedMask.value, material.uniforms.uObservedOn.value]).toEqual([mask, 1]);
    setCloudObservedMask(material, null);
    expect(material.uniforms.uObservedOn.value).toBe(0);
    expect(read('src/earth/app-visual-foundation.js')).toContain('earthLayers.setObservedSurfaceListener((mask) => setCloudObservedMask(cloudSetup.cloudMat, mask));');
  });
  it('the Blue Marble texture is kept apart from the one on screen; a level never replaces the VIIRS day', () => {
    expect(layers).toContain("if (!(surfaceSource === 'viirs' && viirs)) setMaterialMap(texture);");
    expect(layers).toContain('const currentWidth = blueMarbleMap?.image?.naturalWidth || blueMarbleMap?.image?.width || 0;');
  });
});

describe('LOT 78: the earthquake points follow the same rule as the markers (drawn on the disc only)', () => {
  it('the shader weight: 0 below the silhouette facing of the raised point', () => {
    const src = read('src/earth/marker-system.js');
    expect(src).toContain('float edge = max(earthRadiusW / cameraDistance, cos(asin(min(1.0, earthRadiusW / pointRadius)) - asin(min(1.0, earthRadiusW / cameraDistance))));');
    expect(src).toContain('* smoothstep(edge, edge + 0.06, placeFacing);');
    expect(src).toContain('const horizon = horizonOf(marker.position, camera); // LOT 78');
  });
});
