// LOT 89: the portal transition ("ENTERING ..." / "RETURNING TO ORBITAL ATLAS"), taken unchanged out of
// portal-interaction.js so that Living Sun (opened from its card, it has no hero portal) runs the same one. The durations
// and curves are shared (here and in styles/main.css); a tone only changes the colour of the light.
// Living Earth and Living Protein have no tone: their classes, texts and timings are those of before LOT 89.

export const PORTAL_TRANSITION = Object.freeze({
  enterMs: 1680, enterReducedMs: 260,
  returnRevealMs: 860, returnRevealReducedMs: 90,
  returnCleanupMs: 1420, returnCleanupReducedMs: 280,
  overlayFadeMs: 600, // #loadingScreen opacity once the classes are gone
  markFadeMs: 350, // .loading-mark opacity
  firstViewMaxMs: 1500, // LOT 90: the curtain waits at most this long for the observatory's first view
});

// LOT 99 (FLY-01): the flight towards the Sun (src/gateway/sun-flight.js), Living Sun only (LOT 99-102: only with ?flight=1;
// without the flag the module is never imported and every step below is the one of before).
// LOT 103 (FLY-05): on by default on the Atlas -> Living Sun route; ?flight=0 turns it off (debugging); reduced motion and
// no WebGL keep the golden transition (no flight is made).
const flightWanted = (observatory) => observatory?.id === 'living-sun'
  && new URLSearchParams(window.location?.search || '').get('flight') !== '0'
  && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  && typeof window.WebGLRenderingContext === 'function';
const FLIGHT_DISPOSE_AFTER_REVEAL_MS = 1000; // the stage (.82 s fade) covers the flight's final frame by then

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const toneClass = (tone) => `portal-tone-${tone}`;
const parts = () => {
  const screen = document.getElementById('loadingScreen');
  return { screen, mark: screen?.querySelector('.loading-mark') };
};

/** Shows the ENTERING overlay. @returns {number} ms after which the observatory is opened */
export function beginPortalEnter(observatory, { tone = null } = {}) {
  const { screen, mark } = parts();
  if (mark) mark.textContent = `ENTERING ${observatory.title.toUpperCase()} ${(observatory.subtitle || 'OBSERVATORY').toUpperCase()}`;
  if (tone) document.body.classList.add(toneClass(tone));
  requestAnimationFrame(() => {
    screen?.classList.remove('hidden');
    document.body.classList.add('is-exiting');
  });
  return reducedMotion() ? PORTAL_TRANSITION.enterReducedMs : PORTAL_TRANSITION.enterMs;
}

/** Shows the RETURNING overlay (without timers: finishPortalReturn ends it). */
export function showPortalReturn({ tone = null } = {}) {
  const { screen, mark } = parts();
  if (tone) document.body.classList.add(toneClass(tone));
  if (mark) mark.textContent = 'RETURNING TO ORBITAL ATLAS';
  screen?.classList.remove('hidden');
  document.body.classList.add('is-returning');
}

/** Lets the RETURNING overlay go, with the durations of the hero. @returns {() => void} cancel */
export function finishPortalReturn({ tone = null } = {}) {
  const { screen, mark } = parts();
  const reduced = reducedMotion();
  const cleanupMs = reduced ? PORTAL_TRANSITION.returnCleanupReducedMs : PORTAL_TRANSITION.returnCleanupMs;
  const timers = [
    window.setTimeout(() => screen?.classList.add('hidden'), reduced ? PORTAL_TRANSITION.returnRevealReducedMs : PORTAL_TRANSITION.returnRevealMs),
    window.setTimeout(() => {
      document.body.classList.remove('is-returning');
      if (mark) mark.textContent = 'LUMINOMORPHISM';
    }, cleanupMs),
  ];
  // The tone stays until the overlay has faded: the light does not turn cyan on its way out.
  if (tone) timers.push(window.setTimeout(() => document.body.classList.remove(toneClass(tone)), cleanupMs + PORTAL_TRANSITION.overlayFadeMs));
  return () => timers.forEach((timer) => window.clearTimeout(timer));
}

/**
 * The transition of an observatory opened from the Atlas (card, map) with a tone of its own (registry:
 * portalTransition.tone). One owner: the module controller. The text is never over the observatory: it fades before the
 * stage appears and comes after the stage has gone.
 * LOT 90: the curtain (text included) also stays until the observatory has its first view, or firstViewMaxMs.
 */
