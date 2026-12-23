import { createObservatoryModuleHost } from '../core/observatory/module-host.js';
import {
  ENTER_MESSAGE_OPTIONAL_KEYS, ENTER_MESSAGE_REQUIRED_KEYS, OBSERVATORY_ENTER_MESSAGE, OBSERVATORY_FOCUS_MESSAGE, OBSERVATORY_SET_FOCUS_MESSAGE, readFocusMessage, validateObservatoryTime,
} from '../core/observatory/observatory-messages.js';
import { platformRegistry } from '../core/platform-registry.js';
import { createLivingEarthAtlasModule } from '../earth/living-earth-atlas-module.js';
import { createLivingProteinAtlasModule } from '../protein/living-protein-atlas-module.js';
import { createLivingHimalayaAtlasModule } from '../himalaya/living-himalaya-atlas-module.js';
import { createAtlasTransition } from '../gateway/portal-transition.js'; // LOT 89
import { createLivingSunAtlasModule } from '../sun/living-sun-atlas-module.js'; // LOT 85 (in development)

const HISTORY_KEY = '__lumiMountedObservatory';
// Set on a child entry pushed from its parent's entry (Earth -> Himalaya):
// Return can then go back one entry instead of replacing it.
const FROM_PARENT_KEY = '__lumiFromParent';
// LOT 90: set on a child opened from its own Atlas card; Return goes back to the Atlas, not to its parent.
const FROM_ATLAS_KEY = '__lumiFromAtlas';
export { OBSERVATORY_ENTER_MESSAGE };
const TIME_KEY = '__lumiTime';
// HIM-FIX-01: entries pushed by the mounted observatory's own focus changes (a summit selected or closed) above its
// mount entry. Return leaves all of them at once; Back / Forward walk through them.
const FOCUS_STEPS_KEY = '__lumiFocusSteps';
const EXIT_DURATION_MS = 520;

