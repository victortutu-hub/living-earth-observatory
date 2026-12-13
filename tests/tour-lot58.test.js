// LOT 58: the manifest tour - the lumi:tour/* contract, the local-only gate (src/core/tour-gate.js), the observatory
// side (dev/tour/tour-child.js), the frame state, and the guards that keep dev/ out of production.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { isTourHost, startTourAdapter, tourRequested } from '../src/core/tour-gate.js';
import { acceptTourMessage, frameStateProblem, tourMessage, validateTourMessage, TOUR_COMMANDS, TOUR_REPLIES } from '../dev/tour/tour-messages.js';
import { sourceProblem } from '../dev/tour/dev-sources.js';
import { TOUR_PRESETS, tourPreset } from '../dev/tour/tour-presets.js';
import { buildFrameState } from '../dev/tour/frame-state.js';
import { mountTourChild } from '../dev/tour/tour-child.js';
import { EARTH_SCENARIOS } from '../src/earth/perf/earth-perf-schema.js';
import { PROTEIN_SCENARIOS } from '../src/protein/perf/protein-perf-schema.js';
import { platformRegistry } from '../src/core/platform-registry.js';
import { PROVENANCE_TYPES, SOURCE_DEFINITIONS } from '../src/config/source-registry.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const text = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const listJs = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? listJs(`${dir}/${e.name}`) : e.name.endsWith('.js') ? [`${dir}/${e.name}`] : []));
const ORIGIN = 'http://127.0.0.1:8790';

describe('LOT 58: isTourHost - loopback and private networks only, never a public host', () => {
  it.each([
    ['localhost', true], ['127.0.0.1', true], ['127.12.0.9', true], ['::1', true], ['[::1]', true], ['LOCALHOST', true],
    ['10.0.0.5', true], ['192.168.1.20', true], ['172.20.1.1', true], ['172.16.0.1', true], ['172.31.255.254', true],
    ['luminomorphism.ro', false], ['www.luminomorphism.ro', false], ['172.32.0.1', false], ['172.15.0.1', false],
    ['192.169.1.1', false], ['8.8.8.8', false], ['11.0.0.1', false], ['', false], [null, false], [undefined, false],
    ['10.0.0.5.nip.io', false], ['127.0.0.1.luminomorphism.ro', false], ['localhost.luminomorphism.ro', false],
    ['010.0.0.1', false], ['192.168.1.256', false], ['0x7f.0.0.1', false], ['::ffff:127.0.0.1', false], ['fe80::1', false],
  ])('%s -> %s', (host, expected) => {
    expect(isTourHost(host)).toBe(expected);
  });

  it('?tour=1 only (not tour, tour=0, tour=true)', () => {
    expect([tourRequested('?tour=1'), tourRequested('?a=b&tour=1'), tourRequested('?tour'), tourRequested('?tour=0'), tourRequested('?tour=true'), tourRequested('')]).toEqual([true, true, false, false, false, false]);
  });
});

describe('LOT 58: startTourAdapter imports dev/ only on a tour host with ?tour=1', () => {
  const at = (hostname, search) => ({ hostname, search });
  it.each([
    ['luminomorphism.ro', '?tour=1'], ['www.luminomorphism.ro', '?tour=1'], ['172.32.0.1', '?tour=1'],
    ['localhost', ''], ['127.0.0.1', '?perf=1'], ['192.168.1.20', '?tour=0'],
  ])('%s %s -> nothing imported, inert handle', (hostname, search) => {
    const importer = vi.fn();
    const handle = startTourAdapter('living-earth', () => ({}), { location: at(hostname, search), importer });
    expect(importer).not.toHaveBeenCalled();
    expect(handle.active).toBe(false);
    handle.stop();
  });

  it('localhost + ?tour=1: one import, mounted with the page api; stop() tears it down', async () => {
    const teardown = vi.fn();
    const mountTourChildFake = vi.fn(() => teardown);
    const importer = vi.fn(async () => ({ mountTourChild: mountTourChildFake }));
    const api = { name: 'perfApi' };
    const handle = startTourAdapter('living-protein', () => api, { location: at('localhost', '?tour=1'), importer });
    expect(handle.active).toBe(true);
    await vi.waitFor(() => expect(mountTourChildFake).toHaveBeenCalledWith({ id: 'living-protein', api }));
    expect(importer).toHaveBeenCalledTimes(1);
    handle.stop();
    expect(teardown).toHaveBeenCalledTimes(1);
  });

  it('stop() before the import resolves: nothing is mounted (DESTROYED_IS_TERMINAL)', async () => {
    let resolveImport;
    const mountTourChildFake = vi.fn(() => () => {});
    const handle = startTourAdapter('living-earth', () => ({}), { location: at('10.0.0.5', '?tour=1'), importer: () => new Promise((r) => { resolveImport = r; }) });
    handle.stop();
    resolveImport({ mountTourChild: mountTourChildFake });
    await new Promise((r) => setTimeout(r, 0));
    expect(mountTourChildFake).not.toHaveBeenCalled();
  });
});

