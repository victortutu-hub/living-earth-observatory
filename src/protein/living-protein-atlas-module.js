import { mirrorChildRuntime } from '../core/observatory/child-runtime-mirror.js';
import { waitForFirstView } from '../core/observatory/first-view.js';

const PROTEIN_READY_TIMEOUT_MS = 30_000;

function waitForProteinHost(frame, signal) {
  return new Promise((resolve, reject) => {
    const startedAt = performance.now();
    let timer = 0;

    const finish = (callback, value) => {
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      callback(value);
    };

    const onAbort = () => finish(reject, new DOMException('Living Protein mount aborted.', 'AbortError'));
    const inspect = () => {
      if (signal?.aborted) return onAbort();
      try {
        const childHost = frame.contentWindow?.LUMINOMORPHISM_PROTEIN?.moduleHost;
        if (childHost?.snapshot?.('living-protein')?.lifecycle === 'running') {
          finish(resolve, childHost);
          return;
        }
      } catch (_) {
        // The same-origin frame has not finished initializing yet.
      }
      if (performance.now() - startedAt >= PROTEIN_READY_TIMEOUT_MS) {
        finish(reject, new Error('Living Protein did not become ready in time.'));
        return;
      }
      timer = window.setTimeout(inspect, 80);
    };

    signal?.addEventListener('abort', onAbort, { once: true });
    inspect();
  });
}

export function createLivingProteinAtlasModule({ route = './living-protein.html' } = {}) {
  return Object.freeze({
    id: 'living-protein',
    /** LOT 92a: the model is drawn, or the declared fallback trace because none comes. */
    firstView: (mount, signal) => waitForFirstView(mount, signal, (frame) => ['partial', 'ready', 'error'].includes(frame.contentDocument.getElementById('proteinLoading').dataset.state)),

    async start(context, options = {}) {
      const mount = options.mount;
      if (!(mount instanceof HTMLElement)) {
        throw new TypeError('Living Protein Atlas mount requires a host element.');
      }

      const frame = document.createElement('iframe');
      const source = new URL(route, window.location.href);
      source.searchParams.set('portal', 'atlas');
      source.searchParams.set('embedded', 'atlas');
      if (options.curtain === true) source.searchParams.set('curtain', '1'); // LOT 92a: only from the Atlas controller
      frame.className = 'atlas-observatory-frame';
      frame.title = 'Living Protein Observatory';
      frame.allow = 'fullscreen';
      frame.src = source.href;
      mount.replaceChildren(frame);

      const removeFrame = () => {
        frame.src = 'about:blank';
        frame.remove();
      };
      try {
        const childHost = await waitForProteinHost(frame, context.signal);
        // LOT 49: mirror the child's runtime state (its own signals) in the host page while mounted.
        const stopMirror = mirrorChildRuntime({ frame, childHost, id: 'living-protein', context });
        return async (reason = 'atlas-unmount') => {
          stopMirror();
          try {
            await childHost.destroy('living-protein', reason);
          } catch (error) {
            console.warn('[Luminomorphism] Living Protein child cleanup degraded.', error);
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
