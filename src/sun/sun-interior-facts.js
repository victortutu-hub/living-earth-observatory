// INS-04: what the detail panel of "Inside the Sun" says about a shell. Pure: no DOM, no three.js, no network.
//
// The rule: every sentence is COMPUTED and carries its computation (the numbers it is made of, as read from
// src/sun/data/sun-interior.json or from the shell radii of the interior model) and the source of those numbers, with the
// link the JSON gives. Nothing is written from memory: a fact the JSON cannot give is not said (there is, for instance,
// no photon escape time for the radiative zone: the JSON carries no published value for it).
//
// Observed shells (5-9) add their image: instrument, wavelength (from the image's own header), observation time and age
// (the INS-03 line), and how the picture is laid on (the INS-03 labels).
import { OBSERVED_MODE_LABEL, OBSERVED_SHELLS, FAR_SIDE_NOTE } from './sun-interior-projection.js?v=ins07';

const SPACE = ' ';
const group = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
/** '15.67 MK', '5 778 K'. */
export function formatKelvin(t) {
  return t >= 1e6 ? `${(t / 1e6).toFixed(2)} MK` : `${group(Math.round(t))} K`;
}
const SUP = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
/** 3 significant figures; powers of ten written as × 10ⁿ outside 0.01 .. 10 000. */
export function formatNumber(x, sig = 3) {
  if (x === 0) return '0';
  const e = Math.floor(Math.log10(Math.abs(x)));
  if (e >= -2 && e < 4) return String(Number(x.toPrecision(sig)));
  const m = Number((x / 10 ** e).toPrecision(sig));
  return `${m} × 10${String(e).split('').map((c) => SUP[c]).join('')}`;
}
const pct = (x, d = 1) => `${(x * 100).toFixed(d)}${SPACE}%`;
const rr = (r) => String(Number(r.toFixed(3)));

/** A column of the profile (L/Lsun = 4, m/Msun = 5) at r, linear between the profile's points (the JSON's own rule). */
export function profileColumn(points, column, r) {
  let i = 0;
  while (i < points.length - 2 && points[i + 1][0] < r) i += 1;
  const a = points[i]; const b = points[i + 1];
  const t = b[0] === a[0] ? 0 : (r - a[0]) / (b[0] - a[0]);
  return a[column] + (b[column] - a[column]) * Math.min(1, Math.max(0, t));
}
/** The smallest r where a column reaches `value` (linear between points), or null. */
export function profileRadiusWhere(points, column, value) {
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]; const b = points[i];
    if (a[column] < value && b[column] >= value) return a[0] + ((value - a[column]) / (b[column] - a[column])) * (b[0] - a[0]);
  }
  return null;
}

/** Rotation period (days) of an angular frequency Ω in nHz: 1 / (Ω × 10⁻⁹ Hz × 86 400 s). */
export const periodDays = (omegaNhz) => 1 / (omegaNhz * 1e-9 * 86_400);

/**
 * Which shell a click is on: the smallest shell on screen whose disc (exploded view) or annulus (to scale: rIn given)
 * holds the point, with a few pixels of grace. @returns {number|null} shell id
 */
export function pickShell(boxes, x, y, grace = 3) {
  let best = null;
  for (const b of boxes) {
    if (!b.visible) continue;
    const d = Math.hypot(x - b.x, y - b.y);
    if (d > b.r + grace || d < (b.rIn ?? 0) - grace) continue;
    if (!best || b.r < best.r) best = b;
  }
  return best ? best.id : null;
}

/**
 * The facts of the interior, from the JSON and the model.
 * @param {object} data the parsed sun-interior.json
 * @param {ReturnType<typeof import('./sun-interior-model.js').createSunInteriorModel>} model
 */
