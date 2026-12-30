// COS-V2-22: the first part of the entrance into Living Cosmos, on the first page: the visitor steps back. The gates that are on the page (the picture of its canvas at the press) get smaller
// towards the middle, everything else goes dark, the Earth ends as a point; then the Cosmos page, in a frame, shows the Sun there (page-entry.js) and plays the rest itself.
// The motion is that of entry-path.js, given to the browser as keyframes of transform and opacity: it goes on while the frame is being made on the same thread. NOT DEPLOYED.
import { ENTRY, MESSAGE, entryMode, gateAt, shortPlayed, shortTime, stepBack as pathAt } from './entry-path.js';
import { skipButton } from './skip-button.js';

const HELLO_MS = 10000; const LEFT_MS = 1500; const STEPS = 74; const DARK_S = 0.35; const SMALL = 6; const EDGE = 16;
const el = (tag, id = '', cls = '') => { const e = document.createElement(tag); if (id) e.id = id; if (cls) e.className = cls; return e; };
const frames = (n) => new Promise((r) => { const f = () => { n -= 1; if (n < 0) r(); else requestAnimationFrame(f); }; f(); });

/** The picture of the canvas as it is on the screen: it can only be read in the frame that drew it. Null: nothing came in 8 frames. */
async function pictureOf(stage) {
  const c = el('canvas'); c.width = stage.width; c.height = stage.height; if (!c.width) return null; const probe = el('canvas'); probe.width = 32; probe.height = 18; const p = probe.getContext('2d', { willReadFrequently: true }); const ctx = c.getContext('2d');
  for (let k = 0; k < 8; k += 1) { await new Promise((r) => { requestAnimationFrame(r); }); p.clearRect(0, 0, 32, 18); p.drawImage(stage, 0, 0, 32, 18); const px = p.getImageData(0, 0, 32, 18).data; let sum = 0; for (let i = 0; i < px.length; i += 4) sum += px[i] + px[i + 1] + px[i + 2]; if (sum > 600) { ctx.drawImage(stage, 0, 0); return c; } } return null;
}
/** A gate cut out of the picture: whole up to its outer radius, soft over EDGE px; and the same made small well, for when it is far. */
function gateOf(picture, at, box, g) {
  const k = picture.width / box.width; const R = g.outerR + EDGE; const cut = el('canvas'); const n = Math.round(2 * R * k); cut.width = n; cut.height = n; const ctx = cut.getContext('2d'); ctx.drawImage(picture, (at.x - box.left - R) * k, (at.y - box.top - R) * k, n, n, 0, 0, n, n);
  const soft = ctx.createRadialGradient(n / 2, n / 2, g.outerR * k, n / 2, n / 2, n / 2); soft.addColorStop(0, '#000'); soft.addColorStop(1, 'transparent'); ctx.globalCompositeOperation = 'destination-in'; ctx.fillStyle = soft; ctx.fillRect(0, 0, n, n);
  let from = cut; for (let m = 2; m <= SMALL; m += 2) { const half = el('canvas'); half.width = Math.max(1, Math.round(n / m)); half.height = half.width; const h = half.getContext('2d'); h.imageSmoothingQuality = 'high'; h.drawImage(from, 0, 0, half.width, half.height); from = half; }
  const wrap = el('div', '', 'cosmos-entry-gate'); Object.assign(wrap.style, { left: `${at.x - R}px`, top: `${at.y - R}px`, width: `${2 * R}px`, height: `${2 * R}px` }); wrap.append(from, cut); return { wrap, near: cut, far: from, R };
}

