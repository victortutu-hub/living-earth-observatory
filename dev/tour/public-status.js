// LOT 63: the internal source statuses in plain words, for the tour's audience only (the site keeps its vocabulary).
// Nothing is upgraded: a source that is missing says so with a readable reason; the declared provenance is shown next to
// it, unchanged. "retrieved <date>" = when the page received the answer, never the date of the observation.
const REASONS = Object.freeze({
  'surface-fallback': 'surface image not loaded, a procedural surface is shown',
  'procedural-texture-active': 'surface image not loaded, a procedural surface is shown',
  'awaiting-live-snapshot': 'no answer received yet',
  'core-timeout': 'no answer in time',
  'eonet-error': 'the service did not answer',
  'eonet-error (gdacs-fallback-active)': 'the service did not answer, GDACS events are shown',
  'eonet-stale': 'a newer answer was not received',
  'relief-unavailable': 'relief data not loaded',
  'relief-detail-fallback (ETOPO shown)': 'detail not loaded, ETOPO relief is shown',
  'sun-approximate': 'an approximate formula is used',
  'sky-unavailable': 'sky data not loaded',
  'sky-map-unavailable': 'Milky Way map not loaded, stars only',
  'sky-stars-unavailable': 'star catalogue not loaded, Milky Way map only',
  'experimental context unavailable': 'the service did not answer',
});
const VALUES = Object.freeze([
  [/^LOCAL ASSET\b.*$/, 'bundled dataset'],
  [/^TILES$/, 'tiles'],
  [/^PHYSICAL MODEL$/, 'computed'],
  [/^MAP \+ STARS$/, 'bundled sky map and star catalogue'],
  [/^STARS ONLY$/, 'star catalogue only'],
  [/^MAP ONLY$/, 'Milky Way map only'],
  [/^NOT LOADED$/i, 'not loaded'],
  [/^ON FOCUS$/, 'not loaded'],
]);

export function readableReason(reason) {
  const text = String(reason || '').trim();
  if (!text) return 'no reason given';
  return REASONS[text] || text.split(/;\s*/).map((r) => REASONS[r] || (/^[a-z0-9]+(-[a-z0-9]+)+$/.test(r) ? r.replace(/-/g, ' ') : r)).join('; ');
}

const day = (iso) => { const d = new Date(iso ?? NaN); return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : null; };

/** The words of one source's status. `source`: { id, provenance, status } of the frame state. */
export function publicStatus(source, { pending = false } = {}) {
  if (pending) return 'loading (not yet received)';
  const st = source.status;
  if (!st) return 'status not reported';
  const at = day(st.updated);
  if (st.state === 'live') {
    const verb = source.provenance === 'physical-model' ? 'computed' : 'retrieved';
    return at ? `${verb} ${at}` : `${verb} (date not reported)`;
  }
  if (st.state === 'fallback' || st.state === 'offline') return `not available — ${readableReason(st.reason || (/^(FALLBACK|OFFLINE)$/i.test(st.value || '') ? '' : st.value))}`;
  if (st.state === 'stale') return `earlier answer${at ? `, retrieved ${at}` : ''}${st.reason ? ` — ${readableReason(st.reason)}` : ''}`;
  const value = st.value || st.state;
  const known = VALUES.find(([re]) => re.test(value));
  if (known) return known[1];
  return value.replace(/\bz(\d+) \((\d+)\/(\d+) tiles\)/g, 'zoom level $1, $2 of $3 tiles');
}
