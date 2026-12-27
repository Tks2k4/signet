import { createHash } from 'node:crypto';

import type { ArtifactStore } from '../../../domain/signet/db/graph/freeform/registry/artifact-store.js';
import type { GraphNode, GraphStore } from '../../../domain/signet/db/graph/freeform/registry/graph-store.js';
import {
  artifactBlobUrn,
  artifactManifestUrn,
  commitUrn,
  gcJobExecutionUrn,
  gcJobUrn,
  pointerHistoryUrn,
  refUrn,
  retentionRootUrn,
  tagUrn,
  workspaceUrn,
} from '../../../domain/signet/db/graph/freeform/registry/urn.js';
import { TimeAwareRegistryError } from '../errors/time-aware-registry-error.js';
import type {
  CreateResult,
  DraftWorkspaceFromRefInput,
  TimeAwareCommitDetails,
  TimeAwareArtifactBlobInput,
  TimeAwareArtifactManifestDetails,
  TimeAwareGcJobDetails,
  TimeAwareGcJobExecutions,
  TimeAwareGcJobReplanInput,
  TimeAwareGcJobReplanResult,
  TimeAwareCommitInput,
  TimeAwareGcPlanBlocker,
  TimeAwareGcPlanItem,
  TimeAwareGcPlanPreview,
  TimeAwareGcPlanReason,
  TimeAwareGcJobInput,
  TimeAwareManifestInput,
  TimeAwareRefDetails,
  TimeAwareRefHistory,
  TimeAwareRefInput,
  TimeAwareRefMoveInput,
  TimeAwareRefMoveResult,
  TimeAwareRegistry,
  TimeAwareRetentionRootAnalysis,
  TimeAwareRetentionRootInput,
  TimeAwareSummary,
  TimeAwareTagDetails,
  TimeAwareTagInput,
  TimeAwareTemporalQuery,
  TimeAwareWorkspaceDetails,
  TimeAwareWorkspaceHistory,
  TimeAwareWorkspaceInput,
  TimeAwareWorkspaceStatus,
  TimeAwareWorkspaceTransitionInput,
  TimeAwareWorkspaceTransitionResult,
} from '../ports/time-aware-registry.js';

export class DefaultTimeAwareRegistry implements TimeAwareRegistry {
  constructor(
    private readonly deps: {
      graph: GraphStore;
      cas: ArtifactStore;
    },
  ) {}

