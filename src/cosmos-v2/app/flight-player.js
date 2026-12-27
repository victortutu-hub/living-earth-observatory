// COS-V2-14: plays a flight (flights.js) as it is watched: the data asked for before the start, the clock, the interruption, the jump with
// prefers-reduced-motion. No DOM and no three.js: what is drawn is done by the hooks of main.js, so this is tested with a clock of its own. NOT DEPLOYED.
import { SLOWER, WAIT_MS, createClock, speedAt, waypoints } from './flights.js';

/**
 * hooks: { reduced() -> boolean, begin(flight), cut(flight, pose) (the picture held still, then the camera at pose), ahead(poses) -> promise,
 *   reveal() (the held picture dissolves), place(pose, u, flight, pcPerS), arrive(flight), release(flight, pose) (interrupted there), end() }.
 */
export function createFlightPlayer(hooks, { wait = (ms) => new Promise((r) => { setTimeout(r, ms); }) } = {}) {
  let active = null; let turn = 0;
  const close = (then) => { active = null; then(); hooks.end(); };
  async function start(flight) {
    turn += 1; const mine = turn; const jump = hooks.reduced(); const cut = flight.cut || jump; const me = { flight, clock: null, u: 0, pose: flight.pose(0), late: false, jump, dropped: false }; active = me; hooks.begin(flight);
    if (jump) { me.u = 1; me.pose = flight.pose(1); await hooks.cut(flight, me.pose); await hooks.ahead([me.pose]); if (mine !== turn) return 'replaced'; await hooks.reveal(); if (mine !== turn) return 'replaced'; close(() => hooks.arrive(flight)); return 'jumped'; }
    if (cut) await hooks.cut(flight, me.pose); if (mine !== turn) return 'replaced';
    let there = false; await Promise.race([hooks.ahead(waypoints(flight)).then(() => { there = true; me.clock?.full(); }), wait(WAIT_MS)]); if (mine !== turn) return 'replaced';
    me.late = !there; if (cut) await hooks.reveal(); if (mine !== turn) return 'replaced';
    if (me.dropped) { close(() => (flight.finishes ? hooks.arrive(flight) : hooks.release(flight, me.pose))); return 'interrupted'; }
    me.clock = createClock(flight.ms, { rate: there ? 1 : 1 / SLOWER }); return there ? 'started' : 'started late';
  }
  return {
    start,
    /** One frame, at the time now (ms). Returns whether a flight is under way. */
    frame(now) {
      if (!active?.clock) return Boolean(active); const { flight, clock } = active; const u = clock.frame(now); const pose = flight.pose(u); active.u = u; active.pose = pose;
      hooks.place(pose, u, flight, u >= 1 ? 0 : speedAt(flight, u, clock.rate));
      if (u >= 1) close(() => hooks.arrive(flight)); else if (clock.stopped) close(() => hooks.release(flight, pose));
      return Boolean(active);
    },
    /** Interrupts: a flight that must end where it ends (flight.finishes: the opening) hurries softly to its end; another comes to rest where it is, or stops at once (the visitor takes the camera). */
    stop({ atOnce = false } = {}) {
      if (!active || active.jump) return; const { flight, clock, pose } = active;
      if (!clock) { active.dropped = true; return; } // still loading: it will not start
      if (flight.finishes) { clock.hurry(); return; }
      if (atOnce) { turn += 1; close(() => hooks.release(flight, pose)); return; }
      clock.stop();
    },
    get active() { return active; }, get flying() { return Boolean(active?.clock); },
  };
}
