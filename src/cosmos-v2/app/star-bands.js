// COS-V2-13: what the panel of a star says ("the star as a prism", docs/design/cosmos-v2/Prism.dc.html): its light split into bands, each
// with its certainty. Pure (no DOM, no request): every value comes from the data given; a band without data says what is missing and why.
// The certainties, and how a band is drawn: measured (solid), computed (a fine line), predicted (diffuse), reported (measured by others: a
// pale solid), convention (an outline), missing (a dashed outline).
import { brightnessLine } from '../engine/select.js';
import { DUST_SOURCE, dustLines, intrinsicOf } from '../engine/dust.js';
import { short32 } from '../engine/star-raw.js';
import { relationTeff } from '../../cosmos/cosmos-data.js';
import { otherNames, starTitle } from '../../cosmos/cosmos-names.js';
import { HOST_MATCH, disputedDistance, formatDistance, formatPeriod } from '../../cosmos/cosmos-star.js';
import { GALAXY_WARNING, escapeText, publishedText } from '../../cosmos/cosmos-motion.js';
import { LY_PER_PC, decimalYear, yearWords } from './rings.js';

export const CERTAINTY = Object.freeze({
  measured: 'measured', computed: 'computed', predicted: 'predicted', reported: 'measured by others', convention: 'a convention', missing: 'no data',
});
export const HOW_DRAWN = 'Each band is drawn as sure as it is: solid for what is measured, a fine line for what we compute, diffuse for what we predict, an outline for names and conventions, dashed where there are no data.';
/** Below this temperature from the colour, Gaia's own estimate is said to be unreliable (docs/cosmos-dust-validation.md, COS-V2-08a). */
export const COOL_K = 4000;
/** How far the data of v1 go: the names, the planets, the velocities and Gaia's temperatures. */
export const V1_PC = 100;
const thousands = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const kelvin = (t) => `${thousands(Math.round(t / 10) * 10)} K`;
/** A published value and its error, to the third digit of the error (the full values are in the raw data). */
const withError = (v, e) => { if (e === null) return `${v}`; const d = Math.min(12, Math.max(0, 2 - Math.floor(Math.log10(e)))); return `${Number(v.toFixed(d))} ± ${Number(e.toFixed(d))}`; };
const kms = (v) => (v < 10 ? v.toFixed(1) : v < 100 ? v.toFixed(1) : v.toFixed(0));

/** The distance (pc) and its 68 % interval, from the published parallax: { dist16, dist50, dist84 } (the ends null without an error). */
export function distanceOf(raw) {
  const { parallax: p, parallaxError: e } = raw; if (!(p > 0)) return null; const ok = e !== null && e > 0 && e < p;
  return { dist50: 1000 / p, dist16: ok ? 1000 / (p + e) : null, dist84: ok ? 1000 / (p - e) : null };
}

/** The temperature from the colour: { kelvin, from: 'bpRp' | 'bV', colour, corrected (the colour without the dust, null: not corrected), warning } or { kelvin: null, why }. */
export function temperatureOf({ raw, dust, absG, entry, bV, relations, incomplete = null }) {
  if (raw.bpRp !== null) {
    const colour = raw.bpRp; const has = dust && dust.ag !== null; const corrected = has ? intrinsicOf(colour, dust.ag, absG).x0 : null; const used = corrected ?? colour; const t = relationTeff(relations.bpRp.points, used);
    if (t === null) { const [a, b] = relations.bpRp.rangeBpRp; return { kelvin: null, from: 'bpRp', colour, corrected, why: `its colour (BP−RP ${used.toFixed(2)}${has ? ' without the dust' : ''}) is outside the relation between colour and temperature (${a} to ${b})` }; }
    return { kelvin: t, from: 'bpRp', colour, corrected, warning: null };
  }
  const c = bV ?? entry?.bV ?? null;
  if (c === null) return { kelvin: null, from: null, colour: null, corrected: null, why: 'no colour of this star is in the data' };
  const t = relationTeff(relations.bV.points, c); if (t === null) return { kelvin: null, from: 'bV', colour: c, corrected: null, why: `its colour (B−V ${c}) is outside the relation between colour and temperature` };
  const other = incomplete && /^V-I /.test(incomplete.reason ?? '') && Number.isFinite(entry?.vI) ? `Its other colour (V−I ${entry.vI}) is that of a far redder, cooler star: this temperature is not reliable.` : null;
  return { kelvin: t, from: 'bV', colour: c, corrected: null, warning: other };
}