  private async findGcJobNodeByUrn(urn: string): Promise<GraphNode | null> {
    const prefix = 'urn:sg:gc-job:';
    if (!urn.startsWith(prefix)) return await this.deps.graph.getNode(urn);
    const segment = urn.slice(prefix.length);
    if (hasLoneSurrogate(segment)) return null;
    let decoded: string | null = null;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      decoded = null;
    }
    let expectedId = segment;
    if (decoded !== null && !hasLoneSurrogate(decoded)) {
      try {
        if (gcJobUrn(decoded) === urn) expectedId = decoded;
      } catch {
        // Keep the raw segment as the expected id on encoding failure.
      }
    }
    if (hasLoneSurrogate(expectedId)) return null;
    const direct = await this.deps.graph.getNode(urn);
    if (
      direct &&
      direct.entity_type === 'GC_JOB' &&
      direct.properties['job_id'] === expectedId
    ) {
      return direct;
    }
    const legacyUrn = `${prefix}${expectedId}`;
    if (legacyUrn === urn) return null;
    try {
      const legacy = await this.deps.graph.getNode(legacyUrn);
      return legacy &&
        legacy.entity_type === 'GC_JOB' &&
        legacy.properties['job_id'] === expectedId
        ? legacy
        : null;
    } catch {
      return null;
    }
  }

  private async findGcJobNodeById(jobId: string): Promise<GraphNode | null> {
    if (hasLoneSurrogate(jobId)) return null;
    let canonicalUrn: string | null = null;
    try {
      canonicalUrn = gcJobUrn(jobId);
    } catch {
      canonicalUrn = null;
    }
    if (canonicalUrn !== null) {
      const direct = await this.deps.graph.getNode(canonicalUrn);
      if (
        direct &&
        direct.entity_type === 'GC_JOB' &&
        direct.properties['job_id'] === jobId
      ) {
        return direct;
      }
    }
    const legacyUrn = `urn:sg:gc-job:${jobId}`;
    if (legacyUrn === canonicalUrn) return null;
    try {
      const legacy = await this.deps.graph.getNode(legacyUrn);
      return legacy &&
        legacy.entity_type === 'GC_JOB' &&
        legacy.properties['job_id'] === jobId
        ? legacy
        : null;
    } catch {
      return null;
    }
  }

  async createCommit(input: TimeAwareCommitInput): Promise<CreateResult<TimeAwareSummary>> {
    const urn = commitUrn(input.commit_id);
    const existing = await this.deps.graph.getNode(urn);
    const expected_parent_urns = input.parent_commit_urns ?? [];
    const expected_manifest_urns = input.manifest_urns ?? [];
    const props = {
      commit_id: input.commit_id,
      author: input.author,
      message: input.message,
      ...(input.ontology_version ? { ontology_version: input.ontology_version } : {}),
      ...(input.validation_rules_version ? { validation_rules_version: input.validation_rules_version } : {}),
      ...(input.transaction_time ? { transaction_time: input.transaction_time } : {}),
      ...(input.valid_from ? { valid_from: input.valid_from } : {}),
      ...(input.valid_to ? { valid_to: input.valid_to } : {}),
    };

    if (existing) {
      if (
        sameProperties(existing.properties, props) &&
        (await this.matchesOutgoingTargets(urn, 'sg:parentCommit', expected_parent_urns)) &&
        (await this.matchesOutgoingTargets(urn, 'sg:includesManifest', expected_manifest_urns))
      ) {
        return { value: toSummary(existing), created: false };
      }
      throw new TimeAwareRegistryError('COMMIT_CREATE_CONFLICT', 'Commit already exists with different state.');
    }

    await this.deps.graph.upsertNode({
      urn,
      entity_type: 'COMMIT',
      properties: props,
    });
    for (const parent of expected_parent_urns) {
      await this.deps.graph.upsertEdge({
        from_urn: urn,
        to_urn: parent,
        predicate: 'sg:parentCommit',
        properties: {},
      });
    }
    for (const manifest_urn of expected_manifest_urns) {
      await this.deps.graph.upsertEdge({
        from_urn: urn,
        to_urn: manifest_urn,
        predicate: 'sg:includesManifest',
        properties: {},
      });
    }
    return { value: requiredSummary(await this.deps.graph.getNode(urn), 'COMMIT_CREATE_FAILED'), created: true };
  }

  async getCommit(input: { commit_urn: string }): Promise<TimeAwareSummary | null> {
    return mapNode(await this.deps.graph.getNode(input.commit_urn));
  }

  async getCommitDetails(input: { commit_urn: string } & TimeAwareTemporalQuery): Promise<TimeAwareCommitDetails | null> {
    const commit = await this.deps.graph.getNode(input.commit_urn);
    if (!commit || !matchesTemporalQuery(commit, input)) return null;

    const manifests = await this.resolveCommitManifests([input.commit_urn]);
    const blobs = await this.resolveManifestBlobs(manifests.map((manifest) => manifest.urn));

    return {
      commit: toSummary(commit),
      parent_commits: await this.resolveTargets(input.commit_urn, 'sg:parentCommit', input),
      child_commits: await this.resolveSources(input.commit_urn, 'sg:parentCommit', 'COMMIT', input),
      manifests,
      blobs,
      refs: await this.resolveSources(input.commit_urn, 'sg:pointsToCommit', 'REF', input),
      tags: await this.resolveSources(input.commit_urn, 'sg:pointsToCommit', 'TAG', input),
      workspaces: await this.resolveSources(input.commit_urn, 'sg:basedOnCommit', 'WORKSPACE', input),
    };
  }

  async listCommits(input?: TimeAwareTemporalQuery): Promise<{ commits: TimeAwareSummary[] }> {
    return { commits: await listType(this.deps.graph, 'COMMIT', input) };
  }

  async createRef(input: TimeAwareRefInput): Promise<CreateResult<TimeAwareSummary>> {
    const urn = refUrn(input.ref_name);
    const temporal = validatedTemporalProperties(input);
    const existing = await this.deps.graph.getNode(urn);
    if (existing) {
      const existingTargets = await this.deps.graph.listEdgesFrom(urn, 'sg:pointsToCommit');
      if (
        existing.entity_type === 'REF' &&
        existing.properties['ref_name'] === input.ref_name &&
        existing.properties['author'] === input.author &&
        existingTargets[0]?.to_urn === input.commit_urn &&
        temporalPropertiesMatch(existing.properties, temporal)
      ) {
        await this.ensureRefHistoryNode({
          refUrn: urn,
          refName: input.ref_name,
          pointerVersion: 1,
          operation: 'create',
          previousTargetUrn: null,
          targetCommitUrn: input.commit_urn,
          author: input.author,
          recordedAt:
            typeof existing.properties['updated_at'] === 'string'
              ? existing.properties['updated_at']
              : nowIso(),
          temporal,
          conflictCode: 'REF_CREATE_CONFLICT',
        });
        return { value: toSummary(existing), created: false };
      }
      throw new TimeAwareRegistryError('REF_CREATE_CONFLICT', 'REF already exists with different state.');
    }

    const recordedAt = nowIso();
    const properties = {
      ref_name: input.ref_name,
      author: input.author,
      updated_at: recordedAt,
      pointer_version: 1,
      ...temporal,
    };
    await this.deps.graph.upsertNode({ urn, entity_type: 'REF', properties });
    await this.deps.graph.upsertEdge({
      from_urn: urn,
      to_urn: input.commit_urn,
      predicate: 'sg:pointsToCommit',
      properties: {},
    });
    await this.ensureRefHistoryNode({
      refUrn: urn,
      refName: input.ref_name,
      pointerVersion: 1,
      operation: 'create',
      previousTargetUrn: null,
      targetCommitUrn: input.commit_urn,
      author: input.author,
      recordedAt,
      temporal,
      conflictCode: 'REF_CREATE_CONFLICT',
    });
    return {
      value: requiredSummary(await this.deps.graph.getNode(urn), 'REF_CREATE_FAILED'),
      created: true,
    };
  }

  async moveRef(input: TimeAwareRefMoveInput): Promise<TimeAwareRefMoveResult> {
    if (!Number.isSafeInteger(input.expected_version) || input.expected_version < 1) {
      throw new TimeAwareRegistryError('REF_MOVE_CONFLICT', 'expected_version must be a positive integer.');
    }
    const urn = refUrn(input.ref_name);
    const temporal = validatedTemporalProperties(input);
    const ref = await this.deps.graph.getNode(urn);
    if (!ref || ref.entity_type !== 'REF') {
      throw new TimeAwareRegistryError('REF_NOT_FOUND', `Ref not found: ${input.ref_name}`);
    }
    const targetCommit = await this.deps.graph.getNode(input.commit_urn);
    if (!targetCommit || targetCommit.entity_type !== 'COMMIT') {
      throw new TimeAwareRegistryError(
        'REF_TARGET_COMMIT_NOT_FOUND',
        `Target commit not found: ${input.commit_urn}`,
      );
    }
    const currentVersion = pointerVersionOf(ref.properties);
    const desiredVersion = input.expected_version + 1;
    const historyUrn = pointerHistoryUrn('ref', input.ref_name, desiredVersion);
    const existingHistory = await this.deps.graph.getNode(historyUrn);

    if (currentVersion === desiredVersion) {
      if (
        !existingHistory ||
        !isMatchingRefHistory(existingHistory, {
          refUrn: urn,
          refName: input.ref_name,
          pointerVersion: desiredVersion,
          targetCommitUrn: input.commit_urn,
          author: input.author,
          temporal,
          requireMoveOperation: true,
        })
      ) {
        throw new TimeAwareRegistryError(
          'REF_MOVE_CONFLICT',
          'REF already advanced with different state.',
        );
      }
      // Never rewrite ref node properties here: a concurrent newer move may
      // already have advanced the pointer past desiredVersion.
      const settled = await this.reconcileRefPointers(urn, input.ref_name);
      if (!settled || pointerVersionOf(settled.properties) !== desiredVersion) {
        throw new TimeAwareRegistryError(
          'REF_MOVE_CONFLICT',
          'REF advanced concurrently with different state.',
        );
      }
      return {
        value: toSummary(settled),
        moved: false,
        pointer_version: desiredVersion,
        history_entry: toSummary(existingHistory),
      };
    }

    if (currentVersion !== input.expected_version) {
      throw new TimeAwareRegistryError(
        'REF_MOVE_CONFLICT',
        `REF version conflict: expected ${input.expected_version}, found ${currentVersion}.`,
      );
    }

    const currentHistory = await this.pointerHistoryForVersion(
      urn,
      input.ref_name,
      currentVersion,
    );
    if (currentHistory) {
      // Re-link the current immutable snapshot if an earlier crash landed
      // between snapshot allocation and edge linking.
      await this.deps.graph.upsertEdge({
        from_urn: urn,
        to_urn: currentHistory.urn,
        predicate: 'sg:hasPointerHistory',
        properties: {},
      });
    }
    const edgeTarget = await this.currentRefTarget(urn);
    // Version-1 edge state is authoritative for legacy refs so a corrupted
    // pre-existing baseline snapshot is rejected by ensureRefHistoryNode.
    const currentTarget =
      currentVersion === 1
        ? edgeTarget ?? currentHistory?.targetUrn ?? null
        : currentHistory?.targetUrn ?? edgeTarget;

    if (currentVersion === 1 && currentTarget !== null) {
      const recordedAt =
        typeof ref.properties['updated_at'] === 'string' ? ref.properties['updated_at'] : nowIso();
      await this.ensureRefHistoryNode({
        refUrn: urn,
        refName: input.ref_name,
        pointerVersion: 1,
        operation: 'baseline',
        previousTargetUrn: null,
        targetCommitUrn: currentTarget,
        author: typeof ref.properties['author'] === 'string' ? ref.properties['author'] : 'unknown',
        recordedAt,
        temporal: existingTemporalProperties(ref.properties),
        conflictCode: 'REF_MOVE_CONFLICT',
      });
    }

    let historyEntry: GraphNode | null = existingHistory;
    if (historyEntry !== null) {
      if (
        !isMatchingRefHistory(historyEntry, {
          refUrn: urn,
          refName: input.ref_name,
          pointerVersion: desiredVersion,
          targetCommitUrn: input.commit_urn,
          author: input.author,
          temporal,
          requireMoveOperation: true,
          previousTargetUrn: currentTarget,
        })
      ) {
        throw new TimeAwareRegistryError(
          'REF_MOVE_CONFLICT',
          'REF move history conflicts with an existing transition.',
        );
      }
    } else {
      const recordedAt = nowIso();
      const properties = {
        pointer_kind: 'REF',
        pointer_urn: urn,
        pointer_name: input.ref_name,
        pointer_version: desiredVersion,
        operation: 'move',
        previous_target_urn: currentTarget,
        target_commit_urn: input.commit_urn,
        author: input.author,
        recorded_at: recordedAt,
        ...temporal,
      };
      const allocation = await this.deps.graph.insertNodeIfAbsent({
        urn: historyUrn,
        entity_type: 'POINTER_HISTORY',
        properties,
      });
      if (!allocation.created) {
        if (
          !isMatchingRefHistory(allocation.node, {
            refUrn: urn,
            refName: input.ref_name,
            pointerVersion: desiredVersion,
            targetCommitUrn: input.commit_urn,
            author: input.author,
            temporal,
            requireMoveOperation: true,
            previousTargetUrn: currentTarget,
          })
        ) {
          throw new TimeAwareRegistryError(
            'REF_MOVE_CONFLICT',
            'REF move history conflicts with an existing transition.',
          );
        }
      }
      historyEntry = allocation.node;
    }
    if (historyEntry === null) {
      throw new TimeAwareRegistryError('REF_MOVE_FAILED', 'REF move history could not be materialized.');
    }

    const nextProperties = refMoveProperties(ref, input.ref_name, historyEntry, desiredVersion);
    const cas = await this.deps.graph.replaceNodeIfUnchanged(
      { urn, entity_type: 'REF', properties: nextProperties },
      { entity_type: 'REF', properties: ref.properties },
    );
    if (!cas.updated) {
      const current = cas.node ?? (await this.deps.graph.getNode(urn));
      if (
        current &&
        current.entity_type === 'REF' &&
        pointerVersionOf(current.properties) === desiredVersion &&
        isMatchingRefHistory(historyEntry, {
          refUrn: urn,
          refName: input.ref_name,
          pointerVersion: desiredVersion,
          targetCommitUrn: input.commit_urn,
          author: input.author,
          temporal,
          requireMoveOperation: true,
        })
      ) {
        const settled = await this.reconcileRefPointers(urn, input.ref_name);
        if (settled && pointerVersionOf(settled.properties) === desiredVersion) {
          return {
            value: toSummary(settled),
            moved: false,
            pointer_version: desiredVersion,
            history_entry: toSummary(historyEntry),
          };
        }
      }
      throw new TimeAwareRegistryError(
        'REF_MOVE_CONFLICT',
        'REF changed concurrently while applying the move.',
      );
    }

    const settled = await this.reconcileRefPointers(urn, input.ref_name);
    if (!settled || pointerVersionOf(settled.properties) !== desiredVersion) {
      throw new TimeAwareRegistryError(
        'REF_MOVE_CONFLICT',
        'REF advanced concurrently with different state.',
      );
    }
    return {
      value: toSummary(settled),
      moved: true,
      pointer_version: desiredVersion,
      history_entry: toSummary(historyEntry),
    };
  }

  async getRef(input: { ref_urn: string }): Promise<TimeAwareSummary | null> {
    return mapNode(await this.deps.graph.getNode(input.ref_urn));
  }

  async getRefDetails(input: { ref_urn: string } & TimeAwareTemporalQuery): Promise<TimeAwareRefDetails | null> {
    const ref = await this.deps.graph.getNode(input.ref_urn);
    if (!ref || !matchesTemporalQuery(ref, input)) return null;

    const detailTarget = await this.resolveDetailTarget(input.ref_urn, 'sg:pointsToCommit', input);
    if (!detailTarget) return null;

    return {
      ref: toSummary(ref),
      target_commit: detailTarget.target,
      target_commit_parents: detailTarget.parents,
    };
  }

  async getRefHistory(
    input: { ref_urn: string } & TimeAwareTemporalQuery,
  ): Promise<TimeAwareRefHistory | null> {
    const ref = await this.deps.graph.getNode(input.ref_urn);
    if (!ref || ref.entity_type !== 'REF') return null;
    const edges = await this.deps.graph.listEdgesFrom(ref.urn, 'sg:hasPointerHistory');
    const history: TimeAwareSummary[] = [];
    for (const edge of edges) {
      const node = await this.deps.graph.getNode(edge.to_urn);
      if (
        !node ||
        node.entity_type !== 'POINTER_HISTORY' ||
        node.properties['pointer_kind'] !== 'REF' ||
        node.properties['pointer_urn'] !== ref.urn ||
        !matchesTemporalProperties(node.properties, input)
      ) {
        continue;
      }
      const targetUrn = node.properties['target_commit_urn'];
      if (typeof targetUrn !== 'string') continue;
      const target = await this.deps.graph.getNode(targetUrn);
      if (!target || !matchesTemporalQuery(target, input)) continue;
      history.push(toSummary(node));
    }
    history.sort((left, right) => {
      const leftVersion = pointerVersionOf(left.properties);
      const rightVersion = pointerVersionOf(right.properties);
      return leftVersion - rightVersion || left.urn.localeCompare(right.urn);
    });
    return {
      ref: toSummary(ref),
      pointer_version: pointerVersionOf(ref.properties),
      history,
    };
  }

  async listRefs(input?: { commit_urn?: string } & TimeAwareTemporalQuery): Promise<{ refs: TimeAwareSummary[] }> {
    return { refs: await this.listPointersToCommit('REF', 'sg:pointsToCommit', input?.commit_urn, input) };
  }

  async createTag(input: TimeAwareTagInput): Promise<CreateResult<TimeAwareSummary>> {
    const urn = tagUrn(input.tag_name);
    const temporal = validatedTemporalProperties(input);
    return await this.upsertPointingNode({
      urn,
      entity_type: 'TAG',
      properties: {
        tag_name: input.tag_name,
        author: input.author,
        ...(input.immutable_reason ? { immutable_reason: input.immutable_reason } : {}),
        ...temporal,
      },
      target_urn: input.commit_urn,
      predicate: 'sg:pointsToCommit',
      conflictCode: 'TAG_CREATE_CONFLICT',
      createdCode: 'TAG_CREATE_FAILED',
    });
  }

  async getTag(input: { tag_urn: string }): Promise<TimeAwareSummary | null> {
    return mapNode(await this.deps.graph.getNode(input.tag_urn));
  }

  async getTagDetails(input: { tag_urn: string } & TimeAwareTemporalQuery): Promise<TimeAwareTagDetails | null> {
    const tag = await this.deps.graph.getNode(input.tag_urn);
    if (!tag || !matchesTemporalQuery(tag, input)) return null;

    const detailTarget = await this.resolveDetailTarget(input.tag_urn, 'sg:pointsToCommit', input);
    if (!detailTarget) return null;

    return {
      tag: toSummary(tag),
      target_commit: detailTarget.target,
      target_commit_parents: detailTarget.parents,
    };
  }

  async listTags(input?: { commit_urn?: string } & TimeAwareTemporalQuery): Promise<{ tags: TimeAwareSummary[] }> {
    return { tags: await this.listPointersToCommit('TAG', 'sg:pointsToCommit', input?.commit_urn, input) };
  }

  async createWorkspace(input: TimeAwareWorkspaceInput): Promise<CreateResult<TimeAwareSummary>> {
    const urn = workspaceUrn(input.workspace_id);
    const temporal = validatedTemporalProperties(input);
    const existing = await this.deps.graph.getNode(urn);
    if (existing) {
      const existingEdges = await this.deps.graph.listEdgesFrom(urn, 'sg:basedOnCommit');
      const matches =
        existing.entity_type === 'WORKSPACE' &&
        existing.properties['workspace_id'] === input.workspace_id &&
        existing.properties['owner'] === input.owner &&
        optionalPropertyMatches(existing.properties, 'expires_at', input.expires_at) &&
        optionalPropertyMatches(existing.properties, 'promotion_path', input.promotion_path) &&
        temporalPropertiesMatch(existing.properties, temporal) &&
        workspaceStatusOf(existing.properties) === 'active' &&
        pointerVersionOf(existing.properties) === 1 &&
        existingEdges.length === 1 &&
        existingEdges[0]?.to_urn === input.base_commit_urn;
      if (matches) {
        const recordedAt =
          typeof existing.properties['updated_at'] === 'string'
            ? existing.properties['updated_at']
            : nowIso();
        await this.ensureWorkspaceHistoryNode({
          workspaceUrn: urn,
          workspaceId: input.workspace_id,
          pointerVersion: 1,
          operation:
            existing.properties['pointer_version'] === undefined ? 'baseline' : 'create',
          previousTargetUrn: null,
          targetCommitUrn: input.base_commit_urn,
          previousStatus: null,
          status: 'active',
          promotionPath: input.promotion_path,
          author: input.owner,
          recordedAt,
          temporal: existingTemporalProperties(existing.properties),
          conflictCode: 'WORKSPACE_CREATE_CONFLICT',
        });
        return { value: toSummary(existing), created: false };
      }
      throw new TimeAwareRegistryError(
        'WORKSPACE_CREATE_CONFLICT',
        'WORKSPACE already exists with different state.',
      );
    }

    const recordedAt = nowIso();
    const properties = {
      workspace_id: input.workspace_id,
      owner: input.owner,
      ...(input.expires_at ? { expires_at: input.expires_at } : {}),
      ...(input.promotion_path ? { promotion_path: input.promotion_path } : {}),
      status: 'active',
      pointer_version: 1,
      updated_at: recordedAt,
      ...temporal,
    };
    await this.deps.graph.upsertNode({ urn, entity_type: 'WORKSPACE', properties });
    await this.deps.graph.upsertEdge({
      from_urn: urn,
      to_urn: input.base_commit_urn,
      predicate: 'sg:basedOnCommit',
      properties: {},
    });
    await this.ensureWorkspaceHistoryNode({
      workspaceUrn: urn,
      workspaceId: input.workspace_id,
      pointerVersion: 1,
      operation: 'create',
      previousTargetUrn: null,
      targetCommitUrn: input.base_commit_urn,
      previousStatus: null,
      status: 'active',
      promotionPath: input.promotion_path,
      author: input.owner,
      recordedAt,
      temporal,
      conflictCode: 'WORKSPACE_CREATE_CONFLICT',
    });
    return {
      value: requiredSummary(await this.deps.graph.getNode(urn), 'WORKSPACE_CREATE_FAILED'),
      created: true,
    };
  }

  async createDraftWorkspaceFromRef(input: DraftWorkspaceFromRefInput): Promise<CreateResult<TimeAwareSummary>> {
    const temporal = validatedTemporalProperties(input);
    const ref = await this.deps.graph.getNode(refUrn(input.ref_name));
    if (!ref) {
      throw new TimeAwareRegistryError('REF_NOT_FOUND', `Ref not found: ${input.ref_name}`);
    }
    const edges = await this.deps.graph.listEdgesFrom(ref.urn, 'sg:pointsToCommit');
    const commit = edges[0]?.to_urn;
    if (!commit) {
      throw new TimeAwareRegistryError('REF_TARGET_NOT_FOUND', `Ref has no target commit: ${input.ref_name}`);
    }
    return await this.createWorkspace({
      workspace_id: input.workspace_id,
      base_commit_urn: commit,
      owner: input.owner,
      ...(input.expires_at ? { expires_at: input.expires_at } : {}),
      ...(input.promotion_path ? { promotion_path: input.promotion_path } : {}),
      ...temporal,
    });
  }

  async getWorkspace(input: { workspace_urn: string }): Promise<TimeAwareSummary | null> {
    return mapNode(await this.deps.graph.getNode(input.workspace_urn));
  }

  async getWorkspaceDetails(input: { workspace_urn: string } & TimeAwareTemporalQuery): Promise<TimeAwareWorkspaceDetails | null> {
    const workspace = await this.deps.graph.getNode(input.workspace_urn);
    if (!workspace || !matchesTemporalQuery(workspace, input)) return null;

    const detailTarget = await this.resolveDetailTarget(
      input.workspace_urn,
      'sg:basedOnCommit',
      input,
    );
    if (!detailTarget) return null;

    return {
      workspace: toSummary(workspace),
      base_commit: detailTarget.target,
      base_commit_parents: detailTarget.parents,
    };
  }

  async getWorkspaceHistory(
    input: { workspace_urn: string } & TimeAwareTemporalQuery,
  ): Promise<TimeAwareWorkspaceHistory | null> {
    const workspace = await this.deps.graph.getNode(input.workspace_urn);
    if (!workspace || workspace.entity_type !== 'WORKSPACE') return null;
    const edges = await this.deps.graph.listEdgesFrom(workspace.urn, 'sg:hasPointerHistory');
    const history: TimeAwareSummary[] = [];
    for (const edge of edges) {
      const node = await this.deps.graph.getNode(edge.to_urn);
      if (
        !node ||
        node.entity_type !== 'POINTER_HISTORY' ||
        node.properties['pointer_kind'] !== 'WORKSPACE' ||
        node.properties['pointer_urn'] !== workspace.urn ||
        !matchesTemporalProperties(node.properties, input)
      ) {
        continue;
      }
      const targetUrn = node.properties['target_commit_urn'];
      if (typeof targetUrn !== 'string') continue;
      const target = await this.deps.graph.getNode(targetUrn);
      if (!target || !matchesTemporalQuery(target, input)) continue;
      history.push(toSummary(node));
    }
    history.sort((left, right) => {
      const leftVersion = pointerVersionOf(left.properties);
      const rightVersion = pointerVersionOf(right.properties);
      return leftVersion - rightVersion || left.urn.localeCompare(right.urn);
    });
    return {
      workspace: toSummary(workspace),
      pointer_version: pointerVersionOf(workspace.properties),
      history,
    };
  }

  async listWorkspaces(input?: { base_commit_urn?: string } & TimeAwareTemporalQuery): Promise<{ workspaces: TimeAwareSummary[] }> {
    return {
      workspaces: await this.listPointersToCommit('WORKSPACE', 'sg:basedOnCommit', input?.base_commit_urn, input),
    };
  }

  async transitionWorkspace(
    input: TimeAwareWorkspaceTransitionInput,
  ): Promise<TimeAwareWorkspaceTransitionResult> {
    if (!Number.isSafeInteger(input.expected_version) || input.expected_version < 1) {
      throw new TimeAwareRegistryError(
        'WORKSPACE_LIFECYCLE_CONFLICT',
        'expected_version must be a positive integer.',
      );
    }
    if (
      input.status !== 'active' &&
      input.status !== 'promoted' &&
      input.status !== 'abandoned'
    ) {
      throw new TimeAwareRegistryError(
        'WORKSPACE_LIFECYCLE_CONFLICT',
        `Unsupported workspace lifecycle status: ${String(input.status)}.`,
      );
    }
    const temporal = validatedTemporalProperties(input);
    const urn = workspaceUrn(input.workspace_id);
    const workspace = await this.deps.graph.getNode(urn);
    if (!workspace || workspace.entity_type !== 'WORKSPACE') {
      throw new TimeAwareRegistryError(
        'WORKSPACE_NOT_FOUND',
        `Workspace not found: ${input.workspace_id}`,
      );
    }
    const baseEdges = await this.deps.graph.listEdgesFrom(urn, 'sg:basedOnCommit');
    const baseCommitUrn = baseEdges.length === 1 ? baseEdges[0]?.to_urn : undefined;
    if (!baseCommitUrn) {
      throw new TimeAwareRegistryError(
        'WORKSPACE_LIFECYCLE_CONFLICT',
        'Workspace must have exactly one base commit before transitioning lifecycle.',
      );
    }
    const currentVersion = pointerVersionOf(workspace.properties);
    const rawCurrentStatus = workspaceStatusOf(workspace.properties);
    if (
      rawCurrentStatus !== 'active' &&
      rawCurrentStatus !== 'promoted' &&
      rawCurrentStatus !== 'abandoned'
    ) {
      throw new TimeAwareRegistryError(
        'WORKSPACE_LIFECYCLE_CONFLICT',
        `Workspace has an invalid lifecycle status: ${String(rawCurrentStatus)}.`,
      );
    }
    const currentStatus: TimeAwareWorkspaceStatus =
      rawCurrentStatus === 'promoted' || rawCurrentStatus === 'abandoned'
        ? rawCurrentStatus
        : 'active';
    const desiredVersion = input.expected_version + 1;
    const historyUrn = pointerHistoryUrn('workspace', input.workspace_id, desiredVersion);
    const existingHistory = await this.deps.graph.getNode(historyUrn);
    const existingPromotionPath =
      typeof workspace.properties['promotion_path'] === 'string'
        ? workspace.properties['promotion_path']
        : undefined;
    const resultPromotionPath = input.promotion_path ?? existingPromotionPath;
    const previousStatusForVersion = async (version: number): Promise<TimeAwareWorkspaceStatus> => {
      if (version <= 1) return 'active';
      const prior = await this.deps.graph.getNode(
        pointerHistoryUrn('workspace', input.workspace_id, version),
      );
      const priorStatus = prior?.properties['status'];
      return priorStatus === 'promoted' || priorStatus === 'abandoned' || priorStatus === 'active'
        ? priorStatus
        : 'active';
    };

    if (currentVersion === desiredVersion) {
      const expectedPreviousStatus = await previousStatusForVersion(input.expected_version);
      if (
        !existingHistory ||
        !isMatchingWorkspaceHistory(existingHistory, {
          workspaceUrn: urn,
          workspaceId: input.workspace_id,
          pointerVersion: desiredVersion,
          operation: 'transition',
          previousTargetUrn: baseCommitUrn,
          targetCommitUrn: baseCommitUrn,
          previousStatus: expectedPreviousStatus,
          status: input.status,
          promotionPath: resultPromotionPath,
          author: input.author,
          temporal,
        })
      ) {
        throw new TimeAwareRegistryError(
          'WORKSPACE_LIFECYCLE_CONFLICT',
          'WORKSPACE already advanced with different state.',
        );
      }
      await this.validateWorkspaceHistoryChainForReplay({
        workspaceUrn: urn,
        workspaceId: input.workspace_id,
        baseCommitUrn,
        currentVersion: desiredVersion,
        currentStatus: input.status,
        owner:
          typeof workspace.properties['owner'] === 'string'
            ? workspace.properties['owner']
            : undefined,
      });
      const settled = await this.reconcileWorkspaceHistory(urn, input.workspace_id);
      if (
        !settled ||
        pointerVersionOf(settled.properties) !== desiredVersion ||
        workspaceStatusOf(settled.properties) !== input.status
      ) {
        throw new TimeAwareRegistryError(
          'WORKSPACE_LIFECYCLE_CONFLICT',
          'WORKSPACE advanced concurrently with different state.',
        );
      }
      return {
        value: toSummary(settled),
        changed: false,
        pointer_version: desiredVersion,
        history_entry: toSummary(existingHistory),
      };
    }

    if (currentVersion !== input.expected_version) {
      throw new TimeAwareRegistryError(
        'WORKSPACE_LIFECYCLE_CONFLICT',
        `WORKSPACE version conflict: expected ${input.expected_version}, found ${currentVersion}.`,
      );
    }
    if (currentStatus !== 'active') {
      throw new TimeAwareRegistryError(
        'WORKSPACE_LIFECYCLE_CONFLICT',
        `WORKSPACE lifecycle is terminal (${currentStatus}).`,
      );
    }
    if (input.status === currentStatus) {
      throw new TimeAwareRegistryError(
        'WORKSPACE_LIFECYCLE_CONFLICT',
        `WORKSPACE is already ${currentStatus}.`,
      );
    }

    await this.ensureCurrentWorkspaceHistory({
      workspace,
      workspaceUrn: urn,
      workspaceId: input.workspace_id,
      baseCommitUrn,
      currentVersion,
      currentStatus,
    });

    let historyEntry: GraphNode | null = existingHistory;
    const expectedTransition = {
      workspaceUrn: urn,
      workspaceId: input.workspace_id,
      pointerVersion: desiredVersion,
      operation: 'transition' as const,
      previousTargetUrn: baseCommitUrn,
      targetCommitUrn: baseCommitUrn,
      previousStatus: currentStatus,
      status: input.status,
      promotionPath: resultPromotionPath,
      author: input.author,
      temporal,
    };
    if (historyEntry !== null) {
      if (!isMatchingWorkspaceHistory(historyEntry, expectedTransition)) {
        throw new TimeAwareRegistryError(
          'WORKSPACE_LIFECYCLE_CONFLICT',
          'WORKSPACE lifecycle history conflicts with an existing transition.',
        );
      }
    } else {
      const recordedAt = nowIso();
      const properties = {
        pointer_kind: 'WORKSPACE',
        pointer_urn: urn,
        pointer_name: input.workspace_id,
        pointer_version: desiredVersion,
        operation: 'transition',
        previous_target_urn: baseCommitUrn,
        target_commit_urn: baseCommitUrn,
        previous_status: currentStatus,
        status: input.status,
        promotion_path: resultPromotionPath ?? null,
        author: input.author,
        recorded_at: recordedAt,
        ...temporal,
      };
      const allocation = await this.deps.graph.insertNodeIfAbsent({
        urn: historyUrn,
        entity_type: 'POINTER_HISTORY',
        properties,
      });
      if (
        !allocation.created &&
        !isMatchingWorkspaceHistory(allocation.node, expectedTransition)
      ) {
        throw new TimeAwareRegistryError(
          'WORKSPACE_LIFECYCLE_CONFLICT',
          'WORKSPACE lifecycle history conflicts with an existing transition.',
        );
      }
      historyEntry = allocation.node;
    }
    if (historyEntry === null) {
      throw new TimeAwareRegistryError(
        'WORKSPACE_LIFECYCLE_FAILED',
        'WORKSPACE lifecycle history could not be materialized.',
      );
    }

    const nextProperties = workspaceTransitionProperties(
      workspace,
      input.promotion_path,
      historyEntry,
      desiredVersion,
      input.status,
    );
    const cas = await this.deps.graph.replaceNodeIfUnchanged(
      { urn, entity_type: 'WORKSPACE', properties: nextProperties },
      { entity_type: 'WORKSPACE', properties: workspace.properties },
    );
    if (!cas.updated) {
      const current = cas.node ?? (await this.deps.graph.getNode(urn));
      if (
        current &&
        current.entity_type === 'WORKSPACE' &&
        pointerVersionOf(current.properties) === desiredVersion &&
        workspaceStatusOf(current.properties) === input.status &&
        isMatchingWorkspaceHistory(historyEntry, expectedTransition)
      ) {
        const settled = await this.reconcileWorkspaceHistory(urn, input.workspace_id);
        if (
          settled &&
          pointerVersionOf(settled.properties) === desiredVersion &&
          workspaceStatusOf(settled.properties) === input.status
        ) {
          return {
            value: toSummary(settled),
            changed: false,
            pointer_version: desiredVersion,
            history_entry: toSummary(historyEntry),
          };
        }
      }
      throw new TimeAwareRegistryError(
        'WORKSPACE_LIFECYCLE_CONFLICT',
        'WORKSPACE changed concurrently while applying the lifecycle transition.',
      );
    }

    const settled = await this.reconcileWorkspaceHistory(urn, input.workspace_id);
    if (
      !settled ||
      pointerVersionOf(settled.properties) !== desiredVersion ||
      workspaceStatusOf(settled.properties) !== input.status
    ) {
      throw new TimeAwareRegistryError(
        'WORKSPACE_LIFECYCLE_CONFLICT',
        'WORKSPACE advanced concurrently with different state.',
      );
    }
    return {
      value: toSummary(settled),
      changed: true,
      pointer_version: desiredVersion,
      history_entry: toSummary(historyEntry),
    };
  }

  async createArtifactManifest(input: TimeAwareManifestInput): Promise<CreateResult<TimeAwareSummary>> {
    const urn = artifactManifestUrn(input.manifest_id);
    const existing = await this.deps.graph.getNode(urn);
    if (existing) {
      return { value: toSummary(existing), created: false };
    }

    await this.deps.graph.upsertNode({
      urn,
      entity_type: 'ARTIFACT_MANIFEST',
      properties: {
        manifest_id: input.manifest_id,
        author: input.author,
        created_at: nowIso(),
      },
    });

    for (const blob of input.artifact_blobs) {
      const blobRecord = await this.persistBlob(blob);
      const blobUrn = artifactBlobUrn(blobRecord.sha256);
      await this.deps.graph.upsertNode({
        urn: blobUrn,
        entity_type: 'ARTIFACT_BLOB',
        properties: {
          sha256: blobRecord.sha256,
          size_bytes: blobRecord.size_bytes,
          ...(blobRecord.media_type ? { media_type: blobRecord.media_type } : {}),
          ...(blobRecord.original_path ? { original_path: blobRecord.original_path } : {}),
        },
      });
      await this.deps.graph.upsertEdge({
        from_urn: urn,
        to_urn: blobUrn,
        predicate: 'sg:containsBlob',
        properties: {},
      });
    }

    return { value: requiredSummary(await this.deps.graph.getNode(urn), 'MANIFEST_CREATE_FAILED'), created: true };
  }

  async getArtifactManifest(input: { manifest_urn: string }): Promise<TimeAwareSummary | null> {
    return mapNode(await this.deps.graph.getNode(input.manifest_urn));
  }

  async getArtifactManifestDetails(
    input: { manifest_urn: string },
  ): Promise<TimeAwareArtifactManifestDetails | null> {
    const manifest = await this.deps.graph.getNode(input.manifest_urn);
    if (!manifest || manifest.entity_type !== 'ARTIFACT_MANIFEST') return null;
    const blobs = await this.resolveTypedTargets(
      manifest.urn,
      'sg:containsBlob',
      'ARTIFACT_BLOB',
    );
    const included_by_commits = await this.resolveSources(
      manifest.urn,
      'sg:includesManifest',
      'COMMIT',
    );
    return {
      manifest: toSummary(manifest),
      blobs,
      included_by_commits,
    };
  }

  async listArtifactManifests(): Promise<{ manifests: TimeAwareSummary[] }> {
    return { manifests: await listType(this.deps.graph, 'ARTIFACT_MANIFEST') };
  }

  async createRetentionRoot(input: TimeAwareRetentionRootInput): Promise<CreateResult<TimeAwareSummary>> {
    const urn = retentionRootUrn(input.root_id);
    const existing = await this.deps.graph.getNode(urn);
    const props = {
      root_id: input.root_id,
      root_kind: input.root_kind,
      ...(input.description ? { description: input.description } : {}),
    };
    if (existing) {
      if (sameProperties(existing.properties, props)) {
        return { value: toSummary(existing), created: false };
      }
      throw new TimeAwareRegistryError('RETENTION_ROOT_CREATE_CONFLICT', 'Retention root already exists with different state.');
    }

    await this.deps.graph.upsertNode({
      urn,
      entity_type: 'RETENTION_ROOT',
      properties: props,
    });
    for (const commit of input.commit_urns ?? []) {
      await this.deps.graph.upsertEdge({
        from_urn: urn,
        to_urn: commit,
        predicate: 'sg:keepsCommit',
        properties: {},
      });
    }
    for (const blob of input.blob_urns ?? []) {
      await this.deps.graph.upsertEdge({
        from_urn: urn,
        to_urn: blob,
        predicate: 'sg:keepsBlob',
        properties: {},
      });
    }
    return { value: requiredSummary(await this.deps.graph.getNode(urn), 'RETENTION_ROOT_CREATE_FAILED'), created: true };
  }

  async getRetentionRoot(input: { retention_root_urn: string }): Promise<TimeAwareSummary | null> {
    return mapNode(await this.deps.graph.getNode(input.retention_root_urn));
  }

  async analyzeRetentionRoot(input: { retention_root_urn: string } & TimeAwareTemporalQuery): Promise<TimeAwareRetentionRootAnalysis | null> {
    const retention_root = await this.deps.graph.getNode(input.retention_root_urn);
    if (!retention_root) return null;

    const direct_commits = await this.resolveTargets(input.retention_root_urn, 'sg:keepsCommit', input);
    const direct_blobs = await this.resolveTargets(input.retention_root_urn, 'sg:keepsBlob');
    const reachable_commits = await this.collectReachableCommits(direct_commits.map((commit) => commit.urn), input);
    const reachable_manifests = await this.resolveCommitManifests(reachable_commits.map((commit) => commit.urn));
    const manifest_blobs = await this.resolveManifestBlobs(reachable_manifests.map((manifest) => manifest.urn));
    const commit_urns = reachable_commits.map((commit) => commit.urn);
    const reachable_blobs = dedupeSummaries([...direct_blobs, ...manifest_blobs]);

    return {
      retention_root: toSummary(retention_root),
      direct_commits,
      reachable_commits,
      reachable_manifests,
      direct_blobs,
      reachable_blobs,
      refs: await this.resolvePointerSet(commit_urns, 'REF', 'sg:pointsToCommit', input),
      tags: await this.resolvePointerSet(commit_urns, 'TAG', 'sg:pointsToCommit', input),
      workspaces: await this.resolvePointerSet(commit_urns, 'WORKSPACE', 'sg:basedOnCommit', input),
    };
  }

  async previewGcPlan(input: { retention_root_urn: string } & TimeAwareTemporalQuery): Promise<TimeAwareGcPlanPreview | null> {
    const selected = await this.analyzeRetentionRoot(input);
    if (!selected) return null;

    const all_roots = await listType(this.deps.graph, 'RETENTION_ROOT');
    const global_analyses = compact(
      await Promise.all(
        all_roots.map((root) =>
          this.analyzeRetentionRoot({
            retention_root_urn: root.urn,
            ...(input.valid_at ? { valid_at: input.valid_at } : {}),
            ...(input.transaction_as_of ? { transaction_as_of: input.transaction_as_of } : {}),
          }),
        ),
      ),
    );

    const global_protected_manifests = dedupeSummaries(global_analyses.flatMap((analysis) => analysis.reachable_manifests));
    const global_protected_blobs = dedupeSummaries(global_analyses.flatMap((analysis) => analysis.reachable_blobs));
    const all_manifests = await listType(this.deps.graph, 'ARTIFACT_MANIFEST');
    const all_blobs = await listType(this.deps.graph, 'ARTIFACT_BLOB');

    const commit_ancestor_origins = await this.collectProtectedCommitOrigins(selected.direct_commits.map((commit) => commit.urn), input);
    const manifest_commit_origins = await this.collectManifestCommitOrigins(selected.reachable_commits.map((commit) => commit.urn));
    const blob_manifest_origins = await this.collectBlobManifestOrigins(selected.reachable_manifests.map((manifest) => manifest.urn));
    const other_root_blockers = this.buildOtherRootBlockers(selected, global_analyses);

    return {
      retention_root: selected.retention_root,
      protected_commits: selected.reachable_commits.map((commit) =>
        toPlanItem(commit, this.commitProtectionReasons(commit, selected.direct_commits, commit_ancestor_origins, selected.retention_root.urn)),
      ),
      protected_manifests: selected.reachable_manifests.map((manifest) =>
        toPlanItem(manifest, this.manifestProtectionReasons(manifest, manifest_commit_origins)),
      ),
      protected_blobs: selected.reachable_blobs.map((blob) =>
        toPlanItem(blob, this.blobProtectionReasons(blob, selected.direct_blobs, blob_manifest_origins, selected.retention_root.urn)),
      ),
      candidate_manifests: all_manifests
        .filter((manifest) => !global_protected_manifests.some((protected_manifest) => protected_manifest.urn === manifest.urn))
        .map((manifest) => toPlanItem(manifest, [globalCandidateReason('manifest', manifest.urn)])),
      candidate_blobs: all_blobs
        .filter((blob) => !global_protected_blobs.some((protected_blob) => protected_blob.urn === blob.urn))
        .map((blob) => toPlanItem(blob, [globalCandidateReason('blob', blob.urn)])),
      blockers: dedupeBlockers([
        ...this.pointerBlockers('REF', selected.refs),
        ...this.pointerBlockers('TAG', selected.tags),
        ...this.pointerBlockers(
          'WORKSPACE',
          selected.workspaces.filter((workspace) => workspaceBlocksGc(workspace.properties)),
        ),
        ...other_root_blockers,
      ]),
    };
  }

  async listRetentionRoots(): Promise<{ retention_roots: TimeAwareSummary[] }> {
    return { retention_roots: await listType(this.deps.graph, 'RETENTION_ROOT') };
  }

  async createGcJob(input: TimeAwareGcJobInput): Promise<CreateResult<TimeAwareSummary>> {
    if (hasLoneSurrogate(input.job_id)) {
      throw new TimeAwareRegistryError(
        'GC_JOB_CREATE_CONFLICT',
        'GC job id must be well-formed Unicode.',
      );
    }
    const canonicalUrn = gcJobUrn(input.job_id);
    const existing = await this.findGcJobNodeById(input.job_id);
    const props = {
      job_id: input.job_id,
      author: input.author,
      status: 'planned',
      created_at: nowIso(),
      ...(typeof input.grace_period_days === 'number' ? { grace_period_days: input.grace_period_days } : {}),
    };
    if (existing) {
      // Idempotency compares the caller-derived fields only; created_at is
      // stamped on first creation and must not participate.
      const { created_at: _existingCreatedAt, ...existingComparable } = existing.properties;
      const { created_at: _propsCreatedAt, ...propsComparable } = props;
      if (sameProperties(existingComparable, propsComparable)) {
        return { value: toSummary(stripGcJobInternalProperties(existing)), created: false };
      }
      throw new TimeAwareRegistryError('GC_JOB_CREATE_CONFLICT', 'GC job already exists with different state.');
    }

    let urn: string = canonicalUrn;
    const occupied = await this.deps.graph.getNode(urn);
    if (occupied) {
      const legacyUrn = `urn:sg:gc-job:${input.job_id}`;
      if (legacyUrn === urn || (await this.deps.graph.getNode(legacyUrn))) {
        throw new TimeAwareRegistryError(
          'GC_JOB_CREATE_CONFLICT',
          'GC job URN collides with an existing node.',
        );
      }
      urn = legacyUrn;
    }
    await this.deps.graph.upsertNode({
      urn,
      entity_type: 'GC_JOB',
      properties: props,
    });
    for (const rootUrn of input.retention_root_urns) {
      await this.deps.graph.upsertEdge({
        from_urn: urn,
        to_urn: rootUrn,
        predicate: 'sg:analyzesRetentionRoot',
        properties: {},
      });
    }
    return { value: requiredSummary(await this.deps.graph.getNode(urn), 'GC_JOB_CREATE_FAILED'), created: true };
  }

  async getGcJob(input: { gc_job_urn: string }): Promise<TimeAwareSummary | null> {
    const node = await this.findGcJobNodeByUrn(input.gc_job_urn);
    return node ? toSummary(stripGcJobInternalProperties(node)) : null;
  }

  async getGcJobDetails(input: { gc_job_urn: string }): Promise<TimeAwareGcJobDetails | null> {
    const gc_job = await this.findGcJobNodeByUrn(input.gc_job_urn);
    if (!gc_job || gc_job.entity_type !== 'GC_JOB') return null;
    const retention_roots = await this.resolveTypedTargets(
      gc_job.urn,
      'sg:analyzesRetentionRoot',
      'RETENTION_ROOT',
    );
    return {
      gc_job: toSummary(stripGcJobInternalProperties(gc_job)),
      retention_roots,
    };
  }

  async getGcJobExecutions(input: { gc_job_urn: string }): Promise<TimeAwareGcJobExecutions | null> {
    const gc_job = await this.findGcJobNodeByUrn(input.gc_job_urn);
    if (!gc_job || gc_job.entity_type !== 'GC_JOB') return null;
    const conflictCode = 'GC_JOB_EXECUTION_CONFLICT';
    const jobId = requireGcJobIdentity(gc_job, undefined, conflictCode);
    const rawVersion = gc_job.properties['execution_version'];
    if (rawVersion === undefined) {
      if (gc_job.properties['status'] === 'planned') {
        assertPlannedGcJobHasNoExecutionEvidence(gc_job.properties, conflictCode);
      } else if (gc_job.properties['status'] === 'completed') {
        validateLegacyGcJobExecutionEvidence(gc_job.properties, conflictCode);
      } else {
        throw new TimeAwareRegistryError(
          conflictCode,
          `GC job has invalid status ${String(gc_job.properties['status'])}.`,
        );
      }
      return {
        gc_job: toSummary(stripGcJobInternalProperties(gc_job)),
        execution_version: 0,
        executions: [],
      };
    }
    if (!isValidGcJobExecutionVersion(rawVersion)) {
      throw new TimeAwareRegistryError(conflictCode, 'GC job execution version state is invalid.');
    }
    if (gc_job.properties['status'] !== 'completed') {
      throw new TimeAwareRegistryError(
        conflictCode,
        'GC job execution history requires a completed job.',
      );
    }
    const committedVersion = rawVersion;
    const executions: TimeAwareSummary[] = [];
    let latestSnapshot: GcJobExecutionSnapshot | null = null;
    const pending = hasGcPendingExecutionSnapshot(gc_job.properties);
    for (let version = 1; version <= committedVersion; version += 1) {
      const urn = gcJobExecutionUrn(jobId, version);
      if (version === committedVersion && pending) {
        // A pending snapshot is authoritative for the committed latest version
        // until materialization finishes; ignore any stale uncommitted orphan.
        const snapshot = parseGcJobExecutionSnapshotProperties(
          gc_job.properties['pending_execution_snapshot'],
          { jobId, jobUrn: gc_job.urn, version },
        );
        if (!snapshot) {
          throw new TimeAwareRegistryError(
            conflictCode,
            `GC job execution version ${version} is invalid.`,
          );
        }
        latestSnapshot = snapshot;
        executions.push(
          toSummary({
            urn,
            entity_type: 'GC_JOB_EXECUTION',
            properties: snapshot,
          }),
        );
        continue;
      }
      const node = await this.deps.graph.getNode(urn);
      const snapshot = node
        ? parseGcJobExecutionSnapshot(node, { jobId, jobUrn: gc_job.urn, version })
        : null;
      if (!node || !snapshot) {
        throw new TimeAwareRegistryError(
          conflictCode,
          `GC job execution version ${version} is missing or invalid.`,
        );
      }
      latestSnapshot = snapshot;
      executions.push(toSummary(node));
    }
    if (
      !latestSnapshot ||
      !gcJobLatestStateMatchesSnapshot(gc_job.properties, latestSnapshot, committedVersion)
    ) {
      throw new TimeAwareRegistryError(
        conflictCode,
        `GC job latest execution state for version ${committedVersion} is inconsistent.`,
      );
    }
    return {
      gc_job: toSummary(stripGcJobInternalProperties(gc_job)),
      execution_version: committedVersion,
      executions,
    };
  }

  async executeGcJob(input: { job_id: string; author: string }): Promise<TimeAwareSummary> {
    const existing = await this.findGcJobNodeById(input.job_id);
    if (!existing || existing.entity_type !== 'GC_JOB') {
      throw new TimeAwareRegistryError('GC_JOB_NOT_FOUND', `GC job not found: ${input.job_id}`);
    }
    const conflictCode = 'GC_JOB_EXECUTE_CONFLICT';
    if (
      typeof input.author !== 'string' ||
      input.author.length === 0 ||
      input.author.length > 200
    ) {
      throw new TimeAwareRegistryError(
        conflictCode,
        'author must be between 1 and 200 characters.',
      );
    }
    requireGcJobIdentity(existing, input.job_id, conflictCode);
    const urn = existing.urn;
    const status = existing.properties['status'];
    if (status === 'completed') {
      const settled = await this.settlePendingGcJobExecution(existing, conflictCode);
      const validated = await this.validateCompletedGcJobForExecution(settled, conflictCode);
      return toSummary(stripGcJobInternalProperties(validated));
    }
    if (status !== 'planned') {
      throw new TimeAwareRegistryError(
        conflictCode,
        `GC job cannot execute from status ${String(status)}.`,
      );
    }
    assertPlannedGcJobHasNoExecutionEvidence(existing.properties, conflictCode);

    // Non-destructive execution seam: each execution durably records an
    // immutable plan-only snapshot computed from the linked retention roots.
    // Artifact bytes are not deleted; physical reclamation remains follow-up.
    const rootEdges = await this.deps.graph.listEdgesFrom(urn, 'sg:analyzesRetentionRoot');
    const summary = await this.collectGcJobPlanSummary(rootEdges);
    const executionUrn = gcJobExecutionUrn(input.job_id, 1);
    const recordedAt = nowIso();
    const executionSnapshot: GcJobExecutionSnapshot = {
      job_id: input.job_id,
      job_urn: urn,
      execution_version: 1,
      operation: 'execute',
      execution_mode: 'plan_only',
      author: input.author,
      recorded_at: recordedAt,
      analyzed_root_count: summary.analyzedRootCount,
      candidate_blob_count: summary.candidateBlobCount,
      protected_blob_count: summary.protectedBlobCount,
      blocker_count: summary.blockerCount,
      root_summaries: summary.rootSummaries,
    };
    const pendingProperties = {
      ...existing.properties,
      status: 'completed',
      executed_at: recordedAt,
      executed_by: input.author,
      execution_mode: 'plan_only',
      analyzed_root_count: summary.analyzedRootCount,
      candidate_blob_count: summary.candidateBlobCount,
      protected_blob_count: summary.protectedBlobCount,
      blocker_count: summary.blockerCount,
      execution_version: 1,
      execution_count: 1,
      latest_execution_urn: executionUrn,
      pending_execution_snapshot: executionSnapshot,
    };
    const cas = await this.deps.graph.replaceNodeIfUnchanged(
      { urn, entity_type: 'GC_JOB', properties: pendingProperties },
      { entity_type: 'GC_JOB', properties: existing.properties },
    );
    if (!cas.updated) {
      const current = cas.node ?? (await this.deps.graph.getNode(urn));
      if (
        current &&
        current.entity_type === 'GC_JOB' &&
        current.properties['status'] === 'completed'
      ) {
        requireGcJobIdentity(current, input.job_id, conflictCode);
        const settled = await this.settlePendingGcJobExecution(current, conflictCode);
        const validated = await this.validateCompletedGcJobForExecution(settled, conflictCode);
        return toSummary(stripGcJobInternalProperties(validated));
      }
      throw new TimeAwareRegistryError(
        conflictCode,
        'GC job changed concurrently while recording plan execution.',
      );
    }
    const cleanedProperties = await this.finalizeCommittedGcJobExecution(
      urn,
      pendingProperties,
      executionUrn,
      executionSnapshot,
    );
    return toSummary({ urn, entity_type: 'GC_JOB', properties: cleanedProperties });
  }

  async replanGcJob(input: TimeAwareGcJobReplanInput): Promise<TimeAwareGcJobReplanResult> {
    const conflictCode = 'GC_JOB_REPLAN_CONFLICT';
    if (
      typeof input.author !== 'string' ||
      input.author.length === 0 ||
      input.author.length > 200
    ) {
      throw new TimeAwareRegistryError(
        conflictCode,
        'author must be between 1 and 200 characters.',
      );
    }
    if (
      !Number.isSafeInteger(input.expected_version) ||
      input.expected_version < 0 ||
      input.expected_version >= MAX_GC_JOB_EXECUTION_VERSION
    ) {
      throw new TimeAwareRegistryError(
        conflictCode,
        'expected_version must be a non-negative integer below the execution version limit.',
      );
    }
    const initial = await this.findGcJobNodeById(input.job_id);
    if (!initial || initial.entity_type !== 'GC_JOB') {
      throw new TimeAwareRegistryError('GC_JOB_NOT_FOUND', `GC job not found: ${input.job_id}`);
    }
    requireGcJobIdentity(initial, input.job_id, conflictCode);
    const urn = initial.urn;
    if (initial.properties['status'] !== 'completed') {
      throw new TimeAwareRegistryError(
        conflictCode,
        `GC job must be completed before replanning (status ${String(initial.properties['status'])}).`,
      );
    }
    const existing = await this.settlePendingGcJobExecution(initial, conflictCode);
    requireGcJobIdentity(existing, input.job_id, conflictCode);
    if (existing.properties['status'] !== 'completed') {
      throw new TimeAwareRegistryError(
        conflictCode,
        `GC job must be completed before replanning (status ${String(existing.properties['status'])}).`,
      );
    }
    const currentVersion = readGcJobCommittedExecutionVersion(existing.properties);
    if (currentVersion === null) {
      throw new TimeAwareRegistryError(
        conflictCode,
        'GC job execution version state is invalid.',
      );
    }
    if (currentVersion === 0) {
      validateLegacyGcJobExecutionEvidence(existing.properties, conflictCode);
    }
    const desiredVersion = input.expected_version + 1;
    const executionUrn = gcJobExecutionUrn(input.job_id, desiredVersion);

    if (currentVersion === desiredVersion) {
      const validated = await this.validateGcJobExecutionChain(
        existing,
        currentVersion,
        conflictCode,
      );
      if (validated.snapshot.operation !== 'replan' || validated.snapshot.author !== input.author) {
        throw new TimeAwareRegistryError(
          conflictCode,
          'GC job already replanned with different state.',
        );
      }
      return {
        value: toSummary(stripGcJobInternalProperties(existing)),
        changed: false,
        execution_version: desiredVersion,
        execution_entry: toSummary(validated.node),
      };
    }
    if (currentVersion !== input.expected_version) {
      throw new TimeAwareRegistryError(
        conflictCode,
        `GC job execution version conflict: expected ${input.expected_version}, found ${currentVersion}.`,
      );
    }
    if (currentVersion > 0) {
      await this.validateGcJobExecutionChain(existing, currentVersion, conflictCode);
    }

    const rootEdges = await this.deps.graph.listEdgesFrom(urn, 'sg:analyzesRetentionRoot');
    const summary = await this.collectGcJobPlanSummary(rootEdges);
    const recordedAt = nowIso();
    const executionSnapshot: GcJobExecutionSnapshot = {
      job_id: input.job_id,
      job_urn: urn,
      execution_version: desiredVersion,
      operation: 'replan',
      execution_mode: 'plan_only',
      author: input.author,
      recorded_at: recordedAt,
      analyzed_root_count: summary.analyzedRootCount,
      candidate_blob_count: summary.candidateBlobCount,
      protected_blob_count: summary.protectedBlobCount,
      blocker_count: summary.blockerCount,
      root_summaries: summary.rootSummaries,
    };
    const pendingProperties = {
      ...existing.properties,
      status: 'completed',
      executed_at: recordedAt,
      executed_by: input.author,
      execution_mode: 'plan_only',
      analyzed_root_count: summary.analyzedRootCount,
      candidate_blob_count: summary.candidateBlobCount,
      protected_blob_count: summary.protectedBlobCount,
      blocker_count: summary.blockerCount,
      execution_version: desiredVersion,
      execution_count: desiredVersion,
      latest_execution_urn: executionUrn,
      pending_execution_snapshot: executionSnapshot,
    };
    const cas = await this.deps.graph.replaceNodeIfUnchanged(
      { urn, entity_type: 'GC_JOB', properties: pendingProperties },
      { entity_type: 'GC_JOB', properties: existing.properties },
    );
    if (!cas.updated) {
      const current = cas.node ?? (await this.deps.graph.getNode(urn));
      if (
        current &&
        current.entity_type === 'GC_JOB' &&
        current.properties['status'] === 'completed'
      ) {
        requireGcJobIdentity(current, input.job_id, conflictCode);
        const settled = await this.settlePendingGcJobExecution(current, conflictCode);
        requireGcJobIdentity(settled, input.job_id, conflictCode);
        if (
          settled.properties['status'] === 'completed' &&
          readGcJobCommittedExecutionVersion(settled.properties) === desiredVersion
        ) {
          const validated = await this.validateGcJobExecutionChain(
            settled,
            desiredVersion,
            conflictCode,
          );
          if (
            validated.snapshot.operation === 'replan' &&
            validated.snapshot.author === input.author
          ) {
            return {
              value: toSummary(stripGcJobInternalProperties(settled)),
              changed: false,
              execution_version: desiredVersion,
              execution_entry: toSummary(validated.node),
            };
          }
        }
      }
      throw new TimeAwareRegistryError(
        conflictCode,
        'GC job changed concurrently while recording replan execution.',
      );
    }
    const cleanedProperties = await this.finalizeCommittedGcJobExecution(
      urn,
      pendingProperties,
      executionUrn,
      executionSnapshot,
    );
    return {
      value: toSummary({ urn, entity_type: 'GC_JOB', properties: cleanedProperties }),
      changed: true,
      execution_version: desiredVersion,
      execution_entry: toSummary({
        urn: executionUrn,
        entity_type: 'GC_JOB_EXECUTION',
        properties: executionSnapshot,
      }),
    };
  }

  async listGcJobs(): Promise<{ gc_jobs: TimeAwareSummary[] }> {
    const jobs = await listType(this.deps.graph, 'GC_JOB');
    return { gc_jobs: jobs.map(stripGcJobInternalSummary) };
  }

  private async collectGcJobPlanSummary(
    rootEdges: Array<{ to_urn: string }>,
  ): Promise<{
    analyzedRootCount: number;
    candidateBlobCount: number;
    protectedBlobCount: number;
    blockerCount: number;
    rootSummaries: Array<{
      retention_root_urn: string;
      candidate_blob_count: number;
      protected_blob_count: number;
      blocker_count: number;
    }>;
  }> {
    const rootSummaries: Array<{
      retention_root_urn: string;
      candidate_blob_count: number;
      protected_blob_count: number;
      blocker_count: number;
    }> = [];
    let candidateBlobCount = 0;
    let protectedBlobCount = 0;
    let blockerCount = 0;
    for (const edge of rootEdges) {
      const plan = await this.previewGcPlan({ retention_root_urn: edge.to_urn });
      if (!plan) continue;
      const summary = {
        retention_root_urn: plan.retention_root.urn,
        candidate_blob_count: plan.candidate_blobs.length,
        protected_blob_count: plan.protected_blobs.length,
        blocker_count: plan.blockers.length,
      };
      rootSummaries.push(summary);
      candidateBlobCount += summary.candidate_blob_count;
      protectedBlobCount += summary.protected_blob_count;
      blockerCount += summary.blocker_count;
    }
    rootSummaries.sort((left, right) =>
      left.retention_root_urn < right.retention_root_urn
        ? -1
        : left.retention_root_urn > right.retention_root_urn
          ? 1
          : 0,
    );
    return {
      analyzedRootCount: rootSummaries.length,
      candidateBlobCount,
      protectedBlobCount,
      blockerCount,
      rootSummaries,
    };
  }

  private async materializeGcJobExecution(
    executionUrn: string,
    snapshot: GcJobExecutionSnapshot,
    jobUrn: string,
  ): Promise<void> {
    // The job CAS has already committed this execution version. Any existing
    // node at this canonical version URN is an uncommitted orphan from an
    // earlier failed attempt (or legacy pre-CAS allocation) and can be
    // replaced in place before the edge is linked.
    await this.deps.graph.upsertNode({
      urn: executionUrn,
      entity_type: 'GC_JOB_EXECUTION',
      properties: snapshot,
    });
    await this.ensureGcExecutionEdge(jobUrn, executionUrn);
  }

  private async finalizeCommittedGcJobExecution(
    jobUrn: string,
    pendingProperties: Record<string, unknown>,
    executionUrn: string,
    snapshot: GcJobExecutionSnapshot,
  ): Promise<Record<string, unknown>> {
    await this.materializeGcJobExecution(executionUrn, snapshot, jobUrn);
    const clearedProperties = omitPendingGcExecutionSnapshot(pendingProperties);
    await this.deps.graph.replaceNodeIfUnchanged(
      { urn: jobUrn, entity_type: 'GC_JOB', properties: clearedProperties },
      { entity_type: 'GC_JOB', properties: pendingProperties },
    );
    return clearedProperties;
  }

  private async settlePendingGcJobExecution(
    job: GraphNode,
    conflictCode: string,
  ): Promise<GraphNode> {
    let current = job;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      if (!hasGcPendingExecutionSnapshot(current.properties)) return current;
      if (current.entity_type !== 'GC_JOB') {
        throw new TimeAwareRegistryError(conflictCode, 'GC job execution state is invalid.');
      }
      const jobId = requireGcJobIdentity(current, undefined, conflictCode);
      if (current.properties['status'] !== 'completed') {
        throw new TimeAwareRegistryError(
          conflictCode,
          'GC job pending execution state requires completed status.',
        );
      }
      const version = readGcJobCommittedExecutionVersion(current.properties);
      if (version === null || version < 1) {
        throw new TimeAwareRegistryError(
          conflictCode,
          'GC job pending execution version is invalid.',
        );
      }
      const snapshot = parseGcJobExecutionSnapshotProperties(
        current.properties['pending_execution_snapshot'],
        { jobId, jobUrn: current.urn, version },
      );
      if (!snapshot) {
        throw new TimeAwareRegistryError(
          conflictCode,
          `GC job pending execution version ${version} is invalid.`,
        );
      }
      if (!gcJobLatestStateMatchesSnapshot(current.properties, snapshot, version)) {
        throw new TimeAwareRegistryError(
          conflictCode,
          `GC job pending execution state for version ${version} is inconsistent.`,
        );
      }
      await this.materializeGcJobExecution(
        gcJobExecutionUrn(jobId, version),
        snapshot,
        current.urn,
      );
      const clearedProperties = omitPendingGcExecutionSnapshot(current.properties);
      const cas = await this.deps.graph.replaceNodeIfUnchanged(
        { urn: current.urn, entity_type: 'GC_JOB', properties: clearedProperties },
        { entity_type: 'GC_JOB', properties: current.properties },
      );
      if (cas.updated) {
        return { urn: current.urn, entity_type: 'GC_JOB', properties: clearedProperties };
      }
      const next = cas.node ?? (await this.deps.graph.getNode(current.urn));
      if (!next || next.entity_type !== 'GC_JOB') {
        throw new TimeAwareRegistryError(
          conflictCode,
          'GC job disappeared while settling execution materialization.',
        );
      }
      current = next;
    }
    throw new TimeAwareRegistryError(
      conflictCode,
      'GC job execution materialization did not settle.',
    );
  }

  private async validateCompletedGcJobForExecution(
    job: GraphNode,
    conflictCode: string,
  ): Promise<GraphNode> {
    requireGcJobIdentity(job, undefined, conflictCode);
    if (job.properties['status'] !== 'completed') {
      throw new TimeAwareRegistryError(conflictCode, 'GC job is not completed.');
    }
    const version = readGcJobCommittedExecutionVersion(job.properties);
    if (version === null) {
      throw new TimeAwareRegistryError(conflictCode, 'GC job execution version state is invalid.');
    }
    if (version === 0) {
      validateLegacyGcJobExecutionEvidence(job.properties, conflictCode);
      return job;
    }
    if (hasGcPendingExecutionSnapshot(job.properties)) {
      throw new TimeAwareRegistryError(
        conflictCode,
        'GC job execution materialization is still pending.',
      );
    }
    await this.validateGcJobExecutionChain(job, version, conflictCode);
    return job;
  }

  private async validateGcJobExecutionChain(
    job: GraphNode,
    throughVersion: number,
    conflictCode: string,
  ): Promise<{ node: GraphNode; snapshot: GcJobExecutionSnapshot }> {
    if (job.entity_type !== 'GC_JOB') {
      throw new TimeAwareRegistryError(conflictCode, 'GC job execution state is invalid.');
    }
    if (hasGcPendingExecutionSnapshot(job.properties)) {
      throw new TimeAwareRegistryError(
        conflictCode,
        'GC job execution materialization is still pending.',
      );
    }
    const jobId = requireGcJobIdentity(job, undefined, conflictCode);
    if (job.properties['status'] !== 'completed') {
      throw new TimeAwareRegistryError(conflictCode, 'GC job execution chain requires completed status.');
    }
    if (readGcJobCommittedExecutionVersion(job.properties) !== throughVersion) {
      throw new TimeAwareRegistryError(
        conflictCode,
        'GC job execution version state is invalid.',
      );
    }
    let latestNode: GraphNode | null = null;
    let latestSnapshot: GcJobExecutionSnapshot | null = null;
    for (let version = 1; version <= throughVersion; version += 1) {
      const urn = gcJobExecutionUrn(jobId, version);
      const node = await this.deps.graph.getNode(urn);
      const snapshot = node
        ? parseGcJobExecutionSnapshot(node, { jobId, jobUrn: job.urn, version })
        : null;
      if (!node || !snapshot) {
        throw new TimeAwareRegistryError(
          conflictCode,
          `GC job execution version ${version} is missing or invalid.`,
        );
      }
      latestNode = node;
      latestSnapshot = snapshot;
    }
    if (!latestNode || !latestSnapshot) {
      throw new TimeAwareRegistryError(conflictCode, 'GC job execution chain is missing.');
    }
    if (!gcJobLatestStateMatchesSnapshot(job.properties, latestSnapshot, throughVersion)) {
      throw new TimeAwareRegistryError(
        conflictCode,
        `GC job latest execution state for version ${throughVersion} is inconsistent.`,
      );
    }
    for (let version = 1; version <= throughVersion; version += 1) {
      await this.ensureGcExecutionEdge(job.urn, gcJobExecutionUrn(jobId, version));
    }
    return { node: latestNode, snapshot: latestSnapshot };
  }

  private async ensureGcExecutionEdge(jobUrn: string, executionUrn: string): Promise<void> {
    await this.deps.graph.upsertEdge({
      from_urn: jobUrn,
      to_urn: executionUrn,
      predicate: 'sg:hasGcExecution',
      properties: {},
    });
  }

  private async ensureWorkspaceHistoryNode(input: {
    workspaceUrn: string;
    workspaceId: string;
    pointerVersion: number;
    operation: 'create' | 'baseline' | 'transition';
    previousTargetUrn: string | null;
    targetCommitUrn: string;
    previousStatus: TimeAwareWorkspaceStatus | null;
    status: TimeAwareWorkspaceStatus;
    promotionPath?: string | undefined;
    author: string;
    recordedAt: string;
    temporal: Record<string, string>;
    conflictCode: string;
  }): Promise<TimeAwareSummary> {
    const urn = pointerHistoryUrn('workspace', input.workspaceId, input.pointerVersion);
    const properties = {
      pointer_kind: 'WORKSPACE',
      pointer_urn: input.workspaceUrn,
      pointer_name: input.workspaceId,
      pointer_version: input.pointerVersion,
      operation: input.operation,
      previous_target_urn: input.previousTargetUrn,
      target_commit_urn: input.targetCommitUrn,
      previous_status: input.previousStatus,
      status: input.status,
      promotion_path: input.promotionPath ?? null,
      author: input.author,
      recorded_at: input.recordedAt,
      ...input.temporal,
    };
    const expected = {
      workspaceUrn: input.workspaceUrn,
      workspaceId: input.workspaceId,
      pointerVersion: input.pointerVersion,
      operation: input.operation,
      previousTargetUrn: input.previousTargetUrn,
      targetCommitUrn: input.targetCommitUrn,
      previousStatus: input.previousStatus,
      status: input.status,
      promotionPath: input.promotionPath,
      author: input.author,
      temporal: input.temporal,
    };
    const existing = await this.deps.graph.getNode(urn);
    if (existing) {
      if (!isMatchingWorkspaceHistory(existing, expected)) {
        throw new TimeAwareRegistryError(
          input.conflictCode,
          `WORKSPACE history version ${input.pointerVersion} already exists with different state.`,
        );
      }
      await this.deps.graph.upsertEdge({
        from_urn: input.workspaceUrn,
        to_urn: urn,
        predicate: 'sg:hasPointerHistory',
        properties: {},
      });
      return toSummary(existing);
    }
    const allocation = await this.deps.graph.insertNodeIfAbsent({
      urn,
      entity_type: 'POINTER_HISTORY',
      properties,
    });
    if (!allocation.created && !isMatchingWorkspaceHistory(allocation.node, expected)) {
      throw new TimeAwareRegistryError(
        input.conflictCode,
        `WORKSPACE history version ${input.pointerVersion} already exists with different state.`,
      );
    }
    await this.deps.graph.upsertEdge({
      from_urn: input.workspaceUrn,
      to_urn: urn,
      predicate: 'sg:hasPointerHistory',
      properties: {},
    });
    if (!allocation.node) {
      throw new TimeAwareRegistryError(
        input.conflictCode,
        'WORKSPACE history allocation did not produce a node.',
      );
    }
    return toSummary(allocation.node);
  }

  private async ensureCurrentWorkspaceHistory(input: {
    workspace: GraphNode;
    workspaceUrn: string;
    workspaceId: string;
    baseCommitUrn: string;
    currentVersion: number;
    currentStatus: TimeAwareWorkspaceStatus;
  }): Promise<void> {
    const currentHistoryUrn = pointerHistoryUrn(
      'workspace',
      input.workspaceId,
      input.currentVersion,
    );
    const currentHistory = await this.deps.graph.getNode(currentHistoryUrn);
    if (input.currentVersion === 1) {
      const temporal = existingTemporalProperties(input.workspace.properties);
      const promotionPath =
        typeof input.workspace.properties['promotion_path'] === 'string'
          ? input.workspace.properties['promotion_path']
          : undefined;
      const author =
        typeof input.workspace.properties['owner'] === 'string'
          ? input.workspace.properties['owner']
          : 'unknown';
      const recordedAt =
        typeof input.workspace.properties['updated_at'] === 'string'
          ? input.workspace.properties['updated_at']
          : nowIso();
      if (currentHistory) {
        const matchingCreate = isMatchingWorkspaceHistory(currentHistory, {
          workspaceUrn: input.workspaceUrn,
          workspaceId: input.workspaceId,
          pointerVersion: 1,
          operation: 'create',
          previousTargetUrn: null,
          targetCommitUrn: input.baseCommitUrn,
          previousStatus: null,
          status: 'active',
          promotionPath,
          author,
          temporal,
        });
        const matchingBaseline = isMatchingWorkspaceHistory(currentHistory, {
          workspaceUrn: input.workspaceUrn,
          workspaceId: input.workspaceId,
          pointerVersion: 1,
          operation: 'baseline',
          previousTargetUrn: null,
          targetCommitUrn: input.baseCommitUrn,
          previousStatus: null,
          status: 'active',
          promotionPath,
          author,
          temporal,
        });
        if (!matchingCreate && !matchingBaseline) {
          throw new TimeAwareRegistryError(
            'WORKSPACE_LIFECYCLE_CONFLICT',
            'WORKSPACE history version 1 already exists with different state.',
          );
        }
        await this.deps.graph.upsertEdge({
          from_urn: input.workspaceUrn,
          to_urn: currentHistoryUrn,
          predicate: 'sg:hasPointerHistory',
          properties: {},
        });
        return;
      }
      await this.ensureWorkspaceHistoryNode({
        workspaceUrn: input.workspaceUrn,
        workspaceId: input.workspaceId,
        pointerVersion: 1,
        operation: 'baseline',
        previousTargetUrn: null,
        targetCommitUrn: input.baseCommitUrn,
        previousStatus: null,
        status: 'active',
        promotionPath,
        author,
        recordedAt,
        temporal,
        conflictCode: 'WORKSPACE_LIFECYCLE_CONFLICT',
      });
      return;
    }
    if (
      !currentHistory ||
      !isWorkspaceHistorySnapshotForWorkspace(currentHistory, {
        workspaceUrn: input.workspaceUrn,
        workspaceId: input.workspaceId,
        pointerVersion: input.currentVersion,
        targetCommitUrn: input.baseCommitUrn,
        status: input.currentStatus,
      })
    ) {
      throw new TimeAwareRegistryError(
        'WORKSPACE_LIFECYCLE_CONFLICT',
        `WORKSPACE history version ${input.currentVersion} is missing or invalid.`,
      );
    }
    await this.deps.graph.upsertEdge({
      from_urn: input.workspaceUrn,
      to_urn: currentHistoryUrn,
      predicate: 'sg:hasPointerHistory',
      properties: {},
    });
  }

  private async validateWorkspaceHistoryChainForReplay(input: {
    workspaceUrn: string;
    workspaceId: string;
    baseCommitUrn: string;
    currentVersion: number;
    currentStatus: TimeAwareWorkspaceStatus;
    owner: string | undefined;
  }): Promise<void> {
    const baselineUrn = pointerHistoryUrn('workspace', input.workspaceId, 1);
    const baseline = await this.deps.graph.getNode(baselineUrn);
    const baselineValid =
      baseline !== null &&
      baseline.entity_type === 'POINTER_HISTORY' &&
      baseline.properties['pointer_kind'] === 'WORKSPACE' &&
      baseline.properties['pointer_urn'] === input.workspaceUrn &&
      baseline.properties['pointer_name'] === input.workspaceId &&
      baseline.properties['pointer_version'] === 1 &&
      baseline.properties['target_commit_urn'] === input.baseCommitUrn &&
      baseline.properties['status'] === 'active' &&
      baseline.properties['previous_status'] === null &&
      (baseline.properties['operation'] === 'create' ||
        baseline.properties['operation'] === 'baseline') &&
      (input.owner === undefined ||
        baseline.properties['author'] === input.owner);
    if (!baselineValid) {
      throw new TimeAwareRegistryError(
        'WORKSPACE_LIFECYCLE_CONFLICT',
        'WORKSPACE history version 1 is missing or invalid.',
      );
    }
    await this.deps.graph.upsertEdge({
      from_urn: input.workspaceUrn,
      to_urn: baselineUrn,
      predicate: 'sg:hasPointerHistory',
      properties: {},
    });
    for (let version = 2; version <= input.currentVersion; version += 1) {
      const urn = pointerHistoryUrn('workspace', input.workspaceId, version);
      const node = await this.deps.graph.getNode(urn);
      const status = node?.properties['status'];
      const valid =
        node !== null &&
        node.entity_type === 'POINTER_HISTORY' &&
        node.properties['pointer_kind'] === 'WORKSPACE' &&
        node.properties['pointer_urn'] === input.workspaceUrn &&
        node.properties['pointer_name'] === input.workspaceId &&
        node.properties['pointer_version'] === version &&
        node.properties['target_commit_urn'] === input.baseCommitUrn &&
        node.properties['operation'] === 'transition' &&
        (status === 'active' || status === 'promoted' || status === 'abandoned') &&
        (version !== input.currentVersion || status === input.currentStatus);
      if (!valid) {
        throw new TimeAwareRegistryError(
          'WORKSPACE_LIFECYCLE_CONFLICT',
          `WORKSPACE history version ${version} is missing or invalid.`,
        );
      }
      await this.deps.graph.upsertEdge({
        from_urn: input.workspaceUrn,
        to_urn: urn,
        predicate: 'sg:hasPointerHistory',
        properties: {},
      });
    }
  }

  private async reconcileWorkspaceHistory(
    workspaceUrn: string,
    workspaceId: string,
  ): Promise<GraphNode | null> {
    for (let attempt = 0; attempt < 16; attempt += 1) {
      const current = await this.deps.graph.getNode(workspaceUrn);
      if (!current || current.entity_type !== 'WORKSPACE') return null;
      const version = pointerVersionOf(current.properties);
      const history = await this.deps.graph.getNode(
        pointerHistoryUrn('workspace', workspaceId, version),
      );
      if (history && history.entity_type === 'POINTER_HISTORY') {
        const target = history.properties['target_commit_urn'];
        if (typeof target === 'string') {
          await this.deps.graph.upsertEdge({
            from_urn: workspaceUrn,
            to_urn: target,
            predicate: 'sg:basedOnCommit',
            properties: {},
          });
          const baseEdges = await this.deps.graph.listEdgesFrom(workspaceUrn, 'sg:basedOnCommit');
          for (const edge of baseEdges) {
            if (edge.to_urn !== target) {
              await this.deps.graph.deleteEdge(workspaceUrn, 'sg:basedOnCommit', edge.to_urn);
            }
          }
        }
        await this.deps.graph.upsertEdge({
          from_urn: workspaceUrn,
          to_urn: history.urn,
          predicate: 'sg:hasPointerHistory',
          properties: {},
        });
      }
      const after = await this.deps.graph.getNode(workspaceUrn);
      if (!after || after.entity_type !== 'WORKSPACE') return null;
      if (pointerVersionOf(after.properties) !== version) continue;
      return after;
    }
    throw new TimeAwareRegistryError(
      'WORKSPACE_LIFECYCLE_CONFLICT',
      'WORKSPACE changed concurrently while materializing lifecycle state.',
    );
  }

  private async currentRefTarget(refUrn: string): Promise<string | null> {
    const edges = await this.deps.graph.listEdgesFrom(refUrn, 'sg:pointsToCommit');
    const targets = [...new Set(edges.map((edge) => edge.to_urn))].sort();
    return targets[0] ?? null;
  }

  private async pointerHistoryForVersion(
    refUrn: string,
    refName: string,
    version: number,
  ): Promise<{ urn: string; targetUrn: string } | null> {
    const urn = pointerHistoryUrn('ref', refName, version);
    const node = await this.deps.graph.getNode(urn);
    if (!node || node.entity_type !== 'POINTER_HISTORY') return null;
    const properties = node.properties;
    if (
      properties['pointer_kind'] !== 'REF' ||
      properties['pointer_urn'] !== refUrn ||
      properties['pointer_name'] !== refName ||
      properties['pointer_version'] !== version ||
      typeof properties['target_commit_urn'] !== 'string'
    ) {
      return null;
    }
    return { urn, targetUrn: properties['target_commit_urn'] };
  }

  private async reconcileRefPointers(refUrn: string, refName: string): Promise<GraphNode | null> {
    for (let attempt = 0; attempt < 16; attempt += 1) {
      const current = await this.deps.graph.getNode(refUrn);
      if (!current || current.entity_type !== 'REF') return null;
      const version = pointerVersionOf(current.properties);
      const history = await this.pointerHistoryForVersion(refUrn, refName, version);
      if (history) {
        await this.deps.graph.upsertEdge({
          from_urn: refUrn,
          to_urn: history.targetUrn,
          predicate: 'sg:pointsToCommit',
          properties: {},
        });
        const edges = await this.deps.graph.listEdgesFrom(refUrn, 'sg:pointsToCommit');
        for (const edge of edges) {
          if (edge.to_urn !== history.targetUrn) {
            await this.deps.graph.deleteEdge(refUrn, 'sg:pointsToCommit', edge.to_urn);
          }
        }
        await this.deps.graph.upsertEdge({
          from_urn: refUrn,
          to_urn: history.urn,
          predicate: 'sg:hasPointerHistory',
          properties: {},
        });
      }
      const after = await this.deps.graph.getNode(refUrn);
      if (!after || after.entity_type !== 'REF') return null;
      if (pointerVersionOf(after.properties) !== version) continue;
      return after;
    }
    throw new TimeAwareRegistryError(
      'REF_MOVE_CONFLICT',
      'REF changed concurrently while materializing pointer state.',
    );
  }

  private async ensureRefHistoryNode(input: {
    refUrn: string;
    refName: string;
    pointerVersion: number;
    operation: 'create' | 'baseline' | 'move';
    previousTargetUrn: string | null;
    targetCommitUrn: string;
    author: string;
    recordedAt: string;
    temporal: Record<string, string>;
    conflictCode: string;
  }): Promise<TimeAwareSummary> {
    const urn = pointerHistoryUrn('ref', input.refName, input.pointerVersion);
    const properties = {
      pointer_kind: 'REF',
      pointer_urn: input.refUrn,
      pointer_name: input.refName,
      pointer_version: input.pointerVersion,
      operation: input.operation,
      previous_target_urn: input.previousTargetUrn,
      target_commit_urn: input.targetCommitUrn,
      author: input.author,
      recorded_at: input.recordedAt,
      ...input.temporal,
    };
    const recordedAtExpectation =
      input.operation === 'baseline' ? { recordedAt: input.recordedAt } : {};
    const existing = await this.deps.graph.getNode(urn);
    if (existing) {
      if (
        !isMatchingRefHistory(existing, {
          refUrn: input.refUrn,
          refName: input.refName,
          pointerVersion: input.pointerVersion,
          targetCommitUrn: input.targetCommitUrn,
          author: input.author,
          temporal: input.temporal,
          requireMoveOperation: false,
          ...recordedAtExpectation,
        })
      ) {
        throw new TimeAwareRegistryError(
          input.conflictCode,
          `REF history version ${input.pointerVersion} already exists with different state.`,
        );
      }
      await this.deps.graph.upsertEdge({
        from_urn: input.refUrn,
        to_urn: urn,
        predicate: 'sg:hasPointerHistory',
        properties: {},
      });
      return toSummary(existing);
    }
    const allocation = await this.deps.graph.insertNodeIfAbsent({
      urn,
      entity_type: 'POINTER_HISTORY',
      properties,
    });
    if (!allocation.created) {
      if (
        !isMatchingRefHistory(allocation.node, {
          refUrn: input.refUrn,
          refName: input.refName,
          pointerVersion: input.pointerVersion,
          targetCommitUrn: input.targetCommitUrn,
          author: input.author,
          temporal: input.temporal,
          requireMoveOperation: false,
          ...recordedAtExpectation,
        })
      ) {
        throw new TimeAwareRegistryError(
          input.conflictCode,
          `REF history version ${input.pointerVersion} already exists with different state.`,
        );
      }
    }
    await this.deps.graph.upsertEdge({
      from_urn: input.refUrn,
      to_urn: urn,
      predicate: 'sg:hasPointerHistory',
      properties: {},
    });
    if (!allocation.node) {
      throw new TimeAwareRegistryError(input.conflictCode, 'REF history allocation did not produce a node.');
    }
    return toSummary(allocation.node);
  }

  private async upsertPointingNode(input: {
    urn: string;
    entity_type: GraphNode['entity_type'];
    properties: Record<string, unknown>;
    target_urn: string;
    predicate: string;
    conflictCode: string;
    createdCode: string;
  }): Promise<CreateResult<TimeAwareSummary>> {
    const existing = await this.deps.graph.getNode(input.urn);
    if (existing) {
      if (sameProperties(existing.properties, input.properties)) {
        const existingEdges = await this.deps.graph.listEdgesFrom(input.urn, input.predicate);
        if (existingEdges[0]?.to_urn === input.target_urn) {
          return { value: toSummary(existing), created: false };
        }
      }
      throw new TimeAwareRegistryError(input.conflictCode, `${input.entity_type} already exists with different state.`);
    }

    await this.deps.graph.upsertNode({
      urn: input.urn,
      entity_type: input.entity_type,
      properties: input.properties,
    });
    await this.deps.graph.upsertEdge({
      from_urn: input.urn,
      to_urn: input.target_urn,
      predicate: input.predicate,
      properties: {},
    });

    return { value: requiredSummary(await this.deps.graph.getNode(input.urn), input.createdCode), created: true };
  }

  private async persistBlob(input: TimeAwareArtifactBlobInput) {
    return await this.deps.cas.put({
      bytes: decodeArtifactInput(input.content, input.encoding),
      ...(input.media_type ? { media_type: input.media_type } : {}),
      ...(input.original_path ? { original_path: input.original_path } : {}),
    });
  }

  private async matchesOutgoingTargets(from_urn: string, predicate: string, expected_urns: string[]): Promise<boolean> {
    const edges = await this.deps.graph.listEdgesFrom(from_urn, predicate);
    return sameValues(
      edges.map((edge) => edge.to_urn),
      expected_urns,
    );
  }

  private async resolveSingleTarget(from_urn: string, predicate: string): Promise<TimeAwareSummary | null> {
    const targets = await this.resolveTargets(from_urn, predicate);
    return targets[0] ?? null;
  }

  private async resolveDetailTarget(
    from_urn: string,
    predicate: string,
    temporal: TimeAwareTemporalQuery,
  ): Promise<{ target: TimeAwareSummary | null; parents: TimeAwareSummary[] } | null> {
    const target = await this.resolveSingleTarget(from_urn, predicate);
    const temporalRequested =
      temporal.valid_at !== undefined || temporal.transaction_as_of !== undefined;
    if (temporalRequested) {
      if (!target || !matchesTemporalProperties(target.properties, temporal)) return null;
    }
    const parents = target
      ? await this.resolveTargets(target.urn, 'sg:parentCommit', temporal)
      : [];
    return { target, parents };
  }

  private async resolveTargets(
    from_urn: string,
    predicate: string,
    temporal?: TimeAwareTemporalQuery,
  ): Promise<TimeAwareSummary[]> {
    const edges = await this.deps.graph.listEdgesFrom(from_urn, predicate);
    return await this.resolveSummaries(edges.map((edge) => edge.to_urn), temporal);
  }

  private async resolveTypedTargets(
    from_urn: string,
    predicate: string,
    entity_type: GraphNode['entity_type'],
  ): Promise<TimeAwareSummary[]> {
    const edges = await this.deps.graph.listEdgesFrom(from_urn, predicate);
    const target_urns: string[] = [];
    for (const edge of edges) {
      const node = await this.deps.graph.getNode(edge.to_urn);
      if (node?.entity_type === entity_type) target_urns.push(node.urn);
    }
    return await this.resolveSummaries(target_urns);
  }

  private async resolveSources(
    to_urn: string,
    predicate: string,
    entity_type: GraphNode['entity_type'],
    temporal?: TimeAwareTemporalQuery,
  ): Promise<TimeAwareSummary[]> {
    const edges = await this.deps.graph.listEdgesTo(to_urn, predicate);
    const source_urns: string[] = [];
    for (const edge of edges) {
      const node = await this.deps.graph.getNode(edge.from_urn);
      if (node?.entity_type === entity_type && (!temporal || matchesTemporalQuery(node, temporal))) {
        source_urns.push(node.urn);
      }
    }
    return await this.resolveSummaries(source_urns);
  }

  private async listPointersToCommit(
    entity_type: GraphNode['entity_type'],
    predicate: string,
    commit_urn?: string,
    temporal?: TimeAwareTemporalQuery,
  ): Promise<TimeAwareSummary[]> {
    if (commit_urn) {
      const commit = await this.deps.graph.getNode(commit_urn);
      if (!commit || (temporal && !matchesTemporalQuery(commit, temporal))) {
        return [];
      }

      return await this.resolveSources(commit_urn, predicate, entity_type, temporal);
    }

    const pointers = await listType(this.deps.graph, entity_type);
    if (!temporal) return pointers;

    const filtered: TimeAwareSummary[] = [];
    for (const pointer of pointers) {
      if (!matchesTemporalProperties(pointer.properties, temporal)) continue;
      const target = await this.resolveSingleTarget(pointer.urn, predicate);
      if (!target) continue;
      const targetNode = await this.deps.graph.getNode(target.urn);
      if (targetNode && matchesTemporalQuery(targetNode, temporal)) {
        filtered.push(pointer);
      }
    }

    return filtered.sort((left, right) => left.urn.localeCompare(right.urn));
  }

  private async resolveCommitManifests(commit_urns: string[]): Promise<TimeAwareSummary[]> {
    const manifest_urns = new Set<string>();
    for (const commit_urn of commit_urns) {
      const edges = await this.deps.graph.listEdgesFrom(commit_urn, 'sg:includesManifest');
      for (const edge of edges) {
        manifest_urns.add(edge.to_urn);
      }
    }

    return await this.resolveSummaries([...manifest_urns]);
  }

  private async resolveManifestBlobs(manifest_urns: string[]): Promise<TimeAwareSummary[]> {
    const blob_urns = new Set<string>();
    for (const manifest_urn of manifest_urns) {
      const edges = await this.deps.graph.listEdgesFrom(manifest_urn, 'sg:containsBlob');
      for (const edge of edges) {
        blob_urns.add(edge.to_urn);
      }
    }

    return await this.resolveSummaries([...blob_urns]);
  }

  private async collectReachableCommits(
    seed_commit_urns: string[],
    temporal?: TimeAwareTemporalQuery,
  ): Promise<TimeAwareSummary[]> {
    const pending = [...seed_commit_urns];
    const seen = new Set<string>();

    while (pending.length > 0) {
      const commit_urn = pending.shift();
      if (!commit_urn || seen.has(commit_urn)) continue;
      const commit = await this.deps.graph.getNode(commit_urn);
      if (!commit || (temporal && !matchesTemporalQuery(commit, temporal))) continue;
      seen.add(commit_urn);

      const parent_edges = await this.deps.graph.listEdgesFrom(commit_urn, 'sg:parentCommit');
      for (const edge of parent_edges) {
        if (!seen.has(edge.to_urn)) {
          pending.push(edge.to_urn);
        }
      }
    }

    return await this.resolveSummaries([...seen]);
  }

  private async resolvePointerSet(
    commit_urns: string[],
    entity_type: GraphNode['entity_type'],
    predicate: string,
    temporal?: TimeAwareTemporalQuery,
  ): Promise<TimeAwareSummary[]> {
    const collected = new Set<string>();
    for (const commit_urn of commit_urns) {
      const edges = await this.deps.graph.listEdgesTo(commit_urn, predicate);
      for (const edge of edges) {
        const node = await this.deps.graph.getNode(edge.from_urn);
        if (
          node?.entity_type === entity_type &&
          (!temporal || matchesTemporalQuery(node, temporal))
        ) {
          collected.add(node.urn);
        }
      }
    }

    return await this.resolveSummaries([...collected]);
  }

  private async collectProtectedCommitOrigins(
    direct_commit_urns: string[],
    temporal?: TimeAwareTemporalQuery,
  ): Promise<Map<string, Set<string>>> {
    const origins = new Map<string, Set<string>>();
    for (const direct_commit_urn of direct_commit_urns) {
      const pending = [direct_commit_urn];
      const seen = new Set<string>();
      while (pending.length > 0) {
        const commit_urn = pending.shift();
        if (!commit_urn || seen.has(commit_urn)) continue;
        seen.add(commit_urn);

        const commit = await this.deps.graph.getNode(commit_urn);
        if (!commit || (temporal && !matchesTemporalQuery(commit, temporal))) continue;

        addOrigin(origins, commit_urn, direct_commit_urn);

        const parent_edges = await this.deps.graph.listEdgesFrom(commit_urn, 'sg:parentCommit');
        for (const edge of parent_edges) {
          pending.push(edge.to_urn);
        }
      }
    }

    return origins;
  }

  private async collectManifestCommitOrigins(commit_urns: string[]): Promise<Map<string, Set<string>>> {
    const origins = new Map<string, Set<string>>();
    for (const commit_urn of commit_urns) {
      const manifest_edges = await this.deps.graph.listEdgesFrom(commit_urn, 'sg:includesManifest');
      for (const edge of manifest_edges) {
        addOrigin(origins, edge.to_urn, commit_urn);
      }
    }
    return origins;
  }

  private async collectBlobManifestOrigins(manifest_urns: string[]): Promise<Map<string, Set<string>>> {
    const origins = new Map<string, Set<string>>();
    for (const manifest_urn of manifest_urns) {
      const blob_edges = await this.deps.graph.listEdgesFrom(manifest_urn, 'sg:containsBlob');
      for (const edge of blob_edges) {
        addOrigin(origins, edge.to_urn, manifest_urn);
      }
    }
    return origins;
  }

  private commitProtectionReasons(
    commit: TimeAwareSummary,
    direct_commits: TimeAwareSummary[],
    origins: Map<string, Set<string>>,
    retention_root_urn: string,
  ): TimeAwareGcPlanReason[] {
    if (direct_commits.some((direct) => direct.urn === commit.urn)) {
      return [
        {
          code: 'DIRECT_RETENTION_ROOT_COMMIT',
          detail: 'Commit is directly kept by the selected retention root.',
          related_urns: [retention_root_urn],
        },
      ];
    }

    return [
      {
        code: 'ANCESTOR_OF_RETAINED_COMMIT',
        detail: 'Commit stays protected because it is an ancestor of a directly retained commit.',
        related_urns: [...(origins.get(commit.urn) ?? [])].sort(),
      },
    ];
  }

  private manifestProtectionReasons(
    manifest: TimeAwareSummary,
    origins: Map<string, Set<string>>,
  ): TimeAwareGcPlanReason[] {
    return [
      {
        code: 'INCLUDED_BY_PROTECTED_COMMIT',
        detail: 'Manifest is included by at least one protected commit.',
        related_urns: [...(origins.get(manifest.urn) ?? [])].sort(),
      },
    ];
  }

  private blobProtectionReasons(
    blob: TimeAwareSummary,
    direct_blobs: TimeAwareSummary[],
    origins: Map<string, Set<string>>,
    retention_root_urn: string,
  ): TimeAwareGcPlanReason[] {
    const reasons: TimeAwareGcPlanReason[] = [];
    if (direct_blobs.some((direct) => direct.urn === blob.urn)) {
      reasons.push({
        code: 'DIRECT_RETENTION_ROOT_BLOB',
        detail: 'Blob is directly kept by the selected retention root.',
        related_urns: [retention_root_urn],
      });
    }
    if (origins.has(blob.urn)) {
      reasons.push({
        code: 'CONTAINED_BY_PROTECTED_MANIFEST',
        detail: 'Blob stays protected because it is contained by a protected manifest.',
        related_urns: [...(origins.get(blob.urn) ?? [])].sort(),
      });
    }
    return reasons.length > 0 ? reasons : [globalCandidateReason('blob', blob.urn)];
  }

  private pointerBlockers(
    blocker_kind: 'REF' | 'TAG' | 'WORKSPACE',
    pointers: TimeAwareSummary[],
  ): TimeAwareGcPlanBlocker[] {
    return pointers.map((pointer) => ({
      blocker_kind,
      blocker: pointer,
      reasons: [
        {
          code: `${blocker_kind}_POINTS_TO_PROTECTED_COMMIT`,
          detail: `${blocker_kind} still points at a protected commit in the selected retention scope.`,
          related_urns: [pointer.urn],
        },
      ],
    }));
  }

  private buildOtherRootBlockers(
    selected: TimeAwareRetentionRootAnalysis,
    all_analyses: TimeAwareRetentionRootAnalysis[],
  ): TimeAwareGcPlanBlocker[] {
    const selected_urn = selected.retention_root.urn;
    const selected_commit_urns = new Set(selected.reachable_commits.map((commit) => commit.urn));
    const selected_manifest_urns = new Set(selected.reachable_manifests.map((manifest) => manifest.urn));
    const selected_blob_urns = new Set(selected.reachable_blobs.map((blob) => blob.urn));

    const blockers: TimeAwareGcPlanBlocker[] = [];
    for (const analysis of all_analyses) {
      if (analysis.retention_root.urn === selected_urn) continue;
      const related_urns = [
        ...analysis.reachable_commits.filter((commit) => selected_commit_urns.has(commit.urn)).map((commit) => commit.urn),
        ...analysis.reachable_manifests
          .filter((manifest) => selected_manifest_urns.has(manifest.urn))
          .map((manifest) => manifest.urn),
        ...analysis.reachable_blobs.filter((blob) => selected_blob_urns.has(blob.urn)).map((blob) => blob.urn),
      ];
      if (related_urns.length === 0) continue;

      blockers.push({
        blocker_kind: 'RETENTION_ROOT',
        blocker: analysis.retention_root,
        reasons: [
          {
            code: 'ALSO_PROTECTED_BY_OTHER_RETENTION_ROOT',
            detail: 'Another retention root also protects part of this selected root closure.',
            related_urns: [...new Set(related_urns)].sort(),
          },
        ],
      });
    }

    return blockers;
  }

  private async resolveSummaries(urns: string[], temporal?: TimeAwareTemporalQuery): Promise<TimeAwareSummary[]> {
    const collected = new Map<string, TimeAwareSummary>();
    for (const urn of urns) {
      const node = await this.deps.graph.getNode(urn);
      if (node && (!temporal || matchesTemporalQuery(node, temporal))) {
        collected.set(node.urn, toSummary(node));
      }
    }
    return [...collected.values()].sort((a, b) => a.urn.localeCompare(b.urn));
  }
}

