// COS-CLIP-04: spoiler 2, "Living Cosmos — through time", frame by frame (explicitly invoked tooling; local, nothing uploaded).
//
// The method of make-clip.mjs (COS-CLIP-01 / -03), whose browser, server, clock and layer this script reuses: a virtual clock
// injected before the page loads, every frame two ticks of 1/60 s, then the whole page captured; nothing recorded in real time.
// The page is not changed. The camera, the time and the views move only through the page's own API and controls.
// The same seconds in 16:9 and 9:16; it ends at 54 s, without a closing card (the card, the credits and the music are added
// elsewhere). No sound.
//
// Added on top of the page by this script, and only here: the title, the short subtitles, the two dips through the page's
// ground colour (#05060e), the Skip button and the speed selector hidden (the clip sets the years itself), and, so that no frame jumps, the parts of the interface that the page shows
// or hides at once (the time bar, the panel of the star, the details of the time bar, the straight-line warning, in 9:16 the
// footer and the "Show" box, and the dimming of the stars without motion) faded or folded in 0.4 s by the clip (their content
// is the page's).
// Every number of the subtitles is read from the data (assets/cosmos/cosmos-motion.json) and written as the page writes it;
// the numbers the page shows at the moments of the clip are read back from the page into the report.
//
//   node tools/cosmos-clip/make-time-clip.mjs --format 16x9|9x16                 all the frames, the pair check, the encode
//   node tools/cosmos-clip/make-time-clip.mjs --format 16x9 --keys 2,12,23       only the frames at these seconds, no encode
//   node tools/cosmos-clip/make-time-clip.mjs --format 16x9 --no-encode          all the frames and the pair check, no encode
//   node tools/cosmos-clip/make-time-clip.mjs --format 16x9 --pairs-only         the pair check of frames already made
//   node tools/cosmos-clip/make-time-clip.mjs --format 16x9 --encode-only        the encode of frames already made
//   node tools/cosmos-clip/make-time-clip.mjs --format 16x9 --stills 2,8,...     copies of frames already made (key frames)
// Output: exports/clips/ (not versioned). A finished clip, a non-empty frames folder: never overwritten.
import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { serve, openEdge } from './make-clip.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const argv = process.argv.slice(2); const flag = (name) => argv.includes(`--${name}`);
const option = (name, fallback) => { const k = argv.indexOf(`--${name}`); return k >= 0 && argv[k + 1] ? argv[k + 1] : fallback; };
const FORMAT = option('format', '16x9'); const VERTICAL = FORMAT === '9x16';
if (!['16x9', '9x16'].includes(FORMAT)) throw new Error(`--format 16x9 or 9x16, not ${FORMAT}`);
const FPS = 30; const SUBSTEPS = 2; const W = VERTICAL ? 540 : 1920; const H = VERTICAL ? 960 : 1080; const DPR = VERTICAL ? 2 : 1;
const OUT = path.resolve(ROOT, option('out', 'exports/clips')); const NAME = `living-cosmos-time-${FORMAT}`;
const FRAMES = path.join(OUT, `${NAME}-frames`); const KEYS_DIR = path.join(OUT, `${NAME}-keys`); const STILLS = path.join(OUT, `${NAME}-stills`); const CLIP = path.join(OUT, `${NAME}.mp4`);
const keys = option('keys', null)?.split(',').map(Number) ?? null;
const UNTIL = Number(option('until', 0)) || null; // trial runs: the frames up to this second only (never encoded)
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

// ---- The numbers, from the data, written as the page writes them.
const motion = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/cosmos/cosmos-motion.json'), 'utf8'));
const { formatYears } = await import(new URL('../../src/cosmos/cosmos-motion.js', import.meta.url));
const AC = motion.encounters.find((e) => e.key === 'alphaCentauri'); const GL = motion.encounters.find((e) => e.key === 'gliese710');
if (!AC || !GL) throw new Error('the closest approaches of Alpha Centauri and Gliese 710 are not in cosmos-motion.json');
const inYears = (y) => formatYears(y).replace(/^\+/, ''); // "+28,000 years" → "28,000 years"
// The Oort Cloud, NASA Science (https://science.nasa.gov/solar-system/oort-cloud/facts/, read 23 Dec 2026): "The inner edge of
// the Oort Cloud, however, is thought to be located between 2,000 and 5,000 AU from the Sun, with the outer edge being located
// somewhere between 10,000 and 100,000 AU from the Sun." (its opening paragraph: "between 5,000 and 100,000 astronomical units").
// "Through the Oort Cloud" only if the computed distance is beyond the farthest inner edge (5,000 AU) and within the outer one
// (100,000 AU); otherwise the distance itself.
export const OORT = Object.freeze({ innerAu: [2000, 5000], outerAu: [10000, 100000], url: 'https://science.nasa.gov/solar-system/oort-cloud/facts/' });
const throughOort = GL.au > OORT.innerAu[1] && GL.au < OORT.outerAu[1];
const GL_TEXT = throughOort ? `In ${inYears(GL.years)}, Gliese 710 passes through the Oort Cloud.` : `In ${inYears(GL.years)}, Gliese 710 passes ${(Math.round(GL.au / 100) * 100).toLocaleString('en-US')} AU from the Sun.`;
const AC_TEXT = `In ${inYears(AC.years)}, Alpha Centauri comes within ${AC.pc.toFixed(2)} parsecs.`;

