// LOT 89 (SUN-04a): Living Sun runs the portal transition of the hero ("ENTERING ..." / "RETURNING TO ORBITAL ATLAS") in
// warm light. Living Earth, Living Protein and the filmed tour keep theirs: the "before" values below are those of
// commit 4749976 (the CSS rules verbatim in fixtures/portal-transition-before-lot89.css).
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { platformRegistry } from '../src/core/platform-registry.js';
import { createPortalInteraction } from '../src/gateway/portal-interaction.js';
import { PORTAL_TRANSITION, createAtlasTransition } from '../src/gateway/portal-transition.js';
import { consumeReturnOrigin } from '../src/portal-continuity.js';

const text = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const css = text('styles/main.css');
const before = text('tests/fixtures/portal-transition-before-lot89.css');
const toneBlock = css.slice(css.indexOf('    /* LOT 89:'), css.indexOf('    /* LOT 90:'));
const snowBlock = css.slice(css.indexOf('    /* LOT 90:'), css.indexOf('    .loading-mark{')); // LOT 90: Living Himalaya; LOT 92a: Living Protein

// A page with #loadingScreen; every change of the body classes, the overlay or the text is logged with its time.
function fakePage({ href = 'https://example.test/', reduced = false } = {}) {
  const log = []; const start = Date.now();
  const classes = (set, name) => ({
    add: (...c) => c.forEach((x) => { if (!set.has(x)) { set.add(x); log.push([Date.now() - start, `${name}+${x}`]); } }),
    remove: (...c) => c.forEach((x) => { if (set.delete(x)) log.push([Date.now() - start, `${name}-${x}`]); }),
    toggle() {}, contains: (x) => set.has(x),
  });
  const body = new Set(); const overlay = new Set(['hidden']);
  let label = 'LUMINOMORPHISM';
  const mark = { get textContent() { return label; }, set textContent(v) { label = v; log.push([Date.now() - start, v]); } };
  const screen = { classList: classes(overlay, 'overlay'), querySelector: () => mark };
  const location = { href };
  vi.stubGlobal('location', location);
  vi.stubGlobal('history', { state: null, replaceState(state, _t, url) { this.state = state; location.href = url; } });
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem() {}, removeItem() {} });
  vi.stubGlobal('document', { body: { dataset: {}, classList: classes(body, 'body') }, getElementById: (id) => (id === 'loadingScreen' ? screen : null) });
  vi.stubGlobal('window', { scrollY: 0, innerWidth: 1280, innerHeight: 720, addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: reduced }), setTimeout: (...a) => setTimeout(...a), clearTimeout: (t) => clearTimeout(t) });
  vi.stubGlobal('requestAnimationFrame', (cb) => setTimeout(cb, 0));
  return { log, body, overlay, mark, location };
}
function hero(id, activated = []) {
  const handlers = {};
  const canvas = { addEventListener: (type, fn) => { handlers[type] = fn; }, removeEventListener() {}, classList: { toggle() {} } };
  const interaction = createPortalInteraction({
    canvas, labels: new Map(), onIntent() {}, getGeometry: () => [{ id: 'slot-0', x: 100, y: 300, r: 80 }],
    slots: [{ id: 'slot-0', index: 0, observatory: platformRegistry.getObservatory(id) }],
    onActivate: async (observatory) => { activated.push([observatory.id, Date.now()]); return true; },
  });
  return { interaction, press: () => handlers.pointerdown({ pointerId: 1, pointerType: 'mouse', clientX: 100, clientY: 300, timeStamp: 0, preventDefault() {} }) };
}
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('LOT 89: Living Earth and the tour keep their transition (Living Protein until LOT 92a)', () => {
  it('the durations are those of before', () => {
    expect(PORTAL_TRANSITION).toEqual({ enterMs: 1680, enterReducedMs: 260, returnRevealMs: 860, returnRevealReducedMs: 90, returnCleanupMs: 1420, returnCleanupReducedMs: 280, overlayFadeMs: 600, markFadeMs: 350, firstViewMaxMs: 1500 });
  });

  it('the CSS without the solar rules is the CSS of before, rule for rule', () => {
    expect(toneBlock.length).toBeGreaterThan(500);
    const now = css.slice(css.indexOf('    #loadingScreen{'), css.indexOf('    body.no-webgl #loadingScreen{'));
    expect(now.replace(toneBlock, '').replace(snowBlock, '')).toBe(before);
    // Nothing solar outside the block, and every rule of the block needs the solar class.
    expect(css.replace(toneBlock, '').replace(snowBlock, '')).not.toMatch(/portal-tone|portal-mark-off/);
    const selectors = toneBlock.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{[^}]*\}/g, ',').split(',').map((s) => s.trim()).filter(Boolean);
    expect(selectors.length).toBeGreaterThan(6);
    for (const selector of selectors) expect(selector).toMatch(/^body\.portal-tone-solar[. ]/);
  });

  it('only Living Sun, Living Himalaya (LOT 90) and Living Protein (LOT 92a) declare a tone', () => {
    expect(platformRegistry.observatories.filter((o) => o.portalTransition).map((o) => [o.id, o.portalTransition])).toEqual([['living-himalaya', { tone: 'snow' }], ['living-protein', { tone: 'violet' }], ['living-sun', { tone: 'solar' }]]);
  });

  for (const [id, label] of [['living-earth', 'ENTERING LIVING EARTH OBSERVATORY']]) { // Living Protein: tests/protein-lot92a.test.js
    it(`${id}: the same steps at the same times from the hero, opened after 1680 ms`, async () => {
      const page = fakePage(); const activated = []; const t0 = Date.now();
      const { press, interaction } = hero(id, activated);
      press();
      await vi.advanceTimersByTimeAsync(1679);
      expect(activated).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      expect(activated).toEqual([[id, t0 + 1680]]);
      expect(page.log).toEqual([[0, label], [0, 'overlay-hidden'], [0, 'body+is-exiting']]);
      interaction.dispose();
    });
  }

  it('the page return without an origin: 860 / 1420 ms, reduced motion 90 / 280 ms, no tone', async () => {
    for (const [reduced, reveal, cleanup] of [[false, 860, 1420], [true, 90, 280]]) {
      const page = fakePage({ href: 'https://example.test/?portalReturn=atlas', reduced });
      const { interaction } = hero('living-earth');
      await vi.advanceTimersByTimeAsync(5000);
      expect(page.log).toEqual([[0, 'RETURNING TO ORBITAL ATLAS'], [0, 'overlay-hidden'], [0, 'body+is-returning'], [reveal, 'overlay+hidden'], [cleanup, 'body-is-returning'], [cleanup, 'LUMINOMORPHISM']]);
      interaction.dispose();
    }
  });
});

