// COS-CLIP-04b: the provenance of the figures in time (cosmos-figures.json) says what the page says since COS-06h: a star without
// a measured radial velocity is moved across the sky only (its lines dotted, approximate); "star not moved" (dash-dot) only for the
// stars that are not moved, a radial velocity faster than the escape speed of the Galaxy, or no proper motion measured.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createCosmosMotion, SKY_ONLY_TEXT } from '../src/cosmos/cosmos-motion.js';
import { FIGURES_TEXT } from '../src/cosmos/cosmos-figures.js';
import { FIGURES_IN_TIME } from '../tools/build-cosmos.mjs';

const file = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url));
const figures = JSON.parse(file('assets/cosmos/cosmos-figures.json'));
const json = JSON.parse(file('assets/cosmos/cosmos-motion.json'));
const html = file('living-cosmos-v1.html').toString();
const ESCAPE_KIND = 'radial velocity probably wrong: faster than the escape speed of the Galaxy';
const NO_PM_KIND = 'no proper motion measured';

describe('COS-CLIP-04b: the provenance of the figures in time', () => {
  it('is the text of the build, written into cosmos-figures.json', () => {
    expect(figures.provenance.placesInTime).toBe(FIGURES_IN_TIME);
    expect(FIGURES_IN_TIME).toMatch(/^PREDICTED: the straight-line motion of cosmos-motion\.json\./);
    expect(FIGURES_IN_TIME).not.toContain('a star that is not moved keeps its place of today and its lines are marked');
  });

  it('says what the page says of the stars without a radial velocity: across the sky only, distance kept, dotted', () => {
    expect(SKY_ONLY_TEXT).toBe('No radial velocity measured: moved across the sky only, distance kept as today.');
    expect(html).toContain('moved across the sky only, distance kept as today');
    expect(FIGURES_IN_TIME).toContain('A star without a measured radial velocity is moved across the sky only (radial velocity assumed 0, distance kept as today): its lines are dotted, approximate.');
    expect(FIGURES_TEXT.predicted).toContain('dotted: approximate (a star without a measured radial velocity, moved across the sky only)');
  });

  it('keeps "star not moved" for the stars that are not moved only: the escape-speed cut, or no proper motion', () => {
    expect(FIGURES_IN_TIME).toContain('Only a star that is not moved, its radial velocity faster than the escape speed of the Galaxy (probably wrong) or no proper motion measured, keeps its place of today: its lines are marked "star not moved" (dash-dot).');
    expect(FIGURES_TEXT.predicted).toContain('dash-dot: a star not moved');
    expect(html).toContain('A radial velocity probably wrong, or no proper motion: not moved, shown where it is today.');
    // the stars that are not moved are exactly those two kinds of cosmos-motion.json
    const motion = createCosmosMotion(json, file('assets/cosmos/cosmos-motion.bin'), json.count);
    const notMoved = motion.moving.reduce((n, m) => n + (m === 0 ? 1 : 0), 0);
    expect(notMoved).toBe(json.counts.byKind[ESCAPE_KIND] + json.counts.byKind[NO_PM_KIND]);
    expect(notMoved).toBe(json.counts.notMoving - json.counts.byKind['no radial velocity measured']);
  });
});
