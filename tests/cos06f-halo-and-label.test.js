// COS-06f: (1) the 550 km/s (heliocentric) flag of COS-06d is gone; a star moved faster than 400 km/s relative to the centre of
// the Galaxy, below the escape speed, says it could be a halo star while faint stars' radial velocities can be wrong (INTERPRETIVE;
// 400 km/s from Quispe-Huaynasi et al.). (2) The label of the chosen star never covers the interface: it moves under or beside the star.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { start } from './helpers/cosmos-page.js';
import { LABEL_SIDES, labelSpot } from '../src/cosmos/cosmos-app.js';
import { createCosmosData } from '../src/cosmos/cosmos-data.js';
import { HALO_TEXT, createCosmosMotion } from '../src/cosmos/cosmos-motion.js';

const file = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url));
const meta = JSON.parse(file('assets/cosmos/cosmos-meta.json')); const names = JSON.parse(file('assets/cosmos/cosmos-names.json'));
const json = JSON.parse(file('assets/cosmos/cosmos-motion.json')); const bin = file('assets/cosmos/cosmos-motion.bin');
const full = createCosmosData(meta, file('assets/cosmos/stars-100pc.bin'), names);
const motion = createCosmosMotion(json, bin, full.starCount());
const app = file('src/cosmos/cosmos-app.js').toString(); const build = file('tools/build-cosmos.mjs').toString();
const band = json.counts.halo; const cut = json.counts.escape;

describe('COS-06f: the halo-speed wording', () => {
  it('replaces the 550 km/s of COS-06d by 400 km/s (Galactocentric) up to the escape speed, with its reference', () => {
    expect(json.counts.implausible).toBeUndefined(); expect(build).not.toContain('IMPLAUSIBLE_KM_S');
    expect(band).toMatchObject({ aboveKmS: 400, belowKmS: cut.kmS, short: 'Quispe-Huaynasi et al. 2023', url: 'https://arxiv.org/abs/2311.11940', doi: '10.1093/mnras/stad3610' });
    expect(band.quote).toContain('we select stars with galactocentric velocity V_GC greater than 400 km/s. We take this limit to avoid the high velocity tail of the velocity distribution of disc stars.');
    expect(band.rule).toMatch(/^INTERPRETIVE/);
    expect(HALO_TEXT).toBe("Very fast, but below the galaxy's escape speed: possible for a halo star; radial velocities of faint stars can be wrong.");
  });

  it('flags exactly the stars moved between 400 km/s and the escape speed (recomputed here)', () => {
    const unit = json.model.units.kmPerSecondInPcPerMyr; const sun = [cut.sun.uKmS, cut.sun.vLsrKmS + cut.sun.vKmS, cut.sun.wKmS];
    const here = [];
    for (let i = 0; i < motion.count; i += 1) {
      if (!motion.moving[i]) continue;
      const v = [0, 1, 2].map((k) => motion.velocity[i * 3 + k] / unit + sun[k]); const g = Math.hypot(...v);
      if (g > 400 + 1e-3) here.push(i); else if (g > 400 - 1e-3) continue; // Float32 at the edge
    }
    expect(new Set(here)).toEqual(new Set(band.stars.map((s) => s.i))); expect(band.count).toBe(band.stars.length);
    for (const s of band.stars) { expect(s.galactocentricKmS).toBeGreaterThan(400); expect(s.galactocentricKmS).toBeLessThanOrEqual(cut.kmS); expect(motion.haloAt(s.i)).toBe(s); }
    expect(Object.values(band.byGBand).reduce((a, b) => a + b, 0)).toBe(band.count);
    expect(motion.haloAt(1)).toBe(null); // Alpha Centauri
  });

  it('writes it in the panel, INTERPRETIVE, with the speeds and the reference; the star is moved, not corrected', async () => {
    const bright = band.stars.find((s) => s.gaiaDr4 === '6307365499463905536');
    const { app: page, p } = await start({ seen: true }); await page.loaded;
    page.openTime(true); await new Promise((r) => { setTimeout(r, 0); }); p.tick();
    page.choose(bright.i);
    expect(p.$('cosmosStarFastText').textContent).toBe(`${HALO_TEXT} ${bright.galactocentricKmS.toFixed(1)} km/s relative to the centre of the Galaxy (${bright.speedKmS.toFixed(1)} km/s relative to the Sun); above 400 km/s, as the high-velocity halo stars of Quispe-Huaynasi et al. 2023. Shown and moved as measured.`);
    expect(page.time.motion.moving[bright.i]).toBe(1);
    const slow = json.control.find((c) => c.name === "Barnard's Star"); page.choose(slow.i); expect(p.$('cosmosStarFast').hidden).toBe(true);
    page.destroy();
  });
});

