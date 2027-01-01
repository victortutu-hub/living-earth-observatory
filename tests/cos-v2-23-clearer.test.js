// COS-V2-23: a menu anyone understands, the first hint, the star that is meant, the entrance on a phone, the measures for the test on a phone.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LY_PER_PC, lyOf, lyWords, ringLabel } from '../src/cosmos-v2/app/rings.js';
import { DESKTOP_ONLY, tierButtons } from '../src/cosmos-v2/app/tier-strip.js';
import { HINT_KEY, SEEN_KEY, farWords, firstVisit, hintWords, sphereWords } from '../src/cosmos-v2/app/menus.js';
import { HINTS } from '../src/cosmos-v2/app/search.js';
import { AIM, createAim, starMeant } from '../src/cosmos-v2/engine/aim.js';
import { bytesOf, cardWords, createFrameLog } from '../src/cosmos-v2/app/diag.js';
import { ENTRY, stepBack } from '../src/cosmos-v2/entry/entry-path.js';
import { APART, placeButton } from '../src/cosmos-v2/entry/place-button.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url)); const text = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const html = text('living-cosmos-v2.html'); const main = text('src/cosmos-v2/app/main.js');
const files = (d) => fs.readdirSync(path.join(ROOT, d)).filter((f) => f.endsWith('.js')).map((f) => `${d}/${f}`);