function delay(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/**
 * Deep link (LOT 7): what a location hash asks for, without side effects.
 *   { action: 'enter', observatory, focus }  a mountable observatory (route + adapter)
 *   { action: 'focus-card', observatory }    a known observatory that cannot mount here
 *   { action: 'none' }                       empty, malformed, a section anchor or unknown
 * `canMount(id)` is the same check enter() uses. `#<id>/<focus>` (Himalaya
 * LOT 1) carries an optional focus; `isValidFocus(id, focus)` decides, and an
 * unknown focus is ignored (focus: null), never an error.
 */
export function resolveObservatoryHash(hash, { getObservatory, canMount, isValidFocus = () => false }) {
  let value = '';
  try {
    value = decodeURIComponent(String(hash || '').replace(/^#/, '')).trim();
  } catch (_) {
    return { action: 'none' };
  }
  const slash = value.indexOf('/');
  const id = slash === -1 ? value : value.slice(0, slash);
  const rawFocus = slash === -1 ? '' : value.slice(slash + 1);
  const observatory = id ? getObservatory(id) : null;
  if (!observatory) return { action: 'none' };
  if (canMount(id)) {
    return { action: 'enter', observatory, focus: rawFocus && isValidFocus(id, rawFocus) ? rawFocus : null };
  }
  return { action: 'focus-card', observatory };
}

export function observatoryHash(id, focus = null) {
  return focus ? `#${id}/${focus}` : `#${id}`;
}

/**
 * A request from the mounted observatory's frame to open one of its children
 * (Earth summit marker -> Living Himalaya). Accepted only when every check
 * holds; returns { id, focus } or null:
 *   - same origin as the host page;
 *   - sent by the active observatory's iframe window (event.source);
 *   - a plain object with exactly the keys type, id, focus;
 *   - type is OBSERVATORY_ENTER_MESSAGE;
 *   - id is a child of the active observatory and canMount(id);
 *   - focus is valid for that child (isValidFocus).
 */
export function acceptObservatoryMessage(event, { origin, activeSource, activeId, getObservatory, canMount, isValidFocus, now = new Date() }) {
  if (!event || event.origin !== origin) return null;
  if (!activeSource || event.source !== activeSource) return null;
  const data = event.data;
  if (!data || typeof data !== 'object' || Array.isArray(data) || Object.getPrototypeOf(data) !== Object.prototype) return null;
  const keys = Object.keys(data);
  const allowed = [...ENTER_MESSAGE_REQUIRED_KEYS, ...ENTER_MESSAGE_OPTIONAL_KEYS];
  if (keys.some((key) => !allowed.includes(key))) return null;
  if (ENTER_MESSAGE_REQUIRED_KEYS.some((key) => !keys.includes(key))) return null;
  const { type, id, focus } = data;
  if (type !== OBSERVATORY_ENTER_MESSAGE || typeof id !== 'string' || typeof focus !== 'string') return null;
  if (!activeId || getObservatory(id)?.parent !== activeId) return null;
  if (!canMount(id) || !isValidFocus(id, focus)) return null;
  let time = null;
  if (keys.includes('time')) {
    time = validateObservatoryTime(data.time, now);
    if (!time) return null; // present but invalid (including null): the whole message is refused
  }
  return { id, focus, time };
}

export function initObservatoryModuleController({
  getPortalRenderer,
  adapters = [createLivingEarthAtlasModule(), createLivingProteinAtlasModule(), createLivingHimalayaAtlasModule(), createLivingSunAtlasModule()],
} = {}) {
  const stage = document.getElementById('observatoryStage');
  const mount = document.getElementById('observatoryMount');
  const returnButton = document.getElementById('observatoryReturn');
  const status = document.getElementById('observatoryMountStatus');
  if (!stage || !mount || !returnButton || !status) return null;

  const moduleHost = createObservatoryModuleHost({
    registry: platformRegistry,
    adapters,
  });
  // One source for "can this observatory be mounted here": it has a public
  // route and one of the adapters given to the host. Used by enter() and by
  // the deep link.
  const mountableIds = new Set(adapters.map((adapter) => adapter?.id).filter(Boolean));
  const canMount = (id) => mountableIds.has(id) && Boolean(platformRegistry.getObservatory(id)?.route);
  // Focus values are declared by each adapter (Himalaya peak ids, Earth region).
  const adapterById = new Map(adapters.filter((adapter) => adapter?.id).map((adapter) => [adapter.id, adapter]));
  const isValidFocus = (id, focus) => typeof focus === 'string' && focus.length > 0
    && adapterById.get(id)?.acceptsFocus?.(focus) === true;
  let activeId = null;
  let closingPromise = null;
  // LOT 89: observatories with a tone (Living Sun; LOT 90: Living Himalaya) run the hero's portal transition from the Atlas too.
  const transition = createAtlasTransition();
  const toneOf = (id) => platformRegistry.getObservatory(id)?.portalTransition?.tone || null;
  let enteringId = null;
  // A module closed before is 'destroyed' and not available, so its next opening from a card leaves the Atlas for the
  // standalone page. With a tone it opens here again: start() makes a new module context (the destroyed one stays so).
  // The observatories without a tone keep that behaviour (LOT 89 leaves Earth and Protein unchanged).
  const isAvailable = (id) => { const { available, lifecycle } = moduleHost.snapshot(id); return Boolean(available) || (Boolean(toneOf(id)) && lifecycle === 'destroyed'); };
  // Bumped by every switch or close; an older switch resuming after an await stops.
  let switchToken = 0;

  function setStatus(message) {
    status.textContent = message;
  }

  async function close({ restoreHistory = false } = {}) {
    if (closingPromise) return closingPromise;
    if (!activeId) return null;
    const closingId = activeId;
    const tone = toneOf(closingId);
    closingPromise = (async () => {
      if (tone) transition.beginReturn(tone);
      stage.classList.add('is-exiting');
      await delay(window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 60 : EXIT_DURATION_MS);
      await moduleHost.destroy(closingId, 'atlas-observatory-close');
      mount.replaceChildren();
      stage.hidden = true;
      stage.classList.remove('is-visible', 'is-exiting');
      document.body.classList.remove('has-mounted-observatory');
      activeId = null;
      const renderer = getPortalRenderer?.();
      renderer?.setSuspended?.(false);
      renderer?.resetInteraction?.();
      if (tone) transition.finishReturn(tone);
      else document.getElementById('loadingScreen')?.classList.add('hidden');
      if (restoreHistory && history.state?.[HISTORY_KEY]) history.back();
      return moduleHost.snapshot(closingId);
    })().finally(() => { closingPromise = null; });
    return closingPromise;
  }

  async function enter(observatory, { focus = null, time = null, timeNote = null, historyMode = 'push', fromParent = false, fromAtlas = false } = {}) {
    // Refused before any history entry or stage change: a planned observatory
    // (no route) or one without an adapter would otherwise mount an empty stage.
    if (!observatory?.id || !canMount(observatory.id)) {
      console.warn(`[Luminomorphism] ${observatory?.title || observatory?.id || 'Observatory'} cannot be mounted here (no route or no module adapter).`);
      return false;
    }
    if (!isAvailable(observatory.id)) return false;
    if (activeId) return true;
    activeId = observatory.id;
    stage.hidden = false;
    stage.classList.remove('is-exiting');
    document.body.classList.add('has-mounted-observatory');
    getPortalRenderer?.()?.setSuspended?.(true);
    setStatus(`Initializing ${observatory.title} Observatory`);
    const validFocus = isValidFocus(activeId, focus) ? focus : null;
    const validTime = validateObservatoryTime(time);
    writeHistory(historyMode, activeId, validFocus, fromParent, validTime, fromAtlas);

    try {
      // LOT 92a: `curtain` - the ENTERING overlay covers the page: Living Protein then shows no entry title of its own.
      await moduleHost.start(activeId, { mount, focus: validFocus, time: validTime, timeNote, curtain: document.body.classList.contains('is-exiting') });
      if (toneOf(observatory.id)) {
        const { firstView } = adapterById.get(observatory.id);
        await transition.beforeReveal(firstView ? (signal) => firstView(mount, signal) : null); // LOT 90: the curtain waits for it
        if (activeId !== observatory.id || closingPromise) return true; // closed meanwhile
      }
      stage.classList.add('is-visible');
      setStatus('');
      document.getElementById('loadingScreen')?.classList.add('hidden');
      return true;
    } catch (error) {
      console.error(`[Luminomorphism] ${observatory.title} dynamic mount failed.`, error);
      setStatus(`${observatory.title} could not be initialized`);
      await close({ restoreHistory: true });
      return true;
    }
  }

  // The scene time travels in history.state (never in the hash): Back/Forward
  // keep it, a reload or a shared link opens the child on "now".
  function writeHistory(mode, id, focus, fromParent, time = null, fromAtlas = false) {
    if (mode === 'none') return;
    const { [FROM_PARENT_KEY]: _from, [FROM_ATLAS_KEY]: _atlas, [TIME_KEY]: _time, [FOCUS_STEPS_KEY]: _steps, ...base } = history.state || {};
    const state = { ...base, [HISTORY_KEY]: id, ...(fromParent ? { [FROM_PARENT_KEY]: true } : {}), ...(fromAtlas ? { [FROM_ATLAS_KEY]: true } : {}), ...(time ? { [TIME_KEY]: time } : {}) };
    if (mode === 'replace') history.replaceState(state, '', observatoryHash(id, focus));
    else history.pushState(state, '', observatoryHash(id, focus));
  }

  /**
   * Replace the mounted observatory with another one in the same stage.
   * history: 'push' (one new entry), 'replace' (the current entry) or 'none'
   * (popstate already moved the history). It never creates other entries.
   */
  async function switchTo(id, { focus = null, time = null, history: historyMode = 'replace', fromParent = false } = {}) {
    const observatory = platformRegistry.getObservatory(id);
    if (!observatory || !canMount(id)) {
      console.warn(`[Luminomorphism] ${observatory?.title || id} cannot be mounted here (no route or no module adapter).`);
      return false;
    }
    if (!activeId) return enter(observatory, { focus, time, historyMode, fromParent });
    if (activeId === id) return true;
    const validFocus = isValidFocus(id, focus) ? focus : null;
    const validTime = validateObservatoryTime(time);
    const token = ++switchToken;
    const previousId = activeId;
    activeId = id;
    writeHistory(historyMode, id, validFocus, fromParent, validTime);
    setStatus(`Initializing ${observatory.title} Observatory`);
    stage.classList.remove('is-visible');
    await moduleHost.destroy(previousId, 'atlas-observatory-switch');
    if (token !== switchToken) return false;
    mount.replaceChildren();
    try {
      await moduleHost.start(id, { mount, focus: validFocus, time: validTime });
      if (token !== switchToken) return false;
      stage.classList.add('is-visible');
      setStatus('');
      return true;
    } catch (error) {
      if (token !== switchToken) return false;
      console.error(`[Luminomorphism] ${observatory.title} dynamic mount failed.`, error);
      setStatus(`${observatory.title} could not be initialized`);
      return false;
    }
  }

  // Back to the mount entry and one more: history.back() when no focus entry was pushed (as before HIM-FIX-01).
  function leaveMountedEntries() {
    const steps = history.state?.[HISTORY_KEY] === activeId ? Number(history.state?.[FOCUS_STEPS_KEY]) || 0 : 0;
    if (steps > 0) history.go(-(steps + 1));
    else history.back();
  }

  function onReturn() {
    const observatory = activeId ? platformRegistry.getObservatory(activeId) : null;
    if (observatory?.parent) {
      // A child returns to its parent: one step back when it was pushed from
      // the parent's entry, otherwise (deep link) the parent replaces the
      // current entry. Opened from its Atlas card (LOT 90) it returns there.
      if (history.state?.[HISTORY_KEY] === activeId && (history.state?.[FROM_PARENT_KEY] || history.state?.[FROM_ATLAS_KEY])) leaveMountedEntries();
      else void switchTo(observatory.parent, { focus: adapterById.get(activeId)?.parentFocus || null, history: 'replace' });
      return;
    }
    if (history.state?.[HISTORY_KEY]) leaveMountedEntries();
    else close();
  }

  // HIM-FIX-01: the focus in the address of the active observatory (#<id>/<focus>), null when none or not valid.
  function addressFocus() {
    const link = resolveObservatoryHash(window.location.hash, { getObservatory: (id) => platformRegistry.getObservatory(id), canMount, isValidFocus });
    return link.action === 'enter' && link.observatory.id === activeId ? link.focus : null;
  }

  // HIM-FIX-01: Back / Forward inside the same observatory: its frame is told which focus the address now names.
  function sendFocusToFrame(focus) {
    const frameWindow = mount.querySelector?.('iframe')?.contentWindow;
    frameWindow?.postMessage?.({ type: OBSERVATORY_SET_FOCUS_MESSAGE, id: activeId, focus }, window.location.origin);
  }

  // HIM-FIX-01: the active frame selected a focus (or closed it): one new entry #<id>/<focus> (or #<id>), same state.
  function onFocusMessage(event) {
    if (!activeId || closingPromise) return false;
    const read = readFocusMessage(event, {
      type: OBSERVATORY_FOCUS_MESSAGE, id: activeId, origin: window.location.origin,
      source: mount.querySelector?.('iframe')?.contentWindow || null, isValidFocus: (focus) => isValidFocus(activeId, focus),
    });
    if (!read) return false;
    if (read.focus === addressFocus()) return true;
    const state = history.state?.[HISTORY_KEY] === activeId
      ? { ...history.state, [FOCUS_STEPS_KEY]: (Number(history.state[FOCUS_STEPS_KEY]) || 0) + 1 }
      : { ...(history.state || {}), [HISTORY_KEY]: activeId, [FOCUS_STEPS_KEY]: 1 };
    history.pushState(state, '', observatoryHash(activeId, read.focus));
    return true;
  }

  function onPopState() {
    if (!activeId) return;
    const target = history.state?.[HISTORY_KEY];
    if (!target) {
      switchToken += 1;
      close();
      return;
    }
    if (target === activeId) {
      sendFocusToFrame(addressFocus()); // HIM-FIX-01
      return;
    }
    const link = resolveObservatoryHash(window.location.hash, {
      getObservatory: (id) => platformRegistry.getObservatory(id),
      canMount,
      isValidFocus,
    });
    void switchTo(target, { focus: link.observatory?.id === target ? link.focus : null, time: history.state?.[TIME_KEY] || null, history: 'none' });
  }

  function onMessage(event) {
    if (event?.data?.type === OBSERVATORY_FOCUS_MESSAGE) { onFocusMessage(event); return; }
    const frame = mount.querySelector?.('iframe');
    const request = acceptObservatoryMessage(event, {
      origin: window.location.origin,
      activeSource: frame?.contentWindow || null,
      activeId,
      getObservatory: (id) => platformRegistry.getObservatory(id),
      canMount,
      isValidFocus,
    });
    if (!request) return;
    // The parent's entry is marked with its focus on this region, so Back
    // shows the same view again (Earth on the Himalaya, peaks layer on).
    const parentFocus = adapterById.get(request.id)?.parentFocus || null;
    if (history.state?.[HISTORY_KEY] === activeId && isValidFocus(activeId, parentFocus)) {
      history.replaceState(history.state, '', observatoryHash(activeId, parentFocus));
    }
    void switchTo(request.id, { focus: request.focus, time: request.time, history: 'push', fromParent: true });
  }

  function resolveLinkedObservatory(link) {
    if (!link || link.target === '_blank' || link.hasAttribute('download')) return null;
    const destination = new URL(link.getAttribute('href'), window.location.href);
    return platformRegistry.observatories.find((candidate) => {
      if (!candidate.route) return false;
      if (candidate.canonicalRoute) { // HIM-FIX-01: #<id> on this page is the observatory's public route
        const canonical = new URL(candidate.canonicalRoute, window.location.href);
        if (destination.origin === canonical.origin && destination.pathname === canonical.pathname && destination.hash === canonical.hash) return true;
      }
      const route = new URL(candidate.route, window.location.href);
      return destination.origin === route.origin && destination.pathname === route.pathname;
    }) || null;
  }

  function onAtlasRouteClick(event) {
    if (
      event.defaultPrevented ||
      (event.button != null && event.button !== 0) ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) return;

    const link = event.target.closest?.('a[href]');
    const observatory = resolveLinkedObservatory(link);
    if (!observatory || !isAvailable(observatory.id)) return;

    event.preventDefault();
    const tone = toneOf(observatory.id);
    if (tone) void enterWithTransition(observatory, tone);
    else void enter(observatory);
  }

  async function enterWithTransition(observatory, tone) {
    if (activeId || enteringId || !canMount(observatory.id)) return;
    enteringId = observatory.id;
    try {
      if (await transition.enter(observatory, tone) && !(await enter(observatory, { fromAtlas: Boolean(observatory.parent) }))) transition.dispose();
    } finally {
      enteringId = null;
    }
  }

  returnButton.addEventListener('click', onReturn);
  window.addEventListener('popstate', onPopState);
  window.addEventListener('message', onMessage);
  document.addEventListener('click', onAtlasRouteClick);
  const routeLinks = [...document.querySelectorAll('a[href]')]
    .filter((link) => Boolean(resolveLinkedObservatory(link)));
  routeLinks.forEach((link) => link.addEventListener('click', onAtlasRouteClick));

  // Deep link, read once at load (the Atlas cards are already rendered).
  function openFromHash() {
    const link = resolveObservatoryHash(window.location.hash, {
      getObservatory: (id) => platformRegistry.getObservatory(id),
      canMount,
      isValidFocus,
    });
    if (link.action === 'enter') {
      // The current entry becomes the home page, so Back / Return leave the
      // observatory with a clean URL and a reload of #id mounts it again.
      // A reload keeps history.state, which may still carry the mounted key:
      // the home entry must not, or Back would not close the observatory.
      const home = new URL(window.location.href);
      home.hash = '';
      const { [HISTORY_KEY]: _mounted, [FROM_ATLAS_KEY]: _atlas, [TIME_KEY]: droppedTime, [FOCUS_STEPS_KEY]: _steps, ...homeState } = history.state || {};
      history.replaceState(homeState, '', home.href);
      // A reload does not restore a parent's scene time: the child opens on
      // "now" and says so.
      void enter(link.observatory, { focus: link.focus, timeNote: droppedTime ? 'not-restored' : null });
    } else if (link.action === 'focus-card') {
      // Not mountable (e.g. planned): stay home, bring its card into view.
      // A tab opened in the background does not scroll reliably, so the
      // scroll waits for the first time the page becomes visible.
      const focusCard = () => {
        const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        const card = [...document.querySelectorAll('[data-observatory-id]')]
          .find((element) => element.dataset.observatoryId === link.observatory.id);
        card?.scrollIntoView?.({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
      };
      if (document.hidden) {
        pendingFocusListener = () => {
          if (document.hidden) return;
          document.removeEventListener('visibilitychange', pendingFocusListener);
          pendingFocusListener = null;
          focusCard();
        };
        document.addEventListener('visibilitychange', pendingFocusListener);
      } else {
        focusCard();
      }
    }
  }
  let pendingFocusListener = null;
  openFromHash();

  return Object.freeze({
    moduleHost,
    enter,
    switchTo,
    close,
    snapshot: (id = activeId || 'living-earth') => moduleHost.snapshot(id),
    async dispose() {
      returnButton.removeEventListener('click', onReturn);
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('message', onMessage);
      document.removeEventListener('click', onAtlasRouteClick);
      routeLinks.forEach((link) => link.removeEventListener('click', onAtlasRouteClick));
      if (pendingFocusListener) document.removeEventListener('visibilitychange', pendingFocusListener);
      pendingFocusListener = null;
      if (activeId) await close();
      transition.dispose();
    },
  });
}
