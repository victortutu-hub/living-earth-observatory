// LOT 71: the two Everest routes and the camps of the everest-observed beat, from an Overpass extract of OpenStreetMap.
//   node dev/tour/tools/build-everest-routes.mjs <overpass.json>
// Nothing is drawn by hand: the lines are the geometries of the OSM ways listed below (members of the two relations), in the
// order base -> summit; the north one is cut where the GLO-30 patch ends. Camps are OSM nodes. Elevations are published values.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const OUT = new URL('../assets/everest/', import.meta.url);
export const EXTRACT = Object.freeze({ osmBase: '2026-12-03T17:10:30Z', extracted: '2026-12-03 17:10 UTC', mirror: 'https://maps.mail.ru/osm/tools/overpass/api/interpreter' });
export const ROUTES = Object.freeze([
  { id: 'south', relation: 17822898, name: 'South Col / Southeast Ridge (Nepal)', ways: [1274622141, 1380301536, 1576804925, 1576804926, 518618562] },
  { id: 'north', relation: 17675930, name: 'North Col / Northeast Ridge (Tibet)', ways: [1289390087, 815160345, 556603351] },
]);
const ARNETTE = 'Alan Arnette, Everest FAQ, https://www.alanarnette.com/everest/everestfaq.php (checked 2026-11-17)';
export const CAMPS = Object.freeze([
  { id: 's1', route: 'south', node: 4880806686, label: 'Camp I', elevationM: 5944, published: '19,500 ft', source: ARNETTE },
  { id: 's2', route: 'south', node: 4880806685, label: 'Camp II', elevationM: 6400, published: '6,400 m', source: ARNETTE },
  { id: 's3', route: 'south', node: 5058632244, label: 'Camp III', elevationM: 7163, published: '23,500 ft', source: ARNETTE },
  { id: 's4', route: 'south', node: 576713400, label: 'Camp IV · South Col', elevationM: 8000, published: '8,000 m', source: ARNETTE },
  { id: 'nabc', route: 'north', node: 1348498380, label: 'North · Advanced Base Camp', elevationM: 6500, published: '6500', source: 'OpenStreetMap ele' },
  { id: 'n1', route: 'north', node: 1348498379, label: 'North Col · Camp I', elevationM: 7028, published: '7028', source: 'OpenStreetMap ele' },
  { id: 'n2', route: 'north', node: 1348498378, label: 'North · Camp II', elevationM: 7790, published: '7790', source: 'OpenStreetMap ele' },
  { id: 'n3', route: 'north', node: 11956078759, label: 'North · Camp III', elevationM: 8300, published: '8300', source: 'OpenStreetMap ele' },
]);
/** The northern edge of the GLO-30 patch (src/config/himalaya-terrain-patches.js, latTopArcsec 101083). */
export const NORTH_EDGE_LAT = 101083 / 3600;

/** The only gap in the extract is 10 m (relation 17675930: its short member 815160344 was not matched by the query): joined straight. */
export const MAX_GAP_M = 12;
/** Joins ways end to end (each may be reversed), starting at the end of the first that is not shared with the second. */
export function joinWays(ways) {
  const same = (a, b) => a[0] === b[0] && a[1] === b[1];
  const first = ways[0]; const next = ways[1];
  let line = next && (same(first[0], next[0]) || same(first[0], next.at(-1))) ? [...first].reverse() : [...first];
  for (const way of ways.slice(1)) {
    const end = line.at(-1);
    const metres = (p) => Math.hypot((p[0] - end[0]) * 110850, (p[1] - end[1]) * 98300);
    const w = metres(way[0]) <= metres(way.at(-1)) ? way : [...way].reverse();
    const gap = metres(w[0]);
    if (gap > MAX_GAP_M) throw new Error(`ways do not meet at ${end} (${Math.round(gap)} m)`);
    line = line.concat(gap === 0 ? w.slice(1) : w);
  }
  return line;
}
/** Drops the part of a line north of `lat` (from its start), ending exactly on it. */
export function cutNorth(line, lat) {
  const k = line.findIndex((p) => p[0] <= lat);
  if (k <= 0) return line;
  const [a, b] = [line[k - 1], line[k]]; const t = (lat - a[0]) / (b[0] - a[0]);
  return [[lat, a[1] + (b[1] - a[1]) * t], ...line.slice(k)];
}

