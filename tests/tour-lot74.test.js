// LOT 74: the documentary form - one typed line per shot, the credits roll over the constellation, How this was filmed /
// Methods / Algorithms (each line with its evidence in the code), and the final export that cannot pad or scale.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createManualClock } from '../dev/tour/audio-clock.js';
import { composeCaption, rollBlocks, rollText, ROLL_CHAPTERS, ROLL_CREDITS, TYPING, typingPlan } from '../dev/tour/captions.js';
import { constellationBackdrop, constellationLayout } from '../dev/tour/constellation.js';
import { DEV_SOURCES, tourSource } from '../dev/tour/dev-sources.js';
import { buildFrameState } from '../dev/tour/frame-state.js';
import { createDirector, ROLL_PREPARE_SEC } from '../dev/tour/director.js';
import { cfrArgs, exportEdits, frameGrid } from '../dev/tour/export-clip.mjs';
import { CLIP } from '../dev/tour/recorder.js';
import { ROLL, rollPace, rollTick, wrap } from '../dev/tour/roll.js';
import { clipEndSec, PROVENANCE_WORDS, validateScenario } from '../dev/tour/scenario.js';
import { contrastRatio } from '../src/protein/protein-layout-checks.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => fs.readFileSync(path.join(ROOT, p)).toString();
const SCENARIO = JSON.parse(read('dev/tour/scenario.json'));
const clone = (v) => JSON.parse(JSON.stringify(v));
const AT = new Date('2027-01-02T15:00:00Z');
const REC = new Date('2026-12-04T10:00:00Z');
const PASS = '2026-12-02T05:01:07.414000Z';
const EVENT = { title: 'Wildfire - Hawkes Bay Region, New Zealand', categoryLabel: 'Wildfires', date: '2026-12-01T06:00:00Z' };
const observatoryBeats = SCENARIO.beats.filter((b) => !b.module.startsWith('card:'));
const roll = SCENARIO.beats.at(-1);

/** A frame as the pages report it: every cited source with its registry provenance, `state` for all (or per id). */
function frameFor(beat, state = 'live', { satellite = true, eonet = EVENT } = {}) {
  const sources = buildFrameState({ observatory: beat.module, statuses: {} }).sources
    .map((s) => ({ ...s, status: { state: typeof state === 'string' ? state : state[s.id] || 'live', value: 'retrieved 2027-01-02' } }));
  return { observatory: beat.module, sources, scene: { sceneTime: AT.toISOString(), site: { sunAlt: 20.6, earthLit: 0.77 }, terminator: { dawnLon: 30.9 }, eonet: { chosen: eonet }, satellite: { shown: satellite, pass: PASS }, accession: 'P04637' } };
}
const shownLive = () => observatoryBeats.map((beat) => ({ beat, frame: frameFor(beat) }));

describe('LOT 74: the scenario', () => {
  it('valid; the roll is the last beat, from 48 s (the cut after Protein); the clip ends after the roll and its closing card', () => {
    expect(validateScenario(SCENARIO)).toEqual([]);
    expect(roll).toMatchObject({ t0: 48, t1: SCENARIO.audio.durationSec, module: 'card:roll', caption: { en: 'Observed, not invented.' }, signature: 'luminomorphism.ro' });
    expect(observatoryBeats.at(-1)).toMatchObject({ module: 'living-protein', t1: 48 });
    expect(SCENARIO.tailSec).toBeUndefined();
    expect(roll.roll.finalSec).toBe(4);
    expect(clipEndSec(SCENARIO, '16x9')).toBe(48 + roll.roll.sec['16x9'] + 4);
    expect(clipEndSec(SCENARIO, '9x16')).toBe(48 + roll.roll.sec['9x16'] + 4);
    expect(SCENARIO.beats.some((b) => ['card:constellation', 'card:end'].includes(b.module))).toBe(false); // the separate cards are out
  });

  it('the validator: one line with its provenance, the roll, no tailSec with the roll', () => {
    const bad = (fn) => { const s = clone(SCENARIO); fn(s); return validateScenario(s).join('; '); };
    expect(bad((s) => { s.beats[0].caption.en = 'SCHICKARD, MOON · {sceneDate}'; })).toMatch(/provenance/);
    expect(bad((s) => { s.beats[6].caption.primary = 'gibs'; })).toMatch(/caption.primary/);
    expect(bad((s) => { s.tailSec = 4; })).toMatch(/no tailSec/);
    expect(bad((s) => { s.beats.at(-1).roll.visibleSec = 9; })).toMatch(/roll:/);
    expect(bad((s) => { delete s.beats.at(-1).roll; })).toMatch(/roll:/);
    expect(bad((s) => { s.credits.methods.push('A stunning view'); })).toMatch(/forbidden word "stunning"/);
    expect(bad((s) => { s.credits.filmed.push('{gpu}'); })).toMatch(/unknown placeholder/);
  });
});

