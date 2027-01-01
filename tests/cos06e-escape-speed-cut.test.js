// COS-06e: Gaia DR4 recommends no radial-velocity cut stricter than its valid sample (already the one read), so a star whose
// speed relative to the centre of the Galaxy is above the upper bound of the local escape speed (Piffl et al. 2014: 533 +54 km/s,
// 90 %) is not moved: its radial velocity is probably wrong (INTERPRETIVE). Its catalogue speed stays in the data and the panel.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { start } from './helpers/cosmos-page.js';
import { createCosmosData } from '../src/cosmos/cosmos-data.js';
import { HALO_TEXT, createCosmosMotion, escapeText } from '../src/cosmos/cosmos-motion.js';

const file = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url));
const meta = JSON.parse(file('assets/cosmos/cosmos-meta.json')); const names = JSON.parse(file('assets/cosmos/cosmos-names.json'));
const json = JSON.parse(file('assets/cosmos/cosmos-motion.json')); const bin = file('assets/cosmos/cosmos-motion.bin');
const full = createCosmosData(meta, file('assets/cosmos/stars-100pc.bin'), names);
const motion = createCosmosMotion(json, bin, full.starCount());
const html = file('living-cosmos-v1.html').toString();
const cut = json.counts.escape;
const KIND = 'radial velocity probably wrong: faster than the escape speed of the Galaxy';

describe('COS-06e: the escape-speed cut', () => {
  it('is the upper bound of the published interval, with its source, applied in the Galactocentric frame of the same article', () => {
    expect(cut).toMatchObject({ median: 533, plus: 54, minus: 41, confidence: '90%', kmS: 587, short: 'Piffl et al. 2014', doi: '10.1051/0004-6361/201322531', url: 'https://arxiv.org/abs/1309.4293' });
    expect(cut.sun).toMatchObject({ uKmS: 11.1, vKmS: 12.24, wKmS: 7.25, vLsrKmS: 220 });
    expect(cut.rule).toMatch(/^INTERPRETIVE/);
    expect(json.fields.kind.values[5]).toBe(KIND); expect(json.fields.kind.moved).toEqual([2, 3, 4, 6]); expect(json.fields.kind.sky).toEqual([0]); // COS-06h: 6, XHIP; 0, across the sky only
    expect(escapeText(cut)).toBe("Faster than the galaxy's escape speed (587 km/s, Piffl et al. 2014): almost certainly a catalogue error, so not moved.");
  });

  it('is applied: every star moved is below it, every star cut is above it (recomputed here from the catalogue speeds)', () => {
    const unit = json.model.units.kmPerSecondInPcPerMyr; const sun = [cut.sun.uKmS, cut.sun.vLsrKmS + cut.sun.vKmS, cut.sun.wKmS];
    let moved = 0;
    for (let i = 0; i < motion.count; i += 1) {
      if (motion.moving[i] !== 1) continue; moved += 1; // COS-06h: moved in space (across the sky only: no radial velocity, no speed to cut)
      const v = [0, 1, 2].map((k) => motion.velocity[i * 3 + k] / unit);
      expect(Math.hypot(...v.map((x, k) => x + sun[k]))).toBeLessThanOrEqual(cut.kmS + 1e-3);
    }
    expect(moved).toBe(json.counts.moving);
    expect(cut.count).toBe(json.counts.byKind[KIND]); expect(cut.stars).toHaveLength(cut.count);
    for (const s of cut.stars) { expect(s.galactocentricKmS).toBeGreaterThan(cut.kmS); expect(motion.kindAt(s.i)).toBe(KIND); }
    expect(Object.values(cut.byGBand).reduce((a, b) => a + b, 0)).toBe(cut.count);
    expect(json.counts.moving + json.counts.notMoving).toBe(json.count);
  });

  it('the stars cut do not move, ever; their catalogue speed is kept', () => {
    for (const s of cut.stars) {
      expect(motion.moving[s.i]).toBe(0);
      for (const years of [-2e6, 1e5, 2e6]) expect(motion.placeAt(full.positions, s.i, years)).toEqual([full.positions[s.i * 3], full.positions[s.i * 3 + 1], full.positions[s.i * 3 + 2]]);
      expect(motion.escapeAt(s.i).speedKmS).toBe(s.speedKmS);
    }
    expect(json.counts.speedKmSCatalogue.max).toBe(936.6); // the fastest of the catalogue, now cut
  });

  it('leaves the closest approaches exactly as they were (both stars below the cut)', () => {
    const was = { alphaCentauri: [1, 27954.846324599563, 0.9666556717651724], gliese710: [2349, 1279402.632026991, 0.05228779330956114] };
    for (const e of json.encounters) { const [i, years, pc] = was[e.key]; expect(e.i).toBe(i); expect(e.years).toBe(years); expect(e.pc).toBe(pc); expect(motion.moving[i]).toBe(1); }
  });

  it('keeps a flag (COS-06f: the halo band) for very fast stars still moved: the two bright ones among them', () => {
    const fast = json.counts.halo.stars; expect(fast.length).toBe(json.counts.halo.count);
    for (const s of fast) { expect(motion.moving[s.i]).toBe(1); expect(motion.haloAt(s.i).speedKmS).toBe(s.speedKmS); expect(motion.escapeAt(s.i)).toBe(null); }
    for (const id of ['6307365499463905536', '6307374845312759552']) expect(fast.some((s) => s.gaiaDr4 === id)).toBe(true);
    for (const s of cut.stars) expect(motion.haloAt(s.i)).toBe(null);
  });
});

