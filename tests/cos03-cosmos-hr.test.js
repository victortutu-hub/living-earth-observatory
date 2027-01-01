// COS-03: the colour-brightness diagram of Living Cosmos and the flight between it and the 3D view.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { start } from './helpers/cosmos-page.js';
import { formatCount } from '../src/cosmos/cosmos-app.js';
import { createCosmosData } from '../src/cosmos/cosmos-data.js';
import { EXTENT, FLIGHT, HOME, MAX_ZOOM, REASON, REGIONS, axisTicks, countDiagram, createFlight, diagramReason, flightLook, flightProgress, flyingPlace, panFrame, toData, toScreen, zoomFrame } from '../src/cosmos/cosmos-hr.js';
import { diagramPoint, diagramRect } from '../src/cosmos/cosmos-hr-view.js';
import { STAR_VERTEX, createStarArrays, fillStarArrays } from '../src/cosmos/cosmos-scene.js';

const file = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url));
const meta = JSON.parse(file('assets/cosmos/cosmos-meta.json'));
const full = createCosmosData(meta, file('assets/cosmos/stars-100pc.bin'), JSON.parse(file('assets/cosmos/cosmos-names.json')));
const arrays = createStarArrays(full.starCount()); fillStarArrays(arrays, full, 0, arrays.count);
const counts = countDiagram(arrays, meta.sun.absG);
const html = file('living-cosmos-v1.html').toString();
const star = (name) => full.starAt(full.byName(name));

describe('COS-03: who is on the diagram', () => {
  it('Proxima stands at its measured BP-RP and its M_G', () => {
    const s = star('Proxima Centauri'); const i = full.byName('Proxima Centauri');
    expect(diagramReason(s)).toBe(REASON.shown);
    expect(arrays.bpRp[i]).toBeCloseTo(3.81, 5); expect(arrays.absG[i]).toBeCloseTo(9.022 - 5 * Math.log10(1.302043) + 5, 3);
    const r = { left: 100, top: 50, width: 700, height: 460 };
    expect(toScreen(s.bpRp, s.absG, HOME, r).x).toBeCloseTo(100 + ((3.81 + 1) / 7) * 700, 6); expect(toScreen(s.bpRp, s.absG, HOME, r).y).toBeCloseTo(50 + ((s.absG + 3) / 23) * 460, 6);
    expect(toScreen(1, 0, HOME, r).y).toBeLessThan(toScreen(1, 10, HOME, r).y); // the bright ones at the top
    expect(toScreen(0, 5, HOME, r).x).toBeLessThan(toScreen(3, 5, HOME, r).x); // the blue ones on the left
    expect(toData(300, 200, HOME, r)).toEqual({ bpRp: 1, absG: 4.5 });
  });

  it('Sirius, Vega and Alpha Centauri are missing because their colour is B-V, which is not converted', () => {
    for (const name of ['Sirius', 'Vega', 'Rigil Kentaurus', 'Toliman']) {
      expect(star(name).bpRp, name).toBeNull(); expect(star(name).colorSource, name).toBe('bV'); expect(diagramReason(star(name)), name).toBe(REASON.otherColour);
      expect(arrays.bpRp[full.byName(name)]).toBeGreaterThan(90); // the shader leaves it out
    }
    expect(diagramReason({ bpRp: null, colorSource: 'none', absG: 5 })).toBe(REASON.noColour); expect(diagramReason({ bpRp: 1, absG: null })).toBe(REASON.noMagnitude);
  });

  it('shown + missing = all, and the reasons add up', () => {
    expect(counts.shown + counts.missing).toBe(meta.counts.total);
    expect(counts.noColour + counts.otherColour + counts.noMagnitude).toBe(counts.missing);
    expect(counts.otherColour).toBe(meta.counts.colorSource.bV);
    expect(counts.shown).toBe(meta.counts.colorSource.bpRp + meta.counts.colorSource['outside-relation']);
  });

  it('the percentage of the Sun: the shown stars with a larger M_G', () => {
    const small = { count: 6, reason: [0, 0, 0, 0, 1, 2], bpRp: [1, 1, 1, 1, 99, 99], absG: [3, 4.665, 4.7, 12, 15, 15] };
    expect(countDiagram(small, 4.665)).toMatchObject({ total: 6, shown: 4, missing: 2, noColour: 1, otherColour: 1, fainter: 2, sunPercent: 50 });
    let n = 0; let all = 0; for (let i = 0; i < full.starCount(); i += 1) { const s = full.starAt(i); if (s.bpRp !== null && s.absG !== null) { all += 1; if (s.absG > 4.665) n += 1; } }
    expect(counts.sunPercent).toBeCloseTo((100 * n) / all, 10);
    expect(meta.sun).toMatchObject({ bpRp: 0.815, absG: 4.665 }); expect(html).toContain('BP−RP 0.815'); expect(html).toContain('4.665 (Casagrande et al. 2021)');
    expect(html).not.toMatch(/9[345](?:\.\d+)?%|295,937|8,239/); // never written by hand
  });

  it('most of the neighbours are red dwarfs, as the panel says', () => {
    let red = 0; for (let i = 0; i < arrays.count; i += 1) if (!arrays.reason[i] && arrays.bpRp[i] > 1.84 && arrays.absG[i] > 7.5 && arrays.absG[i] < 2.5 * arrays.bpRp[i] + 9) red += 1;
    expect(red / counts.shown).toBeGreaterThan(0.6);
  });

  it('the names of the regions stand on no star, on the desktop and on the phone', () => {
    const screens = [[diagramRect(1440, 900), { giants: 55, sequence: 231, white: 113 }], [diagramRect(390, 844), { giants: 37, sequence: 156, white: 76 }]]; // widths measured in the browser
    for (const [r, widths] of screens) for (const name of REGIONS) {
      const at = toScreen(name.bpRp, name.absG, HOME, r); let under = 0;
      for (let i = 0; i < arrays.count; i += 1) if (!arrays.reason[i]) { const p = toScreen(arrays.bpRp[i], arrays.absG[i], HOME, r); if (p.x >= at.x && p.x <= at.x + widths[name.key] && Math.abs(p.y - at.y) <= 7) under += 1; }
      expect(under, name.key).toBe(0);
    }
    expect(html).toContain('INTERPRETIVE');
  });
});

