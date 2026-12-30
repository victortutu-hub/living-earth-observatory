// COS-V2-20: what a star is called on the page and how it is found, one rule for all of it. Pure (no DOM, no request). The names are those of the data (the names of v1,
// the Bright Star Catalogue, the IAU); here they are only written in full ("mu. Her Aa" -> "Mu Herculis A", "eps Eri b" -> "Epsilon Eridani b", "AD Leo" -> "AD Leonis") and
// read back from any way of typing them ("α Cen", "alf Cen", "Alpha Centauri" are one name). cosmos-names.js of v1 is used and not changed. NOT DEPLOYED.
import { plain, starTitle, otherNames, writtenDesignation } from '../../cosmos/cosmos-names.js';

export const NAMES_FORMAT = 'luminomorphism.cosmos-v2-names/1';
const ABBR = ('And Ant Aps Aql Aqr Ara Ari Aur Boo CMa CMi CVn Cae Cam Cap Car Cas Cen Cep Cet Cha Cir Cnc Col Com CrA CrB Crt Cru Crv Cyg Del Dor Dra Equ Eri For Gem Gru Her Hor Hya Hyi Ind LMi Lac Leo Lep Lib Lup Lyn Lyr Men Mic Mon Mus Nor Oct Oph Ori '
  + 'Pav Peg Per Phe Pic PsA Psc Pup Pyx Ret Scl Sco Sct Ser Sex Sge Sgr Tau Tel TrA Tri Tuc UMa UMi Vel Vir Vol Vul').split(' ');