// ---- The sequence (seconds of the clip; the same in both formats).
const END = 54;
const SKY_YEARS = 30000; // the time shown from Proxima at the end of its sequence ("from now to +30,000 years")
const GL_FROM = 4000; // the sequence of Gliese 710 starts this many years before its closest approach
const T = {
  title: { in: [0.3, 1.0], out: [3.2, 3.9] },
  zoom: [4.0, 9.6], // from the opening view of 100 pc to the Sun and Alpha Centauri
  openTime: 6.6, chooseAc: 9.0,
  acYears: [10.5, 22.0], acCamera: [10.0, 24.0],
  dipSky: 24.0, skyClick: 24.1, skyYears: [27.0, 34.0],
  dipGl: 36.0, glYears: [37.0, 44.5],
  fold: [48.0, 48.45], rewind: [48.4, 53.2], back: [48.2, 53.6],
};
const DIPS = [T.dipSky, T.dipGl]; const DIP_HOLD = { [T.dipSky]: 0.35, [T.dipGl]: 0.3 }; // dark until the page has switched
const SUBTITLES = [
  [16.6, 23.7, AC_TEXT],
  [28.0, 35.7, 'From Proxima, our Sun grows brighter.', 'sky'],
  [39.0, 47.7, GL_TEXT],
];
const FADE_S = 0.4;
// The cameras (the page's own control: target, distance, azimuth, elevation; pc and radians). ac.lift: the target moved down
// the screen by this fraction of the distance, so that the stars stand above the time bar. gl: a fixed view, chosen by
// projecting the Sun and the path of Gliese 710 (report.places) so that the three stand apart, above the time bar with its
// details, below the subtitle and clear of the panels; az turns slowly by azTurn over the sequence. In 9:16 the view looks
// nearly along the path of Gliese 710, so that the star stays where its long name fits whole beside it on a narrow screen
// (checked on every frame: report.cut).
const CAM = VERTICAL
  ? { ac: { distance: [3.5, 3.0], az: [-0.775 - 0.06, -0.775 + 0.06], el: 0.95, lift: 0.06 }, gl: { target: [0.0229, -0.0148, 0.0301], distance: 0.22, az: 0.3, el: 0.3, azTurn: 0.04 } }
  : { ac: { distance: [2.7, 2.3], az: [3.49 - 0.07, 3.49 + 0.07], el: 0.25, lift: 0.04 }, gl: { target: [0.0236, -0.0096, 0.0118], distance: 0.12, az: -0.44, el: 0.6, azTurn: 0.04 } };

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const ramp = (t, [a, b]) => clamp01((t - a) / (b - a));
const ease = (u) => u * u * (3 - 2 * u);
const easeInOut = (u) => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(u));
const lerp = (a, b, u) => a + (b - a) * u;
const add = (a, b) => a.map((v, k) => v + b[k]); const scale = (a, s) => a.map((v) => v * s); const mix = (a, b, u) => a.map((v, k) => lerp(v, b[k], u));
const upOf = (az, el) => [-Math.sin(el) * Math.cos(az), -Math.sin(el) * Math.sin(az), Math.cos(el)]; // cosmos-camera.js, move()
const angleMix = (a, b, u) => { const d = Math.atan2(Math.sin(b - a), Math.cos(b - a)); return a + d * u; };

/** What the layer on top shows at t: pure. */
export function overlayAt(t) {
  const title = ease(ramp(t, T.title.in)) * (1 - ease(ramp(t, T.title.out)));
  let fade = 0; for (const d of DIPS) fade = Math.max(fade, 1 - clamp01((t < d ? d - t : Math.max(0, t - d - (DIP_HOLD[d] ?? 0))) / 0.25));
  const line = SUBTITLES.find(([a, b]) => t >= a && t < b);
  const sub = line ? Math.min(clamp01((t - line[0]) / 0.5), clamp01((line[1] - t) / 0.5)) : 0;
  return { title, fade, card: 0, sub, text: line ? line[2] : '', where: line?.[3] ?? '' };
}

/** The years at t (null: not set by the clip at t). */
export function yearsAt(t) {
  if (t >= T.acYears[0] && t < T.dipSky) return AC.years * easeInOut(ramp(t, T.acYears));
  if (t >= T.dipSky && t < T.dipGl) return t < T.skyYears[0] ? 0 : SKY_YEARS * easeInOut(ramp(t, T.skyYears));
  if (t >= T.dipGl && t < T.rewind[0]) return GL.years - GL_FROM * (1 - easeInOut(ramp(t, T.glYears)));
  if (t >= T.rewind[0]) return GL.years * (1 - easeInOut(ramp(t, T.rewind)));
  return null;
}

