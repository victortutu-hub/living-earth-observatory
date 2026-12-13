import { makeAtmosphereMat, setAtmosphereMode } from './atmosphere.js';
import { createEarthMaterial, createEarthMaterialPBR, setSurfaceMesoDefine, syncActiveReliefTexture } from './earth-material.js';
import { createEarthRoughnessTexture } from './earth-roughness.js';
import { INTERPRETIVE_MATERIAL_SOURCE, createSurfaceMaterialLodConfig, describeInterpretiveMaterial, interpretiveMaterialStatusText, surfaceMaterialDebugModeFromSearch, surfaceMaterialDiagnosticGainFromSearch } from './surface-material-lod.js';
import { composeProvenanceStatus } from './temporal-provenance.js';
import { initialSurfaceSource } from './surface-default.js';
import { surfaceVisualCaseFromSearch, surfaceVisualOverridesFromSearch } from './surface-visual-lock.js';
import { BUNDLED_BLUE_MARBLE_WIDTH, NIGHT_LIGHTS_FALLBACK_LABEL } from './earth-textures.js';
import { makeNightLightsMat } from './night-lights.js';
import { loadBlackMarbleTexture } from './gibs-night-lights.js';
import { watchPageVisibility, whenVisible } from './gibs-tiles.js';
import { latestCompleteViirsDay, loadViirsSurfaceTexture, loadBlueMarbleSurfaceTexture, releaseViirsSurface, shouldApplySurfaceLevel, surfaceLevelsAbove, surfaceStatus as surfaceStatusFor, viirsSurfaceStatus } from './gibs-surface.js';
import { upgradeEarthTexturesToKtx2 } from './ktx2-support.js';
import { createRegionalSurface, describeRegionalStatus } from './gibs-regional-surface.js';
import { createViirsRegionalSurface, describeViirsRegionalStatus } from './viirs-regional-surface.js';
import { createTerrainRelief, describeTerrainStatus } from './terrarium-relief.js';
import { loadCoastMask } from './coast-mask.js';
import {
    RELIEF_LINEAR_ASSETS,
    RELIEF_LINEAR_EXAGGERATION,
    RELIEF_SHADING_GAIN,
    configureReliefTexture,
    linearDisplacementScale,
    linearReliefLabel,
    loadReliefBin
} from './relief-linear.js';

