// COS-CLIP-04b: spoiler 2, final, "Living Cosmos — through time" v2, frame by frame (explicitly invoked tooling; local, nothing
// uploaded). From make-time-clip.mjs (v1, kept as it is for its clips), with:
//   - no dip through black: every change of scene is a direct dissolve of 0.6 s from the last frame of the old scene into the new
//     scene, which is set up out of the picture first (the page ticked on the virtual clock, uncaptured, then 1 s of real time for
//     the page's own CSS transitions, then the clip's layer settled) and is already moving when it appears; the sky is always seen;
//   - no frozen holds: in every pause (the title, the rest on a moment, after the time stops) the camera keeps a very slow,
//     steady motion (a drift that never stops; the pair check reports the longest run of nearly identical frames);
//   - a new scene: the sky from Earth with the constellation figures, from now to +100,000 years, the Big Dipper in the middle of
//     the sky left free by the interface (its look follows the middle of its seven stars; the field fitted to them).
// The method of make-clip.mjs (COS-CLIP-01 / -03), whose browser, server, clock and layer this script reuses: a virtual clock
// injected before the page loads, every frame two ticks of 1/60 s, then the whole page captured; nothing recorded in real time.
// The page is not changed. The camera, the time and the views move only through the page's own API and controls. The same
// seconds in 16:9 and 9:16; it ends at 58 s, without a closing card. No sound.
// Added on top of the page by this script, and only here: the title, the short subtitles, the dissolves, the Skip button and the
// speed selector hidden (the clip sets the years itself), and, so that no frame jumps, the parts of the interface that the page
// shows or hides at once faded or folded by the clip (their content is the page's), as in v1.
// Every number of the subtitles is read from the data (cosmos-motion.json) and written as the page writes it; the numbers the
// page shows at the moments of the clip are read back from the page into the report.
//
//   node tools/cosmos-clip/make-time-clip-v2.mjs --format 16x9|9x16              all the frames, the pair check, the encode
//   node tools/cosmos-clip/make-time-clip-v2.mjs --format 16x9 --keys 2,27,32    only the frames at these seconds, no encode
//   node tools/cosmos-clip/make-time-clip-v2.mjs --format 16x9 --no-encode | --pairs-only | --encode-only | --stills 2,8,...
// Output: exports/clips/living-cosmos-time-v2-* (not versioned). A finished clip, a non-empty frames folder: never overwritten.
import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { serve, openEdge } from './make-clip.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const argv = process.argv.slice(2); const flag = (name) => argv.includes(`--${name}`);
const option = (name, fallback) => { const k = argv.indexOf(`--${name}`); return k >= 0 && argv[k + 1] ? argv[k + 1] : fallback; };
const FORMAT = option('format', '16x9'); const VERTICAL = FORMAT === '9x16';
if (!['16x9', '9x16'].includes(FORMAT)) throw new Error(`--format 16x9 or 9x16, not ${FORMAT}`);
const FPS = 30; const SUBSTEPS = 2; const W = VERTICAL ? 540 : 1920; const H = VERTICAL ? 960 : 1080; const DPR = VERTICAL ? 2 : 1;
const OUT = path.resolve(ROOT, option('out', 'exports/clips')); const NAME = `living-cosmos-time-v2-${FORMAT}`;
const FRAMES = path.join(OUT, `${NAME}-frames`); const KEYS_DIR = path.join(OUT, `${NAME}-keys`); const STILLS = path.join(OUT, `${NAME}-stills`); const CLIP = path.join(OUT, `${NAME}.mp4`);
const keys = option('keys', null)?.split(',').map(Number) ?? null;
const UNTIL = Number(option('until', 0)) || null; // trial runs: the frames up to this second only (never encoded)
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

// ---- The numbers, from the data, written as the page writes them.
const motion = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/cosmos/cosmos-motion.json'), 'utf8'));
const figures = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/cosmos/cosmos-figures.json'), 'utf8'));
const { formatYears } = await import(new URL('../../src/cosmos/cosmos-motion.js', import.meta.url));
const AC = motion.encounters.find((e) => e.key === 'alphaCentauri'); const GL = motion.encounters.find((e) => e.key === 'gliese710');
if (!AC || !GL) throw new Error('the closest approaches of Alpha Centauri and Gliese 710 are not in cosmos-motion.json');
const DIPPER_FIGURE = figures.figures.find((f) => f.id === 'BDr'); if (!DIPPER_FIGURE || DIPPER_FIGURE.state !== 'complete') throw new Error('the Big Dipper is not a complete figure of cosmos-figures.json');
const DIPPER = [...new Set(DIPPER_FIGURE.lines.flat())]; // its seven stars (indices of the data)
const inYears = (y) => formatYears(y).replace(/^\+/, ''); // "+28,000 years" → "28,000 years"
// The Oort Cloud (NASA Science, read 23 Dec 2026), as in v1: "through the Oort Cloud" only beyond 5,000 AU and within 100,000 AU.
export const OORT = Object.freeze({ innerAu: [2000, 5000], outerAu: [10000, 100000], url: 'https://science.nasa.gov/solar-system/oort-cloud/facts/' });
const throughOort = GL.au > OORT.innerAu[1] && GL.au < OORT.outerAu[1];
const GL_TEXT = throughOort ? `In ${inYears(GL.years)}, Gliese 710 passes through the Oort Cloud.` : `In ${inYears(GL.years)}, Gliese 710 passes ${(Math.round(GL.au / 100) * 100).toLocaleString('en-US')} AU from the Sun.`;
const AC_TEXT = `In ${inYears(AC.years)}, Alpha Centauri comes within ${AC.pc.toFixed(2)} parsecs.`;
const EARTH_YEARS = 1e5; // the time shown from Earth at the end of its sequence (the subtitle)
// The years set from Earth end 1 year short of it: the page writes 99,999 years as "+100,000 years" (formatYears), and the
// page, still playing until the pause, would otherwise add a fraction of a year beyond 100,000 and show its warning for a frame.
const EARTH_SET = EARTH_YEARS - 1;
const EARTH_TEXT = `In ${inYears(EARTH_YEARS)}, the Big Dipper changes shape.`;
const SKY_YEARS = 30000; // from Proxima, "from now to +30,000 years"
const GL_FROM = 4000; // the sequence of Gliese 710 starts this many years before its closest approach

