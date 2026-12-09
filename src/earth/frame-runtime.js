import { aerialPerspectiveSettings } from './atmosphere.js';

/** LOT 81: the turn of the cloud shell in [0, 1) of a turn: the cloud UV u shows the globe at u + this. */
export function observedLonOffset(rotationY) {
    const turns = rotationY / (2 * Math.PI);
    return turns - Math.floor(turns);
}

export function createFrameRuntime({
    THREE,
    getTime,
    camera,
    clouds,
    realCloudOverlay,
    sky,
    sunLight,
    cloudMat,
    cloudOverlayMat,
    nightLights,
    atmosphereMat,
    earthMat,
    getEarthMatPBR,
    updateTerminatorGuide,
    updateRegionalSurface = null, // LOT 41
    cloudFallbackTexture
}) {
    const sunDir = new THREE.Vector3();
    const cloudOverlayCrossfade = { active: false, start: 0, duration: 3.5 };

    function startCloudOverlayCrossfade(newTexture) {
        cloudOverlayMat.uniforms.uMapNew.value = newTexture;
        cloudOverlayCrossfade.start = getTime();
        cloudOverlayCrossfade.active = true;
    }

    function cancelCloudOverlayCrossfade() {
        cloudOverlayCrossfade.active = false;
        cloudOverlayMat.uniforms.uCrossfade.value = 0;
    }

    function updateCloudOverlayCrossfade(t) {
        if (!cloudOverlayCrossfade.active) return;
        const progress = Math.min(1, (t - cloudOverlayCrossfade.start) / cloudOverlayCrossfade.duration);
        cloudOverlayMat.uniforms.uCrossfade.value = progress;
        if (progress < 1) return;

        cloudOverlayMat.uniforms.uMap.value = cloudOverlayMat.uniforms.uMapNew.value;
        cloudOverlayMat.uniforms.uMapNew.value = cloudFallbackTexture;
        cloudOverlayMat.uniforms.uCrossfade.value = 0;
        cloudOverlayCrossfade.active = false;
    }

    function updateSunUniforms(t) {
        sunDir.copy(sunLight.position).normalize();
        cloudMat.uniforms.uTime.value = t;
        cloudMat.uniforms.uSunDir.value.copy(sunDir);
        cloudOverlayMat.uniforms.uTime.value = t;
        cloudOverlayMat.uniforms.uSunDir.value.copy(sunDir);
        nightLights.material.uniforms.uSunDir.value.copy(sunDir);
        atmosphereMat.uniforms.uSunDir.value.copy(sunDir);
        atmosphereMat.uniforms.uCamPos?.value?.copy(camera.position);
        earthMat.userData.shader?.uniforms.uSunDirTw?.value?.copy(sunDir);
        getEarthMatPBR?.()?.userData.shader?.uniforms.uSunDirTw?.value?.copy(sunDir);
        syncAerialPerspective();
        updateTerminatorGuide?.(sunDir);
    }

    // The surface aerial perspective and the night lights use the shell's own
    // mode, haze and alpha (earth-look presets change the alpha). The in-scatter
    // is driven by the sun light that also lights the ground (colour x intensity).
    function syncAerialPerspective() {
        const settings = aerialPerspectiveSettings(atmosphereMat);
        for (const material of [earthMat, getEarthMatPBR?.()]) {
            const uniforms = material?.userData?.shader?.uniforms;
            if (!uniforms?.uAerialPerspectiveTw) continue;
            uniforms.uAerialPerspectiveTw.value = settings.enabled;
            uniforms.uSunIrradianceTw.value.set(
                sunLight.color.r * sunLight.intensity,
                sunLight.color.g * sunLight.intensity,
                sunLight.color.b * sunLight.intensity
            );
            uniforms.uAtmosphereHazeTw.value = settings.haze;
            uniforms.uAtmosphereAlphaTw.value = settings.alpha;
        }
        if (nightLights.material.uniforms.uAerialPerspective) {
            nightLights.material.uniforms.uAerialPerspective.value = settings.enabled;
            nightLights.material.uniforms.uAtmosphereHaze.value = settings.haze;
        }
    }

    function update(t) {
        clouds.rotation.y += 0.00018;
        realCloudOverlay.rotation.y = clouds.rotation.y;
        // LOT 81: the VIIRS coverage mask of the static clouds follows the globe, not the turning shell (cloud-shaders.js).
        const lonOffset = cloudMat.uniforms.uObservedLonOffset;
        if (lonOffset) lonOffset.value = observedLonOffset(clouds.rotation.y);
        // LOT 15: the real sky follows the Earth time state (GAST + precession), not a constant spin.
        sky?.update();
        updateSunUniforms(t);
        updateCloudOverlayCrossfade(t);
        updateRegionalSurface?.(camera); // LOT 41
    }

    return {
        startCloudOverlayCrossfade,
        cancelCloudOverlayCrossfade,
        update
    };
}
