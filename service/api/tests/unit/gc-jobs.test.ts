import { describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { buildAppDependencies } from '../../src/app/dependencies.js';
import { buildApp } from '../../src/app/server.js';
import { loadEnv } from '../../src/infrastructure/config/env.js';
import { JsonFileGraphStore } from '../../../../service/registry/domain/signet/db/graph/freeform/registry/json-file-graph-store.js';
import { TimeAwareGcJobExecutionsSchema } from '../../src/contracts/time-aware/common.js';
import {
  CreateGcJobInputSchema,
  ReplanGcJobInputSchema,
  ReplanGcJobOutputSchema,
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


});