// ---- The sequence (seconds of the clip; the same in both formats). A cut: the new scene from this second, dissolving in.
const END = 58; const DISSOLVE = 0.6;
const T = {
  title: { in: [0.3, 1.0], out: [3.2, 3.9] },
  zoom: [4.0, 9.6], openTime: 6.6, chooseAc: 9.0,
  acYears: [10.5, 20.5],
  cutEarth: 22.0, earthYears: [23.5, 31.0],
  cutProxima: 33.0, skyYears: [34.5, 40.5],
  cutGl: 42.0, glYears: [43.0, 49.5],
  fold: [52.0, 52.45], rewind: [52.4, 57.2], back: [52.2, 57.6],
};
const CUTS = [T.cutEarth, T.cutProxima, T.cutGl];
const SUBTITLES = [ // each one out before the next cut, in after the dissolve
  [15.0, 21.4, AC_TEXT],
  [24.2, 32.4, EARTH_TEXT, 'earth'],
  [35.2, 41.4, 'From Proxima, our Sun grows brighter.', 'sky'],
  [44.0, 51.6, GL_TEXT],
];
const FADE_S = 0.4;
// The slow motions that never stop (radians per second, or a fraction of the field over the scene).
const DRIFT = { home: 0.02, ac: 0.01, gl: 0.006, skyTurn: VERTICAL ? 0.02 : 0.008, earthPush: VERTICAL ? 0.04 : 0.12, proximaPush: 0.1 }; // 9:16: the band of sky is low (a slight push) but wide (a faster turn)
// The cameras of the 3D view (the page's own control), as v1, with the drifts. ac: the target moved down the screen by `lift`
// of the distance, so that the stars stand above the time bar. gl: in 9:16 nearly along the path of Gliese 710, so that its long
// name fits whole beside it (checked on every frame: report.cut).
const CAM = VERTICAL
  ? { ac: { distance: [3.5, 3.0], az: [-0.775 - 0.06, -0.775 + 0.06], el: 0.95, lift: 0.06 }, gl: { target: [0.0229, -0.0148, 0.0301], distance: 0.22, az: 0.3, el: 0.3 } }
  : { ac: { distance: [2.7, 2.3], az: [3.49 - 0.07, 3.49 + 0.07], el: 0.25, lift: 0.04 }, gl: { target: [0.0236, -0.0096, 0.0118], distance: 0.12, az: -0.44, el: 0.6 } };
// The Big Dipper in the sky from Earth: the box (CSS px) its seven stars are fitted in, at now and at +100,000 years: the middle of
// the frame, in the sky that the interface leaves free (16:9: between the views and the panel, above the time bar, below the subtitle;
// 9:16: in the band of sky between the time bar and the bottom sheet, under the subtitle, which stands at the top of that band).
const DIPPER_BOX = VERTICAL ? { cx: 270, cy: 428, w: 420, h: 140 } : { cx: 885, cy: 510, w: 700, h: 300 };

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const ramp = (t, [a, b]) => clamp01((t - a) / (b - a));
const ease = (u) => u * u * (3 - 2 * u);
const easeInOut = (u) => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(u));
const lerp = (a, b, u) => a + (b - a) * u;
const add = (a, b) => a.map((v, k) => v + b[k]); const scale = (a, s) => a.map((v) => v * s); const mix = (a, b, u) => a.map((v, k) => lerp(v, b[k], u));
const upOf = (az, el) => [-Math.sin(el) * Math.cos(az), -Math.sin(el) * Math.sin(az), Math.cos(el)]; // cosmos-camera.js, move()
const angleMix = (a, b, u) => { const d = Math.atan2(Math.sin(b - a), Math.cos(b - a)); return a + d * u; };
// The dissolve: the old frame over the new scene, from 1 to 0; a smoothstep cut at both ends (0.2 .. 0.8) so that its first and
// last steps are not nearly zero (no pair of frames nearly identical at its edges).
const S = (x) => x * x * (3 - 2 * x); const A0 = 0.2;
const dissolveOf = (x) => (S(A0 + (1 - 2 * A0) * clamp01(x)) - S(A0)) / (S(1 - A0) - S(A0));

/** What the layer on top shows at t: pure. ghost: the opacity of the last frame of the old scene, over the new one. */
export function overlayAt(t) {
  const title = ease(ramp(t, T.title.in)) * (1 - ease(ramp(t, T.title.out)));
  let ghost = 0; for (const c of CUTS) if (t >= c && t < c + DISSOLVE) ghost = 1 - dissolveOf((t - c + 1 / FPS) / DISSOLVE);
  const line = SUBTITLES.find(([a, b]) => t >= a && t < b);
  const sub = line ? Math.min(clamp01((t - line[0]) / 0.5), clamp01((line[1] - t) / 0.5)) : 0;
  return { title, ghost, sub, text: line ? line[2] : '', where: line?.[3] ?? '' };
}

/** The years at t (null: not set by the clip at t). */
export function yearsAt(t) {
  if (t >= T.acYears[0] && t < T.cutEarth) return AC.years * easeInOut(ramp(t, T.acYears));
  if (t >= T.cutEarth && t < T.cutProxima) return EARTH_SET * easeInOut(ramp(t, T.earthYears));
  if (t >= T.cutProxima && t < T.cutGl) return SKY_YEARS * easeInOut(ramp(t, T.skyYears));
  if (t >= T.cutGl && t < T.rewind[0]) return GL.years - GL_FROM * (1 - easeInOut(ramp(t, T.glYears)));
  if (t >= T.rewind[0]) return GL.years * (1 - easeInOut(ramp(t, T.rewind)));
  return null;
}

/** The camera of the 3D view at t, from the places read in the page (P); null in the skies (their look: lookAt). */
export function cameraAt(t, P) {
  const view = (target, distance, az, el, lift) => ({ target: add(target, scale(upOf(az, el), -lift * distance)), distance, az, el });
  const between = (a, b, u) => ({ target: mix(a.target, b.target, u), distance: Math.exp(lerp(Math.log(a.distance), Math.log(b.distance), u)), az: angleMix(a.az, b.az, u), el: lerp(a.el, b.el, u) });
  const home = { ...P.home, az: P.home.az + DRIFT.home * t }; // the opening view, turning slowly under the title
  const c = CAM.ac; const s = (t - T.zoom[1]) / (T.cutEarth - T.zoom[1]); // linear, never stopping (extended before and after)
  const acView = (years) => view(scale(mix(P.ac0, P.ac1, years / AC.years), 0.5), lerp(c.distance[0], c.distance[1], s), lerp(c.az[0], c.az[1], s), c.el, c.lift);
  if (t < T.zoom[0]) return home;
  if (t < T.zoom[1]) return between(home, acView(0), easeInOut(ramp(t, T.zoom))); // both ends moving: no stop at either
  if (t < T.cutEarth) return acView(yearsAt(t) ?? 0);
  if (t < T.cutGl) return null;
  const g = CAM.gl; const gl = { target: g.target, distance: g.distance, az: g.az + DRIFT.gl * (t - T.cutGl), el: g.el };
  if (t < T.back[0]) return gl;
  const end = view(scale(P.ac0, 0.5), c.distance[0], c.az[0] + DRIFT.ac * (t - T.back[0]), c.el, c.lift); // back to the start of the AC scene, still turning
  return between(gl, end, easeInOut(ramp(t, T.back)));
}

