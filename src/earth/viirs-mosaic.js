// LOT 79: the pixel work of the VIIRS day (LOT 78), free of the DOM and of the request runtime, so it runs in the
// module worker (viirs-mosaic-worker.js) as well as inline (no Worker / OffscreenCanvas, tests). The tiles are still
// requested on the page, through the shared request runtime (gibs-surface.js); only decoded ImageBitmaps come here.

/** A pixel whose channels are all <= this is no data (GIBS black fill; JPEG noise stays below). */
export const VIIRS_NO_DATA_MAX = 10;

/**
 * One tile of the day: `primary` (NOAA-21 RGBA), `secondary` (NOAA-20 RGBA or null) into `out` (RGBA): the primary
 * pixel where it has data, else the secondary one, else alpha 0 (a gap). Counts per pixel.
 */
export function combineViirsTile(primary, secondary, out, { noDataMax = VIIRS_NO_DATA_MAX } = {}) {
    let covered = 0;
    let fromSecondary = 0;
    const n = primary.length;
    for (let i = 0; i < n; i += 4) {
        if (primary[i] > noDataMax || primary[i + 1] > noDataMax || primary[i + 2] > noDataMax) {
            out[i] = primary[i]; out[i + 1] = primary[i + 1]; out[i + 2] = primary[i + 2]; out[i + 3] = 255;
            covered++;
        } else if (secondary && (secondary[i] > noDataMax || secondary[i + 1] > noDataMax || secondary[i + 2] > noDataMax)) {
            out[i] = secondary[i]; out[i + 1] = secondary[i + 1]; out[i + 2] = secondary[i + 2]; out[i + 3] = 255;
            covered++;
            fromSecondary++;
        } else {
            out[i] = 0; out[i + 1] = 0; out[i + 2] = 0; out[i + 3] = 0;
        }
    }
    return { pixels: n / 4, covered, fromSecondary };
}

/** Pixels of an RGBA tile with no data (all channels <= noDataMax). */
export function viirsNoDataFraction(rgba, { noDataMax = VIIRS_NO_DATA_MAX } = {}) {
    let gaps = 0;
    for (let i = 0; i < rgba.length; i += 4) if (rgba[i] <= noDataMax && rgba[i + 1] <= noDataMax && rgba[i + 2] <= noDataMax) gaps++;
    return gaps / (rgba.length / 4);
}

/** Adds the alpha of one combined tile (x, y of the level grid) to the coverage counts of the mask grid. */
export function accumulateViirsMask(counts, maskSize, tileRgba, { x, y, tileSize, columns, rows }) {
    const fx = maskSize.width / (columns * tileSize);
    const fy = maskSize.height / (rows * tileSize);
    for (let py = 0; py < tileSize; py++) {
        const my = Math.min(maskSize.height - 1, Math.floor((y * tileSize + py) * fy));
        for (let px = 0; px < tileSize; px++) {
            if (tileRgba[(py * tileSize + px) * 4 + 3] === 0) continue;
            const mx = Math.min(maskSize.width - 1, Math.floor((x * tileSize + px) * fx));
            counts[my * maskSize.width + mx]++;
        }
    }
}

/** Share of the globe's area observed: the mask cells weighted by cos(latitude) (equirectangular pixels over-count the poles). */
export function viirsAreaCoverage(counts, maskSize, perCell) {
    let covered = 0;
    let total = 0;
    for (let row = 0; row < maskSize.height; row++) {
        const w = Math.cos(((row + 0.5) / maskSize.height - 0.5) * Math.PI);
        for (let col = 0; col < maskSize.width; col++) { covered += w * Math.min(1, counts[row * maskSize.width + col] / perCell); total += w; }
    }
    return covered / total;
}

