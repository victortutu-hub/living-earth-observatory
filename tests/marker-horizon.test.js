import { describe, expect, it } from 'vitest';
import { groundHorizonFacing, horizonFacingThreshold, markerHorizonWeight, silhouetteFacing } from '../src/earth/marker-horizon.js';

const cameraDirection = { x: 0, y: 0, z: 1 };
const options = { earthRadius: 2, markerRadius: 2.13, cameraDistance: 6.65 };
const at = (facing) => ({ x: Math.sqrt(1 - facing * facing), y: 0, z: facing });
const rad = Math.PI / 180;

/** Where a point at radius r and facing f is drawn, as a fraction of the disc's radius on screen (camera on +z at D). */
function onDisc(r, f, R, D) {
    const tanPoint = (r * Math.sqrt(1 - f * f)) / (D - r * f);
    const tanLimb = R / Math.sqrt(D * D - R * R);
    return tanPoint / tanLimb;
}

describe('marker horizon visibility', () => {
    it('shows the front and hides the opposite hemisphere', () => {
        expect(markerHorizonWeight({ ...options, markerDirection: cameraDirection, cameraDirection })).toBeGreaterThan(0.99);
        expect(markerHorizonWeight({ ...options, markerDirection: { x: 0, y: 0, z: -1 }, cameraDirection })).toBe(0);
    });
    // LOT 78: the tour's Himalaya shot (v4 1009Z, 26.7 s, camera about 4.4 from the centre) and the page showed orange wildfire
    // markers in space beside the disc: far-side places (the old weight was 0.5 at the raised marker's horizon, behind the
    // limb) and near-limb ones (a marker raised to 2.14 is drawn off the disc before its place reaches the limb).
    it('the silhouette facing: a raised marker there is drawn exactly on the limb; at r = R it is the ground horizon R / D', () => {
        for (const D of [3.1, 4.4, 6.65, 12]) {
            for (const r of [2.108, 2.13, 2.14]) {
                const f = silhouetteFacing({ earthRadius: 2, markerRadius: r, cameraDistance: D });
                expect(onDisc(r, f, 2, D)).toBeCloseTo(1, 9);
                expect(onDisc(r, f + 0.01, 2, D)).toBeLessThan(1);
                expect(f).toBeGreaterThan(groundHorizonFacing({ earthRadius: 2, cameraDistance: D }));
            }
            expect(silhouetteFacing({ earthRadius: 2, markerRadius: 2, cameraDistance: D })).toBeCloseTo(2 / D, 12);
        }
    });
    it('0 at the silhouette, full 0.06 in front of it', () => {
        const edge = silhouetteFacing(options);
        expect(markerHorizonWeight({ ...options, markerDirection: at(edge), cameraDirection })).toBe(0);
        expect(markerHorizonWeight({ ...options, markerDirection: at(edge + 0.03), cameraDirection })).toBeCloseTo(0.5, 6);
        expect(markerHorizonWeight({ ...options, markerDirection: at(edge + 0.06), cameraDirection })).toBe(1);
    });
    it('no marker drawn off the disc: the far side (the old rule showed it) and the near-limb places', () => {
        const old = horizonFacingThreshold(options);
        expect(old).toBeLessThan(0); // behind the globe
        for (const facing of [old - 0.05, old, old + 0.1, 0, 0.2, 2 / 6.65]) {
            expect(markerHorizonWeight({ ...options, markerDirection: at(facing), cameraDirection })).toBe(0);
        }
        for (const D of [3.1, 4.4, 6.65]) {
            for (let a = 0; a <= 180; a += 0.5) {
                const f = Math.cos(a * rad);
                const w = markerHorizonWeight({ earthRadius: 2, markerRadius: 2.14, cameraDistance: D, markerDirection: at(f), cameraDirection });
                if (w > 0) expect(onDisc(2.14, f, 2, D), `D ${D}, ${a} deg`).toBeLessThan(1);
            }
        }
    });
});
