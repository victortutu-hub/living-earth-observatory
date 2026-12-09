// LOT 80: regional detail of the VIIRS day (the counterpart of the LOT 41 Blue Marble NG detail). The global VIIRS
// surface is the z3 mosaic (4096 x 2048, ~9.8 km per texel); close to the globe, finer WMTS tiles of the SAME day are
// loaded for the visible area only, with the rules of the day mosaic tile by tile (NOAA-21, NOAA-20 where NOAA-21 has
// no data, transparent where neither has: the global surface shows there), and blended over it in the shader.
//
// It runs on the shared tile-window runtime (gibs-regional-surface.js createTileWindowLayer: selection by the footprint
// of a screen pixel, debounce, bounded requests through the shared request runtime, LRU, fixed atlas, uploads per
// frame, fades) with the Blue Marble levels and caps (desktop z5, z6 on a high-density screen; touch z5), so at every
// framing VIIRS has as many texels per screen pixel as Blue Marble. The pixel work of a tile (no-data test, combine) is
// done in a module worker (viirs-mosaic-worker.js), inline without Worker / OffscreenCanvas.
//
//   Colour   the same JPEG pyramid of the same product and day, sRGB, the same "as captured" light (the blend comes
//            before surfaceAlbedoTw, so the captured radiance is computed from the fine pixel).
//   Gaps     a fine pixel without data has alpha 0 (premultiplied: rgb 0); the shader divides by the filtered alpha and
//            weights by it, and by the feathered observed weight of the global mask, so the fine detail fades out at
//            the edge of the observed area exactly as the global surface does (no seam between the levels).
//   Owned    the layer's requests and atlas (createTileWindowLayer), and the worker (source.dispose on dispose).
import { GIBS_TILE_SIZE, gibsTileUrl } from './gibs-tiles.js';
import { loadGibsTileBitmap } from './gibs-tile-loader.js';
import {
    GIBS_WINDOW_SOURCE, REGIONAL_FRAGMENT_BODY, REGIONAL_FRAGMENT_PARS, REGIONAL_POLICY, createTileWindowLayer, gibsTileSource,
    regionalBaseLod, regionalLevelGeometry, regionalProfile,
} from './gibs-regional-surface.js';
import { VIIRS_SURFACE_LAYERS, VIIRS_SURFACE_POLICY, defaultViirsWorker, workerRpc } from './gibs-surface.js';
import { createViirsTileCore } from './viirs-mosaic.js';

export const VIIRS_REGIONAL_PREFIX = 'uViirsRegional';
export const VIIRS_REGIONAL_LABEL = 'observed VIIRS, same day (NOAA-21 + NOAA-20)';

function must(text, from, to) {
    if (!text.includes(from)) throw new Error(`viirs-regional-surface: regional GLSL changed (${from.slice(0, 40)})`);
    return text.replace(from, to);
}

/** GLSL: the Blue Marble regional blend, its uniforms renamed, the tile alpha and the observed weight applied. */
export const VIIRS_REGIONAL_FRAGMENT_PARS = REGIONAL_FRAGMENT_PARS.replaceAll('uRegional', VIIRS_REGIONAL_PREFIX);
export const VIIRS_REGIONAL_FRAGMENT_BODY = [
    ['// LOT 41: regional Blue Marble NG tiles (same product as the z3 map) where they are sharper.',
        '// LOT 80: regional VIIRS tiles of the same day where they are sharper; alpha 0 = no data (premultiplied).'],
    [`vec3 regColorTw = textureLod(${VIIRS_REGIONAL_PREFIX}AtlasTw, (regSlotTw * 512.0 + regInTileTw) / (${VIIRS_REGIONAL_PREFIX}GridTw.z * 512.0), regLodSTw).rgb;`,
        `vec4 regSampleTw = textureLod(${VIIRS_REGIONAL_PREFIX}AtlasTw, (regSlotTw * 512.0 + regInTileTw) / (${VIIRS_REGIONAL_PREFIX}GridTw.z * 512.0), regLodSTw);
            vec3 regColorTw = regSampleTw.rgb / (regSampleTw.a + 1e-4);`],
    [`* ${VIIRS_REGIONAL_PREFIX}FadeTw;`,
        `* ${VIIRS_REGIONAL_PREFIX}FadeTw * regSampleTw.a * uAsCapturedTw * texture2D(uObservedMaskTw, vMapUv).r;`],
].reduce((body, [from, to]) => must(body, from, to), REGIONAL_FRAGMENT_BODY.replaceAll('uRegional', VIIRS_REGIONAL_PREFIX));

