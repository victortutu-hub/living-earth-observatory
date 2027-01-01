// Progress computed from a checklist (Lot 16): round(100 * done / total).
// A roadmap with criteria never carries a hand-written progress (validated in
// module-contract.js). LOT 22: Earth and Protein are computed from criteria too.
export function progressFromCriteria(criteria) {
  const total = criteria.length;
  return total ? Math.round((100 * criteria.filter((item) => item.done === true).length) / total) : 0;
}

// LOT 22: optional `evidence` per criterion (files + tests + deploy), kept in the registry only.
function roadmapFromCriteria({ stage, next, criteria }) {
  const frozen = Object.freeze(criteria.map((item) => Object.freeze({
    id: item.id, label: item.label, done: item.done === true,
    ...(item.evidence ? { evidence: item.evidence } : {}),
  })));
  return Object.freeze({ progress: progressFromCriteria(frozen), progressSource: 'criteria', stage, next, criteria: frozen });
}

const ROADMAP = Object.freeze({
  platform: Object.freeze({ progress: 72, stage: 'Foundation active', next: 'Shared contracts, lifecycle and reproducible diagnostics' }),
  // LOT 22: was a hand-written 100 ('Live observatory'); 8 of 12 criteria. LOT 23: 9 of 12 (runtime state).
  // LOT 29: 11 of 12 (mobile + measured performance from the docs/perf/ runs). LOT 46: 12 of 12 (surface detail).
  earth: roadmapFromCriteria({
    stage: 'Live: real relief & bathymetry, physical Sun direction (artistic fill declared), physical earthshine on the Moon, live event and geophysical layers, 365-day history, real sky, still/video export', // LOT 31
    next: 'Cleanup after Sprint 2.4 (non-blocking: atlas pre-allocation, export detail, coastline leftovers)', // LOT 46 (LOT 45: the surface-detail criterion, LOT 29: 'Surface detail at high zoom')
    criteria: [
      { id: 'real-relief', label: 'Real relief & bathymetry (ETOPO 2022 + GIBS surface)', done: true,
        evidence: 'src/earth/relief-linear.js, gibs-surface.js, gibs-tiles.js · tests relief-linear, surface-relief-atmosphere, gibs-tiles · LOT 4b on production 2026-11-13 (Gate 1)' },
      { id: 'solar-light', label: 'Physical Sun direction + night lights (artistic fill declared)', done: true, // LOT 31
        evidence: 'src/earth/solar-runtime.js, atmosphere-physics.js, gibs-night-lights.js · tests surface-relief-atmosphere, gibs-tiles (Black Marble), temporal-provenance · Gate 0 / Gate 2' },
      { id: 'event-layers', label: 'Live event layers (EONET, USGS, FIRMS, GDACS, GVP)', done: true,
        evidence: 'src/earth/eonet-*.js, usgs-earthquakes.js, firms-wildfires.js, gdacs-provider.refactored.js · tests feed-adapter, event-utils, usgs-earthquakes, usgs-single-path, firms-*, gvp-volcanoes, data-time-status' },
      { id: 'geophysical-layers', label: 'Aurora, ISS, wind, ocean currents', done: true,
        evidence: 'src/earth/noaa-aurora-layer.js, iss-system.js, wind-*.js, ocean-current*.js · tests field-day-client, field-day-proxy, lot5-timeline, source-provenance · Gate 2 (wind 59.9 FPS on GTX 1650)' },
      { id: 'historical-time', label: 'Time-scrub 365 days (EONET, USGS, FIRMS, snow, ERA5, SMOC)', done: true,
        evidence: 'src/earth/time-scrub-panel.js, earth-time-state.js, field-day-history.js · tests lot5-timeline, firms-day-client, field-day-client, himalaya-lot17 · LOT 5/9/11 on production 2026-11-14, LOT 17 deploy-himalaya-11' },
      { id: 'real-sky', label: 'Real night sky (Lot 15)', done: true,
        evidence: 'src/earth/real-sky.js · tests sky-lot15 (+ golden fixture) · deploy-himalaya-10' },
      { id: 'provenance', label: 'Per-source + temporal provenance', done: true,
        evidence: 'src/earth/temporal-provenance.js, src/config/source-registry.js · tests source-provenance, temporal-provenance, data-time-status' },
      { id: 'export', label: 'Still, video & 9:16 export', done: true,
        evidence: 'src/earth/export-system.js, reel-*.js, vertical-director.js · reel 2026-11-15 with SHA-256 (Gate 2) + test h264-conversion + test earth-export-lot22; PNG/MediaRecorder without an automated test' },
      { id: 'runtime-state', label: "Runtime state from Earth's own signals", done: true, // LOT 23
        evidence: 'src/earth/earth-runtime-state.js, living-earth-module.js, src/core/observatory/child-runtime-mirror.js, src/core/observatory-runtime-store.js · tests earth-lot23, himalaya-lot21, observatory-runtime-badge · checked in the browser (Atlas mount, surface blocked, Return)' },
      { id: 'mobile', label: 'Mobile layout checked on a real phone', done: true, // LOT 29: checked by the contract (isMobileLayoutRun)
        evidence: 'docs/perf/2026-11-19-earth-mobile-adreno740-edge157.json (SHA-256 in OBSERVATORY_MEASURED) · Adreno 740, Edge 157 Android, 360×615, mobile layout, 5 of 5 layout checks pass · src/earth/perf/earth-layout-checks.js · tests earth-lot29, earth-lot28' },
      { id: 'measured-performance', label: 'Measured performance (real GTX 1650, real phone)', done: true, // LOT 29: checked by the contract
        evidence: 'docs/perf/2026-11-19-earth-desktop-gtx1650-edge157.json + 2026-11-19-earth-mobile-adreno740-edge157.json (SHA-256 in OBSERVATORY_MEASURED; lumi-earth-perf/1, scenarios A-D valid, not headless) · tests earth-lot29, earth-lot28' },
      // LOT 45: reworded. LOT 46: ticked - the interpretive material response is off by default, optional and declared;
      // the offline regional status says what is on screen.
      { id: 'surface-detail', label: 'Observed detail down to the minimum camera distance (3.1): regional Blue Marble imagery (GIBS z4–z6) and DEM relief (Terrarium z5–z7, on land), Natural Earth 10m coastline; no interpretive fill', done: true,
        evidence: 'src/earth/gibs-regional-surface.js, terrarium-relief.js, coast-mask.js, surface-material-lod.js (interpretive material off by default, optional, declared) · tests earth-lot41-regional, earth-lot42-terrain, earth-lot43-coast-mask, earth-lot43-coast-field, earth-lot46 · LOT 45 / 46 captures: Aegean and Himalaya at 4.5 and 3.1, desktop and emulated mobile, regional + Terrarium active, LIVE; offline: secondary reasons, "local fallback texture shown"' },
    ],
  }),
  // LOT 22: was a hand-written 55; now 7 of 12 criteria (1-6 ticked after tests/protein-lot22.test.js). LOT 49: 8 of 12 (runtime-state). LOT 51: 9 of 12 (pae). LOT 53: 10 of 12 (experimental-context).
  // LOT 56: 12 of 12 (mobile + measured performance from the docs/perf/ runs).
  protein: roadmapFromCriteria({
    stage: 'Live v0.1: AlphaFold structure, pLDDT confidence, UniProt features, 4 curated proteins',
    // LOT 56: every criterion met; next = the cleanup (as Earth, LOT 46). Kabsch (roadmap note of LOT 53): superpose the
    // experimental structure shown on the model (its chain from the PDBe coordinate server, Kabsch on the observed
    // C-alpha with pLDDT >= 70, RMSD and the aligned region declared, on-demand mode). Bar contrast: the desktop bar of
    // the 2026-12-02 run has a worst-case ratio of 2.33 ("Return to Atlas"); the 4.5 rule (LOT 54) covers the phone bar only.
    next: 'Cleanup (non-blocking: superpose the experimental structure on the model (Kabsch), desktop bar contrast (min 2.33, worst case))',
    criteria: [
      { id: 'alphafold-structure', label: 'AlphaFold structure via the shared broker', done: true,
        evidence: 'src/protein/protein-data.js (data-broker), protein-geometry.js parseAlphaFoldPdb · test protein-lot22 (fixture protein-synthetic.pdb) · live on production' },
      { id: 'plddt-confidence', label: 'pLDDT colouring, bands, "not experimental evidence"', done: true,
        evidence: 'src/protein/protein-geometry.js (PLDDT_BANDS, plddtBand, summarizeConfidence), protein-scene.js · test protein-lot22' },
      { id: 'uniprot-features', label: 'UniProt features × confidence (coverage, mean pLDDT, focus)', done: true,
        evidence: 'src/protein/protein-analysis.js crossReferenceFeatures, protein-app.js · test protein-lot22' },
      { id: 'curated-models', label: '4 curated proteins with a story', done: true,
        evidence: 'src/protein/protein-app.js PROTEIN_MODELS, living-protein.html picker · test protein-lot22' },
      { id: 'explicit-fallback', label: 'Labelled fallback trace', done: true,
        evidence: 'src/protein/protein-app.js fallback texts, source-registry INITIAL_SOURCE_STATUS · tests protein-lot22, observatory-runtime-badge' },
      { id: 'provenance', label: 'Source entries + provenance line', done: true,
        evidence: 'src/config/source-registry.js (alpha, uniprot), #proteinProvenance · test protein-lot22' },
      { id: 'lifecycle', label: 'Atlas mount / unmount, abort', done: true,
        evidence: 'src/protein/living-protein-atlas-module.js · tests atlas-module-lifecycle, observatory-deep-link' },
      { id: 'experimental-context', label: 'Experimental context beside prediction confidence', done: true, // LOT 53
        evidence: 'src/protein/protein-experimental.js, protein-experimental-view.js, protein-app.js (observed residues from PDBe unipdb, best structure without variants, pLDDT x observation, on-demand observed mode exclusive with the PAE modes), protein-data.js fetchPdbeUnipdb / fetchPdbeEntrySummary, source-registry pdbe, external-origins www.ebi.ac.uk · test protein-lot53 · checked in the browser on the 4 proteins, desktop + m360 + m390 (card order, observed mode, PDBe missing)' },
      { id: 'pae', label: 'Predicted aligned error (PAE)', done: true, // LOT 51
        evidence: 'src/protein/protein-pae.js, protein-pae-view.js, protein-app.js (map, annotation means, PAE relative mode on demand), protein-data.js fetchPaeFile, source-registry alphaPae · test protein-lot51 · checked in the browser on the 4 proteins, desktop + m360 + m390 (region, relative mode, drawer scrolled, PAE missing / not matching)' },
      { id: 'runtime-state', label: 'Runtime state from own signals', done: true, // LOT 49
        evidence: 'src/protein/protein-runtime-state.js, protein-app.js, living-protein-module.js, living-protein-atlas-module.js (child-runtime-mirror.js) · test protein-lot49 (every transition and secondary reason, the Atlas mirror) · checked in the browser, page and Atlas, desktop and m390: network, cache, expired cache, API down, UniProt down, no model, loading (page = child record = Atlas record = badge)' },
      { id: 'mobile', label: 'Mobile layout checked on a real phone', done: true, // LOT 56: checked by the contract (isMobileLayoutRun)
        evidence: 'docs/perf/2026-12-02-protein-mobile-adreno740-edgea158-lot55.json (SHA-256 in OBSERVATORY_MEASURED) · Adreno 740, Edge 158 Android, 360×615, mobile layout, 32 of 32 layout checks pass in 4 drawer states · src/protein/protein-layout-checks.js · tests protein-lot56, protein-lot55' },
      { id: 'measured-performance', label: 'Measured performance', done: true, // LOT 56: checked by the contract
        evidence: 'docs/perf/2026-12-02-protein-desktop-gtx1650-edge158-lot55.json + 2026-12-02-protein-mobile-adreno740-edgea158-lot55.json (SHA-256 in OBSERVATORY_MEASURED; lumi-protein-perf/1, scenarios A-F valid, not headless, Edge 158, production deploy-himalaya-39) · tests protein-lot56, protein-lot55' },
    ],
  }),
  phase: Object.freeze({ progress: 0, stage: 'Research frame declared', next: 'Bridge perceptual studies to real material records' }),
  // LOT 52: no code in src/ and no progress yet: research, not development (rule: tests/lot52-statuses.test.js).
  // LOT 85 (SUN-01): development - page, module, Atlas adapter and disc geometry in src/sun/; progress from the phases
  // of the SUN-00 audit (docs/living-sun-sun00-audit.md). LOT 87 (SUN-03): the observational disc (SDO through the proxy).
  sun: roadmapFromCriteria({
    stage: 'Development: SDO observational disc (six instruments, observation time per image, grid from the image header) over the disc geometry, with the NOAA active regions and a NOAA SWPC space-weather panel',
    next: 'The Living Sun entry (roadmap decision A)',
    criteria: [
      { id: 'page-lifecycle', label: 'Page, module and Atlas adapter (module host, LOT 50 lifecycle, runtime mirror)', done: true,
        evidence: 'living-sun.html, src/sun/living-sun-module.js, living-sun-atlas-module.js, sun-app.js, sun-runtime-state.js · test sun-lot85' },
      { id: 'disc-geometry', label: 'Disc geometry seen from the Earth (P, B0, Carrington L0, apparent radius)', done: true,
        evidence: 'src/sun/solar-disc-geometry.js · test sun-lot85 (SDO header values of LOT 84: |dL0| <= 0.013 deg, |dB0| <= 0.010 deg; Meeus ch. 29)' },
      { id: 'sdo-imagery', label: 'SDO imagery with the exact observation time per image (SUN-02/03)', done: true,
        evidence: 'nasa-proxy-server.js /helioviewer (LOT 86), src/sun/helioviewer-client.js, sun-imagery-geometry.js, sun-app.js · tests helioviewer-proxy, sun-lot87' },
      { id: 'instrument-switch', label: 'Instrument switch on the same region (AIA 171/193/304/131, HMI continuum, magnetogram)', done: true,
        evidence: 'src/sun/sun-app.js (view centre and zoom kept across instruments) · test sun-lot87 · LOT 87 captures' },
      { id: 'space-weather', label: 'Space weather from NOAA SWPC (solar wind, IMF Bz, Kp, X-ray)', done: true,
        evidence: 'src/sun/swpc-client.js, space-weather.js, space-weather-panel.js · test sun-lot90 · LOT 90 captures' },
      { id: 'active-regions', label: 'NOAA active regions on the disc', done: true,
        evidence: 'src/sun/active-regions.js, active-regions-panel.js · test sun-lot95 · LOT 95 check on HMI continuum and magnetogram (12 and 8 Dec 2026)' },
      { id: 'far-side', label: 'Synoptic (Carrington) map for the far side', done: false },
      { id: 'pfss', label: 'Coronal field model (PFSS), declared as a model', done: false },
      { id: 'earth-coupling', label: 'Earth coupling (Kp and aurora on Living Earth)', done: false },
      { id: 'mobile', label: 'Mobile layout checked on a real phone', done: false },
      { id: 'measured-performance', label: 'Measured performance', done: false },
    ],
  }),
  materials: Object.freeze({ progress: 0, stage: 'Research scoped', next: 'Crystal viewer with a first traceable dataset' }),
  dynamics: Object.freeze({ progress: 0, stage: 'Research scoped', next: 'Model registry and phase-space renderer' }),
  ocean: Object.freeze({ progress: 0, stage: 'Research mapped', next: 'Static current field and one documented story' }),
  cell: Object.freeze({ progress: 0, stage: 'Research mapped', next: 'Cell frame and Living Protein bridge' }),
  brain: Object.freeze({ progress: 0, stage: 'Research mapped', next: 'Atlas and neuron-scale MVP' }),
  // COS-V2-24: the page is public; in development until it was tried on a real phone and measured as the other observatories are.
  cosmos: roadmapFromCriteria({
    stage: 'Development: the stars within 300 pc from Gaia DR4, the dust between them, each value with its source',
    next: 'A check on a real phone, then the measured runs',
    criteria: [
      { id: 'traceable-stars', label: 'Stars at their measured places, each value with its source and error', done: true,
        evidence: 'src/cosmos-v2/app/star-source.js, star-panel.js, data-files.js · tests cos-v2-13-panel, cos-v2-15-loading' },
      { id: 'dust', label: 'Dimming and reddening by the dust between the camera and each star (WebGPU; the line of the Sun on WebGL2, said on the page)', done: true,
        evidence: 'src/cosmos-v2/engine/dust-gpu.js, dust-grid.js · docs/cosmos-dust-validation.md' },
      { id: 'light-time', label: 'Light as time and the sky from Earth', done: true,
        evidence: 'src/cosmos-v2/app/light-mode.js, src/cosmos-v2/engine/sky-maps.js · tests cos-v2-19-sky, cos-v2-20-light-time' },
      { id: 'entrance', label: 'Entrance from the first page and the way back', done: true,
        evidence: 'src/cosmos-v2/entry/ · tests cos-v2-22-entry, cos-v2-23-clearer' },
      { id: 'mobile', label: 'Mobile layout checked on a real phone', done: false },
      { id: 'measured-performance', label: 'Measured performance', done: false },
    ],
  }),
  network: Object.freeze({ progress: 0, stage: 'Planned', next: 'Static topology and curated measurement story' }),
  // Unfrozen 2026-11-15 (Gate 2 closed). Lot 1: peak list, Earth markers, enter/return, scene without terrain.
  // Lot 16: stage and next threshold up to date (production: deploy-himalaya-9); progress computed from the criteria below.
  himalaya: roadmapFromCriteria({
    stage: 'Live: terrain, Sentinel-2, Sun & Moon, real sky, summit weather, Himalayan Database history, optional routes & camps and RGI 7.0 glacier outlines; measured on GTX 1650 and a real phone', // LOT 21 (+ LOT 26 glaciers)
    next: 'All criteria met — next: glacier change (Hugonnet 2021, licence to confirm)', // LOT 26
    criteria: [
      { id: 'real-terrain', label: 'Real terrain (GLO-30 + Terrarium)', done: true },
      { id: 'observed-image', label: 'Observed image (Sentinel-2 L2A)', done: true },
      { id: 'sun-moon', label: 'Real Sun & Moon', done: true },
      { id: 'summit-weather', label: 'Summit weather (model)', done: true },
      { id: 'summit-history', label: 'Summit history (Himalayan Database, approved aggregates)', done: true },
      { id: 'provenance', label: 'Per-field provenance + source panel', done: true },
      { id: 'routes-camps', label: 'Optional routes & camps', done: true },
      { id: 'time-mobile', label: 'Time from Earth + mobile bottom sheet', done: true },
      { id: 'finishing-lot', label: 'Finishing lot (Lhotse route, camp labels hidden by terrain, checked camp elevations)', done: true }, // LOT 17
      { id: 'night-sky', label: 'Real night sky (Lot 15b)', done: true }, // LOT 15b
      { id: 'measured-performance', label: 'Measured performance (real GTX 1650, real mobile)', done: true }, // LOT 20: docs/perf/, checked by the contract
      { id: 'glacier-outlines', label: 'Glacier outlines (RGI 7.0, dated)', done: true, // LOT 26
        evidence: 'tools/build-himalaya-glaciers.mjs, src/himalaya/glaciers-model.js, src/config/himalaya-glaciers.js, assets/himalaya/glaciers-<hash>.bin · test himalaya-lot26 · checked in the browser (Everest, K2, Broad Peak, Nepal peak)' },
    ],
  }),
});

