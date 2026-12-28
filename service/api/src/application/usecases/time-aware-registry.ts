import type { TimeAwareRegistry } from '../../../../registry/application/time-aware/ports/time-aware-registry.js';
import type {
  CreateDraftWorkspaceFromRefInput,
  TransitionWorkspaceInput,
} from '../../contracts/time-aware/workspaces.js';
import type { MoveRefInput } from '../../contracts/time-aware/refs.js';
import type {
  ReclaimGcJobInput,
  SubmitGcJobReclamationApprovalInput,
} from '../../contracts/time-aware/gc-jobs.js';

export class TimeAwareRegistryUseCase {
  constructor(private readonly registry: TimeAwareRegistry) {}

  async getCommitDetails(input: { commit_urn: string; valid_at?: string | undefined; transaction_as_of?: string | undefined }) {
    return await this.registry.getCommitDetails(input);
  }

  async listCommits(input?: { valid_at?: string | undefined; transaction_as_of?: string | undefined }) {
    return await this.registry.listCommits(input);
  }

  async getRefDetails(
    input: { ref_urn: string; valid_at?: string | undefined; transaction_as_of?: string | undefined },
  ) {
    return await this.registry.getRefDetails(input);
  }

  async getRefHistory(
    input: { ref_urn: string; valid_at?: string | undefined; transaction_as_of?: string | undefined },
  ) {
    return await this.registry.getRefHistory(input);
  }

  async listRefs(input?: { commit_urn?: string | undefined; valid_at?: string | undefined; transaction_as_of?: string | undefined }) {
    return await this.registry.listRefs(input);
  }

  async moveRef(input: { ref_name: string } & MoveRefInput) {
    return await this.registry.moveRef({
      ref_name: input.ref_name,
      commit_urn: input.commit_urn,
      author: input.author,
      expected_version: input.expected_version,
      ...(input.transaction_time !== undefined ? { transaction_time: input.transaction_time } : {}),
      ...(input.valid_from !== undefined ? { valid_from: input.valid_from } : {}),
      ...(input.valid_to !== undefined ? { valid_to: input.valid_to } : {}),
    });
  }

  async getTagDetails(
    input: { tag_urn: string; valid_at?: string | undefined; transaction_as_of?: string | undefined },
  ) {
    return await this.registry.getTagDetails(input);
  }

  async listTags(input?: { commit_urn?: string | undefined; valid_at?: string | undefined; transaction_as_of?: string | undefined }) {
    return await this.registry.listTags(input);
  }

  async getWorkspaceDetails(
    input: { workspace_urn: string; valid_at?: string | undefined; transaction_as_of?: string | undefined },
  ) {
    return await this.registry.getWorkspaceDetails(input);
  }

  async getWorkspaceHistory(
    input: { workspace_urn: string; valid_at?: string | undefined; transaction_as_of?: string | undefined },
  ) {
    return await this.registry.getWorkspaceHistory(input);
  }

  async listWorkspaces(
    input?: { base_commit_urn?: string | undefined; valid_at?: string | undefined; transaction_as_of?: string | undefined },
  ) {
    return await this.registry.listWorkspaces(input);
  }

  async transitionWorkspace(input: { workspace_id: string } & TransitionWorkspaceInput) {
    return await this.registry.transitionWorkspace({
      workspace_id: input.workspace_id,
      status: input.status,
      author: input.author,
      expected_version: input.expected_version,
      ...(input.promotion_path !== undefined ? { promotion_path: input.promotion_path } : {}),
      ...(input.transaction_time !== undefined ? { transaction_time: input.transaction_time } : {}),
      ...(input.valid_from !== undefined ? { valid_from: input.valid_from } : {}),
      ...(input.valid_to !== undefined ? { valid_to: input.valid_to } : {}),
    });
  }

  async listArtifactManifests() {
    return await this.registry.listArtifactManifests();
  }

  async getArtifactManifestDetails(input: { manifest_urn: string }) {
    return await this.registry.getArtifactManifestDetails(input);
  }

  async listRetentionRoots() {
    return await this.registry.listRetentionRoots();
  }

