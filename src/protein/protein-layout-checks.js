// LOT 48: layout checks of the Living Protein page (the Earth checks of LOT 28, src/earth/perf/earth-layout-checks.js,
// extended to the protein layout). Pure part: checkProteinLayout(rects); DOM part: runProteinLayoutChecks().
// - panels-no-overlap: no two visible cards overlap (on a phone they share one bottom drawer);
// - header-clear: no card overlaps the top bar;
// - molecule-free-area: the free area for the molecule (viewport minus bar and cards) keeps >= 45 % of the width and
//   >= 30 % of the height;
// - no-horizontal-scroll: the page is not wider than the viewport.
// - declarations-visible (LOT 51): each provenance declaration (the PAE card's "not experimental evidence") lies whole
//   inside its card and the viewport without scrolling; checked on a desktop (on a phone the sections fold in the drawer).
// LOT 51: on a phone the cards live in one fixed bottom drawer that scrolls. The free area comes from the drawer
// container (its top), never from the cards, whose rectangles move when the drawer is scrolled; the cards are checked
// on their visible part (clipped to the drawer).

export const LAYOUT_LIMITS = Object.freeze({ freeWidth: 0.45, freeHeight: 0.3 });

const area = (r) => Math.max(0, r.width) * Math.max(0, r.height);
export function overlap(a, b) {
  const w = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
  const h = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
  return w > 0.5 && h > 0.5 ? w * h : 0;
}

/** The part of `r` inside `clip` (an empty rectangle when they do not meet). */
export function clipRect(r, clip) {
  const left = Math.max(r.left, clip.left); const top = Math.max(r.top, clip.top);
  const right = Math.min(r.left + r.width, clip.left + clip.width); const bottom = Math.min(r.top + r.height, clip.top + clip.height);
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

/**
 * The free area for the molecule, as insets of the viewport: the bar at the top; with a drawer (phone), the drawer's
 * top = bottom inset and the cards are ignored; otherwise a card on the right half = right inset, a card spanning most
 * of the width = bottom inset, a card on the left half = left inset (desktop cards).
 */
export function freeAreaInsets({ viewport: [vw, vh], bar = null, cards = [], drawer = null }) {
  const insets = { top: bar ? bar.top + bar.height : 0, right: 0, bottom: 0, left: 0 };
  if (drawer && area(drawer)) {
    insets.bottom = Math.max(0, vh - drawer.top);
    return insets;
  }
  for (const c of cards) {
    if (!area(c)) continue;
    if (c.width > vw * 0.6) insets.bottom = Math.max(insets.bottom, vh - c.top);
    else if (c.left > vw / 2) insets.right = Math.max(insets.right, vw - c.left);
    else insets.left = Math.max(insets.left, c.left + c.width);
  }
  return insets;
}

/**
 * obstacles: elements of an embedding page drawn above this page (the Atlas return button over the iframe), in this
 * page's coordinates; content: the bar's own content (brand, model chips). obstacles-clear = no obstacle overlaps the
 * content or a card. drawer (LOT 51): the phone drawer container, when the cards are inside it.
 */
export function checkProteinLayout({ viewport, bar = null, cards = [], scrollWidth = viewport[0], obstacles = [], content = [], drawer = null, declarations = [] }) {
  const [vw, vh] = viewport;
  const shown = drawer && area(drawer) ? cards.map((c) => clipRect(c, drawer)) : cards;
  const visible = shown.filter((c) => area(c) > 0);
  let worst = 0;
  for (let i = 0; i < visible.length; i += 1) for (let j = i + 1; j < visible.length; j += 1) worst = Math.max(worst, overlap(visible[i], visible[j]));
  const barOverlap = bar ? Math.max(0, ...visible.map((c) => overlap(c, bar)), drawer && area(drawer) ? overlap(drawer, bar) : 0) : 0;
  const insets = freeAreaInsets({ viewport, bar, cards: visible, drawer });
  const free = { width: vw - insets.left - insets.right, height: vh - insets.top - insets.bottom };
  const checks = [
    { id: 'panels-no-overlap', pass: worst === 0, value: { overlapPx2: Math.round(worst) } },
    { id: 'header-clear', pass: barOverlap === 0, value: { overlapPx2: Math.round(barOverlap) } },
    { id: 'molecule-free-area', pass: free.width >= vw * LAYOUT_LIMITS.freeWidth && free.height >= vh * LAYOUT_LIMITS.freeHeight, value: { free, insets } },
    { id: 'no-horizontal-scroll', pass: scrollWidth <= vw, value: { scrollWidth, viewport: vw } },
  ];
  const covered = Math.max(0, ...obstacles.flatMap((o) => [...content, ...visible].filter((c) => area(c) > 0).map((c) => overlap(o, c))));
  checks.push({ id: 'obstacles-clear', pass: covered === 0, value: { overlapPx2: Math.round(covered), obstacles: obstacles.length } });
  const view = { left: 0, top: 0, width: vw, height: vh };
  const inside = (r, c) => area(r) > 0 && r.left >= c.left - 0.5 && r.top >= c.top - 0.5 && r.left + r.width <= c.left + c.width + 0.5 && r.top + r.height <= c.top + c.height + 0.5;
  const hidden = declarations.filter((d) => !inside(d.rect, d.container) || !inside(d.rect, view)).map((d) => d.id);
  checks.push({ id: 'declarations-visible', pass: hidden.length === 0, value: { declarations: declarations.length, hidden } });
  return { checks, allPass: checks.every((c) => c.pass), insets };
}

const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; };

