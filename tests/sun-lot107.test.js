// LOT 107: Living Sun. (1) The frame of the view follows what is drawn, not the C2 switch: ticking "Extended corona" without a
// C2 image changes nothing; with a C2 image at Fit the view goes, animated, to a moderate frame (disc >= 40 % of the short
// side of the free area, ~3 R☉), a zoom chosen by hand is kept, and the whole C2 field stays reachable by zooming out.
// (2) The direction labels stay on their directions but inside the free area (below the title card, left of / above the
// panel, above the footer), with a chevron when clamped. (3) At Fit, disc and labels clear the card, panel and footer on
// 1920x1080, 1366x768 and 390x844 (the rects measured in Edge, tmp/lot107/before). (4) DEPLOY §0b: 7 files in assets/.
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HV_NOMINAL_RADIUS_ARCSEC, coronaFitZoom, coronaModerateZoom, discLayout, viewTransform } from '../src/sun/sun-imagery-geometry.js';
import { SUN_ZOOM_STEP, SUN_ZOOM_TWEEN_MS } from '../src/sun/sun-app.js';

const text = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const app = text('src/sun/sun-app.js');

// The page rects measured in Edge (LOT 107 baseline, getBoundingClientRect): header row, panel, footer.
const rect = ([left, top, right, bottom]) => ({ left, top, right, bottom, width: right - left, height: bottom - top });
const VIEWPORTS = {
  desk: { width: 1920, height: 1080, header: rect([26, 22, 1894, 189]), brand: rect([26, 22, 624, 189]), panel: rect([1494, 70, 1894, 1010]), footer: rect([0, 1047, 1920, 1080]) },
  laptop: { width: 1366, height: 768, header: rect([26, 22, 1340, 189]), brand: rect([26, 22, 624, 189]), panel: rect([940, 70, 1340, 698]), footer: rect([0, 719, 1366, 768]) },
  mobile: { width: 390, height: 844, header: rect([16, 14, 374, 130]), brand: rect([16, 14, 272, 130]), panel: rect([0, 421, 390, 759]), footer: rect([0, 760, 390, 844]) },
};
const optionsOf = (v) => ({ panelRect: v.panel, headerRect: v.header, footerRect: v.footer });
const layoutOf = (v) => discLayout(v.width, v.height, optionsOf(v));
const shortSide = (l) => Math.min(l.area.w, l.area.y + l.area.h - l.top);

// ---- (1) The view block of sun-app.js, run as it is in the page (the closure's state given here).
const block = app.slice(app.indexOf('  const stageLayout = () =>'), app.indexOf('  const anchorPoint = () =>'));
function page(v = VIEWPORTS.desk, { reduced = false } = {}) {
  const win = {
    devicePixelRatio: 1, matchMedia: () => ({ matches: reduced }), performance: { now: () => Date.now() },
    requestAnimationFrame: (cb) => setTimeout(() => cb(Date.now()), 16), cancelAnimationFrame: (id) => clearTimeout(id),
  };
  const canvas = { clientWidth: v.width, clientHeight: v.height };
  const stage = { image: false }; // a C2 image is there to draw (the switch decides whether it is drawn)
  const make = new Function('discLayout', 'coronaFitZoom', 'coronaModerateZoom', 'viewTransform', 'HV_NOMINAL_RADIUS_ARCSEC', 'SUN_ZOOM_TWEEN_MS', 'window', 'canvas', 'layoutOptions', 'stage', `
    const CORONA_PAN_LIMIT_ARCSEC = 6100, PAN_LIMIT_ARCSEC = 1400;
    let coronaOn = false, rotateP = false, disposed = false, atFit = true, coronaDrawn = false, zoomTween = null, lastTransform = null;
    const view = { zoom: 1, centre: { x: 0, y: 0 } };
    const pForImage = () => 0;
    const endFade = () => {};
    let renders = 0;
    // as render() of the page: the Fit follows the stage before drawing; after drawing, whether a C2 image was on it
    const render = () => {
      renders += 1;
      followFit();
      const layout = discLayout(canvas.clientWidth, canvas.clientHeight, layoutOptions());
      lastTransform = viewTransform({ anchor: { x: layout.cx, y: layout.cy }, fitRadiusPx: layout.radius, zoom: view.zoom, centre: view.centre, pAngleDeg: 0 });
      coronaChanged(coronaOn && stage.image);
    };
    ${block}
    return {
      view, render, zoomAt, fitView, minZoom, fitZoom,
      toggle(on) { coronaOn = on; render(); }, // the switch handler: no change of view of its own (checked below)
      state: () => ({ atFit, coronaDrawn, tween: Boolean(zoomTween), renders }),
      dispose() { disposed = true; stopZoomTween(); },
    };
  `);
  const p = make(discLayout, coronaFitZoom, coronaModerateZoom, viewTransform, HV_NOMINAL_RADIUS_ARCSEC, SUN_ZOOM_TWEEN_MS, win, canvas, () => optionsOf(v), stage);
  p.render();
  const layout = layoutOf(v);
  return { ...p, stage, layout, discR: () => layout.radius * p.view.zoom, anchor: [layout.cx, layout.cy] };
}

