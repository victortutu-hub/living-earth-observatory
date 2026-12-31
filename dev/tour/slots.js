// LOT 59: the director's observatory slots, on the platform module host (src/core/observatory/module-host.js) and the
// existing Atlas adapters (the same iframes as the Atlas, with ?tour=1 in their route). One slot = one mounted module
// in its own layer of the stage; it speaks lumi:tour/* through dev/tour/tour-client.js.
import { platformRegistry } from '../../src/core/platform-registry.js';
import { createObservatoryModuleHost } from '../../src/core/observatory/module-host.js';
import { createLivingEarthAtlasModule } from '../../src/earth/living-earth-atlas-module.js';
import { createLivingHimalayaAtlasModule } from '../../src/himalaya/living-himalaya-atlas-module.js';
import { createLivingProteinAtlasModule } from '../../src/protein/living-protein-atlas-module.js';
import { createIsolatedTourModule } from './isolated-module.js';
import { devPeerOrigin, ISOLATION, isolationFor } from './tour-origins.js';
import { createTourClient } from './tour-client.js';

/** Routes relative to dev/tour/. Earth adds ?debug (its existing debug hook exposes the EONET events to the adapter). */
/** `warm` (LOT 71): the pre-flight - Living Himalaya downloads the 10 m bands of everest-observed. `simulatedAt` (LOT 67, development): the scene time of the Moon and of Living Earth.
 *  `surface` (LOT 78, the one approved exception to the freeze): 'viirs' - Living Earth shows yesterday's VIIRS day (?surface=viirs). */
export function tourRoutes({ pinnedEonet = null, eonetReceivedAt = null, simulatedAt = null, warm = false, surface = null } = {}) {
  const earth = new URLSearchParams({ tour: '1', debug: '1' });
  if (pinnedEonet) earth.set('tourEonet', pinnedEonet);
  if (pinnedEonet && eonetReceivedAt) earth.set('tourEonetAt', eonetReceivedAt); // TOUR-FIX-02: the pre-flight's answer, reused when NASA is slow
  if (surface === 'viirs') earth.set('surface', 'viirs');
  const at = simulatedAt ? `${simulatedAt.toISOString().slice(0, 19)}Z` : null;
  if (at) earth.set('tourAt', at);
  return Object.freeze({
    'living-earth': `../../earth-eonet-relief.html?${earth}`,
    'living-himalaya': `../../living-himalaya.html?tour=1${warm ? '&tourWarm=1' : ''}`,
    'living-protein': '../../living-protein.html?tour=1',
    moon: `./moon.html?tour=1${at ? `&at=${at}` : ''}`, // LOT 67: not a platform observatory
  });
}

export const MATCH_WAIT_OPACITY = 0.004;
// LOT 69: a covered page (about one frame and one timer per second in Edge) gets this long to give its memory back in steps.
export const GRADUAL_RELEASE_MS = 4000;
export const RELEASE_CUE_SEC = 1000; // a cue far past the end of the flight: nothing of this view is shown any more
const LISTEN_TIMEOUT_MS = 30000;