// LOT 80: the edge of the observed area is feathered instead of cut. The coverage of the mask cells is blurred
// (three box passes ~ a Gaussian; the radius in longitude grows as 1 / cos(latitude), so the feather has the same width
// on the ground everywhere) and the weight rises INSIDE the observed area only: 0 at the edge itself and in the gaps
// (where the day has no colour to fade from), 1 a feather width further in. VIIRS_FEATHER.edges: the blurred coverage
// mapped to 0..1 (0.5 = the edge; the upper edge below 1 lets an isolated dark pixel read as no data leave no trace).
// featherDeg: the width of that ramp on the ground (a blurred straight edge goes from 0.5 to 0.9 over 1.2816 sigma).
// LOT 81: 5 deg (was 1.5): the bright day's clouds no longer stop at a line against the gap; the static clouds
// (cloud-shaders.js) and the gap fill of the surface take over along the same ramp.
export const VIIRS_FEATHER = Object.freeze({ featherDeg: 5, edges: Object.freeze([0.5, 0.9]) });
const RAMP_SIGMAS = 1.2816; // probit(0.9): the ramp of VIIRS_FEATHER.edges in sigmas of the blur

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function boxPass(src, dst, n, stride, count, radius, wrap) {
    // One box blur of `count` samples at `stride` (a row or a column), radius in samples; rows wrap (longitude).
    const span = 2 * radius + 1;
    let sum = 0;
    const at = (i) => src[(wrap ? ((i % count) + count) % count : Math.min(count - 1, Math.max(0, i))) * stride + n];
    for (let i = -radius; i <= radius; i++) sum += at(i);
    for (let i = 0; i < count; i++) {
        dst[i * stride + n] = sum / span;
        sum += at(i + radius + 1) - at(i - radius);
    }
}

/**
 * Feathered observed weight of every mask cell (Float32Array, 1 = observed, 0 = gap): coverage (0..1 per cell,
 * row 0 = north), blurred (sigma = featherDeg / 1.2816 on the ground), then smoothstep(edges) (see VIIRS_FEATHER).
 */
export function featherViirsMask(coverage, maskSize, { featherDeg = VIIRS_FEATHER.featherDeg, edges = VIIRS_FEATHER.edges } = {}) {
    const { width: w, height: h } = maskSize;
    const cellDeg = 180 / h;
    // Three box passes of radius r: sigma = sqrt(r (r + 1)) cells.
    const radiusFor = (sigmaCells) => Math.max(0, Math.round((Math.sqrt(4 * sigmaCells * sigmaCells + 1) - 1) / 2));
    const sigma = featherDeg / RAMP_SIGMAS / cellDeg;
    let a = Float32Array.from(coverage);
    let b = new Float32Array(a.length);
    const rv = radiusFor(sigma);
    for (let pass = 0; pass < 3; pass++) {
        for (let col = 0; col < w; col++) boxPass(a, b, col, w, h, rv, false);
        [a, b] = [b, a];
    }
    for (let row = 0; row < h; row++) {
        const cosLat = Math.cos(((row + 0.5) / h - 0.5) * Math.PI);
        const rh = Math.min(Math.floor(w / 4), radiusFor(sigma / Math.max(cosLat, 0.02)));
        for (let pass = 0; pass < 3; pass++) {
            for (let col = 0; col < w; col++) b[row * w + col] = a[row * w + col];
            // In place along the row through a copy (b holds the row, a receives the blur).
            boxPass(b.subarray(row * w, row * w + w), a.subarray(row * w, row * w + w), 0, 1, w, rh, true);
        }
    }
    for (let i = 0; i < a.length; i++) a[i] = smooth(edges[0], edges[1], a[i]);
    return a;
}

/** The RGBA pixels of a decoded tile (the image is closed). */
function tilePixels(make, tileSize, image) {
    const canvas = make(tileSize, tileSize);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, tileSize, tileSize);
    image.close?.();
    const data = ctx.getImageData(0, 0, tileSize, tileSize);
    canvas.width = 0; canvas.height = 0;
    return data;
}

/**
 * LOT 80: the fine tiles of the regional VIIRS detail, one by one with the rules of the day mosaic: primary(key,
 * image) -> its no-data fraction (the caller requests the second satellite above policy.secondaryGapFraction),
 * combine(key, image | null) -> { canvas (RGBA tile: the primary pixel, else the secondary one, else transparent
 * black: a gap, where the global surface shows), tile (counts) }, drop(key) (a tile aborted between the two steps).
 */
export function createViirsTileCore({ tileSize, policy, make }) {
    const primaries = new Map();
    return {
        primary(key, image) {
            const data = tilePixels(make, tileSize, image);
            primaries.set(key, data);
            return viirsNoDataFraction(data.data, policy);
        },
        combine(key, secondaryImage) {
            const primary = primaries.get(key);
            if (!primary) { secondaryImage?.close?.(); throw new Error(`VIIRS tile ${key}: no primary`); }
            primaries.delete(key);
            const secondary = secondaryImage ? tilePixels(make, tileSize, secondaryImage) : null;
            const out = new ImageData(tileSize, tileSize);
            const tile = combineViirsTile(primary.data, secondary?.data ?? null, out.data, policy);
            const canvas = make(tileSize, tileSize);
            canvas.getContext('2d').putImageData(out, 0, 0);
            return { canvas, tile };
        },
        drop(key) { primaries.delete(key); },
        get pending() { return primaries.size; },
    };
}

