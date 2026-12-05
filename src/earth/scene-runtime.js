import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { createAfterBloom } from './after-bloom.js';
import { excludeCapturedFromBloom, opaqueOutput } from './captured-light.js';

const BLOOM_RESOLUTION_SCALE = 0.5;

export function createSceneRuntime({ THREE, mount = document.body } = {}) {
    let disposed = false;
    const disposedTextures = new Set();
    const disposedMaterials = new Set();
    const disposedGeometries = new Set();
    const scene = new THREE.Scene();
    // Spatiul este deliberat negru. Fara asta, ceata si canvasul transparent
    // lasa accentele decorative CSS sa dea impresia unui "cer" luminat.
    scene.fog = new THREE.FogExp2(0x000000, 0.028);

    const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 100);
    camera.position.set(0, 1.8, 6.4);

    // Interactive rendering never reads pixels from this canvas: PNG/video
    // export creates its own short-lived renderer with preserveDrawingBuffer.
    // Keeping it off here lets the browser discard the previous backbuffer.
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: false });
    renderer.setSize(innerWidth, innerHeight);
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.setClearColor(0x000000, 1);
    mount.appendChild(renderer.domElement);
    renderer.domElement.style.touchAction = 'none';

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.045;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.25;
    controls.minDistance = 3.1;
    controls.maxDistance = 12;

    const earthGroup = new THREE.Group();
    scene.add(earthGroup);

    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    // LOT 38 PAS 3: an object drawn after the bloom (the Moon in the Earthshine view); disabled = previous rendering.
    const afterBloom = createAfterBloom();
    const afterBloomPasses = afterBloom.createPasses({ Pass, scene, camera });
    composer.insertPass(afterBloomPasses.hide, 0);
    // Bloom is a blur, so half-resolution preserves the intended look while
    // reducing its render-target cost on the GTX 1650 performance target.
    // Reglaj "realist": in spatiul real, in jurul unei Luni/al unui Pamant expus
    // corect, fundalul e practic negru. Pragul mai ridicat face ca doar
    // highlight-urile chiar stralucitoare sa infloreasca (nu si zonele medii),
    // raza mai mica tine glow-ul strans langa corp in loc sa-l intinda in tot
    // cadrul, iar intensitatea usor scazuta evita spalarea negrului. Rim-ul de
    // apus al atmosferei (fizic real) ramane, dar se subtiaza natural.
    const bloomPass = new UnrealBloomPass(
        new THREE.Vector2(innerWidth * BLOOM_RESOLUTION_SCALE, innerHeight * BLOOM_RESOLUTION_SCALE),
        0.24, // strength (era 0.34)
        0.40, // radius   (era 0.72) - glow mai strans, nu intins in spatiu
        0.55  // threshold (era 0.30) - doar corpurile foarte luminoase inforesc
    );
    excludeCapturedFromBloom(bloomPass); // LOT 79: the VIIRS day as captured does not bloom (no change while not shown)
    composer.addPass(bloomPass);
    composer.addPass(afterBloomPasses.after); // LOT 38 PAS 3
    const smaaPass = new SMAAPass(innerWidth * renderer.getPixelRatio(), innerHeight * renderer.getPixelRatio());
    composer.addPass(smaaPass);
    const outputPass = new OutputPass();
    opaqueOutput(outputPass); // LOT 79: alpha 1 on the canvas (the captured flag stays in the HDR buffer)
    composer.addPass(outputPass);

    function disposeMaterial(material) {
        if (!material || disposedMaterials.has(material)) return;
        disposedMaterials.add(material);
        for (const value of Object.values(material)) {
            if (value?.isTexture && !disposedTextures.has(value)) {
                disposedTextures.add(value);
                value.dispose?.();
            }
        }
        material.dispose?.();
    }

    function dispose() {
        if (disposed) return;
        disposed = true;
        controls.dispose();
        scene.traverse(object => {
            if (object.geometry && !disposedGeometries.has(object.geometry)) {
                disposedGeometries.add(object.geometry);
                object.geometry.dispose?.();
            }
            if (Array.isArray(object.material)) object.material.forEach(disposeMaterial);
            else disposeMaterial(object.material);
        });
        for (const pass of composer.passes || []) pass.dispose?.();
        composer.renderTarget1?.dispose?.();
        composer.renderTarget2?.dispose?.();
        renderer.dispose();
        renderer.forceContextLoss?.();
        renderer.domElement.remove();
        scene.clear();
    }

    return {
        scene,
        camera,
        renderer,
        controls,
        earthGroup,
        composer,
        bloomPass,
        afterBloom, // LOT 38 PAS 3
        bloomResolutionScale: BLOOM_RESOLUTION_SCALE,
        smaaPass,
        dispose,
        isDisposed: () => disposed
    };
}
