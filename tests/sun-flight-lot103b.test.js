// LOT 103b: the watchdog of a stuck flight. No first frame within 1.5 s of the click, or no frame for more than 2 s with
// the tab visible -> the failure path (the golden transition). A hidden tab is not a failure: the reference moves to its
// return. And a skip takes the ENTERING text away at once (no fade over the page's drawing). No network, no WebGL.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FLIGHT_WATCHDOG, watchdogVerdict } from '../src/gateway/sun-flight-path.js';

const text = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const at = (now, more = {}) => watchdogVerdict({ now, since: 0, firstFrameAt: null, lastFrameAt: null, visible: true, ...more });

describe('LOT 103b: the watchdog verdict', () => {
  it('the limits asked for: 1.5 s for the first frame, 2 s between frames', () => {
    expect(FLIGHT_WATCHDOG.firstFrameMs).toBe(1500);
    expect(FLIGHT_WATCHDOG.stallMs).toBe(2000);
    expect(FLIGHT_WATCHDOG.checkMs).toBeLessThanOrEqual(250); // a stuck flight goes within 1.75 s / 2.25 s at most
  });

  it('the first frame missing: nothing up to 1.5 s from the click, then "first-frame"', () => {
    expect(at(0)).toBeNull();
    expect(at(1500)).toBeNull();
    expect(at(1501)).toBe('first-frame');
    expect(at(1600, { since: 200 })).toBeNull(); // the reference moved (the tab's return, the short version's start)
    // drawn, but later than the limit (a module that came too late): the same verdict
    expect(at(1700, { firstFrameAt: 1600, lastFrameAt: 1600 })).toBe('first-frame');
    expect(at(1700, { firstFrameAt: 1400, lastFrameAt: 1690 })).toBeNull();
  });

  it('the pause between frames: up to 2 s is all right, beyond it "stall"', () => {
    const drawn = { firstFrameAt: 300, lastFrameAt: 4000 };
    expect(at(6000, drawn)).toBeNull();
    expect(at(6001, drawn)).toBe('stall');
    expect(at(2400, { firstFrameAt: 300, lastFrameAt: null })).toBe('stall'); // only the first frame, then nothing
    expect(at(6001, { ...drawn, since: 5000 })).toBeNull(); // counted from the tab's return
    expect(at(7001, { ...drawn, since: 5000 })).toBe('stall');
  });

  it('a hidden tab is not a failure, nor a pause meant (step mode, the short version waiting for its disc)', () => {
    for (const more of [{ visible: false }, { paused: true }]) {
      expect(at(60_000, more)).toBeNull();
      expect(at(60_000, { firstFrameAt: 300, lastFrameAt: 400, ...more })).toBeNull();
    }
  });
});

describe('LOT 103b: the module and the portal', () => {
  const flight = text('src/gateway/sun-flight.js');
  const portal = text('src/gateway/portal-transition.js');

  it('the watchdog: an owned interval, the visible state, the reference moved on return; the failure path', () => {
    expect(flight).toMatch(/visible: document\.visibilityState === 'visible', paused: waiting \}\);\n\s+if \(verdict\) fail\(`watchdog-\$\{verdict\}`\);/);
    expect(flight).toMatch(/document\.addEventListener\('visibilitychange', \(\) => \{ if \(document\.visibilityState === 'visible'\) watchSince = performance\.now\(\); \}, \{ signal \}\);/);
    expect(flight).toMatch(/watchdog = window\.setInterval\(watch, FLIGHT_WATCHDOG\.checkMs\);\n\s+signal\.addEventListener\('abort', \(\) => window\.clearInterval\(watchdog\), \{ once: true \}\);/);
    expect(flight).toMatch(/finished = true;\n\s+window\.clearInterval\(watchdog\);/);
    expect(flight).toMatch(/if \(!stepMs\) \{\n\s+watchdog = /);
    // a frame is a drawn one (after renderer.render), the first counted from the click given by the portal
    expect(flight).toMatch(/renderer\.render\(scene, camera\);\n\s+lastFrameAt = performance\.now\(\);/);
    expect(flight).toMatch(/let watchSince = Number\.isFinite\(clickedAt\) \? clickedAt : startedAt;/);
    expect(flight).toMatch(/waiting = false;\n\s+watchSince = performance\.now\(\);/);
    expect(portal).toMatch(/const startedAt = performance\.now\(\);[^]*?createSunFlight\(\{\n\s+host, startedAt,/);
  });

  it('a skip: the text and the bar go at once (a class with no transition), removed with the flight', () => {
    expect(flight).toMatch(/if \(!reduced\) textGoes\(\);\n\s+onSkip\(\);/);
    expect(portal).toMatch(/onSkip: \(\) => \{ if \(flight === created && body\(\)\.contains\('is-exiting'\)\) body\(\)\.add\('portal-mark-off', 'portal-flight-clear', 'portal-flight-skip'\); \}/);
    expect(portal).toMatch(/body\(\)\.remove\('portal-flight-clear', 'portal-flight-skip'\);/);
    const css = text('styles/main.css');
    expect(css).toMatch(/body\.portal-flight-clear\.portal-flight-skip #loadingScreen \.loading-mark,body\.portal-flight-clear\.portal-flight-skip #loadingScreen \.loading-bar\{opacity:0;transition:none;\}/);
    // after the solar rule of the same weight (body + 2 classes, id, class): the later one wins
    expect(css.indexOf('portal-flight-skip #loadingScreen .loading-mark')).toBeGreaterThan(css.indexOf('body.portal-tone-solar.portal-mark-off #loadingScreen .loading-mark'));
  });
});
