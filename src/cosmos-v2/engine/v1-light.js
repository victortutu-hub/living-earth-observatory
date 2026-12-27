// COS-V2-15: the four numbers v2 takes from the drawing of Living Cosmos v1 (src/cosmos/cosmos-scene.js), written here so that v2 does not load the
// second three.js that module draws with (0.13 MB compressed, and one more step of the start). tests/cos-v2-15-loading.test.js: they are equal.
export const BRIGHTNESS = Object.freeze({ exponent: 0.65, zero: 5.2, unknown: 0.03 });
export const HALO = Object.freeze({ from: 0.5, full: 6, peak: 1.5 });
export const POINT_PX = Object.freeze({ min: 1, scale: 9, max: 54 });
export const DISC_LIGHT = 22.490546058357815;
