// INS-06: the registry of the textures of "Inside the Sun" and the physical quantities that drive them. Pure: no DOM, no
// three.js, no network. The drawing is in sun-interior-overlays.js, which refuses a texture that is not registered here.
//
// The rule: every texture is driven by a quantity of src/sun/data/sun-interior.json and has a tag and a sentence that says
// what drives it. What carries no data (where a streak or a cell lies, how the cells move) is said in the sentence too.
import { formatNumber, profileColumn } from './sun-interior-facts.js?v=ins07';

/**
 * Constants of the Model S file itself (records 6-8 of fgong.l5bi.d.15, whose sha256 is in the JSON):
 * glob(6) = α = l/H_p, the mixing-length parameter (defined in the GONG format notes, source.modelS.formatNotes);
 * glob(15) = the gravitational constant of the model (cgs; the notes list this slot as unused, the file fills it).
 */
export const MODEL_S_ALPHA = 1.990493515;
export const MODEL_S_G = 6.67232e-8;

/** INS-06b: the light of the core: its thermal colour x (1 + g e), e = (dL/dV) / (dL/dV at the centre). g is a display choice. */
export const CORE_LIGHT = Object.freeze({ g: 0.6 });
/**
 * INS-06b: the textures modulate the light of the local thermal colour (linear light x a factor, the same for the three
 * channels); none has a colour of its own. Lines: `lift` brighter as displayed, at `opacity`; streaks: up to `lift` more
 * light where the shear is largest; cells: `centre` more light in the middle, `lane` less between them. Display choices.
 */
export const TEXTURE_LIGHT = Object.freeze({
  line: Object.freeze({ lift: 0.15, opacity: 0.3 }), streak: Object.freeze({ lift: 0.45 }), cell: Object.freeze({ centre: 0.16, lane: 0.28 }),
});
/** The factors of linear light the overlays draw at full strength. */
export const LIGHT_FACTORS = Object.freeze({
  line: 1 + TEXTURE_LIGHT.line.opacity * ((1 + TEXTURE_LIGHT.line.lift) ** 2.2 - 1),
  streak: 1 + TEXTURE_LIGHT.streak.lift,
  cellCentre: 1 + TEXTURE_LIGHT.cell.centre,
  cellLane: 1 - TEXTURE_LIGHT.cell.lane,
});
/** The smallest cell drawn (CSS px): smaller ones are enlarged to it, and the sentence says so. */
export const MIN_CELL_PX = 4;
export const MAX_CELL_LAYERS = 24;

/**
 * Energy released per volume, dL/dV = (dL/dr) / (4π r²), in erg cm⁻³ s⁻¹: between two points of the profile the shell's
 * ΔL over its volume; log-interpolated between the shells' middles, A - B r² at the centre (even in r).
 */
export function createEmissivity(data) {
  const points = data.profile.points;
  const { R_cm: R, L_erg_s: L } = data.source.modelS.globals;
  const mids = [];
  for (let i = 1; i < points.length && points[i - 1][0] < 0.4; i += 1) {
    const a = points[i - 1]; const b = points[i];
    const value = ((b[4] - a[4]) * L) / ((4 / 3) * Math.PI * (b[0] ** 3 - a[0] ** 3) * R ** 3);
    if (!(value > 0)) break; // L(r) is flat from here on: nothing is released
    mids.push([(a[0] + b[0]) / 2, value]);
  }
  const [[r1, e1], [r2, e2]] = mids;
  const B = (e1 - e2) / (r2 * r2 - r1 * r1);
  const centre = e1 + B * r1 * r1;
  const at = (r) => {
    if (r <= r1) return centre - B * r * r;
    for (let i = 1; i < mids.length; i += 1) {
      const [ra, ea] = mids[i - 1]; const [rb, eb] = mids[i];
      if (r <= rb) return Math.exp(Math.log(ea) + (Math.log(eb) - Math.log(ea)) * ((r - ra) / (rb - ra)));
    }
    return 0;
  };
  return Object.freeze({ at, centre, relative: (r) => at(r) / centre });
}
/** The factor on the thermal colour of the core at r: never below 1. */
export const coreBrightness = (emissivity, r) => 1 + CORE_LIGHT.g * emissivity.relative(r);

