// COS-06c: brightness above magnitude 0 drawn as a glare (in every view), distances below 0.1 pc in AU, the way into the sky
// of another star without a jump, the Gaia numbers in "Brightest in this sky" only when they are loaded already.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { start } from './helpers/cosmos-page.js';
import { createCosmosData } from '../src/cosmos/cosmos-data.js';
import { createGaiaIds } from '../src/cosmos/cosmos-ids.js';
import { DISC_LIGHT, GLARE, HALO, POINT_PX, STAR_FRAGMENT, STAR_VERTEX, createStarArrays, displayLight, drawnLight, fillStarArrays, glarePx, magnitudesOver, pointSize } from '../src/cosmos/cosmos-scene.js';
import { brightestFrom, formatSkyDistance } from '../src/cosmos/cosmos-sky-view.js';
import { formatDistance, formatShortDistance, shortDistanceParts } from '../src/cosmos/cosmos-star.js';

const file = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url));
const meta = JSON.parse(file('assets/cosmos/cosmos-meta.json')); const names = JSON.parse(file('assets/cosmos/cosmos-names.json'));
const full = createCosmosData(meta, file('assets/cosmos/stars-100pc.bin'), names); const ids = createGaiaIds(file('assets/cosmos/cosmos-ids.bin'), full.starCount());
const arrays = createStarArrays(full.starCount()); fillStarArrays(arrays, full, 0, arrays.count);
const place = (i) => { const s = full.starAt(i); return [s.x, s.y, s.z]; };
const apart = (i, j) => Math.hypot(...place(i).map((c, k) => c - place(j)[k]));
const sky = (i, n = 10) => brightestFrom({ positions: full.positions, absG: arrays.absG, count: full.starCount(), host: i, at: place(i), sunAbsG: meta.sun.absG, n });
const texts = (el) => [el.textContent, ...(el.children || []).flatMap(texts)].filter(Boolean).join(' | ');
const drawn = (m) => drawnLight(displayLight(m));
const PROXIMA = 0; const RIGIL = 1; const TOLIMAN = 2; const SIRIUS = 9;
const html = file('living-cosmos-v1.html').toString(); const app = file('src/cosmos/cosmos-app.js').toString();

describe('COS-06c: brightness above magnitude 0, a glare', () => {
  it('the light drawn follows the flux: from Proxima, Rigil Kentaurus clearly first, well above Sirius, Sirius above a magnitude 0 star', () => {
    expect([full.byName('Rigil Kentaurus'), full.byName('Toliman'), full.byName('Sirius')]).toEqual([RIGIL, TOLIMAN, SIRIUS]);
    const list = sky(PROXIMA); const m = (i) => list.find((s) => s.i === i).m;
    expect(m(RIGIL)).toBeCloseTo(-6.8, 1); expect(m(SIRIUS)).toBeCloseTo(-1.3, 1); // computed from the data
    expect(drawn(m(RIGIL))).toBe(Math.max(...list.map((s) => drawn(s.m)))); // the brightest source of this sky
    expect(drawn(m(RIGIL)) / drawn(m(SIRIUS))).toBeGreaterThan(2); expect(drawn(m(RIGIL))).toBeGreaterThan(drawn(m(TOLIMAN)));
    expect(drawn(m(SIRIUS)) / drawn(0)).toBeGreaterThan(1.4);
  });

  it('it grows with the flux, never in a step, up to its limit; below magnitude 0 there is none', () => {
    for (let m = 25; m > -12; m -= 0.05) { expect(drawn(m - 0.05)).toBeGreaterThanOrEqual(drawn(m)); expect(drawn(m - 0.05) - drawn(m)).toBeLessThan(0.05 * drawn(m) + 1); } // 0.05 mag: at most 5 %
    for (let m = 0; m <= 20; m += 0.5) { expect(glarePx(displayLight(m))).toBe(0); expect(magnitudesOver(displayLight(m))).toBe(0); }
    expect(glarePx(displayLight(-1))).toBeCloseTo(GLARE.px, 6); expect(glarePx(displayLight(-30))).toBeCloseTo(GLARE.px * Math.sqrt(GLARE.maxMag), 6);
    expect(drawn(-30)).toBe(drawn(-GLARE.maxMag - 1)); // the limit
    expect(pointSize(displayLight(-30))).toBe(pointSize(DISC_LIGHT)); expect(pointSize(DISC_LIGHT)).toBeLessThan(POINT_PX.max); // the disc stops at magnitude 0
    expect(DISC_LIGHT).toBeCloseTo(displayLight(0), 12);
  });

  it('the shaders: the disc capped, the glare from the magnitudes above 0; without a glare every pixel is the one of before', () => {
    expect(STAR_VERTEX).toContain(`light = min(light, ${DISC_LIGHT});`);
    expect(STAR_VERTEX).toContain(`vGlare = min(uDpr * ${GLARE.px}.0 * sqrt(min(over, ${GLARE.maxMag}.0)), 0.5 * uMaxPoint);`);
    expect(STAR_VERTEX).toContain('vBase = vRadius; vRadius = max(vRadius, vGlare);'); expect(STAR_VERTEX).toContain('vGlarePeak *= (1.0 - e) * shown; // no glare on the diagram');
    expect(STAR_FRAGMENT).toContain('float rb = r * (vRadius / vBase);'); expect(STAR_FRAGMENT).toContain('if (vGlare > 0.0)');
    expect(STAR_FRAGMENT).toContain('float core = exp(-pow(rb * vBase / vCore, 2.0)); float fade = 1.0 - rb;');
    expect(STAR_VERTEX).toContain(`smoothstep(${HALO.from}, ${HALO.full.toFixed(1)}, light)`);
  });

  it('it is said as STYLISATION; the list and the labels give the real magnitudes, without "*" or "drawn as"', () => {
    const glare = 'brightness above magnitude 0 shown as glare, not to scale';
    expect(html).toContain(`<p class="cosmos-not-sky"><b data-kind="stylised">STYLISATION</b> point glow · star sizes not to scale · ${glare} · golden Sun</p>`);
    expect(html).toContain(`<p class="cosmos-sky-only"><b data-kind="stylised">STYLISATION</b> point glow · star sizes not to scale · ${glare}<span class="cosmos-not-earth"> · the Sun drawn as a star</span></p>`); // COS-06g: the last part not from Earth
    expect(html).toContain(`<span>point glow · ${glare} · the way into the star</span>`);
    expect(html).not.toContain('drawn as magnitude 0'); expect(html).not.toContain('cosmos-sky-capped');
    expect(app).not.toContain('drawn as 0.0'); expect(app).not.toContain("' *'"); expect(app).not.toContain('setLightCap');
  });
});