/**
 * The mosaic of one day, tile by tile: primary(x, y, image) -> its no-data fraction (the caller decides whether the
 * second satellite is requested), combine(x, y, secondaryImage | null) -> the tile counts, finish(base, output) ->
 * { canvas (output size: the day faded into Blue Marble at the feathered edge of the observed area; Blue Marble as
 * it is in the gaps: LOT 80, the shader dims and hatches them on the day side only), maskCanvas (the feathered
 * observed weight, 1 = observed), coverage (share of the area, of the unfeathered coverage), stats }. `make(w, h)`
 * gives a canvas (OffscreenCanvas in the worker). Every tile image passed in is closed once drawn (`base` is not).
 */
export function createViirsMosaicCore({ crop, tileSize, policy, make }) {
    const mosaic = make(crop.width, crop.height);
    const mosaicCtx = mosaic.getContext('2d');
    const counts = new Uint32Array(policy.maskSize.width * policy.maskSize.height);
    const primaries = new Map();
    const stats = { pixels: 0, covered: 0, fromSecondary: 0 };
    const pixelsOf = (image) => tilePixels(make, tileSize, image);
    return {
        primary(x, y, image) {
            const data = pixelsOf(image);
            primaries.set(`${x},${y}`, data);
            return viirsNoDataFraction(data.data, policy);
        },
        combine(x, y, secondaryImage) {
            const key = `${x},${y}`;
            const primary = primaries.get(key);
            if (!primary) throw new Error(`VIIRS tile ${key}: no primary`);
            primaries.delete(key);
            const secondary = secondaryImage ? pixelsOf(secondaryImage) : null;
            const out = new ImageData(tileSize, tileSize);
            const tile = combineViirsTile(primary.data, secondary?.data ?? null, out.data, policy);
            stats.pixels += tile.pixels; stats.covered += tile.covered; stats.fromSecondary += tile.fromSecondary;
            accumulateViirsMask(counts, policy.maskSize, out.data, { x, y, tileSize, columns: crop.columns, rows: crop.rows });
            mosaicCtx.putImageData(out, x * tileSize, y * tileSize);
            return tile;
        },
        finish(base, output) {
            const { width: mw, height: mh } = policy.maskSize;
            const perCell = (crop.width / mw) * (crop.height / mh);
            const covered = new Float32Array(counts.length);
            for (let i = 0; i < counts.length; i++) covered[i] = Math.min(1, counts[i] / perCell);
            const weight = featherViirsMask(covered, policy.maskSize, policy.feather); // LOT 80
            const alphaImage = new ImageData(mw, mh);
            const maskImage = new ImageData(mw, mh);
            for (let i = 0; i < weight.length; i++) {
                const v = Math.round(weight[i] * 255);
                alphaImage.data[i * 4 + 3] = v;
                maskImage.data[i * 4] = v; maskImage.data[i * 4 + 1] = v; maskImage.data[i * 4 + 2] = v; maskImage.data[i * 4 + 3] = 255;
            }
            // The day's pixels keep the feathered weight as their alpha (smoothly upsampled from the mask grid).
            const alphaCanvas = make(mw, mh);
            alphaCanvas.getContext('2d').putImageData(alphaImage, 0, 0);
            mosaicCtx.globalCompositeOperation = 'destination-in';
            mosaicCtx.imageSmoothingEnabled = true;
            mosaicCtx.imageSmoothingQuality = 'high';
            mosaicCtx.drawImage(alphaCanvas, 0, 0, crop.width, crop.height);
            mosaicCtx.globalCompositeOperation = 'source-over';
            alphaCanvas.width = 0; alphaCanvas.height = 0;

            const canvas = make(output.width, output.height);
            const ctx = canvas.getContext('2d');
            if (base) ctx.drawImage(base, 0, 0, output.width, output.height); // not closed: inline, it is the texture's image
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(mosaic, 0, 0, output.width, output.height);
            mosaic.width = 0; mosaic.height = 0;

            const maskCanvas = make(mw, mh);
            maskCanvas.getContext('2d').putImageData(maskImage, 0, 0);
            return { canvas, maskCanvas, coverage: viirsAreaCoverage(counts, policy.maskSize, perCell), stats: { ...stats } };
        },
    };
}
