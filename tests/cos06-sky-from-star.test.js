// COS-06: the sky from another star: the magnitudes from there, the Sun as a star, the host not drawn, the cap of the very
// near stars, the limits of the data said on the page, the way in and out, no new request.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { start } from './helpers/cosmos-page.js';
import { createCosmosData } from '../src/cosmos/cosmos-data.js';
import { FOV_DEG } from '../src/cosmos/cosmos-camera.js';
import { NO_CAP, STAR_VERTEX, apparentMagnitude as sceneMagnitude, createStarArrays, fillStarArrays } from '../src/cosmos/cosmos-scene.js';
import { DATA_LIMIT_TEXT, MAP_TEXT, SKY_VIEW, apparentMagnitude, brightestFrom, createSkyLook, entryPose, formatMagnitude, formatSkyDistance, lookToward, skyTexts, sunMagnitudeFrom } from '../src/cosmos/cosmos-sky-view.js';

const file = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url));
const meta = JSON.parse(file('assets/cosmos/cosmos-meta.json')); const names = JSON.parse(file('assets/cosmos/cosmos-names.json'));
const full = createCosmosData(meta, file('assets/cosmos/stars-100pc.bin'), names);
const html = file('living-cosmos-v1.html').toString(); const css = file('styles/cosmos.css').toString();
const arrays = createStarArrays(full.starCount()); fillStarArrays(arrays, full, 0, arrays.count);
const place = (i) => { const s = full.starAt(i); return [s.x, s.y, s.z]; };
const sky = (i, n) => brightestFrom({ positions: full.positions, absG: arrays.absG, count: full.starCount(), host: i, at: place(i), sunAbsG: meta.sun.absG, n });
const texts = (el) => [el.textContent, ...(el.children || []).flatMap(texts)].filter(Boolean).join(' | ');
const SUN_ABS_G = 4.665;

