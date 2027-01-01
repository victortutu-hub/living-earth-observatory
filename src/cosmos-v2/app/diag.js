// COS-V2-23: ?diag=1, for a test on a real phone: what the page draws with and how fast, in a corner. Read from the browser and from the page itself, and only shown: nothing is sent or kept. Without the parameter
// this file is not even asked for (main.js). NOT DEPLOYED.
const TELL_MS = 500; const RECENT_MS = 10_000;
/** The times of the last frames: add(now); read(now) -> { fps (of the last second), recent (the longest of the last 10 s, ms), longest (since clear(), ms) }. A page that was hidden is not a long frame. Pure. */
export function createFrameLog() {
  let last = null; let longest = 0; let list = [];
  return { add(now) { if (last !== null) { const ms = now - last; list.push({ now, ms }); if (ms > longest) longest = ms; } last = now; while (list.length && now - list[0].now > RECENT_MS) list.shift(); }, pause() { last = null; }, clear() { list = []; longest = 0; last = null; },
    read(now) { const second = list.filter((x) => now - x.now < 1000); const sum = second.reduce((s, x) => s + x.ms, 0); return { fps: sum > 0 ? (1000 * second.length) / sum : 0, recent: list.reduce((m, x) => Math.max(m, x.ms), 0), longest }; } };
}
/** What the browser says of the graphics card, in one line. */
export function cardWords(info) { const s = [info?.description || info?.device, info?.architecture, info?.vendor].filter(Boolean).join(' · '); return s || 'the browser does not say'; }
async function cardOf(renderer) {
  const { backend } = renderer; if (backend.device) { const info = backend.device.adapterInfo ?? (await navigator.gpu.requestAdapter())?.info; return cardWords(info); }
  const { gl } = backend; const more = gl.getExtension('WEBGL_debug_renderer_info'); return String(gl.getParameter(more ? more.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
}
/** What has come over the network so far (bytes): the page's own files and its data; what came from the browser's own store is counted apart. */
export function bytesOf(entries) { let came = 0; let stored = 0; for (const e of entries) { if (e.transferSize > 0) came += e.transferSize; else stored += e.encodedBodySize ?? 0; } return { came, stored }; }
/** kit: { renderer (three.js), backend ('webgpu' | 'webgl2'), depth() -> text, ready (a promise: the start is over; the longest frame is counted from there) }. */
export async function showDiag({ renderer, backend, depth, ready }) {
  const box = document.createElement('pre'); box.id = 'cv2Diag'; box.setAttribute('aria-hidden', 'true'); document.body.append(box); const log = createFrameLog(); const card = await cardOf(renderer).catch((e) => `not read: ${e.message}`); let told = -TELL_MS; let from = 'loading'; ready.then(() => { log.clear(); from = 'since the start'; });
  document.addEventListener('visibilitychange', () => log.pause());
  const size = () => `${innerWidth} × ${innerHeight}, pixel ratio ${Math.round(devicePixelRatio * 100) / 100}`;
  function frame(now) {
    requestAnimationFrame(frame); log.add(now); if (now - told < TELL_MS) return; told = now; const t = log.read(now); const b = bytesOf([...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')]); const mb = (v) => (v / 1e6).toFixed(1);
    box.textContent = [backend === 'webgpu' ? 'WebGPU' : 'WebGL2', card, `${t.fps.toFixed(0)} frames/s`, `longest frame ${t.recent.toFixed(0)} ms (10 s), ${t.longest.toFixed(0)} ms (${from})`, `how far: ${depth()}`, `${mb(b.came)} MB downloaded${b.stored > 50_000 ? `, ${mb(b.stored)} MB from the browser's store` : ''}`, size()].join('\n');
  }
  requestAnimationFrame(frame); return box;
}
