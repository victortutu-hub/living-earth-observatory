// LOT 79: "lighting as captured" for the observed VIIRS day (as the Sentinel-2 image of Living Himalaya). The image is
// a reflectance already lit by the real Sun of each pass (its shadows, its sun glint, its colour), so the platform adds
// no light of its own on the day side: no Lambert falloff, no relief shading, no specular or Fresnel highlight, no dusk
// tint, no ice SSS and no aerial perspective. It computes only the day/night line (a smooth transition) and the night
// side (Black Marble, as before).
//
// The renderer tone-maps the whole frame once (OutputPass, ACES Filmic, three 0.185.1). For a displayed pixel to equal
// the GIBS pixel, the surface emits the radiance that the tone mapping turns back into it: the analytic inverse of
// three's ACESFilmicToneMapping (output matrix^-1, the RRT/ODT fit solved per channel, input matrix^-1, / exposure).
// The fit saturates at 1.0166, so the target is held below CAPTURED_ODT_MAX (white 255 -> 254.6). Every colour inside
// the ACES output space comes back exact (within 0.5/255); outside it (0.04 % of the sRGB cube, very saturated) the
// nearest reachable one.
//
// The bloom would then add a glow of +72 % to a bright uniform field and a halo over the ocean next to the clouds. The
// captured pixels are flagged in the alpha of the HDR buffer (the globe is opaque and writes alpha 1 otherwise; the
// clear alpha is 1) and the bloom's high pass skips them. A transparent layer drawn over them (clouds of the night side,
// markers) raises the alpha again, so it blooms as before. Nothing changes while the flag is 0 (Blue Marble).
// The OutputPass copies the buffer's alpha to the canvas, and Edge composites an alpha:false canvas as premultiplied
// over the page (measured: 245 -> 246, 247, 251 over the body's rgb(2, 5, 13)), so the output alpha is set back to 1
// (opaqueOutput); before LOT 79 that alpha was always 1.

//
// LOT 80: "as captured" only where the day was captured. The weight of a fragment is uAsCapturedTw x the feathered
// observed weight of the VIIRS mask (viirs-mosaic.js featherViirsMask: 1 observed, 0 in a gap, a smooth edge of about
// 5 deg between them since LOT 81). Where the day has no data the surface is Blue Marble rendered as in Blue Marble mode (its
// light, relief, tint and specular, and the normal night side with Black Marble); on the day side only it is dimmed
// and hatched (viirsGapFillTw), so a gap is never read as the day's image. The hatching lives in texture space (lines
// every VIIRS_GAP_FILL.hatchDeg, about 1-2 screen pixels wide, faded to their mean where they would alias).
//
// LOT 82: one convention on the whole day side. VIIRS Corrected Reflectance is normalised for the solar angle (bright
// at 55-60 N in winter); a gap lit by the platform's grazing Lambert light next to it read as a black cap. In VIIRS mode
// the day side of a gap is a reflectance too: the Blue Marble albedo, dimmed (VIIRS_GAP_FILL.dim, gentler: 0.75) and
// hatched, shown as captured (no Lambert falloff, relief shading, specular, dusk tint or ice SSS); the only computed
// shading left is the day/night line (CAPTURED_TERMINATOR_EDGES). The static clouds over a gap follow the same
// convention (cloud-shaders.js uCapturedCloud = capturedCloudRadiance). The night side stays the normal Black Marble night.

/** cos(solar zenith) over which the day side fades into the night side (about +-3.4 deg around the terminator). */
export const CAPTURED_TERMINATOR_EDGES = Object.freeze([-0.06, 0.06]);
/**
 * LOT 80: the fill of a day-side gap, in sRGB: Blue Marble x dim + base x (1 - dim), then hatch lines (alpha, colour)
 * every hatchDeg along x + y (the LOT 78 canvas fill: 28 px of the 4096 px surface, rgba(210, 225, 240, 0.16)).
 * LOT 82: dim 0.75 (was 0.42): the gap is lit as captured, like the day around it; recognisable, not night.
 */
export const VIIRS_GAP_FILL = Object.freeze({
    dim: 0.75,
    base: Object.freeze([8 / 255, 10 / 255, 14 / 255]),
    hatchDeg: 28 * 360 / 4096,
    hatchColor: Object.freeze([210 / 255, 225 / 255, 240 / 255]),
    hatchAlpha: 0.16,
    hatchMean: 2 / 28, // the share of a line where the lines would alias (2 px of 28)
});
/** Highest per-channel target in the ACES output space (the RRT/ODT fit tends to 1.0166). */
export const CAPTURED_ODT_MAX = 0.995;
/** Alpha written by a fully captured pixel (1 = not captured). */
export const CAPTURED_ALPHA = 0.5;

// three 0.185.1 tonemapping_pars_fragment, rows of the matrices as GLSL applies them (out = M * in).
const ACES_INPUT = [
    [0.59719, 0.35458, 0.04823],
    [0.07600, 0.90834, 0.01566],
    [0.02840, 0.13383, 0.83777],
];
const ACES_OUTPUT = [
    [1.60475, -0.53108, -0.07367],
    [-0.10208, 1.10813, -0.00605],
    [-0.00327, -0.07276, 1.07602],
];

