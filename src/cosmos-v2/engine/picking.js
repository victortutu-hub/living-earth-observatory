// COS-V2-07 (moved here from probe-lod-app.js by COS-V2-10, unchanged in what it does): click picking on the drawn stars, the rings of
// the stars whose measurement is missing (an annotation on a 2D layer, never light) and the box of the chosen star. Shared by the lab
// probe and the v2 app. NOT DEPLOYED (the engine of Living Cosmos v2, COS-V2-10).
import { PICK_MAX_MAG, PICK_RADIUS_PX, RING_ANNOTATION, apparentMag, brightestDiffuse, brightestWithDust, describeStar, longestStreak, missingOf, pickStar, projectPoint, ringMarks, starFacts } from './select.js';
import { AIM, createAim } from './aim.js';

const unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };

/**
 * A click on a star (the brightest within PICK_RADIUS_PX, not fainter than PICK_MAX_MAG) sets its streak and the box (bottom right)
 * with its name or ID; a click in empty space hides both. Returns the same actions for a runner or a page:
 * { choose(k | null), select(arg), lookAt(k, fovDeg), findDiffuse(opts), findDust(opts), keyOf(key), emptySpot(), drawRings(), setView(view) }.
 * COS-V2-13: showBox false: no box, onChoice({ k, facts, nonGaia, sourceId (a promise) } | null) tells the app, which opens its own panel.
 * listen: false leaves the clicks to the caller (the app tells a click from a drag); layerId / boxId: the ids of the two elements.
 */
