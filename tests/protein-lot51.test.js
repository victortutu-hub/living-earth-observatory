// LOT 51 — Living Protein: predicted aligned error (PAE). Parsing, the matrix orientation, the annotation means and
// their threshold, the on-demand PAE colour mode, pae-unavailable, the phone drawer free area, the data path.
import fs from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  MIN_REST_RESIDUES, PAE_PROVENANCE_TEXT, PAE_STOPS, PAE_STOPS_3D, paeAt, paeColor, paeColor3d, paeGradient, paeImage, parsePae,
  rectMean, regionStats, regionStatsText, relativeToRegion,
} from '../src/protein/protein-pae.js';
import { INITIAL_PROTEIN_SIGNALS, PROTEIN_RUNTIME_REASONS, createProteinRuntimePublisher, proteinRuntimeState } from '../src/protein/protein-runtime-state.js';
import { checkProteinLayout, clipRect, freeAreaInsets } from '../src/protein/protein-layout-checks.js';
import { INITIAL_SOURCE_STATUS, SOURCE_DEFINITIONS } from '../src/config/source-registry.js';
import { OBSERVATORY_REGISTRY } from '../src/config/observatory-registry.js';

vi.mock('../src/core/data-broker.js', () => ({
  fetchJsonResource: vi.fn(() => new Promise(() => {})),
  fetchTextResource: vi.fn(() => new Promise(() => {})),
  publishRuntimeStatus: vi.fn(),
  publishRuntimeError: vi.fn(),
}));
const { alphaFoldPaeUrl, fetchPaeFile } = await import('../src/protein/protein-data.js');

const text = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const fileOf = (m, max = 31.75) => JSON.stringify([{ predicted_aligned_error: m, max_predicted_aligned_error: max }]);
/** n×n with PAE(i, j) = f(i, j) (0-based). */
const matrix = (n, f) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => f(i, j)));

describe('LOT 51 parsePae: the AlphaFold DB file, kept exactly in a byte matrix', () => {
  it('whole Å values are kept exactly (Å × 4 in a Uint8Array, up to 63.75 Å: 32 Å fits), row-major', () => {
    const m = [[0, 7, 31], [2, 0, 32], [30, 1, 0]];
    const pae = parsePae(fileOf(m));
    expect(pae.n).toBe(3);
    expect(pae.values).toBeInstanceOf(Uint8Array);
    expect([...pae.values]).toEqual(m.flat().map((v) => v * 4));
    expect(parsePae(fileOf([[0, 63.75], [0.25, 0]])).values[1]).toBe(255);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) expect(paeAt(pae, i, j)).toBe(m[i][j]);
    expect(pae.maxPae).toBe(31.75);
  });

  it('a non-square, empty or non-numeric matrix is refused', () => {
    expect(() => parsePae(fileOf([[0, 1], [1]]))).toThrow('square');
    expect(() => parsePae(JSON.stringify([{}]))).toThrow('square');
    expect(() => parsePae(fileOf([[0, 'x'], [1, 0]]))).toThrow('not a number');
    expect(() => parsePae('not json')).toThrow();
  });

  it('the real files have N equal to the model residues (LOT 51 analysis, 4 proteins)', () => {
    const analysis = JSON.parse(text('tests/fixtures/protein-pae-analysis.json'));
    expect(analysis.map((a) => [a.accession, a.n, a.residuesInModel, a.decimalsSeen])).toEqual([
      ['P04637', 393, 393, [0]], ['P69905', 142, 142, [0]], ['P61626', 148, 148, [0]], ['P00918', 260, 260, [0]],
    ]);
  });
});