export function createInteriorFacts(data, model) {
  const points = data.profile.points;
  const modelS = data.source.modelS;
  const rot = data.rotation;
  const MODEL_S = Object.freeze({ ref: `${modelS.name}; ${modelS.citation}`, url: modelS.page });
  const HMI = Object.freeze({ ref: `${rot.source.series} (${rot.source.sets} sets of 72 days); ${rot.source.citation}`, url: rot.source.doc });
  const RADII = Object.freeze({ ref: `shell radii of the interior model; R☉ = ${group(Math.round(modelS.globals.R_cm / 1e5))} km (${modelS.name}; ${modelS.citation})`, url: modelS.page });
  const layers = new Map(model.layers().map((s) => [s.id, s]));
  const T = (r) => model.profileAt(r).T;
  const rho = (r) => model.profileAt(r).rho;
  const L = (r) => profileColumn(points, 4, r);
  const m = (r) => profileColumn(points, 5, r);
  const rSunKm = modelS.globals.R_cm / 1e5;
  const km = (dr) => `${group(Number((dr * rSunKm).toPrecision(3)))} km`;
  const shear = (r) => model.rotationAt(r, 0).omegaNhz - model.rotationAt(r, 60).omegaNhz;

  function sentences(s) {
    const out = [];
    const say = (text, computation, source) => out.push(Object.freeze({ kind: 'computed', text, computation, source }));
    if (s.id === 1) {
      const share = L(s.rOuter) / L(1);
      const half = profileRadiusWhere(points, 4, 0.5 * L(1));
      say(`About ${pct(share)} of the Sun's luminosity is produced here; half of it within r = ${rr(half)} R☉.`,
        `Model S, column L(r): L(${rr(s.rOuter)}) / L(1) = ${L(s.rOuter).toFixed(4)} / ${L(1).toFixed(4)} = ${pct(share)}; L(r) = 0.5 L☉ at r = ${rr(half)} (linear between profile points)`, MODEL_S);
      say(`It holds ${pct(m(s.rOuter) / m(1))} of the mass in ${pct(s.rOuter ** 3, 2)} of the volume.`,
        `Model S, column m(r): m(${rr(s.rOuter)}) / M☉ = ${m(s.rOuter).toFixed(4)}; volume share (${rr(s.rOuter)})³ = ${pct(s.rOuter ** 3, 2)}`, MODEL_S);
    } else if (s.id === 2) {
      const added = (L(s.rOuter) - L(s.rInner)) / L(1);
      say(`L(r), the energy crossing radius r each second, goes from ${L(s.rInner).toFixed(3)} L☉ to ${L(s.rOuter).toFixed(3)} L☉ here: only ${pct(added)} of the luminosity is added in this zone.`,
        `Model S, column L(r): L(${rr(s.rInner)}) = ${L(s.rInner).toFixed(4)}, L(${rr(s.rOuter)}) = ${L(s.rOuter).toFixed(4)} L☉; (${L(s.rOuter).toFixed(4)} − ${L(s.rInner).toFixed(4)}) / ${L(1).toFixed(4)} = ${pct(added)}`, MODEL_S);
      say(`Temperature falls from ${formatKelvin(T(s.rInner))} to ${formatKelvin(T(s.rOuter))} and density from ${formatNumber(rho(s.rInner))} to ${formatNumber(rho(s.rOuter))} g/cm³ (a factor ${formatNumber(rho(s.rInner) / rho(s.rOuter), 2)}).`,
        `Model S profile at r = ${rr(s.rInner)} and r = ${rr(s.rOuter)}: T, ρ (log interpolation between profile points)`, MODEL_S);
    } else if (s.id === 3) {
      const r0 = rot.validity.minR;
      const outer = rot.grid.r.filter((r) => r >= s.rOuter);
      const rMax = outer.reduce((a, r) => (shear(r) > shear(a) ? r : a), outer[0]);
      const f = (r) => shear(r).toFixed(1);
      say(`Across it the rotation passes from nearly rigid to differential: Ω(equator) − Ω(60°) is ${f(r0)} nHz at r = ${rr(r0)}, ${f(s.rInner)} nHz at r = ${rr(s.rInner)}, ${f(s.rOuter)} nHz at r = ${rr(s.rOuter)} and at most ${f(rMax)} nHz at r = ${rr(rMax)}.`,
        `HMI rotation (mean of ${rot.source.sets} inversions): Ω(r, 0°) − Ω(r, 60°) at r = ${[r0, s.rInner, s.rOuter, rMax].map(rr).join(', ')}; ${rr(r0)} R☉ is the lowest resolved radius`, HMI);
    } else if (s.id === 4) {
      const drop = T(s.rInner) - T(1);
      let z = 0.05;
      while (z < 1 && (T(1 - z) - T(1)) / drop < 0.5) z = Math.round((z + 0.05) * 100) / 100;
      const share = (T(1 - z) - T(1)) / drop;
      say(`Temperature drops from ${formatKelvin(T(s.rInner))} at r = ${rr(s.rInner)} to ${formatKelvin(T(1))} at r = 1; ${pct(share, 0)} of that drop occurs in the outermost ${rr(z)} R☉ (r = ${rr(1 - z)} to 1).`,
        `Model S: (T(${rr(1 - z)}) − T(1)) / (T(${rr(s.rInner)}) − T(1)) = (${formatKelvin(T(1 - z))} − ${formatKelvin(T(1))}) / (${formatKelvin(T(s.rInner))} − ${formatKelvin(T(1))}) = ${pct(share, 0)}; the outer layer is the thinnest multiple of 0.05 R☉ holding at least half the drop`, MODEL_S);
      say(`It holds ${pct(1 - m(s.rInner) / m(1))} of the mass in ${pct(1 - s.rInner ** 3)} of the volume.`,
        `Model S, column m(r): 1 − m(${rr(s.rInner)}) / M☉ = 1 − ${m(s.rInner).toFixed(4)}; volume share 1 − (${rr(s.rInner)})³`, MODEL_S);
    } else if (s.id === 5) {
      const p = model.profileAt(1);
      say(`Model S ends here: T = ${formatKelvin(p.T)}, ρ = ${formatNumber(p.rho)} g/cm³, P = ${formatNumber(p.P)} dyn/cm²; the nominal effective temperature is ${group(data.layers.photosphere.Teff)} K.`,
        `Model S profile at r = 1; Teff: ${data.layers.photosphere.source} (as written in the JSON)`, MODEL_S);
    } else if (s.id === 6) {
      say(`The shell is ${rr(s.rOuter - s.rInner)} R☉ = ${km(s.rOuter - s.rInner)} thick: ${pct((s.rOuter - s.rInner) / s.rOuter, 1)} of its radius.`,
        `(${rr(s.rOuter)} − ${rr(s.rInner)}) × ${group(Math.round(rSunKm))} km`, RADII);
    } else if (s.id === 7 || s.id === 8) {
      say(`Its image reaches ${rr(s.rOuter)} R☉, ${km(s.rOuter - 1)} above the photosphere.`,
        `(${rr(s.rOuter)} − 1) × ${group(Math.round(rSunKm))} km`, RADII);
    } else if (s.id === 9) {
      say(`The field spans r = ${rr(s.rInner)} to ${rr(s.rOuter)} R☉: ${km(s.rInner - 1)} to ${km(s.rOuter - 1)} above the photosphere.`,
        `(${rr(s.rInner)} − 1) and (${rr(s.rOuter)} − 1) × ${group(Math.round(rSunKm))} km`, RADII);
    }
    return out;
  }

  /**
   * The panel of a shell.
   * @param {number} id
   * @param {{ observed?: object, observedText?: string, instrument?: object }} context the INS-03 result of an observed
   *   shell (status, observedAt, wavelength, filter), its INS-03 line and its instrument (shellInstrument)
   */
  /**
   * INS-05: the rotation of a computed layer, at the middle of its resolved part: Ω at the equator and at 60° (nHz, the
   * model's rotationAt) and the periods 1 / (Ω · 86 400 s); "not resolved" where the inversion gives nothing.
   * @returns {{ r: number|null, rows: Array<[string, string|object]> }}
   */
  function rotationRows(s) {
    const minR = rot.validity.minR;
    const r0 = Math.max(s.rInner, minR);
    if (r0 >= s.rOuter) return { r: null, rows: [['Rotation', `not resolved (r < ${minR} R☉: the inversions give no rotation there)`], ['Rotation source', HMI]] };
    const r = (r0 + s.rOuter) / 2;
    const where = r0 > s.rInner ? `r = ${rr(r)}, middle of the resolved part` : `r = ${rr(r)}, mid-layer`;
    const at = (lat) => {
      const o = model.rotationAt(r, lat);
      return o.valid ? `${o.omegaNhz.toFixed(1)} nHz · sidereal period ${periodDays(o.omegaNhz).toFixed(1)} days` : 'not resolved';
    };
    return { r, rows: [['Ω at the equator', `${at(0)} (${where})`], ['Ω at 60°', `${at(60)} (${where})`], ['Period', 'sidereal (relative to the stars): 1 / (Ω × 86 400 s)'], ['Rotation source', HMI]] };
  }

  function shell(id, { observed = null, observedText = '', instrument = null, rotation = false } = {}) {
    const s = layers.get(id);
    if (!s) return null;
    const rows = [];
    rows.push(['Radius', s.rInner === s.rOuter ? `${rr(s.rOuter)} R☉` : `${rr(s.rInner)}–${rr(s.rOuter)} R☉`]);
    const t = s.temperatureK;
    rows.push(['Temperature', t === null ? 'white light (no temperature)' : Array.isArray(t) ? `${formatKelvin(t[0])} → ${formatKelvin(t[1])} (${s.temperatureNote})` : `${formatKelvin(t)} (${s.temperatureNote})`]);
    rows.push(['Provenance', s.provenance]);
    if (s.provenance === 'COMPUTED') {
      const mid = (s.rInner + s.rOuter) / 2;
      [['inner edge', s.rInner], ['mid-layer', mid], ['outer edge', s.rOuter]].forEach(([where, r]) => {
        const p = model.profileAt(r);
        rows.push([`r = ${rr(r)} (${where})`, `ρ = ${formatNumber(p.rho)} g/cm³ · P = ${formatNumber(p.P)} dyn/cm²`]);
      });
      rows.push(['Source', MODEL_S]);
      if (rotation) rows.push(...rotationRows(s).rows);
    } else {
      const mode = OBSERVED_SHELLS[id]?.mode;
      rows.push(['Instrument', instrument ? `${instrument.instrument} · ${instrument.label}` : s.source]);
      const wave = observed?.wavelength ? `${observed.wavelength} Å (image header)` : id === 9 ? `white light${observed?.filter ? ` · filter ${observed.filter} (image header)` : ''}` : 'not loaded';
      rows.push(['Wavelength', wave]);
      rows.push(['Image', observedText || 'loading the image…']);
      rows.push(['Shown as', mode === 'ring' ? OBSERVED_MODE_LABEL.ring : `${OBSERVED_MODE_LABEL[mode]} · ${FAR_SIDE_NOTE}`]);
    }
    return Object.freeze({ id, name: s.name, tag: s.provenance, rows, sentences: sentences(s) });
  }

  return Object.freeze({ shell, rotationRows: (id) => rotationRows(layers.get(id)), sources: Object.freeze({ MODEL_S, HMI, RADII }) });
}