/** The genitive of a constellation ("Cen" -> "Centauri"): the words of v1. */
export const GENITIVE = Object.freeze(Object.fromEntries(ABBR.map((a) => [a, writtenDesignation(`alf ${a}`).text.slice('Alpha '.length)])));
// the letter, the sign, and the short forms in use (SIMBAD, Bright Star Catalogue)
const LETTERS = 'Alpha α alf alp,Beta β bet,Gamma γ gam,Delta δ del,Epsilon ε eps,Zeta ζ zet,Eta η,Theta θ tet the,Iota ι iot,Kappa κ kap,Lambda λ lam,Mu μ,Nu ν,Xi ξ ksi,Omicron ο omi,Pi π,Rho ρ,Sigma σ sig,Tau τ,Upsilon υ ups,Phi φ,Chi χ,Psi ψ,Omega ω ome'.split(',').map((s) => s.split(' '));
const LETTER = new Map(LETTERS.flatMap(([name, sign, ...short]) => [name.toLowerCase(), sign, ...short].map((s) => [s, name]))); const SIGNS = new Map([...LETTERS.map(([name, sign]) => [sign, name]), ['ϵ', 'Epsilon'], ['ϑ', 'Theta'], ['ϕ', 'Phi'], ['ς', 'Sigma'], ['µ', 'Mu']]);
const CON = new Map(ABBR.flatMap((a) => [[a.toLowerCase(), a], [GENITIVE[a].toLowerCase(), a]])); const alternatives = (l) => l.slice().sort((a, b) => b.length - a.length).join('|');
const FORM = new RegExp(`^(?:(${alternatives([...LETTER.keys()].filter((k) => /^[a-z]+$/.test(k)))}|[a-z]) ?0?(\\d)?|(\\d{1,3})|([a-z]{2}|v\\d{3,4})) (${alternatives([...CON.keys()])})(?: ([a-z])([a-d])?)?$`);
/** Lower case, no accents, the Greek signs as words, superscripts as figures; what a text is compared by when it is not a designation. */
export const folded = (text) => plain(String(text).normalize('NFC').replace(/[α-ωΑ-Ωϵϑϕµ]/g, (c) => ` ${SIGNS.get(c.toLowerCase()) ?? c} `).replace(/([⁰¹²³⁴⁵⁶⁷⁸⁹])/g, (c) => `0${'⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c)} `).replace(/(\w)[.’'](?=\s|\d|$)/g, '$1'));
/** A Bayer or Flamsteed designation or the name of a variable star, however it is written: { kind, letter, index, con, component } or null. */
export function designationOf(text) {
  const t = folded(text).replace(/^([a-z]+) 0?(\d) /, '$1 0$2 '); const m = FORM.exec(t); if (!m) return null; const [, letter, index, number, variable, con, a, b] = m; const component = a ? `${a.toUpperCase()}${b ?? ''}` : null; const base = { index: index ? Number(index) : null, con: CON.get(con), component };
  if (number) return { kind: 'Flamsteed', letter: String(Number(number)), ...base }; if (variable) return { kind: 'variable', letter: variable.toUpperCase(), ...base };
  const greek = LETTER.get(letter); return { kind: 'Bayer', letter: greek ?? (/(?:^|\s)([A-Za-z])/.exec(String(text))?.[1] ?? letter), ...base };
}
/** The stars whose A or B the data hold as two, so "Ba" and "Bb" both stay as they are; everywhere else "Aa" is A (tests/cos-v2-20-names.test.js compares it with the data). */
export const SPLIT = Object.freeze(['eps Ind B']);
const sup = (n) => (n === null ? '' : '⁰¹²³⁴⁵⁶⁷⁸⁹'[n]);
const splitKeys = new Set(SPLIT.map((s) => keyOf(designationOf(s)))); // the component without its second letter
export const componentOf = (d) => (d.component && d.component.length === 2 && !splitKeys.has(keyOf({ ...d, component: d.component[0] })) ? d.component[0] : d.component);
export const written = (d) => `${d.letter}${sup(d.index)} ${GENITIVE[d.con]}${d.component ? ` ${componentOf(d)}` : ''}`;
/** One text per designation: "alpha 01 crucis a". */
export function keyOf(d, { index = true } = {}) { return `${d.letter}${d.index !== null && index ? ` 0${d.index}` : ''} ${GENITIVE[d.con]}${d.component ? ` ${d.component}` : ''}`.toLowerCase(); }

const PLANET = /^(.+) ([b-z])$/; const RAW = new RegExp(`^(?:[A-Za-z]{1,3}\\.?\\d{0,2}|\\d{1,3}|V\\d{3,4}|Proxima) (?:${ABBR.join('|')})(?: [A-D][a-d]?)?$`);
/** A name of the data as the page shows it. Names that are no designation stay as they are. */
export function shownName(name) {
  if (!name) return name; if (!RAW.test(name)) return name; if (name.startsWith('Proxima ')) return `Proxima ${GENITIVE[name.slice(8)] ?? name.slice(8)}`;
  const two = /^([A-Z]{2}) (\w{3})(?: ([A-D][a-d]?))?$/.exec(name); const d = two ? { kind: 'variable', letter: two[1], index: null, con: two[2], component: two[3] ?? null } : designationOf(name); return d ? written(d) : name; // "MU Leo" is a variable star, "mu Leo" is Mu Leonis
}
/** The name of a planet: that of its star written in full, and its letter. */
export function shownPlanet(name) { const m = PLANET.exec(name ?? ''); return m ? `${shownName(m[1])} ${m[2]}` : name; }

/** The data of v1 call this star by its designation and only add the IAU name; the page does the same everywhere (the constellations have it as "Ran"). */
const BY_DESIGNATION = new Map([['Ran', 'eps Eri']]);
/** An IAU name as the page shows it. */
export const properName = (name) => shownName(BY_DESIGNATION.get(name) ?? name);
/** What a star is called: { text, raw, kind } as starTitle of v1, written in full; null without a name. */
export function titleOf(entry) {
  if (!entry) return null; const raw = BY_DESIGNATION.get(entry.name); if (raw) return { text: shownName(raw), raw, kind: 'Bayer' };
  const t = starTitle(entry); if (!t) return null; const own = t.kind === 'IAU' && t.raw !== entry.name && writtenDesignation(entry.name) ? { raw: entry.name, kind: writtenDesignation(entry.name).kind } : t; return { ...own, text: shownName(own.raw ?? t.text) };
}
/** Its other names, written in full, once each. */
export function alsoOf(entry, title) { if (!entry) return []; const seen = new Set([folded(title.text)]); return otherNames({ ...entry, aliases: [entry.name, ...(entry.aliases ?? [])] }, title).map((n) => { const d = designationOf(n); return d && d.kind !== 'variable' ? written(d) : shownName(n); }).filter((n) => { const k = folded(n); if (seen.has(k)) return false; seen.add(k); return true; }); }

/** The texts a name is found by. */
function keysOf(name) { const d = designationOf(name); return d ? [...new Set([keyOf(d), keyOf({ ...d, component: componentOf(d) }), ...(d.index === null ? [] : [keyOf(d, { index: false })])])] : [folded(name)]; }
/** What was typed, as those texts are written; a name still being typed stays as it is. */
export const askedKey = (text) => { const d = designationOf(text); return d ? keyOf(d) : folded(text); };
/**
 * The search over stars: rows { title, names: [...], g (null: not known), ... }. (text, most) -> [{ row, title, matched, rank, key }], nearest to the words first:
 * 0 the whole name, 1 the name begins so (then "Alpha Centauri" gives A, B and Proxima), 2 one of its words does, 3 written together; the same rank: in the order of the names, a component before the next.
 */
export function createNameSearch(rows) {
  const keys = rows.flatMap((row) => [...new Map(row.names.flatMap((n) => keysOf(n).map((key) => [key, n])))].map(([key, name]) => ({ row, key, name, tight: key.replaceAll(' ', '') })));
  return (text, most = 8) => {
    const q = askedKey(text); if (!q) return []; const tight = q.replaceAll(' ', ''); const best = new Map();
    for (const k of keys) { const rank = k.key === q || k.tight === tight ? 0 : k.key.startsWith(q) ? 1 : k.key.includes(` ${q}`) ? 2 : k.tight.startsWith(tight) ? 3 : 9; if (rank === 9) continue; const old = best.get(k.row); if (!old || rank < old.rank || (rank === old.rank && k.key < old.key)) best.set(k.row, { rank, key: k.key, name: k.name }); }
    return [...best].map(([row, m]) => { const d = designationOf(m.name); return { row, title: row.title, matched: d && !/^[A-Z]{2} /.test(m.name) ? written(d) : shownName(m.name), rank: m.rank, key: m.key }; }).sort((a, b) => a.rank - b.rank || (a.key < b.key ? -1 : a.key > b.key ? 1 : (a.row.g ?? 99) - (b.row.g ?? 99))).slice(0, most);
  };
}
/** The one star a text names: that with exactly this name; a designation without its component: the first of its components ("Alpha Centauri": A). Null: none. */
export function theOne(search, text) { const l = search(text, 40); if (l[0]?.rank === 0) return l[0].row; const d = designationOf(text); if (!d || d.component) return null; const q = askedKey(text); return l.find((x) => x.rank === 1 && x.key.startsWith(`${q} `))?.row ?? null; }