describe('LOT 51 orientation: row = aligned residue, column = scored residue (the matrix is not symmetric)', () => {
  const pae = parsePae(fileOf([[0, 5, 30], [25, 0, 10], [2, 20, 0]]));
  it('paeAt(i, j) reads row i, column j; the map pixel (row i, column j) has that colour', () => {
    expect(paeAt(pae, 0, 2)).toBe(30); // aligned on 1, scored at 3
    expect(paeAt(pae, 2, 0)).toBe(2); // aligned on 3, scored at 1
    const px = paeImage(pae);
    const at = (i, j) => [...px.slice((i * 3 + j) * 4, (i * 3 + j) * 4 + 3)];
    expect(at(0, 2)).toEqual(paeColor(30));
    expect(at(2, 0)).toEqual(paeColor(2));
  });

  it('relativeToRegion = error at each residue when aligned on the region (rows), rectMean of a rectangle', () => {
    expect([...relativeToRegion(pae, 1, 1)]).toEqual([0, 5, 30]);
    expect([...relativeToRegion(pae, 1, 2)]).toEqual([12.5, 2.5, 20]);
    expect(rectMean(pae, 1, 1, 2, 3)).toBe(17.5);
    expect(rectMean(pae, 3, 2, 1, 1)).toBe(13.5); // either order
  });
});

describe('LOT 51 annotation means: within, to the rest, the named threshold', () => {
  // 14 residues: 0 inside a region of 4 (residues 1-4), 20 between the region and the rest, 6 / 10 by direction.
  const n = 14;
  const pae = parsePae(fileOf(matrix(n, (i, j) => (i === j ? 0 : (i < 4 && j < 4 ? 2 : i < 4 ? 6 : j < 4 ? 10 : 25)))));
  it('within = pairs inside (i != j); to the rest = both alignment directions averaged', () => {
    const s = regionStats(pae, 1, 4);
    expect(s).toEqual({ residues: 4, rest: 10, within: 2, toRest: 8, restTooSmall: false });
    expect(regionStatsText(s)).toBe('PAE within 2.0 Å · to the rest (10 residues) 8.0 Å');
  });

  it('within needs 2 residues; to the rest needs MIN_REST_RESIDUES = 10 residues outside', () => {
    expect(MIN_REST_RESIDUES).toBe(10);
    const one = regionStats(pae, 2, 2);
    expect(one.within).toBeNull();
    expect(regionStatsText(one)).toBe('PAE within n/a (1 residue) · to the rest (13 residues) 8.0 Å'.replace('8.0', one.toRest.toFixed(1)));
    const big = regionStats(pae, 1, 5); // rest = 9 < 10
    expect(big).toMatchObject({ rest: 9, toRest: null, restTooSmall: true });
    expect(regionStatsText(big)).toMatch(/· rest too small \(9 residues\)$/);
    expect(regionStatsText(regionStats(pae, 1, 13))).toMatch(/· rest too small \(1 residue\)$/);
    expect(text('src/protein/protein-pae.js')).toContain('/** A region\'s "to the rest" mean is shown only when the rest has at least this many residues (fewer = too noisy). */');
  });

  it('the definitions are explained once in the annotations card', () => {
    expect(text('living-protein.html')).toContain('“within” = mean over residue pairs inside the region (2 residues or more); “to the rest” = mean over pairs between the region and the rest of the chain, in both alignment directions, shown when the rest has at least 10 residues.');
  });
});