describe('COS-06: the magnitudes from another star', () => {
  it('the rule is the one of the page: m = M_G + 5 log10(d / 10 pc)', () => {
    for (const [absG, d] of [[4.665, 1.302], [13.45, 0.001], [-5, 90]]) expect(apparentMagnitude(absG, d)).toBe(sceneMagnitude(absG, d));
    expect(meta.sun.absG).toBe(SUN_ABS_G);
  });

  it('the Sun from Proxima Centauri and from Sirius (computed values)', () => {
    const proxima = full.byName('Proxima Centauri'); const sirius = full.byName('Sirius'); expect([proxima, sirius]).toEqual([0, 9]);
    // Proxima: d = 1.30204 pc, 4.665 + 5 log10(0.130204) = 0.238. Sirius: d = 2.63706 pc, 4.665 + 5 log10(0.263706) = 1.771.
    expect(sunMagnitudeFrom(place(proxima), SUN_ABS_G)).toBeCloseTo(0.238, 2);
    expect(sunMagnitudeFrom(place(sirius), SUN_ABS_G)).toBeCloseTo(1.771, 2);
    expect(formatMagnitude(sunMagnitudeFrom(place(proxima), SUN_ABS_G))).toBe('0.2');
    expect(skyTexts({ hostName: 'Proxima Centauri', dSun: 1.302, radius: 100, sunMag: 0.238 }).sentence).toBe('From Proxima Centauri, the Sun would be a magnitude 0.2 star.');
    expect([formatMagnitude(-0.04), formatMagnitude(-1.46), formatMagnitude(3.25)]).toEqual(['0.0', '−1.5', '3.3']);
  });

  it('the host is not in its own sky, the Sun is; the list is the ten brightest, brightest first', () => {
    for (const i of [0, 1, 9, full.byName('Vega')]) {
      const list = sky(i); expect(list).toHaveLength(SKY_VIEW.listSize); expect(list.some((s) => s.i === i)).toBe(false);
      for (let k = 1; k < list.length; k += 1) expect(list[k].m).toBeGreaterThanOrEqual(list[k - 1].m);
    }
    const fromProxima = sky(0); expect(fromProxima.map((s) => s.i).slice(0, 2)).toEqual([1, 2]); // Alpha Centauri A and B, 0.07 pc away
    const sun = fromProxima.find((s) => s.i === 'sun'); expect(sun.m).toBeCloseTo(0.238, 2); expect(sun.d).toBeCloseTo(1.302, 3);
    // A slow look at every star gives the same ten.
    const all = []; for (let i = 1; i < full.starCount(); i += 1) if (arrays.absG[i] < 90) all.push(apparentMagnitude(arrays.absG[i], Math.hypot(...place(i).map((c, k) => c - place(0)[k]))));
    all.push(sun.m); all.sort((a, b) => a - b); fromProxima.forEach((s, k) => expect(s.m).toBeCloseTo(all[k], 9));
    expect(STAR_VERTEX).toContain('if (gl_VertexID == uHostIndex) { vPeak *= 1.0 - uHostFade; vGlarePeak *= 1.0 - uHostFade; }');
  }, 20000);

  it('a very near star keeps its real magnitude in the list; COS-06c: nothing is capped, it is written in AU', () => {
    const fromA = sky(1, 3); const b = fromA[0]; expect(b.i).toBe(2); expect(b.d * 206264.8).toBeGreaterThan(20); expect(b.d * 206264.8).toBeLessThan(40); // B is ~23 AU from A in the data
    expect(b.m).toBeLessThan(-15); expect(b).not.toHaveProperty('capped');
    expect(formatSkyDistance(b.d)).toMatch(/^\d+\.\d AU \(\d+\.\d light-hours\)$/); expect(formatSkyDistance(1.302)).toBe('1.30 pc'); expect(formatSkyDistance(57.31)).toBe('57.3 pc');
    expect(STAR_VERTEX).toContain('light = min(light, uMaxLight);'); expect(NO_CAP).toBeGreaterThan(1e20); expect(SKY_VIEW.capMag).toBe(0); // the page never sets a cap
  });

  it('the limits of the data: the 100 pc sentence, the reach away from the Sun, a stronger warning beyond 50 pc', () => {
    expect(DATA_LIMIT_TEXT).toBe("Only stars within 100 pc of the Sun are in this data. Distant luminous stars that dominate Earth's night sky, such as Rigel and Deneb, are missing.");
    const near = skyTexts({ hostName: 'Proxima Centauri', dSun: 1.302, radius: 100, sunMag: 0.238 });
    expect(near.coverage).toBe('In the direction away from the Sun, the data reaches only 98.7 pc from here.'); expect(near.far).toBeNull(); expect(near.set).toBeNull();
    const far = skyTexts({ hostName: 'X', dSun: 62.5, radius: 100, sunMag: 8.6 }); expect(far.coverage).toContain('only 37.5 pc'); expect(far.far).toContain('more than 50 pc'); expect(far.far).toContain('37.5 pc');
    expect(skyTexts({ hostName: 'X', dSun: 50, radius: 100, sunMag: 8 }).far).toBeNull();
    expect(skyTexts({ hostName: 'X', dSun: 3, radius: 25, sunMag: 2 }).set).toContain('within 25 pc are loaded');
    expect(MAP_TEXT).toBe('Milky Way as seen from the Sun; from within 100 pc it looks almost the same');
  });

  it('the camera only turns; the field stays between 30 and 120 degrees; the entry ends in the star, turned to the Sun', () => {
    const look = createSkyLook({ ...lookToward(place(0), [0, 0, 0]) }); expect(look.fovDeg).toBe(60);
    for (let k = 0; k < 40; k += 1) look.zoom(0.8); expect(look.fovDeg).toBe(30); for (let k = 0; k < 40; k += 1) look.zoom(1.3); expect(look.fovDeg).toBe(120);
    look.turn(0, 10); expect(look.el).toBeCloseTo(SKY_VIEW.maxElevation, 9);
    const at = place(0); const toSun = lookToward(at, [0, 0, 0]); const f = [Math.cos(toSun.el) * Math.cos(toSun.az), Math.cos(toSun.el) * Math.sin(toSun.az), Math.sin(toSun.el)];
    const from = { position: at.map((c) => c + 0.05), forward: [0, 1, 0], fovDeg: FOV_DEG }; const to = { position: at, forward: f, fovDeg: 60 };
    expect(entryPose(from, to, 0)).toMatchObject({ position: from.position, fovDeg: FOV_DEG, hostFade: 0 });
    const end = entryPose(from, to, 1); expect(end.position).toEqual(at); expect(end.hostFade).toBe(1); end.forward.forEach((v, k) => expect(v).toBeCloseTo(-at[k] / Math.hypot(...at), 9));
    expect(entryPose(from, to, 0.5).hostFade).toBe(1); // gone before the camera reaches the star
  });
});

