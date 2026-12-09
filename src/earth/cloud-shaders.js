import { CAPTURED_TERMINATOR_EDGES } from './captured-light.js';

const CLOUD_VERT = `
varying vec2 vUv;
varying float vLat;
varying vec3 vWorldNormal;
void main() {
    vUv = uv;
    vLat = normalize(position).y;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const CLOUD_FRAG = `
precision mediump float;
uniform sampler2D uMap;
uniform sampler2D uMapNew;
uniform float uMapLumaAlpha; // LOT 30: 1 = greyscale image, opacity = brightness (NASA Blue Marble clouds)
uniform float uTime;
uniform float uCrossfade;
uniform float uOpacity;
uniform float uCloudNight;
uniform float uCloudTwilight;
uniform float uDriftScale;
uniform float uMorphScale;
uniform vec3 uSunDir;
uniform sampler2D uObservedMask; // LOT 78: 1 where the surface shows the day's observed image (VIIRS), with its clouds
uniform float uObservedOn;
uniform float uObservedLonOffset; // LOT 81: the turn of the cloud shell against the globe (frame-runtime.js), in turns
uniform vec3 uCapturedCloud; // LOT 82: a white cloud shown as captured, dimmed as a gap (captured-light.js capturedCloudRadiance)
varying vec2 vUv;
varying float vLat;
varying vec3 vWorldNormal;

float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float nm(vec2 p){
    vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
    return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);
}
float fbm(vec2 p){float v=0.0,a=0.5;for(int i=0;i<4;i++){v+=a*nm(p);p=p*2.1+vec2(1.7,9.2);a*=0.5;}return v;}

void main() {
    float absLat = abs(vLat);
    float jet = exp(-pow((absLat - 0.52)*4.0, 2.0));

    vec2 uv = vUv;

    float oscil = sin(uTime * 0.07 + vLat * 5.0) * (0.003 + jet * 0.004) * uDriftScale;
    uv.x += oscil;

    vec2 t = uv * 2.2;
    uv += vec2(
        (fbm(t + vec2(uTime*0.004, 0.0)) - 0.5) * 0.007,
        (fbm(t + vec2(0.0, uTime*0.003) + 5.2) - 0.5) * 0.004
    ) * uMorphScale;

    vec4 c = texture2D(uMap, uv);
    if (uMapLumaAlpha > 0.5) c = vec4(1.0, 1.0, 1.0, c.r);
    if (uCrossfade > 0.001) c = mix(c, texture2D(uMapNew, uv), clamp(uCrossfade, 0.0, 1.0));

    float slowA = fbm(uv * 3.0 + vec2(uTime * 0.006, -uTime * 0.004));
    float slowB = fbm(uv * 7.5 + vec2(-uTime * 0.004, uTime * 0.005) + 11.7);
    float densityBreath = (slowA - 0.5) * 0.14 + (slowB - 0.5) * 0.06;
    float edge = smoothstep(0.02, 0.34, c.a);
    float erosion = (slowB - 0.5) * (1.0 - edge) * 0.22;
    float alphaMorph = (densityBreath - erosion) * uMorphScale;
    c.a = clamp(c.a + alphaMorph, 0.0, 1.0);
    c.rgb *= mix(0.92, 1.08, slowA * uMorphScale + (1.0 - uMorphScale) * 0.5);

    // V3.5 - refractie atmosferica (vezi earth-material.js/atmosphere.js).
    float sunDot = dot(normalize(vWorldNormal), normalize(uSunDir)) + 0.0099;
    float dayMask = smoothstep(-0.10, 0.24, sunDot);
    float twilight = 1.0 - smoothstep(0.00, 0.34, abs(sunDot));
    vec3 litCloud = c.rgb * mix(vec3(0.10, 0.14, 0.22), vec3(1.0), dayMask);
    litCloud = mix(litCloud, litCloud * vec3(1.20, 0.84, 0.58), twilight * uCloudTwilight);
    // LOT 82: in VIIRS mode the clouds follow the reflectance convention of the surface: no grazing falloff, only the
    // day/night line of the surface (captured-light.js CAPTURED_TERMINATOR_EDGES); their day colour is the gap's dimmed
    // white shown as captured, and their opacity the cloud image itself (a reflectance: not the artistic uOpacity of the
    // Blue Marble look; the layer switch uOpacity = 0 still hides them). The night side keeps uOpacity. Blue Marble
    // mode (uObservedOn 0) as before.
    float lightTw = dayMask;
    float opacityTw = uOpacity;
    if (uObservedOn > 0.5) {
        lightTw = smoothstep(${CAPTURED_TERMINATOR_EDGES[0].toFixed(2)}, ${CAPTURED_TERMINATOR_EDGES[1].toFixed(2)}, sunDot);
        litCloud = mix(c.rgb * vec3(0.10, 0.14, 0.22), c.rgb * uCapturedCloud, lightTw);
        opacityTw = mix(uOpacity, step(0.001, uOpacity), lightTw);
    }
    // LOT 78: no second set of clouds over the observed day image (its own clouds are in it); the night side as before.
    // LOT 81: the mask is in the globe's UVs: the cloud shell turns (rotation.y), so its own UVs drift away from the
    // surface. A shell turned by a shows at cloud u the globe at u + a / 2pi (SphereGeometry: x = -cos phi, z = sin phi).
    // The static clouds stay in the gaps (the same feathered weight as the surface: they take over along its ramp).
    float observed = uObservedOn * texture2D(uObservedMask, vec2(vUv.x + uObservedLonOffset, vUv.y)).r * lightTw;
    gl_FragColor = vec4(litCloud, c.a * opacityTw * mix(uCloudNight, 1.0, lightTw) * (1.0 - observed));
}`;

export function createCloudFallbackTexture(THREE) {
    const texture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 0]), 1, 1, THREE.RGBAFormat);
    texture.needsUpdate = true;
    return texture;
}

export function makeCloudMat({ THREE, texture, opacity, fallbackTexture, lumaAlpha = false }) {
    return new THREE.ShaderMaterial({
        uniforms: {
            uMap:       { value: texture },
            uMapNew:    { value: fallbackTexture },
            uMapLumaAlpha: { value: lumaAlpha ? 1 : 0 },
            uTime:      { value: 0 },
            uCrossfade: { value: 0 },
            uOpacity:   { value: opacity },
            uCloudNight: { value: 0.46 },
            uCloudTwilight: { value: 0.24 },
            uDriftScale: { value: 1.0 },
            uMorphScale: { value: 1.0 },
            uSunDir:    { value: new THREE.Vector3(1, 0, 0) },
            uObservedMask: { value: fallbackTexture }, // LOT 78
            uObservedOn: { value: 0 },
            uObservedLonOffset: { value: 0 }, // LOT 81
            uCapturedCloud: { value: new THREE.Vector3(1, 1, 1) } // LOT 82: set before each draw (cloud-setup.js)
        },
        vertexShader: CLOUD_VERT,
        fragmentShader: CLOUD_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.NormalBlending
    });
}

/** LOT 78: masks the cloud layer where the surface is the observed VIIRS day (mask: coverage texture), or unmasks it (null). */
export function setCloudObservedMask(material, mask) {
    const uniforms = material?.uniforms;
    if (!uniforms?.uObservedMask) return;
    if (mask) uniforms.uObservedMask.value = mask;
    uniforms.uObservedOn.value = mask ? 1 : 0;
}
