// LOT 59: the director's stage layers above the observatory iframes: a discreet lower-third caption (observation
// line + one line per cited source) and a neutral card (loading / unavailable / constellation / end). Platform
// typography (Inter, styles/inter.css). Plain text only (textContent), no animation beyond opacity.

export function createStageUi({ root, doc = document }) {
  const card = doc.createElement('div');
  card.className = 'tour-card';
  card.setAttribute('aria-live', 'polite');
  const caption = doc.createElement('div');
  caption.className = 'tour-caption';
  root.append(card, caption);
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

  function showCard({ kind, lines = [], signature = null, credits = [] }, seconds = 0.5) {
    card.dataset.kind = kind;
    const nodes = lines.map((text, i) => { const p = doc.createElement('p'); p.className = i === 0 ? 'tour-card-title' : 'tour-card-line'; p.textContent = text; return p; });
    if (signature) { const p = doc.createElement('p'); p.className = 'tour-card-signature'; p.textContent = signature; nodes.push(p); }
    if (credits.length) {
      const ul = doc.createElement('ul');
      ul.className = 'tour-card-credits';
      for (const text of credits) { const li = doc.createElement('li'); li.textContent = text; ul.append(li); }
      nodes.push(ul);
    }
    card.replaceChildren(...nodes);
    cardOn = true;
    fade(card, 1, seconds);
  }

  function hideCard(seconds = 0.5) { cardOn = false; fade(card, 0, seconds); }

  return Object.freeze({ setCaption, showCard, hideCard, cardShown: () => cardOn, elements: { card, caption } });
}