describe('LOT 74: the typed lines', () => {
  it('one line per shot: place · date · UTC time · provenance (the owner examples)', () => {
    const line = (i, opts) => composeCaption({ beat: SCENARIO.beats[i], frame: frameFor(SCENARIO.beats[i], 'live', opts), recordedAt: REC }).line;
    expect(line(0)).toBe('SCHICKARD, MOON · 2027-01-02 · 15:00 UTC · observed');
    expect(line(1)).toBe('CAMERA FLIGHT · time compressed');
    expect(line(2)).toBe('EARTH, DAY–NIGHT TERMINATOR · 2027-01-02 · 15:00 UTC · computed');
    expect(line(3)).toBe('WILDFIRE - HAWKES BAY REGION, NEW ZEALAND · 2026-12-01 · 06:00 UTC · reported'); // LOT 77 (intentional): the EONET record
    expect(line(4)).toBe('HIMALAYA · 2027-01-02 · 15:00 UTC · reconstructed');
    expect(line(5)).toBe('MOUNT EVEREST · 2026-12-02 · 05:01 UTC · observed');
    expect(line(6)).toBe('p53 · ALPHAFOLD DB · predicted');
    for (const b of observatoryBeats) expect(composeCaption({ beat: b, frame: frameFor(b), recordedAt: REC }).line).not.toMatch(/\n/);
  });

  it('the main layer not available: "fallback", never its nominal word; no image / no event said so', () => {
    const b = SCENARIO.beats;
    expect(composeCaption({ beat: b[0], frame: frameFor(b[0], { moonWacEmp643: 'fallback' }), recordedAt: REC }).line).toBe('SCHICKARD, MOON · 2027-01-02 · 15:00 UTC · fallback');
    expect(composeCaption({ beat: b[6], frame: frameFor(b[6], { alpha: 'offline' }), recordedAt: REC }).line).toBe('p53 · ALPHAFOLD DB · fallback');
    expect(composeCaption({ beat: b[5], frame: frameFor(b[5], 'live', { satellite: false }), recordedAt: REC }).line).toBe('MOUNT EVEREST · Sentinel-2 image not shown · reconstructed');
    expect(composeCaption({ beat: b[3], frame: frameFor(b[3], 'live', { eonet: null }), recordedAt: REC }).line).toBe('EONET · no event shown');
  });

  it('simulated time: the badge and the prefix stay (the prefix is not typed)', () => {
    const c = composeCaption({ beat: SCENARIO.beats[6], frame: frameFor(SCENARIO.beats[6]), recordedAt: REC, simulatedAt: AT });
    expect(c.line).toBe('SIMULATED TIME · p53 · ALPHAFOLD DB · predicted');
    expect(c).toMatchObject({ prefix: 'SIMULATED TIME · ', text: 'p53 · ALPHAFOLD DB · predicted' });
    expect(read('dev/tour/stage-ui.js')).toContain("badge.className = 'tour-simulated'");
  });

  it('typed at 40 letters/s from the cut (a dip: once the picture is back), every line whole >= 3 s before the next cut', () => {
    expect(TYPING).toEqual({ cps: 40, wholeBeforeCutSec: 3, dipDelaySec: 1.2 });
    for (const beat of observatoryBeats) {
      // the line of the run, and a long event title (80 letters) for the EONET beat
      const text = beat.caption.en === '{eonetObserved}' ? 'X'.repeat(80) : composeCaption({ beat, frame: frameFor(beat), recordedAt: REC }).text;
      const p = typingPlan(beat, text);
      expect(p.at, beat.preset).toBe(beat.t0 + (beat.transition === 'dip' ? 1.2 : 0));
      expect(beat.t1 - p.wholeAt, beat.preset).toBeGreaterThanOrEqual(3 - 1e-9);
      expect(p.cps).toBeGreaterThanOrEqual(30);
      if (text.length <= 40) expect(p.cps, beat.preset).toBe(40);
    }
    // the flight (3.85 s) is the tightest: 31 letters at 40/s, whole at 5.875 s, 3.075 s before 8.95 s
    expect(typingPlan(SCENARIO.beats[1], 'CAMERA FLIGHT · time compressed')).toMatchObject({ at: 5.1, cps: 40 });
  });

  it('the typing reads the score clock (the same line types the same in both formats); a cursor only while typing; fades out', () => {
    const ui = read('dev/tour/stage-ui.js');
    expect(ui).toContain('Math.floor((t - typed.at) * typed.cps)');
    expect(ui).toContain("typed.nodes.cursor.style.visibility = n < chars.length && t >= typed.at ? 'visible' : 'hidden'");
    expect(ui).toContain("if (!c) { typed = null; fade(caption, 0, 0.5); return; }");
    expect(read('dev/tour/tour.html')).toContain('ui.frame(clock.at(ts ?? performance.now()))');
    expect(read('dev/tour/audio-clock.js')).toContain('getOutputTimestamp');
    expect(typingPlan.length).toBe(2); // beat and text only: no format, no frame time
  });

  it('the typefaces: a monospace of this Windows (local, nothing downloaded) or Inter', () => {
    const html = read('dev/tour/tour.html');
    expect(html).toContain("'Cascadia Mono', Consolas, ui-monospace, monospace");
    expect(html).not.toMatch(/fonts\.googleapis|@import url\(http/);
  });
});

describe('LOT 74: the roll', () => {
  const blocks = rollBlocks({ shown: shownLive(), credits: SCENARIO.credits, recordedAt: REC, simulatedAt: AT, shotOn: 'GPU · Browser 1', captureFps: 60 });
  const text = rollText(blocks).join('\n');

  it('the order: sources by chapter, the platform, How this was filmed, Methods, Algorithms, the score, the recording', () => {
    const heads = blocks.map((b) => b.head || b.text || b.lines?.[0]);
    expect(blocks.filter((b) => b.kind === 'chapter').map((b) => b.head)).toEqual(Object.values(ROLL_CHAPTERS));
    expect(ROLL_CHAPTERS).toEqual({ moon: 'Moon', 'living-earth': 'Earth', 'living-himalaya': 'Himalaya & Everest', 'living-protein': 'Protein' });
    const at = (x) => heads.indexOf(x);
    expect(at('Protein')).toBeLessThan(at('3 observed · 1 in development · 7 in research · 1 planned'));
    expect(at('3 observed · 1 in development · 7 in research · 1 planned')).toBeLessThan(at('How this was filmed'));
    expect(at('How this was filmed')).toBeLessThan(at('Methods'));
    expect(at('Methods')).toBeLessThan(at('Algorithms'));
    expect(heads.at(-2)).toBe('Original score: Mihai Victor');
    expect(heads.at(-1)).toBe('Recorded 2026-12-04 · 10:00 UTC');
  });

  // LOT 74b: the roll credits as in a film - each source once (role | name · provenance word, its licence below), no scene described
  it('nicio sursă, licență sau atribuire nu lipsește: every cited source once, with its role, provenance word, licence and notices', () => {
    const rows = blocks.filter((b) => b.kind === 'chapter').flatMap((b) => b.rows);
    const cited = new Set(observatoryBeats.flatMap((b) => b.sources));
    expect(rows).toHaveLength(cited.size + Object.values(ROLL_CREDITS).flatMap((c) => c.also || []).length); // + stars, camp elevations
    // every licence name and required notice of the registry's licence, kept in the credit (the essential form, LOT 74b A)
    const TERMS = /CC BY(?:-NC|-SA)? \d\.\d(?: IGO)?|CC0(?: 1\.0)?|ODbL|MIT License|NASA Open Data|Mapzen|GMTED2010|SRTM|3DEP|ETOPO1|© DLR e\.V\. 2010-2014|© Airbus Defence and Space GmbH 2014-2018|European Union and ESA|Reto Stöckli|Copernicus Sentinel data|PDBe API terms of use|Wikidata/g;
    for (const id of cited) {
      const s = tourSource(id); const c = ROLL_CREDITS[id];
      expect(c?.role, id).toBeTruthy();
      const name = c.name || s.title;
      const mine = rows.filter((r) => r.text.startsWith(name));
      expect(mine, id).toHaveLength(1); // once
      expect(mine[0].role, id).toBe(c.role);
      expect(mine[0].text, id).toMatch(/ · (observed|reconstructed|computed|predicted|interpretive|reported)$/);
      if (!DEV_SOURCES[id] || c.licence) expect(mine[0].licence, id).toBe(c.licence || s.license);
      const own = [mine[0], ...rows.filter((r) => (c.also || []).some((a) => r.text.startsWith(a.name)))].map((r) => `${r.text} ${r.licence || ''}`).join(' ');
      for (const w of s.license.match(TERMS) || []) expect(own, `${id}: ${w}`).toContain(w);
      // a dev source (public domain): its credit in the name
      const credit = DEV_SOURCES[id]?.credit; if (credit && id !== 'everestRoutesOsm') expect(own, id).toContain(credit.split(' (')[0]);
    }
    // the attributions the owner asked for, word for word
    for (const w of [
      'Deep Star Maps 2020 · NASA/Goddard Space Flight Center Scientific Visualization Studio · Gaia DR2: ESA/Gaia/DPAC', 'CC BY-NC 3.0 IGO · map re-projected and re-encoded',
      'HYG database v4.4 · astronexus, codeberg.org/astronexus/hyg', 'CC BY-SA 4.0', 'Sentinel-2 L2A: contains modified Copernicus Sentinel data 2026',
      'produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved',
      'OpenStreetMap · © OpenStreetMap contributors', 'ODbL, openstreetmap.org/copyright', 'Alan Arnette (Everest FAQ), OpenStreetMap · reported',
      'NASA/GSFC/Arizona State University', "NASA's LOLA Team and JAXA's SELENE/Kaguya Team", "NASA's Scientific Visualization Studio", 'Image by Reto Stöckli',
      'Astronomy Engine · Don Cross', 'MIT License', 'Mapzen; 3DEP, GMTED2010, SRTM: USGS; ETOPO1: NOAA', 'Wikidata CC0 · OpenStreetMap ODbL', 'NASA Open Data',
      'AlphaFold DB · EMBL-EBI', 'CC BY 4.0', 'PDB data CC0 1.0 · PDBe API terms of use',
    ]) expect(text, w).toContain(w);
    expect(text).toContain('SIMULATED TIME · scene time set to 2027-01-02 15:00 UTC, not the time of the recording');
  });

  it('credits, not descriptions: nothing of the scenes is said in the roll', () => {
    for (const { beat, frame } of shownLive()) {
      const c = composeCaption({ beat, frame, recordedAt: REC });
      if (c.detail) expect(text, beat.preset).not.toContain(c.detail);
    }
    expect(text).not.toMatch(/Sun 20\.6°|% lit|Camera flight|Hawkes Bay|descent ·|retrieved 2027/);
    expect(read('dev/tour/roll.js')).toContain("role.className = 'is-role'");
  });

  it('a source not fully available: marked † and explained once', () => {
    const shown = observatoryBeats.map((beat) => ({ beat, frame: frameFor(beat, beat.module === 'moon' ? { moonKitGrey: 'fallback' } : 'live') }));
    const t = rollText(rollBlocks({ shown, credits: SCENARIO.credits, recordedAt: REC })).join('\n');
    expect(t.match(/ †$/gm)).toHaveLength(1);
    expect(t).toContain('† not fully available during this recording');
    expect(text).not.toContain('†');
  });

  it('How this was filmed: the owner lines, Shot on and the capture rate from the run; Methods and Algorithms one row each', () => {
    const filmed = blocks.find((b) => b.id === 'filmed').lines.map((l) => l.text);
    expect(filmed).toEqual([
      'Rendered in real time in a web browser (WebGL · three.js) by the Living Earth Observatory platform (luminomorphism.ro)',
      'One continuous take, captured from the browser at 60 fps, delivered at 30 fps · transitions rendered live',
      'No post-production compositing, no retouching, no AI-generated imagery',
      'Virtual camera on computed paths · flights time-compressed, distances real',
      'Lighting: Moon and Earth computed for the scene time · Everest as captured by Sentinel-2',
      'Shot on: GPU · Browser 1',
      'Trimmed to the score and encoded with FFmpeg (H.264, constant 30 fps) · no other edits',
    ]);
    const methods = blocks.find((b) => b.id === 'methods').rows; const algorithms = blocks.find((b) => b.id === 'algorithms').rows;
    expect(methods).toHaveLength(10); expect(algorithms).toHaveLength(12);
    expect(methods.at(-1)).toEqual({ role: 'Source code', text: 'github.com/victortutu-hub/living-earth-observatory' });
    for (const r of [...methods, ...algorithms]) { expect(r.role, r.text).toBeTruthy(); expect(r.text.length, r.text).toBeLessThanOrEqual(90); }
    const m = methods.map((r) => r.text).join('\n'); const a = algorithms.map((r) => r.text).join('\n');
    for (const w of ['Don Cross', 'Barker et al., 2016', 'McEwen, 1991', 'HYG v4.4', 'Deep Star Maps 2020', 'EONET', 'Terrarium', 'GLO-30', 'Jumper 2021; Varadi 2022', 'DSSP']) expect(m, w).toContain(w);
    for (const w of ['Shoemake, 1985', 'Catmull & Rom, 1974', 'Schüler, 2012', 'Yuksel et al., 2011', 'Kabsch & Sander, 1983', 'UnrealBloomPass', 'ACES']) expect(a, w).toContain(w);
    for (const l of SCENARIO.credits.methods) expect(l).not.toMatch(/\.js\b|\(\)|[a-z][A-Z]\w*\(/); // method language, no file or function names
  });

  it('the pace: whole device pixels every 1/60 s, an even step per 30 fps frame, each line ~5.4 s; credits <= ~30 s / ~40 s', () => {
    // LOT 74b, measured (Edge headless, the real run below in the report): 16:9 window 972 px, content 4518 px; 9:16 at the dev
    // stage (dpr 1.75) window 1285 device px, content 8421; native 9:16 (1080x1920) the CSS content 4812 scaled by 1920/1080
    expect(roll.roll).toEqual({ sec: { '16x9': 31, '9x16': 42 }, finalSec: 4, visibleSec: 6 });
    const p16 = rollPace({ windowPx: 972, contentPx: 4518, sec: roll.roll.sec['16x9'], visibleSec: roll.roll.visibleSec });
    expect(p16).toMatchObject({ tick: 3, stepPerFrame30: 6, fits: true }); expect(p16.endSec).toBeLessThanOrEqual(31);
    const p9 = rollPace({ windowPx: 1285, contentPx: 8421, sec: roll.roll.sec['9x16'], visibleSec: roll.roll.visibleSec });
    expect(p9).toMatchObject({ tick: 4, stepPerFrame30: 8, fits: true }); expect(p9.endSec).toBeLessThanOrEqual(41);
    const n9 = rollPace({ windowPx: 1306, contentPx: Math.round(4812 * 1920 / 1080), sec: roll.roll.sec['9x16'], visibleSec: roll.roll.visibleSec });
    expect(n9).toMatchObject({ tick: 4, stepPerFrame30: 8, fits: true }); expect(n9.endSec).toBeLessThanOrEqual(42);
    for (const p of [p16, p9, n9]) { expect(Number.isInteger(p.tick)).toBe(true); expect(p.visibleSec).toBeGreaterThanOrEqual(5); expect(p.visibleSec).toBeLessThanOrEqual(7); }
    expect(clipEndSec(SCENARIO, '16x9')).toBe(83); expect(clipEndSec(SCENARIO, '9x16')).toBe(94);
  });

  it('the canvas text breaks at spaces as the page does (greedy, to the width)', () => {
    const ctx = { measureText: (t) => ({ width: t.length * 10 }) }; // 10 px a letter
    expect(wrap(ctx, 'aaa bbb ccc dddd', 85)).toEqual(['aaa bbb', 'ccc dddd']);
    expect(wrap(ctx, 'averyveryverylongword x', 50)).toEqual(['averyveryverylongword', 'x']);
    expect(wrap(ctx, '', 50)).toEqual(['']);
  });

  it('the tick follows the frames one for one, whatever the jitter of the frame times (phase locked at the first frame)', () => {
    for (const offset of [0, 0.2, 0.49, 0.51, 0.8]) {
      const t0 = 48; const first = t0 + offset / 60; const phase = (((first - t0) * 60) % 1 + 1) % 1;
      let prev = -1; const wrong = []; // LOT 94: every frame checked, one expect per offset (18,000 expect calls cost seconds on a busy machine)
      for (let f = 0; f < 3600; f++) {
        const jitter = (((f * 7919) % 13) - 6) / 1000; // +-6 ms
        const k = rollTick(first + f / 60 + jitter, t0, phase);
        if (prev >= 0 && k - prev !== 1) wrong.push({ f, step: k - prev });
        prev = k;
      }
      expect(wrong, `offset ${offset}`).toEqual([]);
    }
  });

  it('the text keeps a contrast >= 4.5 on the brightest of the constellation under it (lines; a lit node there at 35 %)', () => {
    const css = read('dev/tour/tour.html');
    const rgb = (re) => re.exec(css).slice(1, 4).map(Number);
    const lit = rgb(/\.tour-roll-sky \.lit \{ fill: rgb\((\d+), (\d+), (\d+)\)/);
    const stroke = ['link', 'future', 'live'].map((k) => rgb(new RegExp(`\\.tour-roll-sky \\.${k} \\{[^}]*stroke: rgb\\((\\d+), (\\d+), (\\d+)\\)`)));
    for (const c of stroke) { expect(Math.max(...c) / 255).toBeGreaterThanOrEqual(0.18); expect(Math.max(...c) / 255).toBeLessThanOrEqual(0.4); } // ~20-25 %, recognisable
    expect(Math.max(...lit) / 255).toBeLessThanOrEqual(0.55);
    const under = [...stroke, lit.map((v) => v * ROLL.underText)]; // over black
    const sum = (c) => c.reduce((x, y) => x + y);
    const brightest = under.reduce((a, b) => (sum(a) >= sum(b) ? a : b));
    const texts = [rgb(/\.tour-roll-content \{[^}]*color: rgb\((\d+), (\d+), (\d+)\)/), rgb(/p\.is-licence \{[^}]*color: rgb\((\d+), (\d+), (\d+)\)/), rgb(/p\.is-role \{[^}]*color: rgb\((\d+), (\d+), (\d+)\)/), [233, 196, 106]];
    for (const t of texts) expect(contrastRatio(t, brightest), t.join()).toBeGreaterThanOrEqual(4.5);
    // a lit node at full brightness would not do under the role (why it fades near the text)
    expect(contrastRatio(texts[2], lit)).toBeLessThan(4.5);
  });

  it('the constellation behind: no axis, no text; only the live observatories light, at their chapter', () => {
    const nodes = [];
    const doc = { createElementNS: (_ns, tag) => { const n = { tag, attrs: {}, children: [], setAttribute(k, v) { this.attrs[k] = v; }, append(...c) { this.children.push(...c); } }; nodes.push(n); return n; } };
    const layout = constellationLayout();
    constellationBackdrop(layout, doc);
    expect(nodes.some((n) => n.tag === 'text' || n.attrs.class === 'axis' || n.attrs.class === 'divider')).toBe(false);
    const lit = nodes.filter((n) => n.attrs.class === 'lit').map((n) => n.attrs['data-id']);
    expect(lit.sort()).toEqual(['living-earth', 'living-himalaya', 'living-protein']);
    for (const id of lit) expect(Object.keys(ROLL_CHAPTERS)).toContain(id);
    // LOT 85: an observatory in development is 'future development' (its own dashed ring); it never lights either.
    expect(nodes.filter((n) => /^future( development)?$/.test(n.attrs.class))).toHaveLength(layout.points.filter((p) => !p.live).length);
    expect(nodes.filter((n) => n.attrs.class === 'future development').length).toBe(layout.points.filter((p) => p.status === 'development').length);
    // built a step per frame before the cut (no frame lays out the whole roll); each block drawn once into a canvas of its own
    const roll_ = read('dev/tour/roll.js');
    expect(roll_).toContain("section.style.visibility = 'hidden'"); expect(roll_).toContain("if (!measure) { if (t < t0) { build(); return; } prepare(); }");
    expect(roll_).toContain("if (unpainted) { paintBlock(unpainted); unpainted = null; return false; }");
    expect(roll_).toContain('painted.set(section, canvas);');
    // what is seen is one canvas redrawn every frame: nothing in the page moves (moving text, then moving canvas layers, held the
    // recorded picture ~0.2 s now and then while the page stepped on every frame)
    expect(roll_).not.toContain('translate3d'); expect(roll_).toContain("frame.style.visibility = 'hidden';");
    expect(roll_).toContain('g.drawImage(b.canvas, b.left, y);'); expect(roll_).toContain('view.drawImage(layer, layerAt.x, layerAt.y);');
    // the window's fade is the page's mask gradient
    expect(ROLL.mask).toEqual([0.09, 0.91]); expect(read('dev/tour/tour.html')).toContain('linear-gradient(to bottom, transparent 0, #000 9%, #000 91%, transparent 100%)');
    // the constellation too: drawn once into a canvas, the lit points drawn over it every frame; a lit point under the text
    // column of the window shows at ROLL.underText (the node fades, never the text)
    expect(roll_).toContain("if (!skyPainted) { paintSky(); return false; }"); expect(roll_).toContain("svgSky.style.display = 'none';");
    expect(ROLL.underText).toBe(0.35); expect(roll_).toContain('const f = ROLL.underText + (1 - ROLL.underText) * clamp01((inkDistance(p.x, y, p.r, yDev / measure.dpr) - ROLL.inkPad) / 20);');
    // LOT 74b: on the row of a line of text (a box per wrapped line, +-16 px vertically, beside it or between the columns too) the
    // node is at 35 %; full in the gaps between lines and blocks; lines and circles >= 1.3 px
    expect(roll_).toContain('function inkDistance(x, y, r, offset)'); expect(roll_).toContain('const d = Math.max(top - (y + r), (y - r) - bottom, 0);');
    expect(roll_).toContain('inkOf.set(section, ink);'); expect(ROLL.inkPad).toBe(16); expect(ROLL.minLinePx).toBe(1.3);
    // one typed line: its size fitted to the band at the cut, down to 2.4 % of the stage's short side (then only it wraps)
    const ui_ = read('dev/tour/stage-ui.js');
    expect(ui_).toContain('const floor = 0.024 * Math.min(root.clientWidth, root.clientHeight);'); expect(ui_).toContain("if (size < floor) caption.style.whiteSpace = 'normal';");
    // the drift is a translation only, drawn (a changing scale re-rasterised the constellation layer: held frames in the recording)
    expect(roll_).toContain('view.drawImage(skyCanvas, 0, dy * dpr);'); expect(roll_).not.toMatch(/scale\(\$\{/); expect(ROLL.drift).toBe(0.035);
    // the GPU pipelines of the roll are compiled in the preroll (a sample at opacity 0.004, then removed), not at 48 s
    expect(read('dev/tour/stage-ui.js')).toContain("sample.elements.root.style.opacity = '0.004'");
    expect(read('dev/tour/director.js')).toContain("if (documentary && ui.warmRoll) log('roll-warmed'");
    expect(read('dev/tour/roll.js')).toContain('const skyAlpha = 1 - clamp01((t - (end - ROLL.skyOutSec)) / ROLL.skyOutSec);');
    expect(ROLL.skyOutSec).toBeLessThan(ROLL.finalInSec + 1); expect(ROLL.window['9x16']).toEqual([0.10, 0.78]);
  });
});

describe('LOT 74: the director', () => {
  it('starts building the roll 3 s before its cut, logs each typed line (whole >= 3 s before its cut) and ends after the closing card', async () => {
    const clock = { ...createManualClock({ durationSec: 56 }) }; const prepared = []; const captions = [];
    const slots = { create: (module) => ({ module, start: async () => {}, goTo: async () => ({ ok: true, frame: frameFor({ module }) }), frameState: async () => null, cue: async () => {}, setVisible() {}, retire() {}, destroy: async () => {} }) };
    const ui = { setCaption: (c) => captions.push(c), showCard() {}, hideCard() {}, cardShown: () => false, prepareRoll: (spec) => { prepared.push({ t: clock.now(), spec }); return { tick: 3 }; } };
    const d = createDirector({ scenario: SCENARIO, clock, slots, ui, recordedAt: REC, shotOn: 'GPU · Browser', captureFps: 60 });
    await d.preroll(); await clock.start(); d.start();
    for (let t = 0.05; t < clipEndSec(SCENARIO) + 0.5; t += 0.05) { clock.set(t); d.tick(); for (let i = 0; i < 12; i++) await Promise.resolve(); }
    expect(d.phase).toBe('ended');
    expect(prepared).toHaveLength(1); expect(ROLL_PREPARE_SEC).toBe(3); expect(prepared[0].t).toBeCloseTo(48 - ROLL_PREPARE_SEC, 1);
    expect(prepared[0].spec).toMatchObject({ t0: 48, sec: roll.roll.sec['16x9'], finalSec: 4, format: '16x9', final: { title: 'Observed, not invented.', signature: 'luminomorphism.ro' } });
    expect(rollText(prepared[0].spec.blocks).join('\n')).toContain('Shot on: GPU · Browser');
    const typed = d.report().events.filter((e) => e.type === 'typed');
    expect(typed.map((e) => e.beat)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    for (const e of typed) expect(e.marginSec, `beat ${e.beat}`).toBeGreaterThanOrEqual(3);
    expect(captions.filter(Boolean).every((c) => c.at !== undefined && PROVENANCE_WORDS.concat(['compressed', 'fallback']).includes(c.text.split(' ').at(-1)))).toBe(true);
    expect(d.report()).toMatchObject({ format: '16x9', clipEndSec: clipEndSec(SCENARIO), missedBeats: [] });
  });
});

describe('LOT 74: How this was filmed - the evidence', () => {
  it('WebGL through three.js in every module; real time in the browser', () => {
    expect(read('dev/tour/moon/moon-scene.js')).toContain("import * as THREE from 'three'");
    for (const f of ['src/earth/scene-runtime.js', 'src/himalaya/himalaya-scene.js', 'src/protein/protein-scene.js']) expect(read(f), f).toMatch(/new THREE\.WebGLRenderer/);
  });
  it('captured at 60 fps, delivered at 30 fps; trimmed and encoded, nothing else (the final file cannot pad or scale)', () => {
    expect(CLIP.fps).toBe(60);
    const args = cfrArgs({ input: 'a.webm', output: 'b.mp4', offsetSec: 1.5, durationSec: 100, width: 1920, height: 1080 });
    const graph = args[args.indexOf('-filter_complex') + 1];
    expect(graph.split(/[;,[\]]/).map((x) => x.split('=')[0]).filter((x) => x && !/^(0:v|0:a|v|a)$/.test(x))).toEqual(['trim', 'setpts', 'fps', 'tpad', 'scale', 'setsar', 'aresample', 'atrim', 'asetpts', 'apad']);
    expect(args.join(' ')).toContain('-fps_mode cfr -r 30 -c:v libx264');
    // the two that are not "trim and encode" are refused for a final file
    expect(exportEdits({ captured: { width: 1062, height: 1890 }, output: { width: 1080, height: 1920 }, lastFrameSec: 200, offsetSec: 1, durationSec: 100, final: true }).problems.join()).toMatch(/would be scaled/);
    expect(exportEdits({ captured: { width: 1920, height: 1080 }, output: { width: 1920, height: 1080 }, lastFrameSec: 100.5, offsetSec: 1, durationSec: 100, final: true }).problems.join()).toMatch(/14 cloned frame/);
    const ok = exportEdits({ captured: { width: 1920, height: 1080 }, output: { width: 1920, height: 1080 }, lastFrameSec: 101.2, offsetSec: 1, durationSec: 100, final: true });
    expect(ok).toMatchObject({ clonedFrames: 0, scaled: false, problems: [] });
    const dev = exportEdits({ captured: { width: 1062, height: 1890 }, output: { width: 1080, height: 1920 }, lastFrameSec: 100.5, offsetSec: 1, durationSec: 100, final: false });
    expect(dev).toMatchObject({ clonedFrames: 14, scaled: true, problems: [] }); expect(dev.scale.y).toBeCloseTo(1920 / 1890, 6);
    expect(read('dev/tour/tour.html')).toContain('await new Promise((resolve) => setTimeout(resolve, 2500)); // LOT 74'); // LOT 75: 2.5 s
  });
  it('the 60 frames/s capture timed on its own grid, inside the 30 frames/s slots: every output frame two captured frames on', () => {
    // FFmpeg's fps filter (round=near): each captured frame goes to the slot nearest its time, the slot shows the last one there
    const pick = (pts, offsetSec, n) => { const slot = new Map(); pts.forEach((t, i) => { const k = Math.round((t - offsetSec) * 30); if (k >= 0 && k < n) slot.set(k, i); }); return [...Array(n).keys()].map((k) => slot.get(k)); };
    const steps = (pts, offsetSec) => pick(pts, offsetSec, 600).slice(1).map((v, k, a) => (k ? v - a[k - 1] : 2));
    // the times FFmpeg gives the frames: the setpts expression evaluated (if(lt(N,k),x,y) and /TB as FFmpeg reads them)
    const timed = (g, n) => { const js = g.ptsExpr.replace(/if\(lt\(N,(\d+)\),/g, '(N<$1?').replace(/\)\/TB,/g, '):').replace(/\/TB/g, ''); const f = new Function('N', `return ${js.replaceAll('if', '')};`); return Array.from({ length: n }, (_, N) => f(N)); };
    let seed = 7; const jitter = () => { seed = (seed * 16807) % 2147483647; return ((seed / 2147483647) - 0.5) * 0.004; }; // +-2 ms
    for (const phase of [0, 0.23, 0.48, 0.5, 0.52, 0.77, 0.99]) { // where the captured frames fall (fraction of 1/60 s)
      const offsetSec = 0.8;
      const pts = Array.from({ length: 1300 }, (_, i) => offsetSec + (i + phase) / 60 + jitter());
      pts[700] += 0.0104; // a late timestamp (B7: +10.4 ms), its picture in its place
      const g = frameGrid({ pts, offsetSec, durationSec: 20 });
      expect(g.shiftSec).toBeGreaterThanOrEqual(0); expect(g.shiftSec).toBeLessThan(1 / 60 + 1e-9);
      expect(g.offsetSec).toBeCloseTo(offsetSec - g.shiftSec, 9); expect(g.maxMoveMs).toBeLessThan(13); // 10.4 ms late + 2 ms jitter expect(g.rateHz).toBeCloseTo(60, 2);
      const t = timed(g, pts.length);
      for (let i = 1; i < t.length; i++) expect(t[i] - t[i - 1]).toBeCloseTo(1 / 60, 6); // one place per frame, none moved past another
      expect(new Set(steps(t, g.offsetSec)), `phase ${phase}`).toEqual(new Set([2]));
      if (phase === 0) expect(steps(pts, offsetSec).some((s) => s !== 2)).toBe(true); // as captured: the case of the runs (3 + 9 px)
    }
    // a lost frame stays lost (its place empty): one slot shows the frame before, the rest unchanged
    const lost = Array.from({ length: 1300 }, (_, i) => 0.8 + (i + 0.3) / 60).filter((_, i) => i !== 500);
    const g = frameGrid({ pts: lost, offsetSec: 0.8, durationSec: 20 }); const t = timed(g, lost.length);
    expect(+(t[500] - t[499]).toFixed(6)).toBeCloseTo(2 / 60, 6); expect(g.segments).toBe(2);
    expect(read('dev/tour/export-clip.mjs')).toContain('const args = cfrArgs({ input, output, offsetSec: grid.offsetSec, durationSec, ...size, ptsExpr: grid.ptsExpr });');
    expect(cfrArgs({ input: 'i', output: 'o', offsetSec: 1, durationSec: 2, width: 2, height: 2, ptsExpr: 'X' })[8]).toMatch(/^\[0:v\]setpts='X',trim=start=/);
  });
  it('the export refuses a final recording that would be scaled: an error, no file', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lot74-'));
    try {
      const input = path.join(dir, 'final.webm');
      // LOT 94: one frame. The export refuses on the picture size alone; 30 VP8 frames cost ~20 s of CPU on every core, which made this
      // test pass its 30 s on a busy machine and held up the tests that ran beside it.
      const g = spawnSync('ffmpeg', ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=1062x1890:r=30', '-frames:v', '1', '-c:v', 'libvpx', '-y', input], { encoding: 'utf8' });
      expect(g.status, g.stderr).toBe(0);
      const r = spawnSync(process.execPath, [path.join(ROOT, 'dev/tour/export-clip.mjs'), input, '--out', path.join(dir, 'out')], { encoding: 'utf8' });
      expect(r.status).toBe(3); expect(r.stderr).toMatch(/export refused \(final file[^]*would be scaled 1062x1890 -> 1080x1920/);
      expect(fs.existsSync(path.join(dir, 'out'))).toBe(false);
    } finally { fs.rmSync(dir, { recursive: true }); }
  }, 30000); // ffmpeg, then the export command (ffprobe)
  it('transitions in the browser (opacity), the camera on computed paths, distances real, time compressed in the flight', () => {
    expect(read('dev/tour/slots.js')).toMatch(/transition = .*opacity/);
    expect(read('dev/tour/moon/moon-scene.js')).toContain('real kilometres');
    expect(read('dev/tour/moon/moon-camera.js')).toContain('Pure functions, km');
    expect(SCENARIO.beats[1]).toMatchObject({ t0: 5.1, t1: 8.95 }); // 384,000 km in 3.85 s
  });
  it('lighting: the Moon and the Earth from the Sun at the scene time; the Everest image as captured (no scene light on it)', () => {
    expect(read('dev/tour/moon/moon-scene.js')).toMatch(/Sets the instant \(a Date\): ephemeris and cast shadows/);
    expect(read('src/himalaya/himalaya-scene.js')).toContain('no Sun, Moon or shadows on it (lighting as captured)');
    expect(read('dev/tour/adapters/everest-path.js')).toMatch(/whole frame stays on the 20 x 20 km image/);
  });
  it('Shot on: the WebGL renderer and the browser version, read in the run', () => {
    const html = read('dev/tour/tour.html');
    expect(html).toContain('UNMASKED_RENDERER_WEBGL'); expect(html).toContain("getHighEntropyValues?.(['fullVersionList'])");
    expect(html).toContain('shotOn: state.shotOn = await shotOnText()');
  });
});

describe('LOT 74: Methods and Algorithms - the evidence', () => {
  const has = (file, ...words) => { const t = read(file); for (const w of words) expect(t, `${file}: ${w}`).toContain(w); };
  it('methods', () => {
    has('lib/astronomy-engine@2.1.19/LICENSE', 'Don Cross');
    has('dev/tour/dev-sources.js', 'SLDEM2015', 'LRO WAC');
    has('src/earth/moon-photometry.js', 'McEwen', '1991');
    has('src/earth/real-sky.js', 'HYG v4.4 Hipparcos stars with V <= 6.5', 'Deep Star Maps 2020', 'Gaia DR2');
    has('src/core/sky/sky-frame.js', 'ICRS / J2000', 'Precession + nutation J2000');
    has('dev/tour/adapters/everest-image-worker.js', 'B04/B03/B02');
    has('src/protein/perf/protein-perf-schema.js', 'P04637', 'PAE relative mode (first UniProt annotation)');
    has('src/protein/protein-geometry.js', 'DSSP');
    has('dev/tour/adapters/earth-tour-adapter.js', 'dawn terminator at the equator');
  });
  it('algorithms', () => {
    has('dev/tour/moon/vec.js', 'export function slerp');
    has('dev/tour/moon/moon-camera.js', 'u = ln(distance to the Moon / distance to', 'Catmull-Rom', 'slerp(place');
    has('dev/tour/adapters/everest-path.js', 'arcDeg: 110');
    has('dev/tour/moon/moon-shaders.js', "against the Sun's angular radius - a real penumbra");
    has('src/earth/atmosphere-physics.js', 'Rayleigh and Mie', "Schüler's", 'GPU Pro 3, 2012');
    has('src/himalaya/himalaya-scene.js', 'logarithmicDepthBuffer: true');
    has('dev/tour/moon/moon-scene.js', 'each with its own depth range', 'UnrealBloomPass');
    has('src/earth/scene-runtime.js', 'ACESFilmicToneMapping', 'UnrealBloomPass');
    has('src/protein/protein-cartoon.js', "CatmullRomCurve3(points, false, 'centripetal')", 'DSSP class');
    has('dev/tour/audio-clock.js', 'sample-accurate');
  });
});