describe('LOT 107 (1): the C2 switch, the frame of the view and its animation', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('the cause is gone: the switch handler no longer fits the view to the corona; minZoom/fitZoom follow a drawn C2 image', () => {
    const handler = app.slice(app.indexOf("coronaToggle.addEventListener('change'"), app.indexOf("coronaGo.addEventListener('click'"));
    expect(handler).not.toMatch(/fitView|view\.zoom|coronaFitZoom/);
    const go = app.slice(app.indexOf("coronaGo.addEventListener('click'"), app.indexOf("regionToggle.addEventListener('change'"));
    expect(go).not.toMatch(/fitView|view\.zoom/); // "Show the time of the latest C2 image": the same rules (scene time only)
    expect(app).toContain('const minZoom = () => (coronaDrawn ? coronaFitZoom(stageLayout()) : 1);');
    expect(app).toContain('const fitZoom = () => (coronaDrawn ? coronaModerateZoom(stageLayout()) : 1);');
    expect(app).not.toContain('coronaFitView');
    // render() and renderLapse() report what they drew; a loading stage ("hold") waits
    expect(app).toContain("if (kind !== 'hold') coronaChanged(Boolean(canvas.dataset.corona));");
    expect(app).toContain('coronaChanged(Boolean(frame.corona));');
  });

  it('ticking C2 without a C2 image does not change the scale (and unticking does not either)', async () => {
    for (const v of Object.values(VIEWPORTS)) {
      const p = page(v);
      const before = { zoom: p.view.zoom, r: p.discR() };
      p.toggle(true);
      await vi.advanceTimersByTimeAsync(1000);
      expect(p.view.zoom).toBe(before.zoom);
      expect(p.discR()).toBe(before.r);
      expect(p.state()).toMatchObject({ atFit: true, coronaDrawn: false, tween: false });
      expect(p.minZoom()).toBe(1); // no zooming out to an empty field either
      p.toggle(false);
      await vi.advanceTimersByTimeAsync(1000);
      expect(p.view.zoom).toBe(1);
    }
  });

  it('with a C2 image at Fit: an animated change to the moderate frame, the disc at least 40 % of the short side', async () => {
    for (const v of Object.values(VIEWPORTS)) {
      const p = page(v);
      p.toggle(true);
      p.stage.image = true; // the C2 tiles arrive: the next frame has them
      p.render();
      expect(p.state().tween).toBe(true);
      expect(p.view.zoom).toBe(1); // not a jump
      await vi.advanceTimersByTimeAsync(SUN_ZOOM_TWEEN_MS / 2);
      const middle = p.view.zoom;
      const target = coronaModerateZoom(p.layout);
      expect(middle).toBeLessThan(1);
      expect(middle).toBeGreaterThan(target);
      await vi.advanceTimersByTimeAsync(SUN_ZOOM_TWEEN_MS);
      expect(p.state()).toMatchObject({ atFit: true, coronaDrawn: true, tween: false });
      expect(p.view.zoom).toBeCloseTo(target, 12);
      expect(p.view.centre).toEqual({ x: 0, y: 0 });
      expect(2 * p.discR()).toBeGreaterThanOrEqual(0.4 * shortSide(p.layout) - 1e-9);
      // the Fit button gives the same frame; zooming out still reaches the whole C2 field (LOT 98)
      p.zoomAt(1 / 100, ...p.anchor, true);
      await vi.advanceTimersByTimeAsync(SUN_ZOOM_TWEEN_MS + 50);
      expect(p.view.zoom).toBeCloseTo(coronaFitZoom(p.layout), 12);
      expect(p.view.zoom).toBeLessThan(target);
      p.fitView();
      await vi.advanceTimersByTimeAsync(SUN_ZOOM_TWEEN_MS + 50);
      expect(p.view.zoom).toBeCloseTo(target, 12);
      // C2 off: back to the disc fit, animated as well
      p.toggle(false);
      expect(p.view.zoom).toBeLessThan(1);
      await vi.advanceTimersByTimeAsync(SUN_ZOOM_TWEEN_MS + 50);
      expect(p.view.zoom).toBe(1);
      p.dispose();
    }
  });

  it('with a zoom chosen by hand, the C2 image arriving keeps the scale', async () => {
    const p = page();
    p.zoomAt(SUN_ZOOM_STEP, ...p.anchor, true);
    await vi.advanceTimersByTimeAsync(SUN_ZOOM_TWEEN_MS + 50);
    expect(p.view.zoom).toBeCloseTo(SUN_ZOOM_STEP, 12);
    p.toggle(true);
    p.stage.image = true;
    p.render();
    await vi.advanceTimersByTimeAsync(1000);
    expect(p.view.zoom).toBeCloseTo(SUN_ZOOM_STEP, 12);
    expect(p.state()).toMatchObject({ atFit: false, coronaDrawn: true, tween: false });
    // the same with a zoom out by hand (between the moderate frame and the whole field)
    p.fitView();
    await vi.advanceTimersByTimeAsync(SUN_ZOOM_TWEEN_MS + 50);
    p.zoomAt(1 / SUN_ZOOM_STEP, ...p.anchor, true);
    await vi.advanceTimersByTimeAsync(SUN_ZOOM_TWEEN_MS + 50);
    const chosen = p.view.zoom;
    p.render();
    await vi.advanceTimersByTimeAsync(1000);
    expect(p.view.zoom).toBe(chosen);
    p.dispose();
  });

  it('+ and - use the same curve; consecutive clicks add up; the wheel is direct; reduced motion is at once; dispose ends it', async () => {
    const p = page();
    p.zoomAt(SUN_ZOOM_STEP, ...p.anchor, true);
    p.zoomAt(SUN_ZOOM_STEP, ...p.anchor, true); // a second click before the first ends goes on from its target
    await vi.advanceTimersByTimeAsync(SUN_ZOOM_TWEEN_MS + 50);
    expect(p.view.zoom).toBeCloseTo(SUN_ZOOM_STEP ** 2, 12);
    p.zoomAt(1.1, ...p.anchor);
    expect(p.view.zoom).toBeCloseTo(SUN_ZOOM_STEP ** 2 * 1.1, 12);
    p.zoomAt(SUN_ZOOM_STEP, ...p.anchor, true);
    p.dispose();
    const stopped = p.view.zoom;
    await vi.advanceTimersByTimeAsync(1000);
    expect(p.view.zoom).toBe(stopped);
    expect(vi.getTimerCount()).toBe(0); // no frame left asked for
    const quick = page(VIEWPORTS.desk, { reduced: true });
    quick.zoomAt(SUN_ZOOM_STEP, ...quick.anchor, true);
    expect(quick.view.zoom).toBeCloseTo(SUN_ZOOM_STEP, 12);
  });

  it('coronaModerateZoom: a disc of 40 % of the short side; >= 3 R☉ along the long side, the C2 occulter in view on the short one', () => {
    const square = { cx: 500, cy: 500, radius: 400, area: { x: 0, y: 0, w: 1000, h: 1000 }, top: 0 };
    expect(coronaModerateZoom(square) * 400).toBeCloseTo(200, 9);
    expect(coronaModerateZoom({ ...square, radius: 150 })).toBe(1); // never closer than the disc fit
    for (const [name, v] of Object.entries(VIEWPORTS)) {
      const l = layoutOf(v);
      const z = coronaModerateZoom(l);
      const r = l.radius * z;
      expect(z, name).toBeLessThan(1);
      expect(z, name).toBeGreaterThan(coronaFitZoom(l)); // the whole field is still wider
      expect(2 * r, name).toBeCloseTo(0.4 * shortSide(l), 9);
      const sides = { left: l.cx - l.area.x, right: l.area.x + l.area.w - l.cx, up: l.cy - l.top, down: l.area.y + l.area.h - l.cy };
      const long = l.area.w >= l.area.y + l.area.h - l.top ? Math.min(sides.left, sides.right) : Math.min(sides.up, sides.down);
      const short = l.area.w >= l.area.y + l.area.h - l.top ? Math.min(sides.up, sides.down) : Math.min(sides.left, sides.right);
      expect(long / r, `${name} long side, solar radii`).toBeGreaterThanOrEqual(3);
      expect(short / r, `${name} short side, solar radii`).toBeGreaterThan(2.3); // the occulter (HV_ROCC_INNER 2.3) stays in view
      expect(short / r, `${name} short side, solar radii`).toBeLessThanOrEqual(2.5 + 1e-9); // the geometric limit of a 40 % disc
    }
  });
});