const frameFor = (observatory, overrides = {}) => buildFrameState({
  observatory, preset: null, paused: false, scene: { x: 1 }, now: new Date('2026-12-02T12:00:00Z'),
  stores: { runtime: () => ({ state: 'live', phase: 'ready', reason: 'core-signals-ok', updated: '2026-12-02T11:59:59.000Z' }), sources: (id) => platformRegistry.getObservatory(id).sources, sourceStatus: () => ({ eonet: { value: 'LIVE', state: 'live', updated: '2026-12-02T11:59:00.000Z' } }) },
  ...overrides,
});

describe('LOT 58: the lumi:tour/* messages', () => {
  const goTo = { type: 'lumi:tour/goTo', v: 1, id: 'r1', observatory: 'living-protein', preset: 'p53-pae-relative' };
  const valid = (data, direction) => validateTourMessage(data, direction);

  it('the kinds: commands goTo / pause / resume / frameState; replies ack / ready / frameState', () => {
    expect([TOUR_COMMANDS, TOUR_REPLIES]).toEqual([['goTo', 'pause', 'resume', 'frameState', 'cue'], // LOT 61 (intentional): + cue
      ['ack', 'ready', 'frameState']]);
  });

  it('good messages in both directions (with a real frame)', () => {
    expect(valid(goTo, 'command').ok).toBe(true);
    for (const kind of ['pause', 'resume', 'frameState']) expect(valid({ type: `lumi:tour/${kind}`, v: 1, id: 'a-B_9', observatory: 'living-earth' }, 'command').ok).toBe(true);
    const frame = frameFor('living-protein');
    expect(frameStateProblem(frame, 'living-protein')).toBe(null);
    expect(valid({ type: 'lumi:tour/ack', v: 1, id: 'r1', observatory: 'living-protein', ok: true }, 'reply').ok).toBe(true);
    expect(valid({ type: 'lumi:tour/ack', v: 1, id: 'r1', observatory: 'living-earth', ok: false, error: 'x', effect: [] }, 'reply').ok).toBe(true);
    expect(valid({ type: 'lumi:tour/ready', v: 1, id: 'r1', observatory: 'living-protein', preset: 'p53', ok: true, frame }, 'reply').ok).toBe(true);
    expect(valid({ type: 'lumi:tour/frameState', v: 1, id: 'r1', observatory: 'living-protein', frame }, 'reply').ok).toBe(true);
  });

  it.each([
    ['missing id', { ...goTo, id: undefined }, 'missing-id'],
    ['empty id', { ...goTo, id: '' }, 'missing-id'],
    ['bad id', { ...goTo, id: 'has space' }, 'bad-id'],
    ['id too long', { ...goTo, id: 'x'.repeat(65) }, 'bad-id'],
    ['unknown preset', { ...goTo, preset: 'sunrise-flight' }, 'unknown-preset'], // LOT 60 (intentional): 'terminator' became a tour preset
    ['a preset of another observatory', { ...goTo, preset: 'everest-day' }, 'unknown-preset'],
    ['unknown observatory', { ...goTo, observatory: 'quantum-materials' }, 'unknown-observatory'], // LOT 85: was living-sun (now in development)
    ['unknown type', { ...goTo, type: 'lumi:tour/jump' }, 'unknown-type'],
    ['not a tour type', { ...goTo, type: 'lumi:switch-observatory' }, 'unknown-type'],
    ['a reply sent as a command', { type: 'lumi:tour/ack', v: 1, id: 'r1', observatory: 'living-earth', ok: true }, 'wrong-direction'],
    ['wrong version', { ...goTo, v: 2 }, 'bad-version'],
    ['missing preset', { type: 'lumi:tour/goTo', v: 1, id: 'r1', observatory: 'living-earth' }, 'missing-key'],
    ['extra key', { ...goTo, camera: [0, 0, 1] }, 'unexpected-key'],
    ['not an object', 'lumi:tour/goTo', 'not-an-object'],
  ])('refused: %s', (_, data, error) => {
    expect(valid(data, 'command')).toMatchObject({ ok: false, error });
  });

  it('refused replies: a frame that claims an unknown provenance, a bad runtime state, no sources, a wrong observatory', () => {
    const frame = frameFor('living-earth');
    const ready = (f) => valid({ type: 'lumi:tour/ready', v: 1, id: 'r1', observatory: 'living-earth', preset: 'globe', ok: true, frame: f }, 'reply');
    expect(ready({ ...frame, sources: [{ ...frame.sources[0], provenance: 'live-ish' }] })).toMatchObject({ ok: false, error: 'bad-frame' });
    expect(ready({ ...frame, runtime: { ...frame.runtime, state: 'ok' } })).toMatchObject({ ok: false, error: 'bad-frame' });
    expect(ready({ ...frame, sources: [] })).toMatchObject({ ok: false, error: 'bad-frame' });
    expect(ready({ ...frame, observatory: 'living-protein' })).toMatchObject({ ok: false, error: 'bad-frame' });
    expect(valid({ type: 'lumi:tour/ack', v: 1, id: 'r1', observatory: 'living-earth', ok: 'yes' }, 'reply')).toMatchObject({ ok: false, error: 'bad-ok' });
  });

  it('acceptTourMessage: the right origin AND the expected window, and the expected observatory', () => {
    const source = { name: 'parent' };
    const event = (over = {}) => ({ origin: ORIGIN, source, data: goTo, ...over });
    const opts = { origin: ORIGIN, source, direction: 'command', observatory: 'living-protein' };
    expect(acceptTourMessage(event(), opts)).toMatchObject({ id: 'r1', preset: 'p53-pae-relative' });
    expect(acceptTourMessage(event({ origin: 'https://luminomorphism.ro' }), opts)).toBe(null);
    expect(acceptTourMessage(event({ origin: 'http://127.0.0.1:9999' }), opts)).toBe(null);
    expect(acceptTourMessage(event({ source: { name: 'other' } }), opts)).toBe(null);
    expect(acceptTourMessage(event(), { ...opts, source: null })).toBe(null);
    expect(acceptTourMessage(event(), { ...opts, observatory: 'living-earth' })).toBe(null);
    expect(acceptTourMessage(event({ data: { ...goTo, id: undefined } }), opts)).toBe(null);
    expect(acceptTourMessage(event({ data: { ...goTo, preset: 'nope' } }), opts)).toBe(null);
  });

  it('tourMessage throws on an invalid message (a sender bug)', () => {
    expect(() => tourMessage('command', 'goTo', { id: 'r1', observatory: 'living-earth', preset: 'nope' })).toThrow(/unknown-preset/);
  });
});

