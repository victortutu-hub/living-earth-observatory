// COS-V2-26: the first page on low screens and on those nearly square: the gates, the names under them, the button of Living Cosmos. The overlap test in a browser: tools/cosmos-v2/run-front.mjs.
import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APART, CLOSE, placeButton } from '../src/cosmos-v2/entry/place-button.js';
import { RING_EDGE, SIDE_BY_SIDE, getPortalSlotGeometry, positionPortalLabels } from '../src/gateway/portal-layout.js';
import { fragmentSource } from '../src/gateway/shaders/portal-shaders.js';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const SIZES = [[1920, 1080], [1536, 864], [1366, 768], [1280, 720], [1200, 915], [1024, 768], [1000, 950], [820, 1180], [390, 844], [360, 640]];

describe('COS-V2-26 the two gates', () => {
  it('stand side by side or one under the other, never between the two', () => {
    for (let a = 0.4; a < 2.4; a += 0.01) { const [p, q] = getPortalSlotGeometry(1000 * a, 1000, 2); const beside = a >= SIDE_BY_SIDE; expect(p.y === q.y, `aspect ${a}`).toBe(beside); expect(p.x === q.x, `aspect ${a}`).toBe(!beside); }
  });
  it.each(SIZES)('%i x %i: the rings are on the screen and apart', (w, h) => {
    const [p, q] = getPortalSlotGeometry(w, h, 2); const r = p.outerR * RING_EDGE; expect(p.x - r).toBeGreaterThanOrEqual(0); expect(q.x + r).toBeLessThanOrEqual(w); expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(2 * r);
  });
  it('are as large as before on a low wide screen', () => { expect(getPortalSlotGeometry(1366, 768, 2)[0].outerR).toBeCloseTo(0.345 * 1.34 * 384, 6); });
  it('the shader draws them where the page thinks they are: the same number', () => { expect(fragmentSource).toContain(`float layout = step(${SIDE_BY_SIDE}, aspect);`); expect(fragmentSource).not.toContain('smoothstep(1.15, 1.55, aspect)'); });
});

describe('COS-V2-26 the names under them', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const under = (w, h) => { vi.stubGlobal('window', { innerWidth: w, innerHeight: h }); const geometry = getPortalSlotGeometry(w, h, 2); const label = { style: {} }; positionPortalLabels({ labels: new Map([['slot-0', label]]), mobile: w <= 620, geometry }); return parseFloat(label.style.top) - geometry[0].y - geometry[0].outerR; };
  it('stay where they were from 1000 px of height on, and come nearer to the ring on a low screen, never over it', () => {
    expect(under(1920, 1080)).toBeCloseTo(16, 6); const low = under(1366, 768); const r = getPortalSlotGeometry(1366, 768, 2)[0].outerR; expect(low).toBeLessThan(0); expect(low).toBeGreaterThan(-(1 - RING_EDGE) * r);
  });
});

describe('COS-V2-26 the button', () => {
  const size = { w: 208, h: 61 }; const gates = [{ left: 297, right: 652, top: 193, bottom: 548 }, { left: 714, right: 1069, top: 193, bottom: 548 }]; const at = (foot, s = size) => placeButton({ width: 1366, height: 768, size: s, labels: [{ left: 285, right: 666, top: 535, bottom: 620 }], gates, foot });
  it('stands in the middle of the free height, in its full form where it has APART px above and below', () => { const p = at(718); expect(p).toMatchObject({ tight: false, side: false }); expect(p.y).toBe(669); expect(p.y - size.h / 2 - 620).toBeGreaterThanOrEqual(APART); });
  it('asks for its low form where it has less, and goes elsewhere under CLOSE', () => { expect(at(620 + size.h + 2 * APART - 2).tight).toBe(true); const p = at(620 + size.h + 2 * CLOSE - 2); expect(p.side).toBe(true); });
  it('on a wide window with the gates one under the other it keeps clear of the index and of the tabs at the edges', () => {
    const p = placeButton({ width: 1000, height: 950, size, labels: [{ left: 380, right: 620, top: 440, bottom: 500 }, { left: 380, right: 620, top: 790, bottom: 850 }], gates: [{ left: 347, right: 653, top: 122, bottom: 428 }, { left: 347, right: 653, top: 474, bottom: 780 }], foot: 880, beside: { w: 85, h: 68 } }); expect(p.beside).toBe(true); expect(Math.min(p.x, 1000 - p.x) - 42.5).toBeGreaterThanOrEqual(124);
  });
});

describe('COS-V2-26 the line "Click or tap"', () => {
  it('is gone from the page, its style and its code', () => { for (const f of ['index.html', 'src/gateway/gateway-dom.js', 'src/cosmos-v2/entry/portal-entry.js', 'src/cosmos-v2/entry/entry.css']) expect(read(f), f).not.toContain('gatewayEnterHint'); expect(read('styles/main.css')).not.toMatch(/\.enter[{:]/); });
  it('what it said is still said to a screen reader', () => { expect(read('src/gateway/gateway-dom.js')).toContain("setAttribute('aria-label', `Enter the"); });
});
