// COS-V2-13: what the panel of a star says ("the star as a prism", docs/design/cosmos-v2/Prism.dc.html): its light split into bands, each
// with its certainty. Pure (no DOM, no request): every value comes from the data given; a band without data says what is missing and why.
// The certainties, and how a band is drawn: measured (solid), computed (a fine line), predicted (diffuse), reported (measured by others: a
// pale solid), convention (an outline), missing (a dashed outline).
// COS-V2-16: a line may carry `how` (DERIVED below: how its values were computed, with the inputs) and `measured` (its value is not computed, and its source).
import { brightnessLine } from '../engine/select.js';
import { CERTAINTY as DRAWN } from '../engine/math.js';
import { DUST_SOURCE, agOf, dustLines, intrinsicOf } from '../engine/dust.js';
import { distanceOf, short32, statisticalDistance } from '../engine/star-raw.js';
import { COLOUR_RULE, colourChoice, temperatureDoubt } from '../engine/tiles.js';
import { relationTeff } from '../../cosmos/cosmos-data.js';
import { alsoOf, shownPlanet, titleOf } from './names.js';
import { HOST_MATCH, disputedDistance, formatDistance, formatPeriod } from '../../cosmos/cosmos-star.js';
import { GALAXY_WARNING, escapeText, publishedText } from '../../cosmos/cosmos-motion.js';
import { beyondTable } from '../../cosmos/cosmos-colour.js';
import { LY_PER_PC, decimalYear, yearWords } from './rings.js';

const thousands = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const kelvin = (t) => `${thousands(Math.round(t / 10) * 10)} K`;
const inYears = (y) => (y >= 1e6 ? `${(y / 1e6).toFixed(2)} million years` : `${thousands(Math.round(y / 100) * 100)} years`);
// ---- The values that are computed, not measured (COS-V2-16), each in one place: the formula, the inputs with their sources, what is assumed, and the
// function. The bands show the value that comes out of here and the panel explains it with the same inputs ("How was this computed?"), so the two
// cannot say different things. In this file and not in one of its own: one more small file before the first picture delays it by some 50 ms at 50 Mbps.
//   A value: { id, title, formula, inputs: [{ key, label, value (a number, as it goes in), unit, source }], assumptions, value (a number, or a list), text }.
export const MEASURED = 'Measured, not computed.';
/** pc a year for 1 km/s (IAU: the parsec and the Julian year). */
export const PC_PER_YEAR = 1.0227121650537077e-6;
const kmsWords = (v) => `${v < 100 ? v.toFixed(1) : v.toFixed(0)} km/s`;
const f4 = (v) => short32(Math.fround(v)); // a value kept in 32 bits, as short as it can be written

/** Every computed value: compute(inputs by key) -> value; format(value, inputs) -> the words of the panel. */
export const DERIVED = Object.freeze({
  distance: { title: 'Distance', formula: 'distance (pc) = 1000 / parallax (mas); 1 pc = 3.26156 light-years', compute: (v) => 1000 / v.parallax, format: (d) => `${d.toFixed(2)} pc`,
    assumptions: ['The published parallax is used as it is: no zero-point correction.'] },
  interval: { title: '68 % interval', formula: 'from 1000 / (parallax + error) to 1000 / (parallax − error)', compute: (v) => [1000 / (v.parallax + v.error), v.error < v.parallax ? 1000 / (v.parallax - v.error) : null], format: ([a, b]) => (b === null ? `from ${a.toFixed(1)} pc, no far end` : formatDistance({ dist16: a, dist50: (a + b) / 2, dist84: b }).interval),
    assumptions: ['The error is the published one; the true parallax is within it in 68 % of cases.', 'If the parallax minus its error is not above 0, there is no far end.'] },
  // COS-V2-18: the distance of a star from Gaia, from its parallax and from how the stars in its direction are spread in distance
  distanceStat: { title: 'Distance', formula: 'the middle (50 %) of P(r) ∝ exp(−(parallax − bias − 1000/r)² / (2 error²)) × r^β × exp(−(r/L)^α), r in pc; 1 pc = 3.26156 light-years', compute: (v) => statisticalDistance(v).dist50, format: (d) => `${d.toFixed(2)} pc`,
    assumptions: ['The parallax alone, as 1000 / parallax, would put the star too far or too near on average. So we correct its known bias and weigh every distance by how many stars Gaia should see there.', 'α, β and L describe the stars in this direction of the sky: Malhan & Bailer-Jones 2026 (arXiv:2612.23146). The method: Bailer-Jones et al. 2021. Our own calculation.'] },
  intervalStat: { title: '68 % interval', formula: 'the distances with 16 % and 84 % of P(r) below them', compute: (v) => { const d = statisticalDistance(v); return [d.dist16, d.dist84]; }, format: ([a, b]) => formatDistance({ dist16: a, dist50: (a + b) / 2, dist84: b }).interval,
    assumptions: ['The error is the published one; the real error of a faint star can be larger.'] },
  age: { title: 'Age of the light', formula: 'year = today − distance (pc) × 3.26156', compute: (v) => Math.floor(v.today - v.distance * LY_PER_PC), format: (y) => yearWords(y), assumptions: ['Light crosses one light-year in one year.', 'The interval is that of the distance.'] },
  temperature: { title: 'Temperature', formula: 'colour without dust, then a straight line between the two nearest rows of a table of colours and temperatures',
    compute: (v) => relationTeff([[v.colourA, v.kelvinA], [v.colourB, v.kelvinB]], v.ag > 0 ? intrinsicOf(v.colour, v.ag, v.absG).x0 : v.colour), format: kelvin,
    assumptions: ['The table is for ordinary (dwarf) stars; for giants and supergiants it is less exact.'] },
  dust: { title: 'Dust on the way', formula: 'A_G = k(colour without dust, A₀) × A₀; k: the Gaia EDR3 extinction law', compute: (v) => agOf(v.colour, v.a0, v.absG), format: (a) => `${a < 0.005 ? a.toFixed(3) : a.toFixed(2)} mag`,
    assumptions: ['A₀ is the dust of the 3D map summed from the Sun to the star. This page keeps A_G, in steps; A₀ is worked back from it.'] },
  dustKept: { title: 'Dust on the way', formula: 'A_G = k(colour without dust, A₀) × A₀; k: the Gaia EDR3 extinction law', compute: (v) => v.ag, format: (a) => `${a < 0.005 ? a.toFixed(3) : a.toFixed(2)} mag`,
    assumptions: ['No Gaia colour is known: it was worked out for the usual colour of a star this bright. This page keeps only the result.'] },
  radial: { title: 'Along the line of sight', formula: 'velocity · direction = vx·dx + vy·dy + vz·dz', compute: (v) => v.vx * v.dx + v.vy * v.dy + v.vz * v.dz, format: (r) => kmsWords(Math.abs(r)), assumptions: ['Negative: coming nearer.'] },
  speed: { title: 'Speed through space', formula: 'speed = √(vx² + vy² + vz²)', compute: (v) => Math.hypot(v.vx, v.vy, v.vz), format: kmsWords, assumptions: ['Relative to the Sun, along the axes of the Galaxy.'] },
  skySpeed: { title: 'Speed across the sky', formula: 'speed = √(vx² + vy² + vz²)', compute: (v) => Math.hypot(v.vx, v.vy, v.vz), format: kmsWords, assumptions: ['Relative to the Sun. The part along the line of sight is not measured, so it is not in it.'] },
  encounter: { title: 'Closest to the Sun', formula: 't = −(r · v) / v²; distance = |r + v t|', compute(v) { const r = [v.x, v.y, v.z]; const w = [v.vx, v.vy, v.vz].map((c) => c * PC_PER_YEAR); const t = -r.reduce((s, c, i) => s + c * w[i], 0) / w.reduce((s, c) => s + c * c, 0); return [Math.hypot(...r.map((c, i) => c + w[i] * t)), t]; },
    format: ([pc, years]) => `${pc.toFixed(pc < 0.1 ? 3 : 2)} pc in about ${inYears(years)}`, assumptions: ['A straight line at constant speed: the pull of the Galaxy is ignored.'] },
  sun: { title: 'The Sun seen from there', formula: 'G = M_G of the Sun + 5 log₁₀(distance / 10 pc)', compute: (v) => v.sunAbsG + 5 * Math.log10(v.distance / 10), format: (g) => `G ${g.toFixed(1)}`, assumptions: ['The dust on the way is not counted: with it the Sun would look fainter.'] },
});
/** One value with its explanation. inputs: rows as above; more: assumptions of this star. */
export function derive(id, inputs, { more = [], text = null, title = null } = {}) {
  const d = DERIVED[id]; const value = d.compute(Object.fromEntries(inputs.map((x) => [x.key, x.value]))); return { id, title: title ?? d.title, formula: d.formula, inputs, assumptions: [...d.assumptions, ...more], value, text: text ?? d.format(value) };
}

