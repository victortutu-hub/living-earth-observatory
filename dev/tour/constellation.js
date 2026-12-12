// LOT 62: the constellation card as a drawing, laid out only from the platform registry and taxonomy (pure function).
// One row per family, one column per physical scale between the smallest and the largest scale in use; observatories
// on a conceptual or network scale have no physical size: they sit to the right of a divider, under their own label.
// Live observatories are lit and named; every other status is a dim point without a name. LOT 85 (approved exception to the
// freeze): an observatory in development is a point of its own - a light dashed ring, between the filled live point and the
// dim hollow research / planned point (class 'future development').
import { platformRegistry } from '../../src/core/platform-registry.js';
import { PLATFORM_TAXONOMY } from '../../src/config/platform-taxonomy.js';

export const CONSTELLATION_BOX = Object.freeze({ width: 1600, height: 640, left: 220, right: 60, top: 60, bottom: 90 });
// LOT 73: 9:16 - text at >= 2.4vmin on the phone (28 / 34 units at 0.86 of the stage width), none turned: the scale labels lie
// flat on three staggered levels under the axis, each joined to its tick.
export const CONSTELLATION_PORTRAIT = Object.freeze({ width: 1000, height: 1180, left: 60, right: 30, top: 50, bottom: 200, portrait: true });
export const PORTRAIT_TEXT = Object.freeze({ small: 28, name: 34, levels: 3, levelStep: 40, charEm: 0.56 });
const STAGGER = 24;

export function constellationLayout(observatories = platformRegistry.observatories, taxonomy = PLATFORM_TAXONOMY, box = CONSTELLATION_BOX) {
  const scaleOf = Object.fromEntries(taxonomy.scales.map((s) => [s.id, s]));
  const isPhysical = (s) => !s.axis;
  const used = observatories.map((o) => scaleOf[o.scale]);
  const physicalOrders = used.filter(isPhysical).map((s) => s.order);
  const lo = Math.min(...physicalOrders);
  const hi = Math.max(...physicalOrders);
  const physical = taxonomy.scales.filter((s) => isPhysical(s) && s.order >= lo && s.order <= hi);
  const offAxis = taxonomy.scales.filter((s) => !isPhysical(s) && used.includes(s));
  const slots = physical.length + offAxis.length + (offAxis.length ? 0.4 : 0);
  const step = (box.width - box.left - box.right) / Math.max(1, slots);
  const xAt = (k) => box.left + step * (k + 0.5);
  const columns = [
    ...physical.map((s, k) => ({ id: s.id, label: s.label, x: xAt(k), physical: true })),
    ...offAxis.map((s, k) => ({ id: s.id, label: s.label, x: xAt(physical.length + 0.4 + k), physical: false })),
  ];
  const families = taxonomy.families.filter((f) => observatories.some((o) => o.family === f.id));
  const rowStep = (box.height - box.top - box.bottom) / Math.max(1, families.length);
  const rows = families.map((f, k) => ({ id: f.id, label: f.label, labelY: box.portrait ? box.top + rowStep * k + 10 : box.top + rowStep * (k + 0.5) + 6, y: box.top + rowStep * (k + 0.5) }));
  const points = [];
  for (const row of rows) {
    const members = observatories.filter((o) => o.family === row.id)
      .sort((a, b) => scaleOf[a.scale].order - scaleOf[b.scale].order);
    let liveIndex = 0;
    for (const o of members) {
      const same = members.filter((m) => m.scale === o.scale);
      const live = o.status === 'live';
      const y = row.y + (same.indexOf(o) - (same.length - 1) / 2) * STAGGER * 2;
      const label = live ? { text: o.title, above: y < row.y || (y === row.y && liveIndex % 2 === 1) } : null;
      if (live) liveIndex += 1;
      points.push({ id: o.id, family: o.family, status: o.status, live, x: columns.find((c) => c.id === o.scale).x, y, label });
    }
  }
  const links = rows.map((row) => ({ family: row.id, points: points.filter((p) => p.family === row.id).map((p) => [p.x, p.y]) })).filter((l) => l.points.length > 1);
  const lastPhysical = columns.filter((c) => c.physical).at(-1);
  const firstOff = columns.find((c) => !c.physical);
  return { box, columns, rows, points, links, axis: { x0: columns[0]?.x, x1: lastPhysical?.x, y: box.height - box.bottom }, divider: firstOff && lastPhysical ? (lastPhysical.x + firstOff.x) / 2 : null };
}