// ---- (2) and (3): the labels and the free area.
function fakeCanvas(width, height) {
  const calls = [];
  const ctx = {
    calls, lineWidth: 1, strokeStyle: '', fillStyle: '', font: '', textAlign: '', textBaseline: '', imageSmoothingEnabled: true, imageSmoothingQuality: '',
    setTransform: () => {}, clearRect: () => {}, save: () => {}, restore: () => {}, drawImage: () => {}, setLineDash: () => {},
    createLinearGradient: () => ({ addColorStop: () => {} }), fillRect: () => {}, beginPath: () => calls.push(['path']), moveTo: () => {}, lineTo: () => {}, stroke: () => {},
    arc: () => {}, measureText: (t) => ({ width: t.length * 6.5 }), fillText: (t, x, y) => calls.push(['text', t, x, y]),
  };
  return { clientWidth: width, clientHeight: height, width: 0, height: 0, dataset: {}, getContext: () => ctx, ctx };
}
const IMAGE = { id: 'aia', scale: 0.6, refPixelX: 2048, refPixelY: 2048, width: 4096, height: 4096 };
const FRAME = { ok: true, centre: { x: 0, y: 0 }, radius: HV_NOMINAL_RADIUS_ARCSEC, grid: { pAngleDeg: 0, b0Deg: 0, l0Deg: 0 } };
const inside = (box, r) => box.x0 >= r.x0 - 1e-6 && box.x1 <= r.x1 + 1e-6 && box.y0 >= r.y0 - 1e-6 && box.y1 <= r.y1 + 1e-6;
const meets = (box, r) => box.x0 < r.right && box.x1 > r.left && box.y0 < r.bottom && box.y1 > r.top;