function lightBand({ temperature: t, spectrum, spectraMeta, v1, v1Meta, entry, missingSpectrum, incomplete, facts }) {
  const lines = []; const gaia = v1 && v1.teff !== null && v1Meta.teffSources[v1.teffSource] === 'Gaia DR4 teff' ? v1.teff : null;
  if (t.kelvin !== null) {
    const colour = t.from === 'bpRp' ? `its colour (BP−RP ${t.colour.toFixed(3)}${t.corrected === null ? ', not corrected for dust' : t.corrected.toFixed(3) === t.colour.toFixed(3) ? ', corrected for dust: it changes by less than 0.001' : `, ${t.corrected.toFixed(3)} once the dust is taken away`})` : `its colour (B−V ${t.colour} of Hipparcos, not corrected for dust)`;
    lines.push({ strong: kelvin(t.kelvin), text: ` computed from ${colour}.` });
  } else lines.push({ strong: 'No temperature', text: `: ${t.why}.` });
  if (t.warning) lines.push({ text: t.warning, tone: 'warn' });
  if (gaia !== null) lines.push({ text: `Gaia’s own estimate: ${thousands(gaia)} K${t.kelvin !== null && t.kelvin < COOL_K ? ' (unreliable for a star this cool)' : ''}.${v1.teffConflict ? ' The two differ by more than 25 %.' : ''}` });
  if (spectrum) lines.push({ text: `Filled: the spectrum measured by ${spectraMeta.measuredBy ?? `Gaia (${spectraMeta.release})`}.${t.kelvin !== null ? ` Fine line: a black body at ${kelvin(t.kelvin)}, computed, with the same total light.` : ''}` });
  else { lines.push({ text: `No measured spectrum here: ${missingSpectrum}.` }); if (t.kelvin !== null) lines.push({ text: `Fine line: a black body at ${kelvin(t.kelvin)}, computed.` }); }
  if (entry?.combinedLight) lines.push({ text: 'Its light was measured together with that of its companion.' });
  if (!facts.magnitudeKnown) lines.push({ text: `${brightnessLine(incomplete) ?? 'Brightness: no Gaia G magnitude in the data'}.`, tone: 'warn' });
  return { id: 'light', title: 'Light', certainty: spectrum ? 'measured' : t.kelvin !== null ? 'computed' : 'missing', heading: spectrum ? 'measured spectrum, computed curve' : t.kelvin !== null ? 'computed from its colour' : 'no data', lines, spectrum: spectrum ?? null, kelvin: t.kelvin };
}
function distanceBand({ raw, distance, entry, source }) {
  if (!distance) return { id: 'distance', title: 'Distance', certainty: 'missing', heading: 'no data', lines: [{ text: 'No parallax of this star is in the data.' }] };
  const f = formatDistance(distance); const ly = distance.dist50 * LY_PER_PC;
  const lines = [{ strong: f.value, text: `${f.interval ? ` (68 % interval: ${f.interval})` : ' (its uncertainty is not given by the catalogue)'} · ${ly.toFixed(ly < 100 ? 2 : 1)} light-years` },
    { text: `Parallax ${withError(raw.parallax, raw.parallaxError)} mas, ${source}.` }];
  const d = disputedDistance(entry); if (d) lines.push({ text: d, tone: 'warn', mark: 'Distance disputed' });
  return { id: 'distance', title: 'Distance', certainty: 'measured', heading: 'measured parallax', lines, interval: distance.dist16 === null ? null : distance };
}
/** The year (calendar, as astronomers count) the light left, and the interval when it is wider than a year. */
export function lightAge(distance, today) {
  const now = decimalYear(today); const at = (pc) => now - pc * LY_PER_PC; const year = Math.floor(at(distance.dist50));
  const wide = distance.dist16 !== null && (distance.dist84 - distance.dist16) * LY_PER_PC > 1;
  return { year, from: wide ? Math.floor(at(distance.dist84)) : null, to: wide ? Math.floor(at(distance.dist16)) : null, years: distance.dist50 * LY_PER_PC };
}
function ageBand({ distance, today }) {
  if (!distance) return { id: 'age', title: 'Age of the light', certainty: 'missing', heading: 'no data', lines: [{ text: 'Without a distance it is not known when the light left.' }] };
  const a = lightAge(distance, today);
  return { id: 'age', title: 'Age of the light', certainty: 'computed', heading: 'computed', year: a, lines: [{ strong: `The light reaching you now left in ${yearWords(a.year)}`, text: a.from === null ? '.' : ` (68 % interval: ${yearWords(a.from)} to ${yearWords(a.to)}).` }] };
}
function dustBand({ dust }) {
  const has = dust && dust.ag !== null;
  return { id: 'dust', title: 'Dust on the way', certainty: has ? 'computed' : 'missing', heading: has ? 'computed from a 3D map' : 'no data', ag: has ? dust.ag : null, lines: dust ? dustLines(dust).map((text, i) => ({ text: `${text.replace(/^Interstellar dust: /, i === 0 && has ? 'It dims the star by ' : 'Dust: ')}.`, ...(i ? { tone: 'note' } : {}) })) : [{ text: 'The dust in front of this star is not in the data.' }] };
}
/** The encounter with the Sun computed for this star or for the system it belongs to: { encounter, own } or null. */
export function encounterOf(entry, encounters) {
  if (!entry) return null; const own = (encounters ?? []).find((e) => e.i === entry.i); if (own) return { encounter: own, own: true };
  const inAlphaCen = [entry.name, ...(entry.aliases ?? [])].some((n) => /^alf Cen\b/.test(n)); const e = inAlphaCen ? (encounters ?? []).find((x) => x.key === 'alphaCentauri') : null;
  return e ? { encounter: e, own: false } : null;
}
const inYears = (y) => (y >= 1e6 ? `${(y / 1e6).toFixed(2)} million years` : `${thousands(Math.round(y / 100) * 100)} years`);
function motionBand({ raw, v1, v1Meta, facts, entry, encounters, today, escape }) {
  const kind = v1 ? v1Meta.kinds[v1.kind] : null; const moved = v1 && v1Meta.moved.includes(v1.kind); const lines = []; let certainty = 'missing'; let heading = 'no data';
  const speed = v1 ? Math.hypot(...v1.velocity) : null; const direction = facts.position.map((x) => x / facts.distPc);
  // the radial velocity: as Gaia measured it; else, for a star moved in space with one of Hipparcos/XHIP, the part of its velocity along the line of sight
  const fast = kind && /faster than the escape speed/.test(kind); const radial = raw.rv ?? (moved ? v1.velocity.reduce((s, c, i) => s + c * direction[i], 0) : null);
  const met = encounterOf(entry, encounters);
  if (met) {
    const e = met.encounter; const [a, , b] = e.sampled.pc; const digits = e.pc < 0.1 ? 3 : 2; certainty = 'predicted'; heading = 'predicted';
    lines.push({ strong: `Within ${e.pc.toFixed(digits)} pc of the Sun in about ${inYears(e.years)}`, text: `${met.own ? '' : `, with ${e.label}`} (68 % interval: ${a.toFixed(3)}–${b.toFixed(3)} pc), around the year ${thousands(Math.round((decimalYear(today) + e.years) / 100) * 100)}.` });
    lines.push({ text: `${GALAXY_WARNING}${e.published ? ` ${publishedText(e.published)}` : ''}`, tone: 'note' });
  }
  if (fast) lines.push({ text: `${escapeText(escape) ?? 'Its catalogue radial velocity is probably wrong.'}`, tone: 'warn' });
  else if (radial !== null) {
    if (!met) { certainty = raw.rv !== null ? 'measured' : 'computed'; heading = raw.rv !== null ? 'measured radial velocity' : 'computed from published velocities'; }
    lines.push({ strong: `${radial < 0 ? 'Coming nearer' : 'Moving away'} at ${kms(Math.abs(radial))} km/s`, text: `${raw.rv !== null && raw.rvError !== null ? ` (± ${raw.rvError.toFixed(raw.rvError < 1 ? 2 : 1)}, measured by Gaia)` : raw.rv === null ? ` (${kind})` : ' (measured by Gaia)'}.${moved ? ` Through space, relative to the Sun: ${kms(speed)} km/s, computed.` : ''}` });
  } else {
    lines.push({ text: 'No radial velocity is measured: we do not know whether it is coming nearer or moving away.' });
    if (v1 && v1Meta.sky.includes(v1.kind)) { if (!met) { certainty = 'computed'; heading = 'computed, across the sky only'; } lines.push({ text: `Across the sky it moves at ${kms(speed)} km/s, computed from its measured proper motion and its distance.` }); }
  }
  if (!v1) lines.push({ text: `Beyond ${V1_PC} pc its motion across the sky is not in the data of this page.`, tone: 'note' });
  return { id: 'motion', title: 'Motion', certainty, heading, lines };
}
function planetsBand({ raw, entry }) {
  const list = entry?.planets ?? [];
  if (list.length) return { id: 'planets', title: 'Planets', certainty: 'reported', heading: 'measured by others', lines: [...list.map((p) => ({ strong: p.name, text: ` · ${p.method} · ${p.year} · ${formatPeriod(p.periodDays)}${p.controversial ? ' · disputed' : ''}` })), { text: `NASA Exoplanet Archive; ${HOST_MATCH[entry.hostMatch] ?? entry.hostMatch}.`, tone: 'note' }] };
  return { id: 'planets', title: 'Planets', certainty: 'missing', heading: 'no data', lines: [{ text: raw.v1 === null ? `The planets in the data of this page reach ${V1_PC} pc; this star is farther.` : 'No confirmed planet of this star is in the NASA Exoplanet Archive as read by this page. It may still have some.' }] };
}

