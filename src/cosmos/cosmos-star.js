// COS-04: what the panel says about a star, pure (no DOM). Every line has its kind: OBSERVED (place, colour), COMPUTED (light
// time, temperature from the colour), REPORTED (planets), INTERPRETIVE (the type, read from the place on the diagram).
import { otherNames, starTitle } from './cosmos-names.js';

export const LIGHT_YEARS_PER_PC = 3.2616;
export const lightYears = (pc) => pc * LIGHT_YEARS_PER_PC;
export const formatLightYears = (pc) => lightYears(pc).toFixed(lightYears(pc) < 100 ? 2 : 1);
const thousands = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export const AU_PER_PC = 206264.806;
export const SHORT_PC = 0.1; // COS-06c: below it a distance is written in astronomical units
const LIGHT_HOURS_PER_AU = 499.004784 / 3600; // light travel time over 1 AU (IAU 2012)
/**
 * COS-06c: a distance below 0.1 pc, in AU with its light travel time: "23.5 AU (3.3 light-hours)", "~13,000 AU (75 light-days)".
 * From 1000 AU on two significant figures with "~": the distance between two stars is then the difference of two parallaxes.
 */
export function shortDistanceParts(pc) {
  const au = pc * AU_PER_PC; const hours = au * LIGHT_HOURS_PER_AU;
  const length = au < 100 ? au.toFixed(1) : au < 1000 ? String(Math.round(au)) : `~${thousands(Number(au.toPrecision(2)))}`;
  return { length: `${length} AU`, time: hours < 48 ? `${hours.toFixed(1)} light-hours` : `${Math.round(hours / 24)} light-days` };
}
export const formatShortDistance = (pc) => { const { length, time } = shortDistanceParts(pc); return `${length} (${time})`; };

/** The distance and its 16-84 % interval, with as many decimals as the interval needs to be seen (1 to 5). */
export function formatDistance({ dist16, dist50, dist84 }) {
  if (dist50 < SHORT_PC) return { value: formatShortDistance(dist50), interval: null }; // COS-06c (no star of the data is that near the Sun)
  if (dist16 === null || dist84 === null) return { value: `${dist50.toFixed(2)} pc`, interval: null };
  const digits = Math.min(5, Math.max(1, Math.ceil(-Math.log10(dist84 - dist16))));
  return { value: `${dist50.toFixed(Math.min(3, digits))} pc`, interval: `${dist16.toFixed(digits)}–${dist84.toFixed(digits)} pc` };
}

/**
 * The type, only where the diagram tells it; null elsewhere. INTERPRETIVE: the edges are a choice of this page.
 *   white dwarf: in the wide gap under the main sequence; giant: above it, on the red side;
 *   red dwarf / main-sequence star: within 1.5 magnitudes of the dwarf sequence of the colour relation; red from M0V (BP-RP 1.84).
 */
export function starType({ bpRp, absG }, relation) {
  if (bpRp === null || absG === null) return null;
  if (bpRp < 1.7 && absG > 10.5 + 2.2 * bpRp) return 'white dwarf';
  if (bpRp > 0.95 && bpRp < 2.5 && absG < 3.5) return 'giant';
  const p = relation; if (bpRp < p[0][0] || bpRp > p[p.length - 1][0]) return null;
  let i = 1; while (p[i][0] < bpRp) i += 1;
  const expected = p[i - 1][2] + ((bpRp - p[i - 1][0]) / (p[i][0] - p[i - 1][0])) * (p[i][2] - p[i - 1][2]);
  return Math.abs(absG - expected) > 1.5 ? null : bpRp >= 1.84 ? 'red dwarf' : 'main-sequence star';
}

export const HOST_MATCH = Object.freeze({
  'gaia-id': 'host matched by its Gaia identifier', 'gaia-id-dpac': 'host matched through the DPAC list of the nearest stars', 'hip-name': 'host matched by its HIP number',
});
export function formatPeriod(days) {
  if (!days) return 'period not given';
  return days < 1000 ? `${days < 10 ? days.toFixed(2) : days.toFixed(1)} days` : `${(days / 365.25).toFixed(1)} years`;
}
const planetLine = (p) => ({ name: p.name, text: `${p.method} · ${p.year} · ${formatPeriod(p.periodDays)}`, disputed: Boolean(p.controversial) });

export const NO_NAME = 'No common name · catalogued by Gaia DR4';
/** What stands for the name of a star without one. gaia: { id, state }; state: 'names' (they are not here yet), 'loading', 'failed'. */
function nameless(star, { id, state }) {
  if (state === 'names') return { title: 'Star', subtitle: null, note: 'Its name is still loading.' };
  if (id) return { title: `Gaia DR4 ${id}`, subtitle: NO_NAME, note: null };
  if (star.source !== 'Gaia DR4') return { title: 'Star', subtitle: null, note: 'Its name could not be loaded.' };
  return { title: state === 'loading' ? 'Gaia DR4 …' : 'Gaia DR4 star', subtitle: NO_NAME, note: state === 'loading' ? 'Its number is loading.' : state === 'failed' ? 'Its number could not be loaded. Choose the star again to retry.' : null };
}

