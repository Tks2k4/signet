import assert from 'node:assert/strict';
import { generateKeyPairSync, sign as signBytes } from 'node:crypto';

import { buildTimeAwareCore } from '../../../registry/application/time-aware/build-time-aware-core.js';
import { gcReclamationApprovalSignaturePayload } from '../../../registry/application/time-aware/gc-reclamation-approval-policy.js';
import {
  sha256Hex,
  type ArtifactStore,
} from '../../../registry/domain/signet/db/graph/freeform/registry/artifact-store.js';
import type { GraphStore } from '../../../registry/domain/signet/db/graph/freeform/registry/graph-store.js';
import {
  artifactBlobUrn,
  commitUrn,
  gcJobExecutionUrn,
  gcJobReclamationApprovalUrn,
  gcJobReclamationUrn,
  gcJobUrn,
  retentionRootUrn,
} from '../../../registry/domain/signet/db/graph/freeform/registry/urn.js';
import type { GraphWriteGate } from '../../../registry/application/services/graph-write-gate.js';

export type TimeAwareBackendPackOptions = {
  /** Label used for ids/content so failures identify the backend run. */
  label: string;
  graph: GraphStore;
  cas: ArtifactStore;
  /**
   * Optional reopen hook simulating a new adapter/process over the same
   * durable backend. The pack re-reads job/history/retention state through a
   * fresh core over the reopened graph.
   */
  reopen?: () => Promise<GraphStore>;
  /** Optional shared write gate to exercise the serialized composition path. */
  reclamation_write_gate?: GraphWriteGate;
};

export type TimeAwareBackendPackSummary = {
  job_urn: string;
  commit_urn: string;
  root_urn: string;
  execution_urn: string;
  reclamation_urn: string;
  approval_urns: string[];
  protected_sha256: string;
  orphan_sha256: string;
};

/**
 * Reusable persistence/conformance scenario for time-aware GC reclamation:
 * protected commit/manifest/blob + unreferenced candidate blob, policy-backed
 * two-person approval quorum, immutable execution/reclamation/approval
 * histories, guarded deletion, and optional reopen persistence checks.
 */
