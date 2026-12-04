// LOT 73: nothing starts and nothing ends in the page during the clip; the 9:16 constellation and credits are legible.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createManualClock } from '../dev/tour/audio-clock.js';
import { CREDIT_GROUPS, creditLines } from '../dev/tour/captions.js';
import { CONSTELLATION_PORTRAIT, PORTRAIT_TEXT, constellationLayout, constellationSvg, portraitScaleLabel } from '../dev/tour/constellation.js';
import { DEV_SOURCES } from '../dev/tour/dev-sources.js'; // moonKitGrey
import { createDirector, HOLD_LIVE_SLOTS } from '../dev/tour/director.js';
import { clipEndSec, validateScenario } from '../dev/tour/scenario.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => fs.readFileSync(path.join(ROOT, p)).toString();
const SCENARIO = JSON.parse(read('dev/tour/scenario.json'));
const clone = (v) => JSON.parse(JSON.stringify(v));
const AT = new Date('2027-01-02T15:00:00Z');
const OBSERVATORIES = ['moon', 'living-earth', 'living-himalaya', 'living-protein'];

async function run(scenario, mode = 'crossfade', inPage = []) {
  const clock = { ...createManualClock({ durationSec: 61 }) }; const calls = []; const endAt = clipEndSec(scenario); // LOT 74: the clip ends after the roll
  const at = () => clock.now();
  const slots = { create: (module) => ({ module, inPage: inPage.includes(module), start: async () => { calls.push({ t: at(), c: `start ${module}` }); }, goTo: async (p) => ({ ok: true, frame: { observatory: module, scene: {}, sources: [] } }), frameState: async () => null, cue: async () => {}, park: (on) => calls.push({ t: at(), c: `park ${module} ${on}` }), setVisible: (o) => calls.push({ t: at(), c: `visible ${module} ${o}` }), retire: () => calls.push({ t: at(), c: `retire ${module}` }), destroy: async () => { calls.push({ t: at(), c: `destroy ${module}` }); } }) };
  const d = createDirector({ scenario, clock, slots, mode, ui: { setCaption() {}, showCard() {}, hideCard() {}, cardShown: () => false } });
  await d.preroll(); const prerolled = calls.map((x) => x.c);
  await clock.start(); d.start();
  for (let t = 0.05; t < endAt + 0.5; t += 0.05) { clock.set(t); d.tick(); for (let i = 0; i < 12; i++) await Promise.resolve(); }
  return { calls, prerolled, report: d.report(), d };
}

describe('LOT 73: nothing starts or ends during the clip (16:9 and 9:16 crossfade)', () => {
  it('the scenario declares the release after the last observatory beat', () => {
    expect(validateScenario(SCENARIO)).toEqual([]);
    expect(SCENARIO.release).toEqual({ at: 49.8, stepSec: 0.8 });
    const lastObs = Math.max(...SCENARIO.beats.filter((b) => !b.module.startsWith('card:')).map((b) => b.t1));
    expect(SCENARIO.release.at).toBeGreaterThanOrEqual(lastObs + 1);
    const bad = (fn) => { const s = clone(SCENARIO); fn(s); return validateScenario(s).join('; '); };
    expect(bad((s) => { s.release.at = lastObs; })).toMatch(/release/);
    expect(bad((s) => { s.release.stepSec = 0.05; })).toMatch(/release/);
  });

  it('every module starts before the music; none starts, is destroyed or released before release.at', async () => {
    const { calls, prerolled, report } = await run(SCENARIO);
    for (const m of OBSERVATORIES) expect(prerolled, m).toContain(`start ${m}`);
    expect(calls.filter((x) => x.t > 0 && x.c.startsWith('start '))).toEqual([]);
    const destroys = calls.filter((x) => x.c.startsWith('destroy '));
    expect(destroys.map((x) => x.c.split(' ')[1]).sort()).toEqual([...OBSERVATORIES].sort());
    for (const x of destroys) expect(x.t, x.c).toBeGreaterThanOrEqual(SCENARIO.release.at - 1e-6);
    // one by one, release.stepSec apart
    const times = destroys.map((x) => x.t).sort((a, b) => a - b);
    for (let k = 1; k < times.length; k++) expect(times[k] - times[k - 1]).toBeGreaterThanOrEqual(SCENARIO.release.stepSec - 0.06);
    // retired once their beats are over (not drawn), before the release
    for (const m of ['moon', 'living-earth', 'living-himalaya']) { const r = calls.find((x) => x.c === `retire ${m}`); expect(r, m).toBeTruthy(); expect(r.t).toBeLessThan(SCENARIO.release.at); }
    expect(report.maxLiveSlots).toBe(HOLD_LIVE_SLOTS); expect(HOLD_LIVE_SLOTS).toBe(4);
    expect(report.missedBeats).toEqual([]); expect(report.release).toEqual(SCENARIO.release);
  });

  it('a module of the page process is retired, not destroyed, until the end of the clip; the others go in steps', async () => {
    const { calls, d: director } = await run(SCENARIO, 'crossfade', ['living-earth', 'living-protein']);
    const d = (m) => calls.find((x) => x.c === `destroy ${m}`);
    expect(d('moon').t).toBeCloseTo(SCENARIO.release.at, 1); expect(d('living-himalaya').t).toBeCloseTo(SCENARIO.release.at + SCENARIO.release.stepSec, 1);
    expect(director.phase).toBe('ended');
    for (const m of ['living-earth', 'living-protein']) { expect(d(m), m).toBe(undefined); expect(calls.find((x) => x.c === `retire ${m}`).t).toBeLessThan(SCENARIO.release.at + 1e-6); }
    director.dispose(); // the page calls it once the recording is stopped
    for (const m of ['living-earth', 'living-protein']) expect(d(m), m).toBeTruthy();
    expect(director.liveSlots).toBe(0);
    expect(read('dev/tour/tour.html')).toContain('} finally { director.dispose(); }');
    expect(read('dev/tour/slots.js')).toContain('inPage: !away');
  });

  it('without release the old policy is unchanged (prepare before the cut, destroy after)', async () => {
    const s = clone(SCENARIO); delete s.release;
    const { calls, report } = await run(s);
    expect(calls.some((x) => x.c.startsWith('destroy ') && x.t < 40)).toBe(true);
    expect(report.maxLiveSlots).toBeLessThanOrEqual(3); expect(report.release).toBe(null);
  });
});

