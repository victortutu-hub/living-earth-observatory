// LOT 53 — Living Protein: experimental context from PDBe (criterion experimental-context).
// unipdb parsing (observed vs mapped), variants and the top-entry note, pLDDT x observation (median / max), the text
// formatting, the secondary reason, the order in the card, the exclusivity with the PAE modes, the new origin.
import fs from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  DEPTH_STEPS, EXPERIMENTAL_PROVENANCE_TEXT, contextLines, depthColor, entryVariants, plddtObservation, plddtObservationText, plural, releaseYear,
  shortVariant, summarizeUnipdb,
} from '../src/protein/protein-experimental.js';
import { INITIAL_PROTEIN_SIGNALS, PROTEIN_RUNTIME_REASONS, createProteinRuntimePublisher, proteinRuntimeState } from '../src/protein/protein-runtime-state.js';
import { PLDDT_BANDS } from '../src/protein/protein-geometry.js';
import { INITIAL_SOURCE_STATUS, SOURCE_DEFINITIONS } from '../src/config/source-registry.js';
import { OBSERVATORY_REGISTRY } from '../src/config/observatory-registry.js';
import { EXTERNAL_ORIGINS } from '../tools/external-origins.mjs';

vi.mock('../src/core/data-broker.js', () => ({
  fetchJsonResource: vi.fn(() => new Promise(() => {})),
  fetchTextResource: vi.fn(() => new Promise(() => {})),
  publishRuntimeStatus: vi.fn(),
  publishRuntimeError: vi.fn(),
}));
const { fetchPdbeEntrySummary, fetchPdbeUnipdb } = await import('../src/protein/protein-data.js');
const text = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const seg = (a, b, observed) => ({ startIndex: a, endIndex: b, indexType: 'UNIPROT', observed });
const mut = (pos, from, to, type) => ({ startIndex: pos, endIndex: pos, indexType: 'UNIPROT', mutation: true, mutationType: type, startCode: from, endCode: from, pdbCode: to });
const entry = (id, score, residues, extra = {}) => ({ accession: id, name: id, bestChainId: 'A', residues, additionalData: { experiment: 'X-ray diffraction', resolution: 1.5, title: `title ${id}`, rankingScore: score, ...extra } });
// 20 residues. top (score 9) is a mutant observing 5-15; wild (score 7) observes 3-12 and maps 13-20 unobserved;
// nmr (score 1) observes 18-19; residues 1-2 and 16-17, 20 are never observed.
const unipdb = { P1: { length: 20, data: [
  entry('9top', 9, [seg(1, 4, 'N'), seg(5, 15, 'Y'), mut(7, 'TYR', 'HIS', 'Variant'), mut(5, 'MET', 'MET', 'Initiating methionine')]),
  entry('7wld', 7, [seg(3, 12, 'Y'), seg(13, 20, 'N'), mut(9, 'ALA', 'GLY', 'Conflict')], { resolution: 2.1 }),
  entry('1nmr', 1, [seg(18, 19, 'Y')], { experiment: 'Solution NMR', resolution: 0 }),
] } };
const s = summarizeUnipdb(unipdb, 'P1', 20);

describe('LOT 53 unipdb: observed residues, never the mapped range', () => {
  it('a residue counts only inside an observed: Y segment; observed: N segments and mutation rows never count', () => {
    expect([...s.depth.slice(1)]).toEqual([0, 0, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 0, 0, 1, 1, 0]);
    expect(s.observedCount).toBe(15);
    expect(s.observedSegments).toEqual([[3, 15], [18, 19]]);
    expect(s.missingSegments).toEqual([[1, 2], [16, 17], [20, 20]]);
    expect(s.methods).toEqual({ 'X-ray': 2, NMR: 1 });
    expect(s.entries).toBe(3);
  });

  it('best = highest PDBe ranking without a sequence variant; top kept for the note; NMR resolution 0 = none', () => {
    expect(s.top).toMatchObject({ pdb: '9top', variants: ['Y7H'] });
    expect(s.best).toMatchObject({ pdb: '7wld', method: 'X-ray', resolution: 2.1, observed: [[3, 12]], variants: [] });
    expect(summarizeUnipdb({ P1: { data: [unipdb.P1.data[2]] } }, 'P1', 20).best.resolution).toBeNull();
    expect(() => summarizeUnipdb({}, 'P1', 20)).toThrow('without entries');
  });

  it('the page never uses best_structures for the coverage', () => {
    expect(text('src/protein/protein-data.js')).not.toContain('best_structures');
    expect(text('src/protein/protein-experimental.js')).toContain("r.observed === 'Y'");
  });
});

