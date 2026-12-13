// LOT 90: has the page of a mounted observatory drawn its first real view? The Atlas keeps the portal curtain until then
// (src/atlas/observatory-module-controller.js; the longest wait is PORTAL_TRANSITION.firstViewMaxMs). Read from outside:
// the page is not changed and not told. Only the Atlas calls it, never start() - the filmed tour mounts as before.
const POLL_MS = 50;

/**
 * @param {HTMLElement} mount the stage element that holds the same-origin iframe
 * @param {AbortSignal} signal ends the polling (the promise then resolves to false)
 * @param {(frame: HTMLIFrameElement) => boolean} isReady
 * @returns {Promise<boolean>}
 */
export function waitForFirstView(mount, signal, isReady) {
  return new Promise((resolve) => {
    let timer = 0;
    const finish = (value) => {
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve(value);
    };
    const onAbort = () => finish(false);
    const inspect = () => {
      const frame = mount.querySelector('iframe');
      let ready = false;
      try { ready = Boolean(frame) && isReady(frame) === true; } catch (_) { /* the page is still starting */ }
      if (ready) finish(true);
      else timer = window.setTimeout(inspect, POLL_MS);
    };
    if (signal?.aborted) { resolve(false); return; }
    signal?.addEventListener('abort', onAbort, { once: true });
    inspect();
  });
}