// ---- The rows of inputs.
const row = (key, label, value, unit, source) => ({ key, label, value, unit, source });
export const parallaxRow = (raw, source) => row('parallax', 'Parallax', raw.parallax, 'mas', source);
export const errorRow = (raw, source) => row('error', 'Error of the parallax', f4(raw.parallaxError), 'mas', source);
/** COS-V2-18: the inputs of the statistical distance. */
export const statRows = (raw, source) => { const law = 'Malhan & Bailer-Jones 2026, for this direction'; const p = raw.prior; return [parallaxRow(raw, source), errorRow(raw, source), row('bias', 'Bias of the parallax', p.bias === null ? 0 : f4(p.bias), 'mas', p.bias === null ? 'Gaia DR4 gives none for this star' : 'Gaia DR4 tentative_parallax_bias'), row('alpha', 'α (how fast stars thin out far away)', f4(p.alpha), '', law), row('beta', 'β (how fast they grow in number nearby)', f4(p.beta), '', law), row('L', 'L (the scale)', f4(p.L), 'pc', law)]; };
export const distanceRow = (pc, label = 'Distance') => row('distance', label, pc, 'pc', 'computed: see Distance');
export const todayRow = (year) => row('today', 'Today', year, 'year', 'the clock of this device');
/** The colour, the dust and the two rows of the table on both sides of the colour. used: the colour that goes into the table. */
export function temperatureRows({ colour, name, source, ag, absG, points, used, citation }) {
  let i = 1; while (points[i][0] < used) i += 1; const [a, b] = [points[i - 1], points[i]]; const table = citation; // as relationTeff finds them
  return [row('colour', `Colour ${name}`, colour, 'mag', source), ...(ag === null ? [] : [row('ag', 'Dust A_G', ag, 'mag', `computed; ${DUST_SOURCE}`), row('absG', 'Absolute magnitude M_G', absG, 'mag', 'computed from G and the distance; it chooses the branch of the dust law')]),
    row('colourA', 'Table, row before: colour', a[0], 'mag', table), row('kelvinA', 'Table, row before: temperature', a[1], 'K', table), row('colourB', 'Table, row after: colour', b[0], 'mag', table), row('kelvinB', 'Table, row after: temperature', b[1], 'K', table)];
}
export const dustRows = ({ colour, ag, absG, source }) => [row('colour', 'Colour BP−RP', colour, 'mag', source), row('a0', 'Dust on the way A₀', intrinsicOf(colour, ag, absG).a0, 'mag', DUST_SOURCE), row('absG', 'Absolute magnitude M_G', absG, 'mag', 'computed from G and the distance; it chooses the branch of the dust law')];
export const dustKeptRows = (ag) => [row('ag', 'Dust A_G', ag, 'mag', `computed; ${DUST_SOURCE}`)];
export const velocityRows = (velocity, source) => ['vx', 'vy', 'vz'].map((k, i) => row(k, `Velocity ${k[1]} (galactic)`, f4(velocity[i]), 'km/s', source));
export const directionRows = (direction) => ['dx', 'dy', 'dz'].map((k, i) => row(k, `Direction ${k[1]} (galactic)`, direction[i], '', 'computed from the position'));
export const placeRows = (place, source) => ['x', 'y', 'z'].map((k, i) => row(k, `Place ${k} (galactic)`, place[i], 'pc', source));
export const sunRow = (sun) => row('sunAbsG', 'M_G of the Sun', sun.absG, 'mag', 'Casagrande et al. 2021 (Gaia EDR3 system)');
/** The place (pc, galactic axes) of published values, at 1000 / parallax: as the velocities of v1, which were worked out with it. matrix: ICRS -> galactic. */
export function placeFrom(raw, matrix) { const a = (raw.ra * Math.PI) / 180; const d = (raw.dec * Math.PI) / 180; const u = [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)]; return matrix.map((m) => (1000 / raw.parallax) * (m[0] * u[0] + m[1] * u[1] + m[2] * u[2])); }
/** A number as the panel writes an input: every digit that matters. */
export const inputWords = (v) => (Number.isInteger(v) ? String(v) : String(Number(v.toPrecision(10)))).replace(/^-/, '−');
/** ... and read back. */
export const readInput = (s) => Number(s.replace(/^−/, '-'));