/** Adds the VIIRS regional blend to an Earth material shader (after the Blue Marble one; uObservedMaskTw: captured-light.js). */
export function injectViirsRegionalSurface(shader, layer) {
    if (!layer?.uniforms) return;
    Object.assign(shader.uniforms, layer.uniforms);
    shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>${VIIRS_REGIONAL_FRAGMENT_PARS}`)
        .replace('#include <map_fragment>', `#include <map_fragment>${VIIRS_REGIONAL_FRAGMENT_BODY}`);
}

/** Suffix of the #surfaceStatus line ('' when the layer is off). */
export function describeViirsRegionalStatus(status) {
    if (!status || status.state === 'off') return '';
    const z = `regional detail z${status.level}`;
    if (status.state === 'unavailable') return ` · ${z} unavailable (${status.failed} tiles failed) — VIIRS z3 shown`;
    if (status.state === 'partial') return ` · ${z}: ${status.failed} of ${status.wanted} tiles unavailable — VIIRS z3 shown there; ${VIIRS_REGIONAL_LABEL}`;
    if (status.state === 'loading') return ` · ${z} loading (${status.resident}/${status.wanted} tiles); ${VIIRS_REGIONAL_LABEL}`;
    return ` · ${z} (${status.resident}/${status.wanted} tiles); ${VIIRS_REGIONAL_LABEL}`;
}

const defaultTileCanvas = (w, h) => {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    return canvas;
};

function inlineTileEngine(make, policy) {
    const core = createViirsTileCore({ tileSize: GIBS_TILE_SIZE, policy, make });
    const later = (fn) => Promise.resolve().then(fn);
    return {
        usesWorker: false,
        primary: (key, image) => later(() => core.primary(key, image)),
        combine: (key, image) => later(() => core.combine(key, image).canvas),
        drop: (key) => core.drop(key),
        dispose() {},
    };
}

function workerTileEngine(worker, policy) {
    const rpc = workerRpc(worker, 'VIIRS tile worker');
    rpc.post({ type: 'tile-begin', tileSize: GIBS_TILE_SIZE, policy: { noDataMax: policy.noDataMax } }).catch(() => {});
    return {
        usesWorker: true,
        primary: (key, bitmap) => rpc.post({ type: 'tile-primary', key, bitmap }, [bitmap]).then((r) => r.noData),
        combine: (key, bitmap) => rpc.post({ type: 'tile-combine', key, bitmap }, bitmap ? [bitmap] : []).then((r) => r.tile),
        drop: (key) => rpc.send({ type: 'tile-drop', key }),
        dispose: () => rpc.dispose('VIIRS tile worker disposed'),
    };
}

/** The engine of the fine tiles: the worker when available, else inline (owned: dispose() terminates the worker). */
export function createViirsTileEngine({ make = defaultTileCanvas, createWorker = defaultViirsWorker, policy = VIIRS_SURFACE_POLICY } = {}) {
    let worker = null;
    try { worker = createWorker(); } catch { worker = null; }
    return worker ? workerTileEngine(worker, policy) : inlineTileEngine(make, policy);
}

/**
 * The VIIRS fine tiles as a source of the tile-window runtime. url() is the NOAA-21 tile of the day; load() fetches
 * it, then the NOAA-20 tile when the NOAA-21 one has more no data than secondaryGapFraction, and returns the combined
 * RGBA tile (ImageBitmap from the worker, a canvas inline). setDay(day) once the day is known (before any request).
 */