export function createAtlasTransition() {
  let cancelReturn = null;
  let enterTimer = 0;
  let settleEnter = null;
  let shownTone = null;
  let viewController = null; // the wait for the first view
  let generation = 0; // a wait that ends after another step of the transition does nothing more
  let flight = null; // LOT 99: only with flightWanted()
  let flightPromise = null;
  let flightTimer = 0;
  const body = () => document.body.classList;
  function dropFlight() {
    window.clearTimeout(flightTimer);
    flightPromise = null;
    flight?.dispose();
    flight = null;
    body().remove('portal-flight-clear', 'portal-flight-skip');
  }
  function startFlight() {
    const host = parts().screen;
    if (!host) return;
    const startedAt = performance.now(); // LOT 103b: the click (the flight's watchdog counts from it)
    const pending = import('./sun-flight.js').then(({ createSunFlight }) => {
      if (flightPromise !== pending) return null; // left or replaced meanwhile
      // LOT 100b: the ENTERING text goes when the flight turns towards the Sun (never over it), not at arrival.
      const created = createSunFlight({
        host, startedAt,
        onTextOut: () => { if (flight === created && body().contains('is-exiting')) body().add('portal-mark-off', 'portal-flight-clear'); },
        // LOT 103b: a skip takes the text away at once (no fade over the page's drawing)
        onSkip: () => { if (flight === created && body().contains('is-exiting')) body().add('portal-mark-off', 'portal-flight-clear', 'portal-flight-skip'); },
      });
      flight = created;
      return flight;
    }).catch((error) => { console.warn('[Luminomorphism] Sun flight unavailable; plain transition.', error); return null; });
    flightPromise = pending;
  }
  const wait = (ms) => new Promise((resolve) => {
    settleEnter = resolve;
    enterTimer = window.setTimeout(() => { settleEnter = null; resolve(true); }, ms);
  });
  function useTone(tone) {
    if (shownTone && shownTone !== tone) body().remove(toneClass(shownTone));
    shownTone = tone;
  }
  function cancelWait() {
    generation += 1;
    viewController?.abort();
    viewController = null;
    window.clearTimeout(enterTimer);
    const settle = settleEnter;
    settleEnter = null;
    settle?.(false);
  }
  return Object.freeze({
    /** @returns {Promise<boolean>} true: open the observatory now; false: cancelled */
    enter(observatory, tone) {
      cancelWait();
      cancelReturn?.();
      cancelReturn = null;
      body().remove('is-returning', 'portal-mark-off');
      useTone(tone);
      if (flightPromise) dropFlight();
      if (flightWanted(observatory)) startFlight();
      return wait(beginPortalEnter(observatory, { tone }));
    },
    /**
     * The observatory runs behind the overlay: its first view is waited for, then the text goes first.
     * @param {(signal: AbortSignal) => Promise<unknown>} [firstView]
     */
    async beforeReveal(firstView = null) {
      if (!body().contains('is-exiting')) return; // a deep link: no overlay
      if (firstView) {
        const mine = generation;
        const controller = new AbortController();
        viewController = controller;
        await Promise.race([
          firstView(controller.signal).catch((error) => { console.warn('[Luminomorphism] First view check failed.', error); }),
          wait(PORTAL_TRANSITION.firstViewMaxMs),
        ]);
        if (mine !== generation) return; // closed or left meanwhile
        controller.abort();
        viewController = null;
        window.clearTimeout(enterTimer);
        settleEnter = null;
      }
      if (flightPromise) { // LOT 99: the final frame of the flight; LOT 100b: the flight arrives on it (the text has gone)
        const mine = generation;
        const shown = await flightPromise;
        if (mine !== generation) return;
        await shown?.showFinal(document.querySelector('iframe.atlas-observatory-frame'));
        if (mine !== generation) return;
      }
      body().add('portal-mark-off');
      await wait(reducedMotion() ? 0 : PORTAL_TRANSITION.markFadeMs);
      if (flightPromise) flightTimer = window.setTimeout(dropFlight, FLIGHT_DISPOSE_AFTER_REVEAL_MS);
    },
    /** The stage starts to fade: the light is behind it, the text waits. */
    beginReturn(tone) {
      cancelWait();
      if (flightPromise) dropFlight();
      useTone(tone);
      body().add('portal-mark-off');
      showPortalReturn({ tone });
      body().remove('is-exiting');
    },
    /** The stage is gone: the text and the hero's timings. */
    finishReturn(tone) {
      body().remove('portal-mark-off');
      cancelReturn?.();
      cancelReturn = finishPortalReturn({ tone });
    },
    /** Ends whatever is shown, at once. */
    dispose() {
      cancelWait();
      if (flightPromise) dropFlight();
      cancelReturn?.();
      cancelReturn = null;
      if (!shownTone) return;
      body().remove('is-exiting', 'is-returning', 'portal-mark-off', toneClass(shownTone));
      shownTone = null;
      parts().screen?.classList.add('hidden');
    },
  });
}
