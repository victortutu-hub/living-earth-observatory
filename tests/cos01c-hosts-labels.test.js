// COS-01c: the label of the colours outside the relation, and the planet hosts matched by two more identifiers.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createCosmosData } from '../src/cosmos/cosmos-data.js';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const asset = (name) => fs.readFileSync(path.join(ROOT, 'assets', 'cosmos', name));
const meta = JSON.parse(asset('cosmos-meta.json'));
const names = JSON.parse(asset('cosmos-names.json'));
const full = createCosmosData(meta, asset('stars-100pc.bin'), names);

describe('COS-01c', () => {
  it('"no colour measured" is said only of the stars without a measured colour', () => {
    const wrong = { label: 0, measured: 0 }; const count = { none: 0, 'outside-relation': 0 };
    for (let i = 0; i < full.starCount(); i += 1) {
      const s = full.starAt(i);
      const label = { none: 'no colour measured', 'outside-relation': 'colour outside the relation' }[s.colorSource] ?? null;
      if (s.colorLabel !== label) wrong.label += 1;
      if (label) { count[s.colorSource] += 1; if ((s.bpRp !== null) !== (s.colorSource === 'outside-relation')) wrong.measured += 1; }
    }
    expect(wrong).toEqual({ label: 0, measured: 0 });
    expect(count).toEqual({ none: meta.counts.colorSource.none, 'outside-relation': meta.counts.colorSource['outside-relation'] });
    expect(count['outside-relation']).toBeGreaterThan(3000);
  });

  it('eleven more hosts are matched, each with its way', () => {
    const HOSTS = { 'gaia-id-dpac': ['GJ 411', 'GJ 273', 'GJ 15 A', 'Gl 725 A', 'Gl 725 B'], 'hip-name': ['alf Tau', 'alf Ari', 'bet UMi', 'gam1 Leo', 'HD 62509', 'HD 6860'] };
    expect(meta.planets.matchedHosts).toBe(1075 + 11);
    for (const [way, hosts] of Object.entries(HOSTS)) {
      expect(meta.planets.matchedVia[way]).toBe(hosts.length);
      for (const host of hosts) {
        const entry = names.entries.find((e) => e.i === full.byName(host));
        expect(entry, host).toMatchObject({ hostMatch: way });
        expect(entry.planets.length).toBeGreaterThan(0);
        expect(entry.planets.some((p) => p.name.startsWith(`${host} `))).toBe(true); // the archive calls the second planet of GJ 411 "HD 95735 c"
      }
    }
    expect([full.byName('GJ 411'), full.byName('HD 62509'), full.byName('alf Tau')]).toEqual([full.byName('Lalande 21185'), full.byName('Pollux'), full.byName('Aldebaran')]);
    expect(names.entries.filter((e) => e.planets).every((e) => e.hostMatch in meta.planets.hostMatch)).toBe(true);
  });

  it('HD 196067 and HD 220842 stay unmatched, with the note', () => {
    expect(meta.planets.unmatched.filter((u) => u.note).map((u) => [u.host, u.note])).toEqual([['HD 196067', 'ambiguous, pending SIMBAD'], ['HD 220842', 'ambiguous, pending SIMBAD']]);
    expect(meta.planets.unmatched).toHaveLength(15);
  });
});
