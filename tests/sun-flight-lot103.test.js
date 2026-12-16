// LOT 103 (FLY-05): the compact HUD (short tags OBSERVED / COMPUTED / STYLISATION + one row of figures, <= 2 rows, no
// long details in flight, contrast >= 4.5), Skip (button, Esc, tap), the failures (no WebGL, image not there in 10 s,
// an error -> the golden transition), the short version (the full flight once per session), the default activation
// (?flight=0 turns it off). The frozen clip of the other observatories is in sun-flight-lot99.test.js. No network, no WebGL.
import fs from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  FLIGHT_SETTLE_MS, FLIGHT_SHORT, FLIGHT_SHORT_RATE, FLIGHT_TIMELINE, FLIGHT_TOTAL_MS, HUD_COMPACT_MAX_WIDTH, contrastRatio,
  formatLightShort, formatMillionKm, hudRows, hudRowsText,
} from '../src/gateway/sun-flight-path.js';

const flight = await vi.importActual('../src/gateway/sun-flight.js');
const text = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const rgb = (hex) => hex.slice(1).match(/../g).map((h) => parseInt(h, 16));

describe('LOT 103: the compact HUD', () => {
  const states = [];
  for (const compact of [false, true]) {
    for (let t = 0; t <= FLIGHT_SETTLE_MS; t += 100) {
      for (const imageShare of [0, 1]) {
        states.push({ t, compact, imageShare, rows: hudRows(t, { imageShare, compact, channel: 'SDO AIA 171 Å', observedAt: '2026-12-16T05:19:57Z', cameraSunKm: 2_784_000, cameraEarthKm: 146_000_000 }).rows });
      }
    }
  }

  it('at most 2 rows at every moment, desktop and mobile; the figures only from the approach', () => {
    for (const { t, rows } of states) {
      expect(rows.length).toBeGreaterThanOrEqual(1);
      expect(rows.length).toBeLessThanOrEqual(2);
      expect(rows.length === 2).toBe(t >= FLIGHT_TIMELINE.approachStart);
    }
  });

  it('short tags in the page\'s words only; no long details in flight (Astronomy Engine, au, the Earth-Sun distance)', () => {
    for (const { rows } of states) {
      const all = hudRowsText(rows);
      for (const chip of rows.flat()) expect(['observed', 'computed', 'stylisation']).toContain(chip.kind);
      expect(all).not.toMatch(/Astronomy Engine|\bau\b|Earth-Sun|Earth–Sun|Sun-Earth/i);
    }
    const mobile = states.filter((s) => s.compact).map((s) => hudRowsText(s.rows));
    for (const line of mobile) for (const part of line.split(' | ')) expect(part.length).toBeLessThanOrEqual(64); // short rows
  });

  it('STYLISATION all along the crossing; OBSERVED · SDO AIA <channel> · <time> beside it once the disc carries the image', () => {
    for (const { t, rows, imageShare, compact } of states) {
      if (t < FLIGHT_TIMELINE.turnStart) {
        expect(rows[0][0]).toEqual({ kind: 'observed', text: compact ? 'Earth · Blue Marble, not VIIRS' : 'Earth · NASA Blue Marble, not VIIRS' });
        continue;
      }
      expect(rows[0][0].kind).toBe('stylisation');
      if (imageShare) expect(rows[0][1]).toEqual({ kind: 'observed', text: 'SDO AIA 171 Å · 05:19 UTC' });
      else expect(rows[0]).toHaveLength(1);
    }
  });

  it('one row of figures: the distance left and the light time to the Earth (computed)', () => {
    const at = FLIGHT_TIMELINE.approachStart;
    expect(hudRows(at, { cameraSunKm: 2_784_000, cameraEarthKm: 146_000_000 }).rows[1]).toEqual([{ kind: 'computed', text: '2.8 million km to the Sun · light to the Earth 8 min 7 s' }]);
    expect(hudRows(at, { cameraSunKm: 2_784_000, cameraEarthKm: 146_000_000, compact: true }).rows[1]).toEqual([{ kind: 'computed', text: '2.8M km to the Sun · light to Earth 8 min 7 s' }]);
    expect(formatLightShort(487.4)).toBe('8 min 7 s');
    expect(formatMillionKm(812_449, true)).toBe('812 400 km');
    expect(HUD_COMPACT_MAX_WIDTH).toBe(560);
  });

  it('contrast >= 4.5: the tags and the text on the box, the box over a white frame and over a black one', () => {
    const { background, alpha, ink } = flight.HUD_BOX;
    for (const under of [[255, 255, 255], [0, 0, 0]]) {
      const box = background.map((c, i) => c * alpha + under[i] * (1 - alpha));
      expect(contrastRatio(rgb(ink), box)).toBeGreaterThanOrEqual(4.5);
      for (const kind of ['observed', 'computed', 'stylisation']) expect(contrastRatio(rgb(flight.HUD_TAG_STYLE[kind].color), box)).toBeGreaterThanOrEqual(4.5);
    }
    expect(flight.HUD_TAG_STYLE.observed.color).toBe('#67e8f9'); // the page's .sun-tag observed colour
  });

  it('the module: tags drawn from the rows, the box clear of the disc and of Skip, evidence of the rendered lines', () => {
    const source = text('src/gateway/sun-flight.js');
    expect(source).toMatch(/compact: width < HUD_COMPACT_MAX_WIDTH/);
    expect(source).toMatch(/obstacles: \[skipBox\]/);
    // LOT 103b: the rendered lines counted per row; a broken row on a narrow screen -> the smaller size, once
    expect(source).toMatch(/const countLines = \(\) => \[\.\.\.hudBox\.children\]\.reduce\(\(sum, line\) => sum \+ Math\.max\(1, Math\.round\(line\.offsetHeight \/ 16\)\), 0\);/);
    expect(source).toMatch(/if \(hudLevel === 0 && lines > rows\.length\) \{ hudLevel = 1; hudBox\.style\.fontSize = '10px';/);
    expect(source).toMatch(/if \(hudLevel === 1 && lines > 2\) \{ hudLevel = 2;/);
    expect(source).toMatch(/hudLevel >= 2 && chip\.kind === 'stylisation' && row\.length > 1 \? '' : chip\.text/); // the tag stays
    expect(source).toMatch(/flightHudLines: String\(lines\), flightHudLevel: String\(hudLevel\),/);
    expect(hudRows(FLIGHT_TIMELINE.turnStart, { compact: true }).rows[0]).toEqual([{ kind: 'stylisation', text: 'log scale' }]);
    expect(source).toMatch(/tag\.textContent = chip\.kind;/);
    expect(source).not.toMatch(/flightEarthSunAu|earthSunKm:/);
  });
});

describe('LOT 103: the short version', () => {
  const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; };

  it('the full flight once per session, then the short one; ?flightMode forces one; a refusing storage: the full one', () => {
    const s = store();
    expect(flight.flightSessionMode(s, '')).toBe('full');
    expect(s.m.get(flight.FLIGHT_SESSION_KEY)).toBe('1');
    expect(flight.flightSessionMode(s, '')).toBe('short');
    expect(flight.flightSessionMode(s, '?flightMode=full')).toBe('full');
    expect(flight.flightSessionMode(store(), '?flightMode=short')).toBe('short');
    const refusing = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    expect(flight.flightSessionMode(refusing, '')).toBe('full');
    expect(flight.flightSessionMode(null, '')).toBe('full');
  });

  it('~2 s: the last approach played faster to the settle, then the same crossfade', () => {
    const playMs = FLIGHT_SHORT.playMs + (FLIGHT_TOTAL_MS - FLIGHT_SETTLE_MS);
    expect(playMs).toBeGreaterThanOrEqual(1800); expect(playMs).toBeLessThanOrEqual(2200);
    expect(FLIGHT_SHORT.fromMs).toBeGreaterThanOrEqual(FLIGHT_TIMELINE.approachStart);
    expect((FLIGHT_SETTLE_MS - FLIGHT_SHORT.fromMs) / FLIGHT_SHORT_RATE).toBeCloseTo(FLIGHT_SHORT.playMs, 9);
    const source = text('src/gateway/sun-flight.js');
    expect(source).toMatch(/ms \* \(short \? FLIGHT_SHORT_RATE : 1\)/);
    expect(source).toMatch(/if \(short\) \{ parts\.earth = 'not-needed'; parts\.moon = 'not-needed'; \}/); // no Earth maps asked for
    expect(flight.FLIGHT_PROVENANCE.shortVersion).toMatch(/^interpretive/);
  });
});

describe('LOT 103: Skip and the failures', () => {
  const source = text('src/gateway/sun-flight.js');

  it('Skip: a visible button, Esc and a tap, all to the handover', () => {
    expect(source).toMatch(/skipButton\.textContent = 'Skip ›';/);
    expect(source).toMatch(/skipButton\.setAttribute\('aria-label', 'Skip the flight to the Sun'\);/);
    expect(source).toMatch(/skipButton\.addEventListener\('click', \(event\) => \{ event\.stopPropagation\(\); skip\('button'\); \}, \{ signal \}\);/);
    expect(source).toMatch(/if \(event\.key !== 'Escape' \|\| finished \|\| disposed\) return;[^]*?skip\('escape'\);[^]*?\{ signal, capture: true \}\);/);
    expect(source).toMatch(/host\.addEventListener\('pointerdown', \(event\) => \{ if \(event\.target !== skipButton\) skip\('tap'\); \}, \{ signal \}\);/);
    expect(source).toMatch(/function skip\(how\) \{[^]*?hud\.style\.visibility = 'hidden';[^]*?if \(finalWrap && target\) \{[^]*?end\(true\);[^]*?root\.style\.visibility = 'hidden';[^]*?end\(false\);/);
  });

  it('failures: WebGL lost, a throw while drawing, the image not there in 10 s -> the flight hides at once (golden transition)', () => {
    expect(flight.FLIGHT_IMAGE_DEADLINE_MS).toBe(10_000);
    expect(source).toMatch(/function fail\(reason, error = null\) \{[^]*?root\.style\.visibility = 'hidden';[^]*?end\(false\);/);
    expect(source).toMatch(/addEventListener\('webglcontextlost', \(event\) => \{ event\.preventDefault\(\); fail\('webgl-lost'\); \}/);
    expect(source).toMatch(/try \{ render\(\); \} catch \(error\) \{ fail\('error', error\); \}/);
    expect(source).toMatch(/window\.setTimeout\(\(\) => \{ if \(!target\) fail\('image-timeout'\); \}, FLIGHT_IMAGE_DEADLINE_MS\)/);
    expect(source).toMatch(/signal\.addEventListener\('abort', \(\) => window\.clearTimeout\(deadline\), \{ once: true \}\);/); // owned timer
  });

  it('activation: the default on Living Sun, ?flight=0 off; reduced motion and no WebGL make no flight (portal)', () => {
    expect(flight.flightEnabled({ id: 'living-sun' }, '')).toBe(true);
    expect(flight.flightEnabled({ id: 'living-sun' }, '?flight=0')).toBe(false);
    for (const id of ['living-earth', 'living-protein', 'living-himalaya']) expect(flight.flightEnabled({ id }, '')).toBe(false);
    const portal = text('src/gateway/portal-transition.js');
    expect(portal).toMatch(/get\('flight'\) !== '0'/);
    expect(portal).toMatch(/!window\.matchMedia\?\.\('\(prefers-reduced-motion: reduce\)'\)\.matches/);
    expect(portal).toMatch(/typeof window\.WebGLRenderingContext === 'function'/);
    expect(portal).not.toMatch(/get\('flight'\) === '1'/);
  });
});
