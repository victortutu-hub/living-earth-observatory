// LOT 59: the director's observatory slots, on the platform module host (src/core/observatory/module-host.js) and the
// existing Atlas adapters (the same iframes as the Atlas, with ?tour=1 in their route). One slot = one mounted module
// in its own layer of the stage; it speaks lumi:tour/* through dev/tour/tour-client.js.
import { platformRegistry } from '../../src/core/platform-registry.js';
import { createObservatoryModuleHost } from '../../src/core/observatory/module-host.js';
import { createLivingEarthAtlasModule } from '../../src/earth/living-earth-atlas-module.js';
import { createLivingHimalayaAtlasModule } from '../../src/himalaya/living-himalaya-atlas-module.js';
import { createLivingProteinAtlasModule } from '../../src/protein/living-protein-atlas-module.js';
import { createTourClient } from './tour-client.js';

/** Routes relative to dev/tour/. Earth adds ?debug (its existing debug hook exposes the EONET events to the adapter). */
export function tourRoutes({ pinnedEonet = null } = {}) {
  const earth = new URLSearchParams({ tour: '1', debug: '1' });
  if (pinnedEonet) earth.set('tourEonet', pinnedEonet);
  return Object.freeze({
    'living-earth': `../../earth-eonet-relief.html?${earth}`,
    'living-himalaya': '../../living-himalaya.html?tour=1',
    'living-protein': '../../living-protein.html?tour=1',
  });
}

const LISTEN_TIMEOUT_MS = 30000;

export function createSlotFactory({ stage, pinnedEonet = null, doc = document }) {
  const routes = tourRoutes({ pinnedEonet });
  const host = createObservatoryModuleHost({
    registry: platformRegistry,
    adapters: [
      createLivingEarthAtlasModule({ route: routes['living-earth'] }),
      createLivingHimalayaAtlasModule({ route: routes['living-himalaya'] }),
      createLivingProteinAtlasModule({ route: routes['living-protein'] }),
    ],
  });
  let mounted = 0;
  let maxMounted = 0;

  function create(module) {
    const el = doc.createElement('div');
    el.className = 'tour-slot';
    el.dataset.module = module;
    el.style.opacity = '0';
    stage.append(el);
    let client = null;
    let gone = false;
    mounted += 1;
    maxMounted = Math.max(maxMounted, mounted);
    return Object.freeze({
      module,
      el,
      async start() {
        await host.start(module, { mount: el });
        const frame = el.querySelector('iframe');
        if (!frame) throw new Error(`${module}: no iframe mounted`);
        frame.tabIndex = -1;
        client = createTourClient({ frame, observatory: module, ackTimeoutMs: 1500 });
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
        el.style.opacity = String(opacity);
      },
      async destroy() {
        if (gone) return;
        gone = true;
        client?.dispose();
        try { await host.destroy(module, 'tour-cut'); } finally { el.remove(); mounted -= 1; }
      },
    });
  }

  return Object.freeze({ create, host, get mounted() { return mounted; }, get maxMounted() { return maxMounted; } });
}
