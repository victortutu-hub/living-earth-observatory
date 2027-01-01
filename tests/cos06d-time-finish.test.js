// COS-06d: the Time mode finished. A narrow bar (time, controls, the bar with its moments) with Details for the rest, the
// straight-line warning kept in the bar beyond 100,000 years; beside the Gliese 710 moment, the published value with the galaxy's
// pull (read from the data); the stars faster than 550 km/s flagged INTERPRETIVE in their panel, neither hidden nor corrected.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { start } from './helpers/cosmos-page.js';
import { createCosmosData } from '../src/cosmos/cosmos-data.js';
import { GALAXY_WARNING, HALO_TEXT, createCosmosMotion, publishedText } from '../src/cosmos/cosmos-motion.js';

const file = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url));
const meta = JSON.parse(file('assets/cosmos/cosmos-meta.json')); const names = JSON.parse(file('assets/cosmos/cosmos-names.json'));
const json = JSON.parse(file('assets/cosmos/cosmos-motion.json')); const bin = file('assets/cosmos/cosmos-motion.bin');
const full = createCosmosData(meta, file('assets/cosmos/stars-100pc.bin'), names);
const motion = createCosmosMotion(json, bin, full.starCount());
const html = file('living-cosmos-v1.html').toString();
const texts = (el) => [el.textContent, ...(el.children || []).flatMap(texts)].filter(Boolean).join(' | ');
const inside = (el, id) => (el.id === id ? true : (el.children || []).some((c) => inside(c, id)));
const opened = async () => { const s = await start({ seen: true }); await s.app.loaded; s.app.openTime(true); await new Promise((r) => { setTimeout(r, 0); }); s.p.tick(); return s; };

describe('COS-06d: the narrow time bar', () => {
  it('opens narrow: time, controls, the bar with its moments; Details opens the moments, the option to hide, the provenance', async () => {
    const { app, p } = await opened();
    const more = p.$('cosmosTimeMore'); const details = p.$('cosmosTimeDetails');
    expect(more.hidden).toBe(true); expect(details.getAttribute('aria-expanded')).toBe('false');
    expect(p.$('cosmosTimeMoments').children).toHaveLength(2); // the marks stay on the bar
    details.fire('click'); expect(more.hidden).toBe(false); expect(details.getAttribute('aria-expanded')).toBe('true');
    details.fire('click'); expect(more.hidden).toBe(true);
    app.destroy();
  });

  it('keeps the straight-line warning in the narrow bar beyond 100,000 years, and says PREDICTED away from now', async () => {
    const { app, p } = await opened();
    expect(p.$('cosmosTimeMore').hidden).toBe(true);
    expect(p.$('cosmosTimePredicted').hidden).toBe(true);
    app.setYears(150000); expect(p.$('cosmosTimeWarning').hidden).toBe(false); expect(p.$('cosmosTimeWarning').textContent).toBe(GALAXY_WARNING); expect(p.$('cosmosTimePredicted').hidden).toBe(false);
    app.setYears(-1.5e6); expect(p.$('cosmosTimeWarning').hidden).toBe(false);
    app.setYears(90000); expect(p.$('cosmosTimeWarning').hidden).toBe(true);
    app.destroy();
  });

  it('puts in Details what is not needed to move in time; the warning and the bar outside it', () => {
    const start = html.indexOf('id="cosmosTimeMore"'); const end = html.indexOf('</section>', start); const more = html.slice(start, end);
    for (const id of ['cosmosTimeList', 'cosmosTimeHide', 'data-kind="predicted">PREDICTED</b><span>positions in time', 'Dimmed: No radial velocity measured: moved across the sky only']) expect(more).toContain(id);
    for (const id of ['cosmosTimeWarning', 'cosmosTimeRange', 'cosmosTimeMoments', 'cosmosTimeReset', 'cosmosTimeSpeed']) expect(more).not.toContain(id);
    expect(html).toContain('<button id="cosmosTimeDetails" class="cosmos-time-details" type="button" aria-expanded="false" aria-controls="cosmosTimeMore">Details</button>');
  });
});

describe('COS-06d: Gliese 710 beside a published value', () => {
  it('reads the value and its reference from the data, and writes it under the moment', async () => {
    const gl710 = json.encounters.find((e) => e.key === 'gliese710'); const p0 = gl710.published;
    expect(p0).toMatchObject({ author: 'Bailer-Jones', year: 2022, data: 'Gaia DR3', pc: 0.0636, pcInterval90: [0.0595, 0.0678], years: 1.3e6, doi: '10.3847/2041-8213/ac816a', url: 'https://arxiv.org/abs/2207.06258' });
    expect(p0.quote).toContain('0.0636 pc (90% confidence interval 0.0595-0.0678 pc)'); expect(p0.model).toMatch(/Galactic potential/);
    expect(publishedText(p0)).toBe("With the galaxy's pull included, Bailer-Jones (2022, Gaia DR3) finds 0.064 pc.");
    expect(publishedText({ ...p0, author: 'X', year: 1999, data: 'D', pc: 0.1 })).toBe("With the galaxy's pull included, X (1999, D) finds 0.100 pc."); // from the data, not written in
    expect(json.encounters.find((e) => e.key === 'alphaCentauri').published).toBeUndefined();
    expect(gl710.pc).not.toBe(p0.pc); // ours is not adjusted to it
    const { app, p } = await opened();
    const items = p.$('cosmosTimeList').children; const row = items.find((li) => texts(li).includes('Gliese 710'));
    expect(texts(row)).toContain("With the galaxy's pull included, Bailer-Jones (2022, Gaia DR3) finds 0.064 pc.");
    expect(texts(items.find((li) => texts(li).includes('Alpha Centauri')))).not.toContain('galaxy');
    app.destroy();
  });
});

describe('COS-06d (as changed by COS-06f): very fast stars flagged, neither hidden nor corrected', () => {
  const unit = json.model.units.kmPerSecondInPcPerMyr;
  const speedOf = (i) => Math.hypot(motion.velocity[i * 3], motion.velocity[i * 3 + 1], motion.velocity[i * 3 + 2]) / unit;

  it('flags them INTERPRETIVE in the panel of the star, once the motions are loaded; moved as measured', async () => {
    const top = json.counts.halo.stars[0];
    const { app, p } = await start({ seen: true }); await app.loaded;
    app.choose(top.i); expect(p.$('cosmosStarFast').hidden).toBe(true); // before the Time mode the motions are not known
    app.openTime(true); await new Promise((r) => { setTimeout(r, 0); }); p.tick();
    expect(p.$('cosmosStarFast').hidden).toBe(false); expect(p.$('cosmosStarFastText').textContent.startsWith(HALO_TEXT)).toBe(true);
    expect(html).toContain('<p id="cosmosStarFast" class="cosmos-star-fast" hidden><b data-kind="interpretive">INTERPRETIVE</b><span id="cosmosStarFastText"></span></p>');
    expect(app.time.motion.moving[top.i]).toBe(1); // moved as measured
    expect(speedOf(top.i)).toBeCloseTo(top.speedKmS, 0); // not corrected
    app.setYears(10000); p.tick(); expect(app.placeOf(top.i)).toEqual(app.time.motion.placeAt(full.positions, top.i, 10000));
    app.choose(1); expect(p.$('cosmosStarFast').hidden).toBe(true); // Rigil Kentaurus: not flagged
    app.destroy();
  });
});