/** The look in the skies at t: { kind: 'dipper' | 'sun', zoom (field x), turn (rad) } or null. */
export function lookAt(t) {
  const mid = (a, b) => (a + b) / 2;
  if (t >= T.cutEarth && t < T.cutProxima) return { kind: 'dipper', zoom: 1 - DRIFT.earthPush * ramp(t, [T.cutEarth, T.cutProxima]), turn: DRIFT.skyTurn * (t - mid(T.cutEarth, T.cutProxima)) };
  if (t >= T.cutProxima && t < T.cutGl) return { kind: 'sun', zoom: 1 - DRIFT.proximaPush * ramp(t, [T.cutProxima, T.cutGl]), turn: DRIFT.skyTurn * (t - mid(T.cutProxima, T.cutGl)) };
  return null;
}

/** The parts of the interface that the clip fades or folds at t (1: as the page shows them). */
export function interfaceAt(t) {
  const time = t < T.openTime ? 1 : clamp01((t - T.openTime) / FADE_S);
  let star = 1; if (t >= T.chooseAc && t < T.chooseAc + FADE_S) star = (t - T.chooseAc) / FADE_S;
  if (t >= T.fold[0] && t < T.fold[1] + 0.2) star = 1 - ramp(t, T.fold);
  const more = t >= T.fold[0] && t < T.fold[1] + 0.2 ? 1 - ramp(t, T.fold) : 1;
  // The warning is hidden by the page as soon as |years| <= 100,000 (TIME.warnYears): it folds in the 0.4 s before.
  const tWarn = T.rewind[0] + (T.rewind[1] - T.rewind[0]) * (Math.acos(1 - 2 * (1 - 1e5 / GL.years)) / Math.PI);
  const warn = t >= tWarn - FADE_S && t < tWarn + 0.2 ? clamp01((tWarn - t) / FADE_S) : 1;
  const before = VERTICAL ? 1 - ramp(t, [T.openTime - FADE_S, T.openTime]) : 1; // 9:16: .is-time hides them at once
  const mark = t >= T.chooseAc && t < T.chooseAc + FADE_S ? (t - T.chooseAc) / FADE_S : 1;
  return { time, star, more, warn, tWarn, before, mark };
}

