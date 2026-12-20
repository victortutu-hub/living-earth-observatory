// COS-03: the page side of the diagram: the axes, the names, the Sun, the text of the panel, the hand on it.
// The stars themselves are drawn by cosmos-scene.js (setDiagram); the numbers come from cosmos-hr.js.
import { HOME, REGIONS, axisTicks, clampFrame, panFrame, toScreen, zoomFrame } from './cosmos-hr.js';

const PEAK = Object.freeze({ at: 0.1, stars: 300000, max: 0.9 });

/** The light of one star: fewer stars in the frame (a smaller set, a closer look) are drawn brighter. STYLISATION. */
export function diagramPoint(shown, frame) {
  const closer = ((HOME.x[1] - HOME.x[0]) * (HOME.y[1] - HOME.y[0])) / ((frame.x[1] - frame.x[0]) * (frame.y[1] - frame.y[0]));
  return { peak: Math.min(PEAK.max, PEAK.at * Math.sqrt((PEAK.stars / Math.max(1, shown)) * Math.max(0.5, closer))), core: Math.min(1.6, 0.6 * Math.max(1, closer) ** 0.2) };
}

/** Where the diagram stands on the page (CSS px): between the menu and the panel; on a phone between the tabs and the panel. */
export function diagramRect(width, height) {
  if (width <= 760) return { left: 40, top: 158, width: width - 54, height: Math.max(120, height - 158 - 352) };
  const wide = width > 1100;
  return { left: 330, top: 132, width: Math.max(200, width - 330 - (wide ? 368 : 32)), height: Math.max(160, height - 132 - 76) };
}

export function createDiagramView({ doc, win, sun, formatCount }) {
  const $ = (id) => doc.getElementById(id);
  const make = (className, text = '') => { const el = doc.createElement('div'); el.className = className; el.textContent = text; return el; };
  let frame = { x: [...HOME.x], y: [...HOME.y] }; let rect = diagramRect(win.innerWidth, win.innerHeight); let counts = null; let drawn = null;

  const box = $('cosmosHrBox'); const marks = $('cosmosHrMarks');
  const names = REGIONS.map((r) => make(`cosmos-hr-name cosmos-hr-${r.key}`, r.text));
  const sunMark = make('cosmos-hr-sun'); const sunText = make('cosmos-hr-sun-text'); const sunName = make('cosmos-hr-sun-name', 'Sun'); const sunLine = make('cosmos-hr-sun-line');
  sunText.append(sunName, sunLine); sunMark.append(sunText);
  $('cosmosHrThings').replaceChildren(...names, sunMark);

  const put = (el, at) => {
    const on = at.x >= 0 && at.x <= rect.width && at.y >= 0 && at.y <= rect.height;
    el.style.visibility = on ? '' : 'hidden';
    el.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
  };
  const own = { left: 0, top: 0, get width() { return rect.width; }, get height() { return rect.height; } };

  return {
    get frame() { return frame; }, get rect() { return rect; }, get counts() { return counts; },
    get point() { return diagramPoint(counts?.shown ?? 0, frame); },
    setFrame(next) { frame = clampFrame(next); },
    home() { frame = { x: [...HOME.x], y: [...HOME.y] }; },
    resize() { rect = diagramRect(win.innerWidth, win.innerHeight); drawn = null; },
    pan(dx, dy) { frame = panFrame(frame, dx, dy, rect); },
    zoom(factor, px = rect.left + rect.width / 2, py = rect.top + rect.height / 2) { frame = zoomFrame(frame, factor, px, py, rect); },
    holds: (px, py) => px >= rect.left && px <= rect.left + rect.width && py >= rect.top && py <= rect.top + rect.height,
    /** The texts of the panel, from the numbers of the set that is loaded. */
    setCounts(next) {
      counts = next;
      const percent = `${Math.round(next.sunPercent)}%`;
      $('cosmosHrCount').textContent = formatCount(next.shown);
      $('cosmosHrPercent').textContent = percent;
      sunLine.textContent = `brighter than ${percent} of its neighbours`;
      const why = [
        next.noColour && `${formatCount(next.noColour)} have no measured BP−RP colour`,
        next.otherColour && `${formatCount(next.otherColour)} bright stars, nearly all from Hipparcos, have B−V, not BP−RP`,
        next.noMagnitude && `${formatCount(next.noMagnitude)} have no G magnitude`,
      ].filter(Boolean);
      $('cosmosHrMissing').textContent = `${formatCount(next.missing)} of ${formatCount(next.total)} stars are not on it: ${why.join('; ')}.`;
      $('cosmosHrOutside').textContent = next.outside ? `${formatCount(next.outside)} lie beyond the edges of the first frame: zoom out to see them.` : '';
      $('cosmosHrOutside').hidden = !next.outside;
    },
    /** The axes and the names for the frame; shown 0..1. */
    draw(shown) {
      box.style.opacity = shown.toFixed(3); box.style.visibility = shown > 0.01 ? 'visible' : 'hidden';
      if (shown <= 0.01) return;
      const key = JSON.stringify([frame, rect]); if (key === drawn) return; drawn = key;
      box.style.left = `${rect.left}px`; box.style.top = `${rect.top}px`; box.style.width = `${rect.width}px`; box.style.height = `${rect.height}px`;
      const xs = axisTicks(frame.x, Math.max(3, Math.round(rect.width / 90))); const ys = axisTicks(frame.y, Math.max(3, Math.round(rect.height / 60)));
      marks.replaceChildren(
        ...xs.map(({ value, text }) => { const el = make('cosmos-hr-x', text); el.style.left = `${toScreen(value, 0, frame, own).x.toFixed(1)}px`; return el; }),
        ...ys.map(({ value, text }) => { const el = make('cosmos-hr-y', text); el.style.top = `${toScreen(0, value, frame, own).y.toFixed(1)}px`; return el; }),
      );
      REGIONS.forEach((r, i) => put(names[i], toScreen(r.bpRp, r.absG, frame, own)));
      put(sunMark, toScreen(sun.bpRp, sun.absG, frame, own));
    },
  };
}
