// LOT 59: the director's stage layers above the observatory iframes: a discreet lower-third caption (observation
// line + one line per cited source) and a neutral card (loading / unavailable / constellation / end). Platform
// typography (Inter, styles/inter.css). Plain text only (textContent), no animation beyond opacity.
// LOT 60: the caption sits on a discreet semi-opaque band; its palette lives here (one source, applied as CSS
// variables) and its contrast is checked on the worst backdrop - white (Himalaya snow, white clouds) - as bar-contrast.
import { SIMULATED_LABEL } from './simulated-time.js';
import { constellationSvg } from './constellation.js';
import { createRoll } from './roll.js';
import { composite, contrastRatio, parseCssColor } from '../../src/protein/protein-layout-checks.js';

export const CAPTION_MIN_CONTRAST = 4.5;
export const CAPTION_STYLE = Object.freeze({
  band: 'rgba(6, 8, 13, 0.78)',
  line: 'rgb(233, 238, 246)',
  sources: 'rgb(167, 179, 196)',
  warn: 'rgb(233, 196, 106)',
});
export const CAPTION_BACKDROPS = Object.freeze({ 'white (snow, clouds)': [255, 255, 255], 'mid grey': [128, 128, 128], black: [0, 0, 0] });

/** Contrast of each caption text colour on the band over each backdrop -> { min, worst, rows }. Colours: CSS strings. */
export function captionContrast({ band, texts }, backdrops = CAPTION_BACKDROPS) {
  const b = parseCssColor(band);
  const rows = [];
  for (const [name, under] of Object.entries(backdrops)) {
    const bg = composite(b.rgb, b.a, under);
    for (const [id, css] of Object.entries(texts)) {
      const c = parseCssColor(css);
      const text = c.a < 1 ? composite(c.rgb, c.a, bg) : c.rgb;
      rows.push({ text: id, backdrop: name, ratio: Math.round(contrastRatio(text, bg) * 100) / 100 });
    }
  }
  const worst = rows.reduce((w, r) => (r.ratio < w.ratio ? r : w), rows[0]);
  return { min: worst.ratio, worst, pass: worst.ratio >= CAPTION_MIN_CONTRAST, rows };
}

