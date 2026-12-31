// TOUR-FIX-01: the size a recording needs, checked before it starts and watched while it runs. A recording of 31 December had the
// window made smaller by Edge's sharing bar after the modules were laid out: two of them kept the old size, with black beside them.
//   - the stage must be exactly the clip's size in physical pixels, and stay so for STABLE_MS, before the preroll begins;
//   - after the preroll the page inside every mounted iframe must have the size of its slot;
//   - a change of size during the recording is written in the run report.
// The size also decides the 0.25 s pauses at the ends of the opacity transitions: with the bar the stage is 1832x1030, its edges between
// pixels, and Edge 159's capture refuses the frames drawn there ("FpsRateLimited") for about 250 ms; at 1920x1080 it does not (README).
export const SIZE_LIMITS = Object.freeze({ stableMs: 1000, limitMs: 10000 });
const text = (s) => (s ? `${s.width}x${s.height}` : 'unknown');
export const sameSize = (a, b) => Boolean(a && b) && a.width === b.width && a.height === b.height;

/** The physical pixels an element covers on the screen. */
export function physicalSize(el, win = window) {
  const r = el.getBoundingClientRect(); const k = win.devicePixelRatio || 1;
  return { width: Math.round(r.width * k), height: Math.round(r.height * k) };
}

/**
 * Waits until every size that read() gives ({ stage, capture }: { width, height } or null) is `expected`, without a break for
 * stableMs. -> { ok, found, waitedMs }: ok false after limitMs, with the sizes found then.
 */
export async function waitForSize({ read, expected, limits = SIZE_LIMITS, now = () => performance.now(), next = () => new Promise((r) => { setTimeout(r, 50); }), onStep = () => {} }) {
  const began = now(); let since = null;
  for (;;) {
    const found = read(); const t = now(); const right = Object.values(found).every((s) => sameSize(s, expected));
    if (!right) since = null; else if (since === null) since = t;
    if (since !== null && t - since >= limits.stableMs) return { ok: true, found, waitedMs: Math.round(t - began) };
    if (t - began >= limits.limitMs) return { ok: false, found, waitedMs: Math.round(t - began) };
    onStep(found); await next();
  }
}

/** Why nothing is recorded, and what to do: for the screen. */
export function sizeRefusal({ found, expected }) {
  const portrait = expected.height > expected.width;
  return [`Not recorded: the picture is ${text(found.stage)} pixels${found.capture && !sameSize(found.capture, found.stage) ? ` (captured ${text(found.capture)})` : ''}, it must be ${text(expected)}.`,
    `1. The screen: ${portrait ? 'turned (Portrait), 1080 x 1920' : '1920 x 1080'} in Windows Settings > Display.`,
    '2. Edge in full screen: F11, and nothing over it (close DevTools).',
    '3. The page zoom: 80 % with Windows scaling at 125 %, 67 % at 150 %, 100 % at 100 %.',
    'Then press Record again. The pre-flight stays valid for 30 minutes.'].join('\n');
}

/** What is wrong with the pages inside the slots: [{ module, slot, page }] (CSS px) -> one sentence for each that differs. */
export function viewportProblems(rows) {
  return rows.filter((r) => !sameSize(r.slot, r.page)).map((r) => `${r.module}: its page is ${text(r.page)}, its place ${text(r.slot)}`);
}

/** Keeps the changes of size of a run: look(t, size) as often as wanted, report() at the end. */
export function createSizeLog(expected) {
  let last = expected; const changes = [];
  return Object.freeze({
    look(t, size) { if (sameSize(size, last)) return false; last = size; changes.push({ t: t === null ? null : Number(t.toFixed(2)), size: text(size) }); return true; },
    /** captured: the size of the recorded picture; stopped: the sharing ended before the clip did. */
    report: ({ captured = null, stopped = false } = {}) => ({ expected: text(expected), captured: text(captured), stopped, kept: changes.length === 0 && !stopped && (!captured || sameSize(captured, expected)), changes: changes.slice() }),
  });
}

/** For the screen, after a recording whose size did not hold. */
export function sizeWarning({ expected, captured, stopped, changes }) {
  return ['Do not use this clip: record again.', stopped ? 'The sharing of the tab was stopped during the recording.' : `The picture did not stay at ${expected} (captured ${captured}).`,
    ...changes.map((c) => `At ${c.t ?? '?'} s: ${c.size}.`)].join('\n');
}