// ---- The bands.
export const CERTAINTY = Object.freeze({
  measured: 'measured', computed: 'computed', predicted: 'predicted', reported: 'measured by others', convention: 'a convention', missing: 'no data',
});
export const HOW_DRAWN = 'Each band is drawn as sure as it is: solid for what is measured, a fine line for what we compute, diffuse for what we predict, an outline for names and conventions, dashed where there are no data.';
/** Below this temperature from the colour, Gaia's own estimate is said to be unreliable (docs/cosmos-dust-validation.md, COS-V2-08a). */
export const COOL_K = 4000;
/** How far the data of v1 go: the names, the planets, the velocities and Gaia's temperatures. */
export const V1_PC = 100;
/** A published value and its error, to the third digit of the error (the full values are in the raw data). */
const withError = (v, e) => { if (e === null) return `${v}`; const d = Math.min(12, Math.max(0, 2 - Math.floor(Math.log10(e)))); return `${Number(v.toFixed(d))} ± ${Number(e.toFixed(d))}`; };
const kms = (v) => (v < 10 ? v.toFixed(1) : v < 100 ? v.toFixed(1) : v.toFixed(0));

export { distanceOf };

const minus = (text) => text.replace('-', '−');
/**
 * COS-V2-17: the temperature from the colour, by the rule of engine/tiles.js (colourChoice, temperatureDoubt): { kelvin (null: none, or uncertain), ordinary (that of an ordinary star of this
 * colour, null outside the table), doubt (why it is uncertain, or null), from: 'bpRp' | 'bV' | null, colour, corrected (the colour without the dust, null: not corrected), unused (Gaia's colour,
 * when it is not the one used) and whyUnused, warning, why (there is none), rows (for "How was this computed?") }.
 */
export function temperatureOf({ raw, dust, absG, entry, bV, relations, incomplete = null }) {
  const hip = bV ?? entry?.bV ?? null; let pick = colourChoice({ g: raw.g, bpRp: raw.bpRp, bV: hip }); const has = Boolean(dust) && dust.ag !== null && absG !== null; const m = absG === null ? null : absG - (has ? dust.ag : 0);
  if (pick.from === null) return { kelvin: null, ordinary: null, doubt: null, from: null, colour: null, corrected: null, unused: null, why: 'no colour of this star is in the data' };
  let corrected = pick.from === 'bpRp' && dust && dust.ag !== null ? intrinsicOf(pick.colour, dust.ag, absG).x0 : null; let t = relationTeff(relations[pick.from].points, corrected ?? pick.colour);
  if (t === null && pick.from === 'bpRp' && hip !== null && relationTeff(relations.bV.points, hip) !== null) { pick = { from: 'bV', colour: hip, why: 'range' }; corrected = null; t = relationTeff(relations.bV.points, hip); } // blue enough to leave the table once the dust is taken away
  const { from, colour } = pick; const used = corrected ?? colour; const common = { from, colour, corrected, unused: from === 'bV' ? raw.bpRp : null, whyUnused: pick.why, warning: null };
  if (t === null) { const [a, b] = from === 'bpRp' ? relations.bpRp.rangeBpRp : [relations.bV.points[0][0], relations.bV.points.at(-1)[0]]; const beyond = beyondTable(relations[from].points, used); return { ...common, kelvin: null, ordinary: null, doubt: null, beyond, why: `its colour (${from === 'bpRp' ? 'BP−RP' : 'B−V'} ${minus(used.toFixed(2))}${corrected === null ? '' : ' without the dust'}) is beyond the table of colours and temperatures, which ends at ${minus(String(beyond === 'redder' ? b : a))}, so no temperature is given. It is drawn with the colour of that end` }; }
  const doubt = temperatureDoubt({ from, colour: used, absG: m }) ?? (from === 'bpRp' && raw.colourUnsure ? 'colour' : null); const rows = { colour, name: from === 'bpRp' ? 'BP−RP' : 'B−V', ag: corrected === null ? null : dust.ag, absG, points: relations[from].points, used };
  const warning = from === 'bV' && incomplete && /^V-I /.test(incomplete.reason ?? '') && Number.isFinite(entry?.vI) ? `Its other colour (V−I ${entry.vI}) is that of a far redder, cooler star: this temperature is not reliable.` : null;
  return { ...common, kelvin: doubt ? null : t, ordinary: t, doubt, warning, rows };
}
/** Why a temperature is uncertain, with how far the published temperatures (PASTEL) are from it for stars of that kind (docs/cosmos-v2-colour.md). */
export const DOUBT_WORDS = Object.freeze({
  luminous: 'This star is far more luminous than those of the table; for such stars the number is off by 14 % or more in half of the cases, by more than 45 % in one of six',
  hot: 'This star is hot and more luminous than those of the table; for such stars the number is off by 10 % or more in half of the cases, by more than 25 % in one of six',
  red: 'For a star this red B−V hardly changes with the temperature; the number is off by 13 % or more in half of the cases',
  distance: 'Without a distance it is not known what kind of star it is',
  colour: 'Colour uncertain: the star is faint, or the light of others falls on it, so Gaia’s BP and RP do not agree with its G or are too weak. The true temperature may be quite different',
});