// ---- In the browser: the layer (title, subtitles, the old frame of a dissolve) and the step of one frame.
const LAYER_CSS = `
#cosmosSkip { visibility: hidden !important; }
#cosmosTimeSpeed { visibility: hidden !important; }
#cosmosStar, #cosmosTime { transition: none !important; }
.cosmos-label, .cosmos-marker { will-change: transform; rotate: 0.05deg; } /* a layer not snapped to whole pixels: the names move smoothly */
.clip-ghost { pointer-events: none; }
#clipLayer { position: fixed; inset: 0; z-index: 2147483000; pointer-events: none; font-family: Inter, ui-sans-serif, system-ui, sans-serif; color: #eef1ff; }
#clipGhost { position: absolute; left: 0; top: 0; width: 100vw; height: 100vh; opacity: 0; visibility: hidden; }
#clipTitle { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; opacity: 0; text-shadow: 0 0 28px #05060e, 0 0 8px #05060e; }
#clipTitle h1 { margin: 0; font-size: 84px; font-weight: 200; letter-spacing: 0.05em; }
#clipTitle .sub { margin: 18px 0 0; font-size: 28px; font-weight: 300; letter-spacing: 0.12em; color: #c9cde8; }
#clipSub { position: absolute; left: 0; right: 0; top: 164px; text-align: center; opacity: 0; }
#clipSub span { display: inline-block; max-width: 900px; padding: 7px 16px; background: rgba(5, 6, 14, 0.62); font-size: 21px; font-weight: 300; letter-spacing: 0.02em; line-height: 1.4; color: #eef1ff; }`;
// 9:16 (CSS px, x2 on the video): the subtitles under the page's tab bar, in the safe zone of Reels; in the skies, where the time
// bar stands under the tabs, over the lower part of the sky (above its bottom sheet).
const VERTICAL_CSS = `
#clipTitle h1 { font-size: 54px; } #clipTitle .sub { margin-top: 14px; font-size: 21px; }
#clipSub { top: 145px; left: 14px; right: 14px; }
#clipSub.is-sky { top: 392px; }
#clipSub.is-earth { top: 298px; }
#clipSub span { padding: 6px 12px; font-size: 21px; line-height: 1.36; }`;
const LAYER = (css, measure) => `(() => {
  const style = document.createElement('style'); style.textContent = ${JSON.stringify(css)}; document.head.append(style);
  const layer = document.createElement('div'); layer.id = 'clipLayer'; layer.setAttribute('aria-hidden', 'true');
  layer.innerHTML = '<img id="clipGhost" alt=""><div id="clipTitle"><h1>Living Cosmos</h1><p class="sub">Through time</p></div><div id="clipSub"><span></span></div>';
  document.body.append(layer);
  const $ = (id) => document.getElementById(id); const text = $('clipSub').firstElementChild; const A = () => window.LUMINOMORPHISM_COSMOS;
  const DIPPER = ${JSON.stringify(DIPPER)};
  const FOLDED = ['maxHeight', 'opacity', 'overflow', 'marginTop', 'boxSizing', 'paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'];
  const fold = (el, f) => {
    if (f >= 1 || el.hidden) { for (const k of FOLDED) el.style[k] = ''; return; }
    const cs = getComputedStyle(el.parentElement); const gap = parseFloat(cs.rowGap) || 0;
    if (!el.dataset.clipHeight) { const own = getComputedStyle(el); el.dataset.clipHeight = String(el.offsetHeight); el.dataset.clipBox = JSON.stringify(['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].map((k) => parseFloat(own[k]) || 0)); }
    const [pt, pb, bt, bb] = JSON.parse(el.dataset.clipBox);
    el.style.overflow = 'hidden'; el.style.boxSizing = 'border-box'; el.style.maxHeight = (Number(el.dataset.clipHeight) * f).toFixed(2) + 'px'; el.style.opacity = f.toFixed(4); el.style.marginTop = (-gap * (1 - f)).toFixed(2) + 'px';
    el.style.paddingTop = (pt * f).toFixed(2) + 'px'; el.style.paddingBottom = (pb * f).toFixed(2) + 'px'; el.style.borderTopWidth = (bt * f).toFixed(2) + 'px'; el.style.borderBottomWidth = (bb * f).toFixed(2) + 'px';
  };
  const xy = (el) => { const m = /translate\\(([-\\d.]+)px, ([-\\d.]+)px\\)/.exec(el.style.transform); return m ? [Number(m[1]), Number(m[2])] : null; };
  const glide = { cur: null, from: null, to: null, t: 1 };
  const glideLabel = (ms, reset) => {
    const el = document.querySelector('.cosmos-label-star'); const mk = document.querySelector('.cosmos-marker');
    el.style.translate = ''; const L = el.style.visibility === 'visible' ? xy(el) : null; const M = mk.style.visibility === 'visible' ? xy(mk) : null;
    if (!L || !M || reset) { glide.cur = null; return; }
    const target = [L[0] - M[0], L[1] - M[1]]; if (!glide.cur) Object.assign(glide, { cur: target, from: target, to: target, t: 1 });
    if (Math.hypot(target[0] - glide.to[0], target[1] - glide.to[1]) > 0.01) Object.assign(glide, { from: glide.cur, to: target, t: 0 });
    glide.t = Math.min(1, glide.t + ms / 400); const u = glide.t * glide.t * (3 - 2 * glide.t);
    glide.cur = glide.from.map((v, a) => v + (glide.to[a] - v) * u);
    const d = glide.cur.map((v, a) => v - target[a]); el.style.translate = glide.t < 1 ? d[0].toFixed(2) + 'px ' + d[1].toFixed(2) + 'px' : '';
  };
  const texts = new Map();
  const dissolve = (el, ms, follow) => {
    let s = texts.get(el); const shown = el.offsetParent !== null && getComputedStyle(el).visibility === 'visible';
    if (!s) { s = { text: el.textContent, rest: 0, ghost: null, t: 1, box: null }; texts.set(el, s); }
    if (el.textContent !== s.text) {
      if ((s.rest >= 300 || el.textContent.length !== s.text.length) && shown && s.box && !s.ghost) { // COS-CLIP-04b: also when the count gains a digit (all the text moves)
        const g = s.box.clone; g.classList.add('clip-ghost'); g.removeAttribute('id');
        if (follow) el.parentElement.append(g); else { const p = el.offsetParent; const r = p.getBoundingClientRect(); Object.assign(g.style, { position: 'absolute', margin: '0', left: (s.box.left - r.left - p.clientLeft) + 'px', top: (s.box.top - r.top - p.clientTop) + 'px', width: s.box.width + 'px' }); p.append(g); }
        s.ghost = g; s.t = 0;
      }
      s.text = el.textContent; s.rest = 0;
    } else s.rest += ms;
    if (s.ghost) { s.t = Math.min(1, s.t + ms / 250); const u = s.t * s.t * (3 - 2 * s.t);
      if (follow) { s.ghost.style.transform = el.style.transform; s.ghost.style.translate = el.style.translate; s.ghost.style.visibility = el.style.visibility; }
      s.ghost.style.opacity = ((1 - u) * (follow ? Number(el.style.opacity || 1) : 1)).toFixed(4); el.dataset.clipIn = u.toFixed(4);
      if (s.t >= 1 || !shown) { s.ghost.remove(); s.ghost = null; delete el.dataset.clipIn; } }
    if (shown) { const r = el.getBoundingClientRect(); s.box = { left: r.left, top: r.top, width: r.width, clone: el.cloneNode(true) }; } else s.box = null;
  };
  const inOf = (el) => (el.dataset.clipIn === undefined ? 1 : Number(el.dataset.clipIn));
  const bar = { cur: 1 };
  const barLight = (ms) => { const to = document.body.classList.contains('is-travelling') ? 0 : 1; bar.cur = to > bar.cur ? Math.min(to, bar.cur + ms / 600) : Math.max(to, bar.cur - ms / 600); return bar.cur; };
  const colours = new Map(); const PROPS = ['borderColor', 'color', 'backgroundColor'];
  const rgba = (s) => { const v = (/rgba?\\(([^)]+)\\)/.exec(s)?.[1] ?? '0,0,0,0').split(',').map(Number); return v.length === 3 ? [...v, 1] : v; };
  const soften = (el, ms) => {
    for (const p of PROPS) el.style[p] = ''; const cs = getComputedStyle(el); const to = PROPS.map((p) => rgba(cs[p]));
    let s = colours.get(el); if (!s) { s = { cur: to, from: to, to, t: 1 }; colours.set(el, s); }
    if (JSON.stringify(to) !== JSON.stringify(s.to)) { s.from = s.cur; s.to = to; s.t = 0; }
    s.t = Math.min(1, s.t + ms / 250); const u = s.t * s.t * (3 - 2 * s.t);
    s.cur = s.from.map((c, i) => c.map((v, j) => v + (s.to[i][j] - v) * u));
    if (s.t < 1) PROPS.forEach((p, i) => { const [r, g, b, a] = s.cur[i]; el.style[p] = 'rgba(' + r.toFixed(1) + ', ' + g.toFixed(1) + ', ' + b.toFixed(1) + ', ' + a.toFixed(4) + ')'; });
  };
  const comes = new Map();
  const comeIn = (el, ms) => { const was = comes.get(el); if (el.hidden) { comes.set(el, null); el.style.opacity = ''; return; }
    const t = was === undefined ? 1 : Math.min(1, (was ?? 0) + ms / 300); comes.set(el, t); el.style.opacity = t >= 1 ? '' : (t * t * (3 - 2 * t)).toFixed(4); };
  const sc = A().scene; const ownSetTime = sc.setTime.bind(sc); const still = { cur: 1, to: 1, tMyr: 0 };
  sc.setTime = (tMyr, light = 1) => { still.to = light; still.tMyr = tMyr; ownSetTime(tMyr, still.cur); };
  // The look in a sky: toward the Sun (from Proxima), or toward the middle of the seven stars of the Big Dipper at the time shown
  // (from Earth), with the offset and the field fitted to them (window.__clipDipper), the slow turn and push of the clip.
  const middle = (app) => { const at = app.sky.at; let d = [0, 0, 0];
    for (const i of DIPPER) { const p = app.placeOf(i).map((x, k) => x - at[k]); const n = Math.hypot(...p); d = d.map((v, k) => v + p[k] / n); }
    const n = Math.hypot(...d); return { az: Math.atan2(d[1], d[0]), el: Math.asin(d[2] / n) }; };
  const lookOf = (app, look) => {
    if (look.kind === 'sun') { const v = app.sky.at.map((c) => -c); const n = Math.hypot(...v); return { az: Math.atan2(v[1], v[0]) + look.turn, el: Math.asin(v[2] / n), fovDeg: 60 * look.zoom }; }
    const f = window.__clipDipper; const m = middle(app); return { az: m.az + f.dAz + look.turn, el: m.el + f.dEl, fovDeg: f.fov * look.zoom };
  };
  /** The field and the offset that put the seven stars of the Big Dipper in the box, at each of the years given (a few steps of
   *  Newton on the projection of the page itself); the page ticks while it measures (out of the picture). */
  window.__clipFitDipper = (box, years) => {
    const app = A(); const tick = () => { app.redraw(); window.__clipClock.tick(1000 / 60); };
    const measure = (fit) => { let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity;
      for (const y of years) { app.setYears(y); const m = middle(app); app.sky.look.set({ az: m.az + fit.dAz, el: m.el + fit.dEl, fovDeg: fit.fov }); tick();
        for (const i of DIPPER) { const p = app.scene.project(...app.placeOf(i)); if (!p) return null; x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); } }
      return { w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 }; };
    const fit = { dAz: 0, dEl: 0, fov: 60 };
    for (let k = 0; k < 6; k += 1) {
      let m = measure(fit); const r = Math.max(m.w / box.w, m.h / box.h);
      fit.fov = Math.min(120, Math.max(30, (360 / Math.PI) * Math.atan(Math.tan((fit.fov * Math.PI) / 360) * r)));
      m = measure(fit); const e = 2e-3; const ma = measure({ ...fit, dAz: fit.dAz + e }); const me = measure({ ...fit, dEl: fit.dEl + e });
      const j = [[(ma.cx - m.cx) / e, (me.cx - m.cx) / e], [(ma.cy - m.cy) / e, (me.cy - m.cy) / e]]; const det = j[0][0] * j[1][1] - j[0][1] * j[1][0];
      const ex = box.cx - m.cx; const ey = box.cy - m.cy; fit.dAz += (j[1][1] * ex - j[0][1] * ey) / det; fit.dEl += (-j[1][0] * ex + j[0][0] * ey) / det;
    }
    window.__clipDipper = { ...fit }; const got = measure(fit); app.setYears(0); tick(); return { ...fit, box: got };
  };
  window.__clipGhost = (src) => new Promise((ok) => { const g = $('clipGhost'); g.onload = () => g.decode().then(() => ok(1), () => ok(1)); g.src = src; });
  window.__clipStep = (ticks, ms, o, steps, ui) => {
    for (let k = 0; k < ticks; k += 1) { const s = steps[k] ?? {}; const app = A();
      if (still.cur !== still.to) { still.cur = still.to > still.cur ? Math.min(still.to, still.cur + ms / 400) : Math.max(still.to, still.cur - ms / 400); ownSetTime(still.tMyr, still.cur); }
      if (s.years !== undefined && s.years !== null) app.setYears(s.years);
      if (s.view) app.control.set(s.view);
      if (s.look && app.sky && !app.sky.entry) app.sky.look.set(lookOf(app, s.look));
      app.redraw(); window.__clipClock.tick(ms); glideLabel(ms, o.ghost > 0.98); }
    for (const el of document.querySelectorAll('.cosmos-time-controls button')) soften(el, ticks * ms); comeIn($('cosmosTimePredicted'), ticks * ms);
    const starLabel = document.querySelector('.cosmos-label-star'); const timeNow = $('cosmosTimeNow');
    dissolve(starLabel, ticks * ms, true); dissolve(timeNow, ticks * ms, false);
    const markerLight = ui.mark; const labelLight = ui.mark * inOf(starLabel);
    document.querySelector('.cosmos-marker').style.filter = markerLight >= 1 ? '' : 'opacity(' + markerLight.toFixed(4) + ')';
    starLabel.style.filter = labelLight >= 1 ? '' : 'opacity(' + labelLight.toFixed(4) + ')'; timeNow.style.opacity = inOf(timeNow) >= 1 ? '' : inOf(timeNow).toFixed(4);
    const barK = barLight(ticks * ms); const timeLight = ui.time * barK; const travelling = document.body.classList.contains('is-travelling');
    $('cosmosTime').style.visibility = travelling && barK > 0 ? 'visible' : '';
    $('cosmosTime').style.opacity = timeLight >= 1 ? '' : timeLight.toFixed(4); $('cosmosStar').style.opacity = ui.star >= 1 ? '' : ui.star.toFixed(4);
    for (const el of document.querySelectorAll('.cosmos-footer, .cosmos-show')) el.style.opacity = ui.before >= 1 ? '' : ui.before.toFixed(4);
    fold($('cosmosTimeMore'), ui.more); fold($('cosmosTimeWarning'), ui.warn);
    if (ui.warn >= 1) delete $('cosmosTimeWarning').dataset.clipHeight; if (ui.more >= 1) delete $('cosmosTimeMore').dataset.clipHeight;
    $('clipTitle').style.opacity = o.title.toFixed(4);
    $('clipGhost').style.opacity = o.ghost.toFixed(4); $('clipGhost').style.visibility = o.ghost > 0 ? 'visible' : 'hidden';
    if (text.textContent !== o.text) text.textContent = o.text; $('clipSub').style.opacity = o.sub.toFixed(4); $('clipSub').classList.toggle('is-sky', o.where === 'sky'); $('clipSub').classList.toggle('is-earth', o.where === 'earth');
    const boxes = []; const name = document.querySelector('.cosmos-label-star');
    if (!document.body.classList.contains('is-travelling') && o.ghost < 0.02 && name.style.visibility === 'visible' && Number(name.style.opacity || 1) * inOf(name) > 0.05) { const r = name.getBoundingClientRect(); if (r.left < -0.5 || r.right > innerWidth + 0.5) boxes.push(['cut', Math.round(r.left), Math.round(r.right)]); }
    if (!${measure}) return boxes; const box = (name, el) => { const r = el.getBoundingClientRect(); boxes.push([name, Math.round(r.top), Math.round(r.bottom)]); };
    if (o.title > 0.001) for (const el of $('clipTitle').children) box('title', el);
    if (o.sub > 0.001) box('subtitle', text);
    return boxes;
  };
  return 1;
})()`;

