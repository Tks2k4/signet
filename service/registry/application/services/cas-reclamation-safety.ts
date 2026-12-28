import {
  artifactRetentionBlocksDeletion,
  SHA256_PATTERN,
  type ArtifactDeleteResult,
  type ArtifactRetention,
  type ArtifactStore,
} from '../../domain/signet/db/graph/freeform/registry/artifact-store.js';
import {
  GRAPH_ENTITY_TYPES,
  type EntityType,
  type GraphEdge,
  type GraphNode,
  type GraphStore,
} from '../../domain/signet/db/graph/freeform/registry/graph-store.js';
import {
  artifactBlobUrn,
  artifactUrn,
} from '../../domain/signet/db/graph/freeform/registry/urn.js';
import type { GraphWriteGate } from './graph-write-gate.js';

export type CasReferenceKind =
  | 'node_urn'
  | 'node_property'
  | 'edge_endpoint'
  | 'edge_property';

export type CasReference = {
  kind: CasReferenceKind;
  entity_type?: EntityType;
  urn: string;
  property_path?: string;
  predicate?: string;
  from_urn?: string;
  to_urn?: string;
};

export type CasReclamationBlocker =
  | { code: 'INVALID_DIGEST'; detail: string }
  | { code: 'REFERENCED'; references: CasReference[] }
  | { code: 'WORM_LEGAL_HOLD'; retention: ArtifactRetention }
  | { code: 'WORM_RETENTION_ACTIVE'; retention: ArtifactRetention }
  | { code: 'WORM_RETENTION_UNVERIFIABLE'; detail: string }
  | { code: 'DELETE_UNSUPPORTED' };

export type CasReclamationSafetyAssessment = {
  sha256: string;
  eligible: boolean;
  references: CasReference[];
  blockers: CasReclamationBlocker[];
  delete_supported: boolean;
  worm_verification_supported: boolean;
  retention: ArtifactRetention | null;
};

/**
 * One graph or an explicit composed set of graphs. Callers in deployments
 * with split storage (for example service/api's separate registry and
 * time-aware graphs) MUST pass every graph whose nodes can reference the CAS
 * digest. The same composition requirement applies to CAS stores when
 * registry and time-aware artifact storage are configured separately.
 */
export type CasGraphSource = GraphStore | readonly GraphStore[];

export type GuardedCasDeleteResult = {
  sha256: string;
  deleted: boolean;
  status: 'deleted' | 'not_found' | 'blocked' | 'locked' | 'unsupported';
  blockers: CasReclamationBlocker[];
  references: CasReference[];
  assessment: CasReclamationSafetyAssessment;
  delete_result?: ArtifactDeleteResult;
};

const MAX_REFERENCE_SCAN_DEPTH = 64;

/**
 * Find every graph reference to a CAS digest across all entity types. A bare
 * ARTIFACT_BLOB node for that digest is the object being assessed and is not
 * itself treated as a blocking reference; every other node/edge property or
 * URN mention is reported (fail-closed: false positives only block, never
 * allow unsafe deletion).
 */
