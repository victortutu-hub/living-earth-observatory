// HIM-FIX-01: Living Himalaya inside the Atlas frame keeps the address in step with the selected summit.
//   - a user's choice (summit list, marker, Close) is told to the Atlas, which writes #living-himalaya[/<summit>];
//   - Back / Forward in the Atlas come back as a request to show that summit (or the overview).
// Selections made by code (the initial ?focus=, the tour, the debug API) are not reported. Outside a frame, or not
// embedded in the Atlas, nothing is sent and nothing is listened to. The listener belongs to the app's signal.
import { OBSERVATORY_FOCUS_MESSAGE, OBSERVATORY_SET_FOCUS_MESSAGE, readFocusMessage } from '../core/observatory/observatory-messages.js';

export const HIMALAYA_OBSERVATORY_ID = 'living-himalaya';

/**
 * @param {{ win: Window, embedded: boolean, signal: AbortSignal, isPeak: (id: string) => boolean,
 *   activeId: () => string|null, select: (id: string) => void, overview: () => void }} options
 * @returns {{ linked: boolean, report: (focus: string|null) => boolean }}
 */
export function createHimalayaFocusLink({ win, embedded, signal, isPeak, activeId, select, overview }) {
  const parent = embedded && win.parent && win.parent !== win ? win.parent : null;
  const alive = () => !signal?.aborted;
  if (parent) {
    win.addEventListener('message', (event) => {
      const read = readFocusMessage(event, {
        type: OBSERVATORY_SET_FOCUS_MESSAGE, id: HIMALAYA_OBSERVATORY_ID, origin: win.location.origin, source: parent, isValidFocus: isPeak,
      });
      if (!read || !alive() || read.focus === activeId()) return;
      if (read.focus) select(read.focus);
      else overview();
    }, { signal });
  }
  return Object.freeze({
    linked: Boolean(parent),
    report(focus) {
      if (!parent || !alive()) return false;
      if (focus !== null && !isPeak(focus)) return false;
      parent.postMessage({ type: OBSERVATORY_FOCUS_MESSAGE, id: HIMALAYA_OBSERVATORY_ID, focus }, win.location.origin);
      return true;
    },
  });
}