function lightBand({ temperature: t, spectrum, spectraMeta, v1, v1Meta, entry, missingSpectrum, incomplete, facts, source, relations, away }) {
  const lines = []; const gaia = v1 && v1.teff !== null && v1Meta.teffSources[v1.teffSource] === 'Gaia DR4 teff' ? v1.teff : null;
  if (t.ordinary !== null) {
    const colour = t.from === 'bpRp' ? `its colour (BP−RP ${t.colour.toFixed(3)}${t.corrected === null ? ', not corrected for dust' : t.corrected.toFixed(3) === t.colour.toFixed(3) ? ', corrected for dust: it changes by less than 0.001' : `, ${t.corrected.toFixed(3)} once the dust is taken away`})` : `its colour (B−V ${t.colour} of Hipparcos, not corrected for dust)`;
    const said = t.doubt ? { strong: 'Temperature uncertain', text: `: an ordinary star of its colour has about ${kelvin(t.ordinary)}, computed from ${colour}. ${DOUBT_WORDS[t.doubt]}.` } : { strong: kelvin(t.kelvin), text: ` computed from ${colour}.` };
    lines.push({ ...said, how: [derive('temperature', temperatureRows({ ...t.rows, source: t.from === 'bpRp' ? (away?.colourSource ?? source) : 'Hipparcos (ESA 1997)', citation: `the table of Mamajek${(/, version [\d.]+/.exec(relations.citation) ?? [''])[0]}` }), t.doubt ? { title: 'Temperature of an ordinary star of this colour' } : {})] });
  } else lines.push({ strong: t.beyond ? `${t.beyond === 'redder' ? 'Redder' : 'Bluer'} than our table` : 'No temperature', text: `: ${t.why}.` });
  if (t.unused !== null) lines.push({ text: t.whyUnused === 'bright' ? `Gaia’s colour (BP−RP ${t.unused.toFixed(3)}) is not used: for stars brighter than G ${COLOUR_RULE.gBpRp} it is off, their light saturates Gaia’s detectors.` : `Gaia’s colour (BP−RP ${t.unused.toFixed(3)}) is not used: the table of temperatures does not reach a colour this blue.`, tone: 'note' });
  if (t.warning) lines.push({ text: t.warning, tone: 'warn' });
  if (gaia !== null) lines.push({ text: `Gaia’s own estimate: ${thousands(gaia)} K${t.kelvin !== null && t.kelvin < COOL_K ? ' (unreliable for a star this cool)' : ''}.${t.kelvin !== null && Math.abs(gaia / t.kelvin - 1) > 0.25 ? ' The two differ by more than 25 %.' : ''}` });
  if (spectrum) lines.push({ text: `Filled: the spectrum measured by ${spectraMeta.measuredBy ?? `Gaia (${spectraMeta.release})`}.${t.kelvin !== null ? ` Fine line: a black body at ${kelvin(t.kelvin)}, computed, with the same total light.` : ''}`, measured: `Spectrum: ${MEASURED.toLowerCase()}` });
  else { lines.push({ text: `No measured spectrum here: ${missingSpectrum}.` }); if (t.kelvin !== null) lines.push({ text: `Fine line: a black body at ${kelvin(t.kelvin)}, computed.` }); }
  for (const text of away?.lightNotes ?? []) lines.push({ text, tone: 'note' });
  if (entry?.combinedLight) lines.push({ text: 'Its light was measured together with that of its companion.' });
  if (!facts.magnitudeKnown) lines.push({ text: `${brightnessLine(incomplete) ?? 'Brightness: no Gaia G magnitude in the data'}.`, tone: 'warn' });
  return { id: 'light', title: 'Light', certainty: spectrum ? 'measured' : t.kelvin !== null ? 'computed' : 'missing', heading: spectrum ? (t.kelvin !== null ? 'measured spectrum, computed curve' : 'measured spectrum') : t.kelvin !== null ? 'computed from its colour' : t.doubt === 'colour' ? 'colour uncertain' : t.doubt ? 'temperature uncertain' : 'no data', lines, spectrum: spectrum ?? null, kelvin: t.kelvin };
}
/** Above this share of the parallax its error leaves the distance poorly known. */
export const POOR = 0.2;
/**
 * COS-V2-16b: compared: what the other of the two catalogues (Gaia DR4, Hipparcos) gives, for the stars of the constellations where the two parallaxes differ by more
 * than 3 times their errors: { parallax, error, source, sigma }; { failed: why } when that could not be read; null for every other star. No common interval is made up.
 */
export const DISAGREE = 'The two catalogues disagree; the real uncertainty is larger than the interval drawn.';
const twoCatalogues = (raw, source, c) => [{ strong: 'Two measured parallaxes', text: `: ${withError(raw.parallax, raw.parallaxError)} mas (${source}) and ${withError(c.parallax, c.error)} mas (${c.source}), ${c.sigma} times their errors apart.`, tone: 'warn' }, { text: DISAGREE, tone: 'warn' }];
/**
 * COS-V2-21: a star drawn soft (its error above DRAWN.sharpBelow, 5 %) is said to be uncertain in words, under its name and at its distance; null for the others. facts.relErr: the error
 * it is drawn with; the percent is half the 68 % interval over the distance.
 */
