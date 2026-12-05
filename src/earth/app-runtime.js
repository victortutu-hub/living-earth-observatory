import { createAppLifecycle } from './app-lifecycle.js';
import { createAppStartup } from './app-startup.js';
import { createDemoReelTimeline } from './reel-timeline.js';
import { createSocialPresetSystem } from './preset-system.js';
import { createFramePerformanceSampler } from './performance-sampler.js';
import { EARTH_TIME_CAPABILITIES } from './temporal-provenance.js';
import { sceneHourOf } from './field-day-history.js';

export function createEarthAppRuntime({
    toggleInterpretiveMaterial = null, // LOT 46
    toggleSurfaceSource = null, // LOT 78
    state,
    camera,
    renderer,
    composer,
    bloomPass,
    bloomResolutionScale,
    smaaPass,
    controls,
    timer,
    controlPanel,
    solarRuntime,
    timeState,
    moonSystem,
    moonMarkers,
    issSystem,
    airglowSystem,
    zodiacalLightSystem,
    noctilucentCloudSystem,
    windParticles,
    oceanCurrents,
    eonetAutoRefresh,
    liveDataLayers,
    layerRegistry,
    frameRuntime,
    currentReelMood,
    eventLonLat,
    eventCategory,
    eventSortAge,
    eventRecency,
    eventMagnitudeScale,
    dataRhythmCamera,
    loadEvents,
    applyNightLook,
    enableRealClouds,
    disableRealClouds,
    applyBrandPreset,
    fitGlobeTo916,
    applyMotionPreset,
    applyReelMood,
    applyEarthLook,
    applyAtmosphereMode,
    applyOceanFresnel,
    applySSSIce,
    applyMaterialMode,
    exportReelPng,
    exportReelVideo,
    exportReelVideoH264,
    exportStillPng,
    updateCaptureMode,
    updateBrandPreset,
    updateGuide916,
    updateVerticalDirectorUi,
    updateReelDurationUi,
    updateSpinUi,
    updateSocialPresetUi,
    updateCaptionUi,
    updateDataRhythmUi,
    updateTerminatorGuideUi,
    updateIssLayerUi,
    updateZodiacalIntensityUi,
    updateAirglowUi,
    updateNoctilucentUi,
    updateDataSourceStatus,
    updateReelVideoButton,
    updateReelTitleCard,
    updateReelTransitionCard,
    updateReelCaption,
    updateReelDetailsCard,
    hideReelCaption,
    showReelCodeSnippet,
    hideReelCodeSnippet,
    positionReelCaptionForCamera,
    triggerSignalPulse,
    updateSignalPulseForCamera,
    selectEvent,
    deselectAll,
    focus,
    startIssTracking,
    stopIssTracking,
    startMoonTracking,
    stopMoonTracking,
    startMoonEarthView,
    startReturnFromMoon,
    updateFocus,
    updateMarkerAnimation,
    updateCameraControls,
    updateCameraDrift,
    surfaceVisualLock,
    setTerminatorGuideVisible,
    applyUrlFocus = null
}) {
    let animationFrameId = null;
    let running = false;
    let disposed = false;
    let controlsWired = false;
    const performanceSampler = createFramePerformanceSampler();

    applyReelMood(state.reelMood);

    const appLifecycle = createAppLifecycle({
        camera,
        renderer,
        composer,
        bloomPass,
        bloomResolutionScale,
        smaaPass,
        solarRuntime,
        eonetAutoRefresh,
        state,
        updateGuide916,
        enableRealClouds,
        surfaceVisualLock
    });

    const demoReel = createDemoReelTimeline({
        state,
        controls,
        focus,
        getTime: () => timer.getElapsed(),
        currentReelMood,
        eventLonLat,
        eventCategory,
        eventSortAge,
        eventRecency,
        eventMagnitudeScale,
        dataRhythmCamera,
        updateReelDurationUi,
        updateSpinUi,
        updateCaptureMode,
        applyNightLook,
        applyMotionPreset,
        applyEarthLook,
        applyAtmosphereMode,
        applyReelMood,
        applyBrandPreset,
        updateReelTitleCard,
        updateReelTransitionCard,
        updateReelCaption,
        updateReelDetailsCard,
        hideReelCaption,
        showReelCodeSnippet,
        hideReelCodeSnippet,
        selectEvent,
        deselectAll,
        exportReelVideo,
        exportReelVideoH264,
        triggerSignalPulse,
        moonSystem,
        issSystem,
        updateIssLayerUi,
        startIssTracking,
        stopIssTracking,
        startMoonTracking,
        stopMoonTracking,
        startReturnFromMoon
    });

    async function startDemoReel() {
        await demoReel.start(state.filtered);
    }

    function isLocalCaptureEnvironment() {
        const hostname = window.location.hostname;
        return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
    }

    function updateLocalAutoCaptureUi() {
        if (!isLocalCaptureEnvironment()) return;
        const button = document.getElementById('autoCaptureBtn');
        if (!button) return;
        button.textContent = 'Auto-capture (Local cinema • H.264 16:9)';
        button.title = 'Local-only cinematic capture: slower guided pacing, Black Marble night look and H.264 conversion through the local proxy + FFmpeg. The public/cPanel behavior is unchanged.';
    }

    // Captura automata dedicata: in productie pastreaza turul actual. Doar
    // localhost activeaza ritmul "Local cinema" si look-ul nocturn temporar;
    // demoReel restaureaza starea precedenta dupa export.
    async function startAutoCaptureH264() {
        const localCinematic = isLocalCaptureEnvironment();
        await demoReel.start(state.filtered, {
            codec: 'h264',
            aspect: '16:9',
            durationSec: localCinematic ? 68 : 50,
            includeIss: true,
            eventCount: 2,
            localCinematic
        });
    }

    function applyShowcaseReelPreset() {
        state.socialPreset = 'igCinematic';
        updateSocialPresetUi?.();
        state.verticalDirector = true;
        updateVerticalDirectorUi?.();
        state.reelDurationSec = 24;
        updateReelDurationUi();
        applyReelMood('cinematic');
        applyEarthLook('showcase');
        applyAtmosphereMode('physical');
        applyMotionPreset('slowOrbit');
        if (!state.guide916) {
            state.guide916 = true;
            updateGuide916();
        }
        fitGlobeTo916();
    }

    const socialPresetSystem = createSocialPresetSystem({
        state,
        updateSocialPresetUi,
        updateReelDurationUi,
        updateVerticalDirectorUi,
        updateCaptionUi,
        updateDataRhythmUi,
        updateGuide916,
        fitGlobeTo916,
        applyMotionPreset,
        applyReelMood,
        applyEarthLook,
        applyAtmosphereMode,
        applyBrandPreset
    });

    function updateVerticalDirector(enabled) {
        state.verticalDirector = Boolean(enabled);
        if (state.verticalDirector && !state.guide916) {
            state.guide916 = true;
            updateGuide916();
        }
        updateVerticalDirectorUi?.();
    }

    function updateCaptionSettings({ style = null, poetic = null } = {}) {
        if (style) state.captionStyle = style;
        if (poetic !== null) state.poeticCaptions = Boolean(poetic);
        updateCaptionUi?.();
    }

    function updateDataRhythm(enabled) {
        state.dataRhythm = Boolean(enabled);
        if (!state.dataRhythm) dataRhythmCamera?.reset?.();
        updateDataRhythmUi?.();
    }

    function toggleTerminatorGuide() {
        state.terminatorGuide = !state.terminatorGuide;
        setTerminatorGuideVisible?.(state.terminatorGuide);
        updateTerminatorGuideUi?.();
    }

    // ---------------------------------------------------------------------
    // LOT 5: the data day (UTC, null = Live). Layers that cannot show a past
    // day (EARTH_TIME_CAPABILITIES) are hidden with a "not available" status;
    // the user's on/off choice (state.*) is kept, so they return in Live.
    // ---------------------------------------------------------------------
    let dataDay = null;
    let dataDayGeneration = 0;

    function timeBlocked(capabilityKey) {
        return Boolean(dataDay) && !EARTH_TIME_CAPABILITIES[capabilityKey].resolve(dataDay).available;
    }

    function unavailableStatus(label, capabilityKey) {
        const capability = EARTH_TIME_CAPABILITIES[capabilityKey];
        const reason = capability.resolve(dataDay).reason;
        return { enabled: true, loading: false, state: 'unavailable', timeUnavailable: true, message: `${label}: ${capability.unavailableMessage(dataDay, reason)}`, title: capability.note || '' };
    }

    function windStatus() {
        return state.windParticles && timeBlocked('wind') ? unavailableStatus('Wind', 'wind') : windParticles?.getStatus?.();
    }

    function oceanStatus() {
        return state.oceanCurrents && timeBlocked('oceanCurrents') ? unavailableStatus('Ocean currents', 'oceanCurrents') : oceanCurrents?.getStatus?.();
    }

    async function applyIssTime() {
        if (!state.issLayer) {
            issSystem?.setTimeUnavailable?.(null);
            return;
        }
        if (timeBlocked('iss')) {
            stopIssTracking?.();
            issSystem?.setTimeUnavailable?.(EARTH_TIME_CAPABILITIES.iss.unavailableMessage(dataDay));
            await issSystem?.setEnabled?.(false);
        } else {
            issSystem?.setTimeUnavailable?.(null);
            await issSystem?.setEnabled?.(true);
        }
        updateIssLayerUi?.({ enabled: state.issLayer });
    }

    // LOT 11: wind / ocean currents load the chosen UTC day (ERA5 / SMOC via
    // the proxy) instead of hiding; the scene hour is picked locally.
    function sceneHour() {
        return sceneHourOf(timeState?.now?.() || new Date());
    }

    async function applyFieldTime(particles, capabilityKey, wanted) {
        if (!particles) return;
        if (!wanted || timeBlocked(capabilityKey)) {
            await particles.setEnabled?.(false);
            return;
        }
        particles.setTimeSelection?.({ day: dataDay, hour: sceneHour() });
        await particles.setEnabled?.(true);
    }

    // Every change of scene time: a new hour of the SAME loaded day is local
    // (no request); a new day waits for applyDataDay (debounced).
    function applySceneTime(snapshot) {
        if (disposed || !snapshot?.historical || !dataDay || snapshot.dataDay !== dataDay) return;
        const hour = sceneHourOf(snapshot.date);
        if (state.windParticles && !timeBlocked('wind')) {
            windParticles?.setTimeSelection?.({ day: dataDay, hour });
            controlPanel.updateWindLayerStatus?.(windStatus());
        }
        if (state.oceanCurrents && !timeBlocked('oceanCurrents')) {
            oceanCurrents?.setTimeSelection?.({ day: dataDay, hour });
            controlPanel.updateOceanLayerStatus?.(oceanStatus());
        }
    }

    async function applyDataDay(day) {
        if (disposed) return;
        dataDay = day || null;
        state.dataDay = dataDay;
        const generation = ++dataDayGeneration;
        controlPanel.setDataDayUi?.(dataDay);
        layerRegistry?.setDataDay?.(dataDay);

        if (state.windParticles) await applyFieldTime(windParticles, 'wind', true);
        if (disposed || generation !== dataDayGeneration) return;
        if (state.windParticles) controlPanel.updateWindLayerStatus?.(windStatus());
        if (state.oceanCurrents) await applyFieldTime(oceanCurrents, 'oceanCurrents', true);
        if (disposed || generation !== dataDayGeneration) return;
        if (state.oceanCurrents) controlPanel.updateOceanLayerStatus?.(oceanStatus());
        await applyIssTime();
        if (disposed || generation !== dataDayGeneration) return;

        // Events (EONET + USGS + FIRMS, GDACS in Live): the old status is
        // replaced by "loading <day>…" at once, then by the new window.
        const loading = loadEvents({ silent: true });
        liveDataLayers.refreshUsgsStatus?.();
        liveDataLayers.refreshFirmsStatus?.();
        try {
            await loading;
        } catch (_) {
            // Reported on the data-source status line.
        }
        if (disposed || generation !== dataDayGeneration) return;
        liveDataLayers.refreshUsgsStatus?.();
        liveDataLayers.refreshFirmsStatus?.();
    }

    async function toggleIssLayer() {
        state.issLayer = !state.issLayer;
        if (!state.issLayer) stopIssTracking?.();
        if (state.issLayer && timeBlocked('iss')) {
            await applyIssTime();
            return;
        }
        issSystem?.setTimeUnavailable?.(null);
        await issSystem?.setEnabled?.(state.issLayer);
        updateIssLayerUi?.({ enabled: state.issLayer });
    }

    async function trackIss() {
        if (timeBlocked('iss')) return;
        if (!state.issLayer) {
            state.issLayer = true;
            await issSystem?.setEnabled?.(true);
            updateIssLayerUi?.({ enabled: true });
        }
        const s = issSystem?.issState;
        if (!s?.visible) return;
        startIssTracking?.(s);
        updateIssLayerUi?.({ enabled: true, tracking: true });
    }

    // Statusurile vant/curenti si linia "Data source" contin varste relative
    // (data/fetched); le recalculam din timestamp-uri la 30 s, din bucla de
    // animatie existenta.
    let lastFieldStatusRefresh = null;
    function refreshFieldStatuses(t) {
        // Every second while a field is loading / queued, else every 30 s.
        if (lastFieldStatusRefresh !== null && t - lastFieldStatusRefresh < 1) return;
        const busy = [state.windParticles && windStatus(), state.oceanCurrents && oceanStatus()].some(status => status?.state === 'refreshing');
        if (lastFieldStatusRefresh !== null && t - lastFieldStatusRefresh < (busy ? 1 : 30)) return;
        lastFieldStatusRefresh = t;
        if (state.windParticles) controlPanel.updateWindLayerStatus?.(windStatus());
        if (state.oceanCurrents) controlPanel.updateOceanLayerStatus?.(oceanStatus());
        controlPanel.refreshDataSourceStatus?.();
    }

    async function toggleWindLayer() {
        const next = !state.windParticles;
        state.windParticles = next;
        await applyFieldTime(windParticles, 'wind', next);
        controlPanel.updateWindLayerStatus?.(windStatus());
    }

    async function toggleOceanLayer() {
        const next = !state.oceanCurrents;
        state.oceanCurrents = next;
        await applyFieldTime(oceanCurrents, 'oceanCurrents', next);
        controlPanel.updateOceanLayerStatus?.(oceanStatus());
    }

    function toggleAirglowLayer() {
        state.airglowLayer = !state.airglowLayer;
        airglowSystem?.setEnabled?.(state.airglowLayer);
    }

    function updateAirglowSettings({ preset, intensity } = {}) {
        if (preset) {
            state.airglowPreset = preset === 'cinematic' ? 'cinematic' : 'scientific';
            airglowSystem?.setPreset?.(state.airglowPreset);
        }
        if (intensity !== undefined) {
            state.airglowIntensity = Math.max(0.25, Math.min(2.4, Number(intensity) || 1));
            airglowSystem?.setIntensity?.(state.airglowIntensity);
        }
        updateAirglowUi?.();
    }

    function toggleZodiacalLight() {
        state.zodiacalLight = !state.zodiacalLight;
        zodiacalLightSystem?.setEnabled?.(state.zodiacalLight);
    }

    function updateZodiacalIntensity(value) {
        state.zodiacalIntensity = Math.max(0.35, Math.min(2.2, Number(value) || 1));
        zodiacalLightSystem?.setIntensity?.(state.zodiacalIntensity);
        updateZodiacalIntensityUi?.();
    }

    function toggleNoctilucentClouds() {
        state.noctilucentClouds = !state.noctilucentClouds;
        noctilucentCloudSystem?.setEnabled?.(state.noctilucentClouds);
    }

    function updateNoctilucentSettings({ preset, intensity } = {}) {
        if (preset) {
            state.noctilucentPreset = preset === 'cinematic' ? 'cinematic' : 'scientific';
            noctilucentCloudSystem?.setPreset?.(state.noctilucentPreset);
        }
        if (intensity !== undefined) {
            state.noctilucentIntensity = Math.max(0.25, Math.min(2.4, Number(intensity) || 1));
            noctilucentCloudSystem?.setIntensity?.(state.noctilucentIntensity);
        }
        updateNoctilucentUi?.();
    }

    function toggleMoonMarkers() {
        moonMarkers?.toggle?.();
    }

    // LOT 31 ETAPA 2: Moon exposure +EARTHSHINE_VIEW_EV (+11 EV since LOT 38; physical earthshine made visible; lit side clipped).
    function toggleEarthshineView() {
        moonSystem?.toggleEarthshineView?.();
    }

    // LOT 38: Moon exposure auto (interpretive compensation from the phase) / fixed (+0 EV, physical photometry).
    function toggleMoonExposureMode() {
        moonSystem?.toggleMoonExposureMode?.();
    }

    // LOT 33b: camera on the Earth -> Moon line (the crescent of an earthshine photograph); no-op while the Moon
    // position is not computed yet.
    function viewMoonFromEarth() {
        if (!moonSystem?.moonState?.visible) return false;
        startMoonEarthView?.(moonSystem.moon);
        return true;
    }

    function updateDataSourceMode(value) {
        state.dataSourceMode = value || 'eonet';
    }

    function wireControls() {
        controlPanel.wire({
            loadEvents,
            applyNightLook,
            enableRealClouds,
            disableRealClouds,
            applyBrandPreset,
            fitGlobeTo916,
            updateVerticalDirector,
            applyMotionPreset,
            applyReelMood,
            applyEarthLook,
            applyAtmosphereMode,
            applyOceanFresnel,
            applySSSIce,
            applyMaterialMode,
            exportReelPng,
            exportReelVideo,
            exportReelVideoH264,
            applyShowcaseReelPreset,
            startDemoReel,
            startAutoCaptureH264,
            exportStillPng,
            toggleEonetAutoRefresh: () => eonetAutoRefresh.toggle(),
            updateDataSourceMode,
            toggleSeismicLayer: () => liveDataLayers.toggleUsgsQuakes(loadEvents),
            toggleFirmsLayer: () => liveDataLayers.toggleFirmsWildfires(loadEvents),
            toggleWindLayer,
            toggleOceanLayer,
            toggleIssLayer,
            trackIss,
            toggleAirglowLayer,
            updateAirglowSettings,
            toggleZodiacalLight,
            toggleInterpretiveMaterial, // LOT 46
            toggleSurfaceSource, // LOT 78
            toggleNoctilucentClouds,
            updateNoctilucentSettings,
            toggleMoonMarkers,
            toggleEarthshineView,
            toggleMoonExposureMode,
            viewMoonFromEarth,
            updateZodiacalIntensity,
            applySocialPreset: socialPresetSystem.applySocialPreset,
            setSocialPresetCustom: socialPresetSystem.setCustom,
            updateCaptionSettings,
            updateDataRhythm,
            toggleTerminatorGuide
        });
        controlPanel.initResponsivePanels();
        updateIssLayerUi?.({ enabled: state.issLayer });
        updateDataSourceStatus?.({
            state: state.dataSourceState,
            message: state.dataSourceMessage
        });
        updateZodiacalIntensityUi?.();
        updateAirglowUi?.();
        updateNoctilucentUi?.();
        setTerminatorGuideVisible?.(state.terminatorGuide);
        updateTerminatorGuideUi?.();
        airglowSystem?.setPreset?.(state.airglowPreset);
        airglowSystem?.setIntensity?.(state.airglowIntensity);
        airglowSystem?.setEnabled?.(state.airglowLayer);
        zodiacalLightSystem?.setIntensity?.(state.zodiacalIntensity);
        zodiacalLightSystem?.setEnabled?.(state.zodiacalLight);
        noctilucentCloudSystem?.setPreset?.(state.noctilucentPreset);
        noctilucentCloudSystem?.setIntensity?.(state.noctilucentIntensity);
        noctilucentCloudSystem?.setEnabled?.(state.noctilucentClouds);
    }

    function applyUrlPresentationPreset() {
        const params = new URLSearchParams(window.location.search);
        const isPresentation = params.has('presentation') || params.has('demo');
        const sourceParam = params.get('source') || params.get('dataSource');
        if (['eonet', 'smart', 'gdacs'].includes(sourceParam)) {
            state.dataSourceMode = sourceParam;
            const sourceSelect = document.getElementById('dataSourceFilter');
            if (sourceSelect) sourceSelect.value = sourceParam;
        }

        const socialPreset = params.get('social');
        if (socialPreset) {
            socialPresetSystem.applySocialPreset(socialPreset);
        } else if (isPresentation || params.has('showcase')) {
            applyShowcaseReelPreset();
        }

        if (params.has('noctilucent')) {
            state.noctilucentClouds = true;
            const noctilucentPreset = params.get('noctilucentPreset') || params.get('nlcPreset');
            if (['scientific', 'cinematic'].includes(noctilucentPreset)) {
                state.noctilucentPreset = noctilucentPreset;
            }
            const noctilucentIntensity = Number(params.get('noctilucentIntensity') || params.get('nlcIntensity'));
            if (Number.isFinite(noctilucentIntensity)) {
                state.noctilucentIntensity = Math.max(0.25, Math.min(2.4, noctilucentIntensity));
            }
            noctilucentCloudSystem?.setPreset?.(state.noctilucentPreset);
            noctilucentCloudSystem?.setIntensity?.(state.noctilucentIntensity);
            noctilucentCloudSystem?.setEnabled?.(true);
            updateNoctilucentUi?.();
        }

        if (params.has('airglow')) {
            state.airglowLayer = true;
            const airglowPreset = params.get('airglowPreset');
            if (['scientific', 'cinematic'].includes(airglowPreset)) {
                state.airglowPreset = airglowPreset;
            }
            const airglowIntensity = Number(params.get('airglowIntensity'));
            if (Number.isFinite(airglowIntensity)) {
                state.airglowIntensity = Math.max(0.25, Math.min(2.4, airglowIntensity));
            }
            airglowSystem?.setPreset?.(state.airglowPreset);
            airglowSystem?.setIntensity?.(state.airglowIntensity);
            airglowSystem?.setEnabled?.(true);
            updateAirglowUi?.();
        }

        if (params.has('firms')) {
            state.firmsWildfires = true;
        }

        if (isPresentation) {
            controlPanel.setPanelsHidden(true);
        }
    }

    // LOT 28: ?perf=1 only - a frame probe around the render call and the first-frame time.
    let frameProbe = null;
    let firstFrameAt = null;

    function animate() {
        if (!running || disposed) return;
        performanceSampler.record(performance.now());
        timer.update();
        const t = timer.getElapsed();
        demoReel.update(t);
        updateFocus(t, () => demoReel.onFocusComplete());
        updateMarkerAnimation(t, currentReelMood().markerPulseAmp * (state.dataRhythmPulseAmp || 1), camera);
        frameRuntime.update(t);
        moonSystem?.update?.(camera, t);
        issSystem?.update?.(camera);
        airglowSystem?.update?.(camera, t);
        zodiacalLightSystem?.update?.(camera, t);
        noctilucentCloudSystem?.update?.(camera, t);
        windParticles?.update?.(t);
        oceanCurrents?.update?.(t);
        refreshFieldStatuses(t);
        liveDataLayers.update(t);
        layerRegistry?.update?.(t);
        updateCameraControls();
        positionReelCaptionForCamera(camera);
        updateSignalPulseForCamera(camera, t);
        updateCameraDrift(t);
        surfaceVisualLock?.enforce?.();
        // Pastreaza preview-ul live in timpul exportului. Exportul foloseste
        // un composer separat, insa utilizatorul trebuie sa poata urmari turul
        // pe canvasul principal, nu sa vada un cadru static pana la final.
        // The composer renders several passes; with a probe, renderer.info counts the whole frame.
        if (frameProbe) { renderer.info.autoReset = false; renderer.info.reset(); frameProbe.before(renderer); }
        composer.render();
        if (frameProbe) { frameProbe.after(renderer); renderer.info.autoReset = true; }
        if (firstFrameAt === null) firstFrameAt = performance.now();
        animationFrameId = requestAnimationFrame(animate);
    }

    function startAnimation() {
        if (running || disposed) return;
        running = true;
        animationFrameId = requestAnimationFrame(animate);
    }

    function stopAnimation() {
        running = false;
        if (animationFrameId !== null) {
            cancelAnimationFrame(animationFrameId);
            animationFrameId = null;
        }
    }

    const appStartup = createAppStartup({
        state,
        loadEvents,
        updateCaptureMode,
        updateBrandPreset,
        updateGuide916,
        updateVerticalDirectorUi,
        updateCaptionUi,
        updateDataRhythmUi,
        updateReelDurationUi,
        updateSocialPresetUi,
        updateReelVideoButton,
        applyMotionPreset,
        applyEarthLook,
        applyAtmosphereMode,
        startAnimation
    });

    function start() {
        if (disposed) return;
        appLifecycle.start();
        if (!controlsWired) {
            wireControls();
            controlsWired = true;
        }
        applyUrlPresentationPreset();
        updateLocalAutoCaptureUi();
        if (state.firmsWildfires) {
            liveDataLayers.setFirmsWildfiresEnabled?.(true);
        }
        const loadPromise = appStartup.start();
        surfaceVisualLock?.apply?.();
        // After the motion preset (which turns auto-rotate on) so the focus holds.
        applyUrlFocus?.();
        if (state.firmsWildfires) {
            loadPromise?.finally?.(() => liveDataLayers.refreshFirmsStatus?.());
        }
    }

    function dispose() {
        if (disposed) return;
        disposed = true;
        dataDayGeneration += 1;
        stopAnimation();
        demoReel.dispose?.();
        appLifecycle.dispose();
        controlPanel.dispose?.();
    }

    return {
        start,
        animate,
        startAnimation,
        stopAnimation,
        dispose,
        isRunning: () => running && !disposed,
        startDemoReel,
        startAutoCaptureH264,
        demoReel,
        appLifecycle,
        applyDataDay,
        applySceneTime,
        performanceSnapshot: performanceSampler.snapshot,
        // LOT 28: performance run hooks (?perf=1 only).
        setFrameProbe: (probe) => { frameProbe = probe || null; },
        firstFrameAt: () => firstFrameAt,
        setFieldLayers: async ({ wind, currents }) => {
            if (Boolean(wind) !== Boolean(state.windParticles)) await toggleWindLayer();
            if (Boolean(currents) !== Boolean(state.oceanCurrents)) await toggleOceanLayer();
        },
        fieldStatus: () => ({ wind: state.windParticles ? windStatus()?.state || 'off' : 'off', currents: state.oceanCurrents ? oceanStatus()?.state || 'off' : 'off' })
    };
}
