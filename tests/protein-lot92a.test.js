// LOT 92a: Living Protein enters in violet light: the Atlas curtain ("ENTERING LIVING PROTEIN OBSERVATORY") and the
// page's own title are never on screen together. The filmed tour opens the same address as before. No network.
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { platformRegistry } from '../src/core/platform-registry.js';
import { createPortalInteraction } from '../src/gateway/portal-interaction.js';
import { createLivingProteinAtlasModule } from '../src/protein/living-protein-atlas-module.js';

const text = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const css = text('styles/main.css');
const timers = { setTimeout: (...a) => setTimeout(...a), clearTimeout: (t) => clearTimeout(t) };
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('LOT 92a: the Atlas curtain in violet light', () => {
  it('the violet rules are the solar ones with other colours, every one behind the violet class', () => {
    const noComments = (block) => block.replace(/\/\*[\s\S]*?\*\//g, '');
    const solar = css.slice(css.indexOf('    /* LOT 89:'), css.indexOf('    /* LOT 90:'));
    const violet = css.slice(css.indexOf('    /* LOT 92a:'), css.indexOf('    .loading-mark{'));
    const shape = (block) => noComments(block).replace(/portal-tone-\w+/g, 'TONE').replace(/rgba\((?:var\([^)]*\)|\d+,\d+,\d+),/g, 'rgba(C,').replace(/\s+/g, ' ').trim();
    expect(shape(violet)).toBe(shape(solar));
    const protein = platformRegistry.getObservatory('living-protein');
    expect(protein.portalTransition).toEqual({ tone: 'violet' });
    expect(violet).toContain(protein.accent);
    expect(violet).toContain(protein.secondaryAccent);
    const selectors = noComments(violet).replace(/\{[^}]*\}/g, ',').split(',').map((s) => s.trim()).filter(Boolean);
    for (const selector of selectors) expect(selector).toMatch(/^body\.portal-tone-violet[. ]/);
  });

  it('from the hero: the text and the times of before (1680 ms), now with the tone', async () => {
    const log = []; const start = Date.now(); const handlers = {}; const activated = [];
    const mark = { set textContent(v) { log.push(v); }, get textContent() { return ''; } };
    const list = (name) => ({ add: (c) => log.push(`${name}+${c}`), remove: (c) => log.push(`${name}-${c}`), toggle() {}, contains: () => false });
    const screen = { classList: list('overlay'), querySelector: () => mark };
    vi.stubGlobal('location', { href: 'https://example.test/' });
    vi.stubGlobal('history', { state: null, replaceState() {} });
    vi.stubGlobal('sessionStorage', { getItem: () => null, setItem() {}, removeItem() {} });
    vi.stubGlobal('document', { body: { dataset: {}, classList: list('body') }, getElementById: () => screen });
    vi.stubGlobal('window', { scrollY: 0, innerWidth: 1280, innerHeight: 720, addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false }), ...timers });
    vi.stubGlobal('requestAnimationFrame', (cb) => setTimeout(cb, 0));
    const interaction = createPortalInteraction({
      canvas: { addEventListener: (type, fn) => { handlers[type] = fn; }, removeEventListener() {}, classList: { toggle() {} } },
      labels: new Map(), onIntent() {}, getGeometry: () => [{ id: 'slot-0', x: 100, y: 300, r: 80 }],
      slots: [{ id: 'slot-0', index: 0, observatory: platformRegistry.getObservatory('living-protein') }],
      onActivate: async (o) => { activated.push([o.id, Date.now() - start]); return true; },
    });
    handlers.pointerdown({ pointerId: 1, pointerType: 'mouse', clientX: 100, clientY: 300, timeStamp: 0 });
    await vi.advanceTimersByTimeAsync(3000);
    expect(activated).toEqual([['living-protein', 1680]]);
    expect(log).toEqual(['ENTERING LIVING PROTEIN OBSERVATORY', 'body+portal-tone-violet', 'overlay-hidden', 'body+is-exiting']);
    interaction.dispose();
  });
});

describe('LOT 92a: one title at a time', () => {
  async function mounted(route, options) {
    class FakeElement { constructor() { this.children = []; } replaceChildren(...c) { this.children = c; } }
    vi.stubGlobal('HTMLElement', FakeElement);
    const child = { snapshot: () => ({ lifecycle: 'running', runtime: null }), destroy: async () => {}, subscribe: () => () => {} };
    const frame = { contentWindow: { LUMINOMORPHISM_PROTEIN: { moduleHost: child }, addEventListener() {}, removeEventListener() {} }, addEventListener() {}, removeEventListener() {}, remove() {} };
    vi.stubGlobal('document', { createElement: () => frame });
    vi.stubGlobal('window', { location: { href: 'http://localhost/dev/tour/tour.html' }, ...timers });
    const stop = await createLivingProteinAtlasModule({ route }).start({ signal: new AbortController().signal, setRuntime() {} }, { mount: new FakeElement(), ...options });
    const { src } = frame;
    await stop('test');
    return src;
  }

  it('behind the curtain the page is told so; a deep link and the filmed tour open the address of before', async () => {
    const { tourRoutes } = await import('../dev/tour/slots.js');
    expect(await mounted('../../living-protein.html', { curtain: true })).toBe('http://localhost/living-protein.html?portal=atlas&embedded=atlas&curtain=1');
    expect(await mounted('../../living-protein.html', { curtain: false })).toBe('http://localhost/living-protein.html?portal=atlas&embedded=atlas');
    expect(await mounted(tourRoutes()['living-protein'], {})).toBe('http://localhost/living-protein.html?tour=1&portal=atlas&embedded=atlas');
  });

  it('only the Atlas controller says it, read from the overlay on screen', () => {
    expect(text('src/atlas/observatory-module-controller.js')).toContain("curtain: document.body.classList.contains('is-exiting') }");
    for (const id of ['earth/living-earth', 'himalaya/living-himalaya', 'sun/living-sun']) expect(text(`src/${id}-atlas-module.js`)).not.toContain('curtain:');
  });

  it('the curtain waits for the model (or the declared fallback), not for the loading page', async () => {
    const pill = { dataset: { state: 'loading' } }; let ready = null;
    vi.stubGlobal('window', timers);
    createLivingProteinAtlasModule().firstView({ querySelector: () => ({ contentDocument: { getElementById: () => pill } }) }, new AbortController().signal).then((v) => { ready = v; });
    await vi.advanceTimersByTimeAsync(500);
    expect(ready).toBe(null);
    pill.dataset.state = 'partial';
    await vi.advanceTimersByTimeAsync(50);
    expect(ready).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('the page: no entry screen behind the curtain; opened alone, the title leaves before the light', () => {
    const page = text('styles/protein.css');
    expect(page).toContain('body.behind-curtain #appFadeOverlay { display: none; }');
    expect(page).toMatch(/#appFadeOverlay \{[^}]*transition: opacity 1s ease; \}/);
    expect(page).toMatch(/\.app-fade-mark \{[^}]*text-transform: uppercase;[^}]*letter-spacing: 0\.32em;[^}]*transition: opacity 0\.35s ease; \}/);
    const app = text('src/protein/protein-app.js');
    expect(app).toContain("const behindCurtain = Boolean(portalEntry.embedded) && new URLSearchParams(window.location.search).get('curtain') === '1';");
    expect(app).toContain("portalEntry.fromAtlas ? 1050 : 380"); // the times of before
    expect(text('living-protein.html')).toContain('href="./index.html?portalReturn=atlas&amp;portalFrom=living-protein"');
  });
});