/**
 * COS-DUP-01: the star is one of a pair (Hipparcos, Gaia DR4) whose parallaxes differ by more than 3 sigma, in a known multiple
 * system; one record is kept by the rule of the build (cosmos-meta.json sameStar) and the other is told here. null otherwise.
 */
export function disputedDistance(entry) {
  const d = entry?.distanceDisputed; if (!d?.other) return null;
  const o = d.other; const pc = 1000 / o.parallaxMas;
  return `Distance disputed: ${o.source} gives ${pc.toFixed(1)} pc (parallax ${o.parallaxMas.toFixed(2)} ± ${o.errorMas.toFixed(2)} mas${o.ruwe ? `, RUWE ${o.ruwe.toFixed(1)}` : ''}), ${d.sigma.toFixed(1)} σ from the value used here. A known multiple star: one record is kept by a fixed rule.`;
}

/** COS-V2-17b: why the temperature from the colour is not to be trusted (cosmos-colour.js temperatureDoubt). */
const DOUBTED = Object.freeze({ luminous: 'this one is far more luminous', hot: 'this one is hot and more luminous', red: 'for a star this red B−V hardly changes with the temperature', distance: 'without a brightness it is not known what kind of star it is' });
/** Everything the panel shows. star: cosmos-data.js; entry: its names and planets, or null; i: its index (0 is the nearest). */
export function starFacts(star, entry, i, relation, gaia = { id: null, state: null }) {
  const title = starTitle(entry); const type = starType(star, relation); const distance = formatDistance(star);
  const bV = star.colorSource === 'bV';
  const own = star.bV ?? null; // COS-V2-17b: B-V in place of a BP-RP that cannot be used
  const colour = own !== null ? { value: own.toFixed(3), index: 'B−V' } : star.bpRp !== null ? { value: star.bpRp.toFixed(3), index: 'BP−RP' } : bV && entry ? { value: entry.bV.toFixed(3), index: 'B−V' } : { value: bV ? '…' : 'not measured', index: bV ? 'B−V' : 'BP−RP' };
  const fromGaia = star.teffSource === 'Gaia DR4 teff' ? star.teff : null;
  const why = own === null ? '' : star.notUsed === 'bright' ? ` · Gaia’s BP−RP ${star.bpRp.toFixed(3)} is not used: the star is too bright for it` : star.notUsed === 'range' ? ` · Gaia’s BP−RP ${star.bpRp.toFixed(3)} is not used: it is outside the table` : '';
  const doubt = own === null ? null : star.tempDoubt ?? null; const round = (t) => `${thousands(Math.round(t / 10) * 10)} K`;
  const temperature = doubt ? { value: 'uncertain', source: `an ordinary star of this B−V has about ${round(star.colorTeff)}; ${DOUBTED[doubt]}${why}` } : star.colorTeff !== null
    ? { value: `${thousands(Math.round(star.colorTeff / 10) * 10)} K`, source: `from ${colour.index} (Mamajek’s dwarf sequence)${why}` }
    : { value: 'not from the colour', source: star.colorLabel ?? '' };
  return {
    i, kind: title?.kind ?? null, also: title ? otherNames(entry, title) : [], ...(title ? { title: title.text, subtitle: null, note: null } : nameless(star, gaia)),
    gaiaId: entry?.gaiaDr4 ?? gaia.id,
    type, nearest: i === 0, distance, lightYears: formatLightYears(star.dist50), colour,
    temperature: { ...temperature, kelvin: doubt ? null : star.colorTeff, gaia: fromGaia === null ? null : `${thousands(fromGaia)} K` },
    warning: star.teffConflict && !doubt ? `The two temperatures disagree by more than 25 %: ${temperature.value} from the colour, ${thousands(fromGaia)} K from Gaia DR4. Neither is certain.` : null,
    distanceDisputed: disputedDistance(entry),
    source: star.source, together: Boolean(entry?.combinedLight), onDiagram: star.bpRp !== null && star.absG !== null,
    planets: (entry?.planets || []).map(planetLine), hostMatch: entry?.planets?.length ? HOST_MATCH[entry.hostMatch] ?? entry.hostMatch : null,
  };
}

/** The stars with planets among the first `count`, and how many planets are reported around them. */
export function hostsWithin(entries, count) {
  const hosts = entries.filter((e) => e.i < count && e.planets?.length); const planets = hosts.flatMap((e) => e.planets);
  return { indices: hosts.map((e) => e.i), hosts: hosts.length, planets: planets.length, disputed: planets.filter((p) => p.controversial).length };
}