/** Radii where ρ = ρ_c / 2^k (k = 1, 2, ...) up to rMax, by bisection on the model's own profile. */
export function isodensityRadii(model, rMax) {
  const centre = model.profileAt(0).rho;
  const out = [];
  for (let k = 1; k < 40; k += 1) {
    const target = centre / 2 ** k;
    if (model.profileAt(rMax).rho > target) break;
    let lo = 0; let hi = rMax;
    for (let i = 0; i < 60; i += 1) { const mid = (lo + hi) / 2; if (model.profileAt(mid).rho > target) lo = mid; else hi = mid; }
    out.push(Object.freeze({ k, rho: target, r: (lo + hi) / 2 }));
  }
  return out;
}

/** The shear of the tachocline by latitude: ΔΩ between its edges (nHz) and |∂Ω/∂r| relative to its resolved maximum. */
export function tachoclineShear(data, model, rInner, rOuter) {
  const rows = data.rotation.grid.latDeg.map((lat) => {
    const a = model.rotationAt(rInner, lat); const b = model.rotationAt(rOuter, lat);
    const valid = a.valid && b.valid;
    const deltaNhz = valid ? b.omegaNhz - a.omegaNhz : 0;
    return { lat, valid, deltaNhz, gradient: Math.abs(deltaNhz) / (rOuter - rInner) };
  });
  const max = Math.max(...rows.map((r) => r.gradient));
  return Object.freeze({ maxGradient: max, rows: Object.freeze(rows.map((r) => Object.freeze({ ...r, strength: r.gradient / max }))) });
}
/** Longitude (rad) a streak has slid by after `seconds` of screen time at N days per second: the difference of rotation. */
export const streakSlide = (deltaNhz, seconds, daysPerSecond) => 2 * Math.PI * deltaNhz * 1e-9 * seconds * daysPerSecond * 86_400;

/** Pressure scale height H_p = P / (ρ g), g = G m(r) / r², in cm (cgs, Model S). */
export function pressureScaleHeight(data, model, r) {
  const { M_g: M, R_cm: R } = data.source.modelS.globals;
  const p = model.profileAt(r);
  const g = (MODEL_S_G * M * profileColumn(data.profile.points, 5, r)) / (r * R) ** 2;
  return p.P / (p.rho * g);
}

/**
 * The layers of cells from rInner to rOuter (R☉): each as thick as a cell, k x H_p at its own middle, or `minCell`
 * where that is too small to be seen. @returns {Array<{ r0: number, r1: number, size: number, enlarged: boolean }>}
 */
export function convectionLayers(sizeAt, rInner, rOuter, minCell) {
  const out = [];
  const floor = Math.max(minCell, (rOuter - rInner) / (MAX_CELL_LAYERS - 2));
  let r = rInner;
  while (r < rOuter - 1e-9 && out.length < MAX_CELL_LAYERS) {
    let size = sizeAt(r);
    for (let i = 0; i < 12; i += 1) size = sizeAt(Math.min(rOuter, r + size / 2));
    const enlarged = size < floor;
    if (enlarged) size = floor;
    if (rOuter - r - size < size / 2) { // the rest is less than half a cell: this layer ends at the surface
      out.push({ r0: r, r1: rOuter, size: rOuter - r, enlarged });
      break;
    }
    out.push({ r0: r, r1: r + size, size, enlarged });
    r += size;
  }
  return out;
}

const rr = (r) => String(Number(r.toFixed(3)));
const group = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/**
 * The registry: { id, shell, driver: { quantity, formula }, tag, sentence, modes } per texture, and the numbers the
 * drawing uses, from the same functions (`drive`).
 * @param {object} data sun-interior.json @param {object} model createSunInteriorModel(data)
 * @param {{ animated?: boolean }} options animated: the cells move (desktop); the sentence says what is drawn
 */
