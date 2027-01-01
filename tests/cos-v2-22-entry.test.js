// COS-V2-22: the entrance from the first page into Living Cosmos, and the four small corrections.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { ENTRY, SESSION_KEY, WAIT, createEntryClock, entryMode, filmedAt, gateAt, lightShare, pageAt, shortPlayed, shortTime, stepBack, waitWords } from '../src/cosmos-v2/entry/entry-path.js';
import { placeButton } from '../src/cosmos-v2/entry/place-button.js';
import { INSERTIONS, OUT, entryPage } from '../tools/cosmos-v2/build-entry-page.mjs';
import { FILES_FORMAT, createDataFiles } from '../src/cosmos-v2/app/data-files.js';
import { NARROW_LABELS_PC, crosses } from '../src/cosmos-v2/app/rings.js';
import { createLightTime } from '../src/cosmos-v2/app/light-time.js';
import { DEPLOY_ROOTS, isExcluded } from '../tools/build-deploy.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url))); const text = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8'); const range = (a, b, d) => Array.from({ length: Math.round((b - a) / d) + 1 }, (_, i) => a + i * d);

describe('COS-V2-22 the phases are functions of time', () => {
  it('the gates only get smaller, the texts are gone at 0.3 s (COS-V2-23), Protein at 1.25 s, the Earth last', () => {
    const s = range(0, ENTRY.away, 0.01).map((t) => stepBack(t).scale); expect(s[0]).toBe(1); for (let i = 1; i < s.length; i += 1) expect(s[i]).toBeLessThanOrEqual(s[i - 1]); expect(s.at(-1)).toBeLessThan(0.015);
    expect(stepBack(0)).toMatchObject({ protein: 1, earth: 1, page: 0 }); expect(stepBack(0).veil).toBeCloseTo(0, 9); expect(stepBack(0.3).veil).toBeCloseTo(1, 9); expect(stepBack(1.25).protein).toBe(0); expect(stepBack(1.9).earth).toBe(1); expect(stepBack(2.45)).toMatchObject({ earth: 0, page: 1 });
  });
  it('the Earth ends in the very middle; both gates start where they stand', () => { const p = { x: -300, y: -40 }; expect(gateAt(p, 0, true)).toEqual({ ...p, scale: 1 }); const e = gateAt(p, 2, true); expect(Math.hypot(e.x, e.y)).toBeLessThan(0.01); });
  it('the Sun from 2 s, the light from 3.05 to 7.55 s without stops, the sky after it, the commands last', () => {
    const scene = createLightTime({ maxPc: 100, stops: [] }); expect(scene.ms / 1000 + ENTRY.sun).toBeCloseTo(ENTRY.end, 6); expect(lightShare(1)).toBe(0); expect(lightShare(9.6)).toBe(1); const l = range(2, 9.6, 0.05).map(lightShare); for (let i = 1; i < l.length; i += 1) expect(l[i]).toBeGreaterThanOrEqual(l[i - 1]);
    expect(pageAt(1.9).sun).toBe(0); expect(pageAt(2.55).sun).toBe(1); expect(pageAt(2.8).here).toBe(1); expect(pageAt(3.5).here).toBe(0); expect(pageAt(9).controls).toBe(0); expect(pageAt(9.6).controls).toBe(1);
  });
  it('the same second gives the same picture, whatever was drawn before', () => { const a = [stepBack(1.3), pageAt(5.6)]; stepBack(0.2); pageAt(9); expect([stepBack(1.3), pageAt(5.6)]).toEqual(a); });
  it('the short one runs the same path in 2 s', () => { expect(shortTime(0)).toBe(0); expect(shortTime(2)).toBe(ENTRY.end); for (const t of [0.3, 0.7, 1, 1.9]) expect(shortPlayed(shortTime(t))).toBeCloseTo(t, 9); });
});