/** The camera at t, from the places read in the page (P): a view of the page's control, or null (the page's own). */
export function cameraAt(t, P) {
  const view = (target, distance, az, el, lift) => ({ target: add(target, scale(upOf(az, el), -lift * distance)), distance, az, el });
  const acView = (u, years) => { const c = CAM.ac; const mid = scale(mix(P.ac0, P.ac1, years / AC.years), 0.5); return view(mid, lerp(c.distance[0], c.distance[1], u), lerp(c.az[0], c.az[1], u), c.el, c.lift); };
  if (t < T.zoom[0]) return null;
  if (t < T.acCamera[0]) { // from the opening view down to the two stars, eased
    const u = easeInOut(ramp(t, T.zoom)); const to = acView(0, 0); const h = P.home;
    return { target: mix(h.target, to.target, u), distance: Math.exp(lerp(Math.log(h.distance), Math.log(to.distance), u)), az: angleMix(h.az, to.az, u), el: lerp(h.el, to.el, u) };
  }
  if (t < T.dipSky) return acView(ramp(t, T.acCamera), yearsAt(t));
  if (t < T.dipGl) return null; // the sky from Proxima: the look is set below
  const g = CAM.gl; const gl = { target: g.target, distance: g.distance, az: g.az + g.azTurn * easeInOut(ramp(t, [T.dipGl, T.back[0]])), el: g.el };
  if (t < T.back[0]) return gl;
  const u = easeInOut(ramp(t, T.back)); const to = acView(0, 0);
  return { target: mix(gl.target, to.target, u), distance: Math.exp(lerp(Math.log(gl.distance), Math.log(to.distance), u)), az: angleMix(gl.az, to.az, u), el: lerp(gl.el, to.el, u) };
}

/** The parts of the interface that the clip fades or folds at t (1: as the page shows them). */
export function interfaceAt(t) {
  const time = t < T.openTime ? 1 : clamp01((t - T.openTime) / FADE_S);
  let star = 1; if (t >= T.chooseAc && t < T.chooseAc + FADE_S) star = (t - T.chooseAc) / FADE_S; if (t >= T.dipGl && t < T.dipGl + 0.6) star = 1; // the dip hides the switch at 36 s
  if (t >= T.fold[0] && t < T.fold[1] + 0.2) star = 1 - ramp(t, T.fold);
  const more = t >= T.fold[0] && t < T.fold[1] + 0.2 ? 1 - ramp(t, T.fold) : 1;
  // The warning is hidden by the page as soon as |years| <= 100,000 (TIME.warnYears): it folds in the 0.4 s before.
  const tWarn = T.rewind[0] + (T.rewind[1] - T.rewind[0]) * (Math.acos(1 - 2 * (1 - 1e5 / GL.years)) / Math.PI);
  const warn = t >= tWarn - FADE_S && t < tWarn + 0.2 ? clamp01((tWarn - t) / FADE_S) : 1;
  const before = VERTICAL ? 1 - ramp(t, [T.openTime - FADE_S, T.openTime]) : 1; // 9:16: .is-time hides them at once
  const mark = t >= T.chooseAc && t < T.chooseAc + FADE_S ? (t - T.chooseAc) / FADE_S : 1; // the ring and the name of the chosen star
  return { time, star, more, warn, tWarn, before, mark };
}

