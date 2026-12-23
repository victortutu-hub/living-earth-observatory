// INS-04: "Inside the Sun" as a static 2D diagram (SVG), for a browser without WebGL or a user who asks for reduced
// motion. No three.js, no animation, no image requests: the shells concentric and to scale (radii from the model, the same
// as the 3D scene's), a quarter cut through 1-4 coloured by the radial temperature profile, the same thermal scale
// (sun-interior-colour.js) and its legend, the labels, and the detail panel (sun-interior-panel.js) on a click.
//
// Two views, each to scale (one uniform px per R☉ each): the Sun out to 1.35 R☉ (the interior and the low corona), and
// the whole out to 6 R☉ (the extended corona) beside it.
import { INTERIOR_COLOUR, LEGEND_TEXT, LEGEND_TICKS, cssColour, legendColours, scalePosition, thermalColour } from './sun-interior-colour.js?v=ins07';

const SVG = 'http://www.w3.org/2000/svg';
/** The outer radius (R☉) of the main view: the interior and the low corona. */
export const DIAGRAM_NEAR_R = 1.35;
/** 171 on the west half (right), 193 on the east half (left): as the 3D view to scale. */
export const DIAGRAM_SIDE = Object.freeze({ 7: 1, 8: -1 });

/**
 * The layout of the diagram for a viewport (CSS px): the two views' centres and scales, where the label column goes.
 * Pure. compact: a phone (the labels under the main view, names only).
 */
export function diagramLayout({ width: W, height: H }, { compact = false, top = 120, bottom = 64 } = {}) {
  if (compact) {
    const k = Math.max(40, Math.min((W - 28) / 2, (H - top - bottom) * 0.3) / DIAGRAM_NEAR_R);
    const near = { cx: W / 2, cy: top + DIAGRAM_NEAR_R * k + 6, k };
    const listTop = near.cy + DIAGRAM_NEAR_R * k + 12;
    const farR = Math.max(50, Math.min(W * 0.42, H - bottom - listTop - 8) / 2);
    const far = { cx: W - 14 - farR, cy: listTop + farR, k: farR / 6 };
    return { compact, near, far, labels: { x: 14, y: listTop, width: W - 2 * farR - 40 } };
  }
  const avail = H - top - bottom;
  const k = Math.max(60, Math.min(avail / 2, W * 0.28) / DIAGRAM_NEAR_R);
  const near = { cx: 40 + DIAGRAM_NEAR_R * k, cy: top + avail / 2, k };
  const labelsX = near.cx + DIAGRAM_NEAR_R * k + 70;
  const farR = Math.max(60, Math.min(avail * 0.32, (W - labelsX - 330) / 2));
  const far = { cx: W - 24 - farR, cy: H - bottom - farR - 8, k: farR / 6 };
  return { compact, near, far, labels: { x: labelsX, y: top, width: 300 } };
}

/**
 * Which shell a point of a view is on (CSS px from that view's centre, y down), with a few px of grace for the thin
 * ones. Pure. @param {Array<{id:number,rInner:number,rOuter:number}>} plan @returns {number|null}
 */
export function diagramPick(plan, dx, dy, k, grace = 3) {
  const d = Math.hypot(dx, dy);
  const byId = new Map(plan.map((s) => [s.id, s]));
  const photosphere = byId.get(5);
  if (photosphere && Math.abs(d - photosphere.rOuter * k) <= grace) return 5;
  for (const s of plan) if (s.rOuter <= 1 && d <= s.rOuter * k && d >= s.rInner * k) return s.id;
  const chromo = byId.get(6);
  if (chromo && d <= chromo.rOuter * k + grace && d > photosphere.rOuter * k) return 6;
  for (const id of [7, 8]) {
    const s = byId.get(id);
    if (s && d > s.rInner * k && d <= s.rOuter * k && Math.sign(dx || 1) === DIAGRAM_SIDE[id]) return id;
  }
  const c2 = byId.get(9);
  if (c2 && d >= c2.rInner * k && d <= c2.rOuter * k) return 9;
  return null;
}

/** Quarter annulus path (the cut: the upper-right quadrant, screen y down), r0..r1 in px. */
export function quarterPath(cx, cy, r0, r1) {
  const f = (v) => Number(v.toFixed(2));
  if (r0 <= 0) return `M${f(cx)} ${f(cy)}L${f(cx + r1)} ${f(cy)}A${f(r1)} ${f(r1)} 0 0 0 ${f(cx)} ${f(cy - r1)}Z`;
  return `M${f(cx + r0)} ${f(cy)}L${f(cx + r1)} ${f(cy)}A${f(r1)} ${f(r1)} 0 0 0 ${f(cx)} ${f(cy - r1)}L${f(cx)} ${f(cy - r0)}A${f(r0)} ${f(r0)} 0 0 1 ${f(cx + r0)} ${f(cy)}Z`;
}