export async function findCasReferences(
  graphSource: CasGraphSource,
  sha256: string,
): Promise<CasReference[]> {
  if (!SHA256_PATTERN.test(sha256)) return [];
  const graphs = normalizeGraphSources(graphSource);
  const references = new Map<string, CasReference>();
  const addReference = (reference: CasReference): void => {
    const key = [
      reference.kind,
      reference.entity_type ?? '',
      reference.urn,
      reference.property_path ?? '',
      reference.predicate ?? '',
      reference.from_urn ?? '',
      reference.to_urn ?? '',
    ].join('|');
    if (!references.has(key)) references.set(key, reference);
  };

  const nodeByUrn = new Map<string, GraphNode>();
  const graphNodes: Array<{ graph: GraphStore; nodes: GraphNode[] }> = [];
  for (const graph of graphs) {
    const nodes: GraphNode[] = [];
    for (const entityType of GRAPH_ENTITY_TYPES) {
      const listed = await graph.listNodesByType(entityType);
      for (const node of listed) {
        nodes.push(node);
        nodeByUrn.set(node.urn, node);
      }
    }
    graphNodes.push({ graph, nodes });
  }

  const selfBlobUrn = artifactBlobUrn(sha256);
  const isSelfBlobNode = (node: GraphNode): boolean =>
    node.entity_type === 'ARTIFACT_BLOB' && node.urn === selfBlobUrn;

  for (const node of nodeByUrn.values()) {
    if (isSelfBlobNode(node)) continue;
    if (node.urn.includes(sha256)) {
      addReference({
        kind: 'node_urn',
        entity_type: node.entity_type,
        urn: node.urn,
      });
    }
    if (node.entity_type !== 'GC_JOB_RECLAMATION') {
      const scannedProperties = projectInternalNodeProperties(node);
      collectPropertyReferences(scannedProperties, sha256, 'properties', (path) => {
        addReference({
          kind: 'node_property',
          entity_type: node.entity_type,
          urn: node.urn,
          property_path: path,
        });
      });
    }
  }

  const processedEdges = new Set<string>();
  const scanEdge = (edge: GraphEdge, sourceType: EntityType | undefined): void => {
    const edgeId = `${edge.from_urn}|${edge.predicate}|${edge.to_urn}`;
    if (processedEdges.has(edgeId)) return;
    processedEdges.add(edgeId);
    const fromMatches =
      edge.from_urn !== selfBlobUrn && edge.from_urn.includes(sha256);
    const toMatches = edge.to_urn.includes(sha256);
    if (fromMatches || toMatches) {
      addReference({
        kind: 'edge_endpoint',
        ...(sourceType ? { entity_type: sourceType } : {}),
        urn: edgeId,
        predicate: edge.predicate,
        from_urn: edge.from_urn,
        to_urn: edge.to_urn,
      });
    }
    collectPropertyReferences(edge.properties, sha256, 'properties', (path) => {
      addReference({
        kind: 'edge_property',
        ...(sourceType ? { entity_type: sourceType } : {}),
        urn: edgeId,
        predicate: edge.predicate,
        from_urn: edge.from_urn,
        to_urn: edge.to_urn,
        property_path: path,
      });
    });
  };

  for (const { graph, nodes } of graphNodes) {
    for (const node of nodes) {
      for (const edge of await graph.listEdgesFrom(node.urn)) {
        scanEdge(edge, node.entity_type);
      }
    }
    for (const candidateUrn of [artifactUrn(sha256), selfBlobUrn]) {
      const sourceType =
        nodeByUrn.get(candidateUrn)?.entity_type ??
        (candidateUrn === selfBlobUrn ? 'ARTIFACT_BLOB' : 'ARTIFACT');
      for (const edge of await graph.listEdgesTo(candidateUrn)) {
        scanEdge(edge, nodeByUrn.get(edge.from_urn)?.entity_type);
      }
      for (const edge of await graph.listEdgesFrom(candidateUrn)) {
        scanEdge(edge, sourceType);
      }
    }
  }

  return [...references.values()].sort((left, right) => {
    const leftKey = [
      left.kind,
      left.entity_type ?? '',
      left.urn,
      left.property_path ?? '',
      left.predicate ?? '',
      left.from_urn ?? '',
      left.to_urn ?? '',
    ].join('|');
    const rightKey = [
      right.kind,
      right.entity_type ?? '',
      right.urn,
      right.property_path ?? '',
      right.predicate ?? '',
      right.from_urn ?? '',
      right.to_urn ?? '',
    ].join('|');
    return leftKey.localeCompare(rightKey);
  });
}

/**
 * Read-only reclamation safety assessment: combines the global CAS reference
 * guard, the store deletion capability, and backend WORM/legal-hold posture.
 * No bytes are modified here.
 */