export function createTextureRegistry(data, model, { animated = false } = {}) {
  const [core, radiative, tachocline, convection] = model.layers();
  const R = data.source.modelS.globals.R_cm;
  const emissivity = createEmissivity(data);
  const rings = isodensityRadii(model, radiative.rOuter);
  const shear = tachoclineShear(data, model, tachocline.rInner, tachocline.rOuter);
  const resolved = shear.rows.filter((r) => r.valid);
  const weakest = resolved.reduce((a, r) => (r.gradient < a.gradient ? r : a));
  const strongest = resolved.reduce((a, r) => (r.gradient > a.gradient ? r : a));
  const cellSizeAt = (r) => (MODEL_S_ALPHA * pressureScaleHeight(data, model, r)) / R;
  const km = (r) => group(Number((pressureScaleHeight(data, model, r) / 1e5).toPrecision(3)));
  const radii = (s) => rings.filter((x) => x.r > s.rInner && x.r <= s.rOuter);
  const isodensity = (id, s) => ({
    id, shell: s.id, modes: ['temperature', 'rotation'], tag: 'COMPUTED',
    driver: { quantity: 'density ρ(r), Model S', formula: `ρ(r) = ρ_c / 2^k: r = ${radii(s).map((x) => rr(x.r)).join(', ')} R☉` },
    sentence: 'Lines of equal density, every factor of 2 (Model S).',
  });
  const entries = [
    {
      id: 'core-emissivity', shell: core.id, modes: ['temperature'], tag: 'COMPUTED',
      driver: { quantity: 'energy released per volume, dL/dV (Model S)', formula: `dL/dV = (dL/dr) / (4π r²); brightness = 1 + ${CORE_LIGHT.g} × dL/dV ÷ its value at the centre` },
      sentence: `The brightness follows the energy released per volume: ${formatNumber(emissivity.centre)} erg/cm³ each second at the centre, ${(emissivity.relative(core.rOuter) * 100).toFixed(1)} % of that at r = ${rr(core.rOuter)} R☉. The hue stays that of the temperature.`,
    },
    isodensity('isodensity-core', core),
    isodensity('isodensity-radiative', radiative),
    {
      id: 'tachocline-shear', shell: tachocline.id, modes: ['temperature', 'rotation'], tag: 'COMPUTED · from measurements',
      driver: { quantity: 'rotation shear |∂Ω/∂r| (HMI inversions)', formula: `|Ω(${rr(tachocline.rOuter)}) − Ω(${rr(tachocline.rInner)})| / ${rr(tachocline.rOuter - tachocline.rInner)} R☉ at each latitude; at most ${Math.round(shear.maxGradient)} nHz per R☉ (${strongest.lat}°)` },
      sentence: `Streaks along the direction of rotation, as strong as the shear |∂Ω/∂r| between ${rr(tachocline.rInner)} and ${rr(tachocline.rOuter)} R☉ at their latitude: weakest near ${weakest.lat}°, strongest at ${strongest.lat}°, none above (not resolved). Seen end-on on the cut. Where each streak begins carries no data.`,
      rotationSentence: `They slide at the difference of rotation across the layer, Ω(${rr(tachocline.rOuter)}) − Ω(${rr(tachocline.rInner)}), speeded up as the HUD says.`,
    },
    {
      id: 'convection-cells', shell: convection.id, modes: ['temperature'], tag: animated ? 'SIMULATED · motion: STYLISATION' : 'SIMULATED',
      driver: { quantity: 'pressure scale height H_p(r) (Model S)', formula: `cell size = α H_p; H_p = P / (ρ g), g = G m(r) / r²; α = ${MODEL_S_ALPHA.toFixed(3)}, the mixing-length parameter in the Model S file` },
      sentence: `Cells as large as the mixing length, α × the pressure scale height: H_p falls from ${km(convection.rInner)} km at r = ${rr(convection.rInner)} to ${km(1)} km at the surface; smallest cells enlarged to stay visible. A procedural pattern, not the output of a simulation${animated ? '; motion stylised, not measured velocities' : ''}; bright centres and dark lanes follow the observed look of granulation; the pattern itself is procedural.`,
    },
  ].map((e) => Object.freeze({ ...e, driver: Object.freeze(e.driver), modes: Object.freeze(e.modes) }));
  const byId = new Map(entries.map((e) => [e.id, e]));
  return Object.freeze({
    entries: Object.freeze(entries),
    get(id) { const e = byId.get(id); if (!e) throw new Error(`sun-interior: texture "${id}" is not in the registry`); return e; },
    /** What the panel says about the textures of a shell, in a colour mode. */
    ofShell: (shell, mode = 'temperature') => entries.filter((e) => e.shell === shell && e.modes.includes(mode))
      .map((e) => ({ id: e.id, tag: e.tag, driver: e.driver, sentence: mode === 'rotation' && e.rotationSentence ? `${e.sentence} ${e.rotationSentence}` : e.sentence })),
    drive: Object.freeze({ emissivity, rings, ringsOf: radii, shear, maxLatDeg: data.rotation.validity.maxLatDeg, cellSizeAt }),
  });
}