describe('COS-V2-22 the waiting', () => {
  const run = (c, s, d = 1 / 60) => { for (let i = 0; i < Math.round(s / d); i += 1) c.step(d); };
  it('stands still at the Sun until everything is there, then goes on from there', () => { const c = createEntryClock(); run(c, 5); expect(c.t).toBe(ENTRY.grow); expect(c.waiting).toBe(true); expect(c.waited).toBeCloseTo(3.95, 1); c.allow(); c.step(1 / 60); expect(c.t).toBeCloseTo(ENTRY.grow + 1 / 60, 9); expect(c.waiting).toBe(false); run(c, 7); expect(c.done).toBe(true); expect(c.t).toBe(ENTRY.end); });
  it('does not wait when the data came in time', () => { const c = createEntryClock(); c.allow(); run(c, 7.7); expect(c.waited).toBe(0); expect(c.done).toBe(true); });
  it('a late frame or a hidden tab never makes it jump', () => { const c = createEntryClock(); c.allow(); const t = c.t; c.step(60); expect(c.t - t).toBeCloseTo(WAIT.stepS, 9); c.step(-5); expect(c.t - t).toBeCloseTo(WAIT.stepS, 9); });
  it('the short one waits at the same place', () => { const c = createEntryClock({ short: true }); run(c, 3); expect(c.t).toBeCloseTo(ENTRY.grow, 9); c.allow(); run(c, 1.4); expect(c.done).toBe(true); });
  it('a sign at once, words and the way straight in after 10 s', () => { expect(waitWords(0.1, 0, 9e6)).toEqual({ sign: false, share: 0, text: null }); expect(waitWords(3, 4.5e6, 9e6)).toEqual({ sign: true, share: 0.5, text: null }); expect(waitWords(10, 4.5e6, 9e6).text).toMatch(/4\.5 of 9\.0 MB/); expect(waitWords(11, 0, 0).share).toBeNull(); });
});

describe('COS-V2-22 the session, reduced motion, the film', () => {
  const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
  it('whole once per session, then short, under a key of its own', () => { const s = store(); expect(entryMode({ storage: () => s })).toBe('full'); expect(s.getItem(SESSION_KEY)).toBe('1'); expect(entryMode({ storage: () => s })).toBe('short'); expect(text('src/gateway/sun-flight.js')).not.toContain(SESSION_KEY); });
  it('a storage that refuses: the whole one, every time', () => { const storage = () => { throw new Error('no'); }; expect(entryMode({ storage })).toBe('full'); expect(entryMode({ storage })).toBe('full'); });
  it('reduced motion: only light, and it does not use up the whole one', () => { const s = store(); expect(entryMode({ storage: () => s, reduced: true })).toBe('light'); expect(entryMode({ storage: () => s })).toBe('full'); });
  it('?entry=1&t=: any second, kept within the entrance; without t nothing is filmed', () => { const at = (q) => filmedAt(new URLSearchParams(q)); expect(at('entry=1&t=5.6')).toBe(5.6); expect(at('entry=1&t=99')).toBe(9.6); expect(at('entry=1&t=-1')).toBe(0); expect(at('entry=1')).toBeNull(); expect(at('t=3')).toBeNull(); expect(at('entry=1&t=x')).toBeNull(); });
});

