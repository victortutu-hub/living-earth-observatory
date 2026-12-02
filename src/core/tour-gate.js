// LOT 58: the gate of the manifest tour (dev/tour/, development only). The tour code is never deployed (dev/ is not in
// the deploy archive) and is requested only when BOTH hold:
//   - the page is served from a loopback or private-network host (isTourHost): localhost, 127.0.0.0/8, ::1,
//     10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16 - never luminomorphism.ro or any other public name;
//   - the URL asks for it: ?tour=1.
// Otherwise startTourAdapter() returns an inert handle and imports nothing. The one dynamic import below is the only
// reference from src/ to dev/ (declared in tools/check-import-urls.mjs, checked by tests/tour-lot58.test.js).

export const TOUR_PARAM = 'tour';

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function ipv4Octets(host) {
  const match = IPV4.exec(host);
  if (!match) return null;
  const octets = match.slice(1).map((part) => (part.length > 1 && part.startsWith('0') ? NaN : Number(part)));
  return octets.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) ? octets : null;
}

/** True only for a loopback or private-network host (see above). Anything else - public names, public IPs,
 *  names that merely contain a private address (10.0.0.5.nip.io), octal / leading-zero forms - is false. */
export function isTourHost(hostname) {
  if (typeof hostname !== 'string') return false;
  const host = hostname.trim().toLowerCase().replace(/^\[(.*)\]$/, '$1');
  if (host === 'localhost' || host === '::1') return true;
  const ip = ipv4Octets(host);
  if (!ip) return false;
  const [a, b] = ip;
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export function tourRequested(search) {
  return new URLSearchParams(search || '').get(TOUR_PARAM) === '1';
}

const INERT = Object.freeze({ active: false, stop() {} });

/**
 * One call per observatory page. `getApi` builds the page's existing perfApi() (LOT 19 / 28 / 55); it is called only
 * when the tour loads. Returns { active, stop() }: stop() is owned by the page's teardown, and a load that finishes
 * after stop() mounts nothing (DESTROYED_IS_TERMINAL).
 */
export function startTourAdapter(id, getApi, { location = globalThis.location, importer = () => import('../../dev/tour/tour-child.js') } = {}) {
  if (!isTourHost(location?.hostname) || !tourRequested(location?.search)) return INERT;
  let stopped = false;
  let teardown = null;
  importer()
    .then(({ mountTourChild }) => { if (!stopped) teardown = mountTourChild({ id, api: getApi() }); })
    .catch((error) => console.warn(`[Luminomorphism] Tour adapter for ${id} unavailable.`, error?.message || error));
  return Object.freeze({
    active: true,
    stop() {
      stopped = true;
      teardown?.();
      teardown = null;
    },
  });
}
