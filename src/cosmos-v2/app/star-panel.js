// COS-V2-13: the panel of a chosen star, "the star as a prism" (docs/design/cosmos-v2/Prism.dc.html; on a phone the drawer of
// Mobile.dc.html). It only draws what star-bands.js says. A <dialog> opened with showModal(): the browser keeps the focus inside, Esc closes
// it and the focus goes back where it was. NOT DEPLOYED.
import { shownPlanet } from './names.js';
import { CERTAINTY, HOW_DRAWN, PLANET_NOTE, inputWords, rawJson } from './star-bands.js';
import { VISIBLE_NM, blackBodyCurve, gridOf, wavelengthColour } from '../engine/spectrum.js';
import { cssColour, starColour } from '../../cosmos/cosmos-colour.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); e.append(...kids); return e; };
const el = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) if (k === 'class') e.className = v; else e.setAttribute(k, v); e.append(...kids); return e; };
const INK = '#eef1ff'; const SPECTRUM_FOOT = 48; // the axis and the words under the curve
/** The grid drawn when no spectrum is measured: the wavelengths of the measured ones. */
const GRID = Object.freeze({ from: 336, step: 1, count: 685 });

const NEUTRAL = '#8a90b4';
/** COS-V2-14: the deep red the eye hardly sees (nm): measured like the rest, so filled like the rest, and said. */
export const DEEP_RED = Object.freeze({ from: 700, to: 780, note: 'measured, barely visible to the eye' });
/**
 * The spectrum: W x H units. Filled: measured. COS-V2-14: the whole curve has one neutral fill; in the visible light the colour of each
 * wavelength lies over it, as strong as that colour is bright, so a dark end of the visible light shows the neutral fill and not a hole. The
 * fine line: the black body.
 */