// ---- In the browser: the layer (title, subtitles, dips) and the step of one frame.
// The clip drives the years itself (yearsAt), never at one of the page's speeds: the speed selector is hidden for the whole clip
// (its place kept), so that nothing on screen says a speed that is not the one shown.
const LAYER_CSS = `
#cosmosSkip { visibility: hidden !important; }
#cosmosTimeSpeed { visibility: hidden !important; }
#cosmosStar, #cosmosTime { transition: none !important; }
.cosmos-label, .cosmos-marker { will-change: transform; rotate: 0.05deg; } /* a layer not snapped to whole pixels: the names move smoothly */
.clip-ghost { pointer-events: none; }
#clipLayer { position: fixed; inset: 0; z-index: 2147483000; pointer-events: none; font-family: Inter, ui-sans-serif, system-ui, sans-serif; color: #eef1ff; }
#clipFade { position: absolute; inset: 0; background: #05060e; opacity: 0; }
#clipTitle { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; opacity: 0; text-shadow: 0 0 28px #05060e, 0 0 8px #05060e; }
#clipTitle h1 { margin: 0; font-size: 84px; font-weight: 200; letter-spacing: 0.05em; }
#clipTitle .sub { margin: 18px 0 0; font-size: 28px; font-weight: 300; letter-spacing: 0.12em; color: #c9cde8; }
#clipSub { position: absolute; left: 0; right: 0; top: 164px; text-align: center; opacity: 0; }
#clipSub span { display: inline-block; max-width: 900px; padding: 7px 16px; background: rgba(5, 6, 14, 0.62); font-size: 21px; font-weight: 300; letter-spacing: 0.02em; line-height: 1.4; color: #eef1ff; }`;
// 9:16 (CSS px, x2 on the video): the subtitles under the page's tab bar (y 290 px of 1920), in the safe zone of Reels; in the
// sky from Proxima, where the time bar stands under the tabs, over the lower part of the sky (above its bottom sheet).
const VERTICAL_CSS = `
#clipTitle h1 { font-size: 54px; } #clipTitle .sub { margin-top: 14px; font-size: 21px; }
#clipSub { top: 145px; left: 14px; right: 14px; }
#clipSub.is-sky { top: 392px; }
#clipSub span { padding: 6px 12px; font-size: 21px; line-height: 1.36; }`;
const LAYER = (css, measure) => `(() => {
  const style = document.createElement('style'); style.textContent = ${JSON.stringify(css)}; document.head.append(style);
  const layer = document.createElement('div'); layer.id = 'clipLayer'; layer.setAttribute('aria-hidden', 'true');
  layer.innerHTML = '<div id="clipFade"></div><div id="clipTitle"><h1>Living Cosmos</h1><p class="sub">Through time</p></div><div id="clipSub"><span></span></div>';
  document.body.append(layer);
  const $ = (id) => document.getElementById(id); const text = $('clipSub').firstElementChild; const A = () => window.LUMINOMORPHISM_COSMOS;
  /** A part of the time bar folded to f (1: as the page shows it): height, opacity and the gap of the bar before it. */
  const FOLDED = ['maxHeight', 'opacity', 'overflow', 'marginTop', 'boxSizing', 'paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'];
  const fold = (el, f) => {
    if (f >= 1 || el.hidden) { for (const k of FOLDED) el.style[k] = ''; return; }
    const cs = getComputedStyle(el.parentElement); const gap = parseFloat(cs.rowGap) || 0;
    if (!el.dataset.clipHeight) { const own = getComputedStyle(el); el.dataset.clipHeight = String(el.offsetHeight); el.dataset.clipBox = JSON.stringify(['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].map((k) => parseFloat(own[k]) || 0)); }
    const [pt, pb, bt, bb] = JSON.parse(el.dataset.clipBox); // the padding and the border fold with the height (border-box)
    el.style.overflow = 'hidden'; el.style.boxSizing = 'border-box'; el.style.maxHeight = (Number(el.dataset.clipHeight) * f).toFixed(2) + 'px'; el.style.opacity = f.toFixed(4); el.style.marginTop = (-gap * (1 - f)).toFixed(2) + 'px';
    el.style.paddingTop = (pt * f).toFixed(2) + 'px'; el.style.paddingBottom = (pb * f).toFixed(2) + 'px'; el.style.borderTopWidth = (bt * f).toFixed(2) + 'px'; el.style.borderBottomWidth = (bb * f).toFixed(2) + 'px';
  };
  // The name of the chosen star: the page puts it beside the star, on the side that keeps it off the interface (COS-06f) and
  // within the screen; when that side changes, or the edge of the screen moves it, the clip lets it glide there (its place
  // relative to the star eased over ~0.15 s) instead of one frame. Where the page puts it is unchanged; only the way there.
  const xy = (el) => { const m = /translate\\(([-\\d.]+)px, ([-\\d.]+)px\\)/.exec(el.style.transform); return m ? [Number(m[1]), Number(m[2])] : null; };
  const glide = { cur: null, from: null, to: null, t: 1 };
  const glideLabel = (ms, reset) => {
    const el = document.querySelector('.cosmos-label-star'); const mk = document.querySelector('.cosmos-marker');
    el.style.translate = ''; const L = el.style.visibility === 'visible' ? xy(el) : null; const M = mk.style.visibility === 'visible' ? xy(mk) : null;
    if (!L || !M || reset) { glide.cur = null; return; }
    const target = [L[0] - M[0], L[1] - M[1]]; if (!glide.cur) Object.assign(glide, { cur: target, from: target, to: target, t: 1 });
    if (Math.hypot(target[0] - glide.to[0], target[1] - glide.to[1]) > 0.01) Object.assign(glide, { from: glide.cur, to: target, t: 0 }); // eased from where it is, over 0.4 s
    glide.t = Math.min(1, glide.t + ms / 400); const u = glide.t * glide.t * (3 - 2 * glide.t);
    glide.cur = glide.from.map((v, a) => v + (glide.to[a] - v) * u);
    const d = glide.cur.map((v, a) => v - target[a]); el.style.translate = glide.t < 1 ? d[0].toFixed(2) + 'px ' + d[1].toFixed(2) + 'px' : '';
  };
  // A text that changes after resting (the years leaving "now", the name of the star becoming "... · predicted"): the old text
  // fades out over 0.25 s where it stood while the new one fades in. A text already changing (the years running) is not faded.
  const texts = new Map();
  const dissolve = (el, ms, follow) => {
    let s = texts.get(el); const shown = el.offsetParent !== null && getComputedStyle(el).visibility === 'visible';
    if (!s) { s = { text: el.textContent, rest: 0, ghost: null, t: 1, box: null }; texts.set(el, s); }
    if (el.textContent !== s.text) {
      if (s.rest >= 300 && shown && s.box && !s.ghost) {
        const g = s.box.clone; g.classList.add('clip-ghost'); g.removeAttribute('id');
        if (follow) el.parentElement.append(g); else { const p = el.offsetParent; const r = p.getBoundingClientRect(); Object.assign(g.style, { position: 'absolute', margin: '0', left: (s.box.left - r.left - p.clientLeft) + 'px', top: (s.box.top - r.top - p.clientTop) + 'px', width: s.box.width + 'px' }); p.append(g); }
        s.ghost = g; s.t = 0;
      }
      s.text = el.textContent; s.rest = 0;
    } else s.rest += ms;
    if (s.ghost) { s.t = Math.min(1, s.t + ms / 250); const u = s.t * s.t * (3 - 2 * s.t);
      if (follow) { s.ghost.style.transform = el.style.transform; s.ghost.style.translate = el.style.translate; s.ghost.style.visibility = el.style.visibility; } // not its fading in (filter): the old text fades only by its own
      s.ghost.style.opacity = ((1 - u) * (follow ? Number(el.style.opacity || 1) : 1)).toFixed(4); el.dataset.clipIn = u.toFixed(4);
      if (s.t >= 1 || !shown) { s.ghost.remove(); s.ghost = null; delete el.dataset.clipIn; } }
    if (shown) { const r = el.getBoundingClientRect(); s.box = { left: r.left, top: r.top, width: r.width, clone: el.cloneNode(true) }; } else s.box = null;
  };
  const inOf = (el) => (el.dataset.clipIn === undefined ? 1 : Number(el.dataset.clipIn));
  // The time bar: the page hides it during a flight (.is-travelling, a CSS transition of 0.6 s in real time); here over 0.6 s of
  // the clip's clock.
  const bar = { cur: 1 };
  const barLight = (ms) => { const to = document.body.classList.contains('is-travelling') ? 0 : 1; bar.cur = to > bar.cur ? Math.min(to, bar.cur + ms / 600) : Math.max(to, bar.cur - ms / 600); return bar.cur; };
  // The buttons of the time bar: their pressed look changes over 0.25 s, not in one frame (the colours are the page's, read
  // each frame); the PREDICTED tag comes in over 0.3 s when the page shows it.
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
  window.__clipStep = (ticks, ms, o, steps, ui) => {
    for (let k = 0; k < ticks; k += 1) { const s = steps[k] ?? {}; const app = A();
      if (still.cur !== still.to) { still.cur = still.to > still.cur ? Math.min(still.to, still.cur + ms / 400) : Math.max(still.to, still.cur - ms / 400); ownSetTime(still.tMyr, still.cur); }
      if (s.years !== undefined && s.years !== null) app.setYears(s.years);
      if (s.view) app.control.set(s.view);
      if (s.sun && app.sky && !app.sky.entry) { const v = app.sky.at.map((c) => -c); const n = Math.hypot(...v); app.sky.look.set({ az: Math.atan2(v[1], v[0]), el: Math.asin(v[2] / n) }); }
      app.redraw(); window.__clipClock.tick(ms); glideLabel(ms, o.fade > 0.98); } // after the page has drawn and placed the name
    for (const el of document.querySelectorAll('.cosmos-time-controls button')) soften(el, ticks * ms); comeIn($('cosmosTimePredicted'), ticks * ms);
    const starLabel = document.querySelector('.cosmos-label-star'); const timeNow = $('cosmosTimeNow');
    dissolve(starLabel, ticks * ms, true); dissolve(timeNow, ticks * ms, false);
    const markerLight = ui.mark; const labelLight = ui.mark * inOf(starLabel);
    document.querySelector('.cosmos-marker').style.filter = markerLight >= 1 ? '' : 'opacity(' + markerLight.toFixed(4) + ')';
    starLabel.style.filter = labelLight >= 1 ? '' : 'opacity(' + labelLight.toFixed(4) + ')'; timeNow.style.opacity = inOf(timeNow) >= 1 ? '' : inOf(timeNow).toFixed(4);
    const barK = barLight(ticks * ms); const timeLight = ui.time * barK; const travelling = document.body.classList.contains('is-travelling');
    $('cosmosTime').style.visibility = travelling && barK > 0 ? 'visible' : ''; // as the page's transition keeps it while it fades
    $('cosmosTime').style.opacity = timeLight >= 1 ? '' : timeLight.toFixed(4); $('cosmosStar').style.opacity = ui.star >= 1 ? '' : ui.star.toFixed(4);
    for (const el of document.querySelectorAll('.cosmos-footer, .cosmos-show')) el.style.opacity = ui.before >= 1 ? '' : ui.before.toFixed(4);
    fold($('cosmosTimeMore'), ui.more); fold($('cosmosTimeWarning'), ui.warn);
    if (ui.warn >= 1) delete $('cosmosTimeWarning').dataset.clipHeight; if (ui.more >= 1) delete $('cosmosTimeMore').dataset.clipHeight;
    $('clipTitle').style.opacity = o.title.toFixed(4); $('clipFade').style.opacity = o.fade.toFixed(4);
    if (text.textContent !== o.text) text.textContent = o.text; $('clipSub').style.opacity = o.sub.toFixed(4); $('clipSub').classList.toggle('is-sky', o.where === 'sky');
    const boxes = []; const name = document.querySelector('.cosmos-label-star'); // the name of the chosen star, never cut by the edge of the screen
    // (outside the page's own flights, .is-travelling, where the name of the star left behind fades out as the camera turns)
    if (!document.body.classList.contains('is-travelling') && name.style.visibility === 'visible' && Number(name.style.opacity || 1) * inOf(name) > 0.05) { const r = name.getBoundingClientRect(); if (r.left < -0.5 || r.right > innerWidth + 0.5) boxes.push(['cut', Math.round(r.left), Math.round(r.right)]); }
    if (!${measure}) return boxes; const box = (name, el) => { const r = el.getBoundingClientRect(); boxes.push([name, Math.round(r.top), Math.round(r.bottom)]); };
    if (o.title > 0.001) for (const el of $('clipTitle').children) box('title', el);
    if (o.sub > 0.001) box('subtitle', text);
    return boxes;
  };
  return 1;
})()`;

