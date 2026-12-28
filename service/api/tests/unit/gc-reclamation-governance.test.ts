import { describe, expect, it } from 'vitest';
import { generateKeyPairSync, sign as signBytes, type KeyObject } from 'node:crypto';

import { buildAppDependencies } from '../../src/app/dependencies.js';
import { buildApp } from '../../src/app/server.js';
import { loadEnv } from '../../src/infrastructure/config/env.js';
import { canonicalJsonString } from '../../../../service/registry/application/services/canonical-json.js';
import {
  CreateGcJobInputSchema,
  SubmitGcJobReclamationApprovalInputSchema,
} from '../../src/contracts/time-aware/gc-jobs.js';
import {
  CreatePolicyPackageInputSchema,
  PolicyPackageDetailsSchema,
} from '../../src/contracts/policy-packages.js';

const POLICY_SHAPES = {
  shapes: [
    {
      id: 'policy/gc-governance-shape',
      target: { entity_type: 'SKILL_VERSION' },
      properties: [
        {
          path: 'description',
          minCount: 1,
          maxCount: 1,
          datatype: 'string',
          message: 'description_required_by_policy',
        },
      ],
    },
  ],
};

async function buildTestApp() {
  const env = loadEnv({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: ':memory:',
    REGISTRY_GRAPH_BACKEND: 'memory',
    TIME_AWARE_GRAPH_BACKEND: 'memory',
  });
  const deps = buildAppDependencies(env);
  await deps.ready();
  const { token } = await deps.apiKeys.create({ owner_label: 'GC Governance Writer' });
  return { app: buildApp(deps), deps, token };
}

function authHeaders(token: string) {
  return { 'content-type': 'application/json', Authorization: `Bearer ${token}` };
}

async function registerKey(app: ReturnType<typeof buildApp>, token: string, keyRef: string) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const res = await app.request('/v1/public-keys', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({
      key_ref: keyRef,
      algorithm: 'ed25519',
      public_key_pem: publicKeyPem,
    }),
  });
  expect(res.status, await res.clone().text()).toBe(201);
  return { privateKey, publicKeyPem };
}

function approvalSignature(input: {
  job_id: string;
  author: string;
  decision: 'approved' | 'rejected';
  expected_execution_version: number;
  expected_plan_digest: string;
  note?: string;
}, privateKey: KeyObject, keyRef: string) {
  const payload = canonicalJsonString({
    type: 'signet.gc-reclamation-approval.v1',
    job_id: input.job_id,
    author: input.author,
    decision: input.decision,
    expected_execution_version: input.expected_execution_version,
    expected_plan_digest: input.expected_plan_digest,
    ...(input.note !== undefined ? { note: input.note } : {}),
  });
  const signature = signBytes(null, Buffer.from(payload, 'utf8'), privateKey).toString('base64');
  return { key_ref: keyRef, algorithm: 'ed25519', signature: `base64:${signature}` };
}

