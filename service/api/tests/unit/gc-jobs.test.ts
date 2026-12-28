import { describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { buildAppDependencies } from '../../src/app/dependencies.js';
import { buildApp } from '../../src/app/server.js';
import { loadEnv } from '../../src/infrastructure/config/env.js';
import { JsonFileGraphStore } from '../../../../service/registry/domain/signet/db/graph/freeform/registry/json-file-graph-store.js';
import { artifactBlobUrn } from '../../../../service/registry/domain/signet/db/graph/freeform/registry/urn.js';
import {
  TimeAwareGcJobExecutionsSchema,
  TimeAwareGcJobReclamationApprovalsSchema,
} from '../../src/contracts/time-aware/common.js';
import { parseGcReclamationApprovalPolicies } from '../../../../service/registry/application/time-aware/gc-reclamation-approval-policy.js';
import {
  CreateGcJobInputSchema,
  ReclaimGcJobInputSchema,
  ReclaimGcJobOutputSchema,
  ReplanGcJobInputSchema,
  ReplanGcJobOutputSchema,
  SubmitGcJobReclamationApprovalInputSchema,
  SubmitGcJobReclamationApprovalOutputSchema,
} from '../../src/contracts/time-aware/gc-jobs.js';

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
  const { token } = await deps.apiKeys.create({ owner_label: 'GC Writer' });
  return { app: buildApp(deps), deps, token };
}