describe('LOT 58: presets are the existing ?perf=1 scenarios (LOT 60: + the tour presets of Living Earth)', () => {
  it('each preset names an existing scenario of its schema; labels come from the schema', () => {
    expect(Object.fromEntries(Object.entries(TOUR_PRESETS).map(([id, p]) => [id, Object.values(p).map((x) => `${x.id}:${x.scenario}`)]))).toEqual({
      'living-earth': ['globe:A', 'wind-currents:B', 'historical-day:C', 'night-sky:D', 'terminator:null', 'living-earth:null', 'eonet-event:null', 'himalaya-descent:null'], // LOT 60, LOT 61 (intentional)
      'living-himalaya': ['everest-day:A', 'everest-day-routes:B', 'everest-night:C', 'overview:E', 'everest-observed:null'],
      'living-protein': ['p53:A', 'hemoglobin-alpha:B', 'lysozyme-c:C', 'carbonic-anhydrase-2:D', 'p53-pae-relative:E', 'p53-observed:F', 'p53-confidence:null'],
      moon: ['schickard:null', 'flight:null'], // LOT 67 (intentional)
    });
    expect(tourPreset('living-earth', 'night-sky').label).toBe(EARTH_SCENARIOS.find((s) => s.id === 'D').label);
    expect(tourPreset('living-protein', 'p53-pae-relative').label).toBe(PROTEIN_SCENARIOS.find((s) => s.id === 'E').label);
    expect(tourPreset('living-himalaya', 'k2-switch')).toBe(null);
  });
});