describe('LOT 73: the 9:16 credits', () => {
  const frame = (module, degraded) => ({ observatory: module, scene: {}, sources: SCENARIO.beats.filter((b) => b.module === module).flatMap((b) => b.sources).map((id) => ({ id, status: { state: degraded.includes(id) ? 'fallback' : 'live', value: 'ok' } })) });
  const shown = (degraded = []) => SCENARIO.beats.filter((b) => !b.module.startsWith('card:')).map((beat) => ({ beat, frame: frame(beat.module, degraded) }));
  const flat = (lines) => lines.map((l) => (typeof l === 'string' ? l : `${l.head} ${l.text}`)).join(' ');

  it('grouped by module, same content as the flat credits; † only on incomplete sources', () => {
    const degraded = ['moonKitGrey'];
    const g = creditLines({ shown: shown(degraded), score: 'Original score: X', recordedAt: AT, simulatedAt: AT, grouped: true });
    const f = creditLines({ shown: shown(degraded), score: 'Original score: X', recordedAt: AT, simulatedAt: AT });
    expect(g[0]).toBe(f[0]); // the simulated time line, first
    expect(g.slice(1).map((l) => l.head)).toEqual([...Object.values(CREDIT_GROUPS), '†', 'Score', 'Recorded']);
    const titles = f.find((l) => l.startsWith('Sources: ')).slice(9).replaceAll(' (not fully available during this recording)', '').split(' · ');
    for (const t of titles) expect(flat(g), t).toContain(t);
    expect(flat(g)).toContain('Original score: X'); expect(flat(g)).toContain('2027-01-02 · 15:00 UTC');
    const marks = g.slice(1).filter((l) => l.head !== '†').flatMap((l) => l.text.split(' · ')).filter((t) => t.endsWith(' †'));
    expect(marks).toHaveLength(1); expect(marks[0]).toContain(DEV_SOURCES.moonKitGrey.title);
    expect(f.join(' ')).toContain(`${DEV_SOURCES.moonKitGrey.title}`); expect(f.join(' ')).toContain('(not fully available during this recording)');
    const clean = creditLines({ shown: shown(), score: 'x', recordedAt: AT, grouped: true });
    expect(clean.map((l) => l.head)).not.toContain('†');
  });

  it('16:9 stays flat; only the 9:16 end card asks for groups', () => {
    const f = creditLines({ shown: shown(), score: 'x', recordedAt: AT });
    expect(f.every((l) => typeof l === 'string')).toBe(true);
    expect(read('dev/tour/director.js')).toContain('grouped: portrait');
  });
});

describe('LOT 73: the 9:16 constellation', () => {
  const layout = constellationLayout(undefined, undefined, CONSTELLATION_PORTRAIT);
  // The drawing fills 0.86 of the 9:16 stage width; vmin of the stage is its width.
  const vmin = (units) => (units / CONSTELLATION_PORTRAIT.width) * 0.86 * 100;

  it('text at >= 2.4vmin', () => {
    expect(vmin(PORTRAIT_TEXT.small)).toBeGreaterThanOrEqual(2.4);
    expect(vmin(PORTRAIT_TEXT.name)).toBeGreaterThanOrEqual(2.4);
    const css = read('dev/tour/tour.html');
    expect(css).toMatch(new RegExp(`is-portrait[^}]*font-size:\\s*${PORTRAIT_TEXT.small}px`));
  });

  it('scale labels flat, inside the drawing, not overlapping on a level', () => {
    const labels = layout.columns.map((c, k) => { const text = c.label.split(': ').at(-1); return { k, ...portraitScaleLabel(c.x, k, text, layout) }; });
    for (const l of labels) { expect(l.x - l.half).toBeGreaterThanOrEqual(0); expect(l.x + l.half).toBeLessThanOrEqual(CONSTELLATION_PORTRAIT.width); expect(l.y).toBeLessThanOrEqual(CONSTELLATION_PORTRAIT.height); }
    for (const a of labels) for (const b of labels) if (a.k < b.k && a.y === b.y) expect(Math.abs(a.x - b.x), `${a.k}/${b.k}`).toBeGreaterThanOrEqual(a.half + b.half);
    expect(read('dev/tour/constellation.js')).not.toMatch(/rotate\(/);
  });

  it('the SVG has a leader per scale label and no transform', () => {
    const nodes = [];
    const doc = { createElementNS: (_ns, tag) => { const n = { tag, attrs: {}, children: [], setAttribute(k, v) { this.attrs[k] = v; }, append(...c) { this.children.push(...c); } }; nodes.push(n); return n; } };
    constellationSvg(layout, doc);
    expect(nodes.filter((n) => n.attrs.class === 'leader')).toHaveLength(layout.columns.length);
    expect(nodes.some((n) => 'transform' in n.attrs)).toBe(false);
  });
});
