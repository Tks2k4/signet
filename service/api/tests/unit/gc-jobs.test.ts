import { describe, expect, it } from 'vitest';

import { buildAppDependencies } from '../../src/app/dependencies.js';
import { buildApp } from '../../src/app/server.js';
import { loadEnv } from '../../src/infrastructure/config/env.js';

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

});
