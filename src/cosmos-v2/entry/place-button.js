// COS-V2-22: the place of the button of Living Cosmos on the first page. Pure. NOT DEPLOYED.
/**
 * Where the button stands: under both gates, in the middle; between the last of their labels and what is at the foot of the screen; beside the gates where the screen is too low for that.
 * size, foot, labels, gates: { left, right, top, bottom } or { w, h }, px. hint: the line "Click or tap ..." may be there too, or its place is needed. -> { x, y (of the middle), tight, side }
 */
export function placeButton({ width, height, size, labels, gates, hint, foot }) {
  const from = Math.max(...labels.map((l) => l.bottom)) + 6; const fits = (to) => to - from >= size.h; const x = width / 2;
  const above = hint && hint.bottom <= height ? hint.top - 6 : null; /* a hint under the edge of the screen shows no room */
  if (above !== null && fits(above)) return { x, y: (from + above) / 2, tight: false, side: false }; if (fits(foot - 4)) return { x, y: Math.min((from + foot - 4) / 2, from + size.h), tight: true, side: false };
  const right = Math.max(...gates.map((g) => g.right)); const room = width - (width < 900 ? 12 : 64) - right; const side = right + room / 2; if (room < size.w) return { x, y: from + size.h / 2, tight: true, side: false };
  const under = labels.filter((l) => l.left < side + size.w / 2 + 8 && l.right > side - size.w / 2 - 8).map((l) => l.top - 8 - size.h / 2); return { x: side, y: Math.min(height * 0.48, ...under), tight: true, side: true };
}