export function uncertainWords(distance, facts) {
  if (!distance) return null; if (distance.atLeast) return 'Its distance is uncertain: only its near end is known.'; if (distance.dist16 === null) return 'Its distance is uncertain: no error is given for it.';
  const e = (distance.dist84 - distance.dist16) / 2 / distance.dist50; return Math.max(e, facts?.relErr ?? 0) <= DRAWN.sharpBelow ? null : `Its distance is uncertain: it may be off by about ${Math.round(100 * e)} % either way. A star like this is drawn soft.`;
}
/** COS-V2-18: a star taken out of the depth: more likely a false parallax than a true one (docs/cosmos-v2-doubtful-distances.md). */
export const DOUBTFUL_WORDS = 'Doubtful distance: more likely false than true';
function doubtfulBand({ raw, source }) {
  return { id: 'distance', title: 'Distance', certainty: 'missing', heading: 'doubtful distance', lines: [{ strong: DOUBTFUL_WORDS, text: '. So this star is not drawn in the depth, and we give no distance.', tone: 'warn' }, { text: `Parallax ${withError(raw.parallax, raw.parallaxError)} mas, ${source}.`, measured: MEASURED },
    { text: 'Why: Gaia also finds negative parallaxes, which cannot be real. Stars measured like this one appear there almost as often as among the positive ones. This is not certain: of the stars marked so, about a third may be good.', tone: 'note' }] };
}
function distanceBand({ raw, distance, facts, entry, source, sun, away, compared = null }) {
  if (!distance) return { id: 'distance', title: 'Distance', certainty: 'missing', heading: 'no data', lines: [{ text: 'No parallax of this star is in the data.' }] };
  const f = formatDistance(distance); const ly = distance.dist50 * LY_PER_PC; const open = distance.atLeast ?? null; const two = compared && !compared.failed ? compared : null; const more = two ? [`${two.source} gives ${withError(two.parallax, two.error)} mas, ${two.sigma} times the two errors away. ${DISAGREE}`] : []; const stat = distance.statistical === true; const rows = stat ? statRows(raw, source) : [parallaxRow(raw, source), ...(raw.parallaxError === null ? [] : [errorRow(raw, source)])];
  const lines = [open !== null ? { strong: `At least ${open.toFixed(1)} pc`, text: ` (68 % interval: from ${open.toFixed(1)} pc, no far end) · at least ${(open * LY_PER_PC).toFixed(1)} light-years`, how: [derive('interval', rows, { more })] }
    : { strong: f.value, text: `${f.interval ? ` (68 % interval: ${f.interval})` : ' (its uncertainty is not given by the catalogue)'} · ${ly.toFixed(ly < 100 ? 2 : 1)} light-years`, how: stat ? [derive('distanceStat', rows, { text: f.value }), derive('intervalStat', rows, { more, text: f.interval })] : [derive('distance', rows.slice(0, 1), { text: f.value }), ...(f.interval ? [derive('interval', rows, { more })] : [])] },
  { text: `Parallax ${withError(raw.parallax, raw.parallaxError)} mas, ${source}.`, measured: MEASURED }];
  if (raw.parallaxError !== null && raw.parallaxError > POOR * raw.parallax) lines.push({ text: `Distance poorly known: ${open !== null ? 'the error of its parallax is larger than the parallax' : `the error of its parallax is ${Math.round((100 * raw.parallaxError) / raw.parallax)} % of it`}.`, tone: 'warn' });
  const unsure = uncertainWords(distance, facts); if (unsure) lines.push({ text: unsure, tone: 'warn' });
  if (two) lines.push(...twoCatalogues(raw, source, two)); else if (compared?.failed) lines.push({ text: `Whether Gaia and Hipparcos agree on this star could not be read (${compared.failed}).`, tone: 'note' });
  lines.push(...(away?.otherDistances ?? []));
  if (sun && open === null) { const g = derive('sun', [sunRow(sun), distanceRow(distance.dist50)]); lines.push({ text: `From there the Sun would be a star of magnitude ${g.text}.`, how: [g] }); }
  const d = disputedDistance(entry); if (d) lines.push({ text: d, tone: 'warn', mark: 'Distance disputed' });
  return { id: 'distance', title: 'Distance', certainty: 'measured', heading: stat ? 'from the measured parallax' : 'measured parallax', lines, interval: distance.dist16 === null ? null : distance };
}
/** The year (calendar, as astronomers count) the light left, and the interval when it is wider than a year. */
export function lightAge(distance, today) {
  const now = decimalYear(today); const at = (pc) => now - pc * LY_PER_PC; const year = Math.floor(at(distance.dist50));
  const wide = distance.dist16 !== null && (distance.dist84 - distance.dist16) * LY_PER_PC > 1;
  return { year, from: wide ? Math.floor(at(distance.dist84)) : null, to: wide ? Math.floor(at(distance.dist16)) : null, years: distance.dist50 * LY_PER_PC };
}
/** "1529", "the year 50". */
const inYear = (y) => (y >= 1 && y < 1000 ? `the year ${y}` : yearWords(y));
function ageBand({ distance, today }) {
  if (!distance) return { id: 'age', title: 'Age of the light', certainty: 'missing', heading: 'no data', lines: [{ text: 'Without a distance it is not known when the light left.' }] };
  if (distance.atLeast) { const h = derive('age', [todayRow(decimalYear(today)), distanceRow(distance.atLeast, 'Near end of the distance')]); return { id: 'age', title: 'Age of the light', certainty: 'computed', heading: 'computed', lines: [{ strong: `The light reaching you now left in ${h.text} or before`, text: ': its distance has no far end.', how: [h] }] }; }
  const a = lightAge(distance, today); const how = [derive('age', [todayRow(decimalYear(today)), distanceRow(distance.dist50)])];
  return { id: 'age', title: 'Age of the light', certainty: 'computed', heading: 'computed', year: a, lines: [{ strong: `The light reaching you now left in ${inYear(a.year)}`, text: a.from === null ? '.' : ` (68 % interval: ${yearWords(a.from)} to ${yearWords(a.to)}).`, how }] };
}
function dustBand({ raw, dust, absG, source, away }) {
  const has = dust && dust.ag !== null; const how = !has ? null : [raw.bpRp !== null && absG !== null ? derive('dust', dustRows({ colour: raw.bpRp, ag: dust.ag, absG, source })) : derive('dustKept', dustKeptRows(dust.ag))];
  return { id: 'dust', title: 'Dust on the way', certainty: has ? 'computed' : 'missing', heading: has ? 'computed from a 3D map' : 'no data', ag: has ? dust.ag : null, lines: dust ? dustLines(dust).map((text, i) => ({ text: `${text.replace(/^Interstellar dust: /, i === 0 && has ? 'It dims the star by ' : 'Dust: ')}.`, ...(i ? { tone: 'note' } : has ? { how } : {}) })) : [{ text: away?.dustWhy ?? 'The dust in front of this star is not in the data.' }] };
}
/** The encounter with the Sun computed for this star or for the system it belongs to: { encounter, own } or null. */
export function encounterOf(entry, encounters) {
  if (!entry) return null; const own = (encounters ?? []).find((e) => e.i === entry.i); if (own) return { encounter: own, own: true };
  const inAlphaCen = [entry.name, ...(entry.aliases ?? [])].some((n) => /^alf Cen\b/.test(n)); const e = inAlphaCen ? (encounters ?? []).find((x) => x.key === 'alphaCentauri') : null;
  return e ? { encounter: e, own: false } : null;
}
function motionBand({ raw, v1, v1Meta, facts, entry, encounters, today, escape, matrix, companion, away }) {
  if (away) {
    const w = away.radial; const lines = [...(away.motionNote ? [{ text: away.motionNote, tone: 'note' }] : []), w ? { strong: `${w.value < 0 ? 'Coming nearer' : 'Moving away'} at ${kms(Math.abs(w.value))} km/s`, text: `${w.error === null ? '' : ` (± ${w.error})`}, ${w.source}.`, measured: MEASURED } : { text: 'No radial velocity is in the data: we do not know whether it is coming nearer or moving away.' }, { text: 'Its motion across the sky is not in the data of this page.', tone: 'note' }];
    return { id: 'motion', title: 'Motion', certainty: w ? w.certainty ?? 'reported' : 'missing', heading: w ? w.heading ?? 'measured by others' : 'no data', lines };
  }
  const kind = v1 ? v1Meta.kinds[v1.kind] : null; const moved = v1 && v1Meta.moved.includes(v1.kind); const lines = []; let certainty = 'missing'; let heading = 'no data';
  const speed = v1 ? Math.hypot(...v1.velocity) : null; const direction = facts.position.map((x) => x / facts.distPc);
  // the radial velocity: as Gaia measured it; else, for a star moved in space with one of Hipparcos/XHIP, the part of its velocity along the line of sight
  const fast = kind && /faster than the escape speed/.test(kind); const radial = raw.rv ?? (moved ? v1.velocity.reduce((s, c, i) => s + c * direction[i], 0) : null);
  const met = encounterOf(entry, encounters);
  if (met) {
    const e = met.encounter; const [a, , b] = e.sampled.pc; const from = met.own ? { raw, v1 } : companion ?? null; // the 5 % and 95 % ends of the draws (tools/build-cosmos.mjs encounterOf): 90 % of them, not 68
    const how = matrix && from?.v1 ? derive('encounter', [...placeRows(placeFrom(from.raw, matrix), `computed from the position and 1000 / parallax${met.own ? '' : ` of ${e.label} A`}`), ...velocityRows(from.v1.velocity, `computed; ${v1Meta.kinds[from.v1.kind]}`)], { more: [`The interval: ${thousands(e.sampled.draws)} draws of the measured values within their errors; 90 % of them fall in it.`] }) : null;
    const [pc, years] = how ? how.value : [e.pc, e.years]; const digits = pc < 0.1 ? 3 : 2; certainty = 'predicted'; heading = 'predicted';
    lines.push({ strong: `Within ${pc.toFixed(digits)} pc of the Sun in about ${inYears(years)}`, text: `${met.own ? '' : `, with ${e.label}`} (90 % interval: ${a.toFixed(3)}–${b.toFixed(3)} pc), around the year ${thousands(Math.round((decimalYear(today) + years) / 100) * 100)}.`, ...(how ? { how: [how] } : {}) });
    lines.push({ text: `${GALAXY_WARNING}${e.published ? ` ${publishedText(e.published)}` : ''}`, tone: 'note' });
  }
  if (fast) lines.push({ text: `${escapeText(escape) ?? 'Its catalogue radial velocity is probably wrong.'}`, tone: 'warn' });
  else if (radial !== null) {
    const rows = moved ? velocityRows(v1.velocity, `computed; ${kind}`) : null; const how = [...(raw.rv === null ? [derive('radial', [...rows, ...directionRows(direction)])] : []), ...(moved ? [derive('speed', rows)] : [])];
    if (!met) { certainty = raw.rv !== null ? 'measured' : 'computed'; heading = raw.rv !== null ? 'measured radial velocity' : 'computed from published velocities'; }
    lines.push({ strong: `${radial < 0 ? 'Coming nearer' : 'Moving away'} at ${kms(Math.abs(radial))} km/s`, text: `${raw.rv !== null && raw.rvError !== null ? ` (± ${raw.rvError.toFixed(raw.rvError < 1 ? 2 : 1)}, measured by Gaia)` : raw.rv === null ? ` (${kind})` : ' (measured by Gaia)'}.${moved ? ` Through space, relative to the Sun: ${kms(speed)} km/s, computed.` : ''}`, ...(raw.rv !== null ? { measured: `Radial velocity: ${MEASURED.toLowerCase()}` } : {}), ...(how.length ? { how } : {}) });
  } else {
    lines.push({ text: 'No radial velocity is measured: we do not know whether it is coming nearer or moving away.' });
    if (v1 && v1Meta.sky.includes(v1.kind)) { if (!met) { certainty = 'computed'; heading = 'computed, across the sky only'; } lines.push({ text: `Across the sky it moves at ${kms(speed)} km/s, computed from its measured proper motion and its distance.`, how: [derive('skySpeed', velocityRows(v1.velocity, `computed; ${kind}`))] }); }
  }
  if (!v1) lines.push({ text: `Beyond ${V1_PC} pc its motion across the sky is not in the data of this page.`, tone: 'note' });
  return { id: 'motion', title: 'Motion', certainty, heading, lines };
}
function planetsBand({ raw, entry, away }) {
  const list = entry?.planets ?? [];
  if (list.length) return { id: 'planets', title: 'Planets', certainty: 'reported', heading: 'measured by others', lines: [...list.map((p) => ({ strong: shownPlanet(p.name), text: ` · ${p.method} · ${p.year} · ${formatPeriod(p.periodDays)}${p.controversial ? ' · disputed' : ''}` })), { text: `NASA Exoplanet Archive; ${HOST_MATCH[entry.hostMatch] ?? entry.hostMatch}.`, tone: 'note' }] };
  return { id: 'planets', title: 'Planets', certainty: 'missing', heading: 'no data', lines: [{ text: away ? away.planetsWhy : raw.v1 === null ? `The planets in the data of this page reach ${V1_PC} pc; this star is farther.` : 'No confirmed planet of this star is in the NASA Exoplanet Archive as read by this page. It may still have some.' }] };
}