describe('durable GC job seam', () => {
  it('creates and executes a durable GC job over HTTP', async () => { 
    const { app, deps, token } = await buildTestApp();
    const headers = { 'content-type': 'application/json', Authorization: `Bearer ${token}` };

    const root = await deps.timeAwareCore.createRetentionRoot({
      root_id: 'root-1',
      root_kind: 'workspace',
      description: 'retention root for gc test',
    });
    expect(root.created).toBe(true);

    const create = await app.request('/v1/time-aware/gc-jobs', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        job_id: 'gc-job-1',
        author: 'pablo',
        retention_root_ids: ['root-1'],
        grace_period_days: 30,
      }),
    });
    expect(create.status).toBe(201);
    await expect(create.json()).resolves.toMatchObject({
      gc_job: {
        properties: {
          job_id: 'gc-job-1',
          status: 'planned',
          grace_period_days: 30,
        },
      },
      created: true,
    });

    // Idempotent re-create.
    const recreate = await app.request('/v1/time-aware/gc-jobs', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        job_id: 'gc-job-1',
        author: 'pablo',
        retention_root_ids: ['root-1'],
        grace_period_days: 30,
      }),
    });
    expect(recreate.status).toBe(200);
    await expect(recreate.json()).resolves.toMatchObject({ created: false });

    // Execute: durable non-destructive plan record.
    const execute = await app.request('/v1/time-aware/gc-jobs/gc-job-1/execute', {
      method: 'POST',
      headers,
      body: JSON.stringify({ author: 'pablo' }),
    });
    expect(execute.status).toBe(200);
    await expect(execute.json()).resolves.toMatchObject({
      gc_job: {
        properties: {
          job_id: 'gc-job-1',
          status: 'completed',
          executed_by: 'pablo',
          execution_mode: 'plan_only',
          analyzed_root_count: 1,
        },
      },
    });

    // Execution is idempotent.
    const reexecute = await app.request('/v1/time-aware/gc-jobs/gc-job-1/execute', {
      method: 'POST',
      headers,
      body: JSON.stringify({ author: 'pablo' }),
    });
    expect(reexecute.status).toBe(200);
    await expect(reexecute.json()).resolves.toMatchObject({
      gc_job: { properties: { status: 'completed' } },
    });

    // The job is listed through the read plane.
    const list = await app.request('/v1/time-aware/gc-jobs');
    expect(list.status).toBe(200);
    const listBody = (await list.json()) as { gc_jobs: Array<{ properties: Record<string, unknown> }> };
    expect(listBody.gc_jobs.some((job) => job.properties['job_id'] === 'gc-job-1')).toBe(true);
  });

  it('returns 404 when executing an unknown GC job', async () => {
    const { app, token } = await buildTestApp();
    const execute = await app.request('/v1/time-aware/gc-jobs/missing/execute', {
      method: 'POST',
      headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ author: 'pablo' }),
    });
    expect(execute.status).toBe(404);
    await expect(execute.json()).resolves.toMatchObject({ error: { code: 'GC_JOB_NOT_FOUND' } });
  });
  it('records immutable GC job executions and replans with optimistic versions', async () => {
    const { app, deps, token } = await buildTestApp();
    const headers = { 'content-type': 'application/json', Authorization: `Bearer ${token}` };

    const root = await deps.timeAwareCore.createRetentionRoot({
      root_id: 'root-history',
      root_kind: 'workspace',
      description: 'root for GC execution history',
    });
    expect(root.created).toBe(true);

    const create = await app.request('/v1/time-aware/gc-jobs', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        job_id: 'gc-job-history',
        author: 'pablo',
        retention_root_ids: ['root-history'],
        grace_period_days: 5,
      }),
    });
    expect(create.status).toBe(201);

    const plannedReplan = await app.request('/v1/time-aware/gc-jobs/gc-job-history/replan', {
      method: 'POST',
      headers,
      body: JSON.stringify({ author: 'pablo', expected_version: 0 }),
    });
    expect(plannedReplan.status).toBe(409);
    await expect(plannedReplan.json()).resolves.toMatchObject({
      error: { code: 'GC_JOB_REPLAN_CONFLICT' },
    });

    const execute = await app.request('/v1/time-aware/gc-jobs/gc-job-history/execute', {
      method: 'POST',
      headers,
      body: JSON.stringify({ author: 'pablo' }),
    });
    expect(execute.status).toBe(200);
    await expect(execute.json()).resolves.toMatchObject({
      gc_job: {
        properties: {
          job_id: 'gc-job-history',
          status: 'completed',
          execution_mode: 'plan_only',
          execution_version: 1,
          analyzed_root_count: 1,
          candidate_blob_count: 0,
        },
      },
    });

    const initialHistory = await app.request('/v1/time-aware/gc-jobs/gc-job-history/executions');
    expect(initialHistory.status).toBe(200);
    await expect(initialHistory.json()).resolves.toMatchObject({
      gc_job: {
        urn: 'urn:sg:gc-job:gc-job-history',
        properties: { execution_version: 1 },
      },
      execution_version: 1,
      executions: [
        {
          urn: 'urn:sg:gc-job-execution:gc-job-history:v1',
          properties: {
            job_id: 'gc-job-history',
            job_urn: 'urn:sg:gc-job:gc-job-history',
            execution_version: 1,
            operation: 'execute',
            execution_mode: 'plan_only',
            author: 'pablo',
            analyzed_root_count: 1,
            candidate_blob_count: 0,
            protected_blob_count: 0,
            blocker_count: 0,
            root_summaries: [
              {
                retention_root_urn: root.value.urn,
                candidate_blob_count: 0,
                protected_blob_count: 0,
                blocker_count: 0,
              },
            ],
          },
        },
      ],
    });

    // Change the graph so the next plan sees a candidate blob.
    await deps.timeAwareCore.createArtifactManifest({
      manifest_id: 'orphan-after-execute',
      author: 'pablo',
      artifact_blobs: [{ content: 'orphan blob after execute', encoding: 'utf8' }],
    });

    const { token: readOnlyToken } = await deps.apiKeys.create({
      owner_label: 'read only',
      scopes: ['read'],
    });
    const readOnlyReplan = await app.request('/v1/time-aware/gc-jobs/gc-job-history/replan', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        Authorization: `Bearer ${readOnlyToken}`,
      },
      body: JSON.stringify({ author: 'pablo', expected_version: 1 }),
    });
    expect(readOnlyReplan.status).toBe(403);

    const invalidReplan = await app.request('/v1/time-aware/gc-jobs/gc-job-history/replan', {
      method: 'POST',
      headers,
      body: JSON.stringify({ author: 'pablo', expected_version: -1 }),
    });
    expect(invalidReplan.status).toBe(400);
    const extraKeyReplan = await app.request('/v1/time-aware/gc-jobs/gc-job-history/replan', {
      method: 'POST',
      headers,
      body: JSON.stringify({ author: 'pablo', expected_version: 1, unexpected: true }),
    });
    expect(extraKeyReplan.status).toBe(400);
    await expect(extraKeyReplan.json()).resolves.toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });

    const replan = await app.request('/v1/time-aware/gc-jobs/gc-job-history/replan', {
      method: 'POST',
      headers,
      body: JSON.stringify({ author: 'bob', expected_version: 1 }),
    });
    expect(replan.status).toBe(200);
    await expect(replan.json()).resolves.toMatchObject({
      gc_job: {
        urn: 'urn:sg:gc-job:gc-job-history',
        properties: {
          execution_version: 2,
          execution_count: 2,
          executed_by: 'bob',
          candidate_blob_count: 1,
        },
      },
      execution_version: 2,
      changed: true,
      execution_entry: {
        urn: 'urn:sg:gc-job-execution:gc-job-history:v2',
        properties: {
          execution_version: 2,
          operation: 'replan',
          author: 'bob',
          analyzed_root_count: 1,
          candidate_blob_count: 1,
          root_summaries: [
            {
              retention_root_urn: root.value.urn,
              candidate_blob_count: 1,
            },
          ],
        },
      },
    });

    const replay = await app.request('/v1/time-aware/gc-jobs/gc-job-history/replan', {
      method: 'POST',
      headers,
      body: JSON.stringify({ author: 'bob', expected_version: 1 }),
    });
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({
      execution_version: 2,
      changed: false,
      execution_entry: { urn: 'urn:sg:gc-job-execution:gc-job-history:v2' },
    });

    const staleReplan = await app.request('/v1/time-aware/gc-jobs/gc-job-history/replan', {
      method: 'POST',
      headers,
      body: JSON.stringify({ author: 'carol', expected_version: 1 }),
    });
    expect(staleReplan.status).toBe(409);
    await expect(staleReplan.json()).resolves.toMatchObject({
      error: { code: 'GC_JOB_REPLAN_CONFLICT' },
    });

    const reexecute = await app.request('/v1/time-aware/gc-jobs/gc-job-history/execute', {
      method: 'POST',
      headers,
      body: JSON.stringify({ author: 'pablo' }),
    });
    expect(reexecute.status).toBe(200);
    await expect(reexecute.json()).resolves.toMatchObject({
      gc_job: { properties: { status: 'completed', execution_version: 2 } },
    });

    const history = await app.request('/v1/time-aware/gc-jobs/gc-job-history/executions');
    expect(history.status).toBe(200);
    await expect(history.json()).resolves.toMatchObject({
      execution_version: 2,
      executions: [
        {
          urn: 'urn:sg:gc-job-execution:gc-job-history:v1',
          properties: { operation: 'execute', execution_version: 1 },
        },
        {
          urn: 'urn:sg:gc-job-execution:gc-job-history:v2',
          properties: { operation: 'replan', execution_version: 2 },
        },
      ],
    });

    const missingHistory = await app.request('/v1/time-aware/gc-jobs/missing/executions');
    expect(missingHistory.status).toBe(404);
    await expect(missingHistory.json()).resolves.toMatchObject({
      error: { code: 'GC_JOB_NOT_FOUND' },
    });
    const missingReplan = await app.request('/v1/time-aware/gc-jobs/missing/replan', {
      method: 'POST',
      headers,
      body: JSON.stringify({ author: 'pablo', expected_version: 0 }),
    });
    expect(missingReplan.status).toBe(404);
    await expect(missingReplan.json()).resolves.toMatchObject({
      error: { code: 'GC_JOB_NOT_FOUND' },
    });
  });

  it('supports encoded GC job ids across execute, replan, and execution history', async () => {
    const { app, deps, token } = await buildTestApp();
    const headers = { 'content-type': 'application/json', Authorization: `Bearer ${token}` };
    await deps.timeAwareCore.createRetentionRoot({
      root_id: 'root-encoded',
      root_kind: 'workspace',
    });
    const jobId = 'gc/job 1:2';
    const encodedJobId = encodeURIComponent(jobId);

    const create = await app.request('/v1/time-aware/gc-jobs', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        job_id: jobId,
        author: 'pablo',
        retention_root_ids: ['root-encoded'],
      }),
    });
    expect(create.status).toBe(201);
    await expect(create.json()).resolves.toMatchObject({
      gc_job: { properties: { job_id: jobId } },
    });

    const execute = await app.request(
      `/v1/time-aware/gc-jobs/${encodedJobId}/execute`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ author: 'pablo' }),
      },
    );
    expect(execute.status).toBe(200);
    await expect(execute.json()).resolves.toMatchObject({
      gc_job: { properties: { job_id: jobId, execution_version: 1 } },
    });

    const replan = await app.request(
      `/v1/time-aware/gc-jobs/${encodedJobId}/replan`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ author: 'bob', expected_version: 1 }),
      },
    );
    expect(replan.status).toBe(200);
    await expect(replan.json()).resolves.toMatchObject({
      gc_job: { properties: { job_id: jobId, execution_version: 2 } },
      execution_version: 2,
      changed: true,
      execution_entry: {
        urn: `urn:sg:gc-job-execution:${encodeURIComponent(jobId)}:v2`,
      },
    });

    const history = await app.request(
      `/v1/time-aware/gc-jobs/${encodedJobId}/executions`,
    );
    expect(history.status).toBe(200);
    await expect(history.json()).resolves.toMatchObject({
      execution_version: 2,
      executions: [
        { urn: `urn:sg:gc-job-execution:${encodeURIComponent(jobId)}:v1` },
        { urn: `urn:sg:gc-job-execution:${encodeURIComponent(jobId)}:v2` },
      ],
    });
  });

  it('validates GC execution and replan contract schemas strictly', () => {
    expect(
      ReplanGcJobInputSchema.safeParse({ author: 'pablo', expected_version: 1 }).success,
    ).toBe(true);
    expect(
      ReplanGcJobInputSchema.safeParse({
        author: 'pablo',
        expected_version: 1,
        unexpected: true,
      }).success,
    ).toBe(false);
    expect(
      ReplanGcJobInputSchema.safeParse({ author: 'pablo', expected_version: -1 }).success,
    ).toBe(false);
    expect(
      ReplanGcJobInputSchema.safeParse({ author: 'pablo', expected_version: 1.5 }).success,
    ).toBe(false);
    expect(
      ReplanGcJobInputSchema.safeParse({ author: 'pablo', expected_version: 9_999 }).success,
    ).toBe(true);
    expect(
      ReplanGcJobInputSchema.safeParse({ author: 'pablo', expected_version: 10_000 }).success,
    ).toBe(false);
    expect(
      CreateGcJobInputSchema.safeParse({
        job_id: 'bad\ud800id',
        author: 'pablo',
        retention_root_ids: ['root-1'],
      }).success,
    ).toBe(false);
    expect(
      CreateGcJobInputSchema.safeParse({
        job_id: 'job-approval',
        author: 'pablo',
        retention_root_ids: ['root-1'],
        reclamation_approval_required: true,
      }).success,
    ).toBe(true);
    for (const payload of [
      {
        job_id: 'job-quorum',
        author: 'pablo',
        retention_root_ids: ['root-1'],
        reclamation_approval_required: true,
        reclamation_approval_quorum: 2,
      },
      {
        job_id: 'job-policy',
        author: 'pablo',
        retention_root_ids: ['root-1'],
        reclamation_approval_policy_id: 'release-quorum',
      },
    ]) {
      expect(CreateGcJobInputSchema.safeParse(payload).success).toBe(true);
    }
    for (const payload of [
      {
        job_id: 'job-quorum',
        author: 'pablo',
        retention_root_ids: ['root-1'],
        reclamation_approval_required: true,
        reclamation_approval_quorum: 0,
      },
      {
        job_id: 'job-quorum',
        author: 'pablo',
        retention_root_ids: ['root-1'],
        reclamation_approval_required: true,
        reclamation_approval_quorum: 11,
      },
      {
        job_id: 'job-quorum',
        author: 'pablo',
        retention_root_ids: ['root-1'],
        reclamation_approval_required: true,
        reclamation_approval_quorum: 1.5,
      },
      {
        job_id: 'job-policy',
        author: 'pablo',
        retention_root_ids: ['root-1'],
        reclamation_approval_policy_id: ' bad policy',
      },
      {
        job_id: 'job-policy',
        author: 'pablo',
        retention_root_ids: ['root-1'],
        reclamation_approval_policy_id: 'x'.repeat(101),
      },
    ]) {
      expect(CreateGcJobInputSchema.safeParse(payload).success).toBe(false);
    }
    expect(
      CreateGcJobInputSchema.safeParse({
        job_id: 'job-approval',
        author: 'pablo',
        retention_root_ids: ['root-1'],
        reclamation_approval_required: 'yes',
      }).success,
    ).toBe(false);
    const planDigest = 'a'.repeat(64);
    expect(
      ReclaimGcJobInputSchema.safeParse({
        author: 'pablo',
        expected_execution_version: 1,
        expected_plan_digest: planDigest,
        confirm_job_id: 'job-1',
      }).success,
    ).toBe(true);
    expect(
      ReclaimGcJobInputSchema.safeParse({
        author: 'pablo',
        expected_execution_version: 10_000,
        expected_plan_digest: planDigest,
        confirm_job_id: 'job-1',
      }).success,
    ).toBe(true);
    for (const payload of [
      {
        author: 'pablo',
        expected_execution_version: 1,
        expected_plan_digest: planDigest,
        confirm_job_id: 'job-1',
        unexpected: true,
      },
      {
        author: 'pablo',
        expected_execution_version: 10_001,
        expected_plan_digest: planDigest,
        confirm_job_id: 'job-1',
      },
      {
        author: 'pablo',
        expected_execution_version: 1,
        expected_plan_digest: 'not-a-digest',
        confirm_job_id: 'job-1',
      },
    ]) {
      expect(ReclaimGcJobInputSchema.safeParse(payload).success).toBe(false);
    }
    expect(
      ReclaimGcJobOutputSchema.safeParse({
        gc_job: { urn: 'urn:sg:gc-job:job-1', properties: {} },
        reclamation_version: 1,
        changed: true,
        reclamation_entry: { urn: 'urn:sg:gc-job-reclamation:job-1:v1', properties: {} },
      }).success,
    ).toBe(true);
    expect(
      SubmitGcJobReclamationApprovalInputSchema.safeParse({
        author: 'carol',
        decision: 'approved',
        expected_execution_version: 1,
        expected_plan_digest: planDigest,
        note: 'ticket-123',
      }).success,
    ).toBe(true);
    expect(
      SubmitGcJobReclamationApprovalInputSchema.safeParse({
        author: 'carol',
        decision: 'rejected',
        expected_execution_version: 0,
        expected_plan_digest: planDigest,
      }).success,
    ).toBe(true);
    for (const payload of [
      {
        author: 'carol',
        decision: 'approved',
        expected_execution_version: 1,
        expected_plan_digest: planDigest,
        unexpected: true,
      },
      {
        author: 'carol',
        decision: 'maybe',
        expected_execution_version: 1,
        expected_plan_digest: planDigest,
      },
      {
        author: 'carol',
        decision: 'approved',
        expected_execution_version: 10_001,
        expected_plan_digest: planDigest,
      },
      {
        author: 'carol',
        decision: 'approved',
        expected_execution_version: 1,
        expected_plan_digest: 'not-a-digest',
      },
      {
        author: 'carol',
        decision: 'approved',
        expected_execution_version: 1,
        expected_plan_digest: planDigest,
        note: '',
      },
      {
        author: 'carol',
        decision: 'approved',
        expected_execution_version: 1,
        expected_plan_digest: planDigest,
        note: 'x'.repeat(1001),
      },
      {
        author: 'bad\ud800',
        decision: 'approved',
        expected_execution_version: 1,
        expected_plan_digest: planDigest,
      },
      {
        author: 'carol',
        decision: 'approved',
        expected_execution_version: 1,
        expected_plan_digest: planDigest,
        note: 'bad\ud800note',
      },
    ]) {
      expect(SubmitGcJobReclamationApprovalInputSchema.safeParse(payload).success).toBe(false);
    }
    expect(
      SubmitGcJobReclamationApprovalOutputSchema.safeParse({
        gc_job: { urn: 'urn:sg:gc-job:job-1', properties: {} },
        approval_version: 1,
        changed: true,
        approval_entry: {
          urn: 'urn:sg:gc-job-reclamation-approval:job-1:v1',
          properties: {},
        },
      }).success,
    ).toBe(true);
    expect(
      TimeAwareGcJobReclamationApprovalsSchema.safeParse({
        gc_job: { urn: 'urn:sg:gc-job:job-1', properties: {} },
        approval_version: 1,
        approvals: [
          { urn: 'urn:sg:gc-job-reclamation-approval:job-1:v1', properties: {} },
        ],
      }).success,
    ).toBe(true);
    expect(
      ReplanGcJobOutputSchema.safeParse({
        gc_job: { urn: 'urn:sg:gc-job:job-1', properties: {} },
        execution_version: 2,
        changed: true,
        execution_entry: { urn: 'urn:sg:gc-job-execution:job-1:v2', properties: {} },
      }).success,
    ).toBe(true);
    expect(
      TimeAwareGcJobExecutionsSchema.safeParse({
        gc_job: { urn: 'urn:sg:gc-job:job-1', properties: {} },
        execution_version: 2,
        executions: [],
      }).success,
    ).toBe(true);
    expect(
      TimeAwareGcJobExecutionsSchema.safeParse({
        gc_job: { urn: 'urn:sg:gc-job:job-1', properties: {} },
        execution_version: -1,
        executions: [],
      }).success,
    ).toBe(false);
  });


  it('parses and validates deployment reclamation approval policies', () => {
    expect(
      parseGcReclamationApprovalPolicies(
        JSON.stringify({
          'release-quorum': { quorum: 2, description: 'release' },
          'fast-q1': { quorum: 1 },
        }),
      ),
    ).toEqual({
      'release-quorum': { quorum: 2, description: 'release' },
      'fast-q1': { quorum: 1 },
    });
    expect(parseGcReclamationApprovalPolicies(undefined)).toEqual({});
    expect(parseGcReclamationApprovalPolicies('')).toEqual({});
    for (const raw of [
      'not-json',
      '[]',
      '{"bad id":{"quorum":2}}',
      '{"p":[]}',
      '{"p":{}}',
      '{"p":{"quorum":0}}',
      '{"p":{"quorum":11}}',
      '{"p":{"quorum":1.5}}',
      '{"p":{"quorum":1,"unknown":true}}',
      '{"p":{"quorum":1,"description":""}}',
      '{"p":{"quorum":1,"description":"x".repeat(501)}}',
    ]) {
      expect(() => parseGcReclamationApprovalPolicies(raw), raw).toThrow(
        /GC_RECLAMATION_APPROVAL_POLICIES/,
      );
    }
    expect(() =>
      loadEnv({
        NODE_ENV: 'test',
        LOG_LEVEL: 'silent',
        DATABASE_URL: ':memory:',
        GC_RECLAMATION_APPROVAL_POLICIES: '{"p":{"quorum":11}}',
      }),
    ).toThrow(/GC_RECLAMATION_APPROVAL_POLICIES/);
  });


  it('returns 409 GC_JOB_EXECUTION_CONFLICT for corrupted history state', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'signet-api-gc-corrupt-'));
    try {
      const stateFile = path.join(tmp, 'time-aware.json');
      const env = loadEnv({
        NODE_ENV: 'test',
        LOG_LEVEL: 'silent',
        DATABASE_URL: ':memory:',
        REGISTRY_GRAPH_BACKEND: 'memory',
        TIME_AWARE_GRAPH_BACKEND: 'json_file',
        TIME_AWARE_GRAPH_STATE_FILE: stateFile,
        TIME_AWARE_OBJECTS_DIR: path.join(tmp, 'objects'),
      });
      const deps = buildAppDependencies(env);
      await deps.ready();
      const { token } = await deps.apiKeys.create({ owner_label: 'GC Writer' });
      const app = buildApp(deps);
      const headers = { 'content-type': 'application/json', Authorization: `Bearer ${token}` };
      const root = await deps.timeAwareCore.createRetentionRoot({
        root_id: 'root-corrupt-api',
        root_kind: 'release',
      });
      await deps.timeAwareCore.createGcJob({
        job_id: 'gc-corrupt-history',
        author: 'pablo',
        retention_root_urns: [root.value.urn],
      });
      await deps.timeAwareCore.executeGcJob({ job_id: 'gc-corrupt-history', author: 'pablo' });

      const externalGraph = new JsonFileGraphStore({ state_file: stateFile });
      const jobUrn = 'urn:sg:gc-job:gc-corrupt-history';
      const current = await externalGraph.getNode(jobUrn);
      if (!current) throw new Error('expected GC job state');
      await externalGraph.upsertNode({
        ...current,
        properties: { ...current.properties, execution_version: 'garbage' },
      });

      const history = await app.request(
        '/v1/time-aware/gc-jobs/gc-corrupt-history/executions',
      );
      expect(history.status).toBe(409);
      await expect(history.json()).resolves.toMatchObject({
        error: { code: 'GC_JOB_EXECUTION_CONFLICT' },
      });
      const execute = await app.request('/v1/time-aware/gc-jobs/gc-corrupt-history/execute', {
        method: 'POST',
        headers,
        body: JSON.stringify({ author: 'pablo' }),
      });
      expect(execute.status).toBe(409);
      await expect(execute.json()).resolves.toMatchObject({
        error: { code: 'GC_JOB_EXECUTE_CONFLICT' },
      });
      const replan = await app.request('/v1/time-aware/gc-jobs/gc-corrupt-history/replan', {
        method: 'POST',
        headers,
        body: JSON.stringify({ author: 'pablo', expected_version: 0 }),
      });
      expect(replan.status).toBe(409);
      await expect(replan.json()).resolves.toMatchObject({
        error: { code: 'GC_JOB_REPLAN_CONFLICT' },
      });
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });


  it('rejects lone-surrogate GC job ids with 400 validation errors', async () => {
    const { app, deps, token } = await buildTestApp();
    await deps.timeAwareCore.createRetentionRoot({
      root_id: 'root-surrogate-api',
      root_kind: 'release',
    });
    const res = await app.request('/v1/time-aware/gc-jobs', {
      method: 'POST',
      headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        job_id: 'bad\ud800id',
        author: 'pablo',
        retention_root_ids: ['root-surrogate-api'],
      }),
    });
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
  });


  it('enforces optional two-person reclamation approval over HTTP with idempotency', async () => {
    const { app, deps, token } = await buildTestApp();
    const headers = { 'content-type': 'application/json', Authorization: `Bearer ${token}` };
    await deps.timeAwareCore.createRetentionRoot({
      root_id: 'root-http-approval',
      root_kind: 'release',
    });
    const jobId = 'http-approval-gc';
    const created = await app.request('/v1/time-aware/gc-jobs', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        job_id: jobId,
        author: 'alice',
        retention_root_ids: ['root-http-approval'],
        reclamation_approval_required: true,
      }),
    });
    expect(created.status).toBe(201);
    await expect(created.json()).resolves.toMatchObject({
      gc_job: { properties: { reclamation_approval_required: true } },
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
    expect(previewRes.status).toBe(200);
    const preview = (await previewRes.json()) as {
      plan_digest: string;
      approval_required: boolean;
      approval_satisfied: boolean;
      approval: unknown;
    };
    expect(preview).toMatchObject({
      approval_required: true,
      approval_satisfied: false,
      approval: null,
    });
    const reclaimBody = {
      author: 'alice',
      expected_execution_version: 1,
      expected_plan_digest: preview.plan_digest,
      confirm_job_id: jobId,
    };
    const blockedReclaim = await app.request(`/v1/time-aware/gc-jobs/${jobId}/reclaim`, {
      method: 'POST',
      headers,
      body: JSON.stringify(reclaimBody),
    });
    expect(blockedReclaim.status).toBe(409);
    await expect(blockedReclaim.json()).resolves.toMatchObject({
      error: { code: 'GC_RECLAMATION_APPROVAL_REQUIRED' },
    });

    const { token: readOnlyToken } = await deps.apiKeys.create({
      owner_label: 'approval read only',
      scopes: ['read'],
    });
    const approvalBody = {
      author: 'bob',
      decision: 'approved',
      expected_execution_version: 1,
      expected_plan_digest: preview.plan_digest,
      note: 'ticket-123',
    };
    const readOnlyApproval = await app.request(
      `/v1/time-aware/gc-jobs/${jobId}/reclamation-approvals`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          Authorization: `Bearer ${readOnlyToken}`,
        },
        body: JSON.stringify(approvalBody),
      },
    );
    expect(readOnlyApproval.status).toBe(403);
    const badApproval = await app.request(
      `/v1/time-aware/gc-jobs/${jobId}/reclamation-approvals`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...approvalBody, decision: 'maybe' }),
      },
    );
    expect(badApproval.status).toBe(400);
    await expect(badApproval.json()).resolves.toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
    const selfApproval = await app.request(
      `/v1/time-aware/gc-jobs/${jobId}/reclamation-approvals`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...approvalBody, author: 'alice' }),
      },
    );
    expect(selfApproval.status).toBe(409);
    await expect(selfApproval.json()).resolves.toMatchObject({
      error: { code: 'GC_JOB_RECLAMATION_CONFLICT' },
    });

    const approved = await app.request(
      `/v1/time-aware/gc-jobs/${jobId}/reclamation-approvals`,
      { method: 'POST', headers, body: JSON.stringify(approvalBody) },
    );
    expect(approved.status).toBe(200);
    await expect(approved.json()).resolves.toMatchObject({
      approval_version: 1,
      changed: true,
      approval_entry: {
        urn: `urn:sg:gc-job-reclamation-approval:${jobId}:v1`,
        properties: {
          approval_version: 1,
          execution_version: 1,
          plan_digest: preview.plan_digest,
          author: 'bob',
          decision: 'approved',
          note: 'ticket-123',
        },
      },
      gc_job: {
        urn: `urn:sg:gc-job:${jobId}`,
        properties: { reclamation_approval_version: 1 },
      },
    });
    const replayed = await app.request(
      `/v1/time-aware/gc-jobs/${jobId}/reclamation-approvals`,
      { method: 'POST', headers, body: JSON.stringify(approvalBody) },
    );
    expect(replayed.status).toBe(200);
    await expect(replayed.json()).resolves.toMatchObject({
      approval_version: 1,
      changed: false,
    });
    const historyRes = await app.request(
      `/v1/time-aware/gc-jobs/${jobId}/reclamation-approvals`,
    );
    expect(historyRes.status).toBe(200);
    await expect(historyRes.json()).resolves.toMatchObject({
      gc_job: { urn: `urn:sg:gc-job:${jobId}` },
      approval_version: 1,
      approvals: [{ urn: `urn:sg:gc-job-reclamation-approval:${jobId}:v1` }],
    });
    const approvedPreviewRes = await app.request(
      `/v1/time-aware/gc-jobs/${jobId}/reclamation-preview`,
    );
    await expect(approvedPreviewRes.json()).resolves.toMatchObject({
      approval_required: true,
      approval_satisfied: true,
      approval: {
        approval_version: 1,
        author: 'bob',
        decision: 'approved',
        note: 'ticket-123',
      },
    });
    const rejected = await app.request(
      `/v1/time-aware/gc-jobs/${jobId}/reclamation-approvals`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ...approvalBody,
          author: 'carol',
          decision: 'rejected',
          note: 'hold',
        }),
      },
    );
    expect(rejected.status).toBe(200);
    await expect(rejected.json()).resolves.toMatchObject({
      approval_version: 2,
      changed: true,
    });
    const rejectedReclaim = await app.request(`/v1/time-aware/gc-jobs/${jobId}/reclaim`, {
      method: 'POST',
      headers,
      body: JSON.stringify(reclaimBody),
    });
    expect(rejectedReclaim.status).toBe(409);
    await expect(rejectedReclaim.json()).resolves.toMatchObject({
      error: { code: 'GC_RECLAMATION_APPROVAL_REQUIRED' },
    });
    const reapproved = await app.request(
      `/v1/time-aware/gc-jobs/${jobId}/reclamation-approvals`,
      { method: 'POST', headers, body: JSON.stringify(approvalBody) },
    );
    expect(reapproved.status).toBe(200);
    await expect(reapproved.json()).resolves.toMatchObject({
      approval_version: 3,
      changed: true,
    });
    const approverReclaim = await app.request(`/v1/time-aware/gc-jobs/${jobId}/reclaim`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...reclaimBody, author: 'bob' }),
    });
    expect(approverReclaim.status).toBe(409);
    await expect(approverReclaim.json()).resolves.toMatchObject({
      error: { code: 'GC_RECLAMATION_APPROVAL_REQUIRED' },
    });
    const reclaimed = await app.request(`/v1/time-aware/gc-jobs/${jobId}/reclaim`, {
      method: 'POST',
      headers,
      body: JSON.stringify(reclaimBody),
    });
    expect(reclaimed.status).toBe(200);
    await expect(reclaimed.json()).resolves.toMatchObject({
      gc_job: { properties: { status: 'reclaimed' } },
      changed: true,
    });

    const missingHistory = await app.request(
      '/v1/time-aware/gc-jobs/missing/reclamation-approvals',
    );
    expect(missingHistory.status).toBe(404);
    await expect(missingHistory.json()).resolves.toMatchObject({
      error: { code: 'GC_JOB_NOT_FOUND' },
    });
    const missingApproval = await app.request(
      '/v1/time-aware/gc-jobs/missing/reclamation-approvals',
      { method: 'POST', headers, body: JSON.stringify(approvalBody) },
    );
    expect(missingApproval.status).toBe(404);
    await expect(missingApproval.json()).resolves.toMatchObject({
      error: { code: 'GC_JOB_NOT_FOUND' },
    });
  });


  it('enforces a policy-backed approval quorum over HTTP', async () => {
    const env = loadEnv({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_URL: ':memory:',
      REGISTRY_GRAPH_BACKEND: 'memory',
      TIME_AWARE_GRAPH_BACKEND: 'memory',
      GC_RECLAMATION_APPROVAL_POLICIES: JSON.stringify({
        'release-quorum': { quorum: 2, description: 'two distinct approvers' },
      }),
    });
    const deps = buildAppDependencies(env);
    await deps.ready();
    const { token } = await deps.apiKeys.create({ owner_label: 'Quorum Writer' });
    const app = buildApp(deps);
    const headers = { 'content-type': 'application/json', Authorization: `Bearer ${token}` };
    await deps.timeAwareCore.createRetentionRoot({
      root_id: 'root-http-quorum',
      root_kind: 'release',
    });
    const jobId = 'http-quorum-gc';
    const createBody = {
      job_id: jobId,
      author: 'alice',
      retention_root_ids: ['root-http-quorum'],
      reclamation_approval_policy_id: 'release-quorum',
    };
    const created = await app.request('/v1/time-aware/gc-jobs', {
      method: 'POST',
      headers,
      body: JSON.stringify(createBody),
    });
    expect(created.status).toBe(201);
    await expect(created.json()).resolves.toMatchObject({
      gc_job: {
        properties: {
          reclamation_approval_required: true,
          reclamation_approval_quorum: 2,
          reclamation_approval_policy_id: 'release-quorum',
        },
      },
    });
    const recreated = await app.request('/v1/time-aware/gc-jobs', {
      method: 'POST',
      headers,
      body: JSON.stringify(createBody),
    });
    expect(recreated.status).toBe(200);
    await expect(recreated.json()).resolves.toMatchObject({ created: false });
    const unknownPolicy = await app.request('/v1/time-aware/gc-jobs', {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...createBody, job_id: 'unknown-policy', reclamation_approval_policy_id: 'missing' }),
    });
    expect(unknownPolicy.status).toBe(409);
    await expect(unknownPolicy.json()).resolves.toMatchObject({
      error: { code: 'GC_JOB_CREATE_CONFLICT' },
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
    expect(previewRes.status).toBe(200);
    const preview = (await previewRes.json()) as {
      plan_digest: string;
      approval_mode: string;
      approval_quorum: number;
      approval_policy_id: string | null;
    };
    expect(preview).toMatchObject({
      approval_required: true,
      approval_mode: 'quorum',
      approval_quorum: 2,
      approval_approvers: [],
      approval_policy_id: 'release-quorum',
      approval_satisfied: false,
      approval: null,
    });
    const approvalBase = {
      decision: 'approved',
      expected_execution_version: 1,
      expected_plan_digest: preview.plan_digest,
    };
    const approvedBob = await app.request(
      `/v1/time-aware/gc-jobs/${jobId}/reclamation-approvals`,
      { method: 'POST', headers, body: JSON.stringify({ ...approvalBase, author: 'bob' }) },
    );
    expect(approvedBob.status).toBe(200);
    await expect(approvedBob.json()).resolves.toMatchObject({ approval_version: 1 });
    const reclaimBody = {
      author: 'dave',
      expected_execution_version: 1,
      expected_plan_digest: preview.plan_digest,
      confirm_job_id: jobId,
    };
    const reclaimOne = await app.request(`/v1/time-aware/gc-jobs/${jobId}/reclaim`, {
      method: 'POST',
      headers,
      body: JSON.stringify(reclaimBody),
    });
    expect(reclaimOne.status).toBe(409);
    await expect(reclaimOne.json()).resolves.toMatchObject({
      error: { code: 'GC_RECLAMATION_APPROVAL_REQUIRED' },
    });
    const approvedCarol = await app.request(
      `/v1/time-aware/gc-jobs/${jobId}/reclamation-approvals`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...approvalBase, author: 'carol', note: 'second' }),
      },
    );
    expect(approvedCarol.status).toBe(200);
    await expect(approvedCarol.json()).resolves.toMatchObject({ approval_version: 2 });
    const previewTwoRes = await app.request(
      `/v1/time-aware/gc-jobs/${jobId}/reclamation-preview`,
    );
    await expect(previewTwoRes.json()).resolves.toMatchObject({
      approval_mode: 'quorum',
      approval_quorum: 2,
      approval_approvers: ['bob', 'carol'],
      approval_policy_id: 'release-quorum',
      approval_satisfied: true,
    });
    const carolReclaim = await app.request(`/v1/time-aware/gc-jobs/${jobId}/reclaim`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...reclaimBody, author: 'carol' }),
    });
    expect(carolReclaim.status).toBe(409);
    await expect(carolReclaim.json()).resolves.toMatchObject({
      error: { code: 'GC_RECLAMATION_APPROVAL_REQUIRED' },
    });
    const reclaimed = await app.request(`/v1/time-aware/gc-jobs/${jobId}/reclaim`, {
      method: 'POST',
      headers,
      body: JSON.stringify(reclaimBody),
    });
    expect(reclaimed.status).toBe(200);
    await expect(reclaimed.json()).resolves.toMatchObject({
      gc_job: { properties: { status: 'reclaimed' } },
      changed: true,
    });
  });


  it('previews, reclaims, replays, and audits HTTP physical GC reclamation', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'signet-api-gc-reclaim-'));
    try {
      const stateFile = path.join(tmp, 'time-aware.json');
      const objectsDir = path.join(tmp, 'objects');
      const env = loadEnv({
        NODE_ENV: 'test',
        LOG_LEVEL: 'silent',
        DATABASE_URL: ':memory:',
        REGISTRY_GRAPH_BACKEND: 'memory',
        TIME_AWARE_GRAPH_BACKEND: 'json_file',
        TIME_AWARE_GRAPH_STATE_FILE: stateFile,
        TIME_AWARE_OBJECTS_DIR: objectsDir,
      });
      const deps = buildAppDependencies(env);
      await deps.ready();
      const { token } = await deps.apiKeys.create({ owner_label: 'GC Reclaimer' });
      const app = buildApp(deps);
      const headers = { 'content-type': 'application/json', Authorization: `Bearer ${token}` };
      await deps.timeAwareCore.createRetentionRoot({
        root_id: 'root-http-reclaim',
        root_kind: 'release',
      });
      const blob = await deps.timeAwareCas.put({
        bytes: Buffer.from('http reclaimable blob', 'utf8'),
        media_type: 'text/plain',
      });
      const blobUrn = artifactBlobUrn(blob.sha256);
      const externalGraph = new JsonFileGraphStore({ state_file: stateFile });
      await externalGraph.upsertNode({
        urn: blobUrn,
        entity_type: 'ARTIFACT_BLOB',
        properties: { sha256: blob.sha256, size_bytes: blob.size_bytes },
      });

      const jobId = 'http-reclaim-gc';
      const created = await app.request('/v1/time-aware/gc-jobs', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          job_id: jobId,
          author: 'pablo',
          retention_root_ids: ['root-http-reclaim'],
        }),
      });
      expect(created.status).toBe(201);
      const executed = await app.request(`/v1/time-aware/gc-jobs/${jobId}/execute`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ author: 'pablo' }),
      });
      expect(executed.status).toBe(200);

      const previewRes = await app.request(
        `/v1/time-aware/gc-jobs/${jobId}/reclamation-preview`,
      );
      expect(previewRes.status).toBe(200);
      const preview = (await previewRes.json()) as {
        plan_digest: string;
        candidate_count: number;
        candidate_blobs: Array<{ urn: string; sha256: string; size_bytes: number }>;
        reclaimable: boolean;
        execution_version: number;
      };
      expect(preview).toMatchObject({
        execution_version: 1,
        reclamation_version: 0,
        reclaimable: true,
        candidate_count: 1,
        candidate_bytes: blob.size_bytes,
        blockers: [],
        guard_blockers: [],
        grace_period_days: 0,
        grace_period_elapsed: true,
      });
      expect(preview.candidate_blobs).toEqual([
        { urn: blobUrn, sha256: blob.sha256, size_bytes: blob.size_bytes },
      ]);
      expect(preview.plan_digest).toMatch(/^[0-9a-f]{64}$/);

      const reclaimBody = {
        author: 'bob',
        expected_execution_version: 1,
        expected_plan_digest: preview.plan_digest,
        confirm_job_id: jobId,
      };
      const { token: readOnlyToken } = await deps.apiKeys.create({
        owner_label: 'read only',
        scopes: ['read'],
      });
      const readOnlyReclaim = await app.request(`/v1/time-aware/gc-jobs/${jobId}/reclaim`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          Authorization: `Bearer ${readOnlyToken}`,
        },
        body: JSON.stringify(reclaimBody),
      });
      expect(readOnlyReclaim.status).toBe(403);
      const badConfirm = await app.request(`/v1/time-aware/gc-jobs/${jobId}/reclaim`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...reclaimBody, confirm_job_id: 'wrong-job' }),
      });
      expect(badConfirm.status).toBe(400);
      await expect(badConfirm.json()).resolves.toMatchObject({
        error: { code: 'GC_RECLAMATION_CONFIRMATION_REQUIRED' },
      });
      const badPayload = await app.request(`/v1/time-aware/gc-jobs/${jobId}/reclaim`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...reclaimBody, unexpected: true }),
      });
      expect(badPayload.status).toBe(400);
      await expect(badPayload.json()).resolves.toMatchObject({
        error: { code: 'VALIDATION_ERROR' },
      });

      const reclaimed = await app.request(`/v1/time-aware/gc-jobs/${jobId}/reclaim`, {
        method: 'POST',
        headers,
        body: JSON.stringify(reclaimBody),
      });
      expect(reclaimed.status).toBe(200);
      const reclaimedBody = (await reclaimed.json()) as {
        gc_job: { properties: Record<string, unknown> };
        reclamation_version: number;
        changed: boolean;
        reclamation_entry: { urn: string; properties: Record<string, unknown> };
      };
      expect(reclaimedBody).toMatchObject({
        gc_job: {
          properties: {
            status: 'reclaimed',
            reclamation_version: 1,
            executed_by: 'pablo',
            reclaimed_by: 'bob',
            last_reclamation_status: 'succeeded',
          },
        },
        reclamation_version: 1,
        changed: true,
        reclamation_entry: {
          urn: `urn:sg:gc-job-reclamation:${jobId}:v1`,
          properties: {
            status: 'succeeded',
            author: 'bob',
            source_execution_version: 1,
            candidate_count: 1,
            deleted_count: 1,
            not_found_count: 0,
            failed_count: 0,
            reclaimed_bytes: blob.size_bytes,
          },
        },
      });
      await expect(deps.timeAwareCas.getBySha256(blob.sha256)).resolves.toBeNull();

      const replay = await app.request(`/v1/time-aware/gc-jobs/${jobId}/reclaim`, {
        method: 'POST',
        headers,
        body: JSON.stringify(reclaimBody),
      });
      expect(replay.status).toBe(200);
      await expect(replay.json()).resolves.toMatchObject({
        reclamation_version: 1,
        changed: false,
        reclamation_entry: { urn: `urn:sg:gc-job-reclamation:${jobId}:v1` },
      });
      const history = await app.request(`/v1/time-aware/gc-jobs/${jobId}/reclamations`);
      expect(history.status).toBe(200);
      await expect(history.json()).resolves.toMatchObject({
        reclamation_version: 1,
        reclamations: [{ urn: `urn:sg:gc-job-reclamation:${jobId}:v1` }],
      });
      const afterPreview = await app.request(
        `/v1/time-aware/gc-jobs/${jobId}/reclamation-preview`,
      );
      expect(afterPreview.status).toBe(200);
      await expect(afterPreview.json()).resolves.toMatchObject({
        reclaimable: false,
        candidate_count: 0,
      });
      const executeAfter = await app.request(`/v1/time-aware/gc-jobs/${jobId}/execute`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ author: 'pablo' }),
      });
      expect(executeAfter.status).toBe(409);
      await expect(executeAfter.json()).resolves.toMatchObject({
        error: { code: 'GC_JOB_RECLAIMED_CONFLICT' },
      });
      const replanAfter = await app.request(`/v1/time-aware/gc-jobs/${jobId}/replan`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ author: 'pablo', expected_version: 1 }),
      });
      expect(replanAfter.status).toBe(409);
      await expect(replanAfter.json()).resolves.toMatchObject({
        error: { code: 'GC_JOB_RECLAIMED_CONFLICT' },
      });
      const missingPreview = await app.request(
        '/v1/time-aware/gc-jobs/missing/reclamation-preview',
      );
      expect(missingPreview.status).toBe(404);
      const missingHistory = await app.request(
        '/v1/time-aware/gc-jobs/missing/reclamations',
      );
      expect(missingHistory.status).toBe(404);
      const missingReclaim = await app.request('/v1/time-aware/gc-jobs/missing/reclaim', {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...reclaimBody, confirm_job_id: 'missing' }),
      });
      expect(missingReclaim.status).toBe(404);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it('blocks HTTP reclamation when manifest guard references protect candidate blobs', async () => {
    const { app, deps, token } = await buildTestApp();
    const headers = { 'content-type': 'application/json', Authorization: `Bearer ${token}` };
    await deps.timeAwareCore.createRetentionRoot({
      root_id: 'root-http-blocked',
      root_kind: 'release',
    });
    const manifest = await deps.timeAwareCore.createArtifactManifest({
      manifest_id: 'manifest-http-blocked',
      author: 'pablo',
      artifact_blobs: [{ content: 'manifest blocked blob', encoding: 'utf8' }],
    });
    const details = await deps.timeAwareCore.getArtifactManifestDetails({
      manifest_urn: manifest.value.urn,
    });
    const sha = String(details?.blobs[0]?.properties['sha256']);
    const jobId = 'http-blocked-reclaim-gc';
    const created = await app.request('/v1/time-aware/gc-jobs', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        job_id: jobId,
        author: 'pablo',
        retention_root_ids: ['root-http-blocked'],
      }),
    });
    expect(created.status).toBe(201);
    const executed = await app.request(`/v1/time-aware/gc-jobs/${jobId}/execute`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ author: 'pablo' }),
    });
    expect(executed.status).toBe(200);
    const previewRes = await app.request(
      `/v1/time-aware/gc-jobs/${jobId}/reclamation-preview`,
    );
    expect(previewRes.status).toBe(200);
    const preview = (await previewRes.json()) as {
      plan_digest: string;
      reclaimable: boolean;
      guard_blockers: Array<{ sha256: string; code: string }>;
    };
    expect(preview.reclaimable).toBe(false);
    expect(preview.guard_blockers).toEqual(
      expect.arrayContaining([expect.objectContaining({ sha256: sha, code: 'REFERENCED' })]),
    );
    const reclaim = await app.request(`/v1/time-aware/gc-jobs/${jobId}/reclaim`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        author: 'bob',
        expected_execution_version: 1,
        expected_plan_digest: preview.plan_digest,
        confirm_job_id: jobId,
      }),
    });
    expect(reclaim.status).toBe(409);
    await expect(reclaim.json()).resolves.toMatchObject({
      error: { code: 'GC_RECLAMATION_BLOCKED' },
    });
    expect((await deps.timeAwareCas.getBySha256(sha))?.digest_verified).toBe(true);
  });


});