describe('LOT 89: Living Sun, the same transition in warm light', () => {
  const sun = () => platformRegistry.getObservatory('living-sun');

  it('the solar rules change colour, place and text alignment; the only duration is the fade of the text (.35s)', () => {
    const rules = toneBlock.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(rules).not.toMatch(/cyan|0,229,255|180,124,255|94,117,255/);
    expect(rules.match(/(transition|animation)[^;]*;/g)).toEqual(['transition:opacity .35s ease;']);
    expect(text('src/gateway/portal-transition.js')).toContain('markFadeMs: 350');
  });

  it('from the card: text and light at 0, opens at 1680 ms; the text leaves before the stage is shown', async () => {
    const page = fakePage(); const transition = createAtlasTransition(); let open = null;
    transition.enter(sun(), 'solar').then((v) => { open = v; });
    await vi.advanceTimersByTimeAsync(1679); expect(open).toBe(null);
    await vi.advanceTimersByTimeAsync(1); expect(open).toBe(true);
    expect(page.log).toEqual([[0, 'ENTERING LIVING SUN OBSERVATORY'], [0, 'body+portal-tone-solar'], [0, 'overlay-hidden'], [0, 'body+is-exiting']]);
    let reveal = false; transition.beforeReveal().then(() => { reveal = true; });
    expect(page.body.has('portal-mark-off')).toBe(true);
    await vi.advanceTimersByTimeAsync(349); expect(reveal).toBe(false);
    await vi.advanceTimersByTimeAsync(1); expect(reveal).toBe(true);
  });

  it('a deep link has no overlay, so nothing is waited for', async () => {
    const page = fakePage(); await createAtlasTransition().beforeReveal();
    expect(page.log).toEqual([]);
  });

  it('return: no text while the stage fades, then 860 / 1420 ms as from a page; the tone goes after the light', async () => {
    const page = fakePage(); const transition = createAtlasTransition();
    transition.beginReturn('solar');
    expect([...page.body].sort()).toEqual(['is-returning', 'portal-mark-off', 'portal-tone-solar']);
    await vi.advanceTimersByTimeAsync(520);
    page.log.length = 0; transition.finishReturn('solar');
    await vi.advanceTimersByTimeAsync(5000);
    expect(page.log.map(([t, e]) => [t - 520, e])).toEqual([[0, 'body-portal-mark-off'], [860, 'overlay+hidden'], [1420, 'body-is-returning'], [1420, 'LUMINOMORPHISM'], [2020, 'body-portal-tone-solar']]);
  });

  it('dispose ends a pending entry (false: do not open) and clears the page; no timer is left', async () => {
    const page = fakePage(); const transition = createAtlasTransition(); let open = null;
    transition.enter(sun(), 'solar').then((v) => { open = v; });
    await vi.advanceTimersByTimeAsync(500);
    transition.dispose(); await vi.advanceTimersByTimeAsync(0);
    expect(open).toBe(false);
    expect([...page.body]).toEqual([]); expect(page.overlay.has('hidden')).toBe(true);
    transition.beginReturn('solar'); transition.finishReturn('solar'); transition.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('entering again during the return cancels the rest of the return', async () => {
    const page = fakePage(); const transition = createAtlasTransition();
    transition.beginReturn('solar'); transition.finishReturn('solar');
    await vi.advanceTimersByTimeAsync(400);
    void transition.enter(sun(), 'solar');
    await vi.advanceTimersByTimeAsync(5000);
    expect([...page.body].sort()).toEqual(['is-exiting', 'portal-tone-solar']);
    expect(page.overlay.has('hidden')).toBe(false);
    expect(page.mark.textContent).toBe('ENTERING LIVING SUN OBSERVATORY');
    transition.dispose();
  });

  it('the Return link of living-sun.html names its page; index.html returns in warm light and cleans the URL', async () => {
    const href = text('living-sun.html').match(/class="sun-return" href="([^"]+)"/)[1].replace(/&amp;/g, '&');
    expect(href).toBe('./index.html?portalReturn=atlas&portalFrom=living-sun');
    const page = fakePage({ href: new URL(href, 'https://example.test/').href });
    const { interaction } = hero('living-earth');
    expect(page.body.has('portal-tone-solar')).toBe(true);
    expect(page.location.href).toBe('https://example.test/index.html');
    await vi.advanceTimersByTimeAsync(2020);
    expect([...page.body]).toEqual([]);
    interaction.dispose();
  });

  it('an unknown origin has no tone; without one the URL is not touched', () => {
    let page = fakePage({ href: 'https://example.test/?portalReturn=atlas&portalFrom=%3Cscript%3E' });
    const { interaction } = hero('living-earth');
    expect([...page.body]).toEqual(['is-returning']);
    interaction.dispose();
    page = fakePage({ href: 'https://example.test/?a=1' });
    expect(consumeReturnOrigin()).toBe(null);
    expect(page.location.href).toBe('https://example.test/?a=1');
  });

  it('the module controller uses it only for an observatory with a tone', () => {
    const controller = text('src/atlas/observatory-module-controller.js');
    expect(controller).toContain('if (tone) transition.beginReturn(tone);');
    expect(controller).toContain('if (tone) transition.finishReturn(tone);');
    expect(controller).toContain('if (tone) void enterWithTransition(observatory, tone);\n    else void enter(observatory);');
    expect(controller).toContain('if (toneOf(observatory.id)) {\n        const { firstView } = adapterById.get(observatory.id);\n        await transition.beforeReveal(');
    expect(controller).toContain("return Boolean(available) || (Boolean(toneOf(id)) && lifecycle === 'destroyed');");
  });
});