/** The name, what it is, and the other names. */
export function nameOf({ entry, sourceId, nonGaia }) {
  const t = titleOf(entry); if (t) return { text: t.text, also: alsoOf(entry, t), note: t.kind === 'IAU' ? 'Name: an IAU convention, so drawn as an outline' : `Name: ${t.kind === 'host' ? 'as the NASA Exoplanet Archive calls it' : t.kind === 'traditional' ? 'traditional, in use by astronomers' : 'a catalogue designation'}, a convention, so drawn as an outline` };
  if (sourceId) return { text: `Gaia DR4 ${sourceId}`, also: [], note: 'No common name: this is its number in the Gaia catalogue' };
  return { text: nonGaia ? nonGaia.mainId ?? nonGaia.key : 'A star of Gaia DR4', also: [], note: nonGaia ? 'Name: a catalogue designation' : 'Its number could not be loaded' };
}
const hipOf = (entry) => { for (const n of [entry?.name, ...(entry?.aliases ?? [])]) { const m = /^HIP (\d+)$/.exec(n ?? ''); if (m) return Number(m[1]); } return null; };
/** The archive's composite table may fill a radius or a mass that was not measured; it is not known here which ones. */
export const PLANET_NOTE = 'A radius or a mass that was not measured may be one the archive calculated from the other.';
/** Every raw value of the star: { key, label, value (null: not in the data), error, unit, source }. */
export function rawRows({ raw, rawMeta, sourceId, nonGaia, entry, v1, v1Meta, dust, spectrum, spectraMeta, source, away = null, bV = null }) {
  const f = (v) => (v === null || v === undefined ? null : short32(Math.fround(v))); const gaia = raw.origin < 3; const hip = 'Hipparcos (ESA 1997, VizieR I/239)'; const epoch = gaia ? 'J2017.5' : 'J2000';
  const rows = [
    { key: 'source_id', label: 'Gaia DR4 source_id', value: sourceId ?? null, error: null, unit: null, source: gaia ? 'Gaia DR4 gaia_source' : 'not in Gaia DR4' },
    { key: 'hip', label: 'Hipparcos number', value: entry?.hip ?? nonGaia?.hip ?? hipOf(entry), error: null, unit: null, source: 'Hipparcos' },
    { key: 'ra', label: `Right ascension (ICRS, ${epoch})`, value: raw.ra, error: null, unit: 'deg', source },
    { key: 'dec', label: `Declination (ICRS, ${epoch})`, value: raw.dec, error: null, unit: 'deg', source },
    { key: 'parallax', label: 'Parallax', value: raw.parallax, error: f(raw.parallaxError), unit: 'mas', source },
    ...(raw.prior ? [{ key: 'parallax_bias', label: 'Bias of the parallax', value: f(raw.prior.bias), error: null, unit: 'mas', source: 'Gaia DR4 tentative_parallax_bias' }] : []),
    { key: 'g', label: gaia ? 'G magnitude' : 'G magnitude (from V and V−I)', value: f(raw.g), error: null, unit: 'mag', source: gaia ? 'Gaia DR4 gaia_source' : `converted from ${hip}` },
    { key: 'bp_rp', label: 'BP−RP colour', value: f(raw.bpRp), error: null, unit: 'mag', source: 'Gaia DR4 gaia_source' },
    { key: 'v', label: 'V magnitude', value: entry?.vMag ?? null, error: null, unit: 'mag', source: hip },
    { key: 'b_v', label: 'B−V colour', value: entry?.bV ?? nonGaia?.bV ?? bV, error: null, unit: 'mag', source: hip },
    { key: 'v_i', label: 'V−I colour', value: entry?.vI ?? null, error: null, unit: 'mag', source: hip },
    { key: 'radial_velocity', label: 'Radial velocity', value: f(raw.rv), error: f(raw.rvError), unit: 'km/s', source: 'Gaia DR4 gaia_source' },
    { key: 'teff_gaia', label: 'Temperature estimated by Gaia', value: v1 && v1Meta.teffSources[v1.teffSource] === 'Gaia DR4 teff' ? v1.teff : null, error: null, unit: 'K', source: 'Gaia DR4 gaia_source.teff' },
    ...['x', 'y', 'z'].map((a, i) => ({ key: `velocity_${a}`, label: `Velocity, galactic ${a}`, value: v1 && (v1Meta.moved.includes(v1.kind) || v1Meta.sky.includes(v1.kind)) ? f(v1.velocity[i]) : null, error: null, unit: 'km/s', source: v1 ? `computed; ${v1Meta.kinds[v1.kind]}` : 'only within 100 pc' })),
    { key: 'speed_error', label: 'Error of the speed', value: v1 ? f(v1.speedError) : null, error: null, unit: 'km/s', source: 'computed' },
    { key: 'a_g', label: 'Dust extinction A_G', value: dust ? f(dust.ag) : null, error: null, unit: 'mag', source: `computed; ${DUST_SOURCE}` },
    { key: 'spectrum', label: spectraMeta?.label ?? 'Mean BP/RP spectrum', value: spectrum ? `${spectrum.flux.length} fluxes, ${spectraMeta.nm.from} to ${spectraMeta.nm.from + (spectraMeta.nm.count - 1) * spectraMeta.nm.step} nm` : null, error: null, unit: spectraMeta?.units ?? null, source: spectraMeta?.release ?? 'Gaia DR4' },
  ];
  if (away) { const set = (key, v) => Object.assign(rows.find((r) => r.key === key), v); for (const [key, v] of Object.entries(away.raw)) set(key, v); }
  return rows.map((r) => ({ ...r, source: r.source ?? rawMeta.origins[raw.origin] }));
}
/** The text copied by "Copy as JSON": the raw values, the planets, the measured spectrum, nothing rounded further. */
export function rawJson(model, { today }) {
  const s = model.spectrum; const numbers = (a) => Array.from(a, (v) => (Number.isFinite(v) ? short32(v) : null));
  return JSON.stringify({ star: model.name.text, otherNames: model.name.also, readOn: today.toISOString().slice(0, 10), values: Object.fromEntries(model.raw.map((r) => [r.key, { value: r.value, error: r.error, unit: r.unit, source: r.source }])), planets: model.planets, spectrum: s ? { unit: s.meta.units, wavelengthNm: s.meta.nm, flux: numbers(s.flux), fluxError: numbers(s.error), source: s.meta.citation } : null, sources: model.sources }, null, 2);
}

