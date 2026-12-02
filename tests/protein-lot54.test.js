// LOT 54 — Living Protein on a phone: the top bar keeps its text readable over the molecule (bar-contrast), and no bar
// label is cut with an ellipsis (bar-labels-whole; inside the Atlas the scale label is "Molecular scale").
// Fixture values: the bar and the chips as measured in headless Chrome at 360×800 (tmp/lot54/cap-*.json, not versioned).
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BAR_MIN_CONTRAST, barTextContrast, checkProteinLayout, contrastRatio, gradientAt, parseCssColor, parseVerticalGradient,
} from '../src/protein/protein-layout-checks.js';

const text = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const css = text('styles/protein.css');
const html = text('living-protein.html');
const r = (left, top, width, height) => ({ left, top, width, height });

// Computed backgrounds of .protein-bar on a 360 px phone: before (LOT 48 gradient) and after LOT 54.
const BEFORE = 'linear-gradient(rgba(4, 5, 11, 0.94), rgba(4, 5, 11, 0.6) 70%, rgba(4, 5, 11, 0))';
const AFTER = 'linear-gradient(rgba(4, 5, 11, 0.96) 0%, rgba(4, 5, 11, 0.92) 86%, rgba(4, 5, 11, 0) 100%)';
const bar = r(0, 0, 360, 103);
const TEXT = parseCssColor('rgb(238, 242, 255)');
const CYAN = parseCssColor('rgb(103, 232, 249)');
const items = (chipBackground) => [
  { id: 'brand', top: 13, bottom: 26, color: CYAN, background: null },
  { id: 'title', top: 29, bottom: 49, color: TEXT, background: null },
  { id: 'p53', top: 57, bottom: 89, color: CYAN, background: parseCssColor(chipBackground) },
  { id: 'Hemoglobin α', top: 57, bottom: 89, color: TEXT, background: parseCssColor(chipBackground) },
];

describe('LOT 54 colour and gradient parsing', () => {
  it('parses computed rgb / rgba colours', () => {
    expect(parseCssColor('rgb(4, 5, 11)')).toEqual({ rgb: [4, 5, 11], a: 1 });
    expect(parseCssColor('rgba(10, 13, 24, 0.9)')).toEqual({ rgb: [10, 13, 24], a: 0.9 });
    expect(parseCssColor('rgb(4 5 11 / 50%)')).toEqual({ rgb: [4, 5, 11], a: 0.5 });
    expect(parseCssColor('transparent')).toBeNull();
  });

  it('reads the stops of a vertical gradient, filling missing positions as CSS does', () => {
    expect(parseVerticalGradient(BEFORE).map((s) => [s.a, s.at])).toEqual([[0.94, 0], [0.6, 0.7], [0, 1]]);
    expect(parseVerticalGradient(AFTER).map((s) => [s.a, s.at])).toEqual([[0.96, 0], [0.92, 0.86], [0, 1]]);
    expect(parseVerticalGradient('linear-gradient(rgb(0, 0, 0), rgb(0, 0, 0), rgb(0, 0, 0))').map((s) => s.at)).toEqual([0, 0.5, 1]);
    expect(parseVerticalGradient('linear-gradient(to right, rgb(0, 0, 0), rgb(9, 9, 9))')).toBeNull();
    expect(parseVerticalGradient('linear-gradient(rgb(0, 0, 0) 10px, rgb(9, 9, 9))')).toBeNull();
    expect(parseVerticalGradient('none')).toBeNull();
  });

  it('interpolates the gradient and computes WCAG contrast', () => {
    const stops = parseVerticalGradient(BEFORE);
    expect(gradientAt(stops, 0.35).a).toBeCloseTo(0.77, 10);
    expect(gradientAt(stops, 0.85).a).toBeCloseTo(0.3, 10);
    expect(contrastRatio([255, 255, 255], [0, 0, 0])).toBeCloseTo(21, 5);
    expect(contrastRatio([255, 255, 255], [255, 255, 255])).toBe(1);
  });
});

