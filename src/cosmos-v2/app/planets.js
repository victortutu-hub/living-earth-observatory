// COS-V2-19: the stars with planets, the list. Pure (no DOM, no request). The planets are those of the NASA Exoplanet Archive for the stars within 100 pc, as v1 matched
// them to Gaia (assets/cosmos/cosmos-names.json). What is "confirmed" is what the archive lists as confirmed; nothing more is said of a planet. NOT DEPLOYED.
import { plain } from '../../cosmos/cosmos-names.js';
import { pcOf } from './sky.js';

export const ORDERS = Object.freeze({ distance: 'Nearest first', planets: 'Most planets first' });
/** rows: [k, name, pc, planets, those the archive marks as controversial] -> objects. */
export const hostsOf = (rows) => rows.map(([k, name, pc, planets, doubted]) => ({ k, name, pc, planets, doubted, key: ` ${plain(name)}` }));
/** The hosts whose name has a word that begins with what was typed (a part written together too), in the order asked for. */
export function findHosts(hosts, text = '', order = 'distance') {
  const q = plain(text); const tight = q.replaceAll(' ', ''); const list = q ? hosts.filter((h) => h.key.includes(` ${q}`) || h.key.replaceAll(' ', '').startsWith(tight)) : hosts.slice();
  return list.sort(order === 'planets' ? (a, b) => b.planets - a.planets || a.pc - b.pc : (a, b) => a.pc - b.pc);
}
const n0 = (v) => v.toLocaleString('en-US'); export const planetsWord = (n) => `${n0(n)} planet${n === 1 ? '' : 's'}`;
export const hostLine = (h) => `${pcOf(h.pc)} · ${planetsWord(h.planets)}`;
const day = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** What the page says of the list: { count, source, note }. */
export function planetsWords({ hosts, source, date }) {
  const planets = hosts.reduce((s, h) => s + h.planets, 0); const doubted = hosts.reduce((s, h) => s + h.doubted, 0);
  return { count: `${n0(hosts.length)} stars within 100 pc with ${planetsWord(planets)}.`, source: `Confirmed planets, as listed by the ${source} on ${day(date)}.`, note: doubted ? `The archive marks ${n0(doubted)} of them as controversial.` : null };
}
