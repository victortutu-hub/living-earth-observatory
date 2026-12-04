// LOT 71: the pure part of the Everest routes overlay: the file, the style, the labels and the relief under a point.
export const ROUTES_FILE = '../assets/everest/everest-routes-32cc14f294.json'; // ODbL, dev/tour/assets/everest/manifest.json
export const ATTRIBUTION = '© OpenStreetMap contributors';
// Both routes in one light colour with a thin dark outline; the labels tell them apart.
export const ROUTE_STYLE = Object.freeze({
  core: Object.freeze({ color: 0xf6ecd6, widthPx: 2, opacity: 0.8, order: 3.5 }),
  outline: Object.freeze({ color: 0x11161d, widthPx: 4, opacity: 0.8, order: 3 }),
  dotPx: 11,
});
export const STEP_KM = 0.02;
const metres = (m) => `${m.toLocaleString('en-US')} m`;

/** Height (km) of the patch on screen at lat/lon: the higher of the two ways to cut a grid cell into triangles; null outside. */
export function reliefKm(positions, meta, lat, lon) {
  const row = meta.latTopArcsec - lat * 3600; const col = lon * 3600 - meta.lonLeftArcsec;
  if (row < -1e-3 || col < -1e-3 || row > meta.rows - 1 + 1e-3 || col > meta.cols - 1 + 1e-3) return null;
  const j = Math.min(meta.rows - 2, Math.max(0, Math.floor(row))); const i = Math.min(meta.cols - 2, Math.max(0, Math.floor(col)));
  const v = Math.min(1, Math.max(0, row - j)); const u = Math.min(1, Math.max(0, col - i));
  const y = (a, b) => positions[(a * meta.cols + b) * 3 + 1];
  const nw = y(j, i); const ne = y(j, i + 1); const sw = y(j + 1, i); const se = y(j + 1, i + 1);
  const one = u + v <= 1 ? nw + u * (ne - nw) + v * (sw - nw) : se + (1 - u) * (sw - se) + (1 - v) * (ne - se);
  const other = u >= v ? nw + u * (ne - nw) + v * (se - ne) : nw + v * (sw - nw) + u * (se - sw);
  return Math.max(one, other);
}

/** The line with a vertex at least every `stepKm`. */
export function densify(points, stepKm = STEP_KM) {
  const out = [];
  for (let k = 0; k + 1 < points.length; k++) {
    const a = points[k]; const b = points[k + 1];
    const steps = Math.max(1, Math.ceil(Math.hypot((b[0] - a[0]) * 110.85, (b[1] - a[1]) * 98.3) / stepKm));
    for (let s = 0; s < steps; s++) out.push([a[0] + ((b[0] - a[0]) * s) / steps, a[1] + ((b[1] - a[1]) * s) / steps]);
  }
  out.push(points.at(-1));
  return out;
}

/** The labels, most important first (South Col before North Col). The start of the south route has no dot. */
export function labelList(asset) {
  const south = asset.routes.find((r) => r.id === 'south'); const north = asset.routes.find((r) => r.id === 'north');
  const camps = (id) => asset.camps.filter((c) => c.route === id).map((c) => ({ id: c.id, text: `${c.label} · ${metres(c.elevationM)}`, lat: c.lat, lon: c.lon, dot: true }));
  const along = (r, f, id, text) => { const p = r.points[Math.round((r.points.length - 1) * f)]; return { id, text, lat: p[0], lon: p[1], dot: false, quiet: true }; };
  const top = south.points.at(-1); const start = south.points[0];
  return [
    { id: 'summit', text: `Summit · ${metres(8849)}`, lat: top[0], lon: top[1], dot: true },
    { id: 'base', text: 'Base Camp (start of the route, approximate)', lat: start[0], lon: start[1], dot: false },
    ...camps('south').reverse(), ...camps('north'),
    along(south, 0.33, 'route-south', 'South Col route'), along(north, 0.45, 'route-north', 'North Col route'),
  ];
}
