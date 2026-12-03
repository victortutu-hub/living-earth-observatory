// LOT 65: observatory iframes on the other local origin, so that the browser may put them in another process.
// The only accepted pair is http://localhost:<port> and http://127.0.0.1:<port>, the same explicit port. Every message is
// still checked against ONE exact origin (acceptTourMessage): the peer's, computed here, never a wildcard.
export const DEV_HOSTS = Object.freeze(['localhost', '127.0.0.1']);
// Which modules load from the other origin. 'alternate': a module never shares a process with the one before it on stage.
export const ISOLATION = Object.freeze({
  off: Object.freeze([]),
  modules: Object.freeze(['living-earth', 'living-himalaya', 'living-protein', 'moon']),
  alternate: Object.freeze(['moon', 'living-himalaya']),
});

/** The isolation of a run: `?isolate=`, else alternate (off on a host outside the pair, e.g. a phone on the LAN). */
export function isolationFor(param, origin) {
  const mode = param || (devPeerOrigin(origin) ? 'alternate' : 'off');
  if (!Object.hasOwn(ISOLATION, mode)) throw new Error(`unknown isolation: ${mode}`);
  if (ISOLATION[mode].length && !devPeerOrigin(origin)) throw new Error('isolation needs http://localhost:<port> or http://127.0.0.1:<port>');
  return mode;
}

/** http://localhost:8796 <-> http://127.0.0.1:8796, or null when `origin` is not one of the pair. */
export function devPeerOrigin(origin) {
  let url;
  try { url = new URL(origin); } catch { return null; }
  if (url.origin !== origin || url.protocol !== 'http:' || !url.port || !DEV_HOSTS.includes(url.hostname)) return null;
  return `http://${DEV_HOSTS.find((h) => h !== url.hostname)}:${url.port}`;
}

/** The parent's origin as the browser reports it: this page's own origin or its dev peer; anything else is refused (null). */
export function tourParentOrigin(win) {
  const own = win.location.origin;
  const parent = win.location.ancestorOrigins?.[0] ?? own;
  return parent === own || parent === devPeerOrigin(own) ? parent : null;
}
