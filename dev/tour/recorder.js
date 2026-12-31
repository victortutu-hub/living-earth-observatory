// LOT 63: records one run of the director: this tab's picture (getDisplayMedia, cropped to the stage) and the score
// taken directly from the AudioContext (not the tab's sound), in a WebM (VP9 + Opus). Owns its tracks and its recorder.
import { SIMULATED_SUFFIX } from './simulated-time.js';

// LOT 70: captured at 60 frames/s and encoded with H.264 (by the GPU): the 30 frames/s of the final file then always find a frame of their
// own. With VP9 in software, or at 30, the capture lost 1-12 frames in 5-10 s, seen as repeats.
// LOT 75: asked for 24 Mbit/s, the encoder spent ~3.8 Mbit/s on the dark 9:16 roll (LOT 74b c5) and left fragments of the scrolling
// text behind on its 16 px block grid (stray dashes; text contrast 3.84 measured on the MP4). A constant rate is asked for, but Edge
// 158 has no videoBitrateMode (ignored; not read back) and takes videoBitsPerSecond as a ceiling: the bit rate actually spent varies
// from run to run (3.8-8.7 Mbit/s measured). What the recorder took is read back (`encoder`) and printed; the MP4 is checked.
export const CLIP = Object.freeze({ fps: 60, videoBits: 18_000_000, videoBitrateMode: 'constant', audioBits: 256_000, mimeType: 'video/webm;codecs=avc1.64002A,opus', timesliceMs: 1000 });
/** Without H.264 (no encoder in this browser): as before LOT 70. */
export const CLIP_FALLBACK = Object.freeze({ ...CLIP, fps: 30, mimeType: 'video/webm;codecs=vp9,opus' });
export const CLIP_FORMATS = Object.freeze({ '16x9': Object.freeze({ width: 1920, height: 1080 }), '9x16': Object.freeze({ width: 1080, height: 1920 }) });

/** "luminomorphism-tour-16x9-20261203-0845Z.webm" - the recording time (UTC). */
export function clipName(format, date, ext = 'webm', simulatedAt = null) {
  const s = date.toISOString();
  return `luminomorphism-tour-${format}-${s.slice(0, 10).replace(/-/g, '')}-${s.slice(11, 16).replace(':', '')}Z${simulatedAt ? SIMULATED_SUFFIX : ''}.${ext}`;
}

export function createClipRecorder({ stage, format = '16x9', win = window }) {
  const size = CLIP_FORMATS[format];
  let clip = null;
  let display = null;
  let recorder = null;
  let encoder = null; // LOT 75: what the browser's recorder took (mime type, bit rate and its mode, read back)
  const chunks = [];

  function release() {
    display?.getTracks().forEach((t) => t.stop());
    display = null;
  }
  return Object.freeze({
    /** Must be called from a click (the browser asks for the tab). */
    async capture() {
      clip = [CLIP, CLIP_FALLBACK].find((c) => win.MediaRecorder?.isTypeSupported(c.mimeType));
      if (!clip) throw new Error(`recording format not supported: ${CLIP.mimeType}`);
      display = await win.navigator.mediaDevices.getDisplayMedia({
        video: { width: { ideal: size.width }, height: { ideal: size.height }, frameRate: { ideal: clip.fps, max: clip.fps }, cursor: 'never' },
        audio: false, preferCurrentTab: true, selfBrowserSurface: 'include', surfaceSwitching: 'exclude',
      });
      const [track] = display.getVideoTracks();
      try {
        if (track.getSettings().displaySurface && track.getSettings().displaySurface !== 'browser') throw new Error('choose this tab (not a window or a screen)');
        if (win.CropTarget && track.cropTo) await track.cropTo(await win.CropTarget.fromElement(stage));
      } catch (error) { release(); throw error; }
      return track.getSettings();
    },
    /** Resolves once the recorder runs. */
    async start(audioStream) {
      const [video] = display.getVideoTracks();
      recorder = new win.MediaRecorder(new win.MediaStream([video, ...audioStream.getAudioTracks()]), { mimeType: clip.mimeType, videoBitsPerSecond: CLIP.videoBits, videoBitrateMode: CLIP.videoBitrateMode, audioBitsPerSecond: CLIP.audioBits });
      encoder = { mimeType: recorder.mimeType ?? null, videoBitsPerSecond: recorder.videoBitsPerSecond ?? null, videoBitrateMode: recorder.videoBitrateMode ?? null, asked: { videoBitsPerSecond: CLIP.videoBits, videoBitrateMode: CLIP.videoBitrateMode } };
      recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      const started = new Promise((resolve, reject) => { recorder.onstart = resolve; recorder.onerror = (e) => reject(e.error || new Error('recorder error')); });
      recorder.start(CLIP.timesliceMs);
      await started;
    },
    /** { blob, settings, stats }: stats = the capture's own frame counters, when the browser reports them. */
    async stop() {
      const [video] = display.getVideoTracks();
      const settings = video.getSettings();
      const s = video.stats;
      const stats = s ? { delivered: s.deliveredFrames, discarded: s.discardedFrames, total: s.totalFrames } : null;
      if (recorder && recorder.state !== 'inactive') {
        const stopped = new Promise((resolve) => { recorder.onstop = resolve; });
        recorder.stop();
        await stopped;
      }
      release();
      return { blob: new win.Blob(chunks, { type: 'video/webm' }), settings, stats, encoder };
    },
    dispose() { if (recorder && recorder.state !== 'inactive') recorder.stop(); release(); },
    /** LOT 74: the frame rate the capture was asked for (60 with H.264, 30 in the fallback); null before capture(). */
    get fps() { return clip?.fps ?? null; },
    /** TOUR-FIX-01: the size of the captured picture now, and whether the sharing was stopped. */
    get size() { const s = display?.getVideoTracks()[0]?.getSettings(); return s?.width ? { width: s.width, height: s.height } : null; },
    get ended() { return display?.getVideoTracks()[0]?.readyState === 'ended'; },
    /** LOT 75: the recorder's own settings once it runs (null before start()). */
    get encoder() { return encoder; },
  });
}

/** The local proxy's existing POST /convert-h264 (a conversion job, not a data feed: no shared request runtime). */
export async function convertWithProxy(blob, proxyBase, fetchImpl = (...a) => globalThis.fetch(...a)) {
  const response = await fetchImpl(`${proxyBase.replace(/\/$/, '')}/convert-h264`, { method: 'POST', headers: { 'Content-Type': 'video/webm' }, body: blob });
  if (!response.ok) {
    const info = await response.json().catch(() => null);
    throw new Error(info?.proxyError || `conversion failed (HTTP ${response.status})`);
  }
  return response.blob();
}

export function downloadBlob(blob, name, doc = document, win = window) {
  const a = doc.createElement('a');
  const url = win.URL.createObjectURL(blob);
  a.href = url; a.download = name;
  doc.body.append(a); a.click(); a.remove();
  win.setTimeout(() => win.URL.revokeObjectURL(url), 60000);
}
