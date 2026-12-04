// LOT 71: routes, camps and labels of the everest-observed beat. Drawn in the page's own three.js scene (dev/ only; src/ is
// not changed): the scene and the camera are read once from the frame probe. Lines lie on the relief on screen; a factor
// about the camera brings them slightly nearer (same pixels), so that their width does not sink into the slope.
import * as THREE from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { HIMALAYA_REGION_CENTER } from '../../../src/config/himalaya-peaks.js';
import { getTerrainPatch } from '../../../src/config/himalaya-terrain-patches.js';
import { terrainOccludes } from '../../../src/himalaya/label-occlusion.js';
import { projectLonLat } from '../../../src/himalaya/projection.js';
import { isPortrait, labelOpacity, layoutLabels, orbitFor, orbitView, PORTRAIT_LABEL_VMIN, PORTRAIT_LABELS, SIDES } from './everest-path.js';
import { ATTRIBUTION, densify, labelList, ROUTE_STYLE, ROUTES_FILE, reliefKm } from './everest-routes.js';

const LIFT_KM = 0.006;
const NEARER = 0.996;

function dotTexture(doc) {
  const c = doc.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  g.beginPath(); g.arc(32, 32, 28, 0, 7); g.fillStyle = 'rgba(17,22,29,0.9)'; g.fill();
  g.beginPath(); g.arc(32, 32, 18, 0, 7); g.fillStyle = '#f6ecd6'; g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const BAND = 'padding:0.2vmin 0.65vmin;border-radius:0.4vmin;background:rgba(6,8,13,0.72);color:#f3f5f9;line-height:1.35;white-space:nowrap';

export async function createEverestOverlay({ grab, win = window, signal = null }) {
  const response = await fetch(new URL(ROUTES_FILE, import.meta.url), { signal }); // a local asset of the tour, not a feed
  if (!response.ok) throw new Error(`routes file: HTTP ${response.status}`);
  const asset = await response.json();
  const { scene, camera } = await grab(signal);
  const meta = getTerrainPatch('everest');
  const mesh = scene.getObjectByName('glo30-everest');
  if (!mesh) throw new Error('GLO-30 patch not in the scene');
  const positions = mesh.geometry.attributes.position.array;
  const onRelief = (lat, lon) => {
    const p = projectLonLat(lon, lat, HIMALAYA_REGION_CENTER);
    const y = reliefKm(positions, meta, lat, lon);
    return y === null ? null : [p.x, y + LIFT_KM, p.z];
  };

  const owned = [];
  const own = (x) => { owned.push(x); return x; };
  const group = new THREE.Group();
  group.name = 'tour-everest-routes';
  group.matrixAutoUpdate = false;
  group.visible = false;
  const lineMaterials = ['outline', 'core'].map((part) => {
    const s = ROUTE_STYLE[part];
    return { part, order: s.order, material: own(new LineMaterial({ color: s.color, linewidth: s.widthPx, opacity: s.opacity, transparent: true, depthWrite: false })) };
  });
  let vertices = 0;
  for (const route of asset.routes) {
    const xyz = densify(route.points).map(([lat, lon]) => onRelief(lat, lon)).filter(Boolean);
    vertices += xyz.length;
    for (const { part, order, material } of lineMaterials) {
      const geometry = own(new LineGeometry());
      geometry.setPositions(xyz.flat());
      const line = new Line2(geometry, material);
      line.renderOrder = order;
      line.frustumCulled = false;
      line.name = `tour-route-${route.id}-${part}`;
      group.add(line);
    }
  }
  // 9:16 (LOT 72): Summit, Camp IV · South Col, Camp III and Camp II only (no north camps, no route names), larger.
  const frame = { width: win.innerWidth, height: win.innerHeight };
  const portrait = isPortrait(frame);
  const labels = labelList(asset).filter((l) => !portrait || PORTRAIT_LABELS.includes(l.id)).map((l) => ({ ...l, point: onRelief(l.lat, l.lon) })).filter((l) => l.point);
  const dotPoints = labels.filter((l) => l.dot).map((l) => l.point);
  const dotGeometry = own(new THREE.BufferGeometry());
  dotGeometry.setAttribute('position', new THREE.Float32BufferAttribute(dotPoints.flat(), 3));
  const dots = new THREE.Points(dotGeometry, own(new THREE.PointsMaterial({ map: own(dotTexture(win.document)), size: ROUTE_STYLE.dotPx, sizeAttenuation: false, transparent: true, depthWrite: false })));
  dots.renderOrder = 4;
  dots.frustumCulled = false;
  group.add(dots);

  const doc = win.document;
  const layer = doc.createElement('div');
  layer.id = 'tourEverestLabels';
  layer.style.cssText = 'position:fixed;inset:0;z-index:40;pointer-events:none;overflow:hidden;opacity:0;font-family:Inter,system-ui,sans-serif';
  const elements = new Map();
  for (const l of labels) {
    const e = doc.createElement('span');
    e.textContent = l.text;
    e.style.cssText = `position:absolute;left:0;top:0;opacity:0;will-change:transform;${BAND};font-size:${portrait ? PORTRAIT_LABEL_VMIN : l.quiet ? 1.45 : 1.6}vmin;${l.quiet ? 'font-style:italic' : 'font-weight:500'}`;
    layer.append(e);
    elements.set(l.id, e);
  }
  const credit = doc.createElement('span');
  credit.textContent = ATTRIBUTION;
  // 9:16: above the bottom 22 % and off the right band the apps cover.
  credit.style.cssText = portrait ? `position:absolute;left:4vw;top:76.4vh;${BAND};font-size:1.5vmin` : `position:absolute;right:2.2vmin;bottom:2vmin;${BAND};font-size:1.5vmin`;
  layer.append(credit);
  const dispose = () => { scene.remove(group); for (const x of owned.splice(0)) x.dispose(); layer.remove(); };
  scene.add(group);
  doc.body.append(layer);

  const grid = { positions, meta, center: HIMALAYA_REGION_CENTER };
  let layout = [];
  try {
    const work = layoutLabels({
      labels: labels.map((l) => ({ id: l.id, point: l.point, w: elements.get(l.id).offsetWidth, h: elements.get(l.id).offsetHeight })),
      dots: dotPoints, frame, view: (x) => orbitView(x, orbitFor(frame)),
      occluded: (p, c) => terrainOccludes(grid, { x: p[0], y: p[1], z: p[2] }, { x: c[0], y: c[1], z: c[2] }),
    });
    let step = work.next();
    for (let at = win.performance.now(); !step.done; step = work.next()) {
      if (win.performance.now() - at < 5) continue;
      await new Promise((r) => { win.requestAnimationFrame(r); });
      if (signal?.aborted) throw signal.reason;
      at = win.performance.now();
    }
    layout = step.value.map((l) => ({ ...l, point: new THREE.Vector3(...labels.find((x) => x.id === l.id).point), el: elements.get(l.id), w: elements.get(l.id).offsetWidth, h: elements.get(l.id).offsetHeight, on: false }));
  } catch (error) { dispose(); throw error; }

  const part = new THREE.Matrix4();
  const v = new THREE.Vector3();
  let t = 0;
  return Object.freeze({
    layout: () => layout.map(({ id, side, intervals }) => ({ id, side, intervals })),
    info: () => ({ vertices, labels: labels.length, shown: group.visible }),
    show(on) { group.visible = on; layer.style.opacity = on ? '1' : '0'; },
    setTime(x) { t = x; },
    /** Before each render, with the camera of that frame. */
    beforeRender() {
      if (!group.visible) return;
      const c = camera.position;
      group.matrix.makeTranslation(c.x, c.y, c.z).multiply(part.makeScale(NEARER, NEARER, NEARER)).multiply(part.makeTranslation(-c.x, -c.y, -c.z));
      group.matrixWorldNeedsUpdate = true;
      const w = win.innerWidth; const h = win.innerHeight;
      for (const m of lineMaterials) m.material.resolution.set(w, h);
      for (const l of layout) {
        const o = labelOpacity(l.intervals, t);
        if (o <= 0) { if (l.on) { l.el.style.opacity = '0'; l.on = false; } continue; }
        v.copy(l.point).project(camera);
        const [ox, oy] = SIDES[l.side](l.w, l.h);
        l.el.style.transform = `translate3d(${(((v.x + 1) / 2) * w + ox).toFixed(2)}px,${(((1 - v.y) / 2) * h + oy).toFixed(2)}px,0)`;
        l.el.style.opacity = o.toFixed(2);
        l.on = true;
      }
    },
    dispose,
  });
}
