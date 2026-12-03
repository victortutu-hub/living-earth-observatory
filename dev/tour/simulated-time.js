// LOT 67: simulated time, for development only (?at=2027-01-02T15:00Z on tour.html). A run with it says SIMULATED TIME on every
// frame and in every caption, and its files carry "-simulated" in their name; a marker inside the WebM keeps the export from
// making a final file even if the recording is renamed.
export const SIMULATED_LABEL = 'SIMULATED TIME';
export const SIMULATED_SUFFIX = '-simulated';
export const SIMULATED_MARKER = 'LUMI-TOUR-SIMULATED-TIME';
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?Z$/;

/** The Date of `?at=`, or null without it; a malformed one throws (never a silent return to the real time). */
export function simulatedTime(search, param = 'at') {
  const text = new URLSearchParams(search || '').get(param);
  if (text === null) return null;
  const date = new Date(ISO.test(text) ? text : NaN);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 16) !== text.slice(0, 16)) throw new Error(`${param}: expected YYYY-MM-DDTHH:MM[:SS]Z, got ${text}`);
  return date;
}

/** An EBML Void element carrying the marker: players and FFmpeg skip it; appended to the recorded WebM. */
export function markerBytes(date) {
  const text = new TextEncoder().encode(`${SIMULATED_MARKER} ${date.toISOString()}`);
  return Uint8Array.from([0xec, 0x40 | (text.length >> 8), text.length & 0xff, ...text]);
}

/** What the export may do with a file: { simulated }, or a refusal (throws). `tail`: the last bytes of the file. */
export function exportPolicy(name, tail) {
  const marked = new TextDecoder('latin1').decode(tail).includes(SIMULATED_MARKER);
  const named = name.replace(/\.(webm|mp4)$/i, '').split('-').includes('simulated');
  if (marked && !named) throw new Error(`this recording was made with simulated time: no final file is made from it (its name must keep "${SIMULATED_SUFFIX}")`);
  return { simulated: named || marked };
}