/**
 * The whole panel: { name, bands, raw, planets, sources, spectrum }.
 * facts: engine/select.js starFacts; raw: star-raw.js readRaw; v1: readV1 or null (beyond 100 pc); entry: the names and planets of v1 or null;
 * COS-V2-16: matrix (ICRS -> galactic) and companion ({ raw, v1 } of the star whose encounter is told): for the encounter; sun (cosmos-meta.json): for the Sun seen
 * from there; away (away-star.js): a star of a constellation that is not among the stars of the page: what is missing and why.
 * nonGaia: the entry of a star not from Gaia or null; spectrum: { flux, error } or null; missingSpectrum: why there is none.
 */
export function starModel(input) {
  const { facts, raw, rawMeta, entry, nonGaia, v1, spectrum, spectraMeta, relations, today } = input; const v1Meta = rawMeta.v1;
  const source = nonGaia ? nonGaia.sourceName : rawMeta.origins[raw.origin]; const distance = input.doubtful ? null : distanceOf(raw); const dust = facts.dust ?? null;
  const absG = raw.g !== null && distance ? raw.g - 5 * Math.log10(distance.dist50) + 5 : null;
  const temperature = temperatureOf({ raw, dust, absG, entry, bV: nonGaia?.bV ?? input.bV ?? null, relations, incomplete: input.incomplete });
  const all = { ...input, v1Meta, source, distance, dust, temperature, absG };
  const bands = [lightBand(all), input.doubtful ? doubtfulBand(all) : distanceBand(all), ageBand(all), dustBand(all), motionBand(all), planetsBand(all)];
  const gaia = raw.origin < 3; const sources = [
    gaia ? 'ESA Gaia DR4 (Gaia Collaboration et al. 2026): position, parallax, brightness, colour, radial velocity' : `${source}: position and parallax; ESA 1997, Hipparcos: brightness and colour`,
    ...(distance?.statistical ? ['Malhan & Bailer-Jones 2026 (arXiv:2612.23146) and Bailer-Jones et al. 2021: the distance from the parallax'] : []),
    ...(spectrum ? [`${spectraMeta.citation}; ${spectraMeta.calibration}`] : []),
    ...(temperature.ordinary !== null ? [relations.citation] : []), ...(temperature.from === 'bV' && gaia ? ['ESA 1997, Hipparcos: the colour B−V'] : []),
    ...(dust?.ag != null ? ['Edenhofer et al. 2024, 3D dust map; the Gaia EDR3 extinction law'] : []),
    ...(v1 && v1Meta.kinds[v1.kind].includes('XHIP') ? ['Anderson & Francis 2012, XHIP: radial velocity'] : []),
    ...(entry?.planets?.length ? ['NASA Exoplanet Archive: planets'] : []),
    ...(input.away?.sources ?? []),
    ...(entry ? [`Name: ${entry.nameSource}`] : []),
    'CIE 1931 colour matching functions (fit of Wyman, Sloan & Shirley 2013): the colours of the spectrum',
  ];
  return { name: nameOf(input), doubtful: Boolean(input.doubtful), uncertain: input.doubtful ? DOUBTFUL_WORDS : distance ? uncertainWords(distance, facts) : 'Its distance is not known.', bands, raw: rawRows(all), planets: entry?.planets ?? [], sources, spectrum: spectrum ? { ...spectrum, meta: spectraMeta } : null, temperature, distance };
}
