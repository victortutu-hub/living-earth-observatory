// COS-V2-22: the mark of the Sun and of what the page points at, drawn the same way by the page (main.js) and by its entrance before the stars have come (entry/page-entry.js). NOT DEPLOYED.
/** COS-V2-15: the mark of the Sun and of the chosen star: four short corners around it. A ring only ever means that a measurement is missing (picking.js). */
export function corners(ctx, x, y, colour, half = 14, arm = 6) {
  ctx.strokeStyle = colour; ctx.lineWidth = 1.5; ctx.beginPath();
  for (const a of [-1, 1]) for (const b of [-1, 1]) { ctx.moveTo(x + a * half, y + b * (half - arm)); ctx.lineTo(x + a * half, y + b * half); ctx.lineTo(x + a * (half - arm), y + b * half); } ctx.stroke(); ctx.lineWidth = 1;
}
/** disc: 1 a dot in the corners, 0 only the corners (around the light the Sun itself gives); alpha: how much of it is there. Returns its label, for the page to put in. */
export function sunMark(ctx, sun, { width, disc = 1, alpha = 1, words = 'Sun', faded = false }) {
  ctx.globalAlpha = alpha; if (disc > 0) { ctx.fillStyle = `rgba(255, 244, 224, ${disc})`; ctx.beginPath(); ctx.arc(sun.x, sun.y, 4, 0, 2 * Math.PI); ctx.fill(); }
  corners(ctx, sun.x, sun.y, 'rgba(255, 244, 224, 0.85)'); ctx.globalAlpha = 1; ctx.font = '12px Inter, system-ui, sans-serif';
  const el = document.createElement('div'); el.className = 'cv2-sun-label'; el.textContent = words; el.style.left = `${Math.max(4, Math.min(width - 8 - Math.ceil(ctx.measureText(words).width * 1.1) - 12, Math.round(sun.x + 14)))}px`; el.style.top = `${Math.round(sun.y + 8)}px`; if (faded) el.style.opacity = alpha.toFixed(3); return el;
}