function invert3(m) {
    const [[a, b, c], [d, e, f], [g, h, i]] = m;
    const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
    const det = a * A + b * B + c * C;
    return [
        [A / det, -(b * i - c * h) / det, (b * f - c * e) / det],
        [B / det, (a * i - c * g) / det, -(a * f - c * d) / det],
        [C / det, -(a * h - b * g) / det, (a * e - b * d) / det],
    ];
}
const ACES_INPUT_INV = invert3(ACES_INPUT);
const ACES_OUTPUT_INV = invert3(ACES_OUTPUT);
const mul = (m, v) => m.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

const rrtOdtFit = (v) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081);
/** The fit solved for v (the positive root), y in [0, CAPTURED_ODT_MAX]. */
function rrtOdtFitInverse(y) {
    const A = 1 - 0.983729 * y;
    const B = 0.0245786 - 0.4329510 * y;
    const C = -0.000090537 - 0.238081 * y;
    return (-B + Math.sqrt(B * B - 4 * A * C)) / (2 * A);
}

/** JS mirror of three's ACESFilmicToneMapping (linear sRGB in, linear sRGB out, saturated). */
export function acesFilmic(rgb, exposure = 1) {
    const x = mul(ACES_INPUT, rgb.map((c) => c * exposure / 0.6)).map(rrtOdtFit);
    return mul(ACES_OUTPUT, x).map((c) => clamp(c, 0, 1));
}

/** The linear radiance whose ACES Filmic image (at `exposure`) is the linear colour `rgb` (JS mirror of the GLSL). */
export function capturedRadiance(rgb, exposure = 1) {
    const odt = mul(ACES_OUTPUT_INV, rgb.map((c) => clamp(c, 0, 1))).map((c) => clamp(c, 0, CAPTURED_ODT_MAX));
    // A channel may need a negative radiance (a saturated colour the ACES input matrix mixes): kept, the HDR buffer is
    // half float and nothing clamps it before the OutputPass.
    return mul(ACES_INPUT_INV, odt.map(rrtOdtFitInverse)).map((c) => c * 0.6 / exposure);
}

const glslMat3 = (rows) => `mat3(${[0, 1, 2].map((col) => `vec3(${rows.map((row) => row[col].toPrecision(9)).join(', ')})`).join(', ')})`;
const glslVec3 = (v) => `vec3(${v.map((c) => c.toFixed(6)).join(', ')})`;
const F = VIIRS_GAP_FILL;

/** GLSL: capturedRadianceTw(linear albedo, exposure of the OutputPass); LOT 80: the observed weight and the gap fill. */
export const CAPTURED_LIGHT_GLSL = `
        uniform float uAsCapturedTw;
        uniform float uCapturedExposureTw; // renderer.toneMappingExposure (three declares its own only when tone-mapping a material)
        uniform sampler2D uObservedMaskTw; // LOT 80: the feathered observed weight of the VIIRS day (1 observed, 0 gap)
        float capturedCoverTw; // LOT 82: uAsCapturedTw (the whole day side as captured; LOT 80: x the observed weight)
        vec3 capturedRadianceTw(vec3 target, float exposure) {
            vec3 odt = clamp(${glslMat3(ACES_OUTPUT_INV)} * clamp(target, 0.0, 1.0), 0.0, ${CAPTURED_ODT_MAX.toFixed(3)});
            vec3 a = 1.0 - 0.983729 * odt;
            vec3 b = 0.0245786 - 0.4329510 * odt;
            vec3 c = -0.000090537 - 0.238081 * odt;
            vec3 v = (-b + sqrt(b * b - 4.0 * a * c)) / (2.0 * a);
            return (${glslMat3(ACES_INPUT_INV)} * v) * 0.6 / exposure;
        }
        float capturedSunTw(vec3 worldNormal, vec3 sunDir) {
            return smoothstep(${CAPTURED_TERMINATOR_EDGES[0].toFixed(2)}, ${CAPTURED_TERMINATOR_EDGES[1].toFixed(2)},
                dot(normalize(worldNormal), normalize(sunDir)) + 0.0099);
        }
        vec3 capturedSrgbTw(vec3 c) {
            return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
        }
        vec3 capturedLinearTw(vec3 c) {
            return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
        }
        // LOT 80: a day-side gap: Blue Marble dimmed, with hatch lines along x + y in texture space.
        vec3 viirsGapFillTw(vec3 albedo, vec2 uv) {
            vec3 s = capturedSrgbTw(clamp(albedo, 0.0, 1.0)) * ${F.dim.toFixed(2)} + ${glslVec3(F.base)} * ${(1 - F.dim).toFixed(2)};
            float h = (uv.x * 360.0 + (1.0 - uv.y) * 180.0) / ${F.hatchDeg.toFixed(6)};
            float fw = fwidth(h) + 1e-5;
            float line = 1.0 - smoothstep(0.5, 1.5, abs(fract(h + 0.5) - 0.5) / fw);
            line = mix(line, ${F.hatchMean.toFixed(4)}, smoothstep(0.12, 0.35, fw));
            return capturedLinearTw(mix(s, ${glslVec3(F.hatchColor)}, ${F.hatchAlpha.toFixed(2)} * line));
        }`;

