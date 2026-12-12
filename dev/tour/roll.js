// LOT 74: the credits roll of the documentary form - bottom to top over the constellation, after the score, then the closing
// card on clean black. The roll moves a whole number of device pixels every 1/60 s of the score clock (`tick`), so every frame
// of the 30 frames/s file moves by the same even number of pixels (2 x tick), whatever frame of the 60 frames/s capture it takes;
// the tick index is locked to the first frame of the roll (its phase), then read from the clock, never counted. The window
// fades the text in and out at both edges (the page's mask gradient). The constellation behind it is still but for a very slow
// drift; a live observatory lights when the roll reaches its chapter; the constellation is gone before the closing card.
// Built before its cut, a block per frame: laid out as hidden text (the layout of the page), then drawn once into a canvas of
// its own (paintBlock); the constellation too (paintSky). What is seen is ONE canvas (the screen), redrawn every frame from
// those: nothing in the page moves, so the compositor has nothing to raster or wait for on the way (moving laid-out text, then
// moving canvas layers, held the recorded picture for ~0.2 s now and then while the page itself stepped on every frame).
// Owns its DOM; dispose() removes it. Plain text only (textContent).
import { constellationBackdrop } from './constellation.js';

export const ROLL = Object.freeze({
  tickHz: 60, fadeInSec: 1.6, skyOutSec: 1.5, finalInSec: 0.8, lightSec: 1.2, drift: 0.035, underText: 0.35,
  inkPad: 16, // LOT 74b: a lit node within this many px (vertically) of a line of text stays at underText, then 20 px to full
  minLinePx: 1.3, // LOT 74b: the constellation's lines and circles, at least this wide (CSS px) in both formats
  mask: Object.freeze([0.09, 0.91]), // the window's fade at both edges (fractions of its height), as .tour-roll-window's mask
  window: Object.freeze({ '16x9': Object.freeze([0.05, 0.95]), '9x16': Object.freeze([0.10, 0.78]) }), // fractions of the height
});

/**
 * The pace: `tick` device pixels per 1/60 s (an integer), each line visible about `visibleSec` (as the window height allows), faster
 * only if the whole content would not pass within `sec`.
 */
export function rollPace({ windowPx, contentPx, sec, visibleSec }) {
  const want = Math.max(1, Math.round(windowPx / (visibleSec * ROLL.tickHz)));
  const need = Math.ceil((windowPx + contentPx) / (sec * ROLL.tickHz));
  const tick = Math.max(want, need);
  return { tick, stepPerFrame30: 2 * tick, visibleSec: windowPx / (tick * ROLL.tickHz), endSec: (windowPx + contentPx) / (tick * ROLL.tickHz), fits: need <= want };
}

/** Tick index at score time t, the roll starting at t0 with the given phase (fraction of a tick at its first frame). */
export const rollTick = (t, t0, phase) => Math.max(0, Math.round((t - t0) * ROLL.tickHz - phase));

const clamp01 = (x) => Math.min(1, Math.max(0, x));

/** Greedy word wrap of `text` to `width` CSS px with the context's font (as the page breaks it: at spaces). */
export function wrap(ctx, text, width) {
  const words = String(text).split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) { lines.push(line); line = word; } else line = next;
  }
  if (line || !lines.length) lines.push(line);
  return lines;
}