describe('COS-03: the frame', () => {
  const r = { left: 0, top: 0, width: 700, height: 460 };
  it('moves and zooms within limits, around the hand', () => {
    const near = zoomFrame(HOME, 0.5, 350, 115, r); const a = toData(350, 115, HOME, r); const b = toData(350, 115, near, r);
    expect(b.bpRp).toBeCloseTo(a.bpRp, 9); expect(b.absG).toBeCloseTo(a.absG, 9); expect(near.x[1] - near.x[0]).toBeCloseTo(3.5, 9);
    let f = HOME; for (let i = 0; i < 60; i += 1) f = zoomFrame(f, 0.7, 10, 400, r); expect(f.x[1] - f.x[0]).toBeCloseTo(7 / MAX_ZOOM, 6);
    for (let i = 0; i < 60; i += 1) f = zoomFrame(f, 1.4, 10, 400, r); expect(f).toEqual({ x: [...EXTENT.x], y: [...EXTENT.y] });
    f = HOME; for (let i = 0; i < 60; i += 1) f = panFrame(f, 200, -200, r); expect(f.x[0]).toBe(EXTENT.x[0]); expect(f.y[1]).toBe(EXTENT.y[1]); expect(f.x[1] - f.x[0]).toBeCloseTo(7, 9);
  });

  it('every shown star is inside the widest frame', () => {
    for (let i = 0; i < arrays.count; i += 1) if (!arrays.reason[i] && !(arrays.bpRp[i] > EXTENT.x[0] && arrays.bpRp[i] < EXTENT.x[1] && arrays.absG[i] > EXTENT.y[0] && arrays.absG[i] < EXTENT.y[1])) throw new Error(`star ${i} outside`);
  });

  it('the values of the axes are round and inside', () => {
    expect(axisTicks([-1, 6], 8).map((t) => t.text)).toEqual(['−1', '0', '1', '2', '3', '4', '5', '6']);
    expect(axisTicks([0.03, 1.1], 5).map((t) => t.text)).toEqual(['0.5', '1.0']);
    expect(axisTicks([-0.3, 0.2], 5).map((t) => t.text)).toEqual(['−0.3', '−0.2', '−0.1', '0.0', '0.1', '0.2']);
  });

  it('fewer stars, or a closer look, are drawn brighter', () => {
    expect(diagramPoint(5154, HOME).peak).toBeGreaterThan(diagramPoint(295937, HOME).peak);
    expect(diagramPoint(295937, zoomFrame(HOME, 0.2, 300, 300, r)).peak).toBeGreaterThan(diagramPoint(295937, HOME).peak);
  });
});

describe('COS-03: the flight', () => {
  it('starts on the 3D places and ends on the diagram, for every distance; the shader has the same constants', () => {
    const from = { x: -0.4, y: 0.7 }; const to = { x: 0.2, y: -0.1 };
    for (const d of [0, 1.3, 25, 100]) {
      expect(flyingPlace(from, to, 0, d)).toEqual(from); const end = flyingPlace(from, to, 1, d); expect(end.x).toBeCloseTo(to.x, 12); expect(end.y).toBeCloseTo(to.y, 12);
      let last = -1; for (let t = 0; t <= 1; t += 0.05) { const e = flightProgress(t, d); expect(e).toBeGreaterThanOrEqual(last); last = e; }
    }
    expect(flightProgress(0.5, 1)).toBeGreaterThan(flightProgress(0.5, 100));
    expect(STAR_VERTEX).toContain('if (uFlight > 0.0)'); expect(STAR_VERTEX).toContain(`FLIGHT_SPREAD = ${FLIGHT.spread};`); expect(STAR_VERTEX).toContain('t * t * t * (t * (6.0 * t - 15.0) + 10.0)');
    expect(flightLook(0)).toEqual({ space: 1, axes: 0 }); expect(flightLook(1)).toEqual({ space: 0, axes: 1 }); expect(flightLook(0.5)).toEqual({ space: 0, axes: 0 });
  });

  it('lasts ~3 s, can turn back on its way, and ends once', () => {
    const ends = []; const f = createFlight({ onEnd: (t) => ends.push(t) }); let now = 0;
    f.to(1); while (f.moving) { f.frame(now); now += 20; } expect(now).toBeGreaterThanOrEqual(3000); expect(now).toBeLessThan(3100); expect(ends).toEqual([1]);
    f.to(0); for (let i = 0; i < 20; i += 1) { f.frame(now); now += 20; } const half = f.t; expect(half).toBeGreaterThan(0.5); f.to(1); f.frame(now); expect(f.t).toBe(half); f.skip(); f.skip(); expect(ends).toEqual([1, 1]);
  });
});