type GcJobRootSummary = {
  retention_root_urn: string;
  candidate_blob_count: number;
  protected_blob_count: number;
  blocker_count: number;
};

type GcJobExecutionOperation = 'execute' | 'replan';

type GcJobExecutionSnapshot = {
  job_id: string;
  job_urn: string;
  execution_version: number;
  operation: GcJobExecutionOperation;
  execution_mode: 'plan_only';
  author: string;
  recorded_at: string;
  analyzed_root_count: number;
  candidate_blob_count: number;
  protected_blob_count: number;
  blocker_count: number;
  root_summaries: GcJobRootSummary[];
};

const GC_JOB_PENDING_EXECUTION_SNAPSHOT_KEY = 'pending_execution_snapshot';
const MAX_GC_JOB_EXECUTION_VERSION = 10_000;
const RETENTION_ROOT_URN_PREFIX = 'urn:sg:retention-root:';

const GC_JOB_EXECUTION_PROPERTY_KEYS = [
  'analyzed_root_count',
  'author',
  'blocker_count',
  'candidate_blob_count',
  'execution_mode',
  'execution_version',
  'job_id',
  'job_urn',
  'operation',
  'protected_blob_count',
  'recorded_at',
  'root_summaries',
].join(',');

const GC_JOB_ROOT_SUMMARY_KEYS = [
  'blocker_count',
  'candidate_blob_count',
  'protected_blob_count',
  'retention_root_urn',
].join(',');

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isValidGcJobExecutionVersion(value: unknown): value is number {
  return isPositiveSafeInteger(value) && value <= MAX_GC_JOB_EXECUTION_VERSION;
}