export function createStageUi({ root, doc = document, simulatedAt = null }) {
  const card = doc.createElement('div');
  card.className = 'tour-card';
  card.setAttribute('aria-live', 'polite');
  const caption = doc.createElement('div');
  caption.className = 'tour-caption';
  root.append(card, caption);
  for (const [key, value] of Object.entries(CAPTION_STYLE)) root.style.setProperty(`--cap-${key}`, value);
  if (simulatedAt) { // LOT 67: on every frame, cards and transitions included
    const badge = doc.createElement('p');
    badge.className = 'tour-simulated';
    badge.textContent = `${SIMULATED_LABEL} · ${simulatedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
    root.append(badge);
  }
  let cardOn = false;
  let typed = null; // LOT 74: { text, at, cps, shown, nodes }
  let roll = null;

  const fade = (el, opacity, seconds) => {
    el.style.transition = seconds > 0 ? `opacity ${seconds}s linear` : 'none';
    el.style.opacity = String(opacity);
  };

  /** LOT 74: the one typed line - the same line again (a refresh) keeps its progress; the band shows from its first letter. */
  function setTyped(c) {
    if (typed && typed.at === c.at && typed.prefix === c.prefix) { typed.text = c.text; typed.cps = c.cps; typed.shown = -1; return; }
    const line = doc.createElement('p');
    line.className = 'tour-caption-line is-typed';
    const prefix = doc.createElement('span'); prefix.className = 'tour-typed-prefix'; prefix.textContent = c.prefix || '';
    const text = doc.createElement('span'); text.className = 'tour-typed-text';
    const cursor = doc.createElement('span'); cursor.className = 'tour-typed-cursor'; cursor.setAttribute('aria-hidden', 'true');
    line.append(prefix, text, cursor);
    caption.replaceChildren(line);
    caption.classList.add('is-typed');
    fade(caption, 0, 0);
    fitTyped(line, text, c.text);
    typed = { text: c.text, prefix: c.prefix, at: c.at, cps: c.cps, shown: -1, nodes: { text, cursor }, visible: false };
  }

  /**
   * LOT 74: one line per shot - the typed line's size is fitted (once, at the cut, laid out whole and hidden) so the whole line
   * fits the band, down to 2.4 % of the stage's short side (the legibility floor of LOT 73); only a line too long even then wraps.
   */
  function fitTyped(line, text, full) {
    line.style.fontSize = ''; caption.style.whiteSpace = '';
    text.textContent = full;
    const cs = (doc.defaultView || globalThis).getComputedStyle(caption);
    const box = cs.maxWidth !== 'none' ? parseFloat(cs.maxWidth) : caption.clientWidth;
    const avail = (box - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) * 0.98;
    const need = line.scrollWidth;
    if (need > avail && avail > 0) {
      const base = parseFloat((doc.defaultView || globalThis).getComputedStyle(line).fontSize);
      const floor = 0.024 * Math.min(root.clientWidth, root.clientHeight);
      const size = base * (avail / need);
      line.style.fontSize = `${Math.max(size, floor).toFixed(2)}px`;
      if (size < floor) caption.style.whiteSpace = 'normal';
    }
    text.textContent = '';
  }

  function setCaption(c) {
    if (!c) { typed = null; fade(caption, 0, 0.5); return; }
    if (c.at !== undefined) { setTyped(c); return; }
    caption.classList.remove('is-typed');
    const line = doc.createElement('p');
    line.className = 'tour-caption-line';
    line.textContent = c.line;
    const list = doc.createElement('ul');
    list.className = 'tour-caption-sources';
    for (const s of c.sources || []) {
      const li = doc.createElement('li');
      li.textContent = s.text;
      li.dataset.state = s.state || 'unknown';
      list.append(li);
    }
    caption.replaceChildren(line, list);
    fade(caption, 1, 0.8);
  }

  function showCard({ kind, drawing = null, lines = [], signature = null, credits = [] }, seconds = 0.5) {
    card.dataset.kind = kind;
    const nodes = lines.map((text, i) => { const p = doc.createElement('p'); p.className = i === 0 ? 'tour-card-title' : 'tour-card-line'; p.textContent = text; return p; });
    if (drawing) nodes.unshift(constellationSvg(drawing, doc)); // LOT 62
    if (signature) { const p = doc.createElement('p'); p.className = 'tour-card-signature'; p.textContent = signature; nodes.push(p); }
    if (credits.length) {
      const ul = doc.createElement('ul');
      ul.className = credits.some((c) => typeof c === 'object') ? 'tour-card-credits is-grouped' : 'tour-card-credits';
      for (const item of credits) {
        const li = doc.createElement('li');
        if (typeof item === 'object') { // LOT 73 (9:16): a group, its name on its own line
          const head = doc.createElement('span'); head.className = 'tour-credit-head'; head.textContent = item.head;
          li.append(head, doc.createTextNode(item.text));
        } else li.textContent = item;
        ul.append(li);
      }
      nodes.push(ul);
    }
    const content = doc.createElement('div');
    content.className = 'tour-card-content';
    content.append(...nodes);
    card.replaceChildren(content); // its slow appearance is a CSS animation (tour.html)
    cardOn = true;
    fade(card, 1, seconds);
  }

  function hideCard(seconds = 0.5) { cardOn = false; fade(card, 0, seconds); }

  /** LOT 74: the roll is built a few seconds before its cut, one block per frame (hidden), laid out once, then driven by frame(). */
  function prepareRoll(spec) { roll?.dispose(); roll = createRoll({ stage: root, doc, ...spec }); return { blocks: roll.pending }; }

  /**
   * LOT 74: before the music (the preroll, not recorded), a sample roll in every style of the real one - its window mask, the
   * constellation, the closing card, the glyphs it uses - shown at opacity 0.004 for a few frames, then removed: the GPU compiles
   * what it needs to draw them there, not on the first frame of the roll (about 0.1-0.3 s on this machine).
   */
  async function warmRoll({ drawing, format, frames = 24 }) {
    const glyphs = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789 · – — © ° † “ ” ’ ( ) [ ] : ; , . / % & + - < >';
    const lines = ['detail', 'row', 'credit', 'licence', 'filmed'].map((kind) => ({ kind, text: glyphs }));
    const rows = [{ role: glyphs, text: glyphs, licence: glyphs }, { role: glyphs, text: glyphs }];
    const blocks = [{ kind: 'note', lines: [glyphs] }, { kind: 'chapter', id: 'warm', head: 'Warm', rows }, { kind: 'line', text: glyphs }, { kind: 'section', id: 'warm-s', head: 'Warm', lines }, { kind: 'section', id: 'warm-r', head: 'Warm', rows }];
    const sample = createRoll({ stage: root, doc, blocks, drawing, final: { title: glyphs, signature: glyphs }, t0: 0, sec: 1, finalSec: 1, visibleSec: 6, format });
    const m = sample.prepare();
    const raf = () => new Promise((r) => (doc.defaultView || globalThis).requestAnimationFrame(r));
    try {
      for (let k = 0; k < frames; k++) {
        // first half: the text across the window over the constellation; second half: the closing card
        sample.update(k < frames / 2 ? (m.windowPx / 2) / (m.tick * 60) : 1.5);
        sample.elements.root.style.opacity = '0.004';
        await raf();
      }
    } finally { sample.dispose(); }
    return { frames };
  }

  /** Every displayed frame: `t` = the score time of that frame (the clock read at the frame's timestamp). */
  function frame(t) {
    if (t === null || t === undefined) return;
    if (typed) {
      const chars = [...typed.text];
      const n = t < typed.at ? 0 : Math.min(chars.length, Math.floor((t - typed.at) * typed.cps));
      if (!typed.visible && t >= typed.at) { typed.visible = true; fade(caption, 1, 0); }
      if (n !== typed.shown) {
        typed.shown = n;
        typed.nodes.text.textContent = chars.slice(0, n).join('');
        typed.nodes.cursor.style.visibility = n < chars.length && t >= typed.at ? 'visible' : 'hidden';
      }
    }
    roll?.update(t);
  }

  return Object.freeze({ setCaption, showCard, hideCard, prepareRoll, warmRoll, frame, cardShown: () => cardOn, roll: () => roll, elements: { card, caption } });
}
