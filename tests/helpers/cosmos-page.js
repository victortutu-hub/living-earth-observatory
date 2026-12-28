// The Living Cosmos application with a page and a scene that only take notes (COS-02, COS-03).
import fs from 'node:fs';
import { expect, vi } from 'vitest';
import { startCosmos } from '../../src/cosmos/cosmos-app.js';
import { RING_RADII_PC, countWithinRings, createStarArrays, displayLight, fillStarArrays, starLight, uncertaintySegments } from '../../src/cosmos/cosmos-scene.js';

const asset = (name) => fs.readFileSync(new URL(`../../assets/cosmos/${name}`, import.meta.url));
const meta = JSON.parse(asset('cosmos-meta.json')); const names = JSON.parse(asset('cosmos-names.json'));

// ---- The application, with a page and a scene that only take notes.
export function page({ small = false, reduced = false, seen = false } = {}) {
  const els = new Map(); const frames = []; let clock = 0;
  const element = (id) => {
    const on = {}; const attributes = new Map(); const classes = new Set(id === 'body' ? ['is-starting'] : []);
    return { id, style: {}, textContent: '', hidden: id === 'cosmosSkip', checked: ['cosmosShowRings', 'cosmosShowSky'].includes(id), offsetWidth: 100, append(...c) { this.children.push(...c); }, replaceChildren(...c) { this.children = c; }, children: [],
      getAttribute: (k) => attributes.get(k) ?? null, setAttribute: (k, v) => attributes.set(k, String(v)), removeAttribute: (k) => attributes.delete(k),
      classList: { add: (...c) => c.forEach((x) => classes.add(x)), remove: (...c) => c.forEach((x) => classes.delete(x)), contains: (c) => classes.has(c) },
      addEventListener: (type, fn) => { on[type] = fn; }, fire: (type, event = {}) => on[type]?.({ preventDefault() {}, ...event }) };
  };
  const body = element('body'); const listeners = element('window');
  const doc = { body, getElementById: (id) => { if (!els.has(id)) els.set(id, element(id)); return els.get(id); }, createElement: element };
  const store = new Map(seen ? [['cosmos-opening-seen', '1']] : []);
  const win = { innerWidth: small ? 390 : 1440, innerHeight: small ? 844 : 900, devicePixelRatio: 1, performance: { now: () => clock },
    matchMedia: (q) => ({ matches: q.includes('reduced-motion') ? reduced : small }), addEventListener: listeners.addEventListener, setTimeout: (fn, ms) => setTimeout(fn, ms),
    requestAnimationFrame: (fn) => frames.push(fn), cancelAnimationFrame: () => { frames.length = 0; }, createImageBitmap: async () => ({ close() {} }), copied: [], navigator: { clipboard: { writeText: async (text) => { if (win.copyRefused) throw new Error('refused'); win.copied.push(text); } } } };
  const tick = (ms = 50) => { clock += ms; frames.splice(0).forEach((fn) => fn(clock)); };
  return { doc, win, body, tick, key: (key) => listeners.fire('keydown', { key }), $: doc.getElementById, storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) } };
}
export function kit({ project = () => null } = {}) {
  const cameras = []; const sets = []; const skies = []; const diagrams = []; const rings = []; const hosts = []; const focus = []; const hostStar = []; const caps = []; const sunAsStar = []; const motions = []; const times = []; let disposed = 0;
  const scene = { setStars: (p, a) => sets.push(a.count), setReveal() {}, setSegments() {}, setSky() {}, setSkyShown: (v) => skies.push(v), setRings: (v) => rings.push(v), setSegmentsShown() {}, setDiagram: (d) => diagrams.push(structuredClone(d)), setSun() {}, setHosts: (h) => hosts.push(h), setHostsShown() {}, setFocus: (d, px) => focus.push(px), setCamera: (c) => cameras.push(c), setHostStar: (i, fade) => hostStar.push([i, fade]), setLightCap: (l) => caps.push(l), setSunAsStar: (c, amount = 1) => sunAsStar.push(c ? { colour: c, amount } : null), setMotion: (m) => motions.push(m), setTime: (t, still) => times.push([t, still]), resize() {}, render() {}, project, dispose() { disposed += 1; } };
  return { cameras, sets, skies, diagrams, rings, hosts, focus, hostStar, caps, sunAsStar, motions, times, get disposed() { return disposed; }, loadScene: async () => ({ RING_RADII_PC, countWithinRings, createStarArrays, displayLight, fillStarArrays, starLight, uncertaintySegments, createCosmosScene: () => scene }) };
}
function runtimeOf(fail = () => false) {
  const asked = [];
  return { asked, abortAll: vi.fn(), fetchResource: async ({ url }) => {
    const name = url.split('/').pop(); asked.push(name); expect(url.startsWith('file:')).toBe(true);
    if (fail(name)) throw new Error('HTTP 503');
    return { data: name === 'cosmos-names.json' ? names : ['cosmos-motion.json', 'cosmos-figures.json', 'cosmos-star-colour.json'].includes(name) ? JSON.parse(asset(name)) : name.endsWith('.json') ? structuredClone(meta) : name.endsWith('.jpg') ? {} : asset(name) };
  } };
}
export const start = async (options = {}) => { const p = page(options); if (options.context2d) p.$('cosmosFigures').getContext = () => options.context2d; const k = kit(options); const runtime = runtimeOf(options.fail); const app = await startCosmos({ doc: p.doc, win: p.win, runtime, loadScene: k.loadScene, storage: p.storage }); return { p, k, runtime, app }; };
