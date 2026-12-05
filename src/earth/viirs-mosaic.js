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

/**
 * The mosaic of one day, tile by tile: primary(x, y, image) -> its no-data fraction (the caller decides whether the
 * second satellite is requested), combine(x, y, secondaryImage | null) -> the tile counts, finish(base, output) ->
 * { canvas (output size: Blue Marble dimmed and hatched in the gaps, the day over it), maskCanvas (coverage, 1 =
 * observed), coverage (share of the area), stats }. `make(w, h)` gives a canvas (OffscreenCanvas in the worker).
 * Every tile image passed in is closed once drawn (`base` is not).
 */
export function createViirsMosaicCore({ crop, tileSize, policy, make }) {
    const mosaic = make(crop.width, crop.height);
    const mosaicCtx = mosaic.getContext('2d');
    const counts = new Uint32Array(policy.maskSize.width * policy.maskSize.height);
    const primaries = new Map();
    const stats = { pixels: 0, covered: 0, fromSecondary: 0 };
    const pixelsOf = (image) => {
        const canvas = make(tileSize, tileSize);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(image, 0, 0, tileSize, tileSize);
        image.close?.();
        const data = ctx.getImageData(0, 0, tileSize, tileSize);
        canvas.width = 0; canvas.height = 0;
        return data;
    };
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
            const canvas = make(output.width, output.height);
            const ctx = canvas.getContext('2d');
            if (base) ctx.drawImage(base, 0, 0, output.width, output.height); // not closed: inline, it is the texture's image
            ctx.fillStyle = `rgba(8, 10, 14, ${1 - policy.gapDim})`;
            ctx.fillRect(0, 0, output.width, output.height);
            ctx.strokeStyle = 'rgba(210, 225, 240, 0.16)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            for (let d = -output.height; d < output.width; d += policy.hatchEveryPx) { ctx.moveTo(d, output.height); ctx.lineTo(d + output.height, 0); }
            ctx.stroke();
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(mosaic, 0, 0, output.width, output.height);
            mosaic.width = 0; mosaic.height = 0;

            const { width: mw, height: mh } = policy.maskSize;
            const maskCanvas = make(mw, mh);
            const maskImage = new ImageData(mw, mh);
            const perCell = (crop.width / mw) * (crop.height / mh);
            for (let i = 0; i < counts.length; i++) {
                const v = Math.round(Math.min(1, counts[i] / perCell) * 255);
                maskImage.data[i * 4] = v; maskImage.data[i * 4 + 1] = v; maskImage.data[i * 4 + 2] = v; maskImage.data[i * 4 + 3] = 255;
            }
            maskCanvas.getContext('2d').putImageData(maskImage, 0, 0);
            return { canvas, maskCanvas, coverage: viirsAreaCoverage(counts, policy.maskSize, perCell), stats: { ...stats } };
        },
    };
}
