// LOT 59: the tour clock = the position of the score in an AudioContext (ctx.currentTime - start), sample-accurate.
// Not an HTMLAudioElement (its currentTime is coarse) and not a frame count (frames drop; the music does not).
// Suspending the context stops the clock with the sound, so a pause cannot drift.
// The WAV is fetched from the local dev/tour/audio/ (a development asset read by the dev page, not a data feed:
// the documented exception to the shared request runtime).

export function createAudioClock({ url, AudioContextCtor = globalThis.AudioContext, fetchImpl = (u) => globalThis.fetch(u) } = {}) {
  let ctx = null;
  let buffer = null;
  let source = null;
  let startAt = null;
  let ended = null;
  let silence = null;
  let recording = null; // LOT 63: MediaStreamAudioDestinationNode
  let closed = false;

  return Object.freeze({
    /** Decodes the score; returns its duration, sample rate and channels. */
    async load() {
      ctx = new AudioContextCtor();
      const response = await fetchImpl(url);
      if (!response.ok) throw new Error(`score ${url}: HTTP ${response.status}`);
      buffer = await ctx.decodeAudioData(await response.arrayBuffer());
      return { durationSec: buffer.duration, sampleRate: buffer.sampleRate, channels: buffer.numberOfChannels };
    },
    /** Starts the score `leadSec` from now; the clock reads 0 at that instant (negative before). */
    async start(leadSec = 0.15) {
      if (!buffer) throw new Error('score not loaded');
      if (startAt !== null) throw new Error('score already started');
      await ctx.resume();
      source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      if (recording) source.connect(recording);
      startAt = ctx.currentTime + leadSec;
      ended = new Promise((resolve) => { source.onended = resolve; });
      source.start(startAt);
      return startAt;
    },
    /** LOT 63: the score as a MediaStream for the recording (call before start()). */
    async recordingStream() {
      if (!ctx || startAt !== null) throw new Error('recording stream: after load, before start');
      await ctx.resume(); // a suspended context sends no samples and the recorder would never start
      if (!recording) {
        recording = ctx.createMediaStreamDestination();
        // Digital silence, always on: a destination with no input sends nothing (the recorder would wait before the
        // score, and the sound track would end with it, before the silent tail).
        silence = ctx.createConstantSource();
        silence.offset.value = 0;
        silence.connect(recording);
        silence.start();
      }
      return recording.stream;
    },
    /** Seconds of score played (null before start). */
    now() {
      return startAt === null || !ctx ? null : ctx.currentTime - startAt;
    },
    /**
     * LOT 74: the score time at a frame's timestamp (performance.now() ms, e.g. the requestAnimationFrame time), from the context's
     * output timestamp: smooth from frame to frame (currentTime moves by whole audio buffers). Same origin as now() up to the
     * device's output latency. For what moves on screen (typing, roll); the cuts keep now().
     */
    at(perfMs) {
      if (startAt === null || !ctx) return null;
      const ts = ctx.getOutputTimestamp?.();
      if (!ts || !Number.isFinite(ts.contextTime) || !Number.isFinite(ts.performanceTime) || ts.performanceTime <= 0) return ctx.currentTime - startAt;
      return ts.contextTime + (perfMs - ts.performanceTime) / 1000 - startAt;
    },
    get durationSec() { return buffer?.duration ?? null; },
    get ended() { return ended; },
    get context() { return ctx; },
    /** Output latency of the device (s), when the browser reports it: the sound heard lags the clock by this much. */
    get outputLatencySec() { return ctx?.outputLatency ?? ctx?.baseLatency ?? null; },
    pause: () => ctx?.suspend(),
    resume: () => ctx?.resume(),
    async stop() {
      if (closed) return;
      closed = true;
      try { source?.stop(); } catch { /* not started */ }
      source?.disconnect();
      silence?.stop();
      silence?.disconnect();
      await ctx?.close();
    },
  });
}

/** A clock driven by hand, for tests and dry runs. */
export function createManualClock({ durationSec }) {
  let t = null;
  return Object.freeze({
    load: async () => ({ durationSec, sampleRate: null, channels: null }),
    start: async () => { t = 0; return 0; },
    now: () => t,
    at: () => t,
    set: (value) => { t = value; },
    advance: (dt) => { t += dt; },
    durationSec,
    pause: async () => {},
    resume: async () => {},
    stop: async () => {},
  });
}