describe('COS-03: in the page', () => {
  const ready = async (options) => { const s = await start({ seen: true, ...options }); s.p.tick(); await s.app.loaded; for (let i = 0; i < 80; i += 1) s.p.tick(); return s; };
  const run = (p, n = 75) => { for (let i = 0; i < n; i += 1) p.tick(); };

  it('the menu opens it, the panel brings back exactly the camera left behind', async () => {
    const { p, k, app } = await ready(); const canvas = p.$('cosmosStage');
    const at = (x) => ({ pointerId: 1, button: 0, clientX: x, clientY: 300 }); canvas.fire('pointerdown', at(500)); p.tick(16); canvas.fire('pointermove', at(560)); canvas.fire('pointerup', at(560)); // left with its inertia
    const view = structuredClone(app.control.view); const n = k.cameras.length;
    p.$('cosmosViewHr').fire('click');
    expect(p.body.classList.contains('is-diagram')).toBe(true); expect(p.$('cosmosSkip').hidden).toBe(false);
    run(p); const before = k.cameras[n];
    expect(app.flight.t).toBe(1); expect(p.$('cosmosSkip').hidden).toBe(true); expect(p.$('cosmosViewHr').getAttribute('aria-current')).toBe('true'); expect(p.$('cosmosView3d').getAttribute('aria-current')).toBeNull();
    expect(k.rings.at(-1).every((v) => v === 0)).toBe(true); expect(k.skies.at(-1)).toBe(0); expect(k.diagrams.at(-1).t).toBe(1);
    canvas.fire('wheel', { clientX: 700, clientY: 400, deltaY: -300, deltaMode: 0 }); p.tick(); canvas.fire('pointerdown', at(600)); canvas.fire('pointermove', at(640)); canvas.fire('pointerup', at(640)); p.tick();
    expect(app.diagram.frame).not.toEqual(HOME); expect(app.control.view).toEqual(view);
    p.$('cosmosHrBack').fire('click'); run(p);
    expect(app.flight.t).toBe(0); expect(app.control.view).toEqual(view); expect(k.cameras.at(-1)).toEqual(before); expect(k.diagrams.at(-1).t).toBe(0); expect(p.body.classList.contains('is-diagram')).toBe(false);
    app.destroy();
  });

  it('the panel has the real numbers, with the reasons', async () => {
    const { p, app } = await ready();
    expect(p.$('cosmosHrCount').textContent).toBe(formatCount(counts.shown)); expect(p.$('cosmosHrPercent').textContent).toBe(`${Math.round(counts.sunPercent)}%`);
    const why = p.$('cosmosHrMissing').textContent;
    for (const part of [`${formatCount(counts.missing)} of ${formatCount(counts.total)}`, `${formatCount(counts.noColour)} have no measured BP−RP colour`, `${counts.otherColour} bright stars, nearly all from Hipparcos, have B−V`]) expect(why).toContain(part);
    app.destroy();
  });

  it('Skip, Esc, the end and reduced motion give the same diagram; reduced motion has no frame in between', async () => {
    const last = [];
    for (const how of ['time', 'skip', 'esc', 'reduced']) {
      const { p, k, app } = await ready({ reduced: how === 'reduced' }); const n = k.diagrams.length;
      p.$('cosmosViewHr').fire('click'); if (how !== 'reduced') { p.tick(); p.tick(); p.tick(); expect(app.flight.moving).toBe(true); }
      if (how === 'skip') p.$('cosmosSkip').fire('click'); if (how === 'esc') p.key('Escape'); if (how === 'time') run(p); p.tick();
      expect(app.flight.t).toBe(1); expect(p.body.classList.contains('is-flying')).toBe(false); expect(p.$('cosmosSkip').hidden).toBe(true);
      if (how === 'reduced') expect(k.diagrams.slice(n).every((d) => d.t === 1)).toBe(true);
      last.push(k.diagrams.at(-1)); app.destroy();
    }
    for (const d of last) expect(d).toEqual(last[0]);
  });
});
