// TOUR-FIX-01: the size of a recording - refused when wrong, waited for until it is steady, the pages inside the slots checked.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSizeLog, physicalSize, SIZE_LIMITS, sizeRefusal, sizeWarning, viewportProblems, waitForSize } from '../dev/tour/stage-size.js';

const FULL = { width: 1920, height: 1080 }; const SMALL = { width: 1832, height: 1030 };
/** A clock by hand: next() moves it 50 ms; at(t) says which size is found then. */
const run = (at, more = {}) => { let t = 0; return waitForSize({ expected: FULL, now: () => t, next: async () => { t += 50; }, read: () => at(t), ...more }); };

describe('TOUR-FIX-01: the size before a recording', () => {
  it('physical pixels: 1536x864 at 125 %, 1920x1080 at 125 % and a zoom of 80 %', () => {
    const el = (width, height) => ({ getBoundingClientRect: () => ({ width, height }) });
    expect(physicalSize(el(1536, 864), { devicePixelRatio: 1.25 })).toEqual(FULL); expect(physicalSize(el(1920, 1080), { devicePixelRatio: 1 })).toEqual(FULL);
  });
  it('the right size, steady for a second: goes on', async () => { expect(await run(() => ({ stage: FULL, capture: FULL }))).toMatchObject({ ok: true, waitedMs: SIZE_LIMITS.stableMs }); });
  it('a size that comes late and falters once: the second counts again from there', async () => {
    const r = await run((t) => ({ stage: t < 400 || (t >= 900 && t < 1000) ? SMALL : FULL, capture: FULL })); expect(r).toMatchObject({ ok: true, waitedMs: 2000 });
  });
  it('the stage right but the capture still small: waits for the capture too', async () => { expect(await run((t) => ({ stage: FULL, capture: t < 3000 ? SMALL : FULL }))).toMatchObject({ ok: true, waitedMs: 4000 }); });
  it('wrong for 10 s, or not known: refused, with what was found', async () => {
    expect(await run(() => ({ stage: SMALL, capture: SMALL }))).toEqual({ ok: false, found: { stage: SMALL, capture: SMALL }, waitedMs: SIZE_LIMITS.limitMs });
    expect((await run(() => ({ stage: FULL, capture: null }))).ok).toBe(false);
    expect((await run((t) => ({ stage: t % 900 < 100 ? SMALL : FULL }))).ok).toBe(false); // never steady for a second
  });
  it('the refusal says the size found and what to do', () => {
    const s = sizeRefusal({ found: { stage: SMALL, capture: SMALL }, expected: FULL }); expect(s).toContain('1832x1030'); expect(s).toContain('1920x1080'); expect(s).toMatch(/F11/); expect(s).toMatch(/80 % with Windows scaling at 125 %/);
    expect(sizeRefusal({ found: { stage: { width: 607, height: 1080 } }, expected: { width: 1080, height: 1920 } })).toMatch(/Portrait/);
  });
});

describe('TOUR-FIX-01: the pages inside the slots, and the size during the run', () => {
  it('a page that kept the old size is named', () => {
    expect(viewportProblems([{ module: 'moon', slot: FULL, page: { width: 1800, height: 1012 } }, { module: 'living-earth', slot: FULL, page: { ...FULL } }, { module: 'living-protein', slot: FULL, page: null }]))
      .toEqual(['moon: its page is 1800x1012, its place 1920x1080', 'living-protein: its page is unknown, its place 1920x1080']);
  });
  it('a change during the recording is kept with its second, once', () => {
    const l = createSizeLog(FULL); expect(l.look(0, FULL)).toBe(false); expect(l.report()).toEqual({ expected: '1920x1080', captured: 'unknown', stopped: false, kept: true, changes: [] });
    expect(l.look(12.345, SMALL)).toBe(true); expect(l.look(12.4, SMALL)).toBe(false); expect(l.look(20, FULL)).toBe(true); expect(l.report()).toEqual({ expected: '1920x1080', captured: 'unknown', stopped: false, kept: false, changes: [{ t: 12.35, size: '1832x1030' }, { t: 20, size: '1920x1080' }] });
  });
  it('a smaller picture at the end, or the sharing stopped: not kept, and said on the screen', () => {
    const l = createSizeLog(FULL); expect(l.report({ captured: FULL }).kept).toBe(true); expect(l.report({ captured: SMALL }).kept).toBe(false); expect(l.report({ captured: FULL, stopped: true }).kept).toBe(false);
    l.look(12.345, SMALL); const s = sizeWarning(l.report({ captured: SMALL })); expect(s).toMatch(/Do not use this clip/); expect(s).toContain('At 12.35 s: 1832x1030.'); expect(sizeWarning(l.report({ stopped: true }))).toMatch(/sharing of the tab was stopped/);
  });
});

describe('TOUR-FIX-01: the page', () => {
  const page = fs.readFileSync('dev/tour/tour.html', 'utf8'); const part = (from, to) => page.slice(page.indexOf(from), page.indexOf(to, page.indexOf(from)));
  const inOrder = (text, ...parts) => parts.reduce((at, p) => { const i = text.indexOf(p, at); expect(i, p).toBeGreaterThanOrEqual(at); return i; }, 0);
  it('Record shares, Start is a second click, then the size, then the run', () => { inOrder(part('async function record()', 'async function convert'), 'recordingRefusal(state.preflight)', 'await recorder.capture()', 'await startPressed()', 'recordingRefusal(state.preflight)', 'await sizeReady()', 'return await play()'); });
  it('the click on Start asks for full screen itself (a browser grants it only inside the click)', () => { inOrder(part('const onStart = () =>', 'startButton.addEventListener'), 'requestFullscreen'); });
  it('the pages in the slots are looked at after the preroll and before the recorder runs; Play asks for none of it', () => {
    inOrder(part('async function play()', 'const guard ='), 'await director.preroll()', 'if (recorder) await viewportsReady(slots)', 'director.start()', 'await recorder.start(');
  });
});