/** The name, what it is, and the other names. */
export function nameOf({ entry, sourceId, nonGaia }) {
  const t = starTitle(entry); if (t) return { text: t.text, also: otherNames(entry, t), note: t.kind === 'IAU' ? 'Name: an IAU convention, so drawn as an outline' : `Name: ${t.kind === 'host' ? 'as the NASA Exoplanet Archive calls it' : t.kind === 'traditional' ? 'traditional, in use by astronomers' : 'a catalogue designation'}, a convention, so drawn as an outline` };
  if (sourceId) return { text: `Gaia DR4 ${sourceId}`, also: [], note: 'No common name: this is its number in the Gaia catalogue' };
  return { text: nonGaia ? nonGaia.mainId ?? nonGaia.key : 'A star of Gaia DR4', also: [], note: nonGaia ? 'Name: a catalogue designation' : 'Its number could not be loaded' };
}
const hipOf = (entry) => { for (const n of [entry?.name, ...(entry?.aliases ?? [])]) { const m = /^HIP (\d+)$/.exec(n ?? ''); if (m) return Number(m[1]); } return null; };
/** The archive's composite table may fill a radius or a mass that was not measured; it is not known here which ones. */
export const PLANET_NOTE = 'A radius or a mass that was not measured may be one the archive calculated from the other.';
/** Every raw value of the star: { key, label, value (null: not in the data), error, unit, source }. */
export function rawRows({ raw, rawMeta, sourceId, nonGaia, entry, v1, v1Meta, dust, spectrum, spectraMeta, source }) {
  const f = (v) => (v === null || v === undefined ? null : short32(Math.fround(v))); const gaia = raw.origin < 3; const hip = 'Hipparcos (ESA 1997, VizieR I/239)'; const epoch = gaia ? 'J2017.5' : 'J2000';
  const rows = [
    { key: 'source_id', label: 'Gaia DR4 source_id', value: sourceId ?? null, error: null, unit: null, source: gaia ? 'Gaia DR4 gaia_source' : 'not in Gaia DR4' },
    { key: 'hip', label: 'Hipparcos number', value: entry?.hip ?? nonGaia?.hip ?? hipOf(entry), error: null, unit: null, source: 'Hipparcos' },
    { key: 'ra', label: `Right ascension (ICRS, ${epoch})`, value: raw.ra, error: null, unit: 'deg', source },
    { key: 'dec', label: `Declination (ICRS, ${epoch})`, value: raw.dec, error: null, unit: 'deg', source },
    { key: 'parallax', label: 'Parallax', value: raw.parallax, error: f(raw.parallaxError), unit: 'mas', source },
    { key: 'g', label: gaia ? 'G magnitude' : 'G magnitude (from V and V−I)', value: f(raw.g), error: null, unit: 'mag', source: gaia ? 'Gaia DR4 gaia_source' : `converted from ${hip}` },
    { key: 'bp_rp', label: 'BP−RP colour', value: f(raw.bpRp), error: null, unit: 'mag', source: 'Gaia DR4 gaia_source' },
    { key: 'v', label: 'V magnitude', value: entry?.vMag ?? null, error: null, unit: 'mag', source: hip },
    { key: 'b_v', label: 'B−V colour', value: entry?.bV ?? nonGaia?.bV ?? null, error: null, unit: 'mag', source: hip },
    { key: 'v_i', label: 'V−I colour', value: entry?.vI ?? null, error: null, unit: 'mag', source: hip },
    { key: 'radial_velocity', label: 'Radial velocity', value: f(raw.rv), error: f(raw.rvError), unit: 'km/s', source: 'Gaia DR4 gaia_source' },
    { key: 'teff_gaia', label: 'Temperature estimated by Gaia', value: v1 && v1Meta.teffSources[v1.teffSource] === 'Gaia DR4 teff' ? v1.teff : null, error: null, unit: 'K', source: 'Gaia DR4 gaia_source.teff' },
    ...['x', 'y', 'z'].map((a, i) => ({ key: `velocity_${a}`, label: `Velocity, galactic ${a}`, value: v1 && (v1Meta.moved.includes(v1.kind) || v1Meta.sky.includes(v1.kind)) ? f(v1.velocity[i]) : null, error: null, unit: 'km/s', source: v1 ? `computed; ${v1Meta.kinds[v1.kind]}` : 'only within 100 pc' })),
    { key: 'speed_error', label: 'Error of the speed', value: v1 ? f(v1.speedError) : null, error: null, unit: 'km/s', source: 'computed' },
    { key: 'a_g', label: 'Dust extinction A_G', value: dust ? f(dust.ag) : null, error: null, unit: 'mag', source: `computed; ${DUST_SOURCE}` },
    { key: 'spectrum', label: spectraMeta?.label ?? 'Mean BP/RP spectrum', value: spectrum ? `${spectrum.flux.length} fluxes, ${spectraMeta.nm.from} to ${spectraMeta.nm.from + (spectraMeta.nm.count - 1) * spectraMeta.nm.step} nm` : null, error: null, unit: spectraMeta?.units ?? null, source: spectraMeta?.release ?? 'Gaia DR4' },
  ];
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
 * nonGaia: the entry of a star not from Gaia or null; spectrum: { flux, error } or null; missingSpectrum: why there is none.
 */
export function starModel(input) {
  const { facts, raw, rawMeta, entry, nonGaia, v1, spectrum, spectraMeta, relations, today } = input; const v1Meta = rawMeta.v1;
  const source = nonGaia ? nonGaia.sourceName : rawMeta.origins[raw.origin]; const distance = distanceOf(raw); const dust = facts.dust ?? null;
  const absG = raw.g !== null && distance ? raw.g - 5 * Math.log10(distance.dist50) + 5 : null;
  const temperature = temperatureOf({ raw, dust, absG, entry, bV: nonGaia?.bV ?? null, relations, incomplete: input.incomplete });
  const all = { ...input, v1Meta, source, distance, dust, temperature };
  const bands = [lightBand(all), distanceBand(all), ageBand(all), dustBand(all), motionBand(all), planetsBand(all)];
  const gaia = raw.origin < 3; const sources = [
    gaia ? 'ESA Gaia DR4 (Gaia Collaboration et al. 2026): position, parallax, brightness, colour, radial velocity' : `${source}: position and parallax; ESA 1997, Hipparcos: brightness and colour`,
    ...(spectrum ? [`${spectraMeta.citation}; ${spectraMeta.calibration}`] : []),
    ...(temperature.kelvin !== null ? [relations.citation] : []),
    ...(dust?.ag != null ? ['Edenhofer et al. 2024, 3D dust map; the Gaia EDR3 extinction law'] : []),
    ...(v1 && v1Meta.kinds[v1.kind].includes('XHIP') ? ['Anderson & Francis 2012, XHIP: radial velocity'] : []),
    ...(entry?.planets?.length ? ['NASA Exoplanet Archive: planets'] : []),
    ...(entry ? [`Name: ${entry.nameSource}`] : []),
    'CIE 1931 colour matching functions (fit of Wyman, Sloan & Shirley 2013): the colours of the spectrum',
  ];
  return { name: nameOf(input), bands, raw: rawRows(all), planets: entry?.planets ?? [], sources, spectrum: spectrum ? { ...spectrum, meta: spectraMeta } : null, temperature, distance };
}