// ---- What the hand does, at its second (each step may wait, in real time, for what the page loads; the clock waits with it).
const A = 'window.LUMINOMORPHISM_COSMOS';
function actions(b) {
  const until = async (expression, ms = 60000) => { const from = Date.now(); while (!(await b.ev(expression))) { if (Date.now() - from > ms) throw new Error(`waited too long for ${expression}`); await sleep(40); } };
  const click = (id) => b.ev(`(document.getElementById(${JSON.stringify(id)}).click(), 1)`);
  const playing = (dir) => b.ev(`(${A}.playTime(${dir}), ${A}.time.rate = ${dir} * 1e-9, 1)`); // the button pressed; the years are the clip's (yearsAt)
  const list = [
    [T.openTime, async () => { await click('cosmosTimeOpen'); await until(`Boolean(${A}.time.motion) && document.getElementById('cosmosTimeNote').hidden`); await b.ev('(document.activeElement?.blur(), 1)'); }],
    [T.chooseAc, () => b.ev(`(${A}.choose(${AC.i}), 1)`)],
    [T.acYears[0], () => playing(1)],
    [T.acYears[1], () => click('cosmosTimePause')],
    [T.dipSky, async () => { // in the dip: now again, at Proxima Centauri (as Skip does), then its sky
      await b.ev(`(${A}.setYears(0), ${A}.choose(null), ${A}.flyTo(0), ${A}.travel?.clock.skip(), 1)`);
    }],
    [T.skyClick, async () => { await click('cosmosViewSky'); await b.ev('(document.activeElement?.blur(), 1)'); await until(`Boolean(${A}.sky)`); }],
    [T.skyYears[0], () => playing(1)],
    [T.skyYears[1], () => click('cosmosTimePause')],
    [T.dipGl, async () => { // in the dip: back to the neighbourhood, at the Sun, Gliese 710 chosen, the details open
      await b.ev(`(${A}.exitSky(), ${A}.flyTo(null), ${A}.travel?.clock.skip(), ${A}.setYears(${GL.years - GL_FROM}), ${A}.choose(${GL.i}), ${A}.showTimeDetails(true), 1)`);
    }],
    [T.glYears[0], () => playing(1)],
    [T.glYears[1], () => click('cosmosTimePause')],
    [T.fold[1], () => b.ev(`(${A}.showTimeDetails(false), ${A}.choose(null), 1)`)],
    [T.rewind[0], () => playing(-1)],
    [T.rewind[1], async () => { await click('cosmosTimeReset'); await b.ev('(document.activeElement?.blur(), 1)'); }],
  ];
  return list.map(([t, run]) => ({ frame: Math.round(t * FPS), run }));
}
// What the page shows, read back at these seconds (for the report: the numbers on screen).
const READS = [
  [9.9, 'today', `({ now: document.getElementById('cosmosTimeNow').textContent, sun: document.querySelector('.cosmos-label-sun')?.innerText })`],
  [23.9, 'alphaCentauri', `({ now: document.getElementById('cosmosTimeNow').textContent, predicted: !document.getElementById('cosmosTimePredicted').hidden, moment: document.querySelector('.cosmos-time-moment')?.getAttribute('aria-label'), star: document.querySelector('.cosmos-label-star')?.innerText })`],
  [26.9, 'proximaNow', `({ host: document.getElementById('cosmosSkyHost').textContent, now: document.getElementById('cosmosTimeNow').textContent, sun: document.getElementById('cosmosSkySun').textContent, note: document.getElementById('cosmosSkySunNote').textContent, sentence: document.getElementById('cosmosSkySentence').textContent, sunLabel: document.querySelector('.cosmos-label-sun')?.innerText })`],
  [35.9, 'proxima30kyr', `({ now: document.getElementById('cosmosTimeNow').textContent, sun: document.getElementById('cosmosSkySun').textContent, note: document.getElementById('cosmosSkySunNote').textContent, sentence: document.getElementById('cosmosSkySentence').textContent, sunLabel: document.querySelector('.cosmos-label-sun')?.innerText })`],
  [47.9, 'gliese710', `({ now: document.getElementById('cosmosTimeNow').textContent, warning: document.getElementById('cosmosTimeWarning').hidden ? null : document.getElementById('cosmosTimeWarning').textContent, list: document.getElementById('cosmosTimeList').innerText, chosen: ${A}.chosen?.facts.title, star: document.querySelector('.cosmos-label-star')?.innerText })`],
  [53.9, 'end', `({ now: document.getElementById('cosmosTimeNow').textContent, years: ${A}.time.years, predicted: !document.getElementById('cosmosTimePredicted').hidden, warning: !document.getElementById('cosmosTimeWarning').hidden, details: !document.getElementById('cosmosTimeMore').hidden, chosen: ${A}.chosen?.facts.title ?? null })`],
];