// ---- What the hand does, at its second. A cut also sets the new scene up out of the picture (see the head of the file).
const A = 'window.LUMINOMORPHISM_COSMOS';
function actions(b, report) {
  const until = async (expression, ms = 60000) => { const from = Date.now(); while (!(await b.ev(expression))) { if (Date.now() - from > ms) throw new Error(`waited too long for ${expression}`); await sleep(40); } };
  const ticked = async (expression, max = 1800) => { for (let k = 0; k < max; k += 1) { if (await b.ev(expression)) return; await b.ev(`(${A}.redraw(), window.__clipClock.tick(1000 / 60), 1)`); } throw new Error(`the page never reached ${expression}`); };
  const click = (id) => b.ev(`(document.getElementById(${JSON.stringify(id)}).click(), 1)`);
  const playing = (dir) => b.ev(`(${A}.playTime(${dir}), ${A}.time.rate = ${dir} * 1e-9, 1)`); // the button pressed; the years are the clip's
  const settled = `Boolean(!${A}.travel && !${A}.flight.moving && (!${A}.sky || !${A}.sky.entry) && !document.body.classList.contains('is-travelling'))`;
  const list = [
    [T.openTime, async () => { await click('cosmosTimeOpen'); await until(`Boolean(${A}.time.motion) && document.getElementById('cosmosTimeNote').hidden`); await b.ev('(document.activeElement?.blur(), 1)'); }],
    [T.chooseAc, () => b.ev(`(${A}.choose(${AC.i}), 1)`)],
    [T.acYears[0], () => playing(1)],
    [T.acYears[1], () => click('cosmosTimePause')],
    [T.cutEarth, async () => { // now again, nothing chosen, the sky from Earth (its figures on by default), the Big Dipper fitted
      await b.ev(`(${A}.setYears(0), ${A}.choose(null), 1)`); await click('cosmosViewEarth'); await b.ev('(document.activeElement?.blur(), 1)');
      await ticked(`Boolean(${A}.sky) && ${settled}`); await ticked(`Boolean(${A}.figures.set)`, 600);
      if (!(await b.ev(`${A}.figures.on`))) throw new Error('the figures are not on in the sky from Earth');
      report.dipperFit = await b.ev(`window.__clipFitDipper(${JSON.stringify(DIPPER_BOX)}, [0, ${EARTH_YEARS}])`);
    }],
    [T.earthYears[0], () => playing(1)],
    [T.earthYears[1], () => click('cosmosTimePause')],
    [T.cutProxima, async () => { // now again, out of the sky from Earth, at Proxima Centauri (as Skip does), then its sky
      await b.ev(`(${A}.setYears(0), ${A}.exitSky(), ${A}.travel?.clock.skip(), 1)`); await ticked(settled);
      await b.ev(`(${A}.choose(null), ${A}.flyTo(0), ${A}.travel?.clock.skip(), 1)`); await ticked(settled);
      await click('cosmosViewSky'); await b.ev('(document.activeElement?.blur(), 1)'); await ticked(`Boolean(${A}.sky) && ${settled}`);
      report.proximaFigures = await b.ev(`${A}.figures.on`);
    }],
    [T.skyYears[0], () => playing(1)],
    [T.skyYears[1], () => click('cosmosTimePause')],
    [T.cutGl, async () => { // back to the neighbourhood, at the Sun, Gliese 710 chosen, the details open
      await b.ev(`(${A}.exitSky(), ${A}.travel?.clock.skip(), 1)`); await ticked(settled);
      await b.ev(`(${A}.flyTo(null), ${A}.travel?.clock.skip(), ${A}.setYears(${GL.years - GL_FROM}), ${A}.choose(${GL.i}), ${A}.showTimeDetails(true), 1)`); await ticked(settled);
    }],
    [T.glYears[0], () => playing(1)],
    [T.glYears[1], () => click('cosmosTimePause')],
    [T.fold[1], () => b.ev(`(${A}.showTimeDetails(false), ${A}.choose(null), 1)`)],
    [T.rewind[0], () => playing(-1)],
    [T.rewind[1], async () => { await click('cosmosTimeReset'); await b.ev('(document.activeElement?.blur(), 1)'); }],
  ];
  return list.map(([t, run]) => ({ t, frame: Math.round(t * FPS), run, cut: CUTS.includes(t) }));
}
// What the page shows, read back at these seconds (for the report: the numbers on screen).
const READS = [
  [9.9, 'today', `({ now: document.getElementById('cosmosTimeNow').textContent, sun: document.querySelector('.cosmos-label-sun')?.innerText })`],
  [21.9, 'alphaCentauri', `({ now: document.getElementById('cosmosTimeNow').textContent, predicted: !document.getElementById('cosmosTimePredicted').hidden, moment: document.querySelector('.cosmos-time-moment')?.getAttribute('aria-label'), star: document.querySelector('.cosmos-label-star')?.innerText })`],
  [22.9, 'earthNow', `(() => { const a = ${A}; const r = (id) => { const e = document.getElementById(id); if (!e || e.offsetParent === null) return null; const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)]; };
    return { host: document.getElementById('cosmosSkyHost').textContent, now: document.getElementById('cosmosTimeNow').textContent, figures: a.figures.last?.figures.length, lines: a.figures.last?.lines.length, bigDipper: a.figures.last?.figures.includes(${figures.figures.indexOf(DIPPER_FIGURE)}), styles: [...new Set(a.figures.last?.lines.map((l) => l.style))], fov: a.sky.look.fovDeg, rects: { time: r('cosmosTime'), sky: r('cosmosSky'), tabs: r('cosmosTabs') }, dipper: ${JSON.stringify(DIPPER)}.map((i) => { const p = a.scene.project(...a.placeOf(i)); return p && [Math.round(p.x), Math.round(p.y)]; }) }; })()`],
  [32.9, 'earth100kyr', `(() => { const a = ${A}; return { now: document.getElementById('cosmosTimeNow').textContent, predicted: !document.getElementById('cosmosTimePredicted').hidden, warning: !document.getElementById('cosmosTimeWarning').hidden, lines: a.figures.last?.lines.length, styles: [...new Set(a.figures.last?.lines.map((l) => l.style))], dipperPc: ${JSON.stringify(DIPPER)}.map((i) => +Math.hypot(...a.placeOf(i)).toFixed(2)), dipper: ${JSON.stringify(DIPPER)}.map((i) => { const p = a.scene.project(...a.placeOf(i)); return p && [Math.round(p.x), Math.round(p.y)]; }), brightest: document.getElementById('cosmosSkyList')?.innerText }; })()`],
  [33.9, 'proximaNow', `({ host: document.getElementById('cosmosSkyHost').textContent, now: document.getElementById('cosmosTimeNow').textContent, sun: document.getElementById('cosmosSkySun').textContent, note: document.getElementById('cosmosSkySunNote').textContent, sentence: document.getElementById('cosmosSkySentence').textContent, sunLabel: document.querySelector('.cosmos-label-sun')?.innerText, figures: ${A}.figures.on })`],
  [41.9, 'proxima30kyr', `({ now: document.getElementById('cosmosTimeNow').textContent, sun: document.getElementById('cosmosSkySun').textContent, note: document.getElementById('cosmosSkySunNote').textContent, sentence: document.getElementById('cosmosSkySentence').textContent, sunLabel: document.querySelector('.cosmos-label-sun')?.innerText })`],
  [51.9, 'gliese710', `({ now: document.getElementById('cosmosTimeNow').textContent, warning: document.getElementById('cosmosTimeWarning').hidden ? null : document.getElementById('cosmosTimeWarning').textContent, list: document.getElementById('cosmosTimeList').innerText, chosen: ${A}.chosen?.facts.title, star: document.querySelector('.cosmos-label-star')?.innerText })`],
  [57.9, 'end', `({ now: document.getElementById('cosmosTimeNow').textContent, years: ${A}.time.years, predicted: !document.getElementById('cosmosTimePredicted').hidden, warning: !document.getElementById('cosmosTimeWarning').hidden, details: !document.getElementById('cosmosTimeMore').hidden, chosen: ${A}.chosen?.facts.title ?? null })`],
];