describe('COS-V2-22 Skip, the return, what fails', () => {
  const page = text('src/cosmos-v2/entry/page-entry.js'); const host = text('src/cosmos-v2/entry/step-back.js'); const html = text('living-cosmos-v2.html'); const main = text('src/cosmos-v2/app/main.js');
  it('every way out goes through the one end', () => { expect(page.match(/scene\.end\(/g)).toHaveLength(1); for (const r of ['played', 'light', 'failed', 'no frames']) expect(page).toContain(`finish('${r}')`); expect(page).toMatch(/skip\('button'\)/); expect(page).toMatch(/skip\('Esc'\)/); expect(page).toMatch(/skip\('host'\)/); });
  it('COS-V2-25: “Skip” goes before the commands come, in the whole entrance and in the short one, and they wait for it', () => {
    expect(ENTRY.skipOut).toBeLessThan(ENTRY.controls[0]); expect(pageAt(ENTRY.skipOut).controls).toBe(0); expect(shortPlayed(ENTRY.skipOut)).toBeLessThan(shortPlayed(ENTRY.controls[0]));
    expect(page).toMatch(/free \? p\.controls\.toFixed\(3\) : '0'/); expect(page).toMatch(/skipGoes\(\(\) => \{ body\.classList\.remove\('cv2-entering'\)/); expect(host).toMatch(/step === 'controls'\) skipGoes\(\)/); expect(host).toMatch(/skipper\.style\.visibility = 'hidden'/);
  });
  it('messages are heard only from this site and from the other half', () => { for (const f of [page, host, text('src/cosmos-v2/entry/return.js')]) { expect(f).toMatch(/e\.origin !== location\.origin/); expect(f).toMatch(/e\.source !== /); expect(f).not.toMatch(/postMessage\([^;]*'\*'\)/); } });
  it('the return frees the graphics card before it says so', async () => {
    const heard = []; const on = {}; const el = () => ({ setAttribute() {}, addEventListener() {}, prepend() {}, append() {} }); const parent = { postMessage: (m) => heard.push(m.step) };
    vi.stubGlobal('parent', parent); vi.stubGlobal('location', { origin: 'http://x' }); vi.stubGlobal('document', { createElement: el, querySelector: el, head: el() }); vi.stubGlobal('addEventListener', (k, f) => { on[k] = f; });
    const { addReturn } = await import('../src/cosmos-v2/entry/return.js'); addReturn({ release: async () => { heard.push('released'); } }); const say = (o) => on.message({ origin: 'http://x', source: parent, data: { type: 'living-cosmos', step: 'leave' }, ...o });
    await say({ origin: 'http://y' }); await say({ source: {} }); expect(heard).toEqual(['open']); await say({}); expect(heard).toEqual(['open', 'released', 'left']);
    heard.length = 0; addReturn({ release: async () => { throw new Error('lost'); } }); await say({}).catch(() => {}); expect(heard).toContain('left'); vi.unstubAllGlobals();
  });
  it('without ?entry the page asks for nothing of the entrance; its black never lasts', () => { expect(html).not.toMatch(/modulepreload" href="[^"]*\/entry\//); expect(html).toMatch(/if \(document\.documentElement\.className === 'cv2-entry'\)/); expect(html).toMatch(/classList\.remove\('cv2-entry'\); \}, 8000\)/); expect(main).not.toMatch(/^import .*entry\//m); });
  it('files asked for ahead are read once, and again after a failure', async () => {
    const asked = []; let bad = true; const read = async (url) => { const f = url.pathname.split('/').pop(); if (f === 'files.json') return { format: FILES_FORMAT, build: '1', files: { a: { file: 'a1', bytes: 4 }, b: { file: 'b1', bytes: 4 } } }; asked.push(f); if (f === 'b1' && bad) throw new Error('cut'); return new ArrayBuffer(4); };
    const files = createDataFiles({ base: new URL('http://x/d/'), read }); files.ahead(['a', 'b']); files.ahead(['a']); await new Promise((r) => { setTimeout(r, 20); }); expect(asked).toEqual(['a1', 'b1']); expect((await files.whole('a')).byteLength).toBe(4); expect(asked).toEqual(['a1', 'b1']); bad = false; expect((await files.whole('b')).byteLength).toBe(4); expect(asked).toEqual(['a1', 'b1', 'b1']);
  });
});

describe('COS-V2-22 the button on the first page', () => {
  const size = { w: 184, h: 47 }; const gates = [{ left: 262, right: 402, top: 120, bottom: 260 }, { left: 442, right: 582, top: 120, bottom: 260 }]; const labels = [{ left: 168, right: 465, top: 292, bottom: 360 }, { left: 413, right: 642, top: 292, bottom: 360 }];
  it('under the labels where there is room', () => { const p = placeButton({ width: 1920, height: 1080, size, labels: [{ left: 458, right: 878, top: 783, bottom: 872 }], gates, hint: { top: 1000, bottom: 1015 }, foot: 1040 }); expect(p).toMatchObject({ x: 960, tight: false, side: false }); expect(p.y - size.h / 2).toBeGreaterThan(872); expect(p.y + size.h / 2).toBeLessThan(1000); });
  it('beside the gates on a low screen, also when the hint is under its edge', () => { for (const hint of [null, { top: 470, bottom: 485 }]) { const p = placeButton({ width: 844, height: 390, size, labels, gates, hint, foot: 340 }); expect(p.side).toBe(true); expect(p.x - size.w / 2).toBeGreaterThan(582); expect(p.x + size.w / 2).toBeLessThanOrEqual(844); expect(p.y + size.h / 2).toBeLessThan(390); } });
});

describe('COS-V2-22 the probe page', () => {
  const index = text('index.html');
  it('index.html has the three insertions once each, and nothing else of Living Cosmos (COS-V2-24); made again it stays the same', () => { expect(entryPage(index)).toBe(index); let back = index; for (const { line } of INSERTIONS) { expect(back.split(line)).toHaveLength(2); back = back.replace(new RegExp(`${line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\r?\\n`), ''); } expect(back).not.toMatch(/cosmos-v2|cosmosEnter/); expect(entryPage(back).replace(/\r\n/g, '\n')).toBe(index.replace(/\r\n/g, '\n')); });
  it('says so when a place is missing', () => { expect(() => entryPage('<html></html>')).toThrow(/not once/); });
  it('is ignored by git and is not deployed; the entrance is (COS-V2-24)', () => { expect(text('.gitignore')).toContain(`/${OUT}`); expect(DEPLOY_ROOTS).not.toContain(OUT); expect(isExcluded('src/cosmos-v2/entry/portal-entry.js')).toBe(false); });
  it('its script, loaded with the page, brings nothing of the Cosmos page', () => { const s = text('src/cosmos-v2/entry/portal-entry.js'); expect([...s.matchAll(/^import .*?from '([^']+)'/gm)].map((m) => m[1])).toEqual(['./place-button.js']); });
});

describe('COS-V2-22 the four corrections', () => {
  const html = text('living-cosmos-v2.html'); const main = text('src/cosmos-v2/app/main.js');
  it('the frame of the focus waits for a key, and is still there for the keyboard', () => { expect(html).toMatch(/\.cv2-keys :focus-visible/); expect(main).toMatch(/\['keydown', true\], \['pointerdown', false\]/); });
  it('a small screen names 10 and 100 pc', () => { expect(NARROW_LABELS_PC).toEqual([10, 100]); });
  it('a label does not cross a ring', () => {
    expect(crosses([{ x: 0, y: 5 }, { x: 100, y: 5 }], { x: 40, y: 0, w: 10, h: 10 })).toBe(true); expect(crosses([{ x: 0, y: 50 }, { x: 100, y: 50 }], { x: 40, y: 0, w: 10, h: 10 })).toBe(false); expect(crosses([{ x: 0, y: 5 }, null, { x: 100, y: 5 }], { x: 40, y: 0, w: 10, h: 10 })).toBe(false);
  });
  it('the doubt about a distance is said at one place, never at none', () => { const s = text('src/cosmos-v2/app/star-panel.js'); expect(s).toMatch(/up\.hidden = seen; down\.hidden = !seen;/); expect(html).toMatch(/\.cv2-unsure\[hidden\], \.cv2-band-text p\[hidden\] \{ display: none; \}/); });
  it('the picture of the card is small', () => { const dir = path.join(ROOT, 'src/cosmos-v2/images'); expect(fs.statSync(path.join(dir, 'journey-depth.webp')).size).toBeLessThan(30000); expect(fs.readdirSync(dir).reduce((s, f) => s + fs.statSync(path.join(dir, f)).size, 0)).toBeLessThan(120000); });
});