describe('COS-06c: distances below 0.1 pc in AU', () => {
  it('with the light travel time; from 1000 AU on two significant figures and "~"', () => {
    expect(formatSkyDistance(apart(RIGIL, TOLIMAN))).toBe('28.1 AU (3.9 light-hours)'); // computed from the data
    expect(formatSkyDistance(apart(PROXIMA, RIGIL))).toBe('~13,000 AU (74 light-days)');
    expect(shortDistanceParts(apart(PROXIMA, RIGIL))).toEqual({ length: '~13,000 AU', time: '74 light-days' });
    expect(formatShortDistance(1 / 206264.806)).toBe('1.0 AU (0.1 light-hours)'); expect(formatShortDistance(500 / 206264.806)).toBe('500 AU (3 light-days)'); expect(formatShortDistance(300 / 206264.806)).toBe('300 AU (41.6 light-hours)');
    expect(formatSkyDistance(0.1)).toBe('0.10 pc'); expect(formatSkyDistance(0.0999)).toBe('~21,000 AU (119 light-days)');
    expect(formatDistance({ dist16: 0.049, dist50: 0.05, dist84: 0.051 }).value).toBe('~10,000 AU (60 light-days)'); expect(formatDistance(full.starAt(PROXIMA)).value).toBe('1.302 pc');
  });
});