async function render() {
  if (!keys && fs.existsSync(CLIP)) throw new Error(`${path.relative(ROOT, CLIP)} exists: it is not overwritten (move it away first)`);
  const dir = keys ? KEYS_DIR : FRAMES;
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw new Error(`${path.relative(ROOT, dir)} is not empty: it is not overwritten (move it away first)`);
  fs.mkdirSync(dir, { recursive: true });
  const profile = path.join(OUT, 'work', `edge-${Date.now()}`); fs.mkdirSync(profile, { recursive: true });
  const { server, served } = await serve(); const b = await openEdge(profile, { width: W, height: H });
  const report = { format: FORMAT, keys, frames: 0, subtitles: SUBTITLES.map(([a, z, text]) => ({ from: a, to: z, text })), oort: { au: GL.au, throughOort, ...OORT }, reads: {} };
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
    // The opening of the page (10 s), played whole before frame 0, then 3 s for its interface and its calm to come in.
    for (let k = 0; k < 20 * 60 && (await b.ev("document.body.classList.contains('is-opening')")); k += 1) await b.ev('(window.__clipClock.tick(1000 / 60), 1)');
    if (await b.ev("document.body.classList.contains('is-opening')")) throw new Error('the opening has not ended');
    for (let k = 0; k < 3 * 60; k += 1) await b.ev('(window.__clipClock.tick(1000 / 60), 1)');
    // The places the cameras need (straight lines: two points each), read from the page with its motions loaded.
    await b.ev(`(${A}.openTime(true), 1)`); { const f = Date.now(); while (!(await b.ev(`Boolean(${A}.time.motion)`))) { if (Date.now() - f > 60000) throw new Error('no motions'); await sleep(40); } }
    const P = await b.ev(`(() => { const a = ${A}; const at = (i, y) => { a.setYears(y); return a.placeOf(i); };
      const r = { home: a.control.view, ac0: at(${AC.i}, 0), ac1: at(${AC.i}, ${AC.years}), gl0: at(${GL.i}, ${GL.years - GL_FROM}), gl1: at(${GL.i}, ${GL.years}), proxima: a.chosen?.i ?? null };
      a.openTime(false); return r; })()`);
    report.places = P;
    await b.ev(`(${A}.redraw(), window.__clipClock.tick(1000 / 60), 1)`);
    await b.ev(LAYER(VERTICAL ? LAYER_CSS + VERTICAL_CSS : LAYER_CSS, VERTICAL));
    report.safe = []; report.cut = [];
    await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: -40, y: -40 }); // the pointer off the page: no :hover, which the browser updates on its own clock
    await b.ev('document.fonts.ready.then(() => 1)');
    const todo = actions(b); const total = Math.round((UNTIL ?? END) * FPS); const started = Date.now();
    for (let f = 0; f < total; f += 1) {
      const t = f / FPS;
      for (const a of todo.filter((x) => x.frame === f)) await a.run();
      const steps = Array.from({ length: SUBSTEPS }, (_, k) => { const s = t + (k + 1) / (FPS * SUBSTEPS);
        return { years: yearsAt(s), view: cameraAt(s, P), sun: s >= T.dipSky && s < T.dipGl }; });
      const boxes = await b.ev(`window.__clipStep(${SUBSTEPS}, ${1000 / (FPS * SUBSTEPS)}, ${JSON.stringify(overlayAt(t))}, ${JSON.stringify(steps)}, ${JSON.stringify(interfaceAt(t))})`);
      for (const [what, a1, a2] of boxes) if (what === 'cut') report.cut.push({ t: +t.toFixed(2), left: a1, right: a2 }); // the star's name cut by the edge
      if (VERTICAL) for (const [what, top, bottom] of boxes) if (what !== 'cut' && (top * DPR < 250 || bottom * DPR > H * DPR - 420)) report.safe.push({ t: +t.toFixed(2), what, top: top * DPR, bottom: bottom * DPR }); // the safe zone of Reels
      for (const [s, name, expression] of READS) if (Math.round(s * FPS) === f) report.reads[name] = await b.ev(expression);
      const wanted = keys ? keys.some((s) => Math.round(s * FPS) === f) : true;
      if (wanted) {
        const shot = await b.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: !keys });
        fs.writeFileSync(keys ? path.join(dir, `t-${t.toFixed(2).padStart(5, '0')}.png`) : path.join(dir, `${String(f).padStart(5, '0')}.png`), Buffer.from(shot.data, 'base64'));
        report.frames += 1;
      }
      if (f % 150 === 0) console.log(`frame ${f}/${total} t=${t.toFixed(1)} s, ${((Date.now() - started) / 1000).toFixed(0)} s elapsed`);
    }
  } finally {
    report.errors = b.log.errors; report.console = b.log.console; report.external = b.log.external; report.requests = served.length;
    b.close(); server.close();
    for (let i = 0; i < 20; i += 1) { try { fs.rmSync(profile, { recursive: true, force: true }); break; } catch { await sleep(250); } } // the profile of this run only
    fs.writeFileSync(path.join(OUT, `${NAME}${keys ? '-keys' : ''}.report.json`), `${JSON.stringify(report, null, 1)}\n`);
  }
  console.log(JSON.stringify({ frames: report.frames, page: report.page, reads: report.reads, safe: report.safe.length, cut: report.cut?.length, errors: report.errors, console: report.console, external: report.external }));
  if (report.safe.length) throw new Error(`${report.safe.length} frames with text outside the safe zone; see the report`);
  if (report.cut?.length) throw new Error(`${report.cut.length} frames with the star's name cut by the edge of the screen; see the report`);
}

