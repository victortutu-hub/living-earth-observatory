import { validateObservatoryTime } from '../core/observatory/observatory-messages.js';
import { mirrorChildRuntime } from '../core/observatory/child-runtime-mirror.js';
import { waitForFirstView } from '../core/observatory/first-view.js';

// LOT 85 (SUN-01): Atlas adapter for Living Sun, the pattern of the Living Protein / Living Himalaya adapters: the
// page in a same-origin iframe, ready when its own module host reports the module running, its runtime state mirrored
// to the host page while mounted, the child destroyed before the frame is removed.
const SUN_READY_TIMEOUT_MS = 30_000;

function waitForSunHost(frame, signal) {
  return new Promise((resolve, reject) => {
    const startedAt = performance.now();
    let timer = 0;

    const finish = (callback, value) => {
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      callback(value);
    };

    const onAbort = () => finish(reject, new DOMException('Living Sun mount aborted.', 'AbortError'));
    const inspect = () => {
      if (signal?.aborted) return onAbort();
      try {
        const childHost = frame.contentWindow?.LUMINOMORPHISM_SUN?.moduleHost;
        if (childHost?.snapshot?.('living-sun')?.lifecycle === 'running') {
          finish(resolve, childHost);
          return;
        }
      } catch (_) {
        // The same-origin frame has not finished initializing yet.
      }
      if (performance.now() - startedAt >= SUN_READY_TIMEOUT_MS) {
        finish(reject, new Error('Living Sun did not become ready in time.'));
        return;
      }
      timer = window.setTimeout(inspect, 80);
    };

    signal?.addEventListener('abort', onAbort, { once: true });
    inspect();
  });
}

export function createLivingSunAtlasModule({ route = './living-sun.html' } = {}) {
  return Object.freeze({
    id: 'living-sun',
    /** LOT 90: the first image (cached or fresh) is on the stage, or the geometry because none comes. */
    firstView: (mount, signal) => waitForFirstView(mount, signal, (frame) => ['image', 'geometry'].includes(frame.contentDocument.getElementById('sunStage').dataset.shown)),

    async start(context, options = {}) {
      const mount = options.mount;
      if (!(mount instanceof HTMLElement)) {
        throw new TypeError('Living Sun Atlas mount requires a host element.');
      }

      const frame = document.createElement('iframe');
      const source = new URL(route, window.location.href);
      source.searchParams.set('portal', 'atlas');
      source.searchParams.set('embedded', 'atlas');
      const time = validateObservatoryTime(options.time);
      if (time) source.searchParams.set('time', time);
      else if (options.timeNote === 'not-restored') source.searchParams.set('timeNote', 'not-restored');
      // LOT 87: a development proxy override travels to the page (the page accepts only a local one).
      const proxyBase = new URLSearchParams(window.location.search).get('proxyBase');
      if (proxyBase) source.searchParams.set('proxyBase', proxyBase);
      if (new URLSearchParams(window.location.search).get('debug') === '1') source.searchParams.set('debug', '1'); // LOT 96
      frame.className = 'atlas-observatory-frame';
      frame.title = 'Living Sun Observatory';
      frame.allow = 'fullscreen';
      frame.src = source.href;
      mount.replaceChildren(frame);

      const removeFrame = () => {
        frame.src = 'about:blank';
        frame.remove();
      };
      try {
        const childHost = await waitForSunHost(frame, context.signal);
        const stopMirror = mirrorChildRuntime({ frame, childHost, id: 'living-sun', context });
        return async (reason = 'atlas-unmount') => {
          stopMirror();
          try {
            await childHost.destroy('living-sun', reason);
          } catch (error) {
            console.warn('[Luminomorphism] Living Sun child cleanup degraded.', error);
          } finally {
            removeFrame();
          }
        };
      } catch (error) {
        removeFrame();
        throw error;
      }
    },
  });
}
