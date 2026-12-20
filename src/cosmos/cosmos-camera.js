// COS-02: the camera of the neighbourhood, pure (no DOM, no three.js). Parsecs, the galactic frame of cosmos-data.js: the Sun
// at the origin, x to the galactic centre, z to the north galactic pole (up on screen).
// A view is a target, a distance and two angles: the camera stands at target + distance * direction(azimuth, elevation).

export const LIMITS = Object.freeze({
  maxFromSun: 185, // pc: a little beyond the last ring (100 pc) and far enough to see it whole
  minFromSun: 0.05, // never inside the Sun
  minDistance: 2e-4, // close enough to tell Alpha Centauri A from B
  maxElevation: (85 * Math.PI) / 180,
});
export const FOV_DEG = 45;
const INERTIA_S = 0.16; // the time in which a movement let go falls to 1/e

/** How much a ring of radius r (pc, in the galactic plane) is shown, 0..1: one seen edge-on would be a thick line across the
 *  picture. Two angles count: between the direction of the camera and the plane, and under which the camera, at its height
 *  over the plane, sees the ring. Whole from 12 degrees up, none under 4. */
export const RING_EDGE_DEG = Object.freeze({ none: 4, whole: 12 });
export function ringEdgeFade(position, forward, r) {
  const look = Math.abs(forward[2]) / Math.hypot(...forward); const height = Math.abs(position[2]) / Math.max(r, Math.hypot(...position));
  const deg = (Math.asin(Math.min(1, look, height)) * 180) / Math.PI;
  const t = Math.min(1, Math.max(0, (deg - RING_EDGE_DEG.none) / (RING_EDGE_DEG.whole - RING_EDGE_DEG.none))); return t * t * (3 - 2 * t);
}

export const direction = (az, el) => [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function cameraPosition({ target, distance, az, el }) {
  const d = direction(az, el);
  return [target[0] + distance * d[0], target[1] + distance * d[1], target[2] + distance * d[2]];
}

/** The view within the limits: not far beyond the last ring, never in the Sun. */
export function clampView(view) {
  const next = { target: [...view.target], distance: Math.max(LIMITS.minDistance, view.distance), az: view.az, el: clamp(view.el, -LIMITS.maxElevation, LIMITS.maxElevation) };
  const r = Math.hypot(...cameraPosition(next));
  const scale = r > LIMITS.maxFromSun ? LIMITS.maxFromSun / r : r < LIMITS.minFromSun && r > 1e-9 ? LIMITS.minFromSun / r : 1; // position is linear in (target, distance)
  if (r <= 1e-9) next.distance += LIMITS.minFromSun;
  next.target = next.target.map((v) => v * scale); next.distance *= scale;
  return next;
}

/** The final view: the ring of `radius` pc across the screen, the centre of the Galaxy behind the Sun. */
export function finalView(aspect, radius) {
  const distance = clamp(radius / (Math.tan((FOV_DEG * Math.PI) / 360) * aspect * 0.86), 60, 172);
  return { target: [0, 0, 0], distance, az: (200 * Math.PI) / 180, el: (14.5 * Math.PI) / 180 };
}

/** Rotation, zoom and panning with a moderate inertia. */
export function createCameraControl(initial) {
  let view = clampView(initial);
  let speed = { az: 0, el: 0, zoom: 0, x: 0, y: 0 }; // per second
  const move = (m) => {
    const right = [-Math.sin(view.az), Math.cos(view.az), 0];
    const up = [-Math.sin(view.el) * Math.cos(view.az), -Math.sin(view.el) * Math.sin(view.az), Math.cos(view.el)];
    view = clampView({
      az: view.az + m.az, el: view.el + m.el, distance: view.distance * Math.exp(m.zoom),
      target: view.target.map((v, k) => v + view.distance * (m.x * right[k] + m.y * up[k])),
    });
  };
  const scaled = (m, f) => ({ az: m.az * f, el: m.el * f, zoom: m.zoom * f, x: m.x * f, y: m.y * f });
  const still = { az: 0, el: 0, zoom: 0, x: 0, y: 0 };
  return {
    get view() { return view; },
    get position() { return cameraPosition(view); },
    set(next) { view = clampView({ ...view, ...next }); speed = { ...still }; },
    /** A movement of the hand: applied now; `seconds` since the last one gives the speed left when it is let go. */
    drag(part, seconds = 0) {
      const m = { ...still, ...part };
      move(m);
      if (seconds > 0) { const s = scaled(m, 1 / Math.max(seconds, 0.008)); const prev = speed; speed = Object.fromEntries(Object.keys(s).map((k) => [k, 0.6 * s[k] + 0.4 * prev[k]])); }
    },
    /** A push (wheel, keys): no jump, only speed. The whole push, once faded, is `part`. */
    push(part) { const m = scaled({ ...still, ...part }, 1 / INERTIA_S); speed = Object.fromEntries(Object.keys(m).map((k) => [k, speed[k] + m[k]])); },
    halt() { speed = { ...still }; },
    /** @returns {boolean} still moving */
    update(dt) {
      if (Math.max(Math.abs(speed.az), Math.abs(speed.el), Math.abs(speed.zoom), Math.abs(speed.x), Math.abs(speed.y)) < 1e-3) { speed = { ...still }; return false; }
      const keep = Math.exp(-dt / INERTIA_S);
      move(scaled(speed, INERTIA_S * (1 - keep))); // the exact integral of the fading speed
      speed = scaled(speed, keep);
      return true;
    },
  };
}
