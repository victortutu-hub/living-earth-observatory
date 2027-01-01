// COS-V2-13: the sheet "About this depth" (docs/design/cosmos-v2/Tier.dc.html): what a tier adds, how good its data are, its risks, its
// cost, its sources. Every figure comes from src/cosmos-v2/data/tier-facts.json (tools/cosmos-v2/build-tier-facts.mjs, with its date). It is
// not modal: the tiers stay within reach while it is open. Esc closes it. NOT DEPLOYED.
import { drawer } from './star-panel.js';

const n = (v) => v.toLocaleString('en-US'); const pct = (v) => `${v < 1 ? v.toFixed(2) : v < 10 ? v.toFixed(1) : v.toFixed(0)} %`;
/** The sections of the sheet of tier i: [{ title, parts: [text | { strong }], list }]. Pure. */
export function sheetSections(facts, i) {
  const t = facts.tiers[i]; const near = facts.tiers[0]; const day = facts.builtAt.slice(0, 10); const m = facts.measured; const S = (strong) => ({ strong });
  const quality = ['Typical distance error ', S(pct(t.medianErrorPercent)), ...(i ? [`, against ${pct(near.medianErrorPercent)} within ${near.pc} pc`] : []), '. Radial velocity for ', S(pct(t.velocityPercent)), ' of the stars.',
    ...(t.faintestAbsG === null ? [] : [' At its far edge the stars are about complete down to absolute magnitude ', S(String(t.faintestAbsG)), ': fainter ones, mostly red dwarfs, start to be missing.'])];
  // COS-V2-18: the doubtful distances, in plain words, from the data
  const doubtful = [S(`${n(t.removed)} stars`), ` were taken out of this depth: their distance is more likely false than true. About ${n(Math.round(t.falseLeft / 100) * 100)} false ones are probably still in it, and `, S(n(t.notJudged)), ' cannot be judged. We know from a test: Gaia also finds negative parallaxes, which cannot be real, and false positive ones should be about as many.'];
  const risks = [`${pct(t.softPercent)} of its stars have a distance error above 5 %: they are drawn soft.`, t.faintestAbsG === null ? 'Faint stars are missing.' : 'The faintest stars are missing, so the edge looks emptier than it is.', `Interstellar dust dims and reddens its stars: half of them by more than ${t.medianDustMag} mag.`, 'Close pairs that Gaia cannot split appear as one star.'];
  const cost = t.frameMs === null ? [`Up to ${t.megabytes} MB for all its stars. The time per frame is not measured yet.`]
    : [S(`${t.openMegabytes} MB`), ` read to show its whole sphere; all its stars alone are ${t.megabytes} MB. The data come in cubes, so stars just beyond its edge are read too, and the faintest may stay as summed light. `, S(`${t.frameMs} ms`), ` per frame${i ? ' with the nearer tiers on' : ''}, measured on ${m.where} (not on a phone)`];
  return [
    { title: 'What it adds', parts: [S(`${n(t.stars)} stars`), t.from ? ` between ${t.from} and ${t.pc} pc from the Sun.` : ` within ${t.pc} pc of the Sun.`] },
    { title: 'How good the data are', parts: quality }, { title: 'Doubtful distances', parts: doubtful }, { title: 'Risks', list: risks }, { title: 'Cost', parts: cost },
    { title: 'Sources', parts: [`ESA Gaia DR4; the bright stars it lacks from Hipparcos; distances from the parallax: Malhan & Bailer-Jones 2026; dust: Edenhofer et al. 2024. Every number on this sheet was computed from the data of the tier on ${day}.`] },
  ];
}
/** host: where the sheet goes; facts: tier-facts.json; tiers(): tier-strip.js tierButtons; toggle(i): the stars out to depth i (COS-V2-25). */
export function createTierSheet({ host = document.body, facts, tiers, toggle, onToggle = () => {} }) {
  const el = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) if (k === 'class') e.className = v; else e.setAttribute(k, v); e.append(...kids); return e; };
  const handle = el('button', { class: 'cv2-handle', type: 'button', 'aria-label': 'Make the drawer taller', 'aria-expanded': 'false' }); const title = el('h2', { id: 'cv2SheetTitle', tabindex: '-1' }); const tabs = el('div', { class: 'cv2-sheet-tabs', role: 'group', 'aria-label': 'Which depth' }); const body = el('div', { class: 'cv2-sheet-body', tabindex: '0', role: 'region', 'aria-label': 'About this depth' }); const foot = el('div', { class: 'cv2-sheet-foot' });
  const box = el('section', { id: 'cv2Sheet', role: 'dialog', 'aria-labelledby': 'cv2SheetTitle', hidden: '' }, handle, title, tabs, body, foot); host.append(box); let i = 0; let back = null;
  const close = () => { if (box.hidden) return; box.hidden = true; box.classList.remove('cv2-tall'); onToggle(false); if (box.contains(document.activeElement) || document.activeElement === document.body) back?.focus(); };
  function draw() {
    const t = tiers()[i]; title.textContent = `${i ? 'Going deeper' : 'The nearest depth'}: ${t.pc} parsecs`;
    tabs.replaceChildren(...tiers().map((x, k) => { const b = el('button', { class: 'cv2-tab', type: 'button', 'aria-pressed': String(k === i) }, `${x.pc} pc`); b.addEventListener('click', () => { i = k; draw(); tabs.children[k].focus(); }); return b; }));
    body.replaceChildren(...sheetSections(facts, i).map((s) => el('div', { class: 'cv2-sheet-part' }, el('h3', { class: 'cv2-caps' }, s.title), s.list ? el('ul', {}, ...s.list.map((x) => el('li', {}, x))) : el('p', {}, ...s.parts.map((p) => (typeof p === 'string' ? p : el('strong', {}, p.strong)))))));
    const at = [...foot.children].indexOf(document.activeElement); const idle = t.chosen || t.pending; const add = el('button', { class: `cv2-pill${idle ? '' : ' cv2-pill-full'}`, type: 'button', ...(t.available ? {} : { disabled: '' }), ...(idle ? { 'aria-disabled': 'true' } : {}) }, t.pending ? 'Loading these stars…' : t.chosen ? `The stars go to ${t.label}` : `Show the stars out to ${t.label}`); add.addEventListener('click', () => { if (!idle) toggle(i); }); const no = el('button', { class: 'cv2-pill', type: 'button' }, 'Close'); no.addEventListener('click', close);
    foot.replaceChildren(add, no, ...(t.available ? [] : [el('p', {}, t.reason)])); if (at >= 0) foot.children[at]?.focus({ preventScroll: true });
  }
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }); drawer(box, handle, close);
  return { box, open(which) { i = which; back = document.activeElement; box.hidden = false; draw(); body.scrollTop = 0; title.focus({ preventScroll: true }); onToggle(true); }, close, refresh() { if (!box.hidden) draw(); }, get openAt() { return box.hidden ? null : i; } };
}
