// COS-04: which star is under the pointer, pure (no DOM, no three.js): a grid over the stars (their places in space, or on the
// diagram), from which only the cells near the pointer are looked at, then the star nearest to it on screen.

/** A grid over the points coord(i, axis), axis 0..2, for which use(i) holds. cell: its size on each axis. */
export function createPointGrid(count, coord, cell, use = () => true) {
  const kept = []; for (let i = 0; i < count; i += 1) if (use(i)) kept.push(i);
  const from = [Infinity, Infinity, Infinity]; const to = [-Infinity, -Infinity, -Infinity];
  for (const i of kept) for (let a = 0; a < 3; a += 1) { const v = coord(i, a); if (v < from[a]) from[a] = v; if (v > to[a]) to[a] = v; }
  const n = [0, 1, 2].map((a) => (kept.length ? Math.floor((to[a] - from[a]) / cell[a]) + 1 : 0));
  const id = (i) => { let k = 0; for (let a = 2; a >= 0; a -= 1) k = k * n[a] + Math.floor((coord(i, a) - from[a]) / cell[a]); return k; };
  const start = new Uint32Array(n[0] * n[1] * n[2] + 1);
  for (const i of kept) start[id(i) + 1] += 1;
  for (let k = 1; k < start.length; k += 1) start[k] += start[k - 1];
  const next = start.slice(); const order = new Uint32Array(kept.length);
  for (const i of kept) { const k = id(i); order[next[k]] = i; next[k] += 1; }
  return {
    size: kept.length, half: cell.map((c) => c / 2),
    /** near(x, y, z): may the cell around this centre hold a match? Then see(i) for each of its stars. */
    visit(near, see) {
      for (let k = 0; k < start.length - 1; k += 1) {
        if (start[k] === start[k + 1]) continue;
        const x = k % n[0]; const y = Math.floor(k / n[0]) % n[1]; const z = Math.floor(k / (n[0] * n[1]));
        if (near(from[0] + (x + 0.5) * cell[0], from[1] + (y + 0.5) * cell[1], from[2] + (z + 0.5) * cell[2])) for (let j = start[k]; j < start[k + 1]; j += 1) see(order[j]);
      }
    },
  };
}

/** The camera of cosmos-scene.js (setCamera) as a function: a place in space -> px on screen and its depth, null behind it. */
export function createProjector({ position: p, forward: f, fovDeg, shiftY = 0, width, height }) {
  const flat = Math.hypot(f[0], f[1]); const right = [f[1] / flat, -f[0] / flat, 0];
  const up = [right[1] * f[2], -right[0] * f[2], right[0] * f[1] - right[1] * f[0]];
  const focal = height / 2 / Math.tan((fovDeg * Math.PI) / 360);
  const at = (x, y, z) => {
    const v = [x - p[0], y - p[1], z - p[2]]; const depth = v[0] * f[0] + v[1] * f[1] + v[2] * f[2]; if (depth <= 0) return null;
    return { x: width / 2 + (focal * (v[0] * right[0] + v[1] * right[1])) / depth, y: height / 2 + shiftY - (focal * (v[0] * up[0] + v[1] * up[1] + v[2] * up[2])) / depth, depth };
  };
  /** The direction of a place on screen. */
  at.ray = (x, y) => { const a = (x - width / 2) / focal; const b = -(y - height / 2 - shiftY) / focal; const v = [0, 1, 2].map((k) => f[k] + a * right[k] + b * up[k]); const n = Math.hypot(...v); return v.map((c) => c / n); };
  at.focal = focal; at.position = p;
  return at;
}

export const SEEN_LIGHT = 0.004; // below it a star is not seen on screen, so it is not chosen either
/** Half the width of a drawn star (CSS px), as in the shader: the pointer on a bright star is at 0 px from it. */
export const drawnRadius = (light) => Math.min(0.6 + Math.sqrt(light), 6);

export const TIE_PX = 2; // a hand does not tell two stars closer than this apart: of those, the brighter one is meant
/** The nearest of the offers; among those less than `tie` px further, the brightest. */
const chooser = (tie) => {
  const offers = []; let nearest = Infinity;
  return {
    offer(i, px, light) { if (px > nearest + tie) return; if (px < nearest) nearest = px; offers.push({ i, px, light }); },
    get best() { return offers.reduce((best, o) => (o.px <= nearest + tie && (!best || o.light > best.light || (o.light === best.light && o.px < best.px)) ? o : best), null); },
  };
};

/** In 3D: the seen star nearest to (x, y) within `radius` px (TIE_PX: the brighter one). light(i, distance): the light on screen. allow(i): may it be chosen? */
export function pickInSpace({ grid, positions, projector, x, y, radius, light, allow = () => true }) {
  const q = projector.ray(x, y); const p = projector.position; const reach = Math.hypot(...grid.half); const spread = (radius + 6) / projector.focal; const choice = chooser(TIE_PX);
  grid.visit((cx, cy, cz) => {
    const v = [cx - p[0], cy - p[1], cz - p[2]]; const along = v[0] * q[0] + v[1] * q[1] + v[2] * q[2]; if (along < -reach) return false;
    return Math.hypot(v[0] - along * q[0], v[1] - along * q[1], v[2] - along * q[2]) <= reach + spread * 2 * (along + reach);
  }, (i) => {
    if (!allow(i)) return;
    const s = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]]; const at = projector(...s); if (!at) return;
    const l = light(i, Math.hypot(s[0] - p[0], s[1] - p[1], s[2] - p[2])); if (l < SEEN_LIGHT) return;
    const px = Math.max(0, Math.hypot(at.x - x, at.y - y) - drawnRadius(l)); if (px <= radius) choice.offer(i, px, l);
  });
  return choice.best;
}

/** On the diagram: the star nearest to (x, y) within `radius` px. toScreen(bpRp, absG) -> px, toData: back. */
export function pickOnDiagram({ grid, bpRp, absG, toScreen, toData, x, y, radius }) {
  const a = toData(x - radius, y - radius); const b = toData(x + radius, y + radius); const [hx, hy] = grid.half; const choice = chooser(0);
  grid.visit((cx, cy) => cx + hx >= a.bpRp && cx - hx <= b.bpRp && cy + hy >= a.absG && cy - hy <= b.absG, (i) => {
    const at = toScreen(bpRp[i], absG[i]); const px = Math.hypot(at.x - x, at.y - y); if (px <= radius) choice.offer(i, px, 0);
  });
  return choice.best;
}