async function render() {
  if (!keys && fs.existsSync(CLIP)) throw new Error(`${path.relative(ROOT, CLIP)} exists: it is not overwritten (move it away first)`);
  const dir = keys ? KEYS_DIR : FRAMES;
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw new Error(`${path.relative(ROOT, dir)} is not empty: it is not overwritten (move it away first)`);
  fs.mkdirSync(dir, { recursive: true });
  const profile = path.join(OUT, 'work', `edge-${Date.now()}`); fs.mkdirSync(profile, { recursive: true });
  const { server, served } = await serve(); const b = await openEdge(profile, { width: W, height: H });
  const report = { format: FORMAT, keys, frames: 0, timeline: { end: END, dissolve: DISSOLVE, cuts: CUTS, ...T }, subtitles: SUBTITLES.map(([a, z, text]) => ({ from: a, to: z, text })), oort: { au: GL.au, throughOort, ...OORT }, dipper: { stars: DIPPER, box: DIPPER_BOX }, drift: DRIFT, reads: {} };
  try {
    await b.send('Runtime.enable'); await b.send('Network.enable'); await b.send('Page.enable');
    await b.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DPR, mobile: false });
    await b.send('Emulation.setFocusEmulationEnabled', { enabled: true }); await b.send('Page.bringToFront');
    const clipSource = fs.readFileSync(path.join(ROOT, 'tools/cosmos-clip/make-clip.mjs'), 'utf8'); // the same clock and set as COS-CLIP-01 / -03
    const constant = (name) => { const m = new RegExp(`const ${name} = \`([\\s\\S]*?)\`;`).exec(clipSource); if (!m) throw new Error(`${name} not found in make-clip.mjs`); return m[1]; };
    await b.send('Page.addScriptToEvaluateOnNewDocument', { source: constant('CLOCK') });
    if (VERTICAL) await b.send('Page.addScriptToEvaluateOnNewDocument', { source: constant('DESKTOP_SET').replace('${JSON.stringify(SMALL_QUERY)}', JSON.stringify('(max-width: 760px), (pointer: coarse)')) });
    await b.send('Page.navigate', { url: 'http://127.0.0.1:8797/living-cosmos-v1.html' });
    const from = Date.now(); while (!(await b.ev(`Boolean(${A} && window.__clipClock.pending)`).catch(() => false))) { if (Date.now() - from > 60000) throw new Error('the page did not start'); await sleep(10); }
    await b.ev('(window.__clipClock.tick(0), 1)'); await b.ev(`${A}.loaded.then(() => 1)`);
    report.page = await b.ev(`({ scene: ${A}.scene.info, opening: ${A}.opening.mode, stars: document.getElementById('cosmosCount').textContent, webgl2: document.getElementById('cosmosStage').getContext('webgl2') !== null })`);
    if (report.page.stars !== '304,176') throw new Error(`${report.page.stars} stars, not the full set of 304,176`);
    for (let k = 0; k < 20 * 60 && (await b.ev("document.body.classList.contains('is-opening')")); k += 1) await b.ev('(window.__clipClock.tick(1000 / 60), 1)');
    if (await b.ev("document.body.classList.contains('is-opening')")) throw new Error('the opening has not ended');
    for (let k = 0; k < 3 * 60; k += 1) await b.ev('(window.__clipClock.tick(1000 / 60), 1)');
    await b.ev(`(${A}.openTime(true), 1)`); { const f = Date.now(); while (!(await b.ev(`Boolean(${A}.time.motion)`))) { if (Date.now() - f > 60000) throw new Error('no motions'); await sleep(40); } }
    const P = await b.ev(`(() => { const a = ${A}; const at = (i, y) => { a.setYears(y); return a.placeOf(i); };
      const r = { home: a.control.view, ac0: at(${AC.i}, 0), ac1: at(${AC.i}, ${AC.years}) }; a.setYears(0); a.openTime(false); return r; })()`);
    report.places = P;
    await b.ev(`(${A}.redraw(), window.__clipClock.tick(1000 / 60), 1)`);
    await b.ev(LAYER(VERTICAL ? LAYER_CSS + VERTICAL_CSS : LAYER_CSS, VERTICAL));
    report.safe = []; report.cut = []; report.cutsSetUp = [];
    await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: -40, y: -40 }); // the pointer off the page: no :hover
    await b.ev('document.fonts.ready.then(() => 1)');
    const todo = actions(b, report); const total = Math.round((UNTIL ?? END) * FPS); const started = Date.now();
    // the last tick of the frame before a cut stays in the old scene (never the years or the look of the new one)
    const stepsAt = (t) => Array.from({ length: SUBSTEPS }, (_, k) => { const s0 = t + (k + 1) / (FPS * SUBSTEPS); const c = CUTS.find((x) => t < x && s0 >= x); const s = c === undefined ? s0 : c - 1e-6; return { years: yearsAt(s), view: cameraAt(s, P), look: lookAt(s) }; });
    const step = (t, o, steps) => b.ev(`window.__clipStep(${SUBSTEPS}, ${1000 / (FPS * SUBSTEPS)}, ${JSON.stringify(o)}, ${JSON.stringify(steps)}, ${JSON.stringify(interfaceAt(t))})`);
    let last = null; // the frame just captured (base64): the old side of a dissolve
    for (let f = 0; f < total; f += 1) {
      const t = f / FPS;
      for (const a of todo.filter((x) => x.frame === f)) {
        await a.run();
        if (a.cut) { // the new scene out of the picture: the page's CSS transitions in real time, then the layer settled at t (old frame on top)
          await sleep(1000);
          const fixed = Array.from({ length: SUBSTEPS }, () => ({ years: yearsAt(t), view: cameraAt(t, P), look: lookAt(t) }));
          for (let k = 0; k < 45; k += 1) await step(t, { ...overlayAt(t), ghost: 1 }, fixed);
          await sleep(700); for (let k = 0; k < 5; k += 1) await step(t, { ...overlayAt(t), ghost: 1 }, fixed);
          if (!last) throw new Error(`no frame before the cut at ${t} s`);
          await b.ev(`window.__clipGhost('data:image/png;base64,${last}')`);
          report.cutsSetUp.push({ t, ...(await b.ev(`({ sky: ${A}.sky ? document.getElementById('cosmosSkyHost').textContent : null, chosen: ${A}.chosen?.facts.title ?? null, years: ${A}.time.years, travelling: document.body.classList.contains('is-travelling') })`)) });
        }
      }
      const o = overlayAt(t);
      const boxes = await step(t, o, stepsAt(t));
      for (const [what, a1, a2] of boxes) if (what === 'cut') report.cut.push({ t: +t.toFixed(2), left: a1, right: a2 });
      if (VERTICAL) for (const [what, top, bottom] of boxes) if (what !== 'cut' && (top * DPR < 250 || bottom * DPR > H * DPR - 420)) report.safe.push({ t: +t.toFixed(2), what, top: top * DPR, bottom: bottom * DPR });
      for (const [s, name, expression] of READS) if (Math.round(s * FPS) === f) report.reads[name] = await b.ev(expression);
      const beforeCut = CUTS.some((c) => Math.round(c * FPS) === f + 1);
      const wanted = keys ? keys.some((s) => Math.round(s * FPS) === f) : true;
      if (wanted || beforeCut) {
        const shot = await b.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: !keys });
        if (beforeCut) last = shot.data;
        if (wanted) { fs.writeFileSync(keys ? path.join(dir, `t-${t.toFixed(2).padStart(5, '0')}.png`) : path.join(dir, `${String(f).padStart(5, '0')}.png`), Buffer.from(shot.data, 'base64')); report.frames += 1; }
      }
      if (f % 150 === 0) console.log(`frame ${f}/${total} t=${t.toFixed(1)} s, ${((Date.now() - started) / 1000).toFixed(0)} s elapsed`);
    }
  } finally {
    report.errors = b.log.errors; report.console = b.log.console; report.external = b.log.external; report.requests = served.length;
    b.close(); server.close();
    for (let i = 0; i < 20; i += 1) { try { fs.rmSync(profile, { recursive: true, force: true }); break; } catch { await sleep(250); } }
    fs.writeFileSync(path.join(OUT, `${NAME}${keys ? '-keys' : ''}.report.json`), `${JSON.stringify(report, null, 1)}\n`);
  }
  console.log(JSON.stringify({ frames: report.frames, page: report.page, reads: report.reads, dipperFit: report.dipperFit, cutsSetUp: report.cutsSetUp, safe: report.safe.length, cut: report.cut?.length, errors: report.errors, console: report.console, external: report.external }));
  if (report.safe.length) throw new Error(`${report.safe.length} frames with text outside the safe zone; see the report`);
  if (report.cut?.length) throw new Error(`${report.cut.length} frames with the star's name cut by the edge of the screen; see the report`);
}

