// LOT 51: the PAE map card (canvas 2D, the exact AlphaFold DB palette). Row = aligned residue, column = scored residue.
// Hover: "Aligned i · scored j: v Å"; mouse drag: a region (mean PAE), reported through onSelect for the 3D highlight;
// touch: a tap reads one cell (no drag: the drawer scrolls); zoom 1× / 2× / 4× scrolls horizontally inside the card.
// Every listener and observer belongs to the view and is removed by dispose().
import { paeAt, paeImage, rectMean } from './protein-pae.js';

const MOBILE_QUERY = '(max-width: 760px)';
const fmtRange = (a, b) => (a === b ? `${a}` : `${Math.min(a, b)}–${Math.max(a, b)}`);
export const PAE_HINT = 'Point at the map: row = aligned residue, column = scored residue. Drag to select a region.';
export const PAE_HINT_TOUCH = 'Tap the map to read a cell: row = aligned residue, column = scored residue.';

/**
 * @param {object} p
 * @param {Document} [p.doc]
 * @param {(selection: {i0:number,i1:number,j0:number,j1:number}|null) => void} [p.onSelect]
 */
export function createPaeView({ doc = document, win = window, onSelect = () => {} } = {}) {
  const $ = (id) => doc.getElementById(id);
  const card = $('paeCard'); const map = $('paeMap'); const overlay = $('paeOverlay'); const plot = $('paePlot'); const readout = $('paeReadout');
  const listeners = new AbortController(); const on = (el, type, fn, opts = {}) => el?.addEventListener(type, fn, { ...opts, signal: listeners.signal });
  const compact = () => Boolean(win.matchMedia?.(MOBILE_QUERY)?.matches);
  let pae = null; let features = []; let selection = null; let region = null; let hover = null; let zoom = 1; let drag = null; let down = null;
  let margins = { left: 30, top: 10, bottom: 16, right: 4 }; let size = 0;
  const say = (text) => { if (readout) readout.textContent = text; };
  const hint = () => (compact() ? PAE_HINT_TOUCH : PAE_HINT);

  function layout() {
    if (!pae || !card || !plot) return;
    margins = compact() ? { left: 8, top: 8, bottom: 14, right: 2 } : { left: 30, top: 10, bottom: 16, right: 4 };
    const inner = card.clientWidth - (parseFloat(win.getComputedStyle(card).paddingLeft) || 0) - (parseFloat(win.getComputedStyle(card).paddingRight) || 0);
    const base = Math.max(160, Math.min(compact() ? 520 : 264, inner - margins.left - margins.right));
    size = base * zoom;
    const dpr = win.devicePixelRatio || 1;
    plot.style.width = `${size + margins.left + margins.right}px`; plot.style.height = `${size + margins.top + margins.bottom}px`;
    Object.assign(map.style, { left: `${margins.left}px`, top: `${margins.top}px`, width: `${size}px`, height: `${size}px` });
    overlay.width = Math.round((size + margins.left + margins.right) * dpr); overlay.height = Math.round((size + margins.top + margins.bottom) * dpr);
    Object.assign(overlay.style, { width: `${size + margins.left + margins.right}px`, height: `${size + margins.top + margins.bottom}px` });
    draw();
  }

  function cellAt(clientX, clientY) {
    const r = overlay.getBoundingClientRect();
    const j = Math.floor(((clientX - r.left - margins.left) / size) * pae.n); const i = Math.floor(((clientY - r.top - margins.top) / size) * pae.n);
    return i >= 0 && j >= 0 && i < pae.n && j < pae.n ? { i: i + 1, j: j + 1 } : null;
  }

  function draw() {
    if (!pae) return;
    const dpr = win.devicePixelRatio || 1; const ctx = overlay.getContext('2d'); const { left: ML, top: MT } = margins; const P = size;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, overlay.width, overlay.height);
    const pos = (r) => ((r - 1) / pae.n) * P; const len = (a, b) => ((Math.abs(b - a) + 1) / pae.n) * P;
    // UniProt feature bands: scored axis (top), aligned axis (left).
    for (const f of features) {
      ctx.fillStyle = f.color; const w = Math.max(2, len(f.start, f.end));
      ctx.fillRect(ML + pos(f.start), MT - 6, w, 4); ctx.fillRect(ML - 6, MT + pos(f.start), 4, w);
    }
    // Ticks: outside the map on a desktop, inside it (on a dark tab) on a phone.
    const step = pae.n > 300 ? 100 : 50; const inside = compact();
    ctx.font = '9px Inter, ui-sans-serif, sans-serif'; ctx.textBaseline = 'middle';
    const label = (txt, x, y, align) => {
      ctx.textAlign = align;
      if (inside) { const w = ctx.measureText(txt).width + 4; ctx.fillStyle = 'rgba(4,5,11,0.72)'; ctx.fillRect(align === 'left' ? x - 1 : x - w / 2, y - 6, w, 12); }
      ctx.fillStyle = 'rgba(214,222,245,0.85)'; ctx.fillText(txt, align === 'left' ? x + 1 : x, y);
    };
    for (let r = step; r <= pae.n; r += step) {
      const p = pos(r) + len(r, r) / 2;
      label(String(r), inside ? ML + 2 : ML - 24, MT + p, 'left');
      label(String(r), ML + p, inside ? MT + P - 7 : MT + P + 8, 'center');
    }
    const box = (i0, i1, j0, j1, stroke, fill) => {
      const x = ML + pos(Math.min(j0, j1)); const y = MT + pos(Math.min(i0, i1)); const w = len(j0, j1); const h = len(i0, i1);
      if (fill) { ctx.fillStyle = fill; ctx.fillRect(x, y, w, h); }
      ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.strokeRect(x, y, w, h);
    };
    if (region) box(region.start, region.end, 1, pae.n, 'rgba(103,232,249,0.9)', 'rgba(103,232,249,0.12)');
    if (selection) box(selection.i0, selection.i1, selection.j0, selection.j1, '#67e8f9', null);
    if (hover) {
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1; ctx.beginPath();
      const y = MT + pos(hover.i) + len(1, 1) / 2; const x = ML + pos(hover.j) + len(1, 1) / 2;
      ctx.moveTo(ML, y); ctx.lineTo(ML + P, y); ctx.moveTo(x, MT); ctx.lineTo(x, MT + P); ctx.stroke();
    }
  }

  function select(next) {
    selection = next; draw(); onSelect(next);
    if (!next) { say(hint()); return; }
    say(`Aligned ${fmtRange(next.i0, next.i1)} × scored ${fmtRange(next.j0, next.j1)} · mean PAE ${rectMean(pae, next.i0, next.i1, next.j0, next.j1).toFixed(1)} Å · highlighted in 3D`);
  }

  on(overlay, 'pointermove', (e) => {
    if (!pae || e.pointerType === 'touch') return;
    const c = cellAt(e.clientX, e.clientY); hover = c;
    if (drag && c) selection = { i0: drag.i, i1: c.i, j0: drag.j, j1: c.j };
    else if (c && !selection) say(`Aligned ${c.i} · scored ${c.j}: ${paeAt(pae, c.i - 1, c.j - 1).toFixed(0)} Å`);
    draw();
  });
  on(overlay, 'pointerleave', () => { hover = null; draw(); });
  on(overlay, 'pointerdown', (e) => {
    if (!pae) return;
    down = [e.clientX, e.clientY];
    if (e.pointerType === 'touch') return;
    const c = cellAt(e.clientX, e.clientY); if (!c) return;
    drag = c; overlay.setPointerCapture?.(e.pointerId);
  });
  on(overlay, 'pointerup', (e) => {
    if (!pae) return;
    const c = cellAt(e.clientX, e.clientY);
    if (e.pointerType === 'touch') {
      // A tap (not a scroll of the drawer or the zoomed map) reads one cell.
      if (c && down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 8) { hover = c; draw(); say(`Aligned ${c.i} · scored ${c.j}: ${paeAt(pae, c.i - 1, c.j - 1).toFixed(0)} Å`); }
      down = null; return;
    }
    if (drag) { const end = c || drag; const d = drag; drag = null; select({ i0: d.i, i1: end.i, j0: d.j, j1: end.j }); }
    down = null;
  });
  on($('paeClear'), 'click', () => { hover = null; select(null); });
  for (const button of doc.querySelectorAll('[data-pae-zoom]')) {
    on(button, 'click', () => {
      zoom = Number(button.dataset.paeZoom) || 1;
      doc.querySelectorAll('[data-pae-zoom]').forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
      layout();
    });
  }
  const resize = new win.ResizeObserver(() => layout());
  if (card) resize.observe(card);

  return Object.freeze({
    /** A new matrix (null = none: the map is cleared). features: [{ start, end, color }] for the axis bands. */
    setData(next, nextFeatures = []) {
      pae = next; features = nextFeatures; selection = null; region = null; hover = null;
      if (card) card.dataset.pae = pae ? 'shown' : 'none'; // no matrix: no zoom, no map, no legend
      if (!pae) {
        map.width = 0; map.height = 0; overlay.getContext('2d')?.clearRect(0, 0, overlay.width, overlay.height);
        if (plot) { plot.style.width = '0px'; plot.style.height = '0px'; }
        return 0;
      }
      const t0 = win.performance.now();
      map.width = pae.n; map.height = pae.n;
      map.getContext('2d').putImageData(new win.ImageData(paeImage(pae), pae.n, pae.n), 0, 0);
      const ms = win.performance.now() - t0;
      say(hint()); layout();
      return ms;
    },
    setFeatures(next) { features = next; draw(); },
    /** The region of the PAE relative mode (rows highlighted), or null. */
    setRegion(next) { region = next; draw(); },
    clearSelection() { selection = null; hover = null; draw(); if (pae) say(hint()); },
    get selection() { return selection; },
    get size() { return size; },
    dispose() { listeners.abort(); resize.disconnect(); },
  });
}