function isIsoTimestampString(value: unknown): value is string {
  if (typeof value !== 'string' || value.length < 1 || value.length > 100) return false;
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(?:Z|[+-](\d{2}):?(\d{2}))$/.exec(
      value,
    );
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (month < 1 || month > 12) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][
    month - 1
  ]!;
  if (day < 1 || day > daysInMonth) return false;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) {
    return false;
  }
  if (match[7] !== undefined) {
    const offsetHours = Number(match[7]);
    const offsetMinutes = Number(match[8]);
    if (offsetHours < 0 || offsetHours > 23 || offsetMinutes < 0 || offsetMinutes > 59) {
      return false;
    }
  }
  return !Number.isNaN(Date.parse(value));
}

function readGcJobCommittedExecutionVersion(properties: Record<string, unknown>): number | null {
  const raw = properties['execution_version'];
  if (raw === undefined) return 0;
  return isValidGcJobExecutionVersion(raw) ? raw : null;
}

function hasGcPendingExecutionSnapshot(properties: Record<string, unknown>): boolean {
  return Object.prototype.hasOwnProperty.call(
    properties,
    GC_JOB_PENDING_EXECUTION_SNAPSHOT_KEY,
  );
}

function omitPendingGcExecutionSnapshot(
  properties: Record<string, unknown>,
): Record<string, unknown> {
  const { [GC_JOB_PENDING_EXECUTION_SNAPSHOT_KEY]: _pending, ...rest } = properties;
  return rest;
}

