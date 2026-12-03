// LOT 65: mounts an observatory page from the other dev origin. The Atlas adapters need a same-origin frame
// (they read its module host), so a cross-origin slot uses this one: readiness is the tour listener answering (slots.js),
// and the page ends with its document (pagehide) when the frame is removed.
export function createIsolatedTourModule({ id, url, doc = document }) {
  return Object.freeze({
    id,
    async start(context, options = {}) {
      const frame = doc.createElement('iframe');
      const source = new URL(url);
      source.searchParams.set('portal', 'atlas');
      source.searchParams.set('embedded', 'atlas');
      frame.className = 'atlas-observatory-frame';
      frame.title = id;
      frame.allow = 'fullscreen';
      frame.src = source.href;
      options.mount.replaceChildren(frame);
      return () => { frame.src = 'about:blank'; frame.remove(); };
    },
  });
}