describe('COS-06e: the page', () => {
  it('says it in the panel of a star cut, with its catalogue speed, and in the legend; a fast star below the cut keeps its flag', async () => {
    const top = cut.stars.find((s) => s.speedKmS === 936.6); expect(top.gaiaDr4).toBe('3616909474562756608');
    const { app, p } = await start({ seen: true }); await app.loaded;
    app.openTime(true); await new Promise((r) => { setTimeout(r, 0); }); p.tick();
    app.choose(top.i);
    expect(p.$('cosmosStarFast').hidden).toBe(false);
    expect(p.$('cosmosStarFastText').textContent).toBe(`Faster than the galaxy's escape speed (587 km/s, Piffl et al. 2014): almost certainly a catalogue error, so not moved. Catalogue speed: 936.6 km/s relative to the Sun, ${top.galactocentricKmS.toFixed(1)} km/s relative to the centre of the Galaxy.`);
    expect(p.$('cosmosTimeEscape').hidden).toBe(false); expect(p.$('cosmosTimeEscapeText').textContent).toBe(escapeText(cut));
    app.setYears(1e5); p.tick(); expect(app.placeOf(top.i)).toEqual([full.positions[top.i * 3], full.positions[top.i * 3 + 1], full.positions[top.i * 3 + 2]]);
    const bright = json.counts.halo.stars.find((s) => s.gaiaDr4 === '6307374845312759552');
    app.choose(bright.i); expect(p.$('cosmosStarFastText').textContent.startsWith(HALO_TEXT)).toBe(true);
    expect(app.placeOf(bright.i)).not.toEqual([full.positions[bright.i * 3], full.positions[bright.i * 3 + 1], full.positions[bright.i * 3 + 2]]); // moved
    app.destroy();
  });

  it('writes the legend and the option to hide for every star dimmed', () => {
    expect(html).toContain('A radial velocity probably wrong, or no proper motion: not moved, shown where it is today.'); // COS-06h
    expect(html).toContain('<p id="cosmosTimeEscape" class="cosmos-time-escape" hidden><b data-kind="interpretive">INTERPRETIVE</b><span id="cosmosTimeEscapeText"></span></p>');
    expect(html).toContain('Hide the <span id="cosmosTimeStill">–</span> dimmed stars'); // COS-06h
  });
});