/**
 * Draw the diagram into an <svg>.
 * @param {{ doc: Document, plan: Array<object>, tempAt: (r: number) => number, profileRadii: number[], layout: ReturnType<typeof diagramLayout>,
 *   width: number, height: number }} options
 * @returns {{ svg: SVGSVGElement, circles: Array<{ id: number, view: 'near'|'far', r: number, rIn: number }> }}
 */
export function drawDiagram({ doc, plan, tempAt, profileRadii, layout, width, height }) {
  const make = (tag, attrs = {}, parent = null) => {
    const n = doc.createElementNS ? doc.createElementNS(SVG, tag) : doc.createElement(tag);
    Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, String(v)));
    if (parent) parent.append(n);
    return n;
  };
  const svg = make('svg', { width, height, viewBox: `0 0 ${width} ${height}`, class: 'sun-interior-diagram' });
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Inside the Sun: the layers to scale, a quarter cut through the interior');
  const circles = [];
  const byId = new Map(plan.map((s) => [s.id, s]));
  const colour = (t) => cssColour(thermalColour(t));
  const { near, far } = layout;

  // The main view (to 1.35 R): low corona halves, chromosphere, photosphere, then the interior and its cut.
  const g = make('g', { class: 'sun-interior-near' }, svg);
  [7, 8].forEach((id) => {
    const s = byId.get(id);
    if (!s) return;
    const side = DIAGRAM_SIDE[id];
    const R = s.rOuter * near.k; const r0 = s.rInner * near.k;
    const sx = side > 0 ? 1 : -1;
    // A half annulus on its side: from the top to the bottom through east or west.
    const d = `M${near.cx} ${near.cy - R}A${R} ${R} 0 0 ${sx > 0 ? 1 : 0} ${near.cx} ${near.cy + R}L${near.cx} ${near.cy + r0}A${r0} ${r0} 0 0 ${sx > 0 ? 0 : 1} ${near.cx} ${near.cy - r0}Z`;
    make('path', { d, fill: colour(s.temperatureK), 'fill-opacity': 0.35, 'data-shell': id }, g);
    circles.push({ id, view: 'near', r: R, rIn: r0 });
  });
  const chromo = byId.get(6);
  if (chromo) {
    make('circle', { cx: near.cx, cy: near.cy, r: chromo.rOuter * near.k, fill: 'none', stroke: colour(chromo.temperatureK), 'stroke-width': 1, 'data-shell': 6 }, g);
    circles.push({ id: 6, view: 'near', r: chromo.rOuter * near.k, rIn: chromo.rInner * near.k });
  }
  const sun = near.k; // 1 R in px
  // The uncut three quarters: the surface of the convection zone, at the temperature of r = 1.
  make('path', { d: `M${near.cx} ${near.cy}L${near.cx} ${near.cy - sun}A${sun} ${sun} 0 1 0 ${near.cx + sun} ${near.cy}Z`, fill: colour(tempAt(1)), 'fill-opacity': 0.9, 'data-shell': 4 }, g);
  // The cut: thin quarter annuli coloured by T(r) (the profile's radii and 400 even steps), then the shell edges.
  const steps = new Set(profileRadii.filter((r) => r <= 1));
  for (let i = 0; i <= 400; i += 1) steps.add(i / 400);
  const radii = [...steps].sort((a, b) => a - b);
  for (let i = 1; i < radii.length; i += 1) {
    const a = radii[i - 1]; const b = radii[i];
    if (b - a < 1e-6) continue;
    make('path', { d: quarterPath(near.cx, near.cy, a * sun, b * sun), fill: colour(tempAt((a + b) / 2)), stroke: 'none' }, g);
  }
  plan.filter((s) => s.computed).forEach((s) => {
    make('path', { d: quarterPath(near.cx, near.cy, s.rInner * sun, s.rOuter * sun), fill: 'transparent', stroke: 'rgba(3,6,13,0.85)', 'stroke-width': 1, 'data-shell': s.id }, g);
    circles.push({ id: s.id, view: 'near', r: s.rOuter * sun, rIn: s.rInner * sun });
  });
  const photo = byId.get(5);
  if (photo) {
    make('circle', { cx: near.cx, cy: near.cy, r: photo.rOuter * sun, fill: 'none', stroke: '#e3eef6', 'stroke-width': 1, 'data-shell': 5 }, g);
    circles.push({ id: 5, view: 'near', r: photo.rOuter * sun, rIn: photo.rInner * sun });
  }
  // r0 / r1 along the horizontal edge of the cut (one mark per edge, R☉).
  const marks = [...new Set(plan.filter((s) => s.computed).flatMap((s) => [s.rInner, s.rOuter]))];
  let lastX = -Infinity;
  marks.forEach((r, i) => {
    const x = near.cx + r * sun;
    make('line', { x1: x, y1: near.cy, x2: x, y2: near.cy + 5, stroke: '#e3eef6', 'stroke-width': 1 }, g);
    const lower = x - lastX < 26;
    const t = make('text', { x, y: near.cy + (lower ? 26 : 16), 'text-anchor': 'middle', fill: '#e3eef6', 'font-size': 9.5, 'font-family': 'Inter,system-ui,sans-serif', class: 'sun-interior-mark' }, g);
    t.textContent = r === 0 ? '0' : String(Number(r.toFixed(3)));
    if (!lower) lastX = x;
    if (i === marks.length - 1) {
      const u = make('text', { x: x + 14, y: near.cy + 16, fill: '#b8c8d6', 'font-size': 9.5, 'font-family': 'Inter,system-ui,sans-serif' }, g);
      u.textContent = 'R☉';
    }
  });
  const scaleNote = make('text', { x: near.cx - DIAGRAM_NEAR_R * sun, y: near.cy + DIAGRAM_NEAR_R * sun + 14, fill: '#b8c8d6', 'font-size': 10, 'font-family': 'Inter,system-ui,sans-serif' }, g);
  scaleNote.textContent = `to scale: 1 R☉ = ${Math.round(sun)} px`;

  // The whole view (to 6 R): the extended corona ring, the low corona, the Sun.
  const h = make('g', { class: 'sun-interior-far' }, svg);
  const c2 = byId.get(9);
  if (c2) {
    const R = c2.rOuter * far.k; const r0 = c2.rInner * far.k;
    make('path', { d: `M${far.cx - R} ${far.cy}a${R} ${R} 0 1 0 ${2 * R} 0a${R} ${R} 0 1 0 ${-2 * R} 0ZM${far.cx - r0} ${far.cy}a${r0} ${r0} 0 1 1 ${2 * r0} 0a${r0} ${r0} 0 1 1 ${-2 * r0} 0Z`, fill: '#9aa3ad', 'fill-opacity': 0.28, 'fill-rule': 'evenodd', stroke: '#9aa3ad', 'stroke-opacity': 0.6, 'data-shell': 9 }, h);
    circles.push({ id: 9, view: 'far', r: R, rIn: r0 });
  }
  [7, 8].forEach((id) => { const s = byId.get(id); if (s) make('circle', { cx: far.cx, cy: far.cy, r: s.rOuter * far.k, fill: colour(s.temperatureK), 'fill-opacity': 0.25 }, h); });
  make('circle', { cx: far.cx, cy: far.cy, r: far.k, fill: colour(tempAt(1)), 'data-shell': 4 }, h);
  const farNote = make('text', { x: far.cx, y: far.cy + 6 * far.k + 14, 'text-anchor': 'middle', fill: '#b8c8d6', 'font-size': 10, 'font-family': 'Inter,system-ui,sans-serif' }, h);
  farNote.textContent = `to 6 R☉, to scale: 1 R☉ = ${Math.round(far.k)} px`;
  return { svg, circles, colourScale: INTERIOR_COLOUR.provenance };
}

/** The anchor of a shell's label in the main view (px): a point inside the shell, fanned out towards the labels. */
export function labelAnchor(s, near, index, count, compact) {
  const mid = s.rInner === s.rOuter ? s.rOuter : (s.rInner + s.rOuter) / 2;
  const id = s.id;
  // In the cut quadrant for 1-4 (so the anchor is on the coloured face), on its own half for 7 / 8, at the limb for 5 / 6.
  let deg;
  if (id <= 4) deg = 12 + (index * 66) / Math.max(1, 3);
  else if (id === 7) deg = compact ? -40 : -20;
  else if (id === 8) deg = compact ? 200 : 95; // its east half: just left of the top on a wide screen (the labels are on the right)
  else deg = compact ? -70 + (index - 4) * 12 : -50 + (index - 4) * 14;
  const a = (deg * Math.PI) / 180;
  return { x: near.cx + Math.cos(a) * mid * near.k, y: near.cy - Math.sin(a) * mid * near.k };
}

export { LEGEND_TEXT, LEGEND_TICKS, legendColours, scalePosition };
