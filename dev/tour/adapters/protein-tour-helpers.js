// LOT 62: the pure part of the Living Protein tour adapter (testable in Node).
/** p53-confidence, on the score clock: a very slow turn around the model's vertical axis; the colours change once. */
export const P53_CONFIDENCE = Object.freeze({ degPerSec: 1.5, distance: 0.8, portraitDistance: 1.1, switchSec: 4, dissolveSec: 1.2 });

/** The camera at `t` seconds of the beat, from the page's own framing (target + camera). */
export function turnView(base, t, { degPerSec, distance } = P53_CONFIDENCE) {
  const a = (degPerSec * Math.max(0, t) * Math.PI) / 180;
  const [x, y, z] = base.camera.map((v, i) => (v - base.target[i]) * distance);
  return { target: [...base.target], camera: [base.target[0] + x * Math.cos(a) + z * Math.sin(a), base.target[1] + y, base.target[2] - x * Math.sin(a) + z * Math.cos(a)] };
}

/** The colour mode of the beat at `t`. */
export const colourModeAt = (t) => (t >= P53_CONFIDENCE.switchSec ? 'pae' : 'plddt');

/** The PDBe status of the caption, from the page's experimental section (PDBe ranking; never "best" as praise). */
export function pdbeStatus(experimental, signal) {
  const base = { phase: null, reason: null, updated: null };
  if (experimental) {
    const { pdb, method, resolution, variants } = experimental.best;
    const what = variants.length ? `highest-ranked (with variants ${variants.join(', ')})` : 'highest-ranked without variants';
    return { ...base, state: 'ready', value: `${experimental.entries} PDB entries · ${what}: ${pdb.toUpperCase()} (${method}${resolution ? ` ${resolution} Å` : ''})` };
  }
  if (signal === 'unavailable') return { ...base, state: 'fallback', value: 'FALLBACK', reason: 'experimental context unavailable' };
  return { ...base, state: 'declared', value: 'not loaded' };
}
