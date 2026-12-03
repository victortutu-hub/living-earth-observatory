// LOT 59: the scene times of the tour presets, from the time of the run - never the fixed dates of the ?perf=1
// scenarios (2026-06-21). Every value is a recent past moment accepted by validateObservatoryTime (<= 366 days old).
//   Earth "historical-day": the same UTC hour one day earlier (a time-scrub to yesterday).
//   Earth "globe" / "wind-currents" / "night-sky": live (null): the Sun at the time of the run.
//   Himalaya "day": the latest past 06:15 UTC (12:00 Nepal time, UTC+5:45); "night": the latest past 16:15 UTC
//   (22:00 Nepal time). The Moon is wherever it really is at that moment (the perf "moonless night" is not kept).
import { validateObservatoryTime } from '../../src/core/observatory/observatory-messages.js';

const HOUR = 3600000;
const DAY = 24 * HOUR;

function latestPastUtc(now, hour, minute) {
  const t = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hour, minute);
  return new Date(t <= now.getTime() ? t : t - DAY);
}

function valid(date, now) {
  const iso = validateObservatoryTime(date.toISOString().replace(/\.\d{3}Z$/, 'Z'), now);
  if (!iso) throw new Error(`tour time ${date.toISOString()} is outside the accepted window`);
  return iso;
}

export function tourSceneTimes(now = new Date()) {
  const yesterday = new Date(Math.floor((now.getTime() - DAY) / HOUR) * HOUR);
  return Object.freeze({
    earthHistoricalDay: valid(yesterday, now),
    himalayaDay: valid(latestPastUtc(now, 6, 15), now),
    himalayaNight: valid(latestPastUtc(now, 16, 15), now),
  });
}
