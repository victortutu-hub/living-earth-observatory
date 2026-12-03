// LOT 67: the page of the Moon module (dev/tour/moon.html): the scene, and the tour listener on it. Local host only, ?tour=1.
// ?at=<ISO UTC>: simulated time, development only (the tour says so on every frame: simulated-time.js).
import { isTourHost, tourRequested } from '../../../src/core/tour-gate.js';
import { mountTourChild } from '../tour-child.js';
import { simulatedTime } from '../simulated-time.js';
import { createMoonScene } from './moon-scene.js';

export function startMoonPage({ win = window } = {}) {
  if (!isTourHost(win.location.hostname) || !tourRequested(win.location.search)) return;
  const simulatedAt = simulatedTime(win.location.search);
  let stopped = false; let scene = null;
  const ready = createMoonScene({ mount: win.document.body, win }).then((s) => {
    if (stopped) { s.dispose(); throw new Error('stopped while loading'); }
    scene = s;
    return s;
  });
  ready.catch((error) => console.warn('[Moon] scene unavailable.', error?.message || error));
  const api = Object.freeze({ ready, simulatedAt });
  const stop = mountTourChild({ id: 'moon', api, win });
  win.addEventListener('pagehide', () => { stopped = true; stop(); scene?.dispose(); }, { once: true });
  win.__moon = api; // development: captures
}