describe('GC reclamation governance', () => {
  it('validates policy-package reclamation rules and signed approval contracts', () => {
    expect(
      CreatePolicyPackageInputSchema.safeParse({
        policy_version: 'gc-policy/v1',
        author: 'pablo',
        shapes: POLICY_SHAPES,
        reclamation_approval: {
          quorum: 2,
          require_signed_approvals: true,
          allowed_approver_key_refs: ['kms://gc/bob', 'kms://gc/carol'],
        },
      }).success,
    ).toBe(true);
    for (const rule of [
      { quorum: 0 },
      { quorum: 11 },
      { quorum: 1, extra: true },
      { quorum: 1, require_signed_approvals: 'yes' },
      { quorum: 1, allowed_approver_key_refs: ['kms://gc/bob'] },
      {
        quorum: 1,
        require_signed_approvals: true,
        allowed_approver_key_refs: [],
      },
      {
        quorum: 1,
        require_signed_approvals: true,
        allowed_approver_key_refs: ['kms://gc/bob', 'kms://gc/bob'],
      },
      {
        quorum: 1,
        require_signed_approvals: true,
        allowed_approver_key_refs: [''],
      },
    ]) {
      expect(
        CreatePolicyPackageInputSchema.safeParse({
          policy_version: 'gc-policy/bad',
          author: 'pablo',
          shapes: POLICY_SHAPES,
          reclamation_approval: rule,
        }).success,
        JSON.stringify(rule),
      ).toBe(false);
    }
    expect(
      PolicyPackageDetailsSchema.safeParse({
        artifact_urn: 'urn:sg:artifact:sha256:' + 'a'.repeat(64),
        sha256: 'a'.repeat(64),
        policy_version: 'gc-policy/v1',
        created_by: 'pablo',
        created_at: '2026-01-01T00:00:00Z',
        shapes_format: 'legacy-json-v1',
        shapes: POLICY_SHAPES,
        gates: null,
        reclamation_approval: {
          quorum: 2,
          require_signed_approvals: true,
          allowed_approver_key_refs: ['kms://gc/bob'],
        },
      }).success,
    ).toBe(true);

    expect(
      CreateGcJobInputSchema.safeParse({
        job_id: 'job',
        author: 'pablo',
        retention_root_ids: ['root'],
        reclamation_approval_policy_version: 'gc-policy/v1',
      }).success,
    ).toBe(true);
    expect(
      CreateGcJobInputSchema.safeParse({
        job_id: 'job',
        author: 'pablo',
        retention_root_ids: ['root'],
        reclamation_approval_require_signatures: true,
      }).success,
    ).toBe(true);
    expect(
      CreateGcJobInputSchema.safeParse({
        job_id: 'job',
        author: 'pablo',
        retention_root_ids: ['root'],
        reclamation_approval_policy_version: 'x'.repeat(201),
      }).success,
    ).toBe(false);
    expect(
      SubmitGcJobReclamationApprovalInputSchema.safeParse({
        author: 'bob',
        decision: 'approved',
        expected_execution_version: 1,
        expected_plan_digest: 'a'.repeat(64),
        signature: {
          key_ref: 'kms://gc/bob',
          algorithm: 'ed25519',
          signature: 'base64:AAAA',
        },
      }).success,
    ).toBe(true);
    expect(
      SubmitGcJobReclamationApprovalInputSchema.safeParse({
        author: 'bob',
        decision: 'approved',
        expected_execution_version: 1,
        expected_plan_digest: 'a'.repeat(64),
        signature: {
          key_ref: 'kms://gc/bob',
          algorithm: 'ed25519',
          signature: 'base64:AAAA',
          extra: true,
        },
      }).success,
    ).toBe(false);
  });

  it('binds a policy package rule to a GC job and gates reclamation on signed approvals', async () => {
    const { app, token } = await buildTestApp();
    const headers = authHeaders(token);
    const bobKey = await registerKey(app, token, 'kms://gc/bob');
    const carolKey = await registerKey(app, token, 'kms://gc/carol');
    const otherKey = await registerKey(app, token, 'kms://gc/other');

    const packageBody = {
      policy_version: 'gc-policy/governed/v1',
      author: 'pablo',
      description: 'two signed reclamation approvals',
      shapes: POLICY_SHAPES,
      reclamation_approval: {
        quorum: 2,
        require_signed_approvals: true,
        allowed_approver_key_refs: ['kms://gc/carol', 'kms://gc/bob'],
      },
    };
    const packageCreated = await app.request('/v1/policy-packages', {
      method: 'POST',
      headers,
      body: JSON.stringify(packageBody),
    });
    expect(packageCreated.status, await packageCreated.clone().text()).toBe(201);
    const packagePayload = (await packageCreated.json()) as {
      policy_package: {
        policy_version: string;
        sha256: string;
        reclamation_approval: {
          quorum: number;
          require_signed_approvals: boolean;
          allowed_approver_key_refs?: string[];
        } | null;
      };
      created: boolean;
    };
    expect(packagePayload).toMatchObject({
      created: true,
      policy_package: {
        policy_version: 'gc-policy/governed/v1',
        reclamation_approval: {
          quorum: 2,
          require_signed_approvals: true,
          allowed_approver_key_refs: ['kms://gc/bob', 'kms://gc/carol'],
        },
      },
    });
    const packageSha = packagePayload.policy_package.sha256;
    const packageReplay = await app.request('/v1/policy-packages', {
      method: 'POST',
      headers,
      body: JSON.stringify(packageBody),
    });
    expect(packageReplay.status).toBe(200);
    await expect(packageReplay.json()).resolves.toMatchObject({ created: false });
    const packageRead = await app.request(
      `/v1/policy-packages/${encodeURIComponent('gc-policy/governed/v1')}`,
    );
    expect(packageRead.status).toBe(200);
    await expect(packageRead.json()).resolves.toMatchObject({
      reclamation_approval: {
        quorum: 2,
        require_signed_approvals: true,
        allowed_approver_key_refs: ['kms://gc/bob', 'kms://gc/carol'],
      },
    });

    const noRulePackage = await app.request('/v1/policy-packages', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        policy_version: 'gc-policy/no-rule/v1',
        author: 'pablo',
        shapes: POLICY_SHAPES,
      }),
    });
    expect(noRulePackage.status).toBe(201);
    const turtleRulePackage = await app.request('/v1/policy-packages', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        policy_version: 'gc-policy/turtle/v1',
        author: 'pablo',
        shapes_format: 'shacl-turtle',
        shapes:
          '@prefix sh: <http://www.w3.org/ns/shacl#> .\n<urn:policy:gc-governance> a sh:NodeShape ; sh:targetClass <urn:sg:entity-type:SKILL_VERSION> ; sh:property [ sh:path <urn:sg:property:description> ; sh:minCount 1 ; sh:message "description_required" ] .',
        reclamation_approval: { quorum: 1 },
      }),
    });
    expect(turtleRulePackage.status, await turtleRulePackage.clone().text()).toBe(201);
    await expect(turtleRulePackage.json()).resolves.toMatchObject({
      policy_package: {
        shapes_format: 'shacl-turtle',
        reclamation_approval: {
          quorum: 1,
          require_signed_approvals: false,
        },
      },
    });

    const root = await app.request('/v1/time-aware/retention-roots', {
      method: 'POST',
      headers,
      body: JSON.stringify({ root_id: 'root-gc-governance', root_kind: 'release' }),
    });
    expect(root.status).toBe(201);

    for (const invalidJob of [
      {
        job_id: 'gc-bad-policy-missing',
        author: 'alice',
        retention_root_ids: ['root-gc-governance'],
        reclamation_approval_policy_version: 'gc-policy/missing/v1',
      },
      {
        job_id: 'gc-bad-policy-no-rule',
        author: 'alice',
        retention_root_ids: ['root-gc-governance'],
        reclamation_approval_policy_version: 'gc-policy/no-rule/v1',
      },
      {
        job_id: 'gc-bad-policy-combined',
        author: 'alice',
        retention_root_ids: ['root-gc-governance'],
        reclamation_approval_policy_version: 'gc-policy/governed/v1',
        reclamation_approval_quorum: 2,
      },
      {
        job_id: 'gc-bad-policy-id-combined',
        author: 'alice',
        retention_root_ids: ['root-gc-governance'],
        reclamation_approval_policy_version: 'gc-policy/governed/v1',
        reclamation_approval_policy_id: 'release-quorum',
      },
      {
        job_id: 'gc-bad-signature-alone',
        author: 'alice',
        retention_root_ids: ['root-gc-governance'],
        reclamation_approval_require_signatures: true,
      },
      {
        job_id: 'gc-bad-policy-signature-override',
        author: 'alice',
        retention_root_ids: ['root-gc-governance'],
        reclamation_approval_policy_version: 'gc-policy/governed/v1',
        reclamation_approval_require_signatures: false,
      },
    ]) {
      const res = await app.request('/v1/time-aware/gc-jobs', {
        method: 'POST',
        headers,
        body: JSON.stringify(invalidJob),
      });
      expect(res.status, JSON.stringify(invalidJob)).toBe(409);
      await expect(res.json()).resolves.toMatchObject({
        error: { code: 'GC_JOB_CREATE_CONFLICT' },
      });
    }

    const jobId = 'gc-governed-job';
    const createdJob = await app.request('/v1/time-aware/gc-jobs', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        job_id: jobId,
        author: 'alice',
        retention_root_ids: ['root-gc-governance'],
        reclamation_approval_policy_version: 'gc-policy/governed/v1',
      }),
    });
    expect(createdJob.status, await createdJob.clone().text()).toBe(201);
    await expect(createdJob.json()).resolves.toMatchObject({
      created: true,
      gc_job: {
        properties: {
          reclamation_approval_required: true,
          reclamation_approval_quorum: 2,
          reclamation_approval_policy_version: 'gc-policy/governed/v1',
          reclamation_approval_policy_sha256: packageSha,
          reclamation_approval_require_signatures: true,
          reclamation_approval_allowed_key_refs: ['kms://gc/bob', 'kms://gc/carol'],
        },
      },
    });
    const jobReplay = await app.request('/v1/time-aware/gc-jobs', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        job_id: jobId,
        author: 'alice',
        retention_root_ids: ['root-gc-governance'],
        reclamation_approval_policy_version: 'gc-policy/governed/v1',
      }),
    });
    expect(jobReplay.status).toBe(200);
    await expect(jobReplay.json()).resolves.toMatchObject({ created: false });

    const executed = await app.request(`/v1/time-aware/gc-jobs/${jobId}/execute`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ author: 'alice' }),
    });
    expect(executed.status).toBe(200);
    const previewRes = await app.request(
      `/v1/time-aware/gc-jobs/${jobId}/reclamation-preview`,
    );
    expect(previewRes.status).toBe(200);
    const preview = (await previewRes.json()) as {
      execution_version: number;
      plan_digest: string;
      reclaimable: boolean;
      approval_policy_version: string | null;
      approval_policy_sha256: string | null;
      approval_require_signatures: boolean;
      approval_allowed_key_refs: string[];
    };
    expect(preview).toMatchObject({
      execution_version: 1,
      reclaimable: true,
      approval_required: true,
      approval_mode: 'quorum',
      approval_quorum: 2,
      approval_approvers: [],
      approval_policy_id: null,
      approval_policy_version: 'gc-policy/governed/v1',
      approval_policy_sha256: packageSha,
      approval_require_signatures: true,
      approval_allowed_key_refs: ['kms://gc/bob', 'kms://gc/carol'],
      approval_satisfied: false,
      approval: null,
    });

    const approvalBase = {
      author: 'bob',
      decision: 'approved' as const,
      expected_execution_version: 1,
      expected_plan_digest: preview.plan_digest,
      note: 'approved for cleanup',
    };
    const submitApproval = (body: Record<string, unknown>) =>
      app.request(`/v1/time-aware/gc-jobs/${jobId}/reclamation-approvals`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });

    const unsigned = await submitApproval(approvalBase);
    expect(unsigned.status).toBe(409);
    await expect(unsigned.json()).resolves.toMatchObject({
      error: { code: 'GC_JOB_RECLAMATION_APPROVAL_SIGNATURE_REQUIRED' },
    });
    const badSignature = await submitApproval({
      ...approvalBase,
      signature: {
        key_ref: 'kms://gc/bob',
        algorithm: 'ed25519',
        signature: `base64:${Buffer.alloc(64).toString('base64')}`,
      },
    });
    expect(badSignature.status).toBe(409);
    await expect(badSignature.json()).resolves.toMatchObject({
      error: { code: 'GC_JOB_RECLAMATION_APPROVAL_SIGNATURE_INVALID' },
    });
    const disallowedKey = await submitApproval({
      ...approvalBase,
      signature: approvalSignature(
        { job_id: jobId, ...approvalBase },
        otherKey.privateKey,
        'kms://gc/other',
      ),
    });
    expect(disallowedKey.status).toBe(409);
    await expect(disallowedKey.json()).resolves.toMatchObject({
      error: { code: 'GC_JOB_RECLAMATION_APPROVAL_SIGNATURE_INVALID' },
    });
    const untrustedKey = await submitApproval({
      ...approvalBase,
      signature: approvalSignature(
        { job_id: jobId, ...approvalBase },
        otherKey.privateKey,
        'kms://gc/missing',
      ),
    });
    expect(untrustedKey.status).toBe(409);
    await expect(untrustedKey.json()).resolves.toMatchObject({
      error: { code: 'GC_JOB_RECLAMATION_APPROVAL_SIGNATURE_INVALID' },
    });

    const bobSignature = approvalSignature(
      { job_id: jobId, ...approvalBase },
      bobKey.privateKey,
      'kms://gc/bob',
    );
    const bobApproval = await submitApproval({
      ...approvalBase,
      signature: bobSignature,
    });
    expect(bobApproval.status, await bobApproval.clone().text()).toBe(200);
    await expect(bobApproval.json()).resolves.toMatchObject({
      approval_version: 1,
      changed: true,
      approval_entry: {
        properties: {
          author: 'bob',
          decision: 'approved',
          note: 'approved for cleanup',
          signature: {
            key_ref: 'kms://gc/bob',
            algorithm: 'ed25519',
            signature: bobSignature.signature,
          },
        },
      },
    });
    const bobReplay = await submitApproval({
      ...approvalBase,
      signature: bobSignature,
    });
    expect(bobReplay.status).toBe(200);
    await expect(bobReplay.json()).resolves.toMatchObject({
      approval_version: 1,
      changed: false,
    });
    const previewOne = await (
      await app.request(`/v1/time-aware/gc-jobs/${jobId}/reclamation-preview`)
    ).json();
    expect(previewOne).toMatchObject({
      approval_approvers: ['bob'],
      approval_satisfied: false,
      approval: {
        approval_version: 1,
        author: 'bob',
        signature: {
          key_ref: 'kms://gc/bob',
          algorithm: 'ed25519',
          verified: true,
        },
      },
    });

    const carolSameKey = await submitApproval({
      author: 'carol',
      decision: 'approved',
      expected_execution_version: 1,
      expected_plan_digest: preview.plan_digest,
      signature: approvalSignature(
        {
          job_id: jobId,
          author: 'carol',
          decision: 'approved',
          expected_execution_version: 1,
          expected_plan_digest: preview.plan_digest,
        },
        bobKey.privateKey,
        'kms://gc/bob',
      ),
    });
    expect(carolSameKey.status).toBe(409);
    await expect(carolSameKey.json()).resolves.toMatchObject({
      error: { code: 'GC_JOB_RECLAMATION_APPROVAL_SIGNATURE_CONFLICT' },
    });

    const carolBase = {
      author: 'carol',
      decision: 'approved' as const,
      expected_execution_version: 1,
      expected_plan_digest: preview.plan_digest,
    };
    const carolApproval = await submitApproval({
      ...carolBase,
      signature: approvalSignature(
        { job_id: jobId, ...carolBase },
        carolKey.privateKey,
        'kms://gc/carol',
      ),
    });
    expect(carolApproval.status, await carolApproval.clone().text()).toBe(200);
    await expect(carolApproval.json()).resolves.toMatchObject({
      approval_version: 2,
      changed: true,
    });
    const previewTwo = await (
      await app.request(`/v1/time-aware/gc-jobs/${jobId}/reclamation-preview`)
    ).json();
    expect(previewTwo).toMatchObject({
      approval_approvers: ['bob', 'carol'],
      approval_satisfied: true,
      approval: {
        approval_version: 2,
        author: 'carol',
        signature: { key_ref: 'kms://gc/carol', verified: true },
      },
    });

    const reclaimBody = {
      author: 'dave',
      expected_execution_version: 1,
      expected_plan_digest: preview.plan_digest,
      confirm_job_id: jobId,
    };
    const approverReclaim = await app.request(
      `/v1/time-aware/gc-jobs/${jobId}/reclaim`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...reclaimBody, author: 'carol' }),
      },
    );
    expect(approverReclaim.status).toBe(409);
    await expect(approverReclaim.json()).resolves.toMatchObject({
      error: { code: 'GC_RECLAMATION_APPROVAL_REQUIRED' },
    });
    const reclaimed = await app.request(`/v1/time-aware/gc-jobs/${jobId}/reclaim`, {
      method: 'POST',
      headers,
      body: JSON.stringify(reclaimBody),
    });
    expect(reclaimed.status, await reclaimed.clone().text()).toBe(200);
    await expect(reclaimed.json()).resolves.toMatchObject({
      gc_job: { properties: { status: 'reclaimed' } },
      changed: true,
    });
    const history = await app.request(
      `/v1/time-aware/gc-jobs/${jobId}/reclamation-approvals`,
    );
    expect(history.status).toBe(200);
    await expect(history.json()).resolves.toMatchObject({
      approval_version: 2,
      approvals: [
        {
          properties: {
            approval_version: 1,
            author: 'bob',
            signature: { key_ref: 'kms://gc/bob' },
          },
        },
        {
          properties: {
            approval_version: 2,
            author: 'carol',
            signature: { key_ref: 'kms://gc/carol' },
          },
        },
      ],
    });
  });

  it('re-verifies signed approvals on preview/reclaim and fails closed after key revocation', async () => {
    const { app, token } = await buildTestApp();
    const headers = authHeaders(token);
    const bobKey = await registerKey(app, token, 'kms://gc/revocable-bob');
    const carolKey = await registerKey(app, token, 'kms://gc/revocable-carol');
    const root = await app.request('/v1/time-aware/retention-roots', {
      method: 'POST',
      headers,
      body: JSON.stringify({ root_id: 'root-gc-revocation', root_kind: 'release' }),
    });
    expect(root.status).toBe(201);
    const jobId = 'gc-signed-direct-job';
    const created = await app.request('/v1/time-aware/gc-jobs', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        job_id: jobId,
        author: 'alice',
        retention_root_ids: ['root-gc-revocation'],
        reclamation_approval_required: true,
        reclamation_approval_quorum: 1,
        reclamation_approval_require_signatures: true,
      }),
    });
    expect(created.status, await created.clone().text()).toBe(201);
    await expect(created.json()).resolves.toMatchObject({
      gc_job: {
        properties: {
          reclamation_approval_required: true,
          reclamation_approval_quorum: 1,
          reclamation_approval_require_signatures: true,
        },
      },
    });
    const executed = await app.request(`/v1/time-aware/gc-jobs/${jobId}/execute`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ author: 'alice' }),
    });
    expect(executed.status).toBe(200);
    const previewRes = await app.request(
      `/v1/time-aware/gc-jobs/${jobId}/reclamation-preview`,
    );
    const preview = (await previewRes.json()) as {
      plan_digest: string;
    };
    const approvalBase = {
      author: 'bob',
      decision: 'approved' as const,
      expected_execution_version: 1,
      expected_plan_digest: preview.plan_digest,
    };
    const approved = await app.request(
      `/v1/time-aware/gc-jobs/${jobId}/reclamation-approvals`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ...approvalBase,
          signature: approvalSignature(
            { job_id: jobId, ...approvalBase },
            bobKey.privateKey,
            'kms://gc/revocable-bob',
          ),
        }),
      },
    );
    expect(approved.status, await approved.clone().text()).toBe(200);
    const beforeRevoke = await (
      await app.request(`/v1/time-aware/gc-jobs/${jobId}/reclamation-preview`)
    ).json();
    expect(beforeRevoke).toMatchObject({
      approval_approvers: ['bob'],
      approval_satisfied: true,
      approval: { signature: { verified: true } },
    });
    const revoke = await app.request(
      `/v1/public-keys/${encodeURIComponent('kms://gc/revocable-bob')}/revoke`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ author: 'operator', reason: 'compromised' }),
      },
    );
    expect(revoke.status, await revoke.clone().text()).toBe(200);
    const afterRevoke = await (
      await app.request(`/v1/time-aware/gc-jobs/${jobId}/reclamation-preview`)
    ).json();
    expect(afterRevoke).toMatchObject({
      approval_approvers: [],
      approval_satisfied: false,
      approval: { signature: { verified: false } },
    });
    const blocked = await app.request(`/v1/time-aware/gc-jobs/${jobId}/reclaim`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        author: 'dave',
        expected_execution_version: 1,
        expected_plan_digest: preview.plan_digest,
        confirm_job_id: jobId,
      }),
    });
    expect(blocked.status).toBe(409);
    await expect(blocked.json()).resolves.toMatchObject({
      error: { code: 'GC_RECLAMATION_APPROVAL_REQUIRED' },
    });
    const carolBase = {
      author: 'carol',
      decision: 'approved' as const,
      expected_execution_version: 1,
      expected_plan_digest: preview.plan_digest,
    };
    const carolApproved = await app.request(
      `/v1/time-aware/gc-jobs/${jobId}/reclamation-approvals`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ...carolBase,
          signature: approvalSignature(
            { job_id: jobId, ...carolBase },
            carolKey.privateKey,
            'kms://gc/revocable-carol',
          ),
        }),
      },
    );
    expect(carolApproved.status, await carolApproved.clone().text()).toBe(200);
    const afterCarol = await (
      await app.request(`/v1/time-aware/gc-jobs/${jobId}/reclamation-preview`)
    ).json();
    expect(afterCarol).toMatchObject({
      approval_approvers: ['carol'],
      approval_satisfied: true,
    });
  });
});
