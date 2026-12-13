// Time texts of Living Sun, shared by the instruments (sun-app.js) and the space-weather panel (LOT 90). Pure.

/** "34 min", "2 h 05 min", "3 d 4 h". */
export function formatDuration(ms) {
  const minutes = Math.round(Math.abs(ms) / 60_000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h ${String(minutes % 60).padStart(2, '0')} min`;
  return `${Math.floor(hours / 24)} d ${hours % 24} h`;
}

/** Age of an observation: against the clock when following now, against the scene time otherwise. */
export function observationAge(observedAt, { now, sceneTime, followNow }) {
  const t = Date.parse(observedAt);
  if (!Number.isFinite(t)) return '';
  if (followNow) return `observed ${formatDuration(now - t)} ago`;
  const d = Date.parse(sceneTime) - t;
  return Math.abs(d) < 30_000 ? 'observed at the scene time' : `observed ${formatDuration(d)} ${d > 0 ? 'before' : 'after'} the scene time`;
}
