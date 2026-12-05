// LOT 79: module worker of the VIIRS day (gibs-surface.js owns it: one per composed day, terminated when the day is
// done, on abort and on dispose). The pixel work of the mosaic happens here, off the main thread.
// In: { id, type: 'begin', crop, tileSize, policy } | { id, type: 'primary', x, y, bitmap } |
//     { id, type: 'combine', x, y, bitmap | null } | { id, type: 'finish', base: bitmap | null, output }
// Out: { id, noData } | { id, tile } | { id, surface, mask, coverage, stats } (ImageBitmaps flipped vertically for a
//      texture with flipY = false; transferred) | { id, error }.
import { createViirsMosaicCore } from './viirs-mosaic.js';

let core = null;
const make = (width, height) => new OffscreenCanvas(width, height);

/** The canvas upside down as an ImageBitmap: WebGL ignores UNPACK_FLIP_Y for ImageBitmaps. */
function flipped(canvas) {
    const out = new OffscreenCanvas(canvas.width, canvas.height);
    const ctx = out.getContext('2d');
    ctx.setTransform(1, 0, 0, -1, 0, canvas.height);
    ctx.drawImage(canvas, 0, 0);
    canvas.width = 0; canvas.height = 0;
    return out.transferToImageBitmap();
}

self.onmessage = (event) => {
    const { id, type } = event.data;
    try {
        switch (type) {
        case 'begin':
            core = createViirsMosaicCore({ crop: event.data.crop, tileSize: event.data.tileSize, policy: event.data.policy, make });
            self.postMessage({ id });
            break;
        case 'primary':
            self.postMessage({ id, noData: core.primary(event.data.x, event.data.y, event.data.bitmap) });
            break;
        case 'combine':
            self.postMessage({ id, tile: core.combine(event.data.x, event.data.y, event.data.bitmap) });
            break;
        case 'finish': {
            const result = core.finish(event.data.base, event.data.output);
            event.data.base?.close(); // the page's copy
            core = null;
            const surface = flipped(result.canvas);
            const mask = flipped(result.maskCanvas);
            self.postMessage({ id, surface, mask, coverage: result.coverage, stats: result.stats }, [surface, mask]);
            break;
        }
        default:
            throw new Error(`unknown message ${type}`);
        }
    } catch (error) {
        event.data.bitmap?.close?.();
        event.data.base?.close?.();
        self.postMessage({ id, error: String(error?.message || error) });
    }
};