describe('LOT 58: the frame state is read from the page stores, not estimated', () => {
  it.each(['living-earth', 'living-himalaya', 'living-protein'])('%s: every source of the registry, with its declared provenance', (id) => {
    const frame = frameFor(id);
    expect(frame.sources.map((s) => s.id)).toEqual(platformRegistry.getObservatory(id).sources);
    for (const s of frame.sources) {
      expect(PROVENANCE_TYPES).toContain(s.provenance);
      expect(s.provenance).toBe(SOURCE_DEFINITIONS[s.id].provenance);
    }
    expect(frameStateProblem(frame, id)).toBe(null);
  });

  it('nothing published -> runtime null (no LIVE claim); a status as stored, absent -> null', () => {
    const frame = frameFor('living-earth', { stores: { runtime: () => null, sources: (id) => platformRegistry.getObservatory(id).sources, sourceStatus: () => ({}) } });
    expect(frame.runtime).toBe(null);
    expect(frame.sources.every((s) => s.status === null)).toBe(true);
    const live = frameFor('living-earth');
    expect(live.sources.find((s) => s.id === 'eonet').status).toMatchObject({ value: 'LIVE', state: 'live' });
  });
});

function fakeChild() {
  const parentPosts = [];
  const listeners = new Set();
  const parent = { postMessage: (data, origin) => parentPosts.push({ data, origin }) };
  const win = {
    parent, location: { origin: ORIGIN },
    addEventListener: (type, fn) => { if (type === 'message') listeners.add(fn); },
    removeEventListener: (type, fn) => { if (type === 'message') listeners.delete(fn); },
    setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (t) => clearTimeout(t),
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
  };
  const send = (data, over = {}) => listeners.forEach((fn) => fn({ origin: ORIGIN, source: parent, data, ...over }));
  return { win, parentPosts, listeners, send, parent };
}

function fakeAdapter({ applyResult = { ok: true } } = {}) {
  let probe = null;
  return {
    adapter: {
      applyPreset: vi.fn(async () => applyResult),
      setFrameProbe: (p) => { probe = p; },
      scene: () => ({ accession: 'P04637' }),
      pause: () => ({ ok: false, error: 'no hook', effect: [] }),
      resume: () => ({ ok: false, error: 'no hook', effect: [] }),
    },
    drawFrame: () => { probe?.before?.(); probe?.after?.(); },
    probe: () => probe,
  };
}