describe('LOT 53 variants and the top-entry note', () => {
  it('short notation; a natural variant or an engineered mutation counts, a tag / conflict / initiating Met does not', () => {
    expect(shortVariant('TYR', 107, 'HIS')).toBe('Y107H');
    expect(shortVariant('HIS', 88, 'TYR')).toBe('H88Y');
    expect(shortVariant('XYZ', 3, 'ALA')).toBe('XYZ3A');
    expect(entryVariants(unipdb.P1.data[0])).toEqual(['Y7H']);
    expect(entryVariants(unipdb.P1.data[1])).toEqual([]);
    expect(entryVariants({ residues: [mut(4, 'LEU', 'PRO', 'Engineered mutation')] })).toEqual(['L4P']);
  });

  it('the note names the mutant top entry; no note when the best is the top', () => {
    const lines = contextLines(s, 20, { year: '2024' });
    expect(lines.bestLabel).toBe('Best without variants: 7WLD');
    expect(lines.bestMeta).toBe(' · X-ray 2.1 Å · 2024 · residues 3–12 — title 7wld');
    expect(lines.topNote).toBe("PDBe's top-ranked entry 9TOP carries the variant Y7H, so it is not shown as the protein's structure.");
    const alone = summarizeUnipdb({ P1: { data: [unipdb.P1.data[1]] } }, 'P1', 20);
    expect(contextLines(alone, 20).bestLabel).toBe('Best: 7WLD');
    expect(contextLines(alone, 20).topNote).toBeNull();
    expect(contextLines(alone, 20).bestMeta).not.toMatch(/· \d{4} ·/); // no year without the summary
  });
});

describe('LOT 53 pLDDT x observation: median and max per band', () => {
  const atoms = [95, 95, 92, 80, 60, 40, 30].map((plddt, k) => ({ residue: k + 1, plddt }));
  const depth = Uint16Array.from([0, 10, 30, 20, 5, 1, 0, 2]);
  it('observed of total, median (even count averaged) and max of the entries over the observed residues', () => {
    expect(plddtObservation(atoms, depth)).toEqual([
      { label: 'very high', total: 3, observed: 3, median: 20, max: 30 },
      { label: 'confident', total: 1, observed: 1, median: 5, max: 5 },
      { label: 'low', total: 1, observed: 1, median: 1, max: 1 },
      { label: 'very low', total: 2, observed: 1, median: 2, max: 2 },
    ]);
    expect(PLDDT_BANDS.map((b) => b.min)).toEqual([90, 70, 50, 0]); // the same thresholds as the palette
  });

  it('texts: "X of Y observed · median M entries (max K)", singular, none observed', () => {
    expect(plddtObservationText({ label: 'very low', total: 117, observed: 104, median: 8, max: 44 })).toBe('very low pLDDT: 104 of 117 observed · median 8 entries (max 44)');
    expect(plddtObservationText({ label: 'low', total: 13, observed: 1, median: 1, max: 1 })).toBe('low pLDDT: 1 of 13 observed · median 1 entry (max 1)');
    expect(plddtObservationText({ label: 'very low', total: 2, observed: 0, median: null, max: null })).toBe('very low pLDDT: 0 of 2 observed');
    expect(plural(1, 'PDB entry', 'PDB entries')).toBe('1 PDB entry');
    expect(contextLines(summarizeUnipdb({ P1: { data: [unipdb.P1.data[1]] } }, 'P1', 20), 20).entries).toBe('1 PDB entry · X-ray 1');
  });

  it('the PDB strip ramp: 5 steps, violet, never a colour of the pLDDT palette', () => {
    expect(DEPTH_STEPS.map((d) => [d.min, d.label])).toEqual([[0, 'none'], [1, '1–2'], [3, '3–9'], [10, '10–49'], [50, '50+']]);
    expect([0, 2, 3, 49, 50, 900].map(depthColor)).toEqual(['#2a2430', '#4b2d6f', '#6f40ad', '#9b72e0', '#dccbff', '#dccbff']);
    const plddt = PLDDT_BANDS.map((b) => `#${b.color.toString(16).padStart(6, '0')}`);
    for (const d of DEPTH_STEPS) expect(plddt).not.toContain(d.color);
  });

  it('release year from the entry summary', () => {
    expect(releaseYear({ '8rci': [{ release_date: '20241218' }] }, '8rci')).toBe('2024');
    expect(releaseYear({}, '8rci')).toBeNull();
  });
});

describe('LOT 53 experimental-context-unavailable: secondary, the state stays LIVE', () => {
  it('runtime state and publisher', () => {
    expect(PROTEIN_RUNTIME_REASONS.experimental).toBe('experimental-context-unavailable');
    expect(INITIAL_PROTEIN_SIGNALS.experimental).toBe('pending');
    expect(proteinRuntimeState({ ...INITIAL_PROTEIN_SIGNALS, model: 'loaded', modelSource: 'network', experimental: 'unavailable' })).toMatchObject({ state: 'live', secondary: ['experimental-context-unavailable'] });
    const set = vi.fn(); const p = createProteinRuntimePublisher(set); p.start(); p.update({ model: 'loaded', modelSource: 'cache' }); p.update({ experimental: 'unavailable' });
    expect(set.mock.calls.at(-1)[1].reason).toBe('model-cache; experimental-context-unavailable');
  });

  it('the page: declared message + the reason; the year request may fail silently (the year is omitted)', () => {
    const app = text('src/protein/protein-app.js');
    expect(app).toContain("xpView.reset(EXPERIMENTAL_UNAVAILABLE_TEXT, 'unavailable');\n      updateRuntime({ experimental: 'unavailable' });");
    expect(app).toContain("updateRuntime({ experimental: 'loaded' });");
    expect(text('src/protein/protein-experimental-view.js')).toContain("export const EXPERIMENTAL_UNAVAILABLE_TEXT = 'Experimental context unavailable (experimental-context-unavailable): the model and its confidence stay shown.';");
  });
});