export function spectrumDrawing(band, spectraMeta, { W = 560, H = 96 } = {}) {
  const nm = gridOf(spectraMeta?.nm ?? GRID); const first = nm[0]; const last = nm[nm.length - 1]; const x = (l) => ((l - first) / (last - first)) * W;
  const flux = band.spectrum?.flux ?? null; const curve = band.kelvin === null ? null : blackBodyCurve(nm, band.kelvin, flux); let top = 0;
  if (flux) for (const v of flux) if (v > top) top = v; if (curve) for (const v of curve) if (v > top) top = v;
  const y = (v) => H - 2 - (Math.max(0, v) / top) * (H - 6); const path = (values) => { let d = ''; let pen = false; nm.forEach((l, i) => { if (!Number.isFinite(values[i])) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(l).toFixed(1)} ${y(values[i]).toFixed(1)}`; pen = true; }); return d; };
  const root = svg('svg', { viewBox: `0 0 ${W} ${H + SPECTRUM_FOOT}`, class: 'cv2-spectrum', role: 'img', 'aria-label': flux ? 'The measured spectrum of the star, by wavelength' : 'The computed curve of a black body, by wavelength' });
  const stops = [];
  for (let l = VISIBLE_NM[0]; l <= VISIBLE_NM[1]; l += 5) { const c = wavelengthColour(l); const m = Math.max(...c); stops.push(svg('stop', { offset: (x(l) / W).toFixed(4), 'stop-color': m > 0 ? `rgb(${c.map((v) => Math.round((255 * v) / m)).join(',')})` : NEUTRAL, 'stop-opacity': (m / 255).toFixed(3) })); }
  for (const [at, l] of [['unshift', VISIBLE_NM[0]], ['push', VISIBLE_NM[1]]]) stops[at](svg('stop', { offset: (x(l) / W).toFixed(4), 'stop-color': NEUTRAL, 'stop-opacity': 0 })); // no colour outside the visible light
  root.append(svg('defs', {}, svg('linearGradient', { id: 'cv2Spec', gradientUnits: 'userSpaceOnUse', x1: 0, y1: 0, x2: W, y2: 0 }, ...stops)));
  for (const l of VISIBLE_NM) root.append(svg('line', { x1: x(l), x2: x(l), y1: 0, y2: H, stroke: INK, 'stroke-opacity': 0.18, 'stroke-dasharray': '2 4' }));
  const area = flux ? `${path(flux)}L${W} ${H - 2}L0 ${H - 2}Z` : null;
  if (flux) root.append(svg('path', { d: area, fill: NEUTRAL, class: 'cv2-spectrum-neutral' }), svg('path', { d: area, fill: 'url(#cv2Spec)', class: 'cv2-spectrum-measured' }), svg('path', { d: path(flux), fill: 'none', stroke: INK, 'stroke-opacity': 0.55, 'stroke-width': 0.8 }));
  if (curve) root.append(svg('path', { d: path(curve), fill: 'none', stroke: '#05060e', 'stroke-width': 3.4, 'stroke-opacity': 0.55 }), svg('path', { d: path(curve), fill: 'none', stroke: INK, 'stroke-width': 1.3, class: 'cv2-spectrum-computed' }));
  root.append(svg('line', { x1: 0, x2: W, y1: H - 2, y2: H - 2, stroke: INK, 'stroke-opacity': 0.3 }));
  const text = (px, py, s, anchor = 'middle') => svg('text', { x: px, y: py, 'text-anchor': anchor, class: 'cv2-spectrum-text' }, s);
  for (const l of [400, 500, 600, 700, 800, 900, 1000]) root.append(svg('line', { x1: x(l), x2: x(l), y1: H - 2, y2: H + 2, stroke: INK, 'stroke-opacity': 0.4 }), text(x(l), H + 13, l === 1000 ? '1000 nm' : String(l), l === 1000 ? 'end' : 'middle'));
  root.append(text(0, H + 27, 'ultraviolet', 'start'), text(x((VISIBLE_NM[0] + VISIBLE_NM[1]) / 2), H + 27, 'visible'), text(x((VISIBLE_NM[1] + last) / 2), H + 27, 'near-infrared'));
  if (flux) { const [a, b] = [x(DEEP_RED.from), x(DEEP_RED.to)]; root.append(svg('path', { d: `M${a} ${H + 31}V${H + 34}H${b}V${H + 31}`, fill: 'none', stroke: INK, 'stroke-opacity': 0.4 }), text((a + b) / 2, H + 45, DEEP_RED.note)); }
  if (flux) { // the value under the pointer
    const line = svg('line', { y1: 0, y2: H - 2, stroke: INK, 'stroke-opacity': 0.7, visibility: 'hidden' }); const label = text(0, 11, ''); label.setAttribute('class', 'cv2-spectrum-text cv2-spectrum-value'); root.append(line, label);
    root.addEventListener('pointermove', (e) => { const b = root.getBoundingClientRect(); const i = Math.max(0, Math.min(nm.length - 1, Math.round(((e.clientX - b.left) / b.width) * (nm.length - 1)))); const px = x(nm[i]); line.setAttribute('x1', px); line.setAttribute('x2', px); line.setAttribute('visibility', 'visible'); label.setAttribute('x', px < W / 2 ? px + 6 : px - 6); label.setAttribute('text-anchor', px < W / 2 ? 'start' : 'end'); label.textContent = `${nm[i]} nm · ${flux[i].toExponential(2)} ± ${band.spectrum.error[i].toExponential(1)} W m⁻² nm⁻¹`; });
    root.addEventListener('pointerleave', () => { line.setAttribute('visibility', 'hidden'); label.textContent = ''; });
  }
  return root;
}
/** The strip of a band, drawn after its certainty. */
function strip(band, model) {
  if (band.id === 'light') return band.certainty === 'missing' ? el('div', { class: 'cv2-strip', 'data-certainty': 'missing' }) : spectrumDrawing(band, model.spectrum?.meta ?? null);
  const s = el('div', { class: 'cv2-strip', 'data-certainty': band.certainty });
  if (band.interval) { // the strip is the distance ± a share; the mark is the 68 % interval on it
    const { dist16, dist50, dist84 } = band.interval; const half = 0.2; const at = (d) => 100 * Math.min(1, Math.max(0, 0.5 + (d / dist50 - 1) / (2 * half)));
    s.append(el('span', { class: 'cv2-mark', style: `left:${at(dist16)}%;width:max(3px,${at(dist84) - at(dist16)}%)` })); s.title = 'The strip is the distance ± 20 %; the mark is its 68 % interval';
  }
  if (band.id === 'dust' && band.ag !== null) { const through = 10 ** (-0.4 * band.ag); s.append(el('span', { class: 'cv2-through', style: `width:${(100 * through).toFixed(1)}%` })); s.title = `${(100 * through).toFixed(0)} % of its light gets through`; }
  return s;
}

/** COS-V2-14: fly: { offered() -> { on, note, label? } | null, go() }: the button "Fly to <name>" (null: not offered; on false: shown with the reason).
 *  more (COS-V2-17): { label, offered() -> boolean, go() }: a second button. sky (COS-V2-19): as fly, the third.
 *  onClose(): the panel was closed (by its button, Esc or a click beside it). announce(text): said to a screen reader. */
export function createStarPanel({ host = document.body, onClose = () => {}, fly = null, more = null, sky = null, today = () => new Date() }) {
  const title = el('h2', { id: 'cv2PrismTitle' }); const rawButton = el('button', { class: 'cv2-pill', type: 'button', 'aria-pressed': 'false' }, 'Raw data');
  const x = el('button', { class: 'cv2-pill cv2-round', type: 'button', 'aria-label': 'Close the prism' }); x.append(svg('svg', { width: 14, height: 14, viewBox: '0 0 14 14', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'aria-hidden': 'true' }, svg('line', { x1: 2, y1: 2, x2: 12, y2: 12 }), svg('line', { x1: 12, y1: 2, x2: 2, y2: 12 })));
  const handle = el('button', { class: 'cv2-handle', type: 'button', 'aria-label': 'Make the drawer taller', 'aria-expanded': 'false' });
  const bands = el('div', { class: 'cv2-bands', tabindex: '0', role: 'region', 'aria-label': 'What is known of the star' }); const fan = svg('svg', { class: 'cv2-fan', 'aria-hidden': 'true' }); const nameBox = el('div', { class: 'cv2-prism-name' }); const foot = el('p', { class: 'cv2-prism-foot' }, HOW_DRAWN); const live = el('div', { class: 'cv2-sr', role: 'status' });
  const box = el('dialog', { id: 'cv2Prism', 'aria-labelledby': 'cv2PrismTitle' }, handle, fan, el('header', { class: 'cv2-prism-head' }, el('div', { class: 'cv2-caps' }, 'Living Cosmos'), title), el('div', { class: 'cv2-prism-top' }, rawButton, x), nameBox, bands, foot, live);
  host.append(box); let model = null; let raw = false;

  /** The star, the prism and a ray to every band in sight. */
  function drawFan() {
    fan.replaceChildren(); if (!box.open || !model || getComputedStyle(fan).display === 'none') return;
    const W = box.clientWidth; const H = box.clientHeight; fan.setAttribute('viewBox', `0 0 ${W} ${H}`); const left = bands.getBoundingClientRect(); const origin = box.getBoundingClientRect(); const cy = H / 2; const sx = W * 0.16; const px = W * 0.36; const bx = left.left - origin.left; const colour = cssColour(starColour(model.temperature.ordinary)); const half = Math.min(250, H * 0.28);
    fan.append(svg('circle', { cx: sx, cy, r: 26, fill: colour, opacity: 0.16 }), svg('circle', { cx: sx, cy, r: 15, fill: colour, opacity: 0.22 }), svg('circle', { cx: sx, cy, r: 7, fill: colour }), svg('path', { d: `M${sx + 7} ${cy}L${px} ${cy}`, stroke: colour, 'stroke-width': 3, 'stroke-opacity': 0.85 }),
      svg('path', { d: `M${px} ${cy}L${px + 0.055 * W} ${cy - half}L${px + 0.055 * W} ${cy + half}Z`, fill: INK, 'fill-opacity': 0.03, stroke: INK, 'stroke-opacity': 0.28 }));
    const from = px + 0.03 * W; for (const b of bands.querySelectorAll('.cv2-band')) {
      const s = b.querySelector('.cv2-strip, .cv2-spectrum'); if (!s) continue; const r = s.getBoundingClientRect(); const y0 = r.top - origin.top; const y1 = r.bottom - origin.top - (b.dataset.band === 'light' ? (r.height * SPECTRUM_FOOT) / (96 + SPECTRUM_FOOT) : 0); if (y1 < left.top - origin.top || y0 > left.bottom - origin.top) continue; const c = b.dataset.certainty;
      const d = `M${from} ${cy}L${bx - 10} ${y0}M${from} ${cy}L${bx - 10} ${y1}`;
      if (c === 'measured') fan.append(svg('path', { d: `M${from} ${cy}L${bx - 10} ${y0}L${bx - 10} ${y1}Z`, fill: b.dataset.band === 'light' ? colour : INK, 'fill-opacity': b.dataset.band === 'light' ? 0.3 : 0.12 }));
      fan.append(svg('path', { d, fill: 'none', stroke: INK, 'stroke-opacity': { measured: 0.7, reported: 0.6, computed: 0.5, predicted: 0.25, convention: 0.35, missing: 0.22 }[c], ...(c === 'missing' || c === 'convention' ? { 'stroke-dasharray': '3 4' } : {}), ...(c === 'predicted' ? { 'stroke-width': 4 } : {}) }));
    }
  }
  /** COS-V2-16: "How was this computed?": the button of a line and what it opens: the formula, the inputs with their sources, what is assumed. */
  let hows = 0;
  function howElements(list) {
    hows += 1; const id = `cv2How${hows}`; const button = el('button', { class: 'cv2-how', type: 'button', 'aria-expanded': 'false', 'aria-controls': id }, 'How was this computed?'); const box = el('div', { id, class: 'cv2-how-box', hidden: '' });
    const said = new Set(); /* an input already shown in this box is not repeated */
    for (const h of list) { const rows = h.inputs.filter((x) => !said.has(x.key)); const again = h.inputs.length - rows.length; rows.forEach((x) => said.add(x.key)); box.append(el('p', { class: 'cv2-how-title' }, el('strong', {}, `${h.title}: ${h.text}`)), el('p', { class: 'cv2-how-formula' }, h.formula), el('dl', {}, ...rows.flatMap((x) => [el('dt', {}, x.label), el('dd', { 'data-input': x.key }, el('b', {}, inputWords(x.value)), `${x.unit ? ` ${x.unit}` : ''}`, el('small', {}, x.source))])), ...(again ? [el('p', { class: 'cv2-tone-note' }, `${rows.length ? 'The other values' : 'Its values'} are those above.`)] : []), ...h.assumptions.map((t) => el('p', { class: 'cv2-tone-note' }, t))); }
    button.addEventListener('click', () => { box.hidden = !box.hidden; button.setAttribute('aria-expanded', String(!box.hidden)); drawFan(); }); return [button, box];
  }
  function bandElement(b) {
    const text = el('div', { class: 'cv2-band-text' });
    for (const l of b.lines) { const p = el('p', l.tone ? { class: `cv2-tone-${l.tone}` } : {}); if (l.mark) p.append(el('span', { class: 'cv2-disputed' }, l.mark), ' '); if (l.strong) p.append(el('strong', {}, l.strong)); p.append(l.mark ? l.text.replace(`${l.mark}: `, '') : l.text); if (l.measured) p.append(' ', el('span', { class: 'cv2-measured' }, l.measured)); if (l.link) p.append(' ', el('a', { href: l.link.url, target: '_blank', rel: 'noopener' }, l.link.text)); text.append(p); if (l.how) text.append(...howElements(l.how)); }
    return el('section', { class: 'cv2-band', 'data-band': b.id, 'data-certainty': b.certainty }, el('h3', { class: 'cv2-caps' }, `${b.title} · ${b.heading}`), strip(b, model), text);
  }
  function rawTable() {
    const copy = el('button', { class: 'cv2-pill', type: 'button' }, 'Copy as JSON'); const said = el('span', { class: 'cv2-copied', role: 'status' });
    copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(rawJson(model, { today: today() })); said.textContent = 'Copied.'; } catch (e) { said.textContent = `The browser did not let it be copied (${e.message}).`; } });
    const t = el('table', { class: 'cv2-raw' }, el('caption', { class: 'cv2-caps' }, 'Raw values, as published')); t.append(el('thead', {}, el('tr', {}, ...['Value', '', 'Source'].map((h) => el('th', { scope: 'col' }, h)))));
    const body = el('tbody'); for (const r of model.raw) body.append(el('tr', { 'data-key': r.key }, el('th', { scope: 'row' }, r.label), el('td', r.value === null ? { class: 'cv2-none' } : {}, r.value === null ? 'not in the data' : `${r.value}${r.error === null ? '' : ` ± ${r.error}`}${r.unit && r.key !== 'spectrum' ? ` ${r.unit}` : ''}`), el('td', {}, r.source)));
    for (const p of model.planets) body.append(el('tr', {}, el('th', { scope: 'row' }, `Planet ${shownPlanet(p.name)}`), el('td', {}, [p.periodDays ? `period ${p.periodDays} days` : null, p.radiusEarth ? `radius ${p.radiusEarth} Earths` : null, p.massEarth ? `mass ${p.massEarth} Earths${p.massKind ? ` (${p.massKind})` : ''}` : null].filter(Boolean).join('; ') || 'no values given'), el('td', {}, `NASA Exoplanet Archive (${p.method}, ${p.year})`)));
    t.append(body); return el('div', { class: 'cv2-raw-box' }, el('div', { class: 'cv2-raw-top' }, copy, said), t, ...(model.planets.length ? [el('p', { class: 'cv2-name-note' }, PLANET_NOTE)] : []));
  }
  function fill() {
    rawButton.setAttribute('aria-pressed', String(raw)); rawButton.textContent = raw ? 'Back to the prism' : 'Raw data'; rawButton.disabled = !model; box.classList.toggle('cv2-raw-on', raw); bands.scrollTop = 0; if (!model) return;
    title.textContent = `The light of ${model.name.text}, split into what we know`; nameBox.replaceChildren(el('div', { class: 'cv2-name-outline' }, model.name.text), el('div', { class: 'cv2-name-note' }, `${model.name.note}.${model.name.also.length ? ` Also: ${model.name.also.join(', ')}.` : ''}`), ...(model.uncertain ? [el('div', { class: 'cv2-name-note cv2-unsure' }, `${model.uncertain.replace(/\.$/, '')}.`)] : []));
    const offerOf = (x, words) => { const offer = x?.offered() ?? null; if (!offer) return; const b = el('button', { class: 'cv2-pill cv2-fly', type: 'button' }, offer.label ?? words); b.disabled = !offer.on; b.addEventListener('click', () => { x.go(); }); nameBox.append(b); if (offer.note) nameBox.append(el('div', { class: 'cv2-name-note' }, offer.note)); }; offerOf(fly, `Fly to ${model.name.text}`); offerOf(sky, 'See the sky from here');
    if (more?.offered()) { const b = el('button', { class: 'cv2-pill cv2-fly', type: 'button' }, more.label); b.addEventListener('click', () => { more.go(); }); nameBox.append(b); }
    bands.replaceChildren(...(raw ? [rawTable()] : [...model.bands.map(bandElement), el('section', { class: 'cv2-band', 'data-band': 'sources', 'data-certainty': 'convention' }, el('h3', { class: 'cv2-caps' }, 'Sources'), el('div', { class: 'cv2-strip', 'data-certainty': 'convention' }), el('ul', { class: 'cv2-band-text' }, ...model.sources.map((s) => el('li', {}, s))))])); sayOnce(); drawFan();
  }
  /** COS-V2-22: the doubt about a distance is said once: at DISTANCE, where that is in sight without scrolling (a wide screen); else under the name, where it is seen first. */
  function sayOnce() {
    const up = nameBox.querySelector('.cv2-unsure'); const down = [...bands.querySelectorAll('[data-band="distance"] .cv2-tone-warn')].find((p) => p.textContent === up?.textContent); if (!up || !down) return; down.hidden = false; up.hidden = false;
    const r = down.getBoundingClientRect(); const b = bands.getBoundingClientRect(); const seen = r.height > 0 && r.bottom + bands.scrollTop <= b.bottom; up.hidden = seen; down.hidden = !seen;
  }
  rawButton.addEventListener('click', () => { raw = !raw; fill(); }); x.addEventListener('click', () => box.close());
  // COS-V2-23: only a press that began outside the open panel closes it: the click a browser makes after the very touch that opened the panel comes when it is already open, and closed it at once.
  let pressedOutside = false; box.addEventListener('pointerdown', (e) => { pressedOutside = e.target === box; });
  box.addEventListener('click', (e) => { const began = pressedOutside; pressedOutside = false; if (e.target === box && began) { const r = box.getBoundingClientRect(); if (e.clientY < r.top || matchMedia('(min-width: 900px)').matches) box.close(); } });
  box.addEventListener('close', () => { if (box.open) return; /* opened again before this event came */ model = null; raw = false; onClose(); }); bands.addEventListener('scroll', () => requestAnimationFrame(drawFan), { passive: true }); addEventListener('resize', () => requestAnimationFrame(drawFan));
  drawer(box, handle, () => box.close());
  return {
    box,
    /** Opened at once, with the name still loading; then show(model) or fail(text). */
    open() { model = null; raw = false; title.textContent = 'Reading the star…'; nameBox.replaceChildren(); bands.replaceChildren(el('p', { class: 'cv2-reading' }, 'Reading its values…')); fan.replaceChildren(); rawButton.disabled = true; if (!box.open) box.showModal(); bands.focus({ preventScroll: true }); },
    show(m) { model = m; fill(); live.textContent = `${m.name.text}. ${m.bands.map((b) => `${b.title}: ${CERTAINTY[b.certainty]}`).join('. ')}.`; },
    fail(text) { title.textContent = 'The star could not be read'; bands.replaceChildren(el('p', { class: 'cv2-reading' }, text)); },
    close() { if (box.open) box.close(); }, showRaw(on) { raw = on; fill(); }, get model() { return model; }, redraw: drawFan,
  };
}

/** The handle of a drawer (a phone): a tap makes it taller or shorter, a pull down closes it. */
export function drawer(box, handle, close) {
  const tall = (on) => { box.classList.toggle('cv2-tall', on); handle.setAttribute('aria-expanded', String(on)); handle.setAttribute('aria-label', on ? 'Make the drawer shorter' : 'Make the drawer taller'); };
  let from = null; let pulled = false; const end = (e) => { if (from === null) return; const d = e.clientY - from; from = null; box.style.translate = ''; if (d > 70) { pulled = true; close(); } else if (d < -40) { pulled = true; tall(true); } };
  handle.addEventListener('pointerdown', (e) => { from = e.clientY; pulled = false; handle.setPointerCapture(e.pointerId); }); handle.addEventListener('pointermove', (e) => { if (from !== null) box.style.translate = `0 ${Math.max(0, e.clientY - from)}px`; });
  handle.addEventListener('pointerup', end); handle.addEventListener('pointercancel', () => { from = null; box.style.translate = ''; }); handle.addEventListener('click', () => { if (pulled) { pulled = false; return; } tall(!box.classList.contains('cv2-tall')); });
}