export function build(overpass) {
  if (overpass.osm3s.timestamp_osm_base !== EXTRACT.osmBase) throw new Error(`unexpected extract ${overpass.osm3s.timestamp_osm_base}`);
  const by = (type, id) => { const e = overpass.elements.find((x) => x.type === type && x.id === id); if (!e) throw new Error(`${type} ${id} missing`); return e; };
  const round = (p) => p.map((v) => Math.round(v * 1e7) / 1e7);
  const routes = ROUTES.map((r) => {
    const members = by('relation', r.relation).members.filter((m) => m.type === 'way').map((m) => m.ref);
    for (const w of r.ways) if (!members.includes(w)) throw new Error(`way ${w} is not in relation ${r.relation}`);
    const line = joinWays(r.ways.map((w) => by('way', w).geometry.map((g) => [g.lat, g.lon])));
    return { id: r.id, name: r.name, relation: r.relation, points: (r.id === 'north' ? cutNorth(line, NORTH_EDGE_LAT) : line).map(round) };
  });
  const camps = CAMPS.map((c) => { const n = by('node', c.node); return { id: c.id, route: c.route, label: c.label, elevationM: c.elevationM, lat: n.lat, lon: n.lon }; });
  return { license: 'ODbL-1.0', attribution: '© OpenStreetMap contributors', note: 'reference list · approximate · typical spring-season positions', routes, camps };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const raw = fs.readFileSync(process.argv[2]);
  const overpass = JSON.parse(raw);
  const asset = build(overpass);
  const body = `${JSON.stringify(asset)}\n`;
  const sha256 = crypto.createHash('sha256').update(body).digest('hex');
  const file = `everest-routes-${sha256.slice(0, 10)}.json`;
  for (const old of fs.readdirSync(OUT)) if (/^everest-routes-/.test(old)) fs.unlinkSync(new URL(old, OUT));
  fs.writeFileSync(new URL(file, OUT), body);
  const version = (type, id) => overpass.elements.find((x) => x.type === type && x.id === id)?.version ?? null;
  fs.writeFileSync(new URL('manifest.json', OUT), `${JSON.stringify({
    file, sha256, bytes: Buffer.byteLength(body), license: 'ODbL-1.0 (see LICENSE-ODbL.md)', attribution: '© OpenStreetMap contributors, openstreetmap.org/copyright',
    extract: { ...EXTRACT, query: 'Overpass, bbox 27.945,86.83,28.06,86.97 (ways, relations) and 28.15 N (camp nodes), out meta geom', sha256OfExtract: crypto.createHash('sha256').update(raw).digest('hex') },
    routes: ROUTES.map((r) => ({ id: r.id, relation: { id: r.relation, version: version('relation', r.relation) }, ways: r.ways.map((id) => ({ id, version: version('way', id), note: overpass.elements.find((x) => x.type === 'way' && x.id === id).tags.note ?? null, source: overpass.elements.find((x) => x.type === 'way' && x.id === id).tags.source ?? null })) })),
    camps: CAMPS.map((c) => ({ id: c.id, node: c.node, version: version('node', c.node), elevationM: c.elevationM, published: c.published, elevationSource: c.source })),
    joins: 'Ways joined at their shared nodes; one 10 m gap (between ways 815160345 and 556603351, short member way 815160344 not in the extract) joined straight.',
    notIncluded: 'North Base Camp and Intermediate Camp lie north of the GLO-30 patch (the line is cut at its edge). South Base Camp: the published positions disagree, so only the start of the route is labelled, without a point.',
  }, null, 2)}\n`);
  console.log(file, sha256, asset.routes.map((r) => [r.id, r.points.length]));
}