function stripGcJobInternalProperties(node: GraphNode): GraphNode {
  if (
    node.entity_type !== 'GC_JOB' ||
    !hasGcPendingExecutionSnapshot(node.properties)
  ) {
    return node;
  }
  return {
    urn: node.urn,
    entity_type: node.entity_type,
    properties: omitPendingGcExecutionSnapshot(node.properties),
  };
}

function stripGcJobInternalSummary(summary: TimeAwareSummary): TimeAwareSummary {
  if (!hasGcPendingExecutionSnapshot(summary.properties)) return summary;
  return {
    urn: summary.urn,
    properties: omitPendingGcExecutionSnapshot(summary.properties),
  };
}

function hasLoneSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function isGcJobUrnForId(urn: string, jobId: string): boolean {
  if (hasLoneSurrogate(jobId)) return false;
  try {
    if (urn === gcJobUrn(jobId)) return true;
  } catch {
    // Fall through to the legacy raw URN form.
  }
  return urn === `urn:sg:gc-job:${jobId}`;
}

function requireGcJobIdentity(
  job: GraphNode,
  expectedJobId: string | undefined,
  conflictCode: string,
): string {
  const jobId = job.properties['job_id'];
  if (
    typeof jobId !== 'string' ||
    jobId.length === 0 ||
    !isGcJobUrnForId(job.urn, jobId) ||
    (expectedJobId !== undefined && jobId !== expectedJobId)
  ) {
    throw new TimeAwareRegistryError(conflictCode, 'GC job identity is invalid.');
  }
  return jobId;
}

