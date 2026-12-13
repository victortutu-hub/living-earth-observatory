// LOT 88: Living Earth opens on VIIRS for a visitor and stays on Blue Marble for the manifest tour without a surface
// (temporary exception until the filming, roadmap §7). The tour routes are the real ones of dev/tour/slots.js.
import { describe, expect, it } from 'vitest';
import { tourRoutes } from '../dev/tour/slots.js';
import { initialSurfaceSource } from '../src/earth/surface-default.js';

const at = (hostname, search = '') => ({ hostname, search });
const tour = (options) => new URL(tourRoutes(options)['living-earth'], 'http://localhost/dev/tour/').search;

describe('LOT 88: the surface Living Earth opens with', () => {
  it('a visitor: VIIRS (standalone, in the Atlas, on a local host, and with ?tour=1 on the public site)', () => {
    for (const l of [at('luminomorphism.ro'), at('luminomorphism.ro', '?embedded=atlas'), at('localhost'), at('localhost', '?debug=1'), at('luminomorphism.ro', '?tour=1')]) expect(initialSurfaceSource(l)).toBe('viirs');
  });
  it('the tour without a surface: Blue Marble, on both origins of the isolated slots; with surface=viirs: VIIRS', () => {
    for (const host of ['localhost', '127.0.0.1']) {
      expect(initialSurfaceSource(at(host, tour({})))).toBe('blue-marble');
      expect(initialSurfaceSource(at(host, tour({ pinnedEonet: 'EONET_1', simulatedAt: new Date('2027-01-02T10:00:00Z') })))).toBe('blue-marble');
      expect(initialSurfaceSource(at(host, tour({ surface: 'viirs' })))).toBe('viirs');
    }
  });
});