/** What stands in the place of a gate once it has gone: the light of the page around it, softly; no black hole. */
function filled(picture, at, box, g) {
  const k = picture.width / box.width; const small = el('canvas'); const n = 96; small.width = n; small.height = n; const ctx = small.getContext('2d', { willReadFrequently: true }); const R = g.outerR * 1.2; ctx.drawImage(picture, (at.x - box.left - R) * k, (at.y - box.top - R) * k, 2 * R * k, 2 * R * k, 0, 0, n, n); const px = ctx.getImageData(0, 0, n, n).data; const parts = Array.from({ length: 24 }, () => []); const all = [];
  for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) { const [u, v] = [x + 0.5 - n / 2, y + 0.5 - n / 2]; const d = Math.hypot(u, v) / (n / 2); if (d < 0.87 || d > 1) continue; const i = 4 * (y * n + x); if (px[i + 3] < 200) continue; const c = [px[i], px[i + 1], px[i + 2]]; all.push(c); parts[Math.floor((((Math.atan2(u, -v) / (2 * Math.PI)) + 1) % 1) * 24)].push(c); }
  const mid = (l) => [0, 1, 2].map((j) => { const v = l.map((c) => c[j]).sort((a, b) => a - b); return v.length ? v[v.length >> 1] : 4; }); const mean = mid(all); const ring = parts.map((_, i) => mid([-1, 0, 1].flatMap((d) => parts[(i + d + 24) % 24]))); const rgb = (c) => `rgb(${c.join(' ')})`;
  return `radial-gradient(closest-side, ${rgb(mean)} 20%, rgb(${mean.join(' ')} / 0) 96%), conic-gradient(${[...ring, ring[0]].map((c, i) => `${rgb(c)} ${(i * 100) / 24}%`).join(', ')})`;
}

