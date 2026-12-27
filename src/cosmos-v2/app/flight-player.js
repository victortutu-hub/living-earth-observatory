// COS-V2-14: plays a flight (flights.js) as it is watched: the data asked for before the start, the clock, the interruption, the jump with
// prefers-reduced-motion. No DOM and no three.js: what is drawn is done by the hooks of main.js, so this is tested with a clock of its own. NOT DEPLOYED.
// COS-V2-15: whatever fails (a request, a picture that is never read back, a hook) closes the flight and gives the camera back: before, an error
// ahead of the start left the flight "active" without a clock for ever. Every wait without a clock has a limit (LIMIT_MS); Stop answers at once.
import { SLOWER, WAIT_MS, createClock, speedAt, waypoints } from './flights.js';

/** The longest wait for one step before the start (the held picture, the data of a jump, the dissolve). The data of a flight wait WAIT_MS at most, then it starts slower. */
export const LIMIT_MS = 12000;
/** p, or an error that says what did not come within ms. */
export function within(p, ms, what) {
  let timer = 0; const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error(`${what} did not come within ${Math.round(ms / 1000)} s`)), ms); });
  return Promise.race([Promise.resolve(p), late]).finally(() => clearTimeout(timer));
}

/**
 * hooks: { reduced() -> boolean, begin(flight), cut(flight, pose) (the picture held still, then the camera at pose), ahead(poses) -> promise,
 *   reveal() (the held picture dissolves), place(pose, u, flight, pcPerS), arrive(flight), release(flight, pose) (interrupted there),
 *   fail(flight, pose, error) (it could not go on: the camera is free there, and the page says why), end() }.
 * flight.first (COS-V2-15, the opening): only the data of its first part (u <= first) are waited for; the rest come during it, at its full speed.
 */
export function createFlightPlayer(hooks, { wait = (ms) => new Promise((r) => { setTimeout(r, ms); }), limit = LIMIT_MS } = {}) {
  let active = null; let turn = 0;
  const close = (then) => { active = null; try { then(); } finally { hooks.end(); } };
  const failed = (me, error) => { if (active !== me) return; turn += 1; close(() => hooks.fail(me.flight, me.pose, error)); };
  async function start(flight) {
    turn += 1; const mine = turn; const me = { flight, clock: null, u: 0, pose: flight.pose(0), late: false, jump: false, dropped: false }; active = me;
    const gone = () => (me.dropped ? 'interrupted' : mine !== turn ? 'replaced' : null); let out;
    try {
      const jump = hooks.reduced(); me.jump = jump; const cut = flight.cut || jump; hooks.begin(flight);
      if (jump) {
        me.u = 1; me.pose = flight.pose(1); await within(hooks.cut(flight, me.pose), limit, 'the picture'); if ((out = gone())) return out;
        await within(hooks.ahead([me.pose]), limit, 'the stars of the view'); if ((out = gone())) return out;
        await within(hooks.reveal(), limit, 'the picture'); if ((out = gone())) return out; close(() => hooks.arrive(flight)); return 'jumped';
      }
      if (cut) await within(hooks.cut(flight, me.pose), limit, 'the picture'); if ((out = gone())) return out;
      const way = waypoints(flight); const soon = flight.first ? way.slice(0, Math.max(1, Math.ceil(way.length * flight.first))) : way;
      let there = false; await Promise.race([hooks.ahead(soon).then(() => { there = true; me.clock?.full(); }), wait(WAIT_MS)]); if ((out = gone())) return out;
      if (soon !== way) hooks.ahead(way).catch(() => {}); // the rest comes during it; what fails there is asked for again when it lands
      me.late = !there; if (cut) await within(hooks.reveal(), limit, 'the picture'); if ((out = gone())) return out;
      me.clock = createClock(flight.ms, { rate: there ? 1 : 1 / SLOWER }); return there ? 'started' : 'started late';
    } catch (error) { if ((out = gone())) return out; failed(me, error); return 'failed'; }
  }
  return {
    start,
    /** One frame, at the time now (ms). Returns whether a flight is under way. */
    frame(now) {
      if (!active?.clock) return Boolean(active); const me = active; const { flight, clock } = me;
      try {
        const u = clock.frame(now); const pose = flight.pose(u); me.u = u; me.pose = pose; hooks.place(pose, u, flight, u >= 1 ? 0 : speedAt(flight, u, clock.rate));
        if (u >= 1) close(() => hooks.arrive(flight)); else if (clock.stopped) close(() => hooks.release(flight, pose));
      } catch (error) { if (active !== me) throw error; failed(me, error); }
      return Boolean(active);
    },
    /** Interrupts: a flight that must end where it ends (flight.finishes: the opening) hurries softly to its end; another comes to rest where it is, or stops at once (the visitor takes the camera). */
    stop({ atOnce = false } = {}) {
      if (!active) return; const me = active; const { flight, clock, pose } = me;
      if (!clock) { me.dropped = true; turn += 1; close(() => (flight.finishes || me.jump ? hooks.arrive(flight) : hooks.release(flight, pose))); return; } // still waiting: it does not start, and the camera is free now
      if (flight.finishes) { clock.hurry(); return; }
      if (atOnce) { turn += 1; close(() => hooks.release(flight, pose)); return; }
      clock.stop();
    },
    get active() { return active; }, get flying() { return Boolean(active?.clock); },
  };
}