function assertNoGcJobExecutionPointersOrPending(
  properties: Record<string, unknown>,
  conflictCode: string,
): void {
  if (
    properties['latest_execution_urn'] !== undefined ||
    properties['execution_count'] !== undefined ||
    hasGcPendingExecutionSnapshot(properties)
  ) {
    throw new TimeAwareRegistryError(
      conflictCode,
      'GC job latest execution state is inconsistent.',
    );
  }
}

function assertPlannedGcJobHasNoExecutionEvidence(
  properties: Record<string, unknown>,
  conflictCode: string,
): void {
  const evidenceKeys = [
    'executed_by',
    'executed_at',
    'execution_mode',
    'analyzed_root_count',
    'candidate_blob_count',
    'protected_blob_count',
    'blocker_count',
  ];
  if (
    properties['execution_version'] !== undefined ||
    properties['latest_execution_urn'] !== undefined ||
    properties['execution_count'] !== undefined ||
    hasGcPendingExecutionSnapshot(properties) ||
    evidenceKeys.some((key) => properties[key] !== undefined)
  ) {
    throw new TimeAwareRegistryError(
      conflictCode,
      'GC job planned state carries invalid execution evidence.',
    );
  }
}

function validateLegacyGcJobExecutionEvidence(
  properties: Record<string, unknown>,
  conflictCode: string,
): void {
  assertNoGcJobExecutionPointersOrPending(properties, conflictCode);
  const executedBy = properties['executed_by'];
  if (
    executedBy !== undefined &&
    (typeof executedBy !== 'string' || executedBy.length === 0 || executedBy.length > 200)
  ) {
    throw new TimeAwareRegistryError(conflictCode, 'GC job legacy executed_by is invalid.');
  }
  const executedAt = properties['executed_at'];
  if (executedAt !== undefined && !isIsoTimestampString(executedAt)) {
    throw new TimeAwareRegistryError(conflictCode, 'GC job legacy executed_at is invalid.');
  }
  const executionMode = properties['execution_mode'];
  if (executionMode !== undefined && executionMode !== 'plan_only') {
    throw new TimeAwareRegistryError(conflictCode, 'GC job legacy execution_mode is invalid.');
  }
  for (const key of [
    'analyzed_root_count',
    'candidate_blob_count',
    'protected_blob_count',
    'blocker_count',
  ]) {
    const value = properties[key];
    if (value !== undefined && !isNonNegativeSafeInteger(value)) {
      throw new TimeAwareRegistryError(
        conflictCode,
        `GC job legacy ${key} is invalid.`,
      );
    }
  }
}