export async function assessCasReclamationSafety(input: {
  graph: CasGraphSource;
  cas: ArtifactStore;
  sha256: string;
  now_ms?: number;
}): Promise<CasReclamationSafetyAssessment> {
  const { graph, cas, sha256 } = input;
  const deleteSupported = typeof cas.deleteBySha256 === 'function';
  const wormVerificationSupported =
    typeof cas.inspectDeletionRetention === 'function' ||
    typeof cas.getRetention === 'function';
  if (!SHA256_PATTERN.test(sha256)) {
    return {
      sha256,
      eligible: false,
      references: [],
      blockers: [
        {
          code: 'INVALID_DIGEST',
          detail: 'CAS digests must be lowercase 64-character hex SHA-256 values.',
        },
      ],
      delete_supported: deleteSupported,
      worm_verification_supported: wormVerificationSupported,
      retention: null,
    };
  }

  const references = await findCasReferences(graph, sha256);
  const blockers: CasReclamationBlocker[] = [];
  if (references.length > 0) {
    blockers.push({ code: 'REFERENCED', references });
  }
  if (!deleteSupported) {
    blockers.push({ code: 'DELETE_UNSUPPORTED' });
  }

  let retention: ArtifactRetention | null = null;
  if (typeof cas.inspectDeletionRetention === 'function') {
    try {
      const inspection = await cas.inspectDeletionRetention(sha256);
      if (inspection.status === 'clear') {
        retention = inspection.retention;
        if (
          artifactRetentionBlocksDeletion(
            inspection.retention,
            input.now_ms ?? Date.now(),
          )
        ) {
          blockers.push({ code: 'WORM_RETENTION_ACTIVE', retention: inspection.retention });
        }
      } else if (inspection.status === 'not_found') {
        retention = null;
      } else {
        retention = inspection.retention ?? null;
        const reason = inspection.reason;
        if (reason === 'legal_hold' && inspection.retention) {
          blockers.push({ code: 'WORM_LEGAL_HOLD', retention: inspection.retention });
        } else if (reason === 'retention_active' && inspection.retention) {
          blockers.push({ code: 'WORM_RETENTION_ACTIVE', retention: inspection.retention });
        } else {
          blockers.push({
            code: 'WORM_RETENTION_UNVERIFIABLE',
            detail: `Backend reported ${reason} for object-lock state.`,
          });
        }
      }
    } catch (err) {
      blockers.push({
        code: 'WORM_RETENTION_UNVERIFIABLE',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  } else if (typeof cas.getRetention === 'function') {
    try {
      retention = await cas.getRetention(sha256);
      if (retention) {
        if (retention.legal_hold === true) {
          blockers.push({ code: 'WORM_LEGAL_HOLD', retention });
        } else if (
          artifactRetentionBlocksDeletion(retention, input.now_ms ?? Date.now())
        ) {
          blockers.push({ code: 'WORM_RETENTION_ACTIVE', retention });
        }
      }
    } catch (err) {
      blockers.push({
        code: 'WORM_RETENTION_UNVERIFIABLE',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return {
    sha256,
    eligible: blockers.length === 0,
    references,
    blockers,
    delete_supported: deleteSupported,
    worm_verification_supported: wormVerificationSupported,
    retention,
  };
}

/**
 * Guarded single-object deletion used by reclamation flows. Refuses before
 * touching storage whenever any reference, WORM, or capability blocker is
 * present. The assessment is repeated immediately before deletion to catch
 * references/locks introduced while the first scan/probe was awaiting.
 * When `write_gate` is supplied, the re-check and store delete run inside the
 * gate's exclusive slot so wrapped in-process graph/CAS writes cannot overlap
 * the critical section; callers without a shared gate retain the bounded
 * point-in-time race between the final scan and the store delete.
 */
export async function deleteCasObjectIfSafe(input: {
  graph: CasGraphSource;
  cas: ArtifactStore;
  sha256: string;
  now_ms?: number;
  write_gate?: GraphWriteGate;
}): Promise<GuardedCasDeleteResult> {
  if (input.write_gate) {
    return await input.write_gate.withExclusive(() => deleteCasObjectIfSafeUnlocked(input));
  }
  return await deleteCasObjectIfSafeUnlocked(input);
}

async function deleteCasObjectIfSafeUnlocked(input: {
  graph: CasGraphSource;
  cas: ArtifactStore;
  sha256: string;
  now_ms?: number;
}): Promise<GuardedCasDeleteResult> {
  const assessment = await assessCasReclamationSafety(input);
  if (assessment.eligible) {
    const confirmation = await assessCasReclamationSafety(input);
    if (!confirmation.eligible) {
      const wormBlocked = confirmation.blockers.some((blocker) =>
        blocker.code.startsWith('WORM_'),
      );
      const unsupported = confirmation.blockers.some(
        (blocker) => blocker.code === 'DELETE_UNSUPPORTED',
      );
      return {
        sha256: input.sha256,
        deleted: false,
        status: wormBlocked ? 'locked' : unsupported ? 'unsupported' : 'blocked',
        blockers: confirmation.blockers,
        references: confirmation.references,
        assessment: confirmation,
      };
    }
  }
  if (!assessment.eligible) {
    const wormBlocked = assessment.blockers.some((blocker) =>
      blocker.code.startsWith('WORM_'),
    );
    const unsupported = assessment.blockers.some(
      (blocker) => blocker.code === 'DELETE_UNSUPPORTED',
    );
    return {
      sha256: input.sha256,
      deleted: false,
      status: wormBlocked ? 'locked' : unsupported ? 'unsupported' : 'blocked',
      blockers: assessment.blockers,
      references: assessment.references,
      assessment,
    };
  }

  const deleteBySha256 = input.cas.deleteBySha256;
  if (!deleteBySha256) {
    const blocker: CasReclamationBlocker = { code: 'DELETE_UNSUPPORTED' };
    const finalAssessment: CasReclamationSafetyAssessment = {
      ...assessment,
      eligible: false,
      blockers: [...assessment.blockers, blocker],
    };
    return {
      sha256: input.sha256,
      deleted: false,
      status: 'unsupported',
      blockers: finalAssessment.blockers,
      references: assessment.references,
      assessment: finalAssessment,
    };
  }

  const deleteResult = await deleteBySha256.call(input.cas, input.sha256);
  if (deleteResult.status === 'deleted') {
    return {
      sha256: input.sha256,
      deleted: true,
      status: 'deleted',
      blockers: [],
      references: [],
      assessment,
      delete_result: deleteResult,
    };
  }
  if (deleteResult.status === 'locked') {
    const blocker: CasReclamationBlocker =
      deleteResult.reason === 'legal_hold' && deleteResult.retention
        ? { code: 'WORM_LEGAL_HOLD', retention: deleteResult.retention }
        : deleteResult.reason === 'retention_active' && deleteResult.retention
          ? { code: 'WORM_RETENTION_ACTIVE', retention: deleteResult.retention }
          : {
              code: 'WORM_RETENTION_UNVERIFIABLE',
              detail: `Store rejected deletion: ${deleteResult.reason}.`,
            };
    const finalAssessment: CasReclamationSafetyAssessment = {
      ...assessment,
      eligible: false,
      blockers: [...assessment.blockers, blocker],
    };
    return {
      sha256: input.sha256,
      deleted: false,
      status: 'locked',
      blockers: finalAssessment.blockers,
      references: assessment.references,
      assessment: finalAssessment,
      delete_result: deleteResult,
    };
  }
  if (deleteResult.status === 'unsupported') {
    const blocker: CasReclamationBlocker = { code: 'DELETE_UNSUPPORTED' };
    const finalAssessment: CasReclamationSafetyAssessment = {
      ...assessment,
      eligible: false,
      blockers: [...assessment.blockers, blocker],
    };
    return {
      sha256: input.sha256,
      deleted: false,
      status: 'unsupported',
      blockers: finalAssessment.blockers,
      references: assessment.references,
      assessment: finalAssessment,
      delete_result: deleteResult,
    };
  }
  return {
    sha256: input.sha256,
    deleted: false,
    status: deleteResult.status,
    blockers: [],
    references: [],
    assessment,
    delete_result: deleteResult,
  };
}

function projectInternalNodeProperties(node: GraphNode): Record<string, unknown> {
  if (node.entity_type !== 'GC_JOB') return node.properties;
  const internalKeys = ['pending_execution_snapshot', 'pending_reclamation', 'pending_reclamation_approval'];
  if (!internalKeys.some((key) => Object.prototype.hasOwnProperty.call(node.properties, key))) {
    return node.properties;
  }
  const projected = { ...node.properties };
  for (const key of internalKeys) delete projected[key];
  return projected;
}

function normalizeGraphSources(source: CasGraphSource): readonly GraphStore[] {
  return Array.isArray(source) ? source : [source as GraphStore];
}

function collectPropertyReferences(
  value: unknown,
  sha256: string,
  path: string,
  onMatch: (path: string) => void,
  seen: WeakSet<object> = new WeakSet(),
  depth = 0,
): void {
  if (depth > MAX_REFERENCE_SCAN_DEPTH) {
    // Fail closed: an unreadable/too-deep subtree could contain a reference.
    onMatch(`${path}.<depth_limit_exceeded>`);
    return;
  }
  if (typeof value === 'string') {
    if (value.includes(sha256)) onMatch(path);
    return;
  }
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      collectPropertyReferences(
        value[index],
        sha256,
        `${path}[${index}]`,
        onMatch,
        seen,
        depth + 1,
      );
    }
    return;
  }
  if (value === null || typeof value !== 'object') return;
  if (seen.has(value)) {
    onMatch(`${path}.<cycle_detected>`);
    return;
  }
  seen.add(value);
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    collectPropertyReferences(
      nested,
      sha256,
      `${path}.${key}`,
      onMatch,
      seen,
      depth + 1,
    );
  }
  seen.delete(value);
}