export function createPicking({ r, stars, canvas, width, height, view: firstView, nonGaia, sourceIdOf, state, show = null, certainty = false, incomplete = [], listen = true, layerId = 'probeAnnotations', boxId = 'probeSelection', boxStyle = null, showBox = true, onChoice = null }) {
  const incompleteOf = (entry) => (entry ? (incomplete ?? []).find((x) => x.name === entry.key || x.name === entry.mainId) ?? null : null);
  let view = firstView;
  // COS-V2-07b: the rings of the stars whose uncertainty is unknown, an annotation on a 2D layer over the image (never light).
  const layer = document.createElement('canvas'); layer.id = layerId;
  const ratio = window.devicePixelRatio || 1; layer.width = Math.round(width * ratio); layer.height = Math.round(height * ratio);
  Object.assign(layer.style, { position: 'fixed', left: '0', top: '0', width: `${width}px`, height: `${height}px`, pointerEvents: 'none', zIndex: 8 });
  document.body.append(layer);
  /** COS-V2-21: "Light as time" shows the stars up to a distance: what is not lit yet has no ring and answers no click. */
  const lit = (k) => !r.reach || r.reach.R === Infinity || Math.hypot(stars.position[k * 3], stars.position[k * 3 + 1], stars.position[k * 3 + 2]) <= r.reach.R;
  let marked = []; function drawRings() {
    const ctx = layer.getContext('2d'); ctx.setTransform(ratio, 0, 0, ratio, 0, 0); ctx.clearRect(0, 0, width, height);
    if (!certainty) { state.rings = []; return; }
    const marks = ringMarks({ stars, ranges: r.drawnBlocks(), keeps: r.inTiersOn, vp: r.viewProjection(), width, height, nonGaia }).filter((m) => lit(m.k));
    ctx.strokeStyle = RING_ANNOTATION.colour; ctx.lineWidth = RING_ANNOTATION.lineWidthPx;
    for (const m of marks) { ctx.beginPath(); ctx.arc(m.x, m.y, RING_ANNOTATION.radiusPx, 0, 2 * Math.PI); ctx.stroke(); }
    state.rings = marks; marked = marks;
  }
  drawRings();
  const box = document.createElement('div'); box.id = boxId;
  Object.assign(box.style, boxStyle ?? { position: 'fixed', right: '12px', bottom: '12px', maxWidth: '560px', padding: '8px 12px', font: '13px/1.45 system-ui, sans-serif', color: '#fde68a', background: 'rgba(10, 12, 20, 0.85)', border: '1px solid #b45309', borderRadius: '6px', zIndex: 9, pointerEvents: 'none' });
  box.style.display = 'none';
  document.body.append(box);
  const byPlace = new Map(); for (const e of nonGaia ?? []) byPlace.set(`${e.block}:${e.index}`, e);
  const blockOf = (k) => { let b = -1; stars.blocks.forEach((bl, i) => { if (k >= bl.first && k < bl.first + bl.count) b = i; }); return b; };
  const frame = () => ({ stars, ranges: r.drawnRanges(), vp: r.viewProjection(), width, height, eye: view.position });
  let token = 0;
  async function choose(k) {
    token += 1; const mine = token;
    if (k === null || k === undefined) { r.setSelection(null); box.style.display = 'none'; r.render(); state.selection = null; onChoice?.(null); return null; }
    const facts = starFacts(stars, k); const b = blockOf(k); const entry = byPlace.get(`${b}:${k - stars.blocks[b].first}`) ?? null;
    r.setSelection(facts.streak ? { near: facts.streak.near, far: facts.streak.far } : null); r.render();
    let lines = describeStar(facts, { nonGaia: entry, incomplete: incompleteOf(entry) }); box.textContent = ''; box.style.display = showBox ? 'block' : 'none';
    const paint = () => { box.replaceChildren(...lines.map((t, i) => Object.assign(document.createElement('div'), { textContent: t, style: i === 0 ? 'font-weight:600' : '' }))); };
    paint();
    const asked = !entry && sourceIdOf ? sourceIdOf(k) : null; onChoice?.({ k, facts, nonGaia: entry, sourceId: asked });
    const sourceId = await asked;
    if (mine !== token) return null; // another choice came meanwhile
    if (sourceId) { lines = describeStar(facts, { sourceId }); paint(); }
    let streakPx = null; const { vp } = frame(); const at = projectPoint(vp, ...facts.position, width, height);
    if (facts.streak) { const a = projectPoint(vp, ...facts.streak.near, width, height); const c = projectPoint(vp, ...facts.streak.far, width, height); if (a && c) streakPx = Math.hypot(c.x - a.x, c.y - a.y); }
    state.selection = { k, block: b, nonGaia: entry?.key ?? null, sourceId, known: facts.known, distPc: facts.distPc, relErr: facts.relErr, streak: facts.streak, streakPx, screen: at ? { x: at.x, y: at.y } : null, lines };
    return state.selection;
  }
  const pickAt = (x, y) => { const hit = pickStar({ ...frame(), x, y }); return choose(hit && lit(hit.k) ? hit.k : null); };
  // COS-V2-23: the star a press means (aim.js), for the app: { k, x, y, mag } or null; finger: a target of 44 px.
  const aim = createAim({ stars, frame }); const starAt = (x, y, { finger = false, named } = {}) => { const s = aim.at(x, y, { rule: finger ? AIM.finger : AIM.mouse, named }); return s && lit(s.k) ? s : null; }; const fingerAt = (x, y, { named } = {}) => aim.finger(x, y, { named, lit });
  if (listen) canvas.addEventListener('click', (ev) => { pickAt(ev.clientX, ev.clientY); });
  async function select(arg) {
    if (arg === null) return choose(null);
    if (arg === 'auto') { const best = longestStreak(frame()); return best ? choose(best.k) : null; }
    if (typeof arg?.k === 'number') return choose(arg.k);
    return pickAt(arg.x, arg.y);
  }
  /**
   * For the runner (level format): turns the camera from where it is towards star k (field fovDeg), loads what that view draws
   * and draws it; the choice is kept. To look at one star closely (the ring of a star whose uncertainty is unknown).
   */
  async function lookAt(k, fovDeg = 3) {
    if (!show) throw new Error('lookAt needs the level format');
    const p = [stars.position[k * 3], stars.position[k * 3 + 1], stars.position[k * 3 + 2]]; const d = p.map((v, i) => v - view.position[i]);
    view = { position: view.position, forward: unit(d), fovDeg }; await show(view);
    if (state.selection?.k !== undefined) await choose(state.selection.k); else r.render();
    drawRings();
    const at = projectPoint(r.viewProjection(), ...p, width, height); return at ? { x: at.x, y: at.y } : null;
  }
  /** For the runner: star k of a star not from Gaia (its key), when it is drawn now; null otherwise (not loaded or not in view). */
  function keyOf(key) {
    const e = (nonGaia ?? []).find((x) => x.key === key); if (!e) return null;
    const k = stars.blocks[e.block].first + e.index;
    return r.drawnBlocks().some((p) => k >= p.first && k < p.first + p.count && (!p.cut || r.inTiersOn(k))) ? k : null;
  }
  /** For the runner: a point of the screen with no clickable star (PICK_MAX_MAG) within PICK_RADIUS_PX (a click there clears), or null. */
  function emptySpot() {
    const { ranges, vp } = frame(); const cell = PICK_RADIUS_PX; const cw = Math.ceil(width / cell); const ch = Math.ceil(height / cell);
    const used = new Uint8Array(cw * ch);
    for (const part of ranges) for (let k = part.first; k < part.first + part.count; k += 1) {
      if (apparentMag(stars, k, view.position) > PICK_MAX_MAG && missingOf(stars, k).length === 0) continue; // ring stars answer clicks too
      const p = projectPoint(vp, stars.position[k * 3], stars.position[k * 3 + 1], stars.position[k * 3 + 2], width, height);
      if (p && p.x >= 0 && p.x < width && p.y >= 0 && p.y < height) used[Math.floor(p.y / cell) * cw + Math.floor(p.x / cell)] = 1;
    }
    for (let y = 2; y < ch - 2; y += 1) for (let x = 2; x < cw - 2; x += 1) {
      let free = true; for (let dy = -1; dy <= 1 && free; dy += 1) for (let dx = -1; dx <= 1; dx += 1) if (used[(y + dy) * cw + x + dx]) { free = false; break; }
      if (free) return { x: Math.round((x + 0.5) * cell), y: Math.round((y + 0.5) * cell) };
    }
    return null;
  }
  return {
    /** COS-V2-13: the entry of a star not from Gaia, or null; the record of what its values lack. */
    nonGaiaAt: (k) => { const b = blockOf(k); return byPlace.get(`${b}:${k - stars.blocks[b].first}`) ?? null; }, incompleteOf, blockOf,
    choose, select, pickAt, aim, starAt, fingerAt, lookAt, keyOf, emptySpot, drawRings, box, layer,
    /** For the captures: the brightest drawn star with a large known uncertainty and a clear colour (select.js brightestDiffuse). */
    findDiffuse: (opts = {}) => brightestDiffuse({ ...frame(), ...opts }),
    /** COS-V2-08b, for the captures: the brightest drawn star whose dust matches (select.js brightestWithDust: minAg, flag). */
    findDust: (opts = {}) => brightestWithDust({ ...frame(), ...opts }),
    /** COS-V2-10: the camera moved (the app): picking and the rings from the new place. */
    setView(v) { view = v; aim.stale(); },
    /** COS-V2-11: a new size of the screen (CSS px): the layer of the rings follows. */
    resize(w, h) { width = w; height = h; aim.stale(); layer.width = Math.round(w * ratio); layer.height = Math.round(h * ratio); layer.style.width = `${w}px`; layer.style.height = `${h}px`; drawRings(); },
    get view() { return view; }, /** COS-V2-22: where the rings of the stars were drawn last. */ get marks() { return marked; },
  };
}