function parseGcJobRootSummary(value: unknown): GcJobRootSummary | null {
  if (!isPlainRecord(value)) return null;
  if (Object.keys(value).sort().join(',') !== GC_JOB_ROOT_SUMMARY_KEYS) return null;
  const retentionRootUrn = value['retention_root_urn'];
  if (
    typeof retentionRootUrn !== 'string' ||
    !retentionRootUrn.startsWith(RETENTION_ROOT_URN_PREFIX) ||
    retentionRootUrn.length <= RETENTION_ROOT_URN_PREFIX.length ||
    retentionRootUrn.length > 1024
  ) {
    return null;
  }
  const candidateBlobCount = value['candidate_blob_count'];
  const protectedBlobCount = value['protected_blob_count'];
  const blockerCount = value['blocker_count'];
  if (
    !isNonNegativeSafeInteger(candidateBlobCount) ||
    !isNonNegativeSafeInteger(protectedBlobCount) ||
    !isNonNegativeSafeInteger(blockerCount)
  ) {
    return null;
  }
  return {
    retention_root_urn: retentionRootUrn,
    candidate_blob_count: candidateBlobCount,
    protected_blob_count: protectedBlobCount,
    blocker_count: blockerCount,
  };
}

function parseGcJobExecutionSnapshotProperties(
  properties: unknown,
  expected: { jobId: string; jobUrn: string; version: number },
): GcJobExecutionSnapshot | null {
  if (!isPlainRecord(properties)) return null;
  if (Object.keys(properties).sort().join(',') !== GC_JOB_EXECUTION_PROPERTY_KEYS) return null;
  if (properties['job_id'] !== expected.jobId) return null;
  if (properties['job_urn'] !== expected.jobUrn) return null;
  if (properties['execution_version'] !== expected.version) return null;
  const operation = properties['operation'];
  if (expected.version === 1) {
    if (operation !== 'execute' && operation !== 'replan') return null;
  } else if (operation !== 'replan') {
    return null;
  }
  if (properties['execution_mode'] !== 'plan_only') return null;
  const author = properties['author'];
  if (typeof author !== 'string' || author.length === 0 || author.length > 200) return null;
  const recordedAt = properties['recorded_at'];
  if (!isIsoTimestampString(recordedAt)) return null;
  const analyzedRootCount = properties['analyzed_root_count'];
  const candidateBlobCount = properties['candidate_blob_count'];
  const protectedBlobCount = properties['protected_blob_count'];
  const blockerCount = properties['blocker_count'];
  if (
    !isNonNegativeSafeInteger(analyzedRootCount) ||
    !isNonNegativeSafeInteger(candidateBlobCount) ||
    !isNonNegativeSafeInteger(protectedBlobCount) ||
    !isNonNegativeSafeInteger(blockerCount)
  ) {
    return null;
  }
  const rawSummaries = properties['root_summaries'];
  if (!Array.isArray(rawSummaries)) return null;
  const rootSummaries: GcJobRootSummary[] = [];
  for (const rawSummary of rawSummaries) {
    const parsed = parseGcJobRootSummary(rawSummary);
    if (!parsed) return null;
    rootSummaries.push(parsed);
  }
  const seenRootUrns = new Set<string>();
  let sortedByCodeUnit = true;
  let sortedByLocale = true;
  for (let index = 0; index < rootSummaries.length; index += 1) {
    const current = rootSummaries[index]!;
    if (seenRootUrns.has(current.retention_root_urn)) return null;
    seenRootUrns.add(current.retention_root_urn);
    if (index === 0) continue;
    const previous = rootSummaries[index - 1]!;
    if (previous.retention_root_urn >= current.retention_root_urn) {
      sortedByCodeUnit = false;
    }
    if (previous.retention_root_urn.localeCompare(current.retention_root_urn) > 0) {
      sortedByLocale = false;
    }
  }
  if (!sortedByCodeUnit && !sortedByLocale) return null;
  if (analyzedRootCount !== rootSummaries.length) return null;
  let candidateSum = 0;
  let protectedSum = 0;
  let blockerSum = 0;
  for (const summary of rootSummaries) {
    candidateSum += summary.candidate_blob_count;
    protectedSum += summary.protected_blob_count;
    blockerSum += summary.blocker_count;
  }
  if (
    candidateSum !== candidateBlobCount ||
    protectedSum !== protectedBlobCount ||
    blockerSum !== blockerCount
  ) {
    return null;
  }
  return {
    job_id: expected.jobId,
    job_urn: expected.jobUrn,
    execution_version: expected.version,
    operation,
    execution_mode: 'plan_only',
    author,
    recorded_at: recordedAt,
    analyzed_root_count: analyzedRootCount,
    candidate_blob_count: candidateBlobCount,
    protected_blob_count: protectedBlobCount,
    blocker_count: blockerCount,
    root_summaries: rootSummaries,
  };
}