describe('COS-06c: in the page', () => {
  const ready = async (options) => { const s = await start({ seen: true, ...options }); s.p.tick(); await s.app.loaded; for (let i = 0; i < 60; i += 1) s.p.tick(); return s; };
  const settle = () => new Promise((ok) => { setTimeout(ok, 0); });

  it('"This sky", the labels and the search write the short distances in AU', async () => {
    const { p, app, runtime } = await ready({ reduced: true }); const asked = runtime.asked.length; app.openSky(RIGIL); p.tick();
    const rows = p.$('cosmosSkyList').children; const toliman = rows.find((r) => texts(r).startsWith('Toliman'));
    expect(texts(toliman)).toBe('Toliman | −18.8 | 28.1 AU | 3.9 light-hours'); expect(texts(p.$('cosmosSkyList'))).not.toContain('*');
    expect(toliman.children[0].getAttribute('aria-label')).toBe('Toliman, magnitude −18.8, 28.1 AU (3.9 light-hours) from here');
    toliman.children[0].fire('click'); expect(app.chosen.i).toBe(TOLIMAN); p.tick();
    const marker = p.$('cosmosLabels').children.find((el) => el.className === 'cosmos-label cosmos-label-star'); expect(texts(marker)).toContain('magnitude −18.8 from here · 28.1 AU (3.9 light-hours)');
    const input = p.$('cosmosSearch'); input.value = 'Proxima'; input.fire('input'); expect(texts(p.$('cosmosSuggestions'))).toContain('~13,000 AU (74 light-days) from here');
    expect(runtime.asked.length).toBe(asked); app.destroy();
  }, 30000);

  it('"Brightest in this sky": the Gaia numbers of the stars without a name when they are loaded, else "Gaia DR4 star"; no request', async () => {
    const nameless = (i) => !full.entryAt(i) && full.starAt(i).source === 'Gaia DR4';
    const host = names.entries.map((e) => e.i).find((i) => i > 50 && i < 3000 && sky(i).some((s) => s.i !== 'sun' && nameless(s.i))); expect(host).toBeDefined();
    const without = sky(host).find((s) => s.i !== 'sun' && nameless(s.i)).i;
    const one = await ready({ reduced: true }); const asked = one.runtime.asked.length; one.app.openSky(host); one.p.tick(); await settle();
    expect(texts(one.p.$('cosmosSkyList'))).toContain('Gaia DR4 star'); expect(one.runtime.asked.length).toBe(asked); expect(one.app.ids).toBeNull(); one.app.destroy();
    const two = await ready({ reduced: true }); two.app.choose(without); await settle(); expect(two.app.ids).not.toBeNull(); const after = two.runtime.asked.length; // the numbers asked for by a star without a name, as before
    two.app.openSky(host); two.p.tick(); await settle();
    expect(texts(two.p.$('cosmosSkyList'))).toContain(`Gaia DR4 ${ids.at(without)}`); expect(texts(two.p.$('cosmosSkyList'))).not.toContain('Gaia DR4 star'); expect(two.runtime.asked.length).toBe(after); two.app.destroy();
  }, 60000);

  it('the way in: the Sun, the Milky Way, the rings and the names change with the camera, never more in a frame than during the flight', async () => {
    const { p, k, app, runtime } = await ready(); const asked = runtime.asked.length; const W = p.win.innerWidth; const H = p.win.innerHeight;
    app.scene.project = (x, y, z) => ({ x: W / 2 + 300 * (x + 0.5), y: H / 2 - 300 * (y - 1) }); // fixed places on screen: a label changes only by what the page decides, not by moving
    const labels = p.$('cosmosLabels').children; const seen = (el) => (el.style.visibility === 'visible' ? Number(el.style.opacity ?? 1) : 0);
    const frames = []; const smooth = (t) => t * t * t * (t * (6 * t - 15) + 10);
    const note = () => frames.push({ phase: app.sky ? (app.sky.entry ? 'entry' : 'in') : app.travel ? 'flight' : 'rest', flight: app.travel ? smooth(Math.min(1, app.travel.clock.t)) : null, k: app.sky ? (app.sky.entry ? smooth(Math.min(1, app.sky.entry.t)) : 1) : 0,
      sky: k.skies.at(-1), sun: k.sunAsStar.at(-1)?.amount ?? 0, rings: k.rings.at(-1), labels: labels.map(seen), at: k.cameras.at(-1).position });
    app.openSky(PROXIMA); for (let i = 0; i < 600 && !(app.sky && !app.sky.entry); i += 1) { p.tick(16); note(); } for (let i = 0; i < 5; i += 1) { p.tick(16); note(); }
    const entry = frames.findIndex((f) => f.phase === 'entry'); expect(entry).toBeGreaterThan(10); expect(frames.at(-1).phase).toBe('in');
    let flightStep = 0; for (let i = 1; i < entry; i += 1) if (frames[i].flight !== null && frames[i - 1].flight !== null) flightStep = Math.max(flightStep, frames[i].flight - frames[i - 1].flight);
    expect(flightStep).toBeGreaterThan(0.005); expect(flightStep).toBeLessThan(0.05);
    const range = (key) => { const v = frames.map((f) => f[key]); return Math.max(...v) - Math.min(...v) || 1; };
    const steps = { sky: [], sun: [], rings: [], labels: [] };
    for (let i = entry - 3; i < frames.length; i += 1) { // from the last frames of the flight into the star
      const a = frames[i - 1]; const b = frames[i];
      steps.sky.push(Math.abs(b.sky - a.sky) / range('sky')); steps.sun.push(Math.abs(b.sun - a.sun));
      steps.rings.push(Math.max(...b.rings.map((v, r) => Math.abs(v - a.rings[r])))); steps.labels.push(Math.max(...b.labels.map((v, l) => Math.abs(v - a.labels[l]))));
    }
    let entryStep = 0; for (let i = entry; i < frames.length; i += 1) entryStep = Math.max(entryStep, frames[i].k - frames[i - 1].k); // the camera's own way in
    expect(entryStep).toBeGreaterThan(0); expect(entryStep).toBeLessThan(0.02);
    for (const key of ['sky', 'sun', 'rings']) { expect(Math.max(...steps[key])).toBeLessThanOrEqual(entryStep + 1e-9); expect(Math.max(...steps[key].slice(0, 4))).toBeLessThanOrEqual(flightStep); } // with the camera; no step where the flight ends
    const pops = []; for (let i = entry - 3; i < frames.length; i += 1) frames[i].labels.forEach((v, l) => { const d = Math.abs(v - frames[i - 1].labels[l]); if (d > 2 * entryStep + 0.012) pops.push({ frame: i - entry, label: labels[l].className, from: frames[i - 1].labels[l], to: v, k: frames[i].k }); });
    expect(pops).toEqual([]); // a name goes in the first half of the way, the next comes in the second (0.01: below it place() hides a label)
    expect(frames.at(-1).sun).toBe(1); expect(frames[entry - 1].sun).toBe(0); expect(frames.at(-1).rings.every((v) => v === 0)).toBe(true);
    expect(frames[entry].labels.some((v) => v > 0.8)).toBe(true); // the names of the neighbourhood are still there when the way in starts
    expect(runtime.asked.length).toBe(asked); app.destroy();
  }, 60000);
});
