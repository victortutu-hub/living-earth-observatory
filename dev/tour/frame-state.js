// LOT 58: what an observatory reports about the frame on screen, so the tour's on-screen text can be true.
// Read only from what the page already publishes, nothing estimated here:
//   - runtime: the observatory's own record in the runtime store (module-context setRuntime, LOT 23 / 50): LIVE only
//     when the module said so; FALLBACK / OFFLINE with their reason otherwise; null when nothing was published yet;
//   - sources: the observatory's sources in the platform registry, each with its declared provenance
//     (SOURCE_DEFINITIONS) and its status in the page's source-status store, as stored (a declared, never-updated
//     status stays "declared", updated null);
//   - scene: the observatory-specific state given by the adapter (time, peak, protein, modes).
// The stores are imported by the same URLs as the pages import them, so this reads the page's own instances.
import { PROVENANCE_LABELS } from '../../src/config/source-registry.js';
import { DEV_MODULE_SOURCES, extraSources, tourSource } from './dev-sources.js';
import { observatoryRuntime } from '../../src/core/observatory-runtime-store.js';
import { platformRegistry } from '../../src/core/platform-registry.js';
import { atlasStatus } from '../../src/core/status-store.js';

const pickRuntime = (record) => (record?.state ? {
  state: record.state,
  phase: record.phase ?? null,
  reason: record.reason ?? null,
  updated: record.updated ?? null,
} : null);

function pickStatus(id, stores, own) {
  if (own && id in own) return own[id]; // LOT 60: the page's own signal, where the store is not written by the page
  const snapshot = stores.sourceStatus();
  const record = snapshot[id];
  if (!record) return null;
  return { value: record.value ?? null, state: record.state, phase: record.phase ?? null, reason: record.reason ?? null, updated: record.updated ?? null };
}

export const FRAME_STORES = Object.freeze({
  runtime: (id) => observatoryRuntime.get(id),
  sources: (id) => DEV_MODULE_SOURCES[id] || [...(platformRegistry.getObservatory(id)?.sources || []), ...extraSources(id)],
  sourceStatus: () => atlasStatus.getRuntimeSnapshot(),
});

export function buildFrameState({ observatory, preset = null, paused = false, scene = {}, sourceStatus = null, now = new Date(), stores = FRAME_STORES }) {
  return {
    observatory,
    at: now.toISOString(),
    preset,
    paused,
    runtime: pickRuntime(stores.runtime(observatory)),
    sources: stores.sources(observatory).map((id) => {
      const definition = tourSource(id);
      return {
        id,
        title: definition?.title ?? null,
        provenance: definition?.provenance ?? null,
        provenanceLabel: definition ? PROVENANCE_LABELS[definition.provenance] : null,
        status: pickStatus(id, stores, sourceStatus),
      };
    }),
    scene,
  };
}