/** button: gets the focus back; page: the address of the Cosmos page; back(): the visitor wants the first page again (then leave()). film: a second of it, still. */
export function stepBack({ button, stage, hero, page, renderer, geometry, film = null, back }) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches; const mode = film !== null ? 'full' : entryMode({ search: location.search, reduced }); const root = el('div', 'cosmosEntry'); root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'Living Cosmos'); const veil = el('div', 'cosmosEntryVeil'); root.append(veil);
  const played = (t) => (mode === 'short' ? shortPlayed(t) : t); const timeOf = (s) => (mode === 'short' ? shortTime(s) : s); const sunS = mode === 'light' ? DARK_S : played(ENTRY.sun); const darkS = mode === 'light' ? DARK_S : played(ENTRY.textsOut); const endS = mode === 'light' ? DARK_S : played(ENTRY.away);
  let state = 'going'; let frame = null; let here = false; let sent = false; let noted = null; let lostOnce = false; const patches = []; let list = []; let raf = 0; const log = []; const t0 = performance.now(); const note = (what) => log.push({ what, ms: Math.round(performance.now() - t0) }); let left = null; let onLeft = null; let skipped = false;
  const keepStill = (e) => { if (e.cancelable) e.preventDefault(); }; for (const type of ['wheel', 'touchmove']) root.addEventListener(type, keepStill, { passive: false });
  const behind = [...document.body.children].filter((e) => !e.inert && e.tagName !== 'SCRIPT'); const quiet = (on) => { for (const e of behind) e.inert = on; };

  const skipper = skipButton(document, () => skip()); if (film === null) root.append(skipper);
  const tell = (step) => frame?.contentWindow?.postMessage({ type: MESSAGE, step }, location.origin);
  /** The Cosmos page is asked for at the press. */
  function open(params) { frame?.remove(); here = false; sent = false; frame = el('iframe'); frame.title = 'Living Cosmos'; frame.allow = 'fullscreen'; const url = new URL(page); for (const [k, v] of Object.entries({ embedded: 'atlas', ...params })) url.searchParams.set(k, v); const backend = new URLSearchParams(location.search).get('backend'); if (backend && !params.backend) url.searchParams.set('backend', backend); frame.src = url.href; root.insertBefore(frame, skipper.isConnected ? skipper : null); }
  /** Keyframes of a part, from what it is at each moment of the path. */
  const play = (e, style) => { const a = e.animate(Array.from({ length: STEPS + 1 }, (_, i) => style(timeOf((endS * i) / STEPS))), { duration: 1000 * endS, fill: 'both', easing: 'linear' }); list.push(a); return a; };
  const uncoverFrame = (ms) => { const a = frame.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms, fill: 'both' }); if (film === null) a.finished.then(() => { if (state !== 'leaving') for (const g of root.querySelectorAll('.cosmos-entry-gate')) g.style.display = 'none'; }, () => {}); return a; };
  /** The Sun comes when the way back is over and the page is there: it starts its own time then. */
  function sunNow() { if (sent || !here || state === 'leaving') return; const t = (list[0]?.currentTime ?? 0) / 1000; if (!skipped && (state !== 'going' || t < sunS)) return; sent = true; tell(skipped ? 'skip' : 'sun'); uncoverFrame(mode === 'full' ? 1000 * ENTRY.shown : 150); note('sun'); }
  function watch() { if (state === 'over' || state === 'leaving') return; raf = requestAnimationFrame(watch); if (list[0] && (list[0].currentTime ?? 0) >= 1000 * darkS) document.documentElement.classList.add('cosmos-entry-on'); sunNow(); if (!here && !noted && seen.ms > HELLO_MS) trouble('Living Cosmos has not answered for ten seconds.'); }
  const seen = { ms: 0, last: null }; const clock = setInterval(() => { const now = performance.now(); if (document.visibilityState === 'visible' && seen.last !== null) seen.ms += Math.min(500, now - seen.last); seen.last = now; }, 250);
  /** Never a black screen without a word. */
  function trouble(text) { if (noted) return; noted = el('div', 'cosmosEntryNote'); noted.setAttribute('role', 'alert'); const p = el('div'); p.textContent = text; const a = el('a'); a.href = new URL(page).href; a.textContent = 'Open its page'; const b = el('button'); b.type = 'button'; b.textContent = 'Go back'; b.addEventListener('click', back); noted.append(p, a, b); root.append(noted); note(text); }
  function skip() { if (state !== 'going' || skipped) return; skipped = true; note('skip'); for (const a of list) a.finish(); if (sent) tell('skip'); else sunNow(); }
  function over() { if (state !== 'going') return; state = 'over'; note('over'); noted?.remove(); noted = null; document.documentElement.classList.add('cosmos-entry-on'); const mine = document.activeElement; skipper.remove(); if (mine === skipper || mine === document.body || !mine) frame.focus({ preventScroll: true }); }

  function onMessage(e) {
    if (e.origin !== location.origin || !frame || e.source !== frame.contentWindow || e.data?.type !== MESSAGE) return; const { step } = e.data; note(`page: ${step}${e.data.how ? ` (${e.data.how})` : ''}`);
    if (step === 'here') { here = true; noted?.remove(); noted = null; sunNow(); } else if (step === 'done') { if (!sent) { sent = true; uncoverFrame(150); } over(); } else if (step === 'return') back(); else if (step === 'left') onLeft?.();
    else if (step === 'open') { if (!here) { here = true; sent = true; uncoverFrame(300); over(); } } else if (step === 'filmed') root.dataset.filmed = '1';
    else if (step === 'lost' && !lostOnce && state !== 'leaving') { lostOnce = true; state = 'going'; open({ backend: 'webgl2' }); } // the graphics card took the drawing back: the page once more, the other way, without the entrance
  }
  const onKey = (e) => { if (e.key === 'Escape' && state === 'going') { e.preventDefault(); e.stopImmediatePropagation(); skip(); } };
  let asleep = []; const onHidden = () => { if (film !== null) return; if (document.visibilityState === 'hidden') { asleep = list.filter((a) => a.playState === 'running'); for (const a of asleep) a.pause(); } else { for (const a of asleep) a.play(); asleep = []; } };

  /** The first page as it was, the memory of the graphics card given back first. */
  function leave() {
    left ??= (async () => {
      state = 'leaving'; note('leaving'); cancelAnimationFrame(raf); clearInterval(clock); skipper.remove(); for (const a of list) a.finish(); veil.style.opacity = '1'; root.querySelectorAll('.cosmos-entry-gate').forEach((g) => g.remove());
      if (frame) { const out = frame.animate([{ opacity: 0 }], { duration: reduced ? 60 : 280, fill: 'forwards' }); await Promise.race([out.finished.catch(() => {}), new Promise((r) => { setTimeout(r, 600); })]); const answer = new Promise((r) => { onLeft = r; }); tell('leave'); await Promise.race([answer, new Promise((r) => { setTimeout(r, LEFT_MS); })]); frame.src = 'about:blank'; await frames(1); frame.remove(); frame = null; }
      for (const p of patches) p.remove(); document.documentElement.classList.remove('cosmos-entry-on'); removeEventListener('message', onMessage); removeEventListener('keydown', onKey, { capture: true }); document.removeEventListener('visibilitychange', onHidden); quiet(false); renderer?.setSuspended?.(false); renderer?.resetInteraction?.(); await Promise.race([frames(3), new Promise((r) => { setTimeout(r, 300); })]);
      button.focus({ preventScroll: true }); for (const a of list) a.cancel(); const up = veil.animate([{ opacity: 1 }, { opacity: 0 }], { duration: reduced ? 60 : 420, fill: 'both' }); await Promise.race([up.finished.catch(() => {}), new Promise((r) => { setTimeout(r, 900); })]); root.remove(); note('left');
    })(); return left;
  }

  (async () => {
    addEventListener('message', onMessage); addEventListener('keydown', onKey, { capture: true }); document.addEventListener('visibilitychange', onHidden); document.body.append(root); if (film === null) skipper.focus({ preventScroll: true });
    const picture = mode === 'light' ? null : await pictureOf(stage).catch(() => null); if (state === 'leaving') return; quiet(true); renderer?.setSuspended?.(true); if (film === null) open({ entry: mode }); else if (film >= ENTRY.sun) open({ entry: '1', t: film });
    const box = stage.getBoundingClientRect(); const middle = { x: innerWidth / 2, y: innerHeight / 2 }; play(veil, (t) => ({ opacity: mode === 'light' ? Math.min(1, t / DARK_S) : pathAt(t).veil }));
    if (picture && geometry) {
      geometry(innerWidth, innerHeight, 2).forEach((g, i) => {
        const at = { x: g.x + box.left, y: g.y + box.top }; const gate = gateOf(picture, at, box, g); const patch = el('div', '', 'cosmos-entry-patch'); const r = g.outerR; Object.assign(patch.style, { left: `${g.x - r}px`, top: `${g.y - r}px`, width: `${2 * r}px`, height: `${2 * r}px`, background: filled(picture, at, box, g), maskImage: 'radial-gradient(closest-side, #000 93%, transparent)' }); hero.append(patch); patches.push(patch); root.insertBefore(gate.wrap, frame ?? (skipper.isConnected ? skipper : null));
        const from = { x: at.x - middle.x, y: at.y - middle.y }; const opacity = (t) => (i === 0 ? pathAt(t).earth : pathAt(t).protein); play(gate.wrap, (t) => { const p = gateAt(from, t, i === 0); return { transform: `translate(${(p.x - from.x).toFixed(3)}px, ${(p.y - from.y).toFixed(3)}px) scale(${p.scale.toFixed(5)})`, opacity: opacity(t) }; });
        play(gate.near, (t) => ({ opacity: Math.min(1, Math.max(0, (pathAt(t).scale - 0.18) / 0.14)) })); play(gate.far, (t) => ({ opacity: pathAt(t).scale < 0.6 ? 1 : 0 }));
      });
    }
    note('moving'); if (film !== null) { for (const a of list) { a.pause(); a.currentTime = 1000 * Math.min(film, endS); } if (frame) { const a = uncoverFrame(1000 * ENTRY.shown); a.pause(); a.currentTime = Math.min(1000 * ENTRY.shown, 1000 * (film - ENTRY.sun)); } else root.dataset.filmed = '1'; if (film >= ENTRY.textsOut) document.documentElement.classList.add('cosmos-entry-on'); return; }
    watch();
  })().catch((e) => { console.warn('[Living Cosmos] the way back', e); trouble('The way to Living Cosmos stopped.'); });
  return { leave, skip, get state() { return { state, mode, here, sent, log, t: (list[0]?.currentTime ?? 0) / 1000, noted: noted?.textContent ?? null }; }, get frame() { return frame; }, root };
}
