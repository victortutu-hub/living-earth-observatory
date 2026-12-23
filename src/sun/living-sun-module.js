import { startSunApp } from './sun-app.js?v=ins07';

// LOT 85 (SUN-01): the page module of Living Sun, the contract of Living Protein / Living Himalaya: the module host
// starts it with a module context; the page's runtime state goes through context.setRuntime (sun-runtime-state.js).
export const livingSunModule = Object.freeze({
  id: 'living-sun',
  start(context) {
    const params = new URLSearchParams(window.location.search);
    return startSunApp({
      signal: context.signal,
      setRuntime: (state, meta) => context.setRuntime(state, meta),
      embedded: params.get('embedded') === 'atlas',
    });
  },
});