describe('LOT 107 (2)(3): direction labels inside the free area; Fit clear of card, panel and footer', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const draw = async (v, zoom, { centre = { x: 0, y: 0 }, pAngleDeg = -14.2, rotateP = true } = {}) => {
    vi.stubGlobal('window', { devicePixelRatio: 1 });
    const { drawImagery, freeArea } = await import('../src/sun/sun-imagery-draw.js');
    const canvas = fakeCanvas(v.width, v.height);
    const labelBoxes = [];
    drawImagery(canvas, { view: { zoom, centre }, layoutOptions: optionsOf(v), frame: FRAME, tiles: new Map(), image: IMAGE, showGrid: true, pAngleDeg, rotateP, labelBoxes });
    return { canvas, labels: JSON.parse(canvas.dataset.labels), labelBoxes, free: freeArea(layoutOf(v), v.width, v.height), disc: ['discCx', 'discCy', 'discR'].map((k) => Number(canvas.dataset[k])) };
  };

  for (const [name, v] of Object.entries(VIEWPORTS)) {
    it(`${name} ${v.width}x${v.height}: at 1x, 2x, 4x (and panned) the four labels are inside the visible area, off card, panel, footer`, async () => {
      for (const zoom of [1, 1.204, 2, 4]) {
        for (const options of [{}, { rotateP: false, pAngleDeg: 21 }, { centre: { x: 300, y: -250 } }]) {
          const { labels, free, disc } = await draw(v, zoom, options);
          const tag = `${name} ${zoom}x ${JSON.stringify(options)}`;
          expect(labels.map((l) => l.text).sort(), tag).toEqual(['Celestial N', 'E', 'Solar N', 'W']);
          for (const box of labels) {
            expect(inside(box, free), `${tag} ${box.text}`).toBe(true);
            expect(box.x0 >= 0 && box.y0 >= 0 && box.x1 <= v.width && box.y1 <= v.height, `${tag} ${box.text} on the canvas`).toBe(true);
            for (const obstacle of [v.brand, v.panel, v.footer]) expect(meets(box, obstacle), `${tag} ${box.text} under a card`).toBe(false);
          }
          const solar = labels.find((x) => x.text === 'Solar N'); const celestial = labels.find((x) => x.text === 'Celestial N');
          if (solar.x0 < celestial.x1 && solar.x1 > celestial.x0) expect(celestial.y1, `${tag} stacked: Celestial N above Solar N, as at Fit`).toBeLessThanOrEqual(solar.y0 + 1e-6);
          for (let i = 0; i < labels.length; i += 1) for (let j = i + 1; j < labels.length; j += 1) {
            const a = labels[i]; const b = labels[j];
            expect(a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0, `${tag} ${a.text} / ${b.text} overlap`).toBe(false);
          }
        }
      }
    });
  }

  it('each label stays on its own direction from the disc centre; clamped ones (north limb off screen) carry a chevron', async () => {
    const v = VIEWPORTS.desk;
    const { labels, disc: [cx, cy], canvas } = await draw(v, 4, { pAngleDeg: -14.2, rotateP: false });
    const p = -14.2 * Math.PI / 180;
    const wanted = { 'Solar N': [0, -1], 'Celestial N': [Math.sin(p), -Math.cos(p)] }; // screen y down
    for (const [name, [ux, uy]] of Object.entries(wanted)) {
      const box = labels.find((l) => l.text === name);
      const mx = (box.x0 + box.x1) / 2; const my = (box.y0 + box.y1) / 2;
      const d = Math.hypot(mx - cx, my - cy);
      expect((mx - cx) / d, name).toBeCloseTo(ux, 3); // the disc centre is given to 0.01 px
      expect((my - cy) / d, name).toBeCloseTo(uy, 3);
      expect(box.clamped, name).toBe(true); // the north limb (cy - 4R) is far above the screen
    }
    // the text sits left of the chevron (two strokes per clamped label, drawn as a path)
    expect(canvas.ctx.calls.filter((c) => c[0] === 'path').length).toBeGreaterThanOrEqual(labels.filter((l) => l.clamped).length);
    // at Fit nothing is clamped and the labels are where they were (radii of LOT 87/98)
    const fit = await draw(v, 1);
    expect(fit.labels.every((l) => !l.clamped)).toBe(true);
    const [fcx, fcy, R] = fit.disc;
    const solar = fit.labels.find((l) => l.text === 'Solar N');
    expect(Math.hypot((solar.x0 + solar.x1) / 2 - fcx, (solar.y0 + solar.y1) / 2 - fcy)).toBeCloseTo(1.12 * R, 2); // dataset values to 0.01 px
  });

  for (const [name, v] of Object.entries(VIEWPORTS)) {
    it(`${name}: at Fit the disc is inside the free area, off the title card, the panel and the footer`, async () => {
      const { disc: [cx, cy, R], labels } = await draw(v, 1);
      const discBox = { x0: cx - R, x1: cx + R, y0: cy - R, y1: cy + R };
      for (const obstacle of [v.brand, v.header, v.panel, v.footer]) expect(meets(discBox, obstacle), `${name} disc`).toBe(false);
      expect(labels.every((l) => !l.clamped), `${name} labels at their own places`).toBe(true);
    });
  }

  it('the C2 marks keep their places, inside the free area at the moderate C2 Fit; the AR labels are not touched', async () => {
    const draw2 = text('src/sun/sun-imagery-draw.js');
    expect(draw2).toContain("label('middle corona · not covered by SDO or C2', along(0, -1, (fieldRadii + occ) / 2), 'rgba(207, 233, 245, 0.9)');");
    expect(draw2).toContain("if (sky) direction('Celestial N', along(sky.north.x, sky.north.y, out(1.3, 34)), 'rgba(207, 233, 245, 0.9)');");
    expect(draw2).not.toMatch(/drawRegions|regionHits/);
    expect(app).toContain('obstacles: [...rects, ...labelBoxes]'); // the AR labels still avoid the other labels
    vi.stubGlobal('window', { devicePixelRatio: 1 });
    const { drawImagery, freeArea } = await import('../src/sun/sun-imagery-draw.js');
    const c2 = { ok: true, centre: { x: 0, y: 0 }, radius: HV_NOMINAL_RADIUS_ARCSEC, occulterRadii: 2.3, field: { minX: -6092.8, maxX: 6092.8, minY: -6092.8, maxY: 6092.8 } };
    for (const [name, v] of Object.entries(VIEWPORTS)) {
      const canvas = fakeCanvas(v.width, v.height);
      const labelBoxes = [];
      drawImagery(canvas, { view: { zoom: coronaModerateZoom(layoutOf(v)), centre: { x: 0, y: 0 } }, layoutOptions: optionsOf(v), frame: FRAME, tiles: new Map(), image: IMAGE, showGrid: false, pAngleDeg: -14.2, rotateP: true, labelBoxes, corona: { frame: c2, tiles: [] } });
      const said = canvas.ctx.calls.filter((c) => c[0] === 'text').map((c) => c[1]);
      expect(said, name).toEqual(expect.arrayContaining(['Solar N', 'Celestial N', 'E', 'W', 'middle corona · not covered by SDO or C2', 'C2 occulter · 2.3 R☉']));
      const free = freeArea(layoutOf(v), v.width, v.height);
      expect(labelBoxes.length, name).toBe(6);
      for (const box of labelBoxes) expect(inside(box, free), name).toBe(true);
    }
  });
});