export function createRoll({ stage, blocks, drawing, final, t0, sec, finalSec, visibleSec, format, doc = document, win = window }) {
  const root = doc.createElement('div');
  root.className = 'tour-roll';
  root.style.opacity = '0';
  const sky = doc.createElement('div');
  sky.className = 'tour-roll-bg';
  sky.append(constellationBackdrop(drawing, doc));
  const [top, bottom] = ROLL.window[format];
  const frame = doc.createElement('div');
  frame.className = 'tour-roll-window';
  frame.style.top = `${top * 100}%`;
  frame.style.bottom = `${(1 - bottom) * 100}%`;
  const content = doc.createElement('div');
  content.className = 'tour-roll-content';
  const heads = new Map(); // chapter id -> its section
  const sections = [];
  const queue = [...blocks];
  let unpainted = null;
  // One step per displayed frame (build()): a block's text is added (hidden: layout only), then, the next frame, drawn into its
  // canvas; the layout of the whole roll is never done in one frame.
  function addBlock(b) {
    const section = doc.createElement('section');
    section.className = `tour-roll-block is-${b.kind}`;
    section.style.visibility = 'hidden';
    section.style.position = 'relative';
    if (b.head) {
      const h = doc.createElement('h3'); h.textContent = b.head; section.append(h);
      if (b.kind === 'chapter') heads.set(b.id, section);
    }
    if (b.text) { const p = doc.createElement('p'); p.textContent = b.text; section.append(p); }
    // LOT 74b: a pair - the role (left, aligned right; above in 9:16), the name and its licence (right, aligned left)
    for (const r of b.rows || []) {
      const row = doc.createElement('div'); row.className = 'tour-roll-row';
      const role = doc.createElement('p'); role.className = 'is-role'; role.textContent = r.role;
      const col = doc.createElement('div'); col.className = 'tour-roll-name';
      const name = doc.createElement('p'); name.textContent = r.text; col.append(name);
      if (r.licence) { const lic = doc.createElement('p'); lic.className = 'is-licence'; lic.textContent = r.licence; col.append(lic); }
      row.append(role, col); section.append(row);
    }
    for (const l of b.lines || []) {
      const p = doc.createElement('p');
      if (typeof l === 'string') p.textContent = l; else { p.textContent = l.text; p.className = `is-${l.kind}`; }
      section.append(p);
    }
    content.append(section);
    sections.push(section);
    unpainted = section;
  }

  /** Draws a laid-out block into a canvas of its own (not in the page: the screen draws it): each text of it (heading, line, role,
   *  name, licence) where the page laid it out, in its styles, aligned as the page aligns it, wrapped to its width. Keeps where
   *  the ink is (a box per line of text, CSS px in the block) for the lit points under the text. */
  const painted = new Map(); // section -> its canvas
  const inkOf = new Map(); // section -> [{ x0, x1, y0, y1 }]
  function paintBlock(section) {
    const dpr = win.devicePixelRatio || 1;
    const w = section.offsetWidth; const h = section.offsetHeight;
    const canvas = doc.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * dpr)); canvas.height = Math.max(1, Math.round(h * dpr));
    const ctx = canvas.getContext('2d', { alpha: true });
    ctx.scale(dpr, dpr);
    ctx.textBaseline = 'middle';
    const box = section.getBoundingClientRect();
    const ink = [];
    for (const el of section.querySelectorAll('h3, p')) {
      const cs = win.getComputedStyle(el);
      const size = parseFloat(cs.fontSize);
      const lh = parseFloat(cs.lineHeight) || size * 1.2;
      const r = el.getBoundingClientRect();
      const left = r.left - box.left + (parseFloat(cs.paddingLeft) || 0); const top = r.top - box.top + (parseFloat(cs.paddingTop) || 0);
      const width = el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
      ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      ctx.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
      ctx.fillStyle = cs.color;
      const align = cs.textAlign === 'right' || cs.textAlign === 'end' ? 'right' : cs.textAlign === 'center' ? 'center' : 'left';
      ctx.textAlign = align;
      const x = align === 'right' ? left + width : align === 'center' ? left + width / 2 : left;
      const text = cs.textTransform === 'uppercase' ? el.textContent.toUpperCase() : el.textContent;
      wrap(ctx, text, width).forEach((line, i) => {
        const y = top + lh * (i + 0.5);
        ctx.fillText(line, x, y);
        const lw = ctx.measureText(line).width; const x0 = align === 'right' ? x - lw : align === 'center' ? x - lw / 2 : x;
        ink.push({ x0, x1: x0 + lw, y0: y - size / 2, y1: y + size / 2 });
      });
    }
    inkOf.set(section, ink);
    painted.set(section, canvas);
  }
  content.style.willChange = 'auto'; // layout only: nothing of it is drawn by the page
  sky.style.willChange = 'auto';
  frame.style.visibility = 'hidden'; // its text is laid out, not drawn
  frame.append(content);
  const screen = doc.createElement('canvas'); // all that is seen of the roll but the closing card
  screen.className = 'tour-roll-screen';
  Object.assign(screen.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%' });
  screen.setAttribute('aria-hidden', 'true');
  const closing = doc.createElement('div');
  closing.className = 'tour-roll-final';
  closing.style.opacity = '0';
  const title = doc.createElement('p'); title.className = 'tour-roll-final-title'; title.textContent = final.title;
  closing.append(title);
  if (final.signature) { const sig = doc.createElement('p'); sig.className = 'tour-roll-final-signature'; sig.textContent = final.signature; closing.append(sig); }
  root.append(sky, frame, screen, closing);
  stage.append(root);

  const svgSky = sky.querySelector('svg');
  const lit = new Map(); // id -> its point { x, y, r (stage CSS px), fill }, once the constellation is painted
  let skyPainted = false;
  let skyCanvas = null;
  /**
   * The constellation, drawn once into a canvas (its lines and open circles, with the page's colours and widths; the SVG is then
   * hidden) and the lit points kept as data: the screen draws both every frame.
   */
  function paintSky() {
    skyPainted = true;
    const dpr = win.devicePixelRatio || 1;
    const host = sky.getBoundingClientRect(); const r = svgSky.getBoundingClientRect();
    const vb = svgSky.viewBox.baseVal; const k = Math.min(r.width / vb.width, r.height / vb.height);
    const ox = r.left - host.left + (r.width - vb.width * k) / 2; const oy = r.top - host.top + (r.height - vb.height * k) / 2;
    const canvas = doc.createElement('canvas');
    canvas.width = Math.max(1, Math.round(host.width * dpr)); canvas.height = Math.max(1, Math.round(host.height * dpr));
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * ox, dpr * oy);
    const style = (el) => win.getComputedStyle(el);
    for (const el of svgSky.querySelectorAll('polyline, circle:not(.lit)')) {
      const cs = style(el);
      ctx.strokeStyle = cs.stroke; ctx.lineWidth = Math.max(parseFloat(cs.strokeWidth) || 1, ROLL.minLinePx / k); // LOT 74b: never thinner than minLinePx on the stage
      const dash = cs.strokeDasharray && cs.strokeDasharray !== 'none' ? cs.strokeDasharray.split(/[\s,]+/).map(parseFloat).filter(Number.isFinite) : [];
      ctx.setLineDash(dash); // LOT 85: the dashed ring of an observatory in development
      ctx.beginPath();
      if (el.tagName.toLowerCase() === 'polyline') { [...el.points].forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); } else ctx.arc(el.cx.baseVal.value, el.cy.baseVal.value, el.r.baseVal.value, 0, 2 * Math.PI);
      ctx.stroke();
    }
    const base = root.getBoundingClientRect();
    for (const c of svgSky.querySelectorAll('circle.lit')) {
      lit.set(c.dataset.id, { x: host.left - base.left + ox + c.cx.baseVal.value * k, y: host.top - base.top + oy + c.cy.baseVal.value * k, r: c.r.baseVal.value * k, fill: style(c).fill });
    }
    svgSky.style.display = 'none';
    skyCanvas = canvas;
  }
  let measure = null;
  let under = null;
  let phase = null;
  const last = {};
  const set = (key, el, prop, value) => { if (last[key] !== value) { last[key] = value; el.style[prop] = value; } };

  /** One step per frame while the roll is built: draws the block added last frame, or adds the next; measures once all are in. */
  function build() {
    if (measure) return true;
    if (!skyPainted) { paintSky(); return false; }
    if (unpainted) { paintBlock(unpainted); unpainted = null; return false; }
    if (queue.length) { addBlock(queue.shift()); return false; }
    prepare();
    return true;
  }

  /** Layout (once, before the roll starts): device pixels of the window and the content, each chapter's heading. Adds what
   *  build() has not added yet. */
  function prepare() {
    if (measure) return { ...measure, t0, sec, finalSec };
    if (!skyPainted) paintSky();
    if (unpainted) { paintBlock(unpainted); unpainted = null; }
    while (queue.length) { addBlock(queue.shift()); paintBlock(unpainted); unpainted = null; }
    const dpr = win.devicePixelRatio || 1;
    const windowPx = Math.round(frame.clientHeight * dpr);
    const contentPx = Math.round(content.offsetHeight * dpr);
    const pace = rollPace({ windowPx, contentPx, sec, visibleSec });
    const chapters = Object.fromEntries([...heads].map(([id, sec_]) => [id, Math.round(sec_.offsetTop * dpr)]));
    // where each lit point is (stage CSS px) and the text column of the window: a lit point under the text fades (the text never)
    const origin = root.getBoundingClientRect(); const col = content.getBoundingClientRect(); const fr = frame.getBoundingClientRect();
    // the ink of the roll: a box per line of text, x on the stage, y in the content (CSS px)
    const ink = sections.flatMap((s) => { const r = s.getBoundingClientRect(); const dx = r.left - origin.left; const dy = r.top - col.top; return (inkOf.get(s) || []).map((q) => ({ x0: q.x0 + dx, x1: q.x1 + dx, y0: q.y0 + dy, y1: q.y1 + dy })); });
    under = { top: fr.top - origin.top, bottom: fr.bottom - origin.top, skyH: sky.offsetHeight, points: Object.fromEntries(lit), ink };
    // the screen and the window's layer, in device pixels; each block at whole device pixels in the content, left in the window
    screen.width = Math.max(1, Math.round(origin.width * dpr)); screen.height = Math.max(1, Math.round(origin.height * dpr));
    screen.style.width = `${screen.width / dpr}px`; screen.style.height = `${screen.height / dpr}px`; // one canvas pixel per device pixel
    view = screen.getContext('2d', { alpha: true });
    layer = doc.createElement('canvas');
    layer.width = Math.max(1, Math.round(fr.width * dpr)); layer.height = Math.max(1, windowPx);
    layerCtx = layer.getContext('2d', { alpha: true });
    layerAt = { x: Math.round((fr.left - origin.left) * dpr), y: Math.round((fr.top - origin.top) * dpr) };
    const m = layerCtx.createLinearGradient(0, 0, 0, layer.height);
    m.addColorStop(0, 'rgba(0,0,0,0)'); m.addColorStop(ROLL.mask[0], '#000'); m.addColorStop(ROLL.mask[1], '#000'); m.addColorStop(1, 'rgba(0,0,0,0)');
    mask = m;
    placed = sections.map((s) => { const r = s.getBoundingClientRect(); return { canvas: painted.get(s), top: Math.round((r.top - col.top) * dpr), left: Math.round((r.left - fr.left) * dpr) }; }).filter((b) => b.canvas);
    measure = { dpr, windowPx, contentPx, ...pace, chapters };
    return { ...measure, t0, sec, finalSec };
  }

  let view = null; let layer = null; let layerCtx = null; let layerAt = null; let mask = null; let placed = [];
  let blank = false;
  /** The frame, drawn: the constellation (drifting), its lit points, the text through the window's mask. */
  function draw(yDev, u, skyAlpha, text, lights) {
    const { dpr } = measure;
    if (skyAlpha <= 0 && !text) { if (!blank) { view.clearRect(0, 0, screen.width, screen.height); blank = true; } return; }
    blank = false;
    view.globalAlpha = 1;
    view.clearRect(0, 0, screen.width, screen.height);
    const dy = -u * ROLL.drift * under.skyH; // CSS px
    if (skyAlpha > 0) {
      view.globalAlpha = skyAlpha;
      view.drawImage(skyCanvas, 0, dy * dpr);
      for (const [id, v] of lights) {
        const p = lit.get(id); if (!p || v <= 0) continue;
        view.globalAlpha = skyAlpha * v; view.fillStyle = p.fill;
        view.beginPath(); view.arc(p.x * dpr, (p.y + dy) * dpr, p.r * dpr, 0, 2 * Math.PI); view.fill();
      }
      view.globalAlpha = 1;
    }
    if (text) {
      const g = layerCtx;
      g.globalCompositeOperation = 'source-over';
      g.clearRect(0, 0, layer.width, layer.height);
      for (const b of placed) {
        const y = yDev + b.top;
        if (y + b.canvas.height <= 0 || y >= layer.height) continue;
        g.drawImage(b.canvas, b.left, y);
      }
      g.globalCompositeOperation = 'destination-in';
      g.fillStyle = mask; g.fillRect(0, 0, layer.width, layer.height);
      g.globalCompositeOperation = 'source-over';
      view.drawImage(layer, layerAt.x, layerAt.y);
    }
  }

  /** How far (CSS px, vertically) a point of radius r at y on the stage is from the band of the nearest line of text inside the
   *  window, the content at `offset` below the window's top; Infinity when no text is in the window. Vertical only: a node on the
   *  row of a line, even beside it or between the two columns, is behind that line (LOT 74b, contrast measured on the MP4). */
  function inkDistance(x, y, r, offset) {
    let best = Infinity;
    for (const q of under.ink) {
      const top = Math.max(under.top + offset + q.y0, under.top); const bottom = Math.min(under.top + offset + q.y1, under.bottom);
      if (bottom <= top) continue;
      const d = Math.max(top - (y + r), (y - r) - bottom, 0);
      if (d < best) { best = d; if (d === 0) break; }
    }
    return best;
  }

  /** Every displayed frame, with the score time of that frame. */
  function update(t) {
    if (t === null) return;
    if (!measure) { if (t < t0) { build(); return; } prepare(); } // not built by the cut: the rest at once
    set('root', root, 'opacity', String(clamp01((t - t0) / ROLL.fadeInSec)));
    if (t < t0) return;
    if (phase === null) phase = (((t - t0) * ROLL.tickHz) % 1 + 1) % 1;
    const k = rollTick(t, t0, phase);
    const yDev = measure.windowPx - k * measure.tick;
    const end = t0 + sec;
    const u = clamp01((t - t0) / sec);
    const skyAlpha = 1 - clamp01((t - (end - ROLL.skyOutSec)) / ROLL.skyOutSec);
    const lights = [];
    for (const [id, top] of Object.entries(measure.chapters)) {
      if (!lit.has(id)) continue;
      const at = t0 + (top / measure.tick + phase) / ROLL.tickHz; // the heading reaches the bottom of the window
      const p = under.points[id];
      // LOT 74b: the distance (px, vertical) of the point from the nearest line of text in the window (as the roll stands at this
      // frame); within ROLL.inkPad of a line it shows at ROLL.underText, full 20 px farther
      const y = p.y - u * ROLL.drift * under.skyH;
      const f = ROLL.underText + (1 - ROLL.underText) * clamp01((inkDistance(p.x, y, p.r, yDev / measure.dpr) - ROLL.inkPad) / 20);
      lights.push([id, clamp01((t - at) / ROLL.lightSec) * f]);
    }
    draw(yDev, u, skyAlpha, t < end, lights);
    set('final', closing, 'opacity', String(clamp01((t - end) / ROLL.finalInSec)));
  }

  /** When each chapter lights its observatory (score time), for the report. */
  const lightTimes = () => (measure ? Object.fromEntries(Object.entries(measure.chapters).map(([id, top]) => [id, +(t0 + (top / measure.tick + (phase ?? 0)) / ROLL.tickHz).toFixed(2)])) : null);

  return Object.freeze({ build, prepare, update, get pending() { return queue.length; }, lightTimes, get measure() { return measure; }, elements: { root, content, frame, closing, sky, screen }, dispose: () => root.remove() });
}
