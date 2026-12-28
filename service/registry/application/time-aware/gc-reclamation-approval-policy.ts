import { canonicalJsonString } from '../services/canonical-json.js';
import { MAX_GC_RECLAMATION_APPROVAL_QUORUM } from '../services/gc-reclamation-approval-rule.js';

export { MAX_GC_RECLAMATION_APPROVAL_QUORUM };
export const GC_RECLAMATION_APPROVAL_POLICY_ID_PATTERN =
  /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/;

export type GcReclamationApprovalPolicy = {
  quorum: number;
  description?: string;
};

export type GcReclamationApprovalPolicies = Readonly<
  Record<string, GcReclamationApprovalPolicy>
>;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Parse deployment-configured GC reclamation approval policies from a JSON
 * object string (`{ "<policy-id>": { "quorum": 2, "description": "..." } }`).
 * Fails closed on malformed JSON, invalid policy ids, unknown keys, or
 * out-of-range quorum values so a bad deployment config cannot silently
 * weaken an approval gate.
 */
export function parseGcReclamationApprovalPolicies(
  raw: string | undefined,
): GcReclamationApprovalPolicies {
  if (raw === undefined || raw.trim() === '') return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    throw new Error('GC_RECLAMATION_APPROVAL_POLICIES must be valid JSON.');
  }
  if (!isPlainObject(parsed)) {
    throw new Error('GC_RECLAMATION_APPROVAL_POLICIES must be a JSON object.');
  }
  const policies: Record<string, GcReclamationApprovalPolicy> = {};
  for (const [policyId, rawPolicy] of Object.entries(parsed)) {
    if (!GC_RECLAMATION_APPROVAL_POLICY_ID_PATTERN.test(policyId)) {
      throw new Error(
        `GC_RECLAMATION_APPROVAL_POLICIES policy id is invalid: ${policyId}`,
      );
    }
    if (!isPlainObject(rawPolicy)) {
      throw new Error(
        `GC_RECLAMATION_APPROVAL_POLICIES policy ${policyId} must be an object.`,
      );
    }
    const keys = Object.keys(rawPolicy).sort();
    if (
      keys.some((key) => key !== 'quorum' && key !== 'description') ||
      !Object.prototype.hasOwnProperty.call(rawPolicy, 'quorum')
    ) {
      throw new Error(
        `GC_RECLAMATION_APPROVAL_POLICIES policy ${policyId} accepts only quorum and optional description.`,
      );
    }
    const quorum = rawPolicy['quorum'];
    if (
      typeof quorum !== 'number' ||
      !Number.isSafeInteger(quorum) ||
      quorum < 1 ||
      quorum > MAX_GC_RECLAMATION_APPROVAL_QUORUM
    ) {
      throw new Error(
        `GC_RECLAMATION_APPROVAL_POLICIES policy ${policyId} quorum must be an integer from 1 to ${MAX_GC_RECLAMATION_APPROVAL_QUORUM}.`,
      );
    }
    const description = rawPolicy['description'];
    if (
      description !== undefined &&
      (typeof description !== 'string' ||
        description.length === 0 ||
        description.length > 500)
    ) {
      throw new Error(
        `GC_RECLAMATION_APPROVAL_POLICIES policy ${policyId} description must be 1-500 characters.`,
      );
    }
    policies[policyId] = {
      quorum,
      ...(description !== undefined ? { description } : {}),
    };
  }
  return policies;
}

export type GcReclamationApprovalPolicyPackage = {
  policy_version: string;
  policy_sha256: string;
  quorum: number;
  require_signed_approvals: boolean;
  allowed_approver_key_refs?: string[];
};

export type GcReclamationApprovalPolicyPackageResolver = (
  policyVersion: string,
) => Promise<GcReclamationApprovalPolicyPackage | null>;

export type GcReclamationApprovalKeyResolutionInput = {
  key_ref: string;
  at: string;
  require_current: boolean;
};

export type GcReclamationApprovalKeyMaterial = {
  algorithm: string;
  public_key_pem: string;
};

export type GcReclamationApprovalKeyResolver = (
  input: GcReclamationApprovalKeyResolutionInput,
) => Promise<GcReclamationApprovalKeyMaterial | null>;

/**
 * Canonical bytes signed for GC reclamation approval evidence. Clients sign
 * the UTF-8 canonical JSON of this object (JCS) with a trusted key; the
 * server verifies it at submission and re-verifies it when gating previews
 * and reclamation.
 */
export function gcReclamationApprovalSignaturePayload(input: {
  job_id: string;
  author: string;
  decision: 'approved' | 'rejected';
  expected_execution_version: number;
  expected_plan_digest: string;
  note?: string;
}): string {
  return canonicalJsonString({
    type: 'signet.gc-reclamation-approval.v1',
    job_id: input.job_id,
    author: input.author,
    decision: input.decision,
    expected_execution_version: input.expected_execution_version,
    expected_plan_digest: input.expected_plan_digest,
    ...(input.note !== undefined ? { note: input.note } : {}),
  });
}