export function viirsTileSource({
    loadImage = loadGibsTileBitmap,
    createWorker = defaultViirsWorker,
    make = defaultTileCanvas,
    policy = VIIRS_SURFACE_POLICY,
} = {}) {
    const atlasSource = gibsTileSource({ loadImage }); // the same sRGB, mipmapped RGBA atlas
    const [primaryLayer, secondaryLayer] = VIIRS_SURFACE_LAYERS;
    let day = null;
    let engine = null;
    let seq = 0;
    const stats = { primaryTiles: 0, secondaryTiles: 0, workerFallbacks: 0 };
    const engineOf = () => (engine ||= createViirsTileEngine({ make, createWorker, policy }));
    return {
        ...GIBS_WINDOW_SOURCE,
        tileSize: GIBS_TILE_SIZE,
        url(level, x, y) {
            if (!day) throw new Error('VIIRS regional detail: no day');
            return gibsTileUrl(primaryLayer, day, level, x, y);
        },
        async load(url, options = {}) {
            const key = `${url}#${++seq}`;
            const primary = await loadImage(url, options);
            const current = engineOf();
            let combined = false;
            try {
                const noData = await current.primary(key, primary);
                stats.primaryTiles++;
                let secondary = null;
                if (noData > policy.secondaryGapFraction) {
                    secondary = await loadImage(url.replace(`/${primaryLayer.id}/`, `/${secondaryLayer.id}/`), options);
                    stats.secondaryTiles++;
                }
                if (options.signal?.aborted) { secondary?.close?.(); throw options.signal.reason || new DOMException('Aborted', 'AbortError'); }
                combined = true;
                return await current.combine(key, secondary);
            } catch (error) {
                if (!combined) current.drop(key);
                // The worker failed (not the tiles): the next attempt runs inline (the tiles come from the HTTP cache).
                if (current === engine && /VIIRS tile worker/.test(error?.message || '') && !/disposed/.test(error.message)) {
                    engine.dispose();
                    engine = inlineTileEngine(make, policy);
                    stats.workerFallbacks++;
                }
                throw error;
            }
        },
        alive: (payload) => payload?.width > 0, // closed bitmap / released canvas: width 0
        release(payload) {
            if (typeof payload?.close === 'function') payload.close();
            else if (payload) { payload.width = 0; payload.height = 0; }
        },
        gridUniform: (level) => regionalLevelGeometry(level).tileSpanDeg,
        baseLod: (level) => regionalBaseLod(level),
        atlasBytes: atlasSource.atlasBytes,
        createAtlas: atlasSource.createAtlas,
        upload({ THREE, renderer, atlas, payload, x, y, last }) {
            atlas.generateMipmaps = last; // one mip rebuild per frame
            const texture = new THREE.Texture(payload);
            texture.flipY = false; // row 0 = the north edge of a tile (a canvas would otherwise be flipped)
            renderer.copyTextureToTexture(texture, atlas, null, { x, y, z: 0 });
            atlas.generateMipmaps = false;
        },
        setDay(next) {
            if (day && next !== day) throw new Error(`VIIRS regional detail: day already ${day}`);
            day = next;
        },
        getDay: () => day,
        dispose() { engine?.dispose(); engine = null; },
        debugState: () => ({ day, worker: engine ? engine.usesWorker : null, ...stats }),
    };
}

/**
 * LOT 80: the VIIRS detail layer, suspended until the day is shown (setDay, then setSuspended(false)). Uniforms
 * uViirsRegional*Tw; status suffix describeViirsRegionalStatus.
 */
export function createViirsRegionalSurface({
    THREE,
    renderer,
    touch = false,
    pixelRatio = () => renderer.getPixelRatio?.() ?? 1,
    loadImage = loadGibsTileBitmap,
    createWorker = defaultViirsWorker,
    signal = null,
    now = () => performance.now(),
    policy = REGIONAL_POLICY,
    onStatus = null,
}) {
    const source = viirsTileSource({ loadImage, createWorker });
    const layer = createTileWindowLayer({
        THREE, renderer, source, prefix: VIIRS_REGIONAL_PREFIX,
        profileFor: (ratio) => regionalProfile({ touch, pixelRatio: ratio, policy }),
        pixelRatio, signal, now, policy, describe: describeViirsRegionalStatus, onStatus,
    });
    layer.setSuspended(true);
    return { ...layer, setDay: source.setDay, getDay: source.getDay };
}