/** LOT 73: where a scale label of the 9:16 drawing sits (its middle and baseline): level k % 3, inside the drawing. */
export function portraitScaleLabel(x, k, text, layout) {
  const { box } = layout; const half = (text.length * PORTRAIT_TEXT.charEm * PORTRAIT_TEXT.small) / 2;
  return { x: Math.min(box.width - half - 4, Math.max(half + 4, x)), y: layout.axis.y + 36 + (k % PORTRAIT_TEXT.levels) * PORTRAIT_TEXT.levelStep, half };
}

const SVG = 'http://www.w3.org/2000/svg';
/** LOT 85: the class of a point: live (filled), development (light dashed ring), other statuses (dim hollow). */
export const pointClass = (p) => (p.live ? 'live' : p.status === 'development' ? 'future development' : 'future');
/** The layout as an SVG element (text through textContent only). */
export function constellationSvg(layout, doc = document) {
  const { box } = layout;
  const make = (tag, attrs, text = null) => {
    const n = doc.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    if (text !== null) n.textContent = text;
    return n;
  };
  const svg = make('svg', { viewBox: `0 0 ${box.width} ${box.height}`, class: box.portrait ? 'tour-constellation is-portrait' : 'tour-constellation' });
  svg.append(make('line', { x1: layout.axis.x0, x2: layout.axis.x1, y1: layout.axis.y, y2: layout.axis.y, class: 'axis' }));
  if (layout.divider !== null) svg.append(make('line', { x1: layout.divider, x2: layout.divider, y1: box.top, y2: layout.axis.y + 30, class: 'divider' }));
  for (const c of layout.columns) {
    if (c.physical) svg.append(make('line', { x1: c.x, x2: c.x, y1: layout.axis.y, y2: layout.axis.y + 7, class: 'axis' }));
    if (box.portrait) { // no room side by side: flat labels on staggered levels, kept inside the drawing, a leader to the tick
      const k = layout.columns.indexOf(c); const text = c.label.split(': ').at(-1);
      const { x, y } = portraitScaleLabel(c.x, k, text, layout);
      svg.append(make('line', { x1: c.x, x2: x, y1: layout.axis.y + (c.physical ? 7 : 0), y2: y - PORTRAIT_TEXT.small + 4, class: 'leader' }));
      svg.append(make('text', { x, y, class: 'scale' }, text));
    } else {
      c.label.split(': ').forEach((t, k) => svg.append(make('text', { x: c.x, y: layout.axis.y + 32 + k * 20, class: 'scale' }, t)));
    }
  }
  for (const r of layout.rows) svg.append(make('text', { x: 8, y: r.labelY, class: 'family' }, r.label));
  for (const l of layout.links) svg.append(make('polyline', { points: l.points.map((p) => p.join(',')).join(' '), class: 'link' }));
  for (const p of layout.points) {
    svg.append(make('circle', { cx: p.x, cy: p.y, r: p.live ? 8 : 5, class: pointClass(p) }));
    if (p.label) svg.append(make('text', { x: p.x, y: p.y + (p.label.above ? (box.portrait ? -24 : -20) : box.portrait ? 44 : 36), class: 'name' }, p.label.text));
  }
  return svg;
}

/**
 * LOT 74: the constellation behind the roll - the same layout, no axis, no divider, no text. Links and the points that are not
 * live are faint hollow circles that never light; a live point has a second, filled circle (`.lit`, data-id = the observatory)
 * that the roll brings up when it reaches its chapter. Brightness is set in tour.html (at most ~25 %, so that the text keeps
 * a contrast of at least 4.5 on any of it).
 */
export function constellationBackdrop(layout, doc = document) {
  const { box } = layout;
  const make = (tag, attrs) => { const n = doc.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); return n; };
  const svg = make('svg', { viewBox: `0 0 ${box.width} ${box.height}`, class: 'tour-roll-sky', preserveAspectRatio: 'xMidYMid meet', 'aria-hidden': 'true' });
  for (const l of layout.links) svg.append(make('polyline', { points: l.points.map((p) => p.join(',')).join(' '), class: 'link' }));
  for (const p of layout.points) {
    svg.append(make('circle', { cx: p.x, cy: p.y, r: p.live ? 8 : 5, class: pointClass(p) }));
    if (p.live) svg.append(make('circle', { cx: p.x, cy: p.y, r: 8, class: 'lit', 'data-id': p.id, opacity: 0 }));
  }
  return svg;
}