describe('LOT 54 bar-contrast (a white molecule behind the bar, the worst case)', () => {
  it('before: the chips sit where the bar has faded, over a white residue they drop to 1.3 (fails)', () => {
    const result = barTextContrast({ bar, stops: parseVerticalGradient(BEFORE), items: items('rgba(255, 255, 255, 0.03)') });
    expect(result.min).toBeLessThan(BAR_MIN_CONTRAST);
    expect(result.worst).toBe('p53');
    expect(result.min).toBeCloseTo(1.3, 1);
  });

  it('after: the near-opaque bar and the chip fill keep every text above 4.5', () => {
    const result = barTextContrast({ bar, stops: parseVerticalGradient(AFTER), items: items('rgba(10, 13, 24, 0.9)') });
    expect(BAR_MIN_CONTRAST).toBe(4.5);
    expect(result.min).toBeGreaterThanOrEqual(BAR_MIN_CONTRAST);
    expect(result.items.map((i) => i.id)).toEqual(['brand', 'title', 'p53', 'Hemoglobin α']);
  });

  it('the bar fix alone (chips without their own fill) is already enough; the chip fill adds margin', () => {
    const barOnly = barTextContrast({ bar, stops: parseVerticalGradient(AFTER), items: items('rgba(255, 255, 255, 0.03)') });
    const both = barTextContrast({ bar, stops: parseVerticalGradient(AFTER), items: items('rgba(10, 13, 24, 0.9)') });
    expect(barOnly.min).toBeGreaterThanOrEqual(BAR_MIN_CONTRAST);
    expect(both.min).toBeGreaterThan(barOnly.min);
  });

  it('in checkProteinLayout: applies on a phone, reported (not applied) on a desktop; no stops on a phone fails', () => {
    const base = { viewport: [360, 800], bar, cards: [] };
    const phoneBefore = checkProteinLayout({ ...base, barText: { applies: true, bar, stops: parseVerticalGradient(BEFORE), items: items('rgba(255, 255, 255, 0.03)') } });
    expect(phoneBefore.checks.find((c) => c.id === 'bar-contrast')).toMatchObject({ pass: false, value: { applies: true, worst: 'p53' } });
    const phoneAfter = checkProteinLayout({ ...base, barText: { applies: true, bar, stops: parseVerticalGradient(AFTER), items: items('rgba(10, 13, 24, 0.9)') } });
    expect(phoneAfter.checks.find((c) => c.id === 'bar-contrast').pass).toBe(true);
    const desktop = checkProteinLayout({ ...base, barText: { applies: false, bar, stops: parseVerticalGradient(BEFORE), items: items('rgba(255, 255, 255, 0.03)') } });
    expect(desktop.checks.find((c) => c.id === 'bar-contrast')).toMatchObject({ pass: true, value: { applies: false } });
    const unknown = checkProteinLayout({ ...base, barText: { applies: true, bar, stops: null, items: [] } });
    expect(unknown.checks.find((c) => c.id === 'bar-contrast')).toMatchObject({ pass: false, value: { applies: true, min: null } });
  });

  it('the pure checks keep their LOT 51 list when the caller does not measure the bar', () => {
    expect(checkProteinLayout({ viewport: [360, 800], bar, cards: [] }).checks.map((c) => c.id)).toEqual(['panels-no-overlap', 'header-clear', 'molecule-free-area', 'no-horizontal-scroll', 'obstacles-clear', 'declarations-visible']);
  });
});

describe('LOT 54 bar-labels-whole', () => {
  it('fails on a label cut with an ellipsis (the Atlas label at 360 / 390 px before LOT 54), passes when whole', () => {
    const base = { viewport: [360, 800], bar, cards: [] };
    const cut = checkProteinLayout({ ...base, labels: [{ id: 'scale', scrollWidth: 246, clientWidth: 200, ellipsis: true }, { id: 'title', scrollWidth: 190, clientWidth: 200, ellipsis: true }] });
    expect(cut.checks.find((c) => c.id === 'bar-labels-whole')).toMatchObject({ pass: false, value: { labels: 2, cut: ['scale'] } });
    const whole = checkProteinLayout({ ...base, labels: [{ id: 'scale', scrollWidth: 118, clientWidth: 200, ellipsis: true }] });
    expect(whole.checks.find((c) => c.id === 'bar-labels-whole').pass).toBe(true);
    // Overflow without an ellipsis (a scrolling row) is not a cut label.
    expect(checkProteinLayout({ ...base, labels: [{ id: 'row', scrollWidth: 600, clientWidth: 360, ellipsis: false }] }).checks.find((c) => c.id === 'bar-labels-whole').pass).toBe(true);
  });
});

describe('LOT 54 page and styles', () => {
  it('the scale label keeps "Luminomorphism · " in its own span; inside the Atlas on a phone only "Molecular scale" shows', () => {
    expect(html).toContain('<div class="protein-brand"><span><span class="protein-brand-scope">Luminomorphism · </span>Molecular scale</span>');
    const phone = css.slice(css.lastIndexOf('@media (max-width: 760px)'));
    expect(phone).toContain('.is-atlas-embedded .protein-brand-scope { display: none; }');
    expect(css.slice(0, css.lastIndexOf('@media (max-width: 760px)'))).not.toContain('protein-brand-scope');
  });

  it('on a phone the bar is near opaque behind its content and the chips have a dark fill; the molecule stays full screen', () => {
    const phone = css.slice(css.lastIndexOf('@media (max-width: 760px)'));
    expect(phone).toContain('.protein-bar { background: linear-gradient(to bottom, rgba(4, 5, 11, 0.96) 0%, rgba(4, 5, 11, 0.92) 86%, rgba(4, 5, 11, 0) 100%); }');
    expect(phone).toContain('.protein-chip { background: rgba(10, 13, 24, 0.9); }');
    expect(css).toContain('#proteinStage { position: fixed; inset: 0; width: 100%; height: 100%;');
    // The desktop bar is unchanged.
    expect(css).toContain('background: linear-gradient(to bottom, rgba(4, 5, 11, 0.94), rgba(4, 5, 11, 0.6) 70%, rgba(4, 5, 11, 0)); }');
  });

  it('the DOM layout checks measure the bar labels and the bar text', () => {
    const checks = text('src/protein/protein-layout-checks.js');
    expect(checks).toContain('labels: proteinBarLabels(doc, win),');
    expect(checks).toContain('barText: proteinBarText(doc, win),');
    expect(html).toContain('styles/protein.css?v=lot54protein1');
  });
});
