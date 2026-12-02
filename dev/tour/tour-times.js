// LOT 59: the scene times of the tour presets, from the time of the run - never the fixed dates of the ?perf=1
// scenarios (2026-06-21). Every value is a recent past moment accepted by validateObservatoryTime (<= 366 days old).
//   Earth "historical-day": the same UTC hour one day earlier (a time-scrub to yesterday).
//   Earth "globe" / "wind-currents" / "night-sky": live (null): the Sun at the time of the run.
//   Himalaya "day": the latest past 06:15 UTC (12:00 Nepal time, UTC+5:45); "night": the latest past 16:15 UTC
//   (22:00 Nepal time). The Moon is wherever it really is at that moment (the perf "moonless night" is not kept).
//   Everest sunrise: the latest past sunrise at the summit (Astronomy Engine, summit elevation), for the pre-flight.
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

export const EVEREST = Object.freeze({ lat: 27.98806, lon: 86.92521, elevationM: 8848.86 }); // src/config/himalaya-peaks.js

/** The latest sunrise at the Everest summit before `now` (ISO, minute precision kept), or null. `Astronomy` is the
 *  Astronomy Engine namespace (src/earth/astronomy-runtime.js loadAstronomyEngine, the local lib/). */
export function latestEverestSunrise(Astronomy, now = new Date()) {
  const observer = new Astronomy.Observer(EVEREST.lat, EVEREST.lon, EVEREST.elevationM);
  for (const back of [1, 2]) {
    const t = Astronomy.SearchRiseSet(Astronomy.Body.Sun, observer, +1, new Date(now.getTime() - back * DAY), 1);
    const date = t?.date;
    if (date && date.getTime() <= now.getTime()) {
      const later = Astronomy.SearchRiseSet(Astronomy.Body.Sun, observer, +1, new Date(date.getTime() + 60000), 1);
      if (!later || later.date.getTime() > now.getTime()) return { iso: date.toISOString(), method: 'Astronomy Engine SearchRiseSet, Sun upper limb, standard refraction, observer at 8,848.86 m' };
    }
  }
  return null;
}
