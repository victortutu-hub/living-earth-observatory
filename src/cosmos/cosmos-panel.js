// COS-04: the page side of the chosen star: its panel, and the search field with its suggestions. The words come from
// cosmos-star.js and cosmos-names.js.
import { legendGradient, legendPosition } from './cosmos-colour.js';

export function createStarPanel({ doc }) {
  const $ = (id) => doc.getElementById(id);
  const make = (tag, className, ...inside) => { const el = doc.createElement(tag); el.className = className; for (const x of inside) if (typeof x === 'string') el.textContent = x; else if (x) el.append(x); return el; };
  const fact = (name, value, small) => make('div', '', make('dt', '', name), make('dd', '', value), small ? make('dd', 'cosmos-star-small', small) : null);
  const tag = (kind, text) => { const b = make('b', '', kind.toUpperCase()); b.setAttribute('data-kind', kind); return make('p', '', b, make('span', '', text)); };
  $('cosmosStarBar').style.background = legendGradient();
  return {
    show(f) {
      $('cosmosStarName').textContent = f.title; $('cosmosStarName').classList[f.subtitle ? 'add' : 'remove']('is-number');
      const type = [f.type && f.type[0].toUpperCase() + f.type.slice(1), f.nearest && 'nearest star to the Sun'].filter(Boolean).join(' · ');
      $('cosmosStarType').textContent = f.subtitle ?? type;
      const also = [f.subtitle && type, f.also.length && `Also ${f.also.join(' · ')}`, f.note].filter(Boolean).join(' · ');
      $('cosmosStarAlso').textContent = also; $('cosmosStarAlso').hidden = !also;
      $('cosmosStarCopy').hidden = !f.gaiaId; $('cosmosStarCopy').textContent = 'Copy Gaia ID'; $('cosmosStarCopy').title = f.gaiaId ? `Gaia DR4 ${f.gaiaId}` : '';
      const t = f.temperature.kelvin; $('cosmosStarScale').hidden = t === null;
      if (t !== null) $('cosmosStarMark').style.left = `${(100 * Math.min(1, Math.max(0, legendPosition(t)))).toFixed(1)}%`;
      $('cosmosStarFacts').replaceChildren(
        fact('Distance', f.distance.value, f.distance.interval ? `16–84 %: ${f.distance.interval}` : 'no published error'),
        fact('Light travel', `${f.lightYears} years`),
        fact(`Colour, ${f.colour.index}`, f.colour.value, f.together ? 'the light of the pair together' : null),
        fact('Temperature', f.temperature.value, [f.temperature.source, f.temperature.gaia && !f.warning && `Gaia DR4: ${f.temperature.gaia}`].filter(Boolean).join(' · ')),
      );
      const warning = [f.warning, f.distanceDisputed].filter(Boolean).join(' '); // COS-DUP-01: the disputed distance too
      $('cosmosStarWarning').textContent = warning; $('cosmosStarWarning').hidden = !warning;
      $('cosmosStarFastText').textContent = f.fast ?? ''; $('cosmosStarFast').hidden = !f.fast; // COS-06d: INTERPRETIVE, only in the Time mode
      $('cosmosStarPlanets').hidden = !f.planets.length;
      $('cosmosStarPlanetCount').textContent = f.planets.length === 1 ? '1 planet' : `${f.planets.length} planets`;
      $('cosmosStarPlanetList').replaceChildren(...f.planets.map((p) => make('li', '', make('strong', '', p.name), make('span', '', p.text), p.disputed ? make('em', '', 'disputed in the archive') : null)));
      $('cosmosStarMatch').textContent = f.hostMatch ?? '';
      $('cosmosStarTags').replaceChildren(...[
        tag('observed', `position · ${f.source}`),
        f.colour.value !== 'not measured' && tag('observed', `colour · ${f.colour.index === 'BP−RP' ? 'Gaia DR4' : 'Hipparcos (ESA 1997)'}`),
        tag('computed', t === null ? 'light travel' : `light travel · temperature from ${f.colour.index}`),
        f.planets.length && tag('reported', 'planets · NASA Exoplanet Archive'),
        f.type && tag('interpretive', 'type, from the place on the HR diagram'),
      ].filter(Boolean));
      $('cosmosStar').hidden = false;
    },
    hide() { $('cosmosStar').hidden = true; },
    setCopied(ok) { $('cosmosStarCopy').textContent = ok ? 'Copied' : 'Copying is not allowed here'; },
    /** The button: to the star, or back to the Sun once there. off: a word instead of a flight. */
    setAction(text) { $('cosmosStarFly').textContent = text; },
  };
}

/** The field: suggestions under it, arrows to move, Enter to take one, Esc to close. find(text) -> [{ i, title, note, off }], or a message. */
export function createSearchBox({ doc, signal, find, onPick }) {
  const input = doc.getElementById('cosmosSearch'); const list = doc.getElementById('cosmosSuggestions');
  let found = []; let at = -1;
  const close = () => { found = []; at = -1; list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
  const mark = (next) => {
    at = next; list.children && [...list.children].forEach((el, k) => el.setAttribute('aria-selected', String(k === at)));
    if (at >= 0) input.setAttribute('aria-activedescendant', `cosmosSuggestion${at}`); else input.removeAttribute('aria-activedescendant');
  };
  const take = (k) => { const s = found[k]; if (!s || s.off) return; input.value = s.title; close(); onPick(s.i); };
  const look = () => {
    const text = (input.value ?? '').trim(); if (!text) { close(); return; }
    const result = find(text); found = Array.isArray(result) ? result : [];
    list.replaceChildren(...(found.length ? found : [{ title: typeof result === 'string' ? result : 'No star of this name in the data', none: true }]).map((s, k) => {
      const el = doc.createElement('li'); el.id = `cosmosSuggestion${k}`; el.setAttribute('role', 'option'); el.setAttribute('aria-selected', 'false');
      if (s.off || s.none) el.setAttribute('aria-disabled', 'true');
      const name = doc.createElement('span'); name.textContent = s.title; el.append(name);
      if (s.note) { const note = doc.createElement('small'); note.textContent = s.note; el.append(note); }
      el.addEventListener('pointerdown', (event) => { event.preventDefault(); if (!s.none) take(k); }, { signal }); // before the field loses the focus
      return el;
    }));
    list.hidden = false; input.setAttribute('aria-expanded', 'true'); mark(found.length ? 0 : -1);
  };
  input.addEventListener('input', look, { signal });
  input.addEventListener('focus', look, { signal });
  input.addEventListener('blur', close, { signal });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); if (!found.length) look(); else mark((at + (event.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length); }
    else if (event.key === 'Enter') { event.preventDefault(); take(at); }
    else if (event.key === 'Escape' && !list.hidden) { event.preventDefault(); event.stopPropagation?.(); close(); }
  }, { signal });
  /** The same search again, if its answer is still on the screen: something it waited for has come. */
  const again = () => { if (!list.hidden) look(); };
  return { look, again, close, get found() { return found; } };
}
