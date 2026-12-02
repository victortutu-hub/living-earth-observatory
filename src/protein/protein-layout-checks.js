// LOT 48: layout checks of the Living Protein page (the Earth checks of LOT 28, src/earth/perf/earth-layout-checks.js,
// extended to the protein layout). Pure part: checkProteinLayout(rects); DOM part: runProteinLayoutChecks().
// - panels-no-overlap: no two visible cards overlap (on a phone they share one bottom drawer);
// - header-clear: no card overlaps the top bar;
// - molecule-free-area: the free area for the molecule (viewport minus bar and cards) keeps >= 45 % of the width and
//   >= 30 % of the height;
// - no-horizontal-scroll: the page is not wider than the viewport.
// - declarations-visible (LOT 51): each provenance declaration (the PAE card's "not experimental evidence") lies whole
//   inside its card and the viewport without scrolling; checked on a desktop (on a phone the sections fold in the drawer).
// - bar-labels-whole (LOT 54): no bar label (brand lines, return link) is cut with an ellipsis.
// - bar-contrast (LOT 54): on a phone, the bar texts keep >= 4.5 contrast over a white molecule (see barTextContrast).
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
export function checkProteinLayout({ viewport, bar = null, cards = [], scrollWidth = viewport[0], obstacles = [], content = [], drawer = null, declarations = [], labels = null, barText = null }) {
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
  // LOT 54: added only when the caller measures them (the DOM part always does).
  if (labels) {
    const cut = labels.filter((l) => l.ellipsis && l.scrollWidth > l.clientWidth + 0.5).map((l) => l.id);
    checks.push({ id: 'bar-labels-whole', pass: cut.length === 0, value: { labels: labels.length, cut } });
  }
  if (barText) {
    const result = barTextContrast(barText);
    checks.push({ id: 'bar-contrast', pass: !barText.applies || (result !== null && result.min >= BAR_MIN_CONTRAST), value: { applies: Boolean(barText.applies), ...(result || { min: null }) } });
  }
  return { checks, allPass: checks.every((c) => c.pass), insets };
}

// LOT 54: the top bar over the molecule on a phone. The molecule is drawn on the whole screen and can pass under the
// bar; the bar's own background (a vertical gradient) and a chip's background must keep its text readable whatever is
// behind. Worst case: a white backdrop (brighter than any rendered residue). Each text is measured at its top and its
// bottom edge (the bar fades downward), against the bar colour composited over the backdrop, then the element's own
// background composited over that. WCAG AA for normal text: 4.5. Checked in the phone layout (the drawer); the desktop
// bar is unchanged by LOT 54 and reported with applies: false.
export const BAR_MIN_CONTRAST = 4.5;
const WHITE = Object.freeze([255, 255, 255]);

/** A CSS colour as computed by the browser ("rgb(…)" / "rgba(…)") -> { rgb: [r, g, b], a }, or null. */
export function parseCssColor(text) {
  const m = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/.exec(String(text || ''));
  if (!m) return null;
  const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]);
  return { rgb: [Number(m[1]), Number(m[2]), Number(m[3])], a };
}

/**
 * The stops of a top-to-bottom linear gradient as computed by the browser, positions in 0..1 (missing positions
 * filled as CSS does: first 0, last 1, the others spread evenly between their known neighbours). Null for another
 * direction, a position that is not a percentage, or fewer than two stops.
 */
export function parseVerticalGradient(text) {
  const s = String(text || '');
  const open = s.indexOf('linear-gradient(');
  if (open < 0) return null;
  const body = s.slice(open + 'linear-gradient('.length);
  const head = body.split(/,(?![^(]*\))/)[0].trim();
  if (!/^rgba?\(/.test(head) && !/^(to bottom|180deg)$/.test(head)) return null;
  const stops = [];
  const re = /(rgba?\([^)]*\))(?:\s+([^,)]+))?/g;
  for (let m = re.exec(body); m; m = re.exec(body)) {
    const color = parseCssColor(m[1]);
    const pos = m[2] === undefined ? null : m[2].trim();
    if (pos !== null && !/^-?[\d.]+%$/.test(pos)) return null;
    stops.push({ ...color, at: pos === null ? null : Number(pos.slice(0, -1)) / 100 });
  }
  if (stops.length < 2) return null;
  if (stops[0].at === null) stops[0].at = 0;
  if (stops[stops.length - 1].at === null) stops[stops.length - 1].at = 1;
  for (let i = 1; i < stops.length - 1; i += 1) {
    if (stops[i].at !== null) continue;
    let j = i; while (stops[j].at === null) j += 1;
    const from = stops[i - 1].at; const span = j - (i - 1);
    for (let k = i; k < j; k += 1) stops[k].at = from + ((stops[j].at - from) * (k - (i - 1))) / span;
  }
  return stops;
}

