// LOT 65: observatory iframes on the other dev origin; the message checks stay strict.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { devPeerOrigin, ISOLATION, isolationFor, tourParentOrigin } from '../dev/tour/tour-origins.js';
import { acceptTourMessage, TOUR_DIRECTION, tourMessage } from '../dev/tour/tour-messages.js';
import { mountTourChild } from '../dev/tour/tour-child.js';
import { createTourClient } from '../dev/tour/tour-client.js';

const A = 'http://localhost:8796';
const B = 'http://127.0.0.1:8796';

describe('LOT 65: the dev origin pair', () => {
  it('only localhost and 127.0.0.1, http, the same explicit port', () => {
    expect(devPeerOrigin(A)).toBe(B);
    expect(devPeerOrigin(B)).toBe(A);
    for (const o of ['https://localhost:8796', 'http://localhost', 'http://127.0.0.2:8796', 'http://10.0.0.5:8796', 'http://localhost.evil.com:8796', 'https://luminomorphism.ro', 'null', '', undefined, `${A}/`]) expect(devPeerOrigin(o)).toBe(null);
  });

  it('the child takes the parent origin the browser reports, or refuses', () => {
    const win = (own, parent) => ({ location: { origin: own, ancestorOrigins: parent === undefined ? undefined : [parent] } });
    expect(tourParentOrigin(win(B, A))).toBe(A);
    expect(tourParentOrigin(win(A, A))).toBe(A);
    expect(tourParentOrigin(win(A))).toBe(A);
    for (const p of ['http://localhost:9000', 'https://localhost:8796', 'http://127.0.0.3:8796', 'https://example.com', 'null']) expect(tourParentOrigin(win(B, p))).toBe(null);
    expect(tourParentOrigin(win('https://luminomorphism.ro', A))).toBe(null);
  });

  it('a child with a refused parent listens to nothing', () => {
    const added = [];
    mountTourChild({ id: 'living-earth', api: {}, loadAdapter: () => { throw new Error('not loaded'); },
      win: { parent: {}, location: { origin: B, ancestorOrigins: ['https://example.com'] }, addEventListener: (t) => added.push(t) } });
    expect(added).toEqual([]);
  });

  it('a client of a peer frame accepts that one origin only, and sends to it only', async () => {
    let on; const sent = [];
    const contentWindow = { postMessage: (m, o) => sent.push([m, o]) };
    const win = { location: { origin: A }, addEventListener: (t, f) => { on = f; }, removeEventListener() {}, setTimeout, clearTimeout };
    const client = createTourClient({ frame: { contentWindow }, observatory: 'living-himalaya', origin: B, win });
    let done = false;
    const p = client.pause().then(() => { done = true; });
    const [m, target] = sent[0];
    expect(target).toBe(B);
    const data = { type: 'lumi:tour/ack', v: 1, id: m.id, observatory: 'living-himalaya', ok: true };
    on({ origin: A, source: contentWindow, data });
    on({ origin: B, source: {}, data });
    on({ origin: 'https://example.com', source: contentWindow, data });
    await Promise.resolve(); await Promise.resolve();
    expect(done).toBe(false);
    on({ origin: B, source: contentWindow, data });
    await p;
    client.dispose();
  });

  it('alternate by default on the pair, off elsewhere; ?isolate=off for comparisons; an unknown or impossible one is refused', () => {
    for (const o of [A, B]) expect(isolationFor(null, o)).toBe('alternate');
    expect(isolationFor('off', A)).toBe('off');
    expect(isolationFor(null, 'http://192.168.1.5:8796')).toBe('off');
    expect(() => isolationFor('modules', 'http://192.168.1.5:8796')).toThrow('isolation needs');
    for (const m of ['none', 'x', 'toString']) expect(() => isolationFor(m, A)).toThrow('unknown isolation');
    const html = fs.readFileSync(new URL('../dev/tour/tour.html', import.meta.url), 'utf8');
    expect(html.split('createSlotFactory({ stage, isolate,')).toHaveLength(3);
  });

  it('the scenario prepares Living Himalaya ahead (LOT 65: 13 s; LOT 73: before the music)', () => {
    const s = JSON.parse(fs.readFileSync(new URL('../dev/tour/scenario.json', import.meta.url), 'utf8'));
    expect(s.beats.find((b) => b.module === 'living-himalaya').preroll).toBe(true);
  });

  it('a message from any other origin is refused, in both directions', () => {
    const source = {};
    for (const [direction, data] of [[TOUR_DIRECTION.COMMAND, tourMessage('command', 'pause', { id: 'a', observatory: 'living-earth' })], [TOUR_DIRECTION.REPLY, tourMessage('reply', 'ack', { id: 'a', observatory: 'living-earth', ok: true })]]) {
      expect(acceptTourMessage({ origin: B, source, data }, { origin: B, source, direction })).not.toBe(null);
      for (const o of [A, 'http://127.0.0.1:8797', 'http://127.0.0.2:8796', 'https://127.0.0.1:8796', 'https://luminomorphism.ro', 'null', '*']) expect(acceptTourMessage({ origin: o, source, data }, { origin: B, source, direction })).toBe(null);
    }
  });

  it('isolation sets: alternate never puts two consecutive modules on one origin', () => {
    expect(ISOLATION.off).toEqual([]);
    const side = (m) => ISOLATION.alternate.includes(m);
    expect(side('living-earth')).not.toBe(side('living-himalaya'));
    expect(side('living-himalaya')).not.toBe(side('living-protein'));
  });
});
