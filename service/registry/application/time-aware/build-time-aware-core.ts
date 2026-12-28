import type { ArtifactStore } from '../../domain/signet/db/graph/freeform/registry/artifact-store.js';
import type { GraphStore } from '../../domain/signet/db/graph/freeform/registry/graph-store.js';
import { DefaultTimeAwareRegistry } from './services/default-time-aware-registry.js';

export function buildTimeAwareCore(input: {
  graph: GraphStore;
  cas: ArtifactStore;
  additional_reclamation_graphs?: readonly GraphStore[];
}) {
  const service = new DefaultTimeAwareRegistry({
    graph: input.graph,
    cas: input.cas,
    ...(input.additional_reclamation_graphs
      ? { additional_reclamation_graphs: input.additional_reclamation_graphs }
      : {}),
  });

  return {
    service,
  };
}