describe('COS-06f: the label of the chosen star avoids the interface', () => {
  const W = 1440; const H = 900; const w = 260; const h = 34;
  const boxAt = (at, k) => { const [dx, dy] = LABEL_SIDES(w, h)[k]; return { x: at.x + dx, y: at.y + dy, w, h }; };
  const touch = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const search = { x: 899, y: 32, w: 340, h: 44 }; const atlas = { x: 1251, y: 32, w: 157, h: 44 }; const starPanel = { x: 1068, y: 112, w: 340, h: 590 };
  const time = { x: 400, y: 653, w: 640, h: 97 }; const views = { x: 32, y: 246, w: 212, h: 210 };

  it('keeps the usual place (right, above) when it is free', () => {
    expect(labelSpot({ at: { x: 600, y: 400 }, w, h, avoid: [search, atlas, starPanel, time, views], width: W, height: H })).toBe(0);
  });

  it('goes under the star when above it would cover the search field (the capture of COS-06e)', () => {
    const at = { x: 977, y: 100 }; const avoid = [search, atlas, starPanel, time];
    expect(touch(boxAt(at, 0), search)).toBe(true); // the old place
    const k = labelSpot({ at, w, h, avoid, width: W, height: H });
    const b = boxAt(at, k); for (const a of avoid) expect(touch(b, a)).toBe(false);
    expect(b.y).toBeGreaterThan(at.y - 1); // under the star
  });

  it('goes beside the star near the time bar, and keeps off the edges of the screen', () => {
    const at = { x: 700, y: 640 }; const avoid = [time, starPanel, views];
    const k = labelSpot({ at, w, h, avoid, width: W, height: H }); const b = boxAt(at, k);
    for (const a of avoid) expect(touch(b, a)).toBe(false);
    expect(b.x).toBeGreaterThanOrEqual(8); expect(b.x + b.w).toBeLessThanOrEqual(W - 8); expect(b.y).toBeGreaterThanOrEqual(8);
    const edge = labelSpot({ at: { x: 1400, y: 400 }, w, h, width: W, height: H }); expect(boxAt({ x: 1400, y: 400 }, edge).x + w).toBeLessThanOrEqual(W - 8); // left of a star at the right edge
  });

  it('on a phone too: under the header and the tabs, above the time bar', () => {
    const PW = 390; const PH = 844; const header = { x: 18, y: 18, w: 354, h: 46 }; const tabs = { x: 18, y: 92, w: 354, h: 46 }; const bar = { x: 0, y: 643, w: 390, h: 201 };
    const at = { x: 120, y: 150 }; const k = labelSpot({ at, w: 200, h, avoid: [header, tabs, bar], width: PW, height: PH });
    const [dx, dy] = LABEL_SIDES(200, h)[k]; const b = { x: at.x + dx, y: at.y + dy, w: 200, h };
    for (const a of [header, tabs, bar]) expect(touch(b, a)).toBe(false);
    expect(b.x + b.w).toBeLessThanOrEqual(PW - 8);
  });

  it('when no place is free, takes the one that covers the least of the interface', () => {
    const wall = [{ x: 0, y: 0, w: W, h: 380 }, { x: 0, y: 430, w: W, h: 470 }]; // only a thin band around the star is free
    const at = { x: 700, y: 405 }; const k = labelSpot({ at, w, h, avoid: wall, width: W, height: H });
    expect([4, 5]).toContain(k); // beside the star, in the band
  });

  it('is used for the 3D view and for the sky from a star, with the interface read at most every 250 ms', () => {
    expect(app.match(/labelSpot\(\{ at, w, h: 34, keep: side, taken, avoid: interfaceBoxes\(\), width: win\.innerWidth, height: win\.innerHeight \}\)/g)).toHaveLength(2);
    for (const part of ['#cosmosSearchBox', '.cosmos-views', '#cosmosTime', '#cosmosStar', '#cosmosSky', '.cosmos-credits']) expect(app).toContain(`'${part}'`);
    expect(app).toContain('if (now - ui.at < 250');
  });
});
