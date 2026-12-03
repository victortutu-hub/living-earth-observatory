// LOT 67: the shaders of the Moon scene. Everything on the Moon is a function of latitude and longitude, so the meshes
// (globe, region, patch) share one shading where they overlap. Reflectance: 643 nm normalized at i 30, e 0, phase 30;
// the angles of the scene enter through McEwen's lunar-Lambert function (src/earth/moon-photometry.js), computed light only.
import { MCEWEN_LUNAR_LAMBERT as M } from '../../../src/earth/moon-photometry.js';

const f = (x) => (/[.e]/.test(String(x)) ? String(x) : `${x}.0`);
const bboxGlsl = (b) => `vec4(${f(b.west)}, ${f(b.south)}, ${f(b.east)}, ${f(b.north)})`;
export const FEATHER_KM = 22;

export const QUAD_VERT = 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

export const MOON_VERT = `
attribute vec2 lonLat;
varying vec2 vLL;
varying vec3 vB;
void main() {
  vLL = lonLat;
  vB = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

export const moonFragment = ({ patch, region, tone, albedo }) => `
precision highp float;
uniform sampler2D tGlobal, tGlobalNormal, tAlbedo, tSlope, tRegionSlope, tPatchShadow, tRegionShadow;
uniform vec3 uSunB, uCamB;
uniform float uIrradiance;
uniform vec4 uHole;
varying vec2 vLL;
varying vec3 vB;
const vec4 PATCH = ${bboxGlsl(patch)};
const vec4 REGION = ${bboxGlsl(region)};
const float KM_PER_DEG = 30.3233;
vec2 uvIn(vec4 b) { return (vLL - b.xy) / (b.zw - b.xy); }
float inside(vec4 b, float km) {
  vec2 k = vec2(cos(radians(vLL.y)), 1.0) * KM_PER_DEG;
  vec2 d = min(vLL - b.xy, b.zw - vLL) * k;
  return smoothstep(0.0, km, min(d.x, d.y));
}
float L(float g) { return clamp(1.0 + ${f(M.m1)} * g + ${f(M.m2)} * g * g + ${f(M.m3)} * g * g * g, 0.0, 1.0); }
float lunarLambert(float mu0, float mu, float g) {
  float l = L(g);
  return 2.0 * l * mu0 / max(mu0 + mu, 1e-4) + (1.0 - l) * mu0;
}
vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
void main() {
  if (vLL.x > uHole.x && vLL.x < uHole.z && vLL.y > uHole.y && vLL.y < uHole.w) discard;
  float lat = radians(vLL.y), lon = radians(vLL.x);
  vec3 up = vec3(cos(lat) * cos(lon), cos(lat) * sin(lon), sin(lat));
  vec3 east = vec3(-sin(lon), cos(lon), 0.0);
  vec3 north = cross(up, east);
  float w = inside(PATCH, ${f(FEATHER_KM)});
  float wr = inside(REGION, 60.0);
  vec2 g = vec2(vLL.x / 360.0 + 0.5, vLL.y / 180.0 + 0.5);
  vec3 kit = toLinear(texture2D(tGlobal, g).rgb);
  float refl = ${f(tone.a)} + ${f(tone.b)} * dot(kit, vec3(0.2126, 0.7152, 0.0722));
  vec3 gn = texture2D(tGlobalNormal, g).xyz * 2.0 - 1.0;
  vec2 slope = -gn.xy / max(gn.z, 0.2);
  slope = mix(slope, texture2D(tRegionSlope, uvIn(REGION)).rg, wr);
  // Sampled outside the branches: the mipmap level needs the same derivatives everywhere.
  vec2 p = uvIn(PATCH);
  refl = mix(refl, ${f(albedo.white)} * pow(texture2D(tAlbedo, p).r, ${f(albedo.gamma)}), w);
  slope = mix(slope, texture2D(tSlope, p).rg, w);
  float lit = mix(1.0, texture2D(tRegionShadow, uvIn(REGION)).r, wr);
  lit = mix(lit, texture2D(tPatchShadow, p).r, w);
  vec3 n = normalize(up - slope.x * east - slope.y * north);
  vec3 v = normalize(uCamB - vB);
  float mu0 = dot(n, uSunB), mu = max(dot(n, v), 0.0);
  float gDeg = degrees(acos(clamp(dot(uSunB, v), -1.0, 1.0)));
  float ref = lunarLambert(cos(radians(30.0)), 1.0, 30.0);
  // The Sun's disc is 0.53 deg wide: a slope near grazing is partly lit, not cut.
  float attached = smoothstep(-0.0047, 0.0047, mu0);
  float r = refl / ref * lunarLambert(max(mu0, 0.0), mu, gDeg) * lit * attached;
  gl_FragColor = vec4(vec3(r * uIrradiance / 3.14159265), 1.0);
}`;

// Cast shadows from the relief, once per scene time: the lowest clearance (slope) of the ray to the Sun above the terrain,
// against the Sun's angular radius - a real penumbra, and heights read through a cubic B-spline, so no sample steps show.
export const shadowFragment = ({ box, patch, region }) => `
precision highp float;
precision highp sampler2D;
uniform sampler2D tPatch, tRegion;
uniform vec2 uPatchSize, uRegionSize;
uniform vec3 uSunB;
uniform float uStep, uUsePatch, uSoft;
varying vec2 vUv;
const vec4 BOX = ${bboxGlsl(box)};
const vec4 PATCH = ${bboxGlsl(patch)};
const vec4 REGION = ${bboxGlsl(region)};
const float R = 1737400.0;
float texel(sampler2D t, ivec2 p, ivec2 s) { return texelFetch(t, clamp(p, ivec2(0), s - 1), 0).r; }
vec4 spline(float x) { float i = 1.0 - x; return vec4(i * i * i, 3.0 * x * x * x - 6.0 * x * x + 4.0, 3.0 * i * i * i - 6.0 * i * i + 4.0, x * x * x) / 6.0; }
float cubic(sampler2D t, vec2 uv, vec2 size) {
  vec2 p = uv * size - 0.5; vec2 b = floor(p); vec2 q = p - b;
  vec4 wx = spline(q.x), wy = spline(q.y); ivec2 s = ivec2(size); float h = 0.0;
  for (int j = 0; j < 4; j++) { vec4 row; for (int i = 0; i < 4; i++) row[i] = texel(t, ivec2(b) + ivec2(i - 1, j - 1), s); h += dot(row, wx) * wy[j]; }
  return h;
}
float linearAt(sampler2D t, vec2 uv, vec2 size) {
  vec2 p = uv * size - 0.5; vec2 b = floor(p); vec2 q = p - b; ivec2 s = ivec2(size); ivec2 i = ivec2(b);
  return mix(mix(texel(t, i, s), texel(t, i + ivec2(1, 0), s), q.x), mix(texel(t, i + ivec2(0, 1), s), texel(t, i + ivec2(1, 1), s), q.x), q.y);
}
float heightAt(vec2 ll, bool near) {
  vec2 rp = (ll - PATCH.xy) / (PATCH.zw - PATCH.xy);
  if (uUsePatch > 0.5 && all(greaterThan(rp, vec2(0.0))) && all(lessThan(rp, vec2(1.0)))) return near ? cubic(tPatch, rp, uPatchSize) : linearAt(tPatch, rp, uPatchSize);
  vec2 rr = (ll - REGION.xy) / (REGION.zw - REGION.xy);
  if (any(lessThan(rr, vec2(0.0))) || any(greaterThan(rr, vec2(1.0)))) return -9000.0;
  return near ? cubic(tRegion, rr, uRegionSize) : linearAt(tRegion, rr, uRegionSize);
}
void main() {
  vec2 ll = mix(BOX.xy, BOX.zw, vUv);
  float lat = radians(ll.y), lon = radians(ll.x);
  vec3 up = vec3(cos(lat) * cos(lon), cos(lat) * sin(lon), sin(lat));
  vec3 east = vec3(-sin(lon), cos(lon), 0.0);
  vec3 north = cross(up, east);
  float se = dot(uSunB, east), sn = dot(uSunB, north), su = dot(uSunB, up);
  if (su <= -0.02) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  float c = max(length(vec2(se, sn)), 1e-4), t = su / c;
  vec2 dir = vec2(se / c / cos(lat), sn / c) * degrees(1.0 / R);
  float h0 = heightAt(ll, true) + 1.0, m = 1.0, s = uStep * 1.5;
  for (int i = 0; i < 260; i++) {
    float z = h0 + s * t + s * s / (2.0 * R);
    if (z > 9000.0 || s > 160000.0) break;
    m = min(m, (z - heightAt(ll + dir * s, s < uStep * 24.0)) / s);
    s += max(uStep * 0.6, s * 0.022);
  }
  float sigma = 0.00465 * (1.0 + t * t) + uSoft;
  gl_FragColor = vec4(smoothstep(-sigma, sigma, m), 0.0, 0.0, 1.0);
}`;

// The final pass: one exposure, ACES as in Living Earth (three.js ACESFilmicToneMapping, exposure 1.04), sRGB.
export const OUTPUT_FRAG = `
precision highp float;
uniform sampler2D tScene;
uniform float uExposure;
varying vec2 vUv;
vec3 rrt(vec3 v) { vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
vec3 aces(vec3 c) {
  const mat3 I = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
  const mat3 O = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
  c *= 1.04 / 0.6;
  return clamp(O * rrt(I * c), 0.0, 1.0);
}
float noise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec3 c = aces(texture2D(tScene, vUv).rgb * uExposure);
  c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-6)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  gl_FragColor = vec4(c + (noise(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}`;

export const EARTH_VERT = `
varying vec2 vUv;
varying vec3 vN, vP;
void main() {
  vUv = uv; vN = normalize(position); vP = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
export const earthFragment = (atmosphereGlsl) => `
precision highp float;
uniform sampler2D tDay;
uniform vec3 uSunDir, uSun;
uniform float uHaze;
varying vec2 vUv;
varying vec3 vN, vP;
${atmosphereGlsl}
void main() {
  vec3 n = normalize(vN);
  vec3 c = texture2D(tDay, vUv).rgb / 3.14159265 * uSun * max(dot(n, uSunDir), 0.0);
  vec3 tr; // the camera side of the ray is taken 3 units (9556 km) out: the same ray, beyond the air, without the far distance
  vec3 haze = atmoAerialInscatter(vP, vP + normalize(cameraPosition - vP) * 3.0, uSunDir, uHaze, uSun, tr);
  gl_FragColor = vec4(c * tr + haze, 1.0);
}`;