describe('LOT 58: the observatory side (tour-child) - confirmation, ready after the first frame, refusal, teardown', () => {
  const kinds = (posts) => posts.map((p) => `${p.data.type.slice(10)}:${p.data.id}:${p.data.ok ?? ''}`);

  it('goTo: ack at once, ready only after a frame is drawn, with a valid frame naming the preset', async () => {
    const child = fakeChild();
    const fa = fakeAdapter();
    const stop = mountTourChild({ id: 'living-protein', api: {}, win: child.win, loadAdapter: async () => ({ createTourAdapter: () => fa.adapter }) });
    child.send({ type: 'lumi:tour/goTo', v: 1, id: 'g1', observatory: 'living-protein', preset: 'p53-pae-relative' });
    await vi.waitFor(() => expect(fa.probe()).not.toBe(null));
    expect(kinds(child.parentPosts)).toEqual(['ack:g1:true']);
    fa.drawFrame();
    await vi.waitFor(() => expect(child.parentPosts).toHaveLength(2));
    const ready = child.parentPosts[1];
    expect(ready.origin).toBe(ORIGIN);
    expect(validateTourMessage(ready.data, 'reply').ok).toBe(true);
    expect(ready.data).toMatchObject({ type: 'lumi:tour/ready', id: 'g1', ok: true, preset: 'p53-pae-relative', frame: { preset: 'p53-pae-relative', scene: { accession: 'P04637' } } });
    expect(fa.adapter.applyPreset).toHaveBeenCalledWith(tourPreset('living-protein', 'p53-pae-relative'), expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(fa.probe()).toBe(null); // the probe is removed after the frame
    stop();
  });

  it('a preset that cannot be shown -> ready ok:false with the reason, and no preset claimed', async () => {
    const child = fakeChild();
    const fa = fakeAdapter({ applyResult: { ok: false, error: 'P04637: AlphaFold model unavailable (fallback trace shown)' } });
    const stop = mountTourChild({ id: 'living-protein', api: {}, win: child.win, loadAdapter: async () => ({ createTourAdapter: () => fa.adapter }) });
    child.send({ type: 'lumi:tour/goTo', v: 1, id: 'g2', observatory: 'living-protein', preset: 'p53' });
    await vi.waitFor(() => expect(child.parentPosts).toHaveLength(2));
    expect(child.parentPosts[1].data).toMatchObject({ ok: false, error: 'P04637: AlphaFold model unavailable (fallback trace shown)', frame: { preset: null } });
    stop();
  });

  it('invalid command from the right window -> ack ok:false with the reason; wrong origin / window -> silence', async () => {
    const child = fakeChild();
    const fa = fakeAdapter();
    const stop = mountTourChild({ id: 'living-earth', api: {}, win: child.win, loadAdapter: async () => ({ createTourAdapter: () => fa.adapter }) });
    child.send({ type: 'lumi:tour/goTo', v: 1, id: 'g3', observatory: 'living-earth', preset: 'sunrise-flight' });
    child.send({ type: 'lumi:tour/goTo', v: 1, id: 'g4', observatory: 'living-earth', preset: 'globe' }, { origin: 'https://luminomorphism.ro' });
    child.send({ type: 'lumi:tour/goTo', v: 1, id: 'g5', observatory: 'living-earth', preset: 'globe' }, { source: {} });
    child.send({ type: 'lumi:tour/goTo', v: 1, observatory: 'living-earth', preset: 'globe' });
    await new Promise((r) => setTimeout(r, 10));
    expect(child.parentPosts.map((p) => p.data)).toEqual([expect.objectContaining({ type: 'lumi:tour/ack', id: 'g3', ok: false, error: 'unknown-preset: sunrise-flight' })]);
    expect(fa.adapter.applyPreset).not.toHaveBeenCalled();
    stop();
  });

  it('pause without a hook -> ack ok:false with the reason; frameState answers with the frame', async () => {
    const child = fakeChild();
    const fa = fakeAdapter();
    const stop = mountTourChild({ id: 'living-himalaya', api: {}, win: child.win, loadAdapter: async () => ({ createTourAdapter: () => fa.adapter }) });
    child.send({ type: 'lumi:tour/pause', v: 1, id: 'p1', observatory: 'living-himalaya' });
    child.send({ type: 'lumi:tour/frameState', v: 1, id: 'f1', observatory: 'living-himalaya' });
    await vi.waitFor(() => expect(child.parentPosts).toHaveLength(2));
    const byId = Object.fromEntries(child.parentPosts.map((p) => [p.data.id, p.data]));
    expect(byId.p1).toMatchObject({ type: 'lumi:tour/ack', ok: false, error: 'no hook', effect: [] });
    expect(byId.f1).toMatchObject({ type: 'lumi:tour/frameState', frame: { observatory: 'living-himalaya', paused: false } });
    expect(validateTourMessage(byId.f1, 'reply').ok).toBe(true);
    stop();
  });

  it('stop(): listener removed, a pending goTo posts nothing more, the probe is cleared', async () => {
    const child = fakeChild();
    const fa = fakeAdapter();
    const stop = mountTourChild({ id: 'living-protein', api: {}, win: child.win, loadAdapter: async () => ({ createTourAdapter: () => fa.adapter }) });
    child.send({ type: 'lumi:tour/goTo', v: 1, id: 'g6', observatory: 'living-protein', preset: 'p53' });
    await vi.waitFor(() => expect(fa.probe()).not.toBe(null));
    stop();
    expect(child.listeners.size).toBe(0);
    fa.drawFrame();
    await new Promise((r) => setTimeout(r, 10));
    expect(kinds(child.parentPosts)).toEqual(['ack:g6:true']);
    expect(fa.probe()).toBe(null);
  });

  it('not embedded (no parent window) -> inactive, no listener', () => {
    const child = fakeChild();
    child.win.parent = child.win;
    mountTourChild({ id: 'living-earth', api: {}, win: child.win, loadAdapter: async () => ({}) })();
    expect(child.listeners.size).toBe(0);
  });
});

// The DEPLOY §0b paths (git archive pathspec), as in dev/tour/README.md.
const DEPLOY_PATHS = ['src', 'styles', 'index.html', 'earth-eonet-relief.html', 'living-protein.html', 'living-himalaya.html', 'sw.js', 'assets/himalaya', 'assets/sky', 'assets/moon', 'assets/earth', 'assets/fonts', 'lib'];

describe('LOT 58: guards - dev/ never reaches production', () => {
  it('the README lists the same deploy paths; none is under dev/', () => {
    expect(text('dev/tour/README.md').replace(/\s+/g, ' ')).toContain(`\`${DEPLOY_PATHS.join(' ')}\``);
    expect(DEPLOY_PATHS.some((p) => p === 'dev' || p.startsWith('dev/'))).toBe(false);
  });

  it('the files a deploy archive would take hold nothing from dev/; the gate itself ships (inert)', () => {
    const r = spawnSync('git', ['-c', `safe.directory=${ROOT.replace(/\\/g, '/')}`, 'ls-files', '--cached', '--others', '--exclude-standard', '--', ...DEPLOY_PATHS], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    expect(r.status, r.stderr).toBe(0);
    const files = r.stdout.split('\n').filter(Boolean);
    expect(files.filter((f) => f.startsWith('dev/'))).toEqual([]);
    expect(files).toContain('src/core/tour-gate.js');
  });

  it('no static import of dev/ in src/ or in the HTML pages; the gate is the only reference, one dynamic import', () => {
    const refs = [];
    for (const file of listJs('src')) {
      const source = text(file);
      if (/^\s*import\s[^;]*['"][^'"]*\/dev\//m.test(source) || /^\s*export\s[^;]*from\s+['"][^'"]*\/dev\//m.test(source)) refs.push(`${file}: static`);
      if (/['"`][^'"`]*\bdev\/tour\//.test(source)) refs.push(file);
    }
    expect(refs).toEqual(['src/core/tour-gate.js']);
    const gate = text('src/core/tour-gate.js');
    expect(gate.match(/import\(/g)).toHaveLength(1);
    expect(gate).toContain("importer = () => import('../../dev/tour/tour-child.js')");
    for (const html of fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'))) expect(text(html), html).not.toMatch(/dev\/tour|tour-gate|tour-child/);
  });

  it('the three pages: one activation each, with the page api, stopped in their teardown', () => {
    const pages = { 'src/earth/living-earth-module.js': 'living-earth', 'src/himalaya/himalaya-app.js': 'living-himalaya', 'src/protein/protein-app.js': 'living-protein' };
    for (const [file, id] of Object.entries(pages)) {
      const source = text(file);
      expect(source.match(/startTourAdapter\(/g), file).toHaveLength(1);
      expect(source, file).toContain(`const tour = startTourAdapter('${id}', () => perfApi());`);
      expect(source.match(/\btour\.stop\(\);/g), file).toHaveLength(1);
      expect(source, file).toContain("import { startTourAdapter } from '../core/tour-gate.js';");
    }
    const importers = listJs('src').filter((f) => /tour-gate\.js['"]/.test(text(f)));
    // LOT 88: src/earth/surface-default.js reads the two predicates only (the surface the tour opens with); it starts nothing.
    const predicateOnly = 'src/earth/surface-default.js';
    expect(importers.sort()).toEqual([...Object.keys(pages), predicateOnly].sort());
    expect(text(predicateOnly)).toContain("import { isTourHost, tourRequested } from '../core/tour-gate.js';");
    expect(text(predicateOnly)).not.toMatch(/startTourAdapter|import\(/);
  });

  it('check:imports declares the one dynamic import into dev/ and passes', () => {
    const r = spawnSync(process.execPath, ['tools/check-import-urls.mjs'], { cwd: ROOT, encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('dev-only imports=1 [src/core/tour-gate.js:');
    expect(r.stdout).toContain('-> dev/tour/tour-child.js (dynamic, declared)]');
  });
});

describe('LOT 58: the score and the storyboard draft', () => {
  it('the WAV is the owner file, byte for byte (file and PCM hashes), and binary for git', () => {
    const buf = fs.readFileSync(path.join(ROOT, 'dev/tour/audio/manifesto-score.wav'));
    expect(crypto.createHash('sha256').update(buf).digest('hex')).toBe('602a71ea7c4c99b203b35330d60d24c70ee3bafbac5d2483e59ece5fbb99a5a5');
    const chunks = {};
    for (let o = 12; o + 8 <= buf.length;) { const id = buf.toString('ascii', o, o + 4); const n = buf.readUInt32LE(o + 4); chunks[id] = { o: o + 8, n }; o += 8 + n + (n % 2); }
    expect(Object.keys(chunks)).toEqual(['fmt ', 'data', 'C2PA']);
    expect([buf.readUInt16LE(chunks['fmt '].o), buf.readUInt16LE(chunks['fmt '].o + 2), buf.readUInt32LE(chunks['fmt '].o + 4), buf.readUInt16LE(chunks['fmt '].o + 14)]).toEqual([1, 2, 48000, 16]);
    expect(chunks.data.n).toBe(10720000);
    expect(chunks.data.n / (2 * 48000 * 2)).toBeCloseTo(55.833, 3);
    expect(crypto.createHash('sha256').update(buf.subarray(chunks.data.o, chunks.data.o + chunks.data.n)).digest('hex')).toBe('5cb3d833c8cf60d4433c1a81a5376b6bba7ed2ff5f5ac628e34b8660605b5177');
    expect(text('.gitattributes')).toMatch(/^\*\.wav binary$/m);
    expect(text('dev/tour/README.md')).toContain('602a71ea7c4c99b203b35330d60d24c70ee3bafbac5d2483e59ece5fbb99a5a5');
    expect(text('dev/tour/README.md')).toContain('5cb3d833c8cf60d4433c1a81a5376b6bba7ed2ff5f5ac628e34b8660605b5177');
  });

  it('the storyboard (dev/tour/scenario.json since LOT 59): contiguous beats 0 -> 55.833 s, existing presets, sources of the observatory', () => {
    // LOT 59 (intentional): the draft became dev/tour/scenario.json (module / sources fields), checked by its validator
    // (tests/tour-lot59.test.js); the LOT 58 rules hold: contiguous 0 -> audio end, existing presets, registry sources.
    const s = JSON.parse(text('dev/tour/scenario.json'));
    expect(fs.existsSync(path.join(ROOT, 'dev/tour/scenario.draft.json'))).toBe(false);
    expect(s.beats[0].t0).toBe(0);
    expect(s.beats.at(-1).t1).toBe(s.audio.durationSec);
    s.beats.forEach((b, i) => { if (i) expect(b.t0).toBe(s.beats[i - 1].t1); expect(b.t1).toBeGreaterThan(b.t0); });
    for (const b of s.beats) {
      if (b.preset !== null) expect(tourPreset(b.module, b.preset), `${b.t0}`).not.toBe(null);
      const sources = platformRegistry.getObservatory(b.module)?.sources || [];
      for (const id of b.sources) if (b.module === 'moon' || id === 'everestRoutesOsm') expect(sourceProblem(id, b.module, []), id).toBe(null); else expect(sources, `${b.t0} ${id}`).toContain(id); // LOT 67 (intentional): dev sources
    }
  });
});