describe('LOT 51 palettes: the exact AlphaFold DB map palette; the lifted 3D ramp (stylisation)', () => {
  it('map: Greens from (0,68,27) at 0 Å to (247,252,245) at 30 Å and above', () => {
    expect(PAE_STOPS[0]).toEqual([0, [0, 68, 27]]);
    expect(PAE_STOPS.at(-1)).toEqual([30, [247, 252, 245]]);
    expect(paeColor(0)).toEqual([0, 68, 27]);
    expect(paeColor(45)).toEqual([247, 252, 245]);
    expect(paeColor(15)).toEqual([116, 196, 118]);
  });

  it('3D: the dark end lifted, the light end unchanged; the map never uses it', () => {
    const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const c0 = paeColor3d(0); const rgb = [(c0 >> 16) & 255, (c0 >> 8) & 255, c0 & 255];
    expect(lum(rgb)).toBeGreaterThan(lum(paeColor(0)) * 2);
    expect(paeColor3d(30)).toBe((247 << 16) | (252 << 8) | 245);
    expect(PAE_STOPS_3D.at(-1)[1]).toEqual(PAE_STOPS.at(-1)[1]);
    expect(paeGradient(PAE_STOPS)).toMatch(/^linear-gradient\(to right, rgb\(0,68,27\) 0\.0%/);
    expect(text('src/protein/protein-pae-view.js')).not.toMatch(/paeColor3d|PAE_STOPS_3D/);
    const html = text('living-protein.html');
    expect(html).toMatch(/<div class="pae-mode" id="paeMode" hidden>\s*<p><span id="paeModeText"><\/span> <span class="protein-tag is-stylisation">stylisation<\/span><\/p>/);
    expect(html).toContain('<i id="paeModeRamp"></i>');
  });
});

describe('LOT 51 the PAE colour mode is on demand (B), with a way back', () => {
  const app = text('src/protein/protein-app.js');
  it('focusing an annotation never starts it; the inspector button and a residue click do', () => {
    const click = app.slice(app.indexOf("button.addEventListener('click', () => {"), app.indexOf('item.append(button);'));
    expect(click).not.toContain('setPaeMode');
    expect(click).toContain('inspectedFeature = feature; // LOT 51: the focus never starts the PAE mode; the inspector button does');
    expect(app).toContain("const onFeaturePae = () => { if (inspectedFeature && pae) { const f = formatFeature(inspectedFeature); setPaeMode({ label: f.title, start: inspectedFeature.start, end: inspectedFeature.end }); } };");
    expect(app).toContain("if (atom) setPaeMode({ label: `residue ${atom.residue}`, start: atom.residue, end: atom.residue });");
    expect(app).toMatch(/Math\.hypot\(event\.clientX - start\[0\], event\.clientY - start\[1\]\) > 5\) return;/); // a drag of the orbit is not a click
    expect(text('living-protein.html')).toContain('<button type="button" class="protein-pae-relative" id="featurePaeButton" hidden>Colour by PAE relative to this region</button>');
  });

  it('"Back to pLDDT colours" and a new protein return to the pLDDT palette', () => {
    expect(app).toContain('const onPaeBack = () => setPaeMode(null);');
    expect(app).toMatch(/function applyColours\(\) \{[\s\S]*?scene\.recolor\(null\);\n\s*\}/);
    expect(app).toMatch(/function clearModelUi\(\) \{[\s\S]*?resetPae\(\);/);
    expect(app).toMatch(/function resetPae\(\) \{\n\s*pae = null; paeSelection = null; paeMode = null; paeRelative = null;/);
    expect(text('living-protein.html')).toContain('<button type="button" id="paeModeBack">Back to pLDDT colours</button>');
  });

  it('a map selection highlights its residues in 3D and dims the rest; it leaves the PAE mode', () => {
    expect(app).toContain('scene.recolor((atom) => (inRange(atom.residue, s.i0, s.i1) || inRange(atom.residue, s.j0, s.j1) ? plddtBand(atom.plddt).color : PAE_DIM_COLOR));');
    expect(app).toContain('const paeView = createPaeView({ onSelect: (selection) => { paeSelection = selection; if (selection) { setPaeMode(null, { recolor: false }); setObservedMode(false, { recolor: false }); } applyColours(); } });'); // LOT 53: also ends the observed mode
  });

  it('the scene recolours without rebuilding the geometry and picks a residue', () => {
    const scene = text('src/protein/protein-scene.js');
    expect(scene).toContain('function recolor(colorOf = null) {');
    expect(scene).toContain('function pick(clientX, clientY) {');
    expect(scene).toMatch(/recolor\(colorOf = null\) \{[\s\S]*?attr\.needsUpdate = true;/);
  });
});

describe('LOT 51 pae-unavailable: a secondary reason, the state stays LIVE', () => {
  it('runtime state', () => {
    expect(PROTEIN_RUNTIME_REASONS.pae).toBe('pae-unavailable');
    expect(INITIAL_PROTEIN_SIGNALS.pae).toBe('pending');
    const s = proteinRuntimeState({ ...INITIAL_PROTEIN_SIGNALS, model: 'loaded', modelSource: 'network', pae: 'unavailable' });
    expect(s).toMatchObject({ state: 'live', reasons: [], secondary: ['pae-unavailable'], reason: 'model-network; pae-unavailable' });
    expect(proteinRuntimeState({ ...INITIAL_PROTEIN_SIGNALS, model: 'loaded', modelSource: 'network', pae: 'loaded' }).reason).toBe('model-network');
  });

  it('publisher: loading -> live -> live with pae-unavailable', () => {
    const setRuntime = vi.fn(); const p = createProteinRuntimePublisher(setRuntime);
    p.start(); p.update({ model: 'loaded', modelSource: 'cache' }); p.update({ pae: 'unavailable' });
    expect(setRuntime.mock.calls.map(([st, m]) => `${st}/${m.reason}`)).toEqual(['fallback/model-loading', 'live/model-cache', 'live/model-cache; pae-unavailable']);
  });

  it('the page: a missing file or an N different from the model -> declared message + pae-unavailable', () => {
    const app = text('src/protein/protein-app.js');
    expect(app).toContain("if (parsed.n !== atoms.length || !numbered) throw new Error(`the PAE matrix (${parsed.n} × ${parsed.n}) does not match the ${atoms.length} model residues`);");
    expect(app).toContain("text('paeReadout', `PAE unavailable for this model (${error?.message || 'request failed'}): pae-unavailable; the structure and pLDDT colours stay shown.`);");
    expect(app).toContain("updateRuntime({ pae: 'unavailable' });");
    expect(app).toContain("updateRuntime({ pae: 'loaded' });");
  });
});

describe('LOT 51 data path and provenance', () => {
  it('the file of the model version, after the model, low priority, cached as alphafold:{acc}:pae:v{version}', async () => {
    expect(alphaFoldPaeUrl('p04637', 6)).toBe('https://alphafold.ebi.ac.uk/files/AF-P04637-F1-predicted_aligned_error_v6.json');
    const fetchText = vi.fn(async () => ({ data: '[]', state: 'live', meta: { updated: null, sourceTime: null } }));
    const r = await fetchPaeFile('P04637', 6, undefined, { fetchText });
    const [key, url, options] = fetchText.mock.calls[0];
    expect([key, url]).toEqual(['alphafold:P04637:pae:v6', 'https://alphafold.ebi.ac.uk/files/AF-P04637-F1-predicted_aligned_error_v6.json']);
    expect(options.fetchOptions.priority).toBe('low');
    expect(options.ttl).toBe(7 * 24 * 60 * 60 * 1000);
    expect(r).toMatchObject({ accession: 'P04637', version: 6, text: '[]' });
    const app = text('src/protein/protein-app.js');
    expect(app.indexOf('atoms = renderModel(model, prediction);')).toBeLessThan(app.indexOf('loadPae(model.accession, prediction.version, atoms'));
    expect(app).toContain('loadPae(model.accession, newer.version, atoms'); // a reloaded version reloads its PAE
  });

  it('source registry: alphaPae = prediction, with the provenance sentence; the observatory declares it', () => {
    expect(SOURCE_DEFINITIONS.alphaPae).toMatchObject({ title: 'AlphaFold DB predicted aligned error', provenance: 'prediction', observatories: ['living-protein'] });
    expect(`${SOURCE_DEFINITIONS.alphaPae.provenanceNote}.`).toBe(PAE_PROVENANCE_TEXT);
    expect(INITIAL_SOURCE_STATUS.alphaPae).toEqual({ value: 'NOT LOADED', state: 'declared', phase: 'idle', updated: null, reason: 'pae-not-requested' });
    expect(OBSERVATORY_REGISTRY.find((o) => o.id === 'living-protein').sources).toContain('alphaPae');
    expect(text('living-protein.html')).toContain(PAE_PROVENANCE_TEXT);
  });
});

describe('LOT 51 phone drawer: the free area from the drawer container, also when it is scrolled', () => {
  const r = (left, top, width, height) => ({ left, top, width, height });
  const viewport = [360, 800]; const bar = r(0, 0, 360, 102); const drawer = r(8, 432, 344, 360);
  // The drawer scrolled: the subject card has moved up out of it (its rectangle reaches above the bar).
  const scrolled = [r(8, -40, 344, 300), r(8, 266, 344, 90), r(8, 362, 344, 430)];
  it('insets: bottom = viewport height - drawer top; the cards are ignored', () => {
    expect(freeAreaInsets({ viewport, bar, cards: scrolled, drawer })).toEqual({ top: 102, right: 0, bottom: 368, left: 0 });
    expect(clipRect(r(8, -40, 344, 300), drawer)).toEqual(r(8, 432, 0, 0).width === 0 ? { left: 8, top: 432, width: 344, height: 0 } : null);
  });

  it('all checks pass with the drawer scrolled and sections open; the old card-based insets failed', () => {
    const ok = checkProteinLayout({ viewport, bar, cards: scrolled, drawer });
    expect(ok.checks.map((c) => `${c.id}:${c.pass}`)).toEqual(['panels-no-overlap:true', 'header-clear:true', 'molecule-free-area:true', 'no-horizontal-scroll:true', 'obstacles-clear:true', 'declarations-visible:true']);
    const old = checkProteinLayout({ viewport, bar, cards: scrolled });
    expect(old.checks.find((c) => c.id === 'molecule-free-area').pass).toBe(false);
    expect(old.checks.find((c) => c.id === 'header-clear').pass).toBe(false);
  });

  it('the page reads the drawer (the panels wrapper when fixed) and the three cards', () => {
    const checks = text('src/protein/protein-layout-checks.js');
    expect(checks).toContain("if (!panels || win.getComputedStyle(panels).position !== 'fixed') return null;");
    expect(checks).toContain("export const PROTEIN_CARD_IDS = Object.freeze(['proteinSummaryCard', 'paeCard', 'proteinDataCard']);");
    expect(text('src/protein/protein-app.js')).toContain('cards: cards.map(rect), drawer: proteinDrawerRect(document, window) }));');
  });

  it('desktop: the PAE card top left, leaving room for the subject card (--lp-summary-h)', () => {
    const css = text('styles/protein.css');
    expect(css).toContain('.protein-pae { left: 18px; top: 84px; max-height: calc(100% - 84px - 18px - 12px - var(--lp-summary-h, 220px)); }');
    expect(text('src/protein/protein-app.js')).toContain("document.documentElement.style.setProperty('--lp-summary-h',");
  });
});

describe('LOT 51 the PAE declaration is readable without scrolling (desktop)', () => {
  const r = (left, top, width, height) => ({ left, top, width, height });
  const base = { viewport: [1366, 768], bar: r(0, 0, 1366, 76), cards: [r(18, 84, 300, 330)] };
  it('declarations-visible passes when the claim lies inside its card and the viewport, fails when it is cut', () => {
    const ok = checkProteinLayout({ ...base, declarations: [{ id: 'paeClaim', rect: r(33, 132, 260, 16), container: r(18, 84, 300, 330) }] });
    expect(ok.checks.find((c) => c.id === 'declarations-visible')).toMatchObject({ pass: true, value: { declarations: 1, hidden: [] } });
    const cut = checkProteinLayout({ ...base, declarations: [{ id: 'paeClaim', rect: r(33, 420, 260, 16), container: r(18, 84, 300, 330) }] });
    expect(cut.checks.find((c) => c.id === 'declarations-visible')).toMatchObject({ pass: false, value: { hidden: ['paeClaim'] } });
    const below = checkProteinLayout({ ...base, declarations: [{ id: 'paeClaim', rect: r(33, 770, 260, 16), container: r(18, 84, 300, 900) }] });
    expect(below.checks.find((c) => c.id === 'declarations-visible').pass).toBe(false);
  });

  it('the short claim sits in the card header (visible even folded); the full sentence stays below', () => {
    const html = text('living-protein.html');
    expect(html).toContain('<span class="protein-pae-claim" id="paeClaim">Model error estimate — not experimental evidence.</span></summary>');
    expect(html).toContain(PAE_PROVENANCE_TEXT);
    expect(text('src/protein/protein-layout-checks.js')).toContain("return claim && card ? [{ id: 'paeClaim', rect: rect(claim), container: rect(card) }] : [];");
  });
});