export function createSlotFactory({ stage, pinnedEonet = null, eonetReceivedAt = null, isolate = 'off', simulatedAt = null, warm = false, surface = null, doc = document, win = window }) {
  const routes = tourRoutes({ pinnedEonet, eonetReceivedAt, simulatedAt, warm, surface });
  const isolated = ISOLATION[isolationFor(isolate, win.location.origin)];
  const peer = devPeerOrigin(win.location.origin);
  const originOf = (module) => (isolated.includes(module) ? peer : win.location.origin);
  const peerUrl = (module) => { const u = new URL(routes[module], win.location.href); return `${peer}${u.pathname}${u.search}`; };
  const adapterFor = (module, atlas) => (isolated.includes(module) ? createIsolatedTourModule({ id: module, url: peerUrl(module), doc }) : atlas({ route: routes[module] }));
  const host = createObservatoryModuleHost({
    registry: platformRegistry,
    adapters: [
      adapterFor('living-earth', createLivingEarthAtlasModule),
      adapterFor('living-himalaya', createLivingHimalayaAtlasModule),
      adapterFor('living-protein', createLivingProteinAtlasModule),
    ],
  });
  // LOT 67: the Moon is not in the platform registry: mounted directly, by the same module as the isolated slots.
  const moon = createIsolatedTourModule({ id: 'moon', url: isolated.includes('moon') ? peerUrl('moon') : new URL(routes.moon, win.location.href).href, doc });
  let mounted = 0;
  const live = new Set(); // TOUR-FIX-01
  let maxMounted = 0;

  function create(module, beat = null) {
    const el = doc.createElement('div');
    el.className = 'tour-slot';
    el.dataset.module = module;
    // LOT 65: Edge gives a frame of another process about 1 frame per second while it is not drawn (opacity 0). Waiting
    // hidden, it stays drawn: 2 x 2 px of the corner at 1 %.
    // LOT 68: a slot waiting for a match crossfade is drawn whole, at 0.4 % (at most one level of 255): clipped or at 0, the
    // browser rasters its page at the first visible frame, and that flush held the GPU process for 90-330 ms.
    const away = isolated.includes(module);
    const floor = away ? 0.01 : beat?.match ? MATCH_WAIT_OPACITY : 0;
    el.style.opacity = String(floor);
    if (away) el.style.clipPath = 'inset(0 0 calc(100% - 2px) calc(100% - 2px))';
    stage.append(el);
    let client = null;
    let stopMoon = null;
    let gone = false;
    let hideTimer = 0;
    mounted += 1;
    maxMounted = Math.max(maxMounted, mounted);
    const park = (on) => { if (!away) el.style.display = on ? 'none' : ''; };
    const slot = Object.freeze({
      module,
      el,
      park, // LOT 71: a page of this process started long before its cut draws nothing until shortly before it
      inPage: !away, // LOT 73: runs in this page's process (its teardown is paid on this page's main thread)
      async start() {
        if (module === 'moon') stopMoon = await moon.start(null, { mount: el });
        else await host.start(module, { mount: el });
        const frame = el.querySelector('iframe');
        if (!frame) throw new Error(`${module}: no iframe mounted`);
        frame.tabIndex = -1;
        client = createTourClient({ frame, observatory: module, origin: originOf(module), ackTimeoutMs: 1500 });
        const t0 = performance.now();
        for (;;) { // the tour listener arrives one dynamic import after the module is running
          try { await client.frameState(); return; } catch (error) {
            if (gone) throw new Error(`${module}: slot destroyed while starting`);
            if (performance.now() - t0 > LISTEN_TIMEOUT_MS) throw new Error(`${module}: tour listener not answering within ${LISTEN_TIMEOUT_MS / 1000} s (${error.message})`);
          }
        }
      },
      async goTo(preset, chrome = null) {
        const { ack, ready } = await client.goTo(preset, chrome);
        if (!ack.ok) return { ok: false, error: ack.error, frame: null };
        return { ok: ready.ok, error: ready.error || null, frame: ready.frame };
      },
      frameState: async () => (await client.frameState()).frame,
      cue: (t) => client?.cue(t),
      pause: () => client?.pause(),
      resume: () => client?.resume(),
      setVisible(opacity, seconds) {
        el.style.transition = seconds > 0 ? `opacity ${seconds}s linear` : 'none';
        if (away && opacity > 0) el.style.clipPath = '';
        el.style.opacity = String(Math.max(floor, opacity));
        win.clearTimeout(hideTimer);
        if (opacity > 0) el.style.display = '';
        // LOT 71: faded out, a page of this process does not draw any more (no animation frames without a box).
        else if (!away && seconds > 0) hideTimer = win.setTimeout(() => park(true), seconds * 1000 + 50);
      },
      /** LOT 73: its beats are over - not drawn any more (no box: no frames, no compositing), still mounted until the release. */
      retire() { win.clearTimeout(hideTimer); el.style.transition = 'none'; el.style.display = 'none'; },
      async destroy({ gradual = false } = {}) {
        if (gone) return;
        gone = true;
        live.delete(slot);
        if (gradual && module === 'moon') {
          await client?.cue(RELEASE_CUE_SEC).catch(() => {}); // not answering: removed at once all the same
          await new Promise((r) => win.setTimeout(r, GRADUAL_RELEASE_MS));
        }
        client?.dispose();
        try { if (module === 'moon') stopMoon?.(); else await host.destroy(module, 'tour-cut'); } finally { el.remove(); mounted -= 1; }
      },
      /** TOUR-FIX-01: the size of the slot and of the page inside it (CSS px). A parked page has no box: given one for the question. */
      async viewport({ layoutAgain = false } = {}) {
        const parked = el.style.display === 'none'; const frame = el.querySelector('iframe');
        const settle = (ms) => new Promise((r) => { win.setTimeout(r, ms); });
        if (parked) el.style.display = '';
        try {
          if (layoutAgain) { frame.style.width = 'calc(100% - 2px)'; await settle(200); frame.style.width = ''; }
          await settle(layoutAgain ? 800 : 200);
          const box = el.getBoundingClientRect(); const { frame: answer } = await client.frameState();
          return { module, slot: { width: Math.round(box.width), height: Math.round(box.height) }, page: answer?.viewport ?? null };
        } finally { if (parked) el.style.display = 'none'; }
      },
    });
    live.add(slot);
    return slot;
  }

  /** TOUR-FIX-01: one row for every mounted slot. */
  const viewports = (options) => Promise.all([...live].map((slot) => slot.viewport(options)));

  return Object.freeze({ create, host, viewports, get mounted() { return mounted; }, get maxMounted() { return maxMounted; } });
}
