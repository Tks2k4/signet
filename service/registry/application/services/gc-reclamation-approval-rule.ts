export const MAX_GC_RECLAMATION_APPROVAL_QUORUM = 10;
export const MAX_GC_RECLAMATION_APPROVAL_KEY_REFS = 64;

export type GcReclamationApprovalRule = {
  quorum: number;
  require_signed_approvals: boolean;
  allowed_approver_key_refs?: string[];
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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

/**
 * Strict policy-package reclamation approval rule parser. Invalid shapes,
 * unknown keys, out-of-range quorum, or an allowed-key allowlist without a
 * signature requirement fail closed so a governance policy cannot silently
 * weaken reclamation approval.
 */
export function parseGcReclamationApprovalRule(raw: unknown): GcReclamationApprovalRule {
  if (!isPlainObject(raw)) {
    throw new Error('reclamation_approval must be an object.');
  }
  const allowedKeys = new Set([
    'quorum',
    'require_signed_approvals',
    'allowed_approver_key_refs',
  ]);
  for (const key of Object.keys(raw)) {
    if (!allowedKeys.has(key)) {
      throw new Error(`reclamation_approval accepts only quorum, require_signed_approvals, and allowed_approver_key_refs (unknown key: ${key}).`);
    }
  }
  const quorum = raw['quorum'];
  if (
    typeof quorum !== 'number' ||
    !Number.isSafeInteger(quorum) ||
    quorum < 1 ||
    quorum > MAX_GC_RECLAMATION_APPROVAL_QUORUM
  ) {
    throw new Error(
      `reclamation_approval quorum must be an integer from 1 to ${MAX_GC_RECLAMATION_APPROVAL_QUORUM}.`,
    );
  }
  const rawRequireSigned = raw['require_signed_approvals'];
  if (rawRequireSigned !== undefined && typeof rawRequireSigned !== 'boolean') {
    throw new Error('reclamation_approval require_signed_approvals must be a boolean.');
  }
  const requireSigned = rawRequireSigned === true;
  const rawAllowed = raw['allowed_approver_key_refs'];
  let allowedKeyRefs: string[] | undefined;
  if (rawAllowed !== undefined) {
    if (!Array.isArray(rawAllowed) || rawAllowed.length === 0 || rawAllowed.length > MAX_GC_RECLAMATION_APPROVAL_KEY_REFS) {
      throw new Error(
        `reclamation_approval allowed_approver_key_refs must contain 1 to ${MAX_GC_RECLAMATION_APPROVAL_KEY_REFS} key refs.`,
      );
    }
    const seen = new Set<string>();
    for (const item of rawAllowed) {
      if (
        typeof item !== 'string' ||
        item.length === 0 ||
        item.length > 500 ||
        hasLoneSurrogate(item)
      ) {
        throw new Error('reclamation_approval allowed_approver_key_refs entries must be 1-500 well-formed characters.');
      }
      if (seen.has(item)) {
        throw new Error('reclamation_approval allowed_approver_key_refs must not contain duplicates.');
      }
      seen.add(item);
    }
    if (!requireSigned) {
      throw new Error(
        'reclamation_approval allowed_approver_key_refs requires require_signed_approvals=true.',
      );
    }
    allowedKeyRefs = [...seen].sort();
  }
  return {
    quorum,
    require_signed_approvals: requireSigned,
    ...(allowedKeyRefs ? { allowed_approver_key_refs: allowedKeyRefs } : {}),
  };
}
