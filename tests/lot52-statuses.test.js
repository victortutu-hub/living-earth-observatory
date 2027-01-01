// LOT 52 — honest statuses for the future observatories.
// Rule (documented in src/core/observatory/module-contract.js): status 'development' only for an observatory that has
// code in src/ (a module, an adapter or a route) or roadmap.progress > 0; a scoped idea without either is 'research'
// (or 'planned'). This test checks the rule against the repository.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { OBSERVATORY_REGISTRY } from '../src/config/observatory-registry.js';
import { PLATFORM_TAXONOMY } from '../src/config/platform-taxonomy.js';
import { observatoryRuntimeBadge } from '../src/core/observatory-runtime-badge.js';
import { describeCapabilityContract } from '../src/atlas/capability-inspector.js';

const root = new URL('../', import.meta.url);
const text = (p) => fs.readFileSync(new URL(p, root), 'utf8');
const byId = (id) => OBSERVATORY_REGISTRY.find((o) => o.id === id);
const statusLabel = (id) => PLATFORM_TAXONOMY.statuses.find((s) => s.id === id)?.label;

/** Every .js file under src/ except the configuration (the registry itself names every observatory). */
function sourceFiles(dir = path.join(fileURLToPath(root), 'src')) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'config' ? [] : sourceFiles(p);
    return e.name.endsWith('.js') ? [p] : [];
  });
}
const SOURCES = sourceFiles().map((p) => fs.readFileSync(p, 'utf8'));
const hasCode = (o) => Boolean(o.route) || SOURCES.some((s) => s.includes(`'${o.id}'`) || s.includes(`"${o.id}"`));
/** The rule: development needs code in src/ or progress. */
export const developmentIsHonest = (o) => o.status !== 'development' || hasCode(o) || (o.roadmap?.progress || 0) > 0;

describe('LOT 52: the scoped ideas are research, not development (LOT 85: Living Sun moved to development)', () => {
  it('statuses', () => {
    for (const id of ['quantum-materials', 'dynamical-systems', 'perceptual-phase']) expect(byId(id).status).toBe('research');
    expect(byId('living-sun').status).toBe('development'); // LOT 85 (SUN-01): page, module, Atlas adapter and geometry in src/sun/
    for (const id of ['living-ocean', 'living-cell', 'living-brain']) expect(byId(id).status).toBe('research');
    expect(byId('living-cosmos').status).toBe('development'); // COS-V2-24: its page is public
    expect(byId('network-pulse').status).toBe('planned');
    expect(OBSERVATORY_REGISTRY.filter((o) => o.status === 'live').map((o) => o.id)).toEqual(['living-earth', 'living-himalaya', 'living-protein']);
  });

  it('stages: Research scoped (Materials, Dynamics); the Phase lab keeps Research frame declared; Sun in development (LOT 85)', () => {
    expect(['quantum-materials', 'dynamical-systems'].map((id) => byId(id).roadmap.stage)).toEqual(['Research scoped', 'Research scoped']);
    expect(byId('living-sun').roadmap.stage).toMatch(/^Development: SDO observational disc .*over the disc geometry, with the NOAA active regions and a NOAA SWPC space-weather panel$/); // LOT 87 (SUN-03); LOT 90; LOT 95
    expect(byId('perceptual-phase').roadmap.stage).toBe('Research frame declared');
    expect(OBSERVATORY_REGISTRY.some((o) => /Development scoped/.test(o.roadmap?.stage || ''))).toBe(false);
  });

  it('what the Atlas shows for them: RESEARCH badge, "Research mapped", no runtime claim, never "In development"', () => {
    for (const id of ['quantum-materials', 'dynamical-systems', 'perceptual-phase']) {
      const o = byId(id);
      expect(observatoryRuntimeBadge(o, null, statusLabel(o.status))).toEqual({ text: 'RESEARCH', state: 'declared', runtimeBound: false });
      expect(describeCapabilityContract(o, [])).toMatchObject({ label: 'No runtime claim', state: 'declared' });
    }
    const atlas = text('src/atlas/observatory-atlas.js');
    expect(atlas).toContain("const availabilityLabel = item.status === 'research'\n            ? 'Research mapped'");
  });

  it('the Atlas summaries name "in development" only when there is one', () => {
    const atlas = text('src/atlas/observatory-atlas.js');
    expect(atlas).toContain("development ? `${development} in development` : null, `${research} in research`, `${planned} planned`");
    expect(atlas).toContain("counts.development ? `${counts.development} in development` : null");
    const counts = OBSERVATORY_REGISTRY.reduce((m, o) => ({ ...m, [o.status]: (m[o.status] || 0) + 1 }), {});
    expect(counts).toEqual({ live: 3, development: 2, research: 6, planned: 1 }); // LOT 85: Living Sun in development; COS-V2-24: Living Cosmos
  });
});

describe('LOT 52 guard: development needs code in src/ or progress', () => {
  it('every record of the registry follows the rule', () => {
    expect(OBSERVATORY_REGISTRY.filter((o) => !developmentIsHonest(o)).map((o) => o.id)).toEqual([]);
  });

  it('the rule catches a scoped idea marked development; code, a route or progress satisfy it', () => {
    const idea = { id: 'zz-unbuilt-idea', status: 'development', roadmap: { progress: 0 } };
    expect(developmentIsHonest(idea)).toBe(false);
    expect(developmentIsHonest({ ...idea, roadmap: { progress: 5 } })).toBe(true);
    expect(developmentIsHonest({ ...idea, route: './zz.html' })).toBe(true);
    expect(developmentIsHonest({ ...byId('living-himalaya'), status: 'development' })).toBe(true); // has code in src/
    expect(developmentIsHonest({ ...byId('quantum-materials'), status: 'development' })).toBe(false); // what LOT 52 corrected (LOT 85: was living-sun)
    expect(developmentIsHonest(byId('living-sun'))).toBe(true); // LOT 85: code in src/sun/ and a route
  });

  it('the rule is documented in the module contract', () => {
    expect(text('src/core/observatory/module-contract.js')).toContain("// LOT 52: status 'development' is honest only for an observatory that has code in src/ (a module, an adapter or a\n// route) or roadmap.progress > 0;");
  });
});