describe('COS-V2-23 the distances in light-years', () => {
  it('computed from the parsecs, the parsecs small beside them', () => {
    for (const pc of [100, 200, 300]) expect(lyOf(pc)).toBe(Math.round(pc * LY_PER_PC)); expect([100, 200, 300].map(lyOf)).toEqual([326, 652, 978]);
    expect(tierButtons([true, false, false]).map((b) => [b.label, b.small])).toEqual([['326 light-years', '100 pc'], ['652 light-years', '200 pc'], ['978 light-years', '300 pc · the edge of our data']]); expect(DESKTOP_ONLY[2]).toMatch(/978 light-years \(300 pc\)/);
    expect(lyWords(8.0361)).toBe('26.2 light-years'); expect(lyWords(8.0361, { short: true })).toBe('26 ly'); expect(lyWords(606)).toBe('1,977 light-years'); expect(ringLabel(25, new Date(Date.UTC(2027, 0, 1))).far).toBe('82 light-years');
  });
  it('none of them is written by hand in the code of the page', () => { for (const f of [...files('src/cosmos-v2/app'), ...files('src/cosmos-v2/engine')]) { const code = text(f).split(/\r?\n/).filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).map((l) => l.replace(/\/\/ .*$|\/\*.*?\*\//g, '')).join('\n'); expect(code.match(/\b(326|652|978)\b (ly|light)/), f).toBeNull(); } });
});

describe('COS-V2-23 the menus', () => {
  const visible = html.slice(html.indexOf('<body')).replace(/<script[\s\S]*?<\/script>|<!--[\s\S]*?-->/g, '');
  it('the three below, with their whole names; help and display apart', () => { expect(visible).toMatch(/aria-label="Watch, explore, how far"/); for (const s of ['Watch', 'Explore', 'How far']) expect(visible).toContain(s); expect(visible).toMatch(/id="cv2HelpButton"[^>]*aria-label="Help"/); expect(visible).toMatch(/id="cv2DisplayButton"[^>]*aria-label="Display"/); });
  it('each row of Explore says what it is', () => { for (const s of ['The sky you know, star by star', 'See it from outside', 'Every star here, as one sphere']) expect(visible).toContain(s); expect(main).toMatch(/Fly around Orion and \$\{/); expect(main).toMatch(/stars with known planets/); });
  it('the old names are nowhere a visitor can read or hear them', () => {
    expect(visible).not.toMatch(/Journeys|whole sphere|>\s*(View|Depth)\b|aria-label="(View|Depth|Journeys)/);
    for (const f of [...files('src/cosmos-v2/app'), ...files('src/cosmos-v2/entry')]) { const code = text(f).split(/\r?\n/).filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).map((l) => l.replace(/\/\/ .*$|\/\*.*?\*\//g, '')).join('\n'); expect(code.match(/['"`>](Journeys|Depth|View|The whole sphere)['"`<:]/), f).toBeNull(); expect(code.match(/menu (View|Journeys|Depth)\b|(the|See the) whole sphere/), f).toBeNull(); }
  });
  it('"Every star here, as one sphere" only while that is so', () => { for (const on of [[true, false, false], [true, true, false], [true, true, true]]) expect(sphereWords(on)).toBe('Every star here, as one sphere'); for (const on of [[false, true, false], [true, false, true]]) expect(sphereWords(on)).toBe('Every star of the depths that are on, seen from outside'); expect(sphereWords([false, false, false])).toMatch(/^No depth is on/); });
  it('the words of the button follow the depths', () => { expect(farWords([true, true, false])).toBe('652 light-years'); expect(farWords([true, true, false], { short: true })).toBe('652 ly'); });
  it('the search: shorter words, each whole, for less room', () => { expect(HINTS[0]).toBe('Find a star: Sirius, Vega…'); expect(html).toContain(HINTS[0]); for (let i = 1; i < HINTS.length; i += 1) { expect(HINTS[i].length).toBeLessThan(HINTS[i - 1].length); expect(HINTS[i - 1].startsWith(HINTS[i])).toBe(true); } });
});

describe('COS-V2-23 the first hint', () => {
  it('its words, for a mouse and for a finger; what was done is not asked again', () => { expect(hintWords().join(' ')).toBe('Drag to look around. Click a star to see what we know about it.'); expect(hintWords({ touch: true }).join(' ')).toBe('Drag to look around. Tap a star to see what we know about it.'); expect(hintWords({ touch: true, turned: true })).toEqual(['Tap a star to see what we know about it.']); });
  it('the two things are remembered apart', () => { const kept = new Map(); const store = () => ({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, v); } }); const hint = firstVisit(store, HINT_KEY); const signs = firstVisit(store, SEEN_KEY); hint.seen(); expect(hint.due()).toBe(false); expect(signs.due()).toBe(true); expect([...kept.keys()]).toEqual(['living-cosmos:hint-done']); });
  it('sharp and soft are said at the first star, not at the start, and never on a link to be filmed', () => { expect(main).toMatch(/function showSigns\(\) \{ const due = !filmLink && signs\.due\(\);/); expect(main).toMatch(/panel\.open\(\); showSigns\(\);/); });
  it('a press that began on the sky does not close the panel it opened', () => { expect(text('src/cosmos-v2/app/star-panel.js')).toMatch(/pressedOutside = e\.target === box/); expect(text('src/cosmos-v2/app/star-panel.js')).toMatch(/e\.target === box && began/); });
});

describe('COS-V2-23 the star that is meant', () => {
  const star = (k, x, y, mag, ring = false) => ({ k, x, y, mag, ring });
  it('a finger covers a circle of 44 px, a mouse less', () => { expect(AIM.finger.reach * 2).toBeGreaterThanOrEqual(44); const l = [star(1, 20, 0, 2)]; expect(starMeant(l, 0, 0, { rule: AIM.finger })).toBe(l[0]); expect(starMeant(l, 0, 0, { rule: AIM.mouse })).toBeNull(); });
  it('the near one before a brighter one farther away; the bright one before a faint one as near; the named one where they are alike', () => { const a = star(1, 1, 0, 3); const b = star(2, 11, 0, 1); expect(starMeant([a, b], 0, 0)).toBe(a); const c = star(3, 4, 0, 6); const d = star(4, 5, 0, 1); expect(starMeant([c, d], 0, 0)).toBe(d); const e = star(5, 2, 0, 5); const f = star(6, 5, 0, 5); expect(starMeant([e, f], 0, 0)).toBe(e); expect(starMeant([e, f], 0, 0, { named: (k) => k === 6 })).toBe(f); });
  it('too faint to be seen: not meant; a ring under the press is', () => { expect(starMeant([star(1, 0, 0, 30)], 0, 0)).toBeNull(); const r = star(1, 1, 0, 30, true); expect(starMeant([r, star(2, 6, 0, 2)], 0, 0)).toBe(r); expect(starMeant([r, star(2, 0, 0, 2)], 0, 0).k).toBe(2); });
  it('the list is made a little at a time, and again when the picture changes', () => {
    const n = 5000; const stars = { position: new Float32Array(n * 3), absMag: new Float32Array(n), flags: new Uint8Array(n), colorIndex: new Float32Array(n), e50: new Float32Array(n), teff: new Float32Array(n) }; let asked = 0; let now = 0;
    const aim = createAim({ stars, frame: () => { asked += 1; return { ranges: [{ first: 0, count: 0 }, { first: 0, count: 0 }], vp: new Float32Array(16), width: 100, height: 100, eye: [0, 0, 0] }; }, clock: () => { now += 1; return now; } });
    expect(aim.ready).toBe(false); expect(aim.step(3)).toBe(true); expect(aim.ready).toBe(true); expect(aim.at(0, 0)).toBeNull(); expect(asked).toBe(1); aim.stale(); expect(aim.ready).toBe(false); aim.at(0, 0); expect(asked).toBe(2);
  });
});

describe('COS-V2-23 the entrance', () => {
  it('the lines, the light behind and the names are gone before the gates are seen to get smaller', () => { expect(ENTRY.textsOut).toBeLessThanOrEqual(0.3); expect(stepBack(ENTRY.textsOut).veil).toBe(1); expect(stepBack(ENTRY.textsOut).scale).toBeGreaterThan(0.98); expect(stepBack(ENTRY.goes).scale).toBe(1); });
  it('the gates leave nothing of their own behind them', () => { const s = text('src/cosmos-v2/entry/step-back.js'); expect(s).not.toMatch(/entry-patch/); });
  it('its length and its phases are those of before', () => { expect(ENTRY).toMatchObject({ end: 9.6, away: 2.45, sun: 2, grow: 3.05, grown: 7.55 }); });
  it('on a phone the button has a place of its own, 16 px from everything', () => {
    for (const [width, height, d, earth, protein] of [[390, 844, 180, { left: 132, right: 258, top: 388, bottom: 423 }, { left: 122, right: 268, top: 700, bottom: 735 }], [360, 640, 150, { left: 117, right: 243, top: 296, bottom: 331 }, { left: 107, right: 253, top: 533, bottom: 568 }]]) { // the names as they stand on the page (run-entry.mjs --part button)
      const x = width / 2; const labels = [earth, protein]; const gates = labels.map((l) => ({ left: x - d / 2, right: x + d / 2, top: l.top - 12 - d, bottom: l.top - 12 })); const rounds = [{ left: width - 56, right: width - 12, top: 12, bottom: 56 }]; const beside = { w: 85, h: 68 };
      const p = placeButton({ width, height, size: { w: 184, h: 47 }, labels, gates, hint: null, foot: height - 60, rounds, beside }); const s = p.beside ? beside : { w: 184, h: 47 }; const r = { left: p.x - s.w / 2, right: p.x + s.w / 2, top: p.y - s.h / 2, bottom: p.y + s.h / 2 }; const gap = (b) => Math.hypot(Math.max(0, r.left - b.right, b.left - r.right), Math.max(0, r.top - b.bottom, b.top - r.bottom));
      for (const b of [...labels, ...rounds]) expect(gap(b)).toBeGreaterThanOrEqual(APART - 0.01); expect(r.left).toBeGreaterThanOrEqual(0); expect(r.right).toBeLessThanOrEqual(width); expect(height - 60 - r.bottom).toBeGreaterThanOrEqual(APART);
    }
  });
});

describe('COS-V2-23 ?diag=1', () => {
  it('asked for only with the parameter, and not in the list of the start', () => { expect(main).toMatch(/if \(q\.get\('diag'\) === '1'\) import\('\.\/diag\.js'\)/); expect(main).not.toMatch(/^import .*diag/m); expect(html).not.toMatch(/modulepreload[^>]*diag/); });
  it('sends nothing and keeps nothing', () => { expect(text('src/cosmos-v2/app/diag.js')).not.toMatch(/fetch\(|sendBeacon|XMLHttpRequest|WebSocket|EventSource|postMessage|localStorage|sessionStorage|indexedDB|cookie|new Image|\.src\s*=/); });
  it('frames a second, the longest of the last ten seconds and since the start; a hidden page is not a long frame', () => { const l = createFrameLog(); let t = 0; for (let i = 0; i < 60; i += 1) { l.add(t); t += 1000 / 60; } expect(l.read(t).fps).toBeCloseTo(60, 0); l.add(t + 200); t += 200; expect(l.read(t).recent).toBeGreaterThan(200); for (let i = 0; i < 700; i += 1) { t += 1000 / 60; l.add(t); } expect(l.read(t).recent).toBeLessThan(20); expect(l.read(t).longest).toBeGreaterThan(200); l.clear(); l.add(t); l.pause(); l.add(t + 60_000); expect(l.read(t + 60_000).longest).toBe(0); });
  it('the card and the bytes, as the browser gives them', () => { expect(cardWords({ vendor: 'arm', architecture: 'valhall', description: '' })).toBe('valhall · arm'); expect(cardWords(null)).toMatch(/does not say/); expect(bytesOf([{ transferSize: 300, encodedBodySize: 100 }, { transferSize: 0, encodedBodySize: 50 }])).toEqual({ came: 300, stored: 50 }); });
});
