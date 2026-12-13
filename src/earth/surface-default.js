// LOT 88: the surface Living Earth opens with. A visitor sees yesterday's VIIRS day; the Surface button still changes it.
// TEMPORARY EXCEPTION (roadmap §7): opened by the manifest tour (local host + ?tour=1, src/core/tour-gate.js) without a
// surface, it stays on Blue Marble, so the frozen clip does not change. After the filming (2 Jan 2027) the tour asks for its
// surface itself and this exception is removed.
import { isTourHost, tourRequested } from '../core/tour-gate.js';

/** @param {{hostname?: string, search?: string}} location @returns {'viirs'|'blue-marble'} */
export function initialSurfaceSource({ hostname = '', search = '' } = {}) {
    if (new URLSearchParams(search).get('surface') === 'viirs') return 'viirs';
    return isTourHost(hostname) && tourRequested(search) ? 'blue-marble' : 'viirs';
}