/** LOT 51: the phone drawer (the panels wrapper when it is the fixed bottom container), else null. */
export function proteinDrawerRect(doc = document, win = window) {
  const panels = doc.querySelector('.protein-panels');
  if (!panels || win.getComputedStyle(panels).position !== 'fixed') return null;
  return rect(panels);
}

/** LOT 51: the declarations that must be readable without scrolling (desktop only), with their card. */
export function proteinDeclarations(doc = document, win = window) {
  if (proteinDrawerRect(doc, win)) return [];
  const claim = doc.getElementById('paeClaim'); const card = doc.getElementById('paeCard');
  return claim && card ? [{ id: 'paeClaim', rect: rect(claim), container: rect(card) }] : [];
}

/** The cards of the page (the subject, the PAE map, the data card). */
export const PROTEIN_CARD_IDS = Object.freeze(['proteinSummaryCard', 'paeCard', 'proteinDataCard']);

/** The embedding Atlas' return button, in this frame's coordinates (none when not embedded or not reachable). */
function embeddingObstacles(win) {
  try {
    const frame = win.frameElement;
    const button = frame && win.parent.document.getElementById('observatoryReturn');
    if (!button || win.parent.getComputedStyle(button).display === 'none') return [];
    const f = frame.getBoundingClientRect(); const b = button.getBoundingClientRect();
    return [{ left: b.left - f.left, top: b.top - f.top, width: b.width, height: b.height }];
  } catch { return []; }
}

/** Reads the page: the bar and its content, the cards (each, even inside the phone drawer), the drawer, Atlas obstacles. */
export function runProteinLayoutChecks(doc = document, win = window) {
  return checkProteinLayout({
    viewport: [win.innerWidth, win.innerHeight],
    bar: rect(doc.querySelector('.protein-bar')),
    cards: PROTEIN_CARD_IDS.map((id) => rect(doc.getElementById(id))).filter(Boolean),
    content: [...doc.querySelectorAll('.protein-brand > *'), doc.getElementById('proteinModels')].map(rect).filter(Boolean),
    obstacles: embeddingObstacles(win),
    drawer: proteinDrawerRect(doc, win),
    declarations: proteinDeclarations(doc, win),
    scrollWidth: doc.documentElement.scrollWidth,
  });
}