/** Every pair of frames: the mean squared difference (ffmpeg psnr); a jump is a pair above 3x the median of the 12 around it
 *  and above 2 (COS-CLIP-01 / -03). Nearly identical: a pair below NEAR; the longest run of them is reported (COS-CLIP-04b). */
const NEAR = 0.05;
function pairs() {
  const stats = path.join(OUT, `${NAME}-pairs.psnr.log`);
  const r = spawnSync('ffmpeg', ['-hide_banner', '-framerate', String(FPS), '-i', path.join(FRAMES, '%05d.png'), '-framerate', String(FPS), '-start_number', '1', '-i', path.join(FRAMES, '%05d.png'),
    '-lavfi', `[0][1]psnr=stats_file='${stats.replace(/\\/g, '/').replace(/:/g, '\\:')}'`, '-f', 'null', '-'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg psnr failed: ${r.stderr}`);
  const mse = fs.readFileSync(stats, 'utf8').trim().split('\n').map((l) => Number(/mse_avg:([\d.]+)/.exec(l)[1]));
  const count = fs.readdirSync(FRAMES).filter((f) => f.endsWith('.png')).length; mse.length = Math.min(mse.length, count - 1); // n frames, n - 1 pairs (ffmpeg pads the shifted copy with its last frame)
  const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const jumps = []; const near = []; const top = [];
  for (let k = 0; k < mse.length; k += 1) {
    const m = median(mse.slice(Math.max(0, k - 6), k).concat(mse.slice(k + 1, k + 7)));
    if (mse[k] > 3 * m && mse[k] > 2) jumps.push({ pair: [k, k + 1], t: +(k / FPS).toFixed(2), mse: +mse[k].toFixed(2), around: +m.toFixed(2) });
    if (mse[k] < NEAR) near.push(k);
    top.push([k, mse[k]]);
  }
  // Runs of nearly identical frames: n pairs in a row = n + 1 frames.
  const runs = []; for (const k of near) { const last = runs.at(-1); if (last && last.to === k - 1) last.to = k; else runs.push({ from: k, to: k }); }
  const longest = runs.map((x) => ({ frames: x.to - x.from + 2, t: +(x.from / FPS).toFixed(2), until: +((x.to + 1) / FPS).toFixed(2) })).sort((a, c) => c.frames - a.frames);
  top.sort((a, c) => c[1] - a[1]);
  const lowest = mse.map((v, k) => [k, v]).sort((a, c) => a[1] - c[1]).slice(0, 10).map(([k, v]) => ({ t: +(k / FPS).toFixed(2), mse: +v.toFixed(3) }));
  const result = { pairs: mse.length, near: NEAR, jumps, nearlyIdentical: { pairs: near.length, longestRun: longest[0] ?? null, runs: longest.slice(0, 10) }, lowest, highest: top.slice(0, 10).map(([k, v]) => ({ t: +(k / FPS).toFixed(2), mse: +v.toFixed(2) })),
    medianPerSecond: Array.from({ length: Math.ceil(mse.length / FPS) }, (_, s) => +median(mse.slice(s * FPS, s * FPS + FPS)).toFixed(2)), min: +Math.min(...mse).toFixed(3) };
  fs.writeFileSync(path.join(OUT, `${NAME}-pairs.json`), `${JSON.stringify(result, null, 1)}\n`);
  console.log(JSON.stringify({ pairs: result.pairs, jumps: jumps.length, nearlyIdentical: result.nearlyIdentical.pairs, longestRun: result.nearlyIdentical.longestRun, lowest: lowest.slice(0, 3), highest: result.highest.slice(0, 3) }));
  if (jumps.length) throw new Error(`${jumps.length} jumps between frames; see ${path.relative(ROOT, path.join(OUT, `${NAME}-pairs.json`))}`);
}

function encode() {
  if (fs.existsSync(CLIP)) throw new Error(`${path.relative(ROOT, CLIP)} exists: it is not overwritten (move it away first)`);
  const count = fs.readdirSync(FRAMES).filter((f) => f.endsWith('.png')).length;
  if (count !== Math.round(END * FPS)) throw new Error(`${count} frames in ${path.relative(ROOT, FRAMES)}, ${Math.round(END * FPS)} expected`);
  const result = spawnSync('ffmpeg', ['-hide_banner', '-y', '-framerate', String(FPS), '-i', path.join(FRAMES, '%05d.png'),
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '18',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-movflags', '+faststart', '-an', CLIP], { encoding: 'utf8' });
  fs.writeFileSync(path.join(OUT, `${NAME}.ffmpeg.log`), `${result.stdout ?? ''}${result.stderr ?? ''}`);
  if (result.status !== 0) throw new Error(`ffmpeg failed (${result.status}); see ${path.relative(ROOT, path.join(OUT, `${NAME}.ffmpeg.log`))}`);
  console.log(`encoded ${path.relative(ROOT, CLIP)} (${fs.statSync(CLIP).size} bytes)`);
}

function stills(seconds) {
  if (fs.existsSync(STILLS) && fs.readdirSync(STILLS).length) throw new Error(`${path.relative(ROOT, STILLS)} is not empty: it is not overwritten`);
  fs.mkdirSync(STILLS, { recursive: true });
  for (const s of seconds) { const f = Math.round(s * FPS); fs.copyFileSync(path.join(FRAMES, `${String(f).padStart(5, '0')}.png`), path.join(STILLS, `t-${s.toFixed(1).padStart(4, '0')}.png`)); }
  console.log(`${seconds.length} stills in ${path.relative(ROOT, STILLS)}`);
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  try {
    if (option('stills', null)) stills(option('stills').split(',').map(Number));
    else if (flag('pairs-only')) pairs();
    else if (flag('encode-only')) encode();
    else { await render(); if (!keys) { pairs(); if (!flag('no-encode') && !UNTIL) encode(); } }
  } catch (error) { console.error(error.stack ?? error); process.exitCode = 1; }
}
