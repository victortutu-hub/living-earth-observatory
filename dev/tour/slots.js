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

export function createSlotFactory({ stage, pinnedEonet = null, isolate = 'off', doc = document, win = window }) {
  const routes = tourRoutes({ pinnedEonet });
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
  let mounted = 0;
  let maxMounted = 0;

  function create(module) {
    const el = doc.createElement('div');
    el.className = 'tour-slot';
    el.dataset.module = module;
    // LOT 65: Edge gives a frame of another process about 1 frame per second while it is not drawn (opacity 0). Waiting
    // hidden, it stays drawn: 2 x 2 px of the corner at 1 %.
    const away = isolated.includes(module);
    el.style.opacity = away ? '0.01' : '0';
    if (away) el.style.clipPath = 'inset(0 0 calc(100% - 2px) calc(100% - 2px))';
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
        el.style.opacity = String(away ? Math.max(0.01, opacity) : opacity);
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