describe('LOT 107 (4): DEPLOY §0b, the root of assets/ on the server', () => {
  const deploy = text('DEPLOY-cPanel-WinSCP.md');
  const section = deploy.slice(deploy.indexOf('- **Ce nu e în arhivă se copiază pe server'), deploy.indexOf('- **Hash-urile în staging'));
  const SEVEN = ['blue-marble-ng-4096x2048.jpg', 'eo_base_2020_clean_3600x1800.png', 'etopo2022-surface-m-2160x1080.ktx2', 'etopo2022-surface-m-2160x1080.r16f.bin',
    'mod44w-water-2160x1080.png', 'moon-ldem-elevation-1024x512.jpg', 'moon-lroc-color-1k-1024x512.jpg'];

  it('names the 7 files that are uploaded, each one in assets/, and says why the 8th (the .json) is not', () => {
    expect(section).toContain('Pe server, rădăcina `assets/` are 7\n  fișiere:');
    const listed = section.slice(0, section.indexOf('Notă (LOT 107)')).match(/`[^`/]+\.(jpg|png|ktx2|bin|json)`/g).map((s) => s.slice(1, -1));
    expect(listed).toEqual(SEVEN);
    for (const name of SEVEN) expect(fs.existsSync(new URL(`../assets/${name}`, import.meta.url)), name).toBe(true);
    expect(section).toContain('`etopo2022-surface-m-2160x1080.json`, care **nu se urcă**');
    expect(section).toContain('`tools/build-relief.mjs`');
    expect(deploy).not.toContain('toate cele 8 există');
  });

  it('the browser never asks for the .json: no page and no module names it (only tools/build-relief.mjs writes it)', () => {
    const files = ['index.html', 'earth-eonet-relief.html', 'living-himalaya.html', 'living-protein.html', 'living-sun.html', 'sw.js'];
    const walk = (dir) => fs.readdirSync(new URL(`../${dir}/`, import.meta.url), { withFileTypes: true })
      .flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : e.name.endsWith('.js') ? [`${dir}/${e.name}`] : []));
    for (const file of [...files, ...walk('src')]) expect(text(file), file).not.toContain('etopo2022-surface-m-2160x1080.json');
    expect(text('tools/build-relief.mjs')).toContain("'etopo2022-surface-m-2160x1080.json'");
    expect(text('src/earth/relief-linear.js')).toContain('.r16f.bin');
  });
});
