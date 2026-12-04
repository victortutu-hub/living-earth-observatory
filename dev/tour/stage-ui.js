// LOT 59: the director's stage layers above the observatory iframes: a discreet lower-third caption (observation
// line + one line per cited source) and a neutral card (loading / unavailable / constellation / end). Platform
// typography (Inter, styles/inter.css). Plain text only (textContent), no animation beyond opacity.
// LOT 60: the caption sits on a discreet semi-opaque band; its palette lives here (one source, applied as CSS
// variables) and its contrast is checked on the worst backdrop - white (Himalaya snow, white clouds) - as bar-contrast.
import { SIMULATED_LABEL } from './simulated-time.js';
import { constellationSvg } from './constellation.js';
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

  const fade = (el, opacity, seconds) => {
    el.style.transition = seconds > 0 ? `opacity ${seconds}s linear` : 'none';
    el.style.opacity = String(opacity);
  };

  function setCaption(c) {
    if (!c) { fade(caption, 0, 0.5); return; }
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

  return Object.freeze({ setCaption, showCard, hideCard, cardShown: () => cardOn, elements: { card, caption } });
}