export async function runTimeAwareBackendPack(
  options: TimeAwareBackendPackOptions,
): Promise<TimeAwareBackendPackSummary> {
  const suffix = options.label.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 40) || 'backend';
  const ids = {
    root: `pack-root-${suffix}`,
    manifest: `pack-manifest-${suffix}`,
    commit: `pack-commit-${suffix}`,
    job: `pack-gc-${suffix}`,
  };
  const rootUrn = retentionRootUrn(ids.root);
  const commit = commitUrn(ids.commit);
  const jobUrn = gcJobUrn(ids.job);
  const policyVersion = 'pack-quorum-policy/v1';
  const policySha = sha256Hex(Buffer.from('pack-quorum-policy/v1', 'utf8'));
  const bobKey = generateKeyPairSync('ed25519');
  const carolKey = generateKeyPairSync('ed25519');
  const bobPem = bobKey.publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const carolPem = carolKey.publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const signPackApproval = (
    input: {
      author: string;
      decision: 'approved' | 'rejected';
      expected_execution_version: number;
      expected_plan_digest: string;
      note?: string;
    },
    keyRef: string,
    privateKey: typeof bobKey.privateKey,
  ) => {
    const payload = gcReclamationApprovalSignaturePayload({
      job_id: ids.job,
      ...input,
    });
    return {
      key_ref: keyRef,
      algorithm: 'ed25519',
      signature: `base64:${signBytes(null, Buffer.from(payload, 'utf8'), privateKey).toString('base64')}`,
    };
  };
  const buildCore = (graph: GraphStore) =>
    buildTimeAwareCore({
      graph,
      cas: options.cas,
      additional_reclamation_graphs: [],
      reclamation_approval_policy_resolver: async (version) =>
        version === policyVersion
          ? {
              policy_version: policyVersion,
              policy_sha256: policySha,
              quorum: 2,
              require_signed_approvals: true,
              allowed_approver_key_refs: ['pack-key-carol', 'pack-key-bob'],
            }
          : null,
      reclamation_approval_key_resolver: async ({ key_ref }) => {
        if (key_ref === 'pack-key-bob') {
          return { algorithm: 'ed25519', public_key_pem: bobPem };
        }
        if (key_ref === 'pack-key-carol') {
          return { algorithm: 'ed25519', public_key_pem: carolPem };
        }
        return null;
      },
      ...(options.reclamation_write_gate
        ? { reclamation_write_gate: options.reclamation_write_gate }
        : {}),
    }).service;

  const core = buildCore(options.graph);
  const protectedContent = `pack protected payload ${suffix}`;
  const protectedBlob = await options.cas.put({
    bytes: Buffer.from(protectedContent, 'utf8'),
    media_type: 'text/plain',
  });
  const manifest = await core.createArtifactManifest({
    manifest_id: ids.manifest,
    author: 'pack-author',
    artifact_blobs: [{ content: protectedContent, encoding: 'utf8' }],
  });
  const createdCommit = await core.createCommit({
    commit_id: ids.commit,
    author: 'pack-author',
    message: 'validation pack commit',
    manifest_urns: [manifest.value.urn],
  });
  const root = await core.createRetentionRoot({
    root_id: ids.root,
    root_kind: 'release',
    commit_urns: [createdCommit.value.urn],
  });
  assert.equal(root.value.urn, rootUrn);
  assert.equal(createdCommit.value.urn, commit);
  const workspaceId = `pack-ws-${suffix}`;
  const workspace = await core.createWorkspace({
    workspace_id: workspaceId,
    base_commit_urn: createdCommit.value.urn,
    owner: 'pack-author',
    expires_at: '2000-01-01T00:00:00Z',
  });
  assert.equal(workspace.created, true);
  const expiredWorkspace = await core.transitionWorkspace({
    workspace_id: workspaceId,
    status: 'expired',
    author: 'pack-author',
    expected_version: 1,
  });
  assert.equal(expiredWorkspace.changed, true);
  assert.equal(expiredWorkspace.value.properties['status'], 'expired');
  assert.equal(expiredWorkspace.value.properties['pointer_version'], 2);

  const orphan = await options.cas.put({
    bytes: Buffer.from(`pack orphan candidate ${suffix}`, 'utf8'),
    media_type: 'text/plain',
  });
  const orphanUrn = artifactBlobUrn(orphan.sha256);
  await options.graph.upsertNode({
    urn: orphanUrn,
    entity_type: 'ARTIFACT_BLOB',
    properties: { sha256: orphan.sha256, size_bytes: orphan.size_bytes },
  });
  const protectedSha = sha256Hex(Buffer.from(protectedContent, 'utf8'));
  assert.equal(protectedBlob.sha256, protectedSha);

  const createdJob = await core.createGcJob({
    job_id: ids.job,
    author: 'pack-alice',
    retention_root_urns: [root.value.urn],
    reclamation_approval_policy_version: policyVersion,
  });
  assert.equal(createdJob.created, true);
  assert.equal(createdJob.value.properties['reclamation_approval_required'], true);
  assert.equal(createdJob.value.properties['reclamation_approval_quorum'], 2);
  assert.equal(createdJob.value.properties['reclamation_approval_policy_version'], policyVersion);
  assert.equal(createdJob.value.properties['reclamation_approval_policy_sha256'], policySha);
  assert.equal(createdJob.value.properties['reclamation_approval_require_signatures'], true);
  assert.deepEqual(createdJob.value.properties['reclamation_approval_allowed_key_refs'], [
    'pack-key-bob',
    'pack-key-carol',
  ]);

  await core.executeGcJob({ job_id: ids.job, author: 'pack-alice' });
  const preview = await core.getGcJobReclamationPreview({ gc_job_urn: jobUrn });
  assert.ok(preview, 'expected reclamation preview');
  assert.equal(preview.execution_version, 1);
  assert.equal(preview.reclaimable, true);
  assert.equal(preview.approval_required, true);
  assert.equal(preview.approval_mode, 'quorum');
  assert.equal(preview.approval_quorum, 2);
  assert.equal(preview.approval_policy_id, null);
  assert.equal(preview.approval_policy_version, policyVersion);
  assert.equal(preview.approval_policy_sha256, policySha);
  assert.equal(preview.approval_require_signatures, true);
  assert.deepEqual(preview.approval_allowed_key_refs, ['pack-key-bob', 'pack-key-carol']);
  assert.equal(preview.approval_satisfied, false);
  assert.deepEqual(preview.approval_approvers, []);
  assert.ok(
    !preview.blockers.some((blocker) => blocker.blocker_kind === 'WORKSPACE'),
    'expired workspace must not block GC',
  );
  assert.ok(
    preview.candidate_blobs.some(
      (candidate) => candidate.urn === orphanUrn && candidate.sha256 === orphan.sha256,
    ),
    'orphan blob must be a candidate',
  );
  assert.ok(
    !preview.candidate_blobs.some((candidate) => candidate.sha256 === protectedSha),
    'protected blob must not be a candidate',
  );
  const planDigest = preview.plan_digest;

  const approvalBase = {
    job_id: ids.job,
    decision: 'approved' as const,
    expected_execution_version: 1,
    expected_plan_digest: planDigest,
  };
  const bobSignature = signPackApproval(
    { author: 'pack-bob', decision: 'approved', ...{
      expected_execution_version: 1,
      expected_plan_digest: planDigest,
    } },
    'pack-key-bob',
    bobKey.privateKey,
  );
  const bob = await core.submitGcJobReclamationApproval({
    ...approvalBase,
    author: 'pack-bob',
    signature: bobSignature,
  });
  assert.equal(bob.changed, true);
  assert.equal(bob.approval_version, 1);
  assert.equal(bob.approval_entry.urn, gcJobReclamationApprovalUrn(ids.job, 1));
  assert.equal(
    bob.approval_entry.properties['signature']
      ? (bob.approval_entry.properties['signature'] as Record<string, unknown>)['key_ref']
      : null,
    'pack-key-bob',
  );
  await assert.rejects(
    () =>
      core.reclaimGcJob({
        job_id: ids.job,
        author: 'pack-dave',
        expected_execution_version: 1,
        expected_plan_digest: planDigest,
        confirm_job_id: ids.job,
      }),
    (error: unknown) =>
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: unknown }).code === 'GC_RECLAMATION_APPROVAL_REQUIRED',
  );
  const carolSignature = signPackApproval(
    {
      author: 'pack-carol',
      decision: 'approved',
      expected_execution_version: 1,
      expected_plan_digest: planDigest,
      note: 'second packet',
    },
    'pack-key-carol',
    carolKey.privateKey,
  );
  const carol = await core.submitGcJobReclamationApproval({
    ...approvalBase,
    author: 'pack-carol',
    note: 'second packet',
    signature: carolSignature,
  });
  assert.equal(carol.changed, true);
  assert.equal(carol.approval_version, 2);
  const bobReplay = await core.submitGcJobReclamationApproval({
    ...approvalBase,
    author: 'pack-bob',
    signature: bobSignature,
  });
  assert.equal(bobReplay.changed, false);
  assert.equal(bobReplay.approval_version, 1);
  const satisfied = await core.getGcJobReclamationPreview({ gc_job_urn: jobUrn });
  assert.ok(satisfied);
  assert.deepEqual(satisfied.approval_approvers, ['pack-bob', 'pack-carol']);
  assert.equal(satisfied.approval_satisfied, true);
  assert.equal(satisfied.approval_require_signatures, true);
  assert.equal(satisfied.approval?.signature?.key_ref, 'pack-key-carol');
  assert.equal(satisfied.approval?.signature?.verified, true);

  const reclaimed = await core.reclaimGcJob({
    job_id: ids.job,
    author: 'pack-dave',
    expected_execution_version: 1,
    expected_plan_digest: planDigest,
    confirm_job_id: ids.job,
  });
  assert.equal(reclaimed.changed, true);
  assert.equal(reclaimed.reclamation_version, 1);
  assert.equal(reclaimed.reclamation_entry.urn, gcJobReclamationUrn(ids.job, 1));
  assert.equal(reclaimed.value.properties['status'], 'reclaimed');
  assert.equal(await options.cas.getBySha256(orphan.sha256), null);
  const protectedAfter = await options.cas.getBySha256(protectedSha);
  assert.equal(protectedAfter?.digest_verified, true);

  const executionUrn = gcJobExecutionUrn(ids.job, 1);
  const reclamationUrn = gcJobReclamationUrn(ids.job, 1);
  const approvalUrns = [
    gcJobReclamationApprovalUrn(ids.job, 1),
    gcJobReclamationApprovalUrn(ids.job, 2),
  ];
  const executions = await core.getGcJobExecutions({ gc_job_urn: jobUrn });
  assert.ok(executions);
  assert.equal(executions.execution_version, 1);
  assert.deepEqual(
    executions.executions.map((entry) => entry.urn),
    [executionUrn],
  );
  const reclamations = await core.getGcJobReclamations({ gc_job_urn: jobUrn });
  assert.ok(reclamations);
  assert.equal(reclamations.reclamation_version, 1);
  assert.deepEqual(
    reclamations.reclamations.map((entry) => entry.urn),
    [reclamationUrn],
  );
  const approvals = await core.getGcJobReclamationApprovals({ gc_job_urn: jobUrn });
  assert.ok(approvals);
  assert.equal(approvals.approval_version, 2);
  assert.deepEqual(
    approvals.approvals.map((entry) => entry.urn),
    approvalUrns,
  );

  if (options.reopen) {
    const reopenedGraph = await options.reopen();
    const reopenedCore = buildCore(reopenedGraph);
    const persistedJob = await reopenedCore.getGcJob({ gc_job_urn: jobUrn });
    assert.equal(persistedJob?.properties['status'], 'reclaimed');
    assert.equal(persistedJob?.properties['reclamation_version'], 1);
    const persistedExecution = await reopenedCore.getGcJobExecutions({ gc_job_urn: jobUrn });
    assert.ok(persistedExecution);
    assert.equal(persistedExecution.execution_version, 1);
    assert.deepEqual(
      persistedExecution.executions.map((entry) => entry.urn),
      [executionUrn],
    );
    const persistedReclamations = await reopenedCore.getGcJobReclamations({
      gc_job_urn: jobUrn,
    });
    assert.ok(persistedReclamations);
    assert.equal(persistedReclamations.reclamation_version, 1);
    assert.deepEqual(
      persistedReclamations.reclamations.map((entry) => entry.urn),
      [reclamationUrn],
    );
    const persistedApprovals = await reopenedCore.getGcJobReclamationApprovals({
      gc_job_urn: jobUrn,
    });
    assert.ok(persistedApprovals);
    assert.equal(persistedApprovals.approval_version, 2);
    assert.deepEqual(
      persistedApprovals.approvals.map((entry) => entry.urn),
      approvalUrns,
    );
    const persistedPreview = await reopenedCore.getGcJobReclamationPreview({
      gc_job_urn: jobUrn,
    });
    assert.ok(persistedPreview);
    assert.equal(persistedPreview.reclaimable, false);
    assert.equal(persistedPreview.candidate_count, 0);
    assert.equal(persistedPreview.approval_require_signatures, true);
    assert.equal(persistedPreview.approval_policy_version, policyVersion);
    assert.equal(persistedPreview.approval_policy_sha256, policySha);
    assert.equal(persistedPreview.approval_satisfied, false);
    assert.deepEqual(persistedPreview.approval_approvers, []);
    assert.equal(persistedPreview.approval?.signature?.verified, true);
    assert.equal(await options.cas.getBySha256(orphan.sha256), null);
    const protectedPersisted = await options.cas.getBySha256(protectedSha);
    assert.equal(protectedPersisted?.digest_verified, true);
    const roots = await reopenedCore.listRetentionRoots();
    assert.ok(roots.retention_roots.some((entry) => entry.urn === rootUrn));
    const persistedWorkspace = await reopenedCore.getWorkspaceDetails({
      workspace_urn: workspace.value.urn,
    });
    assert.equal(persistedWorkspace?.workspace.properties['status'], 'expired');
    assert.equal(persistedWorkspace?.workspace.properties['pointer_version'], 2);
    const persistedWorkspaceHistory = await reopenedCore.getWorkspaceHistory({
      workspace_urn: workspace.value.urn,
    });
    assert.equal(persistedWorkspaceHistory?.pointer_version, 2);
    assert.deepEqual(
      persistedWorkspaceHistory?.history.map((entry) => entry.properties['status']),
      ['active', 'expired'],
    );
    const manifests = await reopenedCore.listArtifactManifests();
    assert.ok(
      manifests.manifests.some((entry) => entry.urn === manifest.value.urn),
    );
  }

  return {
    job_urn: jobUrn,
    commit_urn: commit,
    root_urn: rootUrn,
    execution_urn: executionUrn,
    reclamation_urn: reclamationUrn,
    approval_urns: approvalUrns,
    protected_sha256: protectedSha,
    orphan_sha256: orphan.sha256,
  };
}