export function createEarthLayers({
    THREE,
    renderer,
    earthGroup,
    earthMap,
    earthSpecular,
    earthLights,
    earthRelief,
    earthWaterMask = null
}) {
    const activeReliefRef = { current: earthRelief };
    const surfaceVisualCase = surfaceVisualCaseFromSearch(window.location.search);
    // Visual-lock A/B overrides only ({} outside a lock case).
    const materialOverrides = surfaceVisualOverridesFromSearch(window.location.search);
    // Geometry: one real exaggeration E. Shading: its own gain G on the
    // shader normals. A lock A/B may override either.
    const reliefExaggeration = materialOverrides.reliefExaggeration ?? RELIEF_LINEAR_EXAGGERATION;
    const shadingGain = materialOverrides.shadingGain ?? RELIEF_SHADING_GAIN;
    const earthReliefScale = linearDisplacementScale(reliefExaggeration);
    // LOT 43: the Natural Earth coast field (owned here: aborted and released on dispose); the coastline note in the
    // relief title follows its state (MOD44W while loading or if it fails).
    let coastStatus = { state: 'loading' };
    const coastMask = loadCoastMask({
        THREE,
        touch: Boolean(window.matchMedia?.('(pointer: coarse)').matches),
        maxTextureSize: renderer.capabilities?.maxTextureSize ?? 16384,
        onStatus: (status) => {
            coastStatus = status;
            publishSurfaceStatus({ title: linearReliefLabel(reliefExaggeration, shadingGain, coastStatus) });
        },
    });
    const reliefTitle = linearReliefLabel(reliefExaggeration, shadingGain, coastStatus);
    const reliefMaterialOptions = { waterMask: earthWaterMask, coastMask, reliefExaggeration, shadingGain };
    const surfaceMaterial = createSurfaceMaterialLodConfig({
        earthRadius: 2,
        mode: surfaceMaterialDebugModeFromSearch(window.location.search),
        diagnosticGain: surfaceMaterialDiagnosticGainFromSearch(window.location.search)
    });
    // LOT 46: the interpretive material layer, off by default (?surfaceMaterial=on starts it on); not persisted.
    let interpretiveMaterialOn = surfaceMaterial.mode === 'on';
    const nightLightsStatus = {
        state: 'loading',
        message: 'Black Marble: loading NASA GIBS / VIIRS 2016 — terminator linked'
    };
    let nightLightsStatusListener = null;

    function publishNightLightsStatus(next) {
        Object.assign(nightLightsStatus, next);
        nightLightsStatusListener?.({ ...nightLightsStatus });
    }

    function setNightLightsStatusListener(listener) {
        nightLightsStatusListener = typeof listener === 'function' ? listener : null;
        nightLightsStatusListener?.({ ...nightLightsStatus });
    }

    const surfaceStatus = {
        state: 'loading',
        message: 'Surface: loading NASA GIBS / Blue Marble Next Generation',
        title: reliefTitle
    };
    let surfaceStatusListener = null;
    // LOT 23: runtime signals (earth-runtime-state.js); no effect on what is drawn.
    let reliefOutcome = 'loading';
    let surfaceEvent = { kind: 'loading', retryWhenVisible: false };
    // LOT 24: GIBS loads (surface, Black Marble) are owned by this controller and stop on dispose.
    const gibsController = new AbortController();
    let layersDisposed = false;
    let surfaceStats = [];
    const isAbort = (error) => error?.name === 'AbortError' || gibsController.signal.aborted;
    // LOT 46: what is under the regional detail: the GIBS level on the globe, or the bundled (local) fallback texture.
    let surfaceBase = 'local fallback texture';
    // LOT 78: the surface source, Blue Marble or the VIIRS day. It starts on Blue Marble (the VIIRS day is drawn over it) and
    // the page opens on initialSurfaceSource() (LOT 88: VIIRS, except the tour without a surface).
    let surfaceSource = 'blue-marble';
    let blueMarbleEvent = null; // the last Blue Marble event, its line shown again when Blue Marble is back
    function reportSurface(event) {
        surfaceEvent = { kind: event.kind, retryWhenVisible: Boolean(event.retryWhenVisible) };
        if ((event.kind === 'preview' || event.kind === 'settled') && Number.isFinite(event.z)) surfaceBase = `z${event.z}`;
        else if (event.kind === 'still-loading' || event.kind === 'unavailable') surfaceBase = 'local fallback texture';
        blueMarbleEvent = event;
        if (surfaceSource === 'blue-marble') publishSurfaceStatus(surfaceStatusFor(event));
    }

    // LOT 41: the regional detail (level, tiles, label) is appended to the surface line.
    let surfaceBaseMessage = surfaceStatus.message;
    let regionalStatus = null;
    let viirsRegionalStatus = null; // LOT 80
    let terrainStatus = null; // LOT 42
    function publishSurfaceStatus(next) {
        Object.assign(surfaceStatus, next);
        if (next.message !== undefined) surfaceBaseMessage = next.message;
        surfaceStatus.message = `${surfaceBaseMessage}${describeRegionalStatus(regionalStatus, surfaceBase)}${describeViirsRegionalStatus(viirsRegionalStatus)}${describeTerrainStatus(terrainStatus)}${describeInterpretiveMaterial(interpretiveMaterialOn)}`;
        surfaceStatusListener?.({ ...surfaceStatus });
    }

    function setSurfaceStatusListener(listener) {
        surfaceStatusListener = typeof listener === 'function' ? listener : null;
        surfaceStatusListener?.({ ...surfaceStatus });
    }

    // LOT 41: deeper Blue Marble NG tiles for the visible area when the camera is close (none in a visual lock).
    const regionalSurface = surfaceVisualCase ? null : createRegionalSurface({
        THREE,
        renderer,
        touch: Boolean(window.matchMedia?.('(pointer: coarse)').matches),
        signal: gibsController.signal,
        onStatus: (status) => {
            regionalStatus = status;
            publishSurfaceStatus({});
        },
    });

    // LOT 80: finer tiles of the VIIRS day for the visible area when the camera is close (none in a visual lock);
    // suspended until the day is shown, suspended again with Blue Marble.
    const viirsRegionalSurface = surfaceVisualCase ? null : createViirsRegionalSurface({
        THREE,
        renderer,
        touch: Boolean(window.matchMedia?.('(pointer: coarse)').matches),
        signal: gibsController.signal,
        onStatus: (status) => {
            viirsRegionalStatus = status;
            publishSurfaceStatus({});
        },
    });

    // LOT 42: Terrarium relief slopes for the visible land when the camera is close (none in a visual lock).
    const terrainRelief = surfaceVisualCase ? null : createTerrainRelief({
        THREE,
        renderer,
        touch: Boolean(window.matchMedia?.('(pointer: coarse)').matches),
        signal: gibsController.signal,
        onStatus: (status) => {
            terrainStatus = status;
            publishSurfaceStatus({});
        },
    });

    // LOT 79: 1 while the VIIRS day is shown: its day side as captured (captured-light.js), shared by both materials.
    const capturedLight = { value: 0 };
    // LOT 80: the feathered observed weight of the VIIRS day (its mask texture), shared by both materials.
    const observedMask = { value: null };
    const earthMat = createEarthMaterial({
        THREE,
        earthMap,
        earthSpecular,
        earthRelief,
        earthReliefScale,
        reliefTextureRef: activeReliefRef,
        surfaceMaterial,
        overrides: materialOverrides,
        regionalSurface,
        terrainRelief,
        capturedLight,
        observedMask,
        viirsRegionalSurface,
        ...reliefMaterialOptions
    });

    const earth = new THREE.Mesh(new THREE.SphereGeometry(2, 512, 256), earthMat);
    const earthWorldPosition = new THREE.Vector3();
    const cameraWorldPosition = new THREE.Vector3();
    earth.onBeforeRender = (_renderer, _scene, camera) => {
        regionalSurface?.bindRenderer(_renderer); // LOT 41: the atlas lives in the page renderer only
        viirsRegionalSurface?.bindRenderer(_renderer); // LOT 80: idem
        terrainRelief?.bindRenderer(_renderer); // LOT 42: idem
        earth.getWorldPosition(earthWorldPosition);
        camera.getWorldPosition(cameraWorldPosition);
        const cameraDistance = cameraWorldPosition.distanceTo(earthWorldPosition);
        for (const material of [earthMat, earthMatPBR]) {
            const uniforms = material?.userData?.shader?.uniforms;
            if (uniforms?.uSurfaceMaterialCameraDistanceTw) uniforms.uSurfaceMaterialCameraDistanceTw.value = cameraDistance;
            if (uniforms?.uCapturedExposureTw) uniforms.uCapturedExposureTw.value = _renderer.toneMappingExposure; // LOT 79
        }
    };
    earthGroup.add(earth);

    // The relief starts as a flat placeholder and is replaced by the KTX2 (or
    // .bin) metres; track the active texture so the lazily-built PBR material
    // always references the right one.
    let activeRelief = earthRelief;
    // Blue Marble surface upgrade (see below): starts as the bundled CDN
    // texture, swapped for the NASA GIBS raster once it decodes. Read at
    // call-time by ensureEarthMatPBR so the PBR material picks up whichever
    // is current, even if it is built lazily after the swap.
    let activeSurfaceMap = earthMap;

    // V3.2 PBR (MeshStandardMaterial) - construit lazy, asincron (canvas
    // classify pe imaginea Blue Marble), fara sa blocheze boot-ul scenei.
    // Pana e gata, comutarea la modul PBR e pur si simplu ignorata.
    let earthMatPBR = null;
    let earthMatPBRLoading = null;
    function ensureEarthMatPBR() {
        if (earthMatPBR || earthMatPBRLoading) return earthMatPBRLoading;
        earthMatPBRLoading = createEarthRoughnessTexture({ THREE })
            .then(earthRoughnessMap => {
                earthMatPBR = createEarthMaterialPBR({
                    THREE,
                    earthMap: activeSurfaceMap,
                    earthRoughnessMap,
                    earthRelief: activeRelief,
                    earthReliefScale,
                    reliefTextureRef: activeReliefRef,
                    surfaceMaterial,
                    overrides: materialOverrides,
                    regionalSurface,
                    terrainRelief,
                    capturedLight,
                    observedMask,
                    viirsRegionalSurface,
                    ...reliefMaterialOptions
                });
                setSurfaceMesoDefine(earthMatPBR, interpretiveMaterialOn); // LOT 46: the current layer state
                return earthMatPBR;
            })
            .catch(error => {
                console.warn('[Earth] PBR roughness material failed to build; staying on Phong.', error);
                return null;
            });
        return earthMatPBRLoading;
    }

    // KTX2-primary upgrade: the R16F metres (KTX2, or the raw .bin with
    // ?noktx2 / on failure) replace the flat placeholder.
    const reliefTargets = [
        {
            key: 'relief',
            url: RELIEF_LINEAR_ASSETS.ktx2,
            fallback: () => loadReliefBin({ THREE }),
            configure: (texture) => configureReliefTexture(THREE, texture, { mipmapped: (texture.mipmaps?.length || 0) > 1 }),
            fromTexture: earthRelief,
        },
    ];
    upgradeEarthTexturesToKtx2({
        THREE,
        renderer,
        getMaterials: () => [earthMat, earthMatPBR],
        targets: reliefTargets,
        onUpgrade: (key, texture) => {
            if (key !== 'relief') return;
            activeRelief = texture;
            syncActiveReliefTexture([earthMat, earthMatPBR], activeReliefRef, texture);
        },
        onOutcome: (key, outcome) => {
            if (key === 'relief') reliefOutcome = outcome === 'ktx2' ? 'ktx2' : outcome === 'fallback' ? 'bin' : 'failed';
        },
    });

    function setMaterialMode(mode) {
        if (mode === 'pbr') {
            ensureEarthMatPBR().then(material => {
                if (material) earth.material = material;
            });
        } else {
            earth.material = earthMat;
        }
    }

    // LOT 46: the interpretive material layer (also the visual-lock A/B hook). On / off is a define of both Earth
    // materials (the meso code is compiled only when on; toggling recompiles); maps and scene state stay untouched.
    // The export renderers draw the same materials, so they follow the same state. Declared in the surface status
    // and in #interpretiveMaterialStatus (provenance from the source registry).
    function updateInterpretiveMaterialUi() {
        const button = document.getElementById('interpretiveMaterialBtn');
        const status = document.getElementById('interpretiveMaterialStatus');
        if (button) { button.textContent = `Interpretive material: ${interpretiveMaterialOn ? 'on' : 'off'}`; button.setAttribute('aria-pressed', String(interpretiveMaterialOn)); }
        if (!status) return;
        status.dataset.state = interpretiveMaterialOn ? 'on' : 'off';
        const composed = interpretiveMaterialOn
            ? composeProvenanceStatus(INTERPRETIVE_MATERIAL_SOURCE, interpretiveMaterialStatusText(true, surfaceMaterial))
            : { message: interpretiveMaterialStatusText(false, surfaceMaterial), title: '' };
        status.textContent = composed.message;
        status.title = composed.title;
    }
    function setSurfaceMaterialResponseEnabled(enabled) {
        interpretiveMaterialOn = Boolean(enabled);
        for (const material of [earthMat, earthMatPBR]) setSurfaceMesoDefine(material, interpretiveMaterialOn);
        updateInterpretiveMaterialUi();
        publishSurfaceStatus({});
        return interpretiveMaterialOn;
    }
    const toggleInterpretiveMaterial = () => setSurfaceMaterialResponseEnabled(!interpretiveMaterialOn);
    updateInterpretiveMaterialUi();

    function getSurfaceMaterialDebugSnapshot() {
        const map = earth.material?.map;
        const image = map?.image;
        return {
            material: earth.material?.type || 'unknown',
            materialId: earth.material?.uuid || 'unknown',
            mapId: map?.uuid || 'unknown',
            width: image?.naturalWidth || image?.videoWidth || image?.width || 'unknown',
            height: image?.naturalHeight || image?.videoHeight || image?.height || 'unknown',
            source: image?.currentSrc || image?.src || map?.userData?.surfaceSource || 'runtime texture'
        };
    }

    const nightLights = new THREE.Mesh(
        new THREE.SphereGeometry(2.025, 160, 96),
        makeNightLightsMat({ THREE, texture: earthLights })
    );
    nightLights.renderOrder = 2;
    earthGroup.add(nightLights);

    // Diagnostic only: makes the physical day/night boundary inspectable
    // without altering the night-lights shader or the scene lighting.
    const TERMINATOR_SEGMENTS = 128;
    const terminatorGuideGeometry = new THREE.BufferGeometry();
    const terminatorGuidePositions = new Float32Array(TERMINATOR_SEGMENTS * 3);
    terminatorGuideGeometry.setAttribute('position', new THREE.BufferAttribute(terminatorGuidePositions, 3));
    const terminatorGuide = new THREE.LineLoop(
        terminatorGuideGeometry,
        new THREE.LineBasicMaterial({
            color: 0x8fdfff,
            transparent: true,
            opacity: 0.78,
            depthTest: false,
            depthWrite: false
        })
    );
    terminatorGuide.name = 'solar-terminator-guide';
    terminatorGuide.renderOrder = 7;
    terminatorGuide.visible = false;
    earthGroup.add(terminatorGuide);
    const guideReference = new THREE.Vector3();
    const guideTangentA = new THREE.Vector3();
    const guideTangentB = new THREE.Vector3();

    function updateTerminatorGuide(sunDirection) {
        if (!terminatorGuide.visible) return;
        const useYAxis = Math.abs(sunDirection.y) < 0.9;
        guideReference.set(useYAxis ? 0 : 1, useYAxis ? 1 : 0, 0);
        guideTangentA.crossVectors(sunDirection, guideReference).normalize();
        guideTangentB.crossVectors(sunDirection, guideTangentA).normalize();
        for (let index = 0; index < TERMINATOR_SEGMENTS; index += 1) {
            const angle = (index / TERMINATOR_SEGMENTS) * Math.PI * 2;
            const offset = index * 3;
            terminatorGuidePositions[offset] = (guideTangentA.x * Math.cos(angle) + guideTangentB.x * Math.sin(angle)) * 2.085;
            terminatorGuidePositions[offset + 1] = (guideTangentA.y * Math.cos(angle) + guideTangentB.y * Math.sin(angle)) * 2.085;
            terminatorGuidePositions[offset + 2] = (guideTangentA.z * Math.cos(angle) + guideTangentB.z * Math.sin(angle)) * 2.085;
        }
        terminatorGuideGeometry.attributes.position.needsUpdate = true;
    }

    function setTerminatorGuideVisible(visible) {
        terminatorGuide.visible = Boolean(visible);
    }

    // Upgrade the fallback texture only after the observed NASA Black Marble
    // composite has decoded successfully. A network/CORS failure leaves the
    // local fallback texture in place (LOT 30: NASA Black Marble 2016, Earth Observatory 0.1° map).
    let blackMarbleSettled = false;
    const blackMarbleWatchdog = setTimeout(() => {
        if (blackMarbleSettled) return;
        publishNightLightsStatus({
            state: 'fallback',
                message: `Black Marble: annual observed product (2016) still loading from NASA GIBS; meanwhile ${NIGHT_LIGHTS_FALLBACK_LABEL}; terminator linked`
        });
    }, 16_000);

    // Night cases must not change beneath a capture when GIBS finishes loading.
    // A load that fails while the page was hidden (throttled timers/decoding)
    // is retried once when the page becomes visible again.
    function loadNightLights(isRetry) {
        if (surfaceVisualCase) return Promise.resolve(null);
        const visibility = watchPageVisibility();
        return loadBlackMarbleTexture({ THREE, renderer, signal: gibsController.signal })
            .catch(error => {
                error.retryWhenVisible = !isRetry && visibility.wasHidden();
                throw error;
            })
            .finally(() => visibility.stop());
    }
    function startNightLights(isRetry = false) {
        return loadNightLights(isRetry).then(texture => {
            if (!texture) {
                blackMarbleSettled = true;
                clearTimeout(blackMarbleWatchdog);
                publishNightLightsStatus({
                    state: 'locked-fallback',
                    message: `Black Marble: ${NIGHT_LIGHTS_FALLBACK_LABEL}, locked for deterministic material comparison`
                });
                return;
            }
            blackMarbleSettled = true;
            clearTimeout(blackMarbleWatchdog);
            const previous = nightLights.material.uniforms.uMap.value;
            nightLights.material.uniforms.uMap.value = texture;
            if (previous && previous !== texture) previous.dispose?.();
            performance.mark?.('lea:black-marble:wmts-z2', {
                detail: { tiles: texture.userData.gibsTiles, elapsedMs: texture.userData.gibsElapsedMs }
            });
            publishNightLightsStatus({
                state: 'nasa',
                message: `Black Marble: annual observed product · 2016 (NASA GIBS WMTS z${texture.userData.gibsLevel}, ${texture.userData.resolution}) — fades at solar terminator`
            });
        })
        .catch(error => {
            blackMarbleSettled = true;
            clearTimeout(blackMarbleWatchdog);
            if (isAbort(error)) return; // disposed (LOT 24)
            console.warn(`[Earth] NASA GIBS Black Marble unavailable; keeping the ${NIGHT_LIGHTS_FALLBACK_LABEL}.`, error);
            publishNightLightsStatus({
                state: 'fallback',
                message: error.retryWhenVisible
                    ? `Black Marble: ${NIGHT_LIGHTS_FALLBACK_LABEL} active — NASA GIBS tiles did not finish while the page was hidden; retrying when visible`
                    : `Black Marble: ${NIGHT_LIGHTS_FALLBACK_LABEL} active — terminator linked; NASA GIBS unavailable`
            });
            if (error.retryWhenVisible) whenVisible().then(() => { if (!layersDisposed) startNightLights(true); });
        });
    }
    startNightLights();

    // Upgrade the day-side surface from the bundled Blue Marble NG texture to
    // NASA GIBS WMTS tiles, level by level (z2 preview, then z3 resampled to
    // 4096x2048). Blue Marble is non-temporal (one reference composite, not a
    // daily swath), so a network/CORS failure simply leaves the bundled
    // texture in place — same fail-safe shape as Black Marble above.
    let surfaceSettled = false;
    let surfaceLevelApplied = false;
    const surfaceWatchdog = setTimeout(() => {
        if (surfaceSettled || surfaceLevelApplied || surfaceEvent.kind === 'unavailable') return;
        reportSurface({ kind: 'still-loading' });
    }, 16_000);

    function setMaterialMap(texture) {
        activeSurfaceMap = texture;
        earthMat.map = texture;
        earthMat.needsUpdate = true;
        if (earthMatPBR) {
            earthMatPBR.map = texture;
            earthMatPBR.needsUpdate = true;
        }
    }

    // LOT 78: the Blue Marble texture is kept apart from the one on screen (the VIIRS day may be shown over it).
    let blueMarbleMap = earthMap;
    function applySurfaceTexture(texture) {
        const previous = blueMarbleMap;
        blueMarbleMap = texture;
        if (!(surfaceSource === 'viirs' && viirs)) setMaterialMap(texture);
        if (previous && previous !== texture) previous.dispose?.();
    }

    // A visual lock never selects an albedo source; it loads only z3 so every
    // capture uses the same 4096x2048 albedo (never the z2 preview).
    // LOT 41: the same for every page now — the z2 preview (2560x1280) is narrower than the bundled
    // 4096x2048 of the same product, so it is no longer requested: bundled, then z3.
    const surfaceLevels = surfaceVisualCase ? [3] : surfaceLevelsAbove(BUNDLED_BLUE_MARBLE_WIDTH);
    const finalSurfaceLevel = surfaceLevels[surfaceLevels.length - 1];
    // levels: all on the first attempt; a retry (page hidden during the first
    // attempt) asks only for what is still missing.
    function startSurface(levels, isRetry = false) {
        const visibility = watchPageVisibility();
        return loadBlueMarbleSurfaceTexture({
            THREE,
            renderer,
            levels,
            signal: gibsController.signal, // LOT 24: stops on dispose
            onLevel: (texture, { z, resolution, tiles, elapsedMs, final }) => {
                // LOT 41: never replace a wider texture on screen with a narrower one.
                const currentWidth = blueMarbleMap?.image?.naturalWidth || blueMarbleMap?.image?.width || 0;
                if (!shouldApplySurfaceLevel(currentWidth, texture.image?.width)) {
                    texture.dispose();
                    return;
                }
                surfaceLevelApplied = true;
                applySurfaceTexture(texture);
                performance.mark?.(`lea:surface:wmts-z${z}`, { detail: { tiles, elapsedMs, resolution } });
                if (!final) reportSurface({ kind: 'preview', z, resolution });
            },
            // LOT 24: no level on screen and every level has a failing tile: the bundled texture
            // stays, the tiles keep loading in the background (a later level replaces it).
            onUnavailable: ({ retrying }) => {
                if (!surfaceLevelApplied) reportSurface({ kind: 'unavailable', retrying });
            },
            onStats: (stats) => { surfaceStats = stats; },
        })
            .then(({ texture, z, resolution, failures }) => {
                visibility.stop();
                surfaceSettled = true;
                clearTimeout(surfaceWatchdog);
                const retry = !isRetry && z !== finalSurfaceLevel && visibility.wasHidden();
                reportSurface({ kind: 'settled', z, resolution, finalLevel: finalSurfaceLevel, retryWhenVisible: retry });
                if (failures.length) console.warn('[Earth] NASA GIBS Blue Marble WMTS: some levels failed.', failures);
                if (retry) whenVisible().then(() => { if (!layersDisposed) startSurface([finalSurfaceLevel], true); });
                return texture;
            })
            .catch(error => {
                visibility.stop();
                surfaceSettled = true;
                clearTimeout(surfaceWatchdog);
                if (isAbort(error)) return activeSurfaceMap; // disposed (LOT 24)
                const retry = !isRetry && visibility.wasHidden();
                console.warn('[Earth] NASA GIBS Blue Marble surface unavailable; keeping bundled fallback texture.', error);
                // A retry that fails keeps the level that is already applied.
                if (!(isRetry && surfaceLevelApplied)) {
                    reportSurface({ kind: 'unavailable', retryWhenVisible: retry });
                }
                if (retry) whenVisible().then(() => { if (!layersDisposed) startSurface(surfaceLevels, true); });
                return activeSurfaceMap;
            });
    }
    const surfaceReady = startSurface(surfaceLevels);

    // LOT 78: "Yesterday (VIIRS)": the observed true colour of the latest complete UTC day (gibs-surface.js).
    // Loaded on first use, owned by gibsController (aborted on dispose, never applied after it). While it is shown:
    // the static clouds are masked where the day is observed (setObservedSurfaceListener -> cloud-shaders.js), the
    // regional Blue Marble detail is suspended, the surface line gives the day and its provenance.
    let viirs = null; // { texture, mask, day, coverage, resolution, stats }
    let viirsLoading = null;
    let viirsEvent = { kind: 'off' };
    let observedSurfaceListener = null;
    function publishObservedSurface() {
        observedSurfaceListener?.(surfaceSource === 'viirs' && viirs ? viirs.mask : null);
    }
    function updateSurfaceSourceUi() {
        const button = document.getElementById('surfaceSourceBtn');
        if (!button) return;
        button.textContent = `Surface: ${surfaceSource === 'viirs' ? 'Yesterday (VIIRS)' : 'Blue Marble'}`;
        button.setAttribute('aria-pressed', String(surfaceSource === 'viirs'));
    }
    function showViirs() {
        setMaterialMap(viirs.texture);
        observedMask.value = viirs.mask; // LOT 80: before the weight, so no frame samples an empty mask
        capturedLight.value = 1; // LOT 79: lighting as captured
        regionalSurface?.setSuspended(true);
        viirsRegionalSurface?.setDay(viirs.day); // LOT 80: the same day, finer tiles
        viirsRegionalSurface?.setSuspended(false);
        publishObservedSurface();
        publishSurfaceStatus(viirsSurfaceStatus(viirsEvent));
    }
    function startViirs() {
        if (viirsLoading) return viirsLoading;
        const day = latestCompleteViirsDay(new Date());
        viirsEvent = { kind: 'loading', date: day };
        publishSurfaceStatus(viirsSurfaceStatus(viirsEvent));
        viirsLoading = loadViirsSurfaceTexture({
            THREE,
            renderer,
            base: blueMarbleMap?.image || null,
            signal: gibsController.signal,
        })
            .then((result) => {
                if (layersDisposed) { releaseViirsSurface(result); return; } // DESTROYED_IS_TERMINAL
                viirs = result;
                viirsEvent = { kind: 'ready', date: result.day, coverage: result.coverage, resolution: result.resolution };
                performance.mark?.('lea:surface:viirs', { detail: { day: result.day, coverage: result.coverage, ...result.stats } });
                if (surfaceSource === 'viirs') showViirs();
            })
            .catch((error) => {
                if (isAbort(error) || layersDisposed) return;
                console.warn('[Earth] NASA GIBS VIIRS surface unavailable; keeping Blue Marble.', error);
                viirsEvent = { kind: 'unavailable', date: day, reason: error?.message || String(error) };
                if (surfaceSource === 'viirs') publishSurfaceStatus(viirsSurfaceStatus(viirsEvent));
            })
            .finally(() => { viirsLoading = null; });
        return viirsLoading;
    }
    function setSurfaceSource(next) {
        if (layersDisposed) return surfaceSource;
        surfaceSource = next === 'viirs' && !surfaceVisualCase ? 'viirs' : 'blue-marble';
        if (surfaceSource === 'viirs') {
            if (viirs) showViirs();
            else if (viirsEvent.kind === 'unavailable') publishSurfaceStatus(viirsSurfaceStatus(viirsEvent));
            else startViirs();
        } else {
            setMaterialMap(blueMarbleMap);
            capturedLight.value = 0;
            viirsRegionalSurface?.setSuspended(true); // LOT 80
            regionalSurface?.setSuspended(false);
            publishObservedSurface();
            if (blueMarbleEvent) reportSurface(blueMarbleEvent);
        }
        updateSurfaceSourceUi();
        return surfaceSource;
    }
    const toggleSurfaceSource = () => setSurfaceSource(surfaceSource === 'viirs' ? 'blue-marble' : 'viirs');
    updateSurfaceSourceUi();
    if (!surfaceVisualCase && initialSurfaceSource(window.location) === 'viirs') setSurfaceSource('viirs'); // LOT 88


    const atmosphereMat = makeAtmosphereMat(THREE);
    const atmosphere = new THREE.Mesh(
        new THREE.SphereGeometry(2.075, 128, 80),
        atmosphereMat
    );
    earthGroup.add(atmosphere);

    function applyAtmosphereMode(mode) {
        setAtmosphereMode(atmosphereMat, mode);
    }

    return {
        earth,
        earthMat,
        getEarthMatPBR: () => earthMatPBR,
        setMaterialMode,
        setSurfaceMaterialResponseEnabled,
        toggleInterpretiveMaterial, // LOT 46
        getInterpretiveMaterialEnabled: () => interpretiveMaterialOn, // LOT 46
        getSurfaceMaterialDebugSnapshot,
        surfaceReady,
        nightLights,
        setNightLightsStatusListener,
        setSurfaceStatusListener,
        setSurfaceSource, // LOT 78
        toggleSurfaceSource, // LOT 78
        getSurfaceSource: () => surfaceSource, // LOT 78
        setObservedSurfaceListener(listener) { observedSurfaceListener = typeof listener === 'function' ? listener : null; publishObservedSurface(); }, // LOT 78
        getRuntimeSignals: () => ({ relief: reliefOutcome, surface: { ...surfaceEvent }, nightLights: nightLightsStatus.state, surfaceStats: surfaceStats.map((s) => ({ ...s })), regional: regionalSurface?.getStatus() ?? null, viirsRegional: viirsRegionalSurface?.getStatus() ?? null, terrain: terrainRelief?.getStatus() ?? null, coast: coastMask.getStatus() }), // LOT 23 (+ LOT 24 stats, LOT 41 regional, LOT 42 terrain, LOT 43 coast)
        getObservedSurfaceSignal: () => ({ source: surfaceSource, ...viirsEvent, stats: viirs ? { ...viirs.stats } : null }), // LOT 78
        // LOT 41 / 42: once per frame (frame-runtime.js); selection, debounce, uploads of both tile-window layers.
        updateRegionalSurface: (camera) => { regionalSurface?.update(camera, earth); viirsRegionalSurface?.update(camera, earth); terrainRelief?.update(camera, earth); },
        getRegionalSurfaceDebug: () => regionalSurface?.getDebugState() ?? null,
        getViirsRegionalDebug: () => viirsRegionalSurface?.getDebugState() ?? null, // LOT 80
        getTerrainReliefDebug: () => terrainRelief?.getDebugState() ?? null, // LOT 42
        // LOT 24: stops the GIBS loads and their timers (DESTROYED_IS_TERMINAL).
        dispose() {
            if (layersDisposed) return;
            layersDisposed = true;
            gibsController.abort(new DOMException('earth layers disposed', 'AbortError'));
            regionalSurface?.dispose(); // LOT 41: requests, LRU bitmaps, atlas
            viirsRegionalSurface?.dispose(); // LOT 80: requests, LRU tiles, atlas, worker
            terrainRelief?.dispose(); // LOT 42: idem
            coastMask.dispose(); // LOT 43: fetch, worker, texture
            releaseViirsSurface(viirs); // LOT 78 (LOT 79: and the worker's ImageBitmaps)
            clearTimeout(blackMarbleWatchdog);
            clearTimeout(surfaceWatchdog);
        },
        updateTerminatorGuide,
        setTerminatorGuideVisible,
        atmosphere,
        atmosphereMat,
        applyAtmosphereMode
    };
}