  async analyzeRetentionRoot(
    input: { retention_root_urn: string; valid_at?: string | undefined; transaction_as_of?: string | undefined },
  ) {
    return await this.registry.analyzeRetentionRoot(input);
  }

  async previewGcPlan(
    input: { retention_root_urn: string; valid_at?: string | undefined; transaction_as_of?: string | undefined },
  ) {
    return await this.registry.previewGcPlan(input);
  }

  async listGcJobs() {
    return await this.registry.listGcJobs();
  }

  async getGcJobDetails(input: { gc_job_urn: string }) {
    return await this.registry.getGcJobDetails(input);
  }

  async getGcJobExecutions(input: { gc_job_urn: string }) {
    return await this.registry.getGcJobExecutions(input);
  }

  async getGcJobReclamationPreview(input: { gc_job_urn: string }) {
    return await this.registry.getGcJobReclamationPreview(input);
  }

  async getGcJobReclamations(input: { gc_job_urn: string }) {
    return await this.registry.getGcJobReclamations(input);
  }

  async getGcJobReclamationApprovals(input: { gc_job_urn: string }) {
    return await this.registry.getGcJobReclamationApprovals(input);
  }

  async submitGcJobReclamationApproval(
    input: { job_id: string } & SubmitGcJobReclamationApprovalInput,
  ) {
    return await this.registry.submitGcJobReclamationApproval({
      job_id: input.job_id,
      author: input.author,
      decision: input.decision,
      expected_execution_version: input.expected_execution_version,
      expected_plan_digest: input.expected_plan_digest,
      ...(input.note !== undefined ? { note: input.note } : {}),
    });
  }

  async reclaimGcJob(input: { job_id: string } & ReclaimGcJobInput) {
    return await this.registry.reclaimGcJob({
      job_id: input.job_id,
      author: input.author,
      expected_execution_version: input.expected_execution_version,
      expected_plan_digest: input.expected_plan_digest,
      confirm_job_id: input.confirm_job_id,
    });
  }

  async createGcJob(input: {
    job_id: string;
    author: string;
    retention_root_urns: string[];
    grace_period_days?: number;
    reclamation_approval_required?: boolean;
    reclamation_approval_quorum?: number;
    reclamation_approval_policy_id?: string;
  }) {
    return await this.registry.createGcJob({
      job_id: input.job_id,
      author: input.author,
      retention_root_urns: input.retention_root_urns,
      ...(typeof input.grace_period_days === 'number' ? { grace_period_days: input.grace_period_days } : {}),
      ...(typeof input.reclamation_approval_required === 'boolean'
        ? { reclamation_approval_required: input.reclamation_approval_required }
        : {}),
      ...(typeof input.reclamation_approval_quorum === 'number'
        ? { reclamation_approval_quorum: input.reclamation_approval_quorum }
        : {}),
      ...(typeof input.reclamation_approval_policy_id === 'string'
        ? { reclamation_approval_policy_id: input.reclamation_approval_policy_id }
        : {}),
    });
  }

  async executeGcJob(input: { job_id: string; author: string }) {
    return await this.registry.executeGcJob(input);
  }

  async replanGcJob(input: { job_id: string; author: string; expected_version: number }) {
    return await this.registry.replanGcJob(input);
  }

  async createDraftWorkspaceFromRef(input: { ref_name: string; workspace_id: string } & CreateDraftWorkspaceFromRefInput) {
    return await this.registry.createDraftWorkspaceFromRef({
      ref_name: input.ref_name,
      workspace_id: input.workspace_id,
      owner: input.owner,
      ...(input.expires_at ? { expires_at: input.expires_at } : {}),
      ...(input.promotion_path ? { promotion_path: input.promotion_path } : {}),
      ...(input.transaction_time !== undefined ? { transaction_time: input.transaction_time } : {}),
      ...(input.valid_from !== undefined ? { valid_from: input.valid_from } : {}),
      ...(input.valid_to !== undefined ? { valid_to: input.valid_to } : {}),
    });
  }
}