describe('LOT 53 card order: the pLDDT score first, the context after the pLDDT summary', () => {
  it('in the confidence card: summary (pLDDT) < bands < confidence note < experimental context < facts', () => {
    const html = text('living-protein.html');
    const at = (needle) => { const i = html.indexOf(needle); expect(i).toBeGreaterThan(0); return i; };
    const order = ['<strong id="confidenceValue">', 'id="proteinBands"', 'id="confidenceNote"', 'id="xpContext"', '<dl class="protein-facts">'].map(at);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).toContain('<h3 class="xp-head">Experimental context <span class="protein-tag is-observed">observed</span></h3>');
    expect(text('src/protein/protein-experimental-view.js')).toContain('EXPERIMENTAL_PROVENANCE_TEXT');
    expect(EXPERIMENTAL_PROVENANCE_TEXT).toMatch(/^Observed = modelled in the deposited coordinates of at least one PDB entry/);
  });
});

describe('LOT 53 the observed-residues mode is exclusive with the PAE modes', () => {
  const app = text('src/protein/protein-app.js');
  it('switching it on switches off the PAE relative mode and the map selection; the PAE mode switches it off', () => {
    expect(app).toMatch(/function setObservedMode\(on, \{ recolor = true \} = \{\}\) \{[\s\S]*?if \(paeMode\) setPaeMode\(null, \{ recolor: false \}\);\n\s*if \(paeSelection\) \{ paeSelection = null; paeView\.clearSelection\(\); \}/);
    expect(app).toContain('    if (paeMode && xpMode) { xpMode = false; xpView.setMode(false); }');
    expect(app).toContain('if (selection) { setPaeMode(null, { recolor: false }); setObservedMode(false, { recolor: false }); }');
  });

  it('its colours: observed residues keep pLDDT, the others dimmed; a new protein resets it', () => {
    expect(app).toContain('if (xpMode && xpSummary) { const depth = xpSummary.depth; scene.recolor((atom) => (depth[atom.residue] > 0 ? plddtBand(atom.plddt).color : PAE_DIM_COLOR)); return; }');
    expect(app).toContain('xpSummary = null; xpMode = false; xpView.reset();');
    expect(text('living-protein.html')).toContain('<p class="xp-mode" id="xpMode" hidden>Colour: residues never observed in an experimental structure dimmed;');
  });
});

describe('LOT 53 data path, source, origin', () => {
  it('unipdb and the entry summary: after the model, low priority, cached pdbe:{acc}:unipdb / pdbe:entry:{id}:summary', async () => {
    const fetchJson = vi.fn(async () => ({ data: { ok: 1 }, state: 'live', meta: { updated: null, sourceTime: null } }));
    await fetchPdbeUnipdb('p04637', undefined, { fetchJson });
    await fetchPdbeEntrySummary('8RCI', undefined, { fetchJson });
    expect(fetchJson.mock.calls.map(([k, u, o]) => [k, u, o.fetchOptions.priority])).toEqual([
      ['pdbe:P04637:unipdb', 'https://www.ebi.ac.uk/pdbe/graph-api/uniprot/unipdb/P04637', 'low'],
      ['pdbe:entry:8rci:summary', 'https://www.ebi.ac.uk/pdbe/api/pdb/entry/summary/8rci', 'low'],
    ]);
    const app = text('src/protein/protein-app.js');
    expect(app.indexOf('atoms = renderModel(model, prediction);')).toBeLessThan(app.indexOf('loadExperimental(model.accession, atoms'));
  });

  it('source registry: pdbe = observed, NOT LOADED; the observatory declares it', () => {
    expect(SOURCE_DEFINITIONS.pdbe).toMatchObject({ provenance: 'observed', observatories: ['living-protein'] });
    expect(INITIAL_SOURCE_STATUS.pdbe).toEqual({ value: 'NOT LOADED', state: 'declared', phase: 'idle', updated: null, reason: 'experimental-context-not-requested' });
    expect(OBSERVATORY_REGISTRY.find((o) => o.id === 'living-protein').sources).toContain('pdbe');
  });

  it('origin declared: www.ebi.ac.uk data (/pdbe/graph-api/, /pdbe/api/) and doc-link (/pdbe/entry/) on the protein page', () => {
    const ebi = EXTERNAL_ORIGINS.filter((e) => e.origin === 'https://www.ebi.ac.uk');
    expect(ebi.map((e) => [e.role, e.paths])).toEqual([['data', ['/pdbe/graph-api/', '/pdbe/api/']], ['doc-link', ['/pdbe/entry/']]]);
    expect(ebi[0].pages).toEqual(['protein']);
  });
});