/** The gradient colour at t (0 = top, 1 = bottom of the element). */
export function gradientAt(stops, t) {
  if (t <= stops[0].at) return { rgb: stops[0].rgb, a: stops[0].a };
  for (let i = 1; i < stops.length; i += 1) {
    const a = stops[i - 1]; const b = stops[i];
    if (t <= b.at) {
      const f = b.at === a.at ? 1 : (t - a.at) / (b.at - a.at);
      return { rgb: a.rgb.map((v, k) => v + (b.rgb[k] - v) * f), a: a.a + (b.a - a.a) * f };
    }
  }
  const last = stops[stops.length - 1];
  return { rgb: last.rgb, a: last.a };
}

export const composite = (top, alpha, under) => top.map((v, k) => v * alpha + under[k] * (1 - alpha));
const channel = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const luminance = (rgb) => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
/** WCAG contrast ratio of two opaque colours. */
export function contrastRatio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * items: [{ id, top, bottom, color: {rgb, a}, background: {rgb, a} | null }] in viewport coordinates; bar: the bar
 * rectangle; stops: parseVerticalGradient of the bar. -> { min, worst, items: [{ id, ratio }] }, or null without stops.
 */
export function barTextContrast({ bar, stops, items = [], backdrop = WHITE }) {
  if (!bar || !Array.isArray(stops) || stops.length < 2) return null;
  const rows = items.map((item) => {
    const ratios = [item.top, item.bottom].map((y) => {
      const t = Math.min(1, Math.max(0, (y - bar.top) / Math.max(1, bar.height)));
      const g = gradientAt(stops, t);
      let under = composite(g.rgb, g.a, backdrop);
      if (item.background && item.background.a > 0) under = composite(item.background.rgb, item.background.a, under);
      const text = item.color.a < 1 ? composite(item.color.rgb, item.color.a, under) : item.color.rgb;
      return contrastRatio(text, under);
    });
    return { id: item.id, ratio: Math.round(Math.min(...ratios) * 100) / 100 };
  });
  const worst = rows.reduce((w, r) => (w === null || r.ratio < w.ratio ? r : w), null);
  return { min: worst ? worst.ratio : Infinity, worst: worst ? worst.id : null, items: rows };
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

const shownEl = (el, win) => el && el.getClientRects().length > 0 && win.getComputedStyle(el).display !== 'none' && win.getComputedStyle(el).visibility !== 'hidden';

/** LOT 54: the bar labels that may be cut with an ellipsis (the brand lines and the return link). */
export function proteinBarLabels(doc = document, win = window) {
  return [...doc.querySelectorAll('.protein-brand > *, .protein-return')].filter((el) => shownEl(el, win)).map((el, i) => ({
    id: el.id || `${el.tagName.toLowerCase()}:${el.textContent.trim().slice(0, 32)}` || String(i),
    scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, ellipsis: win.getComputedStyle(el).textOverflow === 'ellipsis',
  }));
}

/** LOT 54: the bar texts (brand lines, chips, return link) with their colours, for bar-contrast. */
export function proteinBarText(doc = document, win = window) {
  const bar = doc.querySelector('.protein-bar');
  if (!bar) return null;
  const items = [...doc.querySelectorAll('.protein-brand > *, .protein-chip, .protein-return')].filter((el) => shownEl(el, win)).map((el) => {
    const r = el.getBoundingClientRect(); const cs = win.getComputedStyle(el);
    const background = parseCssColor(cs.backgroundColor);
    return { id: el.textContent.trim().slice(0, 32), top: r.top, bottom: r.bottom, color: parseCssColor(cs.color), background: background && background.a > 0 ? background : null };
  }).filter((item) => item.color);
  return { applies: Boolean(proteinDrawerRect(doc, win)), bar: rect(bar), stops: parseVerticalGradient(win.getComputedStyle(bar).backgroundImage), items };
}

/** Reads the page: the bar and its content, the cards (each, even inside the phone drawer), the drawer, Atlas obstacles. */
export function runProteinLayoutChecks(doc = document, win = window) {
  return checkProteinLayout({
    labels: proteinBarLabels(doc, win),
    barText: proteinBarText(doc, win),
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
