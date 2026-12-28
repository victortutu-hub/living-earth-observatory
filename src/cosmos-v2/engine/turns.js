// COS-V2-17b: work too long for one frame, done in slices of a few milliseconds, the page free to draw between them. NOT DEPLOYED (the engine of Living Cosmos v2).
/** One piece of work, one owner: `await pause()` goes on at once while the slice lasts, else after the page had its turn (force: always), one of those who wait at a time; end() when the work is over or has failed. */
export function createTurns({ ms = 5, now = () => performance.now() } = {}) {
  const channel = new MessageChannel(); const waiting = []; let from = now(); let ended = false; const next = () => channel.port2.postMessage(0);
  channel.port1.onmessage = () => { from = now(); waiting.shift()?.(); if (waiting.length) next(); };
  return {
    get over() { return !ended && now() - from >= ms; },
    pause(force = false) { return ended || !(force || waiting.length || now() - from >= ms) ? Promise.resolve() : new Promise((r) => { waiting.push(r); if (waiting.length === 1) next(); }); },
    end() { ended = true; channel.port1.close(); for (const r of waiting.splice(0)) r(); },
  };
}
