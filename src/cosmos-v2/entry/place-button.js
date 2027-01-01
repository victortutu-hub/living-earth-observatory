// COS-V2-22: the place of the button of Living Cosmos on the first page. Pure. NOT DEPLOYED.
/**
 * Where the button stands: under both gates, in the middle; between the last of their labels and what is at the foot of the screen; beside the gates where the screen is too low for that.
 * size, foot, labels, gates: { left, right, top, bottom } or { w, h }, px. hint: the line "Click or tap ..." may be there too, or its place is needed. -> { x, y (of the middle), tight, side }
 * COS-V2-23: on a phone the gates stand one under the other. There it keeps APART px from the labels, from the round buttons (rounds) and from the foot; where that is not possible it goes, in its narrow form
 * (beside: its size then), to the side of the first label, in the corner the two circles leave free: { ..., beside: true, gap (to the nearest of all these, px) }.
 */
export const APART = 16;
const between = (a, b) => Math.hypot(Math.max(0, a.left - b.right, b.left - a.right), Math.max(0, a.top - b.bottom, b.top - a.bottom)); const around = (x, y, s) => ({ left: x - s.w / 2, right: x + s.w / 2, top: y - s.h / 2, bottom: y + s.h / 2 });
/** From a box to the edge of a round gate; less than 0: over it. */
const toGate = (r, g) => { const [cx, cy] = [(g.left + g.right) / 2, (g.top + g.bottom) / 2]; return Math.hypot(Math.max(0, r.left - cx, cx - r.right), Math.max(0, r.top - cy, cy - r.bottom)) - (g.right - g.left) / 2; };
function stacked({ width, size, labels, gates, foot, rounds, beside }) {
  const from = Math.max(...labels.map((l) => l.bottom)) + APART; const to = foot - APART; if (to - from >= size.h) { const y = from + size.h / 2; const r = around(width / 2, y, size); if (rounds.every((b) => between(r, b) >= APART)) return { x: width / 2, y, tight: true, side: false }; }
  let best = null; for (const right of [true, false]) { const x = right ? width - 12 - beside.w / 2 : 12 + beside.w / 2; for (let y = (gates[0].top + gates[0].bottom) / 2; y <= (gates[1].top + gates[1].bottom) / 2; y += 2) { const r = around(x, y, beside); const gap = Math.min(...labels.map((l) => between(r, l)), ...rounds.map((b) => between(r, b)), ...gates.map((g) => toGate(r, g) + 8)); /* a gate may be a little nearer than a word */ if (!best || gap > best.gap + 0.5) best = { x, y, tight: true, side: false, beside: true, gap }; } } return best;
}
export function placeButton({ width, height, size, labels, gates, hint, foot, rounds = [], beside = null }) {
  if (beside && gates.length > 1 && gates[1].top > gates[0].bottom - 40 && gates[1].left < gates[0].right) return stacked({ width, size, labels, gates, foot, rounds, beside });
  const from = Math.max(...labels.map((l) => l.bottom)) + 6; const fits = (to) => to - from >= size.h; const x = width / 2;
  const above = hint && hint.bottom <= height ? hint.top - 6 : null; /* a hint under the edge of the screen shows no room */
  if (above !== null && fits(above)) return { x, y: (from + above) / 2, tight: false, side: false }; if (fits(foot - 4)) return { x, y: Math.min((from + foot - 4) / 2, from + size.h), tight: true, side: false };
  const right = Math.max(...gates.map((g) => g.right)); const room = width - (width < 900 ? 12 : 64) - right; const side = right + room / 2; if (room < size.w) return { x, y: from + size.h / 2, tight: true, side: false };
  const under = labels.filter((l) => l.left < side + size.w / 2 + 8 && l.right > side - size.w / 2 - 8).map((l) => l.top - 8 - size.h / 2); return { x: side, y: Math.min(height * 0.48, ...under), tight: true, side: true };
}