describe('COS-06: in the page', () => {
  const ready = async (options) => { const s = await start({ seen: true, ...options }); s.p.tick(); await s.app.loaded; for (let i = 0; i < 60; i += 1) s.p.tick(); return s; };
  const run = (p, n = 200) => { for (let i = 0; i < n; i += 1) p.tick(); };

  it('the menu entry is active, no "coming soon"; the star panel has "See the sky from here"; the panel has its tags', () => {
    const nav = html.slice(html.indexOf('<nav'), html.indexOf('</nav>'));
    expect(nav).not.toContain('coming soon'); expect(nav).not.toContain('disabled'); expect(nav).toMatch(/<button id="cosmosViewSky" type="button">/);
    expect(html).toContain('>See the sky from here</button>'); expect(html).toContain('>Back to the neighbourhood</button>');
    const panel = html.slice(html.indexOf('<aside id="cosmosSky"'), html.indexOf('</aside>', html.indexOf('<aside id="cosmosSky"')));
    expect(panel).toContain('>This sky<'); expect(panel).toContain('data-kind="computed">COMPUTED'); expect(panel).toContain('data-kind="observed">OBSERVED'); expect(panel).toContain('Gaia DR4 / Hipparcos');
    expect(panel.match(/constellation/gi)).toHaveLength(2); // COS-06g: the switch and its group, nothing else (the figures and their tags are drawn by cosmos-figures.js)
    expect(html).toContain('<p class="cosmos-not-sky"><b data-kind="stylised">STYLISATION</b> point glow · star sizes not to scale · brightness above magnitude 0 shown as glare, not to scale · golden Sun</p>'); expect(html).toContain('<span class="cosmos-not-earth"> · the Sun drawn as a star</span></p>'); // COS-06g: not said from Earth // the Sun is a star there, not the golden marker
    expect(css).toContain('.cosmos-sky-only, .is-sky .cosmos-not-sky { display: none; }'); expect(css).toContain('.is-sky .cosmos-sky-only { display: block; }');
    expect(css).toMatch(/@media \(max-width: 760px\) \{\n {2}\.cosmos-star-actions[\s\S]*\.cosmos-sky \{ left: 0; right: 0; top: auto; bottom: 0;/); // a sheet from the bottom on a phone
  });

  it('without a chosen star the entry opens Proxima Centauri: the flight, then into the star, turned to the Sun', async () => {
    const { p, k, app, runtime } = await ready(); const asked = runtime.asked.length;
    expect(k.caps).toEqual([]); // no cap in the other views
    p.$('cosmosViewSky').fire('click'); expect(app.chosen.i).toBe(0); expect(app.travel).not.toBeNull(); run(p);
    expect(app.travel).toBeNull(); expect(app.sky).toMatchObject({ i: 0, entry: null }); expect(p.body.classList.contains('is-sky')).toBe(true);
    expect(p.$('cosmosViewSky').getAttribute('aria-current')).toBe('true'); expect(p.$('cosmosSky').hidden).toBe(false); expect(p.$('cosmosStar').hidden).toBe(true);
    const cam = k.cameras.at(-1); expect(cam.position).toEqual(place(0)); expect(cam.fovDeg).toBe(60); cam.forward.forEach((v, a) => expect(v).toBeCloseTo(-place(0)[a] / Math.hypot(...place(0)), 6));
    expect(k.hostStar.at(-1)).toEqual([0, 1]); expect(k.caps).toEqual([]); expect(k.sunAsStar.at(-1).colour).toHaveLength(3); expect(k.sunAsStar.at(-1).amount).toBe(1); // COS-06c: no cap; the Sun a star at the end of the way in
    expect(p.$('cosmosSkyHost').textContent).toBe('From Proxima Centauri');
    expect(p.$('cosmosSkySentence').textContent).toBe('From Proxima Centauri, the Sun would be a magnitude 0.2 star.');
    expect(p.$('cosmosSkyLimit').textContent).toBe(DATA_LIMIT_TEXT); expect(p.$('cosmosSkyReach').textContent).toContain('reaches only 98.7 pc'); expect(p.$('cosmosSkyFar').hidden).toBe(true);
    expect(p.$('cosmosSkySun').textContent).toBe('magnitude 0.2');
    const rows = p.$('cosmosSkyList').children; expect(rows).toHaveLength(10); expect(texts(rows[0])).toContain('Rigil Kentaurus'); expect(texts(p.$('cosmosSkyList'))).toContain('Sun');
    expect(runtime.asked.length).toBe(asked); // no new request
    app.destroy();
  }, 30000);

  it('the camera stays in the star: a drag turns, the wheel changes the field within 30-120 degrees', async () => {
    const { p, k, app } = await ready({ reduced: true }); app.openSky(0); p.tick(); expect(app.sky.entry).toBeNull();
    const canvas = p.$('cosmosStage'); const at = (x, y) => ({ pointerId: 1, button: 0, clientX: x, clientY: y });
    const before = k.cameras.at(-1).forward; canvas.fire('pointerdown', at(500, 400)); for (let x = 520; x <= 700; x += 20) { p.tick(16); canvas.fire('pointermove', at(x, 420)); } canvas.fire('pointerup', at(700, 420)); p.tick();
    expect(k.cameras.at(-1).position).toEqual(place(0)); expect(k.cameras.at(-1).forward).not.toEqual(before);
    for (let i = 0; i < 30; i += 1) canvas.fire('wheel', { deltaY: -400, clientX: 700, clientY: 400 }); p.tick(); expect(k.cameras.at(-1).fovDeg).toBe(30);
    for (let i = 0; i < 30; i += 1) canvas.fire('wheel', { deltaY: 400, clientX: 700, clientY: 400 }); p.tick(); expect(k.cameras.at(-1).fovDeg).toBe(120); expect(k.cameras.at(-1).position).toEqual(place(0));
    app.destroy();
  });

  it('a star of the list is chosen; Esc and "Back to the neighbourhood" go out, to the star, with its panel', async () => {
    for (const how of ['esc', 'button']) {
      const { p, k, app, runtime } = await ready({ reduced: true }); const asked = runtime.asked.length; app.openSky(0); p.tick();
      p.$('cosmosSkyList').children[1].children[0].fire('click'); expect(app.chosen.i).toBe(2); expect(p.$('cosmosStar').hidden).toBe(true);
      expect(p.$('cosmosSkyList').children[1].children[0].getAttribute('aria-current')).toBe('true');
      if (how === 'esc') p.key('Escape'); else p.$('cosmosSkyBack').fire('click'); p.tick();
      expect(app.sky).toBeNull(); expect(p.body.classList.contains('is-sky')).toBe(false); expect(p.$('cosmosSky').hidden).toBe(true);
      expect(app.chosen.i).toBe(0); expect(p.$('cosmosStar').hidden).toBe(false); expect(p.$('cosmosView3d').getAttribute('aria-current')).toBe('true');
      expect(k.hostStar.at(-1)).toEqual([-1, 0]); expect(k.caps).toEqual([]); expect(k.sunAsStar.at(-1)).toBeNull();
      expect(Math.hypot(...k.cameras.at(-1).position.map((c, a) => c - place(0)[a]))).toBeGreaterThan(0.01); // outside the star again
      expect(runtime.asked.length).toBe(asked); app.destroy();
    }
  }, 30000);

  it('Esc on the way in goes back out; Esc during the flight ends it at the star, without the sky', async () => {
    const one = await ready(); one.app.openSky(0); run(one.p, 15); expect(one.app.travel).not.toBeNull(); one.p.key('Escape'); one.p.tick();
    expect(one.app.travel).toBeNull(); expect(one.app.sky).toBeNull(); expect(one.app.chosen.visited).toBe(0); one.app.destroy();
    const two = await ready(); two.p.$('cosmosStar').hidden = false; two.app.choose(0); two.app.flyTo(0); run(two.p); two.p.$('cosmosStarSky').fire('click'); run(two.p, 10);
    expect(two.app.sky.entry).not.toBeNull(); two.p.key('Escape'); two.p.tick(); expect(two.app.sky).toBeNull(); expect(two.k.hostStar.at(-1)).toEqual([-1, 0]); two.app.destroy();
  }, 30000);

  it('a star more than 50 pc away gets the stronger warning; a phone shows the panel with what it has loaded', async () => {
    const e = names.entries.find((x) => full.starAt(x.i).dist50 > 60 && x.nameSource === 'IAU Catalog of Star Names');
    const { p, app } = await ready({ reduced: true }); app.openSky(e.i); p.tick();
    expect(p.$('cosmosSkyFar').hidden).toBe(false); expect(p.$('cosmosSkyFar').textContent).toContain('more than 50 pc'); expect(p.$('cosmosSky').classList.contains('is-far')).toBe(true);
    expect(p.$('cosmosSkyReach').textContent).toContain(`only ${(100 - full.starAt(e.i).dist50).toFixed(1)} pc`); app.destroy();
    const phone = await ready({ small: true, reduced: true }); phone.app.openSky(0); phone.p.tick();
    expect(phone.app.sky.i).toBe(0); expect(phone.p.$('cosmosSkySet').hidden).toBe(false); expect(phone.p.$('cosmosSkySet').textContent).toContain('25 pc');
    expect(phone.p.$('cosmosSkyReach').textContent).toContain('only 23.7 pc'); phone.app.destroy();
  }, 30000);
});