/** Every pair of frames: the mean squared difference (ffmpeg psnr); a jump is a pair above 3x the median of the 12 around it
 *  and above 2 (the criterion of COS-CLIP-01 / -03). */
function pairs() {
  const stats = path.join(OUT, `${NAME}-pairs.psnr.log`);
  const r = spawnSync('ffmpeg', ['-hide_banner', '-framerate', String(FPS), '-i', path.join(FRAMES, '%05d.png'), '-framerate', String(FPS), '-start_number', '1', '-i', path.join(FRAMES, '%05d.png'),
    '-lavfi', `[0][1]psnr=stats_file='${stats.replace(/\\/g, '/').replace(/:/g, '\\:')}'`, '-f', 'null', '-'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg psnr failed: ${r.stderr}`);
  const mse = fs.readFileSync(stats, 'utf8').trim().split('\n').map((l) => Number(/mse_avg:([\d.]+)/.exec(l)[1]));
  const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const jumps = []; const duplicates = []; const top = [];
  for (let k = 0; k < mse.length; k += 1) {
    const m = median(mse.slice(Math.max(0, k - 6), k).concat(mse.slice(k + 1, k + 7)));
    if (mse[k] > 3 * m && mse[k] > 2) jumps.push({ pair: [k, k + 1], t: +(k / FPS).toFixed(2), mse: +mse[k].toFixed(2), around: +m.toFixed(2) });
    if (mse[k] < 0.05 && m > 0.5) duplicates.push({ pair: [k, k + 1], t: +(k / FPS).toFixed(2), mse: +mse[k].toFixed(3), around: +m.toFixed(2) });
    top.push([k, mse[k]]);
  }
  top.sort((a, c) => c[1] - a[1]);
  const result = { pairs: mse.length, jumps, duplicates, highest: top.slice(0, 10).map(([k, v]) => ({ t: +(k / FPS).toFixed(2), mse: +v.toFixed(2) })),
    medianPerSecond: Array.from({ length: Math.ceil(mse.length / FPS) }, (_, s) => +median(mse.slice(s * FPS, s * FPS + FPS)).toFixed(2)), min: +Math.min(...mse).toFixed(3) };
  fs.writeFileSync(path.join(OUT, `${NAME}-pairs.json`), `${JSON.stringify(result, null, 1)}\n`);
  console.log(JSON.stringify({ pairs: result.pairs, jumps: jumps.length, duplicates: duplicates.length, highest: result.highest.slice(0, 3), min: result.min }));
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
