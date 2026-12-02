// LOT 53: the "Experimental context · OBSERVED" section of the confidence card (after the pLDDT summary).
// Three strips on one residue axis (pLDDT / PDB / UniProt; the PDB strip on its own violet ramp), the methods, the
// observed and never-observed residues, the best structure without variants (+ a note when PDBe's top entry is a
// mutant), pLDDT x observation per band, the definition of "observed", and the on-demand 3D mode button.
// The listeners and the observer belong to the view and are removed by dispose().
import { DEPTH_STEPS, EXPERIMENTAL_PROVENANCE_TEXT, contextLines, depthColor, plddtObservation, plddtObservationText } from './protein-experimental.js';
import { plddtBand } from './protein-geometry.js';

export const EXPERIMENTAL_AWAITING_TEXT = 'Awaiting the PDBe experimental context.';
export const EXPERIMENTAL_UNAVAILABLE_TEXT = 'Experimental context unavailable (experimental-context-unavailable): the model and its confidence stay shown.';
export const OBSERVED_MODE_TEXT = 'Colour: residues never observed in an experimental structure dimmed; the others keep their pLDDT colour. A temporary mode; pLDDT colours are the default.';

/**
 * @param {object} p
 * @param {(on: boolean) => void} [p.onToggleMode] the button asks the app to switch the observed-residues mode
 * @param {string[]} [p.bandColors] the colours of the UniProt annotation bands (same as the list swatches)
 */
export function createExperimentalView({ doc = document, win = window, onToggleMode = () => {}, bandColors = [] } = {}) {
  const $ = (id) => doc.getElementById(id);
  const section = $('xpContext'); const body = $('xpBody'); const canvas = $('xpStrips'); const button = $('xpModeButton'); const banner = $('xpMode');
  const listeners = new AbortController();
  let state = null; let mode = false;
  const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const legend = $('xpLegend');
  if (legend) legend.replaceChildren(el('span', null, 'PDB entries observing a residue:'), ...DEPTH_STEPS.flatMap((s) => { const i = el('i'); i.style.background = s.color; return [i, el('span', null, s.label)]; }));

  function drawStrips() {
    if (!state || !canvas) return;
    const { atoms, summary, features } = state; const n = atoms.length; const dpr = win.devicePixelRatio || 1;
    const w = canvas.clientWidth || 270; const label = 50; const rowH = 9; const gap = 4; const h = 3 * (rowH + gap) + 12;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); canvas.style.height = `${h}px`;
    const c = canvas.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
    const W = w - label; const x = (k) => label + ((k - 1) / n) * W; const dx = Math.max(W / n, 0.6) + 0.3;
    c.font = '9.5px Inter, ui-sans-serif, sans-serif'; c.fillStyle = 'rgba(214,222,245,0.8)'; c.textBaseline = 'middle'; c.textAlign = 'left';
    ['pLDDT', 'PDB', 'UniProt'].forEach((name, r) => c.fillText(name, 0, r * (rowH + gap) + rowH / 2));
    for (const a of atoms) { c.fillStyle = `#${plddtBand(a.plddt).color.toString(16).padStart(6, '0')}`; c.fillRect(x(a.residue), 0, dx, rowH); }
    for (let k = 1; k <= n; k++) { c.fillStyle = depthColor(summary.depth[k]); c.fillRect(x(k), rowH + gap, dx, rowH); }
    features.forEach((f, i) => { c.fillStyle = bandColors[i % bandColors.length] || '#94a3b8'; c.fillRect(x(f.start), 2 * (rowH + gap), Math.max(2, ((f.end - f.start + 1) / n) * W), rowH); });
    c.fillStyle = 'rgba(214,222,245,0.7)'; c.textAlign = 'center';
    const step = n > 300 ? 100 : 50; for (let k = step; k <= n; k += step) c.fillText(String(k), x(k), 3 * (rowH + gap) + 5);
    c.textAlign = 'left'; c.fillText('1', label, 3 * (rowH + gap) + 5);
  }

  function renderBody() {
    if (!state || !body) return;
    const { atoms, summary, year } = state; const lines = contextLines(summary, atoms.length, { year });
    const best = el('p', 'xp-best'); best.append(el('strong', null, lines.bestLabel), lines.bestMeta, ' ');
    const pdb = summary.best.pdb;
    const rcsb = el('a', null, 'RCSB'); rcsb.href = `https://www.rcsb.org/structure/${pdb.toUpperCase()}`;
    const pdbe = el('a', null, 'PDBe'); pdbe.href = `https://www.ebi.ac.uk/pdbe/entry/pdb/${pdb}`;
    for (const a of [rcsb, pdbe]) { a.target = '_blank'; a.rel = 'noreferrer'; }
    best.append(rcsb, ' · ', pdbe);
    const cross = el('ul', 'xp-cross'); for (const band of plddtObservation(atoms, summary.depth)) cross.append(el('li', null, plddtObservationText(band)));
    body.replaceChildren(
      el('p', 'xp-line', lines.entries), el('p', 'xp-line', lines.observed), best,
      ...(lines.topNote ? [el('p', 'xp-note', lines.topNote)] : []),
      el('p', 'xp-sub', 'AlphaFold confidence vs experimental observation'), cross,
      el('p', 'xp-note', EXPERIMENTAL_PROVENANCE_TEXT),
    );
  }

  function syncMode() {
    if (button) { button.hidden = !state; button.textContent = mode ? 'Back to pLDDT colours' : 'Dim the residues never observed in a structure'; button.setAttribute('aria-pressed', String(mode)); }
    if (banner) banner.hidden = !mode;
  }

  button?.addEventListener('click', () => onToggleMode(!mode), { signal: listeners.signal });
  const resize = new win.ResizeObserver(() => drawStrips());
  if (canvas) resize.observe(canvas);

  return Object.freeze({
    /** The context of a model: atoms, the unipdb summary, the UniProt features shown, the release year (or null). */
    render(next) { state = { features: [], year: null, ...next }; if (section) section.dataset.state = 'ready'; renderBody(); drawStrips(); syncMode(); },
    setFeatures(features) { if (state) { state.features = features; drawStrips(); } },
    setYear(year) { if (state) { state.year = year; renderBody(); } },
    /** Reflects the mode chosen by the app (exclusive with the PAE mode there). */
    setMode(on) { mode = Boolean(on) && Boolean(state); syncMode(); },
    reset(message = EXPERIMENTAL_AWAITING_TEXT, kind = 'awaiting') {
      state = null; mode = false; if (section) section.dataset.state = kind;
      body?.replaceChildren(el('p', 'xp-note', message));
      canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height); if (canvas) canvas.style.height = '0px';
      syncMode();
    },
    get mode() { return mode; },
    get summary() { return state?.summary || null; },
    dispose() { listeners.abort(); resize.disconnect(); },
  });
}
