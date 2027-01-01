// COS-V2-22: Living Cosmos on the first page: the place of its button and what a press does. Small on purpose: it comes with the page; step-back.js comes when the button is pointed at or
// focused, and nothing of the Cosmos page or of its data before a press. NOT DEPLOYED (only on the page that tools/cosmos-v2/build-entry-page.mjs makes).
import { placeButton } from './place-button.js';

const button = document.getElementById('cosmosEnter'); const hero = document.getElementById('hero'); const HISTORY_KEY = '__lumiCosmosEntry'; const PAGE = new URL('../../../living-cosmos-v2.html', import.meta.url);
const box = (e) => { const r = e?.getBoundingClientRect(); return r && r.width > 0 && r.height > 0 && getComputedStyle(e).display !== 'none' ? { left: r.left, right: r.right, top: r.top + scrollY, bottom: r.bottom + scrollY, w: r.width, h: r.height } : null; };
const union = (l) => ({ left: Math.min(...l.map((r) => r.left)), right: Math.max(...l.map((r) => r.right)), top: Math.min(...l.map((r) => r.top)), bottom: Math.max(...l.map((r) => r.bottom)) });
/** The words of a label, not the empty sides of its box. */
const wordsOf = (label) => { const range = document.createRange(); const l = []; const all = document.createTreeWalker(label, NodeFilter.SHOW_TEXT); while (all.nextNode()) { range.selectNodeContents(all.currentNode); for (const r of range.getClientRects()) if (r.width > 0 && all.currentNode.data.trim()) l.push({ left: r.left, right: r.right, top: r.top + scrollY, bottom: r.bottom + scrollY }); } return l.length ? union(l) : null; };
let gates = null;
async function place() {
  const labels = [...document.querySelectorAll('#hero .portal-label')].map(wordsOf).filter(Boolean); if (labels.length < 2) return; const width = hero.clientWidth; const height = Math.min(hero.clientHeight, innerHeight); /* the first page is taller than a phone that is turned */
  gates ??= (await import('../../gateway/portal-layout.js')).getPortalSlotGeometry; const circles = gates(innerWidth, innerHeight, 2).map((g) => ({ left: g.x - g.outerR, right: g.x + g.outerR, top: g.y - g.outerR, bottom: g.y + g.outerR }));
  const rounds = [...document.querySelectorAll('.atlas-telemetry-toggle, .runtime-control-toggle')].map(box).filter(Boolean); button.classList.add('is-beside'); const beside = { w: button.offsetWidth, h: button.offsetHeight }; button.classList.remove('is-beside');
  const at = (tight) => { button.classList.toggle('is-tight', tight); const nav = box(document.querySelector('.atlas-index')); const foot = Math.min(height, ...[box(document.querySelector('#hero .scroll-cue')), nav && nav.w > nav.h ? nav : null].filter(Boolean).map((r) => r.top)); return placeButton({ width, height, size: { w: button.offsetWidth, h: button.offsetHeight }, labels, gates: circles, hint: box(document.getElementById('gatewayEnterHint')), foot, rounds, beside }); };
  let p = at(false); if (p.tight) p = at(true); button.classList.toggle('is-beside', Boolean(p.beside)); button.classList.toggle('is-tight', p.tight && !p.beside); button.style.left = `${p.x}px`; button.style.top = `${p.y}px`; document.documentElement.classList.toggle('cosmos-enter-tight', p.tight && !p.beside); button.classList.add('is-placed');
}
let asked = 0; const soon = () => { cancelAnimationFrame(asked); asked = requestAnimationFrame(() => { place().catch((e) => { console.warn('[Living Cosmos] the place of the button', e); button.classList.add('is-placed'); }); }); };
addEventListener('resize', soon); document.fonts?.ready.then(soon); const watch = new MutationObserver(soon); for (const l of document.querySelectorAll('#hero .portal-label')) watch.observe(l, { attributes: true, attributeFilter: ['style'], childList: true, subtree: true }); soon();

let module = null; const load = () => { module ??= import('./step-back.js'); module.catch(() => { module = null; }); return module; };
for (const type of ['pointerenter', 'focus']) button.addEventListener(type, () => { load().catch(() => {}); });
let on = null; const renderer = () => window.LUMINOMORPHISM?.gateway?.renderer ?? null;
async function enter({ push = true, film = null } = {}) {
  if (on) return; on = true;
  try { const { stepBack } = await load(); on = stepBack({ button, stage: document.getElementById('stage'), page: PAGE, renderer: renderer(), geometry: gates, film, back: () => { if (history.state?.[HISTORY_KEY]) history.back(); else leave(); } }); if (push && film === null) history.pushState({ ...(history.state ?? {}), [HISTORY_KEY]: true }, ''); } catch (e) { console.warn('[Living Cosmos] the entrance could not be shown: its page is opened', e); location.href = PAGE.href; }
}
async function leave() { const was = on; if (!was?.leave) return; await was.leave(); on = null; }
button.addEventListener('click', () => { enter(); });
addEventListener('popstate', () => { if (history.state?.[HISTORY_KEY]) enter({ push: false }); else leave(); });
if (history.state?.[HISTORY_KEY]) { const { [HISTORY_KEY]: _, ...rest } = history.state; history.replaceState(rest, ''); } // loaded again: the first page
/** ?entry=1&t=<seconds>: that moment, still. */
const q = new URLSearchParams(location.search); if (q.has('entry') && q.get('t') !== null && Number.isFinite(Number(q.get('t')))) (async () => { const loading = document.getElementById('loadingScreen'); while (!renderer() || !button.classList.contains('is-placed') || (loading && !loading.classList.contains('hidden'))) await new Promise((r) => { setTimeout(r, 50); }); await new Promise((r) => { setTimeout(r, 2500); }); enter({ film: Math.min(9.6, Math.max(0, Number(q.get('t')))) }); })();
window.__cosmosPortal = { get on() { return on === true ? null : on; }, get asked() { return Boolean(module); }, place, enter, leave };
