import type { ArtifactStore } from '../../domain/signet/db/graph/freeform/registry/artifact-store.js';
import type { GraphStore } from '../../domain/signet/db/graph/freeform/registry/graph-store.js';
import type {
  GcReclamationApprovalKeyResolver,
  GcReclamationApprovalPolicies,
  GcReclamationApprovalPolicyPackageResolver,
} from './gc-reclamation-approval-policy.js';
import type { KeylessTrustPolicy } from '../services/keyless-verification.js';
import type { GraphWriteGate } from '../services/graph-write-gate.js';
import {
  wrapArtifactStoreWithWriteGate,
  wrapGraphStoreWithWriteGate,
} from '../services/graph-write-gate.js';
import { DefaultTimeAwareRegistry } from './services/default-time-aware-registry.js';

export function buildTimeAwareCore(input: {
  graph: GraphStore;
  cas: ArtifactStore;
  additional_reclamation_graphs?: readonly GraphStore[];
  /** Optional deployment-configured named approval quorum policies. */
  reclamation_approval_policies?: GcReclamationApprovalPolicies;
  /** Optional resolver for registered policy-package reclamation approval rules. */
  reclamation_approval_policy_resolver?: GcReclamationApprovalPolicyPackageResolver;
  /** Optional trusted-key resolver for signed reclamation approval evidence. */
  reclamation_approval_key_resolver?: GcReclamationApprovalKeyResolver;
  /** Optional keyless (sigstore/Fulcio) trust policy for approval bundles. */
  keyless?: KeylessTrustPolicy;
  /**
   * Optional shared write barrier. When set, the time-aware graph and CAS
   * writes are wrapped and guarded reclamation deletion holds this gate's
   * exclusive slot. Additional reclamation graphs must be wrapped with the
   * same gate by the caller (the API composition root passes the already
   * wrapped registry graph).
   */
  reclamation_write_gate?: GraphWriteGate;
}) {
  const graph = input.reclamation_write_gate
    ? wrapGraphStoreWithWriteGate(input.graph, input.reclamation_write_gate)
    : input.graph;
  const cas = input.reclamation_write_gate
    ? wrapArtifactStoreWithWriteGate(input.cas, input.reclamation_write_gate)
    : input.cas;
  const service = new DefaultTimeAwareRegistry({
    graph,
    cas,
    ...(input.additional_reclamation_graphs
      ? { additional_reclamation_graphs: input.additional_reclamation_graphs }
      : {}),
    ...(input.reclamation_approval_policies
      ? { reclamation_approval_policies: input.reclamation_approval_policies }
      : {}),
    ...(input.reclamation_approval_policy_resolver
      ? { reclamation_approval_policy_resolver: input.reclamation_approval_policy_resolver }
      : {}),
    ...(input.reclamation_approval_key_resolver
      ? { reclamation_approval_key_resolver: input.reclamation_approval_key_resolver }
      : {}),
    ...(input.keyless ? { keyless: input.keyless } : {}),
    ...(input.reclamation_write_gate
      ? { reclamation_write_gate: input.reclamation_write_gate }
      : {}),
  });

  return {
    service,
    graph,
    cas,
  };
}