function parseGcJobExecutionSnapshot(
  node: GraphNode,
  expected: { jobId: string; jobUrn: string; version: number },
): GcJobExecutionSnapshot | null {
  if (node.entity_type !== 'GC_JOB_EXECUTION') return null;
  if (node.urn !== gcJobExecutionUrn(expected.jobId, expected.version)) return null;
  return parseGcJobExecutionSnapshotProperties(node.properties, expected);
}

function gcJobLatestStateMatchesSnapshot(
  properties: Record<string, unknown>,
  snapshot: GcJobExecutionSnapshot,
  version: number,
): boolean {
  return (
    properties['status'] === 'completed' &&
    properties['execution_version'] === version &&
    properties['execution_count'] === version &&
    properties['latest_execution_urn'] ===
      gcJobExecutionUrn(snapshot.job_id, snapshot.execution_version) &&
    properties['executed_by'] === snapshot.author &&
    properties['executed_at'] === snapshot.recorded_at &&
    properties['execution_mode'] === snapshot.execution_mode &&
    properties['analyzed_root_count'] === snapshot.analyzed_root_count &&
    properties['candidate_blob_count'] === snapshot.candidate_blob_count &&
    properties['protected_blob_count'] === snapshot.protected_blob_count &&
    properties['blocker_count'] === snapshot.blocker_count
  );
}

function workspaceStatusOf(properties: Record<string, unknown>): unknown {
  const value = properties['status'];
  return value === undefined ? 'active' : value;
}

// Fail safe for malformed records: only explicit terminal lifecycle states
// stop blocking GC; legacy workspaces (no status) and unknown values still block.
function workspaceBlocksGc(properties: Record<string, unknown>): boolean {
  const status = workspaceStatusOf(properties);
  return status !== 'promoted' && status !== 'abandoned';
}

function optionalPropertyMatches(
  properties: Record<string, unknown>,
  key: string,
  expected: string | undefined,
): boolean {
  const current = properties[key];
  if (expected === undefined) return current === undefined;
  return current === expected;
}

function isWorkspaceHistorySnapshotForWorkspace(
  node: GraphNode,
  expected: {
    workspaceUrn: string;
    workspaceId: string;
    pointerVersion: number;
    targetCommitUrn: string;
    status: TimeAwareWorkspaceStatus;
  },
): boolean {
  if (node.entity_type !== 'POINTER_HISTORY') return false;
  const properties = node.properties;
  return (
    properties['pointer_kind'] === 'WORKSPACE' &&
    properties['pointer_urn'] === expected.workspaceUrn &&
    properties['pointer_name'] === expected.workspaceId &&
    properties['pointer_version'] === expected.pointerVersion &&
    properties['target_commit_urn'] === expected.targetCommitUrn &&
    properties['status'] === expected.status
  );
}

function isMatchingWorkspaceHistory(
  node: GraphNode,
  expected: {
    workspaceUrn: string;
    workspaceId: string;
    pointerVersion: number;
    operation: 'create' | 'baseline' | 'transition';
    previousTargetUrn: string | null;
    targetCommitUrn: string;
    previousStatus: TimeAwareWorkspaceStatus | null;
    status: TimeAwareWorkspaceStatus;
    promotionPath?: string | undefined;
    author: string;
    temporal: Record<string, string>;
  },
): boolean {
  if (!isWorkspaceHistorySnapshotForWorkspace(node, expected)) return false;
  const properties = node.properties;
  if (
    properties['operation'] !== expected.operation ||
    properties['previous_target_urn'] !== expected.previousTargetUrn ||
    properties['previous_status'] !== expected.previousStatus ||
    properties['promotion_path'] !== (expected.promotionPath ?? null) ||
    properties['author'] !== expected.author ||
    !temporalPropertiesMatch(properties, expected.temporal)
  ) {
    return false;
  }
  return true;
}

function workspaceTransitionProperties(
  workspace: GraphNode,
  promotionPath: string | undefined,
  historyEntry: GraphNode,
  pointerVersion: number,
  status: TimeAwareWorkspaceStatus,
): Record<string, unknown> {
  const recordedAt =
    typeof historyEntry.properties['recorded_at'] === 'string'
      ? historyEntry.properties['recorded_at']
      : nowIso();
  const nextProperties: Record<string, unknown> = {
    ...workspace.properties,
    status,
    pointer_version: pointerVersion,
    updated_at: recordedAt,
  };
  if (promotionPath !== undefined) {
    nextProperties['promotion_path'] = promotionPath;
  }
  for (const key of ['transaction_time', 'valid_from', 'valid_to'] as const) {
    const value = historyEntry.properties[key];
    if (typeof value === 'string') nextProperties[key] = value;
    else delete nextProperties[key];
  }
  return nextProperties;
}

function pointerVersionOf(properties: Record<string, unknown>): number {
  const value = properties['pointer_version'];
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 ? value : 1;
}

function existingTemporalProperties(properties: Record<string, unknown>): Record<string, string> {
  const temporal: Record<string, string> = {};
  for (const key of ['transaction_time', 'valid_from', 'valid_to'] as const) {
    const value = properties[key];
    if (typeof value === 'string') temporal[key] = value;
  }
  return temporal;
}

function temporalPropertiesMatch(
  existing: Record<string, unknown>,
  expected: Record<string, string>,
): boolean {
  for (const key of ['transaction_time', 'valid_from', 'valid_to'] as const) {
    if (existing[key] !== expected[key]) return false;
  }
  return true;
}

function isMatchingRefHistory(
  node: GraphNode,
  expected: {
    refUrn: string;
    refName: string;
    pointerVersion: number;
    targetCommitUrn: string;
    author: string;
    temporal: Record<string, string>;
    requireMoveOperation: boolean;
    previousTargetUrn?: string | null;
    recordedAt?: string;
  },
): boolean {
  if (node.entity_type !== 'POINTER_HISTORY') return false;
  const properties = node.properties;
  if (
    properties['pointer_kind'] !== 'REF' ||
    properties['pointer_urn'] !== expected.refUrn ||
    properties['pointer_name'] !== expected.refName ||
    properties['pointer_version'] !== expected.pointerVersion ||
    properties['target_commit_urn'] !== expected.targetCommitUrn ||
    properties['author'] !== expected.author ||
    !temporalPropertiesMatch(properties, expected.temporal)
  ) {
    return false;
  }
  if (
    expected.recordedAt !== undefined &&
    properties['recorded_at'] !== expected.recordedAt
  ) {
    return false;
  }
  const operation = properties['operation'];
  if (expected.requireMoveOperation) {
    if (operation !== 'move') return false;
  } else if (operation !== 'create' && operation !== 'baseline') {
    return false;
  }
  if (
    expected.previousTargetUrn !== undefined &&
    properties['previous_target_urn'] !== expected.previousTargetUrn
  ) {
    return false;
  }
  return true;
}

function refMoveProperties(
  ref: GraphNode,
  refName: string,
  historyEntry: GraphNode,
  pointerVersion: number,
): Record<string, unknown> {
  const recordedAt =
    typeof historyEntry.properties['recorded_at'] === 'string'
      ? historyEntry.properties['recorded_at']
      : nowIso();
  const nextProperties: Record<string, unknown> = {
    ...ref.properties,
    ref_name: refName,
    author:
      typeof historyEntry.properties['author'] === 'string'
        ? historyEntry.properties['author']
        : ref.properties['author'],
    updated_at: recordedAt,
    pointer_version: pointerVersion,
  };
  for (const key of ['transaction_time', 'valid_from', 'valid_to'] as const) {
    const value = historyEntry.properties[key];
    if (typeof value === 'string') nextProperties[key] = value;
    else delete nextProperties[key];
  }
  return nextProperties;
}

function decodeArtifactInput(content: string, encoding: 'utf8' | 'base64'): Uint8Array {
  return encoding === 'base64' ? Buffer.from(content, 'base64') : Buffer.from(content, 'utf8');
}

function listType(graph: GraphStore, entity_type: GraphNode['entity_type'], temporal?: TimeAwareTemporalQuery) {
  return graph
    .listNodesByType(entity_type)
    .then((nodes) => nodes.filter((node) => !temporal || matchesTemporalQuery(node, temporal)).map(toSummary));
}

function toSummary(node: GraphNode): TimeAwareSummary {
  return {
    urn: node.urn,
    properties: node.properties,
  };
}

function mapNode(node: GraphNode | null): TimeAwareSummary | null {
  return node ? toSummary(node) : null;
}

function requiredSummary(node: GraphNode | null, code: string): TimeAwareSummary {
  if (!node) throw new TimeAwareRegistryError(code, `Failed to create ${code}.`);
  return toSummary(node);
}

function sameProperties(a: Record<string, unknown>, b: Record<string, unknown>) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function validatedTemporalProperties(input: {
  transaction_time?: string;
  valid_from?: string;
  valid_to?: string;
}): Record<string, string> {
  const temporal: Record<string, string> = {};
  for (const key of ['transaction_time', 'valid_from', 'valid_to'] as const) {
    const value = input[key];
    if (value === undefined) continue;
    if (
      typeof value !== 'string' ||
      value.length === 0 ||
      value.length > 100 ||
      parseInstant(value) === null
    ) {
      throw new TimeAwareRegistryError(
        'TIME_AWARE_TEMPORAL_INVALID',
        `${key} must be an ISO-like datetime of at most 100 characters.`,
      );
    }
    temporal[key] = value;
  }
  if (temporal['valid_from'] !== undefined && temporal['valid_to'] !== undefined) {
    const from = parseInstant(temporal['valid_from'])!;
    const to = parseInstant(temporal['valid_to'])!;
    if (from >= to) {
      throw new TimeAwareRegistryError(
        'TIME_AWARE_TEMPORAL_INVALID',
        'valid_from must be before valid_to.',
      );
    }
  }
  return temporal;
}

function matchesTemporalProperties(
  properties: Record<string, unknown>,
  temporal?: TimeAwareTemporalQuery,
) {
  if (!temporal) return true;

  const valid_at = parseInstant(temporal.valid_at);
  if (valid_at !== null) {
    const valid_from = parseInstantProperty(properties['valid_from']);
    const valid_to = parseInstantProperty(properties['valid_to']);
    if (valid_from !== null && valid_at < valid_from) return false;
    if (valid_to !== null && valid_at >= valid_to) return false;
  }

  const transaction_as_of = parseInstant(temporal.transaction_as_of);
  if (transaction_as_of !== null) {
    const transaction_time = parseInstantProperty(properties['transaction_time']);
    if (transaction_time !== null && transaction_time > transaction_as_of) return false;
  }

  return true;
}

function matchesTemporalQuery(node: GraphNode, temporal?: TimeAwareTemporalQuery) {
  return matchesTemporalProperties(node.properties, temporal);
}

function sameValues(a: string[], b: string[]) {
  return JSON.stringify([...new Set(a)].sort()) === JSON.stringify([...new Set(b)].sort());
}

function dedupeSummaries(items: TimeAwareSummary[]) {
  const byUrn = new Map<string, TimeAwareSummary>();
  for (const item of items) {
    byUrn.set(item.urn, item);
  }
  return [...byUrn.values()].sort((left, right) => left.urn.localeCompare(right.urn));
}

function toPlanItem(object: TimeAwareSummary, reasons: TimeAwareGcPlanReason[]): TimeAwareGcPlanItem {
  return {
    object,
    reasons,
  };
}

function globalCandidateReason(kind: 'blob' | 'manifest', urn: string): TimeAwareGcPlanReason {
  const label = kind === 'blob' ? 'Blob' : 'Manifest';
  return {
    code: `UNPROTECTED_${kind.toUpperCase()}`,
    detail: `${label} is not protected by any retention root under the current query scope.`,
    related_urns: [urn],
  };
}

function addOrigin(map: Map<string, Set<string>>, key: string, origin: string) {
  const existing = map.get(key);
  if (existing) {
    existing.add(origin);
  } else {
    map.set(key, new Set([origin]));
  }
}

function compact<T>(items: Array<T | null>): T[] {
  return items.filter((item): item is T => item !== null);
}

function dedupeBlockers(items: TimeAwareGcPlanBlocker[]) {
  const byKey = new Map<string, TimeAwareGcPlanBlocker>();
  for (const item of items) {
    byKey.set(`${item.blocker_kind}:${item.blocker.urn}`, item);
  }
  return [...byKey.values()].sort((left, right) =>
    `${left.blocker_kind}:${left.blocker.urn}`.localeCompare(`${right.blocker_kind}:${right.blocker.urn}`),
  );
}

function nowIso() {
  return new Date().toISOString();
}

function parseInstant(value?: string) {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

function parseInstantProperty(value: unknown) {
  return typeof value === 'string' ? parseInstant(value) : null;
}