// LOT 80: right after the map (and the regional detail), before the tints: the gap fill on the day side of a gap (the
// night side of a gap stays Blue Marble under the normal night). LOT 82: the whole surface follows the reflectance
// convention in VIIRS mode (observed or filled), so the weight of "as captured" no longer depends on the mask.
export const CAPTURED_COVER_BODY = `
        capturedCoverTw = uAsCapturedTw; // LOT 82 (LOT 80: x the observed weight)
        diffuseColor.rgb = mix(diffuseColor.rgb, viirsGapFillTw(diffuseColor.rgb, vMapUv),
            uAsCapturedTw * (1.0 - texture2D(uObservedMaskTw, vMapUv).r) * capturedSunTw(vWorldNormalTw, uSunDirTw));`;

// After the lighting and the aerial perspective (which stay on the night side): the day side is the image itself, observed
// or (LOT 82) the dimmed and hatched Blue Marble of a gap.
export const CAPTURED_LIGHT_BODY = `
            float capturedTw = capturedCoverTw * capturedSunTw(vWorldNormalTw, uSunDirTw); // LOT 82: observed and filled
            outgoingLight = mix(outgoingLight, capturedRadianceTw(surfaceAlbedoTw, uCapturedExposureTw), capturedTw);`;

/** JS mirror of viirsGapFillTw without the lines (sRGB in, sRGB out). */
export const viirsGapFillSrgb = (rgb) => rgb.map((c, i) => c * F.dim + F.base[i] * (1 - F.dim));
const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
/**
 * LOT 82: the radiance of a static (white) cloud over a day-side gap in VIIRS mode, at the renderer's exposure: the
 * gap's dimmed white, shown as captured (the clouds are greyscale: their colour is 1, the image is their alpha).
 */
export function capturedCloudRadiance(exposure = 1) {
    return capturedRadiance(viirsGapFillSrgb([1, 1, 1]).map(srgbToLinear), exposure);
}
// After <opaque_fragment>: the flag read by the bloom's high pass.
export const CAPTURED_ALPHA_BODY = `
            gl_FragColor.a = 1.0 - ${(1 - CAPTURED_ALPHA).toFixed(2)} * capturedTw;`;

const HIGH_PASS_LINE = 'gl_FragColor = mix( outputColor, texel, alpha );';
/** Weight of the bloom for an HDR alpha (1 for alpha 1, 0 for a fully captured pixel); JS mirror of the patch. */
export const capturedBloomWeight = (alpha) => clamp((alpha - CAPTURED_ALPHA) / (1 - CAPTURED_ALPHA), 0, 1);

/**
 * The bloom's luminosity high pass skips the captured pixels (UnrealBloomPass.materialHighPassFilter, patched once; the
 * three file is not touched). Returns false when the shader does not have the expected line (left as it is).
 */
export function excludeCapturedFromBloom(bloomPass) {
    const material = bloomPass?.materialHighPassFilter;
    if (!material || typeof material.fragmentShader !== 'string') return false;
    if (material.userData?.capturedExcluded) return true;
    if (!material.fragmentShader.includes(HIGH_PASS_LINE)) {
        console.warn('[Earth] bloom high pass not recognised; captured pixels are not excluded from the bloom.');
        return false;
    }
    material.fragmentShader = material.fragmentShader.replace(HIGH_PASS_LINE,
        `gl_FragColor = mix( outputColor, texel, alpha * clamp( ( texel.a - ${CAPTURED_ALPHA.toFixed(2)} ) / ${(1 - CAPTURED_ALPHA).toFixed(2)}, 0.0, 1.0 ) ); // LOT 79`);
    material.userData = { ...(material.userData || {}), capturedExcluded: true };
    material.needsUpdate = true;
    return true;
}

/**
 * The OutputPass writes alpha 1 (its shader string is patched once; the three file is not touched): the flag must not
 * reach the canvas. Returns false when the shader is not the expected one (left as it is).
 */
export function opaqueOutput(outputPass) {
    const material = outputPass?.material;
    if (!material || typeof material.fragmentShader !== 'string') return false;
    if (material.userData?.opaqueOutput) return true;
    if (!/sRGBTransferOETF\( gl_FragColor \);\s*#endif\s*\}\s*$/.test(material.fragmentShader)) {
        console.warn('[Earth] output pass not recognised; its alpha is left as it is.');
        return false;
    }
    material.fragmentShader = material.fragmentShader.replace(/\}\s*$/, '\tgl_FragColor.a = 1.0; // LOT 79: the canvas is opaque\n\t}');
    material.userData = { ...(material.userData || {}), opaqueOutput: true };
    material.needsUpdate = true;
    return true;
}