// `parent` (optional): id of an existing top-level observatory this one belongs
// to. Children are entered from their parent, never from the gateway hero; the
// registry contract allows one level only (see validateObservatoryRegistry).
function futureObservatory({ id, title, subtitle, family, scale, scaleAxis = 'physical', conceptualScale = null, status, accent, secondaryAccent, description, features, representations, provenanceTag, roadmap, parent = null, route = null, canonicalRoute = null, sources = [], portalTransition = null }) {
  return Object.freeze({
    ...(parent ? { parent } : {}),
    ...(canonicalRoute ? { canonicalRoute } : {}), // HIM-FIX-01: the public address; `route` stays the page the Atlas frames
    ...(portalTransition ? { portalTransition: Object.freeze({ ...portalTransition }) } : {}), // LOT 89
    id,
    title,
    subtitle,
    family,
    scale,
    scaleAxis,
    conceptualScale,
    status,
    route,
    featured: false,
    accent,
    secondaryAccent,
    provenanceTag,
    description,
    features: Object.freeze(features),
    representations: Object.freeze(representations),
    sources: Object.freeze([...sources]),
    roadmap,
  });
}

export const OBSERVATORY_REGISTRY = Object.freeze([
  Object.freeze({
    id: 'living-earth',
    title: 'Living Earth',
    subtitle: 'Observatory',
    portalDescription: 'Multi-source Earth signals + cinematic real-data observatory',
    family: 'planetary',
    scale: 'planetary',
    scaleAxis: 'physical',
    conceptualScale: null,
    status: 'live',
    route: './earth-eonet-relief.html',
    featured: true,
    accent: '34,211,238',
    secondaryAccent: '99,102,241',
    provenanceTag: 'earth',
    description: 'A cinematic real-time Earth built from relief and bathymetry textures, the real Sun direction with a declared artistic fill, and live natural-event signals.',
    features: Object.freeze([
      'NASA EONET events', 'USGS earthquakes', 'NASA FIRMS wildfires', 'GDACS alerts',
      'NOAA aurora', 'Moon & physical earthshine', 'ISS tracking',
    ]),
    representations: Object.freeze(['observed', 'reconstructed', 'physical-model', 'interpretive', 'fallback']),
    sources: Object.freeze([
      'eonet', 'gibs', 'usgs', 'firms', 'gdacs', 'ovation', 'etopo', 'astronomy', 'celestrak',
      'openMeteo', 'openMeteoMarine', 'openMeteoEra5', 'openMeteoMarineArchive', 'gvp', 'airglow', 'zodiacal', 'noctilucent', 'realSky',
      'himalayaPeaks', 'moonTextures', 'earthNightLightsLocal', 'earthCloudsStatic', // LOT 30
      'naturalEarthLand', // LOT 43
      'interpretiveMaterial', // LOT 46
      'terrariumTiles', // LOT 42
      'gibsViirs', // LOT 78
    ]),
    roadmap: ROADMAP.earth,
    gateway: Object.freeze({
      enabled: true,
      order: 0,
      adapter: 'gibs-eonet-texture',
      material: 'planetary-sphere',
      prefetch: Object.freeze({ policy: 'primary-idle', idleTimeout: 1800, focus: true }),
      signature: Object.freeze({
        primary: Object.freeze([42, 198, 234]), secondary: Object.freeze([99, 102, 241]),
        cssPrimary: '42,198,234', cssSecondary: '99,102,241', motion: Object.freeze([1.45, 0.0, 1.0, 0.32]),
      }),
      resources: Object.freeze({
        primary: Object.freeze({ key: 'nasa-gibs-bmng-wmts', ttl: 24 * 60 * 60 * 1000, staleTtl: 30 * 24 * 60 * 60 * 1000, timeout: 15000, retries: 1 }),
        overlay: Object.freeze({ key: 'nasa-eonet-open-events-v3', ttl: 60 * 1000, staleTtl: 24 * 60 * 60 * 1000, timeout: 14000, retries: 2 }),
      }),
      adapterOptions: Object.freeze({ textureSource: 'earthTexture', eventSource: 'eonet', statusKey: 'gibs' }),
    }),
  }),
  // LOT 21: right after Living Earth (its parent), now that it is live.
  futureObservatory({
    id: 'living-himalaya', title: 'Living Himalaya', subtitle: 'Observatory', family: 'planetary', scale: 'regional', status: 'live', // LOT 21 (was development)
    parent: 'living-earth', // entered from the Earth globe, not from the hero
    portalTransition: { tone: 'snow' }, // LOT 90: from its Atlas card, the portal transition in snow light
    canonicalRoute: './#living-himalaya', // HIM-FIX-01: one public route, /#living-himalaya[/<summit>]
    route: './living-himalaya.html', sources: ['himalayaPeaks', 'himalayaTerrainGlo30', 'terrariumTiles', 'astronomy', 'openMeteoPressureLevels', 'sentinel2L2a', 'himalayanDatabase', 'himalayaRoutes', 'himalayaCamps', 'himalayaGlaciers', 'himalayaSkyNight', 'himalayaSkyTwilight', 'himalayaSkyTransition', 'himalayaSkyDay'],
    accent: '103,232,249', secondaryAccent: '99,102,241', provenanceTag: 'himalaya', roadmap: ROADMAP.himalaya,
    description: 'A regional observatory entered from a summit marker on the Earth globe: the 14 eight-thousanders and 6 selected Nepal peaks from a cited reference list on real terrain (Copernicus GLO-30 around each summit, Terrarium overview), lit by the real Sun (plus a dim sky fill) under the real sky (night observed, day interpretive), with the latest clear Sentinel-2 scene, model weather at summit height and per-peak history from The Himalayan Database © (reported; the 14 only).',
    features: ['Terrain from elevation tiles', 'Latest Sentinel-2 scene', 'Pressure-level weather at summit altitude', 'Summit history (reported)', 'Opt-in expedition tracks'],
    representations: ['observed', 'reconstructed', 'prediction', 'reported', 'interpretive', 'fallback'],
  }),
  Object.freeze({
    id: 'living-protein',
    title: 'Living Protein',
    subtitle: 'Observatory',
    portalDescription: 'AlphaFold structure + confidence-driven trace',
    family: 'life',
    scale: 'molecular',
    scaleAxis: 'physical',
    conceptualScale: null,
    status: 'live',
    route: './living-protein.html',
    featured: true,
    accent: '139,92,246',
    secondaryAccent: '236,72,153',
    portalTransition: Object.freeze({ tone: 'violet' }), // LOT 92a: the portal transition in violet light, from the hero and from its Atlas card
    provenanceTag: 'protein',
    description: 'A molecular observatory built from AlphaFold model predictions and UniProt annotations, with model confidence explicitly separated from experimental evidence.',
    features: Object.freeze(['AlphaFold model structures', 'pLDDT confidence trace', 'UniProt feature coverage', 'Explicit fallback']),
    representations: Object.freeze(['prediction', 'physical-model', 'interpretive', 'fallback']),
    sources: Object.freeze(['alpha', 'alphaPae', 'pdbe', 'uniprot']), // LOT 51: alphaPae; LOT 53: pdbe
    roadmap: ROADMAP.protein,
    gateway: Object.freeze({
      enabled: true,
      order: 1,
      adapter: 'alphafold-texture',
      material: 'molecular-trace',
      prefetch: Object.freeze({ policy: 'section-proximity', targetId: 'observatories', rootMargin: '700px 0px', fallbackDelay: 9000, idleTimeout: 10000 }),
      signature: Object.freeze({
        primary: Object.freeze([202, 124, 240]), secondary: Object.freeze([236, 72, 153]),
        cssPrimary: '202,124,240', cssSecondary: '236,72,153', motion: Object.freeze([1.45, 1.0, 1.0, 0.40]),
      }),
      resources: Object.freeze({
        metadata: Object.freeze({ key: 'alphafold-p04637-metadata', ttl: 7 * 24 * 60 * 60 * 1000, staleTtl: 30 * 24 * 60 * 60 * 1000, timeout: 14000, retries: 2 }),
        structure: Object.freeze({ key: 'alphafold-p04637-structure', ttl: 7 * 24 * 60 * 60 * 1000, staleTtl: 30 * 24 * 60 * 60 * 1000, timeout: 16000, retries: 2 }),
      }),
      adapterOptions: Object.freeze({ predictionSource: 'alphaFoldPrediction', statusKey: 'alpha' }),
    }),
  }),
  futureObservatory({
    id: 'perceptual-phase', title: 'Perceptual Phase', subtitle: 'Lab', family: 'matter-fields', scale: 'quantum', status: 'research', // LOT 52 (was development)
    accent: '251,191,36', secondaryAccent: '232,121,249', provenanceTag: 'phase', roadmap: ROADMAP.phase,
    description: 'A bridge between perceptual studies, fields and material behavior. It remains a research lab until a traceable material record controls the scene.',
    features: ['Perceptual field studies', 'Material bridge', 'Declared research state'], representations: ['physical-model', 'interpretive', 'fallback'],
  }),
  futureObservatory({
    id: 'living-sun', title: 'Living Sun', subtitle: 'Observatory', family: 'cosmic', scale: 'stellar', status: 'development', // LOT 85 (LOT 52: research)
    route: './living-sun.html', sources: ['helioviewerSdo', 'helioviewerLasco', 'astronomy', 'swpcObserved', 'swpcForecast', 'swpcRegions'], // LOT 85: geometry; LOT 87: SDO imagery through the proxy; LOT 90: NOAA SWPC; LOT 95: NOAA active regions; LOT 98: SOHO/LASCO C2 (opt-in)
    accent: '251,191,36', secondaryAccent: '249,115,22', provenanceTag: 'sun', roadmap: ROADMAP.sun,
    portalTransition: { tone: 'solar' }, // LOT 89: the portal transition of the hero, in warm light (src/gateway/portal-transition.js)
    description: 'A solar observatory in development: the Sun observed by SDO in six instruments, each image with its own observation time and its heliographic grid from the image header, over the computed geometry of the disc, with the NOAA active regions turned to the time of each image and space weather from NOAA SWPC (scales, GOES X-rays and flares, solar wind at L1, Kp observed and forecast); next, the coupling to the planetary scene below.',
    features: ['SDO imagery (AIA, HMI)', 'Grid from the image header', 'Disc geometry (P, B0, L0)', 'Active regions (NOAA)', 'Space weather (NOAA SWPC)', 'Earth coupling (planned)'], representations: ['observed', 'physical-model', 'prediction', 'reported'],
  }),
  futureObservatory({
    id: 'quantum-materials', title: 'Quantum Materials', subtitle: 'Observatory', family: 'matter-fields', scale: 'atomic', status: 'research', // LOT 52 (was development)
    accent: '251,191,36', secondaryAccent: '232,121,249', provenanceTag: 'materials', roadmap: ROADMAP.materials,
    description: 'A material observatory for traceable crystal structure, fields and phase behavior, growing from the Perceptual Phase Lab.',
    features: ['Crystal structure', 'Material phase viewer', 'Traceable records'], representations: ['observed', 'physical-model', 'interpretive', 'fallback'],
  }),
  futureObservatory({
    id: 'dynamical-systems', title: 'Dynamical Systems', subtitle: 'Observatory', family: 'mathematical', scale: 'abstract', scaleAxis: 'conceptual', conceptualScale: 'state-space', status: 'research', // LOT 52 (was development)
    accent: '232,121,249', secondaryAccent: '99,102,241', provenanceTag: 'dynamics', roadmap: ROADMAP.dynamics,
    description: 'A model-led observatory for attractors, bifurcations and emergent behavior, clearly separated from observed data.',
    features: ['Model registry', 'Phase-space rendering', 'Declared simulation boundary'], representations: ['physical-model', 'simulation', 'interpretive'],
  }),
  futureObservatory({
    id: 'living-ocean', title: 'Living Ocean', subtitle: 'Observatory', family: 'planetary', scale: 'planetary', status: 'research',
    accent: '34,211,238', secondaryAccent: '14,165,233', provenanceTag: 'ocean', roadmap: ROADMAP.ocean,
    description: 'A separate ocean observatory for currents, temperature and biogeochemistry, rather than one more decorative Earth layer.',
    features: ['Current fields', 'Temperature stories', 'Biogeochemical context'], representations: ['observed', 'reconstructed', 'physical-model', 'fallback'],
  }),
  futureObservatory({
    id: 'living-cell', title: 'Living Cell', subtitle: 'Observatory', family: 'life', scale: 'cellular', status: 'research',
    accent: '139,92,246', secondaryAccent: '34,211,238', provenanceTag: 'cell', roadmap: ROADMAP.cell,
    description: 'The next biological scale after Living Protein: cell structure and processes with an explicit protein-to-cell bridge.',
    features: ['Cell frame', 'Protein bridge', 'Scale-aware provenance'], representations: ['observed', 'prediction', 'physical-model', 'interpretive', 'fallback'],
  }),
  futureObservatory({
    id: 'living-brain', title: 'Living Brain', subtitle: 'Observatory', family: 'life', scale: 'organism', status: 'research',
    accent: '236,72,153', secondaryAccent: '139,92,246', provenanceTag: 'brain', roadmap: ROADMAP.brain,
    description: 'A future neural atlas with strict separation between anatomy, connectivity evidence and interpretive composition.',
    features: ['Neural atlas', 'Connectivity evidence', 'Neuron-scale MVP'], representations: ['observed', 'reconstructed', 'interpretive', 'fallback'],
  }),
  futureObservatory({
    id: 'living-cosmos', title: 'Living Cosmos', subtitle: 'Observatory', family: 'cosmic', scale: 'galactic', status: 'development', // COS-V2-24 (was research)
    route: './living-cosmos-v2.html', // on the site: ./living-cosmos.html (tools/cosmos-v2/launch-files.mjs)
    accent: '99,102,241', secondaryAccent: '34,211,238', provenanceTag: 'cosmos', roadmap: ROADMAP.cosmos,
    description: 'The Sun among its neighbours: 6.2 million stars within 300 parsecs (978 light-years) at the places Gaia DR4 measured, dimmed by a reconstructed map of the dust, with the year their light left. Distances beyond the reach of a good parallax are not shown; flights and the staged light are said to be so.',
    features: ['Stars of Gaia DR4 and Hipparcos', 'Dust map in 3D', 'Light as time', 'The sky from Earth', 'Constellations in depth', 'Hertzsprung-Russell diagram'], representations: ['observed', 'reconstructed', 'physical-model', 'interpretive', 'reported'],
    sources: ['cosmosGaiaDr4', 'cosmosHipparcos', 'cosmosDust', 'cosmosExoplanets'],
  }),
  futureObservatory({
    id: 'network-pulse', title: 'Network Pulse', subtitle: 'Observatory', family: 'computational', scale: 'global-network', scaleAxis: 'network', conceptualScale: 'autonomous-systems', status: 'planned',
    accent: '103,232,249', secondaryAccent: '99,102,241', provenanceTag: 'network', roadmap: ROADMAP.network,
    description: 'A future public-measurement view of network topology and latency, with no private traffic and no invented real-time claims.',
    features: ['Public measurements only', 'Topology', 'Latency stories'], representations: ['observed', 'reconstructed', 'interpretive', 'fallback'],
  }),
]);
