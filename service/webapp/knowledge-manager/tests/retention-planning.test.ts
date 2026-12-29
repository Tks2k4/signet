import { describe, expect, it } from 'vitest';

import { buildApp } from '../src/server/app.js';
import type { Env } from '../src/server/config/env.js';
import {
  HttpRegistryApiClient,
  RegistryApiError,
  type RegistryApiClient,
  type TimeAwareArtifactManifestDetails,
  type TimeAwareArtifactManifestDiff,
  type TimeAwareGcJobDetails,
  type TimeAwareGcJobExecutions,
  type TimeAwareGcJobReclamationApprovals,
  type TimeAwareGcJobReclamations,
  type TimeAwareGcJobReclamationPreview,
  type TimeAwareGcPlanPreview,
  type TimeAwareGcPlanReason,
  type TimeAwareRetentionRootAnalysis,
  type TimeAwareSummary,
} from '../src/server/clients/registry-api.js';
import type { SemanticTurkeyClient } from '../src/server/clients/semantic-turkey.js';
import { InMemoryOperatorSessionStore } from '../src/server/session-store.js';

const env: Env = {
  HOST: '0.0.0.0',
  PORT: 3200,
  LOG_LEVEL: 'silent',
  API_ORIGIN: 'http://api:3100',
  VOCBENCH_UI_URL: 'http://vocbench:1979/vocbench3',
  FUSEKI_URL: 'http://fuseki:3030',
  DATABASE_URL: 'file::memory:',
  AUTH_MODE: 'dual',
  OKTA_MODE: 'mock',
  OKTA_REDIRECT_URI: 'http://localhost:3200/session/callback',
  OKTA_SCOPES: 'openid profile email registry.write',
  OKTA_ADMIN_GROUPS: 'app_signet_admin',
  SESSION_COOKIE_NAME: 'knowledge_manager_session',
  SESSION_TTL_MINUTES: 60,
};

const manifestFixture: TimeAwareSummary = {
  urn: 'urn:sg:artifact-manifest:m-1',
  properties: {
    manifest_id: 'm-1',
    author: 'alice',
    created_at: '2026-03-01T00:00:00.000Z',
  },
};
const candidateManifestFixture: TimeAwareSummary = {
  urn: 'urn:sg:artifact-manifest:m-old',
  properties: { manifest_id: 'm-old', author: 'old-author' },
};
const blobA: TimeAwareSummary = {
  urn: `urn:sg:artifact-blob:sha256:${'a'.repeat(64)}`,
  properties: { sha256: 'a'.repeat(64), size_bytes: 42 },
};
const blobB: TimeAwareSummary = {
  urn: `urn:sg:artifact-blob:sha256:${'b'.repeat(64)}`,
  properties: { sha256: 'b'.repeat(64), size_bytes: 7 },
};
const root1: TimeAwareSummary = {
  urn: 'urn:sg:retention-root:root-1',
  properties: {
    root_id: 'root-1',
    root_kind: 'release',
    description: 'Release retention root',
  },
};
const root2: TimeAwareSummary = {
  urn: 'urn:sg:retention-root:root-2',
  properties: { root_id: 'root-2', root_kind: 'archive' },
};
const commitMain: TimeAwareSummary = {
  urn: 'urn:sg:commit:c-main',
  properties: { commit_id: 'c-main', author: 'alice' },
};
const commitChild: TimeAwareSummary = {
  urn: 'urn:sg:commit:c-child',
  properties: { commit_id: 'c-child', author: 'bob' },
};
const refMain: TimeAwareSummary = {
  urn: 'urn:sg:ref:main',
  properties: { ref_name: 'main', author: 'alice' },
};
const tagV1: TimeAwareSummary = {
  urn: 'urn:sg:tag:v1',
  properties: { tag_name: 'v1', author: 'bob' },
};
const workspaceWs1: TimeAwareSummary = {
  urn: 'urn:sg:workspace:ws-1',
  properties: { workspace_id: 'ws-1', owner: 'carol' },
};
const gcJobFixture: TimeAwareSummary = {
  urn: 'urn:sg:gc-job:job-1',
  properties: {
    job_id: 'job-1',
    author: 'ops',
    status: 'planned',
    grace_period_days: 7,
  },
};
const manifestDetailsFixture: TimeAwareArtifactManifestDetails = {
  manifest: {
    urn: 'urn:sg:artifact-manifest:manifest-1',
    properties: {
      manifest_id: 'manifest-1',
      author: 'alice',
      created_at: '2026-03-01T00:00:00.000Z',
    },
  },
  blobs: [blobA],
  included_by_commits: [commitMain],
};
const manifestDiffFixture: TimeAwareArtifactManifestDiff = {
  manifest: manifestDetailsFixture.manifest,
  base_manifest: manifestFixture,
  blobs: {
    added: [blobA],
    removed: [blobB],
    changed: [],
    unchanged: [],
  },
};
const gcJobDetailsFixture: TimeAwareGcJobDetails = {
  gc_job: gcJobFixture,
  retention_roots: [root1],
};
const gcJobReclamationsFixture: TimeAwareGcJobReclamations = {
  gc_job: gcJobFixture,
  reclamation_version: 1,
  reclamations: [
    {
      urn: 'urn:sg:gc-job-reclamation:job-1:v1',
      properties: {
        job_id: 'job-1',
        reclamation_version: 1,
        source_execution_version: 2,
        author: 'ops',
        status: 'succeeded',
        candidate_count: 1,
        deleted_count: 1,
      },
    },
  ],
};

const gcJobReclamationApprovalsFixture: TimeAwareGcJobReclamationApprovals = {
  gc_job: gcJobFixture,
  approval_version: 1,
  approvals: [
    {
      urn: 'urn:sg:gc-job-reclamation-approval:job-1:v1',
      properties: {
        job_id: 'job-1',
        approval_version: 1,
        execution_version: 2,
        plan_digest: 'd'.repeat(64),
        author: 'approver',
        decision: 'approved',
        note: 'change ticket 42',
        recorded_at: '2026-03-09T00:00:00Z',
      },
    },
  ],
};

const gcJobExecutionsFixture: TimeAwareGcJobExecutions = {
  gc_job: gcJobFixture,
  execution_version: 2,
  executions: [
    {
      urn: 'urn:sg:gc-job-execution:job-1:v1',
      properties: {
        job_id: 'job-1',
        execution_version: 1,
        operation: 'execute',
        execution_mode: 'plan_only',
        author: 'ops',
        candidate_blob_count: 0,
      },
    },
    {
      urn: 'urn:sg:gc-job-execution:job-1:v2',
      properties: {
        job_id: 'job-1',
        execution_version: 2,
        operation: 'replan',
        execution_mode: 'plan_only',
        author: 'ops',
        candidate_blob_count: 1,
      },
    },
  ],
};

const protectReason: TimeAwareGcPlanReason = {
  code: 'retention_root_protects_commit',
  detail: 'Reachable from retention root',
  related_urns: ['urn:sg:retention-root:root-1'],
};
const candidateReason: TimeAwareGcPlanReason = {
  code: 'manifest_unreachable_from_retention_root',
  detail: 'No retention path',
  related_urns: [],
};
const blockerReason: TimeAwareGcPlanReason = {
  code: 'ref_blocks_manifest',
  detail: 'Referenced by ref main',
  related_urns: ['urn:sg:ref:main'],
};

const gcJobReclamationPreviewFixture: TimeAwareGcJobReclamationPreview = {
  gc_job: gcJobFixture,
  execution_version: 2,
  reclamation_version: 0,
  plan_digest: 'd'.repeat(64),
  reclaimable: false,
  approval_required: true,
  approval_mode: 'quorum',
  approval_quorum: 2,
  approval_approvers: ['bob', 'carol'],
  approval_policy_id: 'release-quorum',
  approval_policy_version: null,
  approval_policy_sha256: null,
  approval_require_signatures: true,
  approval_allowed_key_refs: ['kms://gc/bob', 'kms://gc/carol'],
  approval_satisfied: false,
  approval: {
    approval_version: 1,
    execution_version: 2,
    plan_digest: 'd'.repeat(64),
    author: 'approver',
    decision: 'rejected',
    note: 'hold for review',
    signature: {
      key_ref: 'kms://gc/approver',
      algorithm: 'ed25519',
      signature: 'base64:AAAA',
      payload_sha256: 'e'.repeat(64),
      verified: true,
    },
    recorded_at: '2026-03-10T00:00:00Z',
  },
  candidate_blobs: [
    {
      urn: `urn:sg:artifact-blob:sha256:${'b'.repeat(64)}`,
      sha256: 'b'.repeat(64),
      size_bytes: 7,
    },
  ],
  candidate_count: 1,
  candidate_bytes: 7,
  blockers: [{ blocker_kind: 'REF', blocker: refMain, reasons: [blockerReason] }],
  guard_blockers: [
    {
      sha256: 'b'.repeat(64),
      code: 'REFERENCED',
      detail: 'Referenced by 1 graph record(s).',
    },
  ],
  grace_period_days: 7,
  grace_period_elapsed: true,
};

const analysisFixture: TimeAwareRetentionRootAnalysis = {
  retention_root: root1,
  direct_commits: [commitMain],
  reachable_commits: [commitMain, commitChild],
  reachable_manifests: [manifestFixture],
  direct_blobs: [blobA],
  reachable_blobs: [blobA, blobB],
  refs: [refMain],
  tags: [tagV1],
  workspaces: [workspaceWs1],
};
const gcPlanFixture: TimeAwareGcPlanPreview = {
  retention_root: root1,
  protected_commits: [{ object: commitMain, reasons: [protectReason] }],
  protected_manifests: [{ object: manifestFixture, reasons: [protectReason] }],
  protected_blobs: [{ object: blobA, reasons: [protectReason] }],
  candidate_manifests: [{ object: candidateManifestFixture, reasons: [candidateReason] }],
  candidate_blobs: [{ object: blobB, reasons: [candidateReason] }],
  blockers: [{ blocker_kind: 'REF', blocker: refMain, reasons: [blockerReason] }],
};
const emptyAnalysis: TimeAwareRetentionRootAnalysis = {
  retention_root: root1,
  direct_commits: [],
  reachable_commits: [],
  reachable_manifests: [],
  direct_blobs: [],
  reachable_blobs: [],
  refs: [],
  tags: [],
  workspaces: [],
};
const emptyGcPlan: TimeAwareGcPlanPreview = {
  retention_root: root1,
  protected_commits: [],
  protected_manifests: [],
  protected_blobs: [],
  candidate_manifests: [],
  candidate_blobs: [],
  blockers: [],
};

type TemporalOpts = { validAt?: string; transactionAsOf?: string };

function makeRetentionApp(
  options: {
    listManifests?: () => Promise<{ manifests: TimeAwareSummary[] }>;
    listRoots?: () => Promise<{ retention_roots: TimeAwareSummary[] }>;
    listJobs?: () => Promise<{ gc_jobs: TimeAwareSummary[] }>;
    getManifest?: (manifestId: string) => Promise<TimeAwareArtifactManifestDetails>;
    getManifestDiff?: (
      manifestId: string,
      opts?: { baseManifestId?: string },
    ) => Promise<TimeAwareArtifactManifestDiff>;
    getGcJob?: (jobId: string) => Promise<TimeAwareGcJobDetails>;
    getGcJobExecutions?: (jobId: string) => Promise<TimeAwareGcJobExecutions>;
    getGcJobReclamationPreview?: (jobId: string) => Promise<TimeAwareGcJobReclamationPreview>;
    getGcJobReclamations?: (jobId: string) => Promise<TimeAwareGcJobReclamations>;
    getGcJobReclamationApprovals?: (
      jobId: string,
    ) => Promise<TimeAwareGcJobReclamationApprovals>;
    analyze?: (
      rootId: string,
      opts?: TemporalOpts,
    ) => Promise<TimeAwareRetentionRootAnalysis>;
    gcPlan?: (rootId: string, opts?: TemporalOpts) => Promise<TimeAwareGcPlanPreview>;
  } = {},
) {
  const calls = {
    manifests: 0,
    roots: 0,
    jobs: 0,
    manifestGets: [] as string[],
    manifestDiffs: [] as Array<{ manifestId: string; opts?: { baseManifestId?: string } }>,
    gcJobGets: [] as string[],
    gcJobExecutionGets: [] as string[],
    gcJobReclamationPreviewGets: [] as string[],
    gcJobReclamationsGets: [] as string[],
    gcJobReclamationApprovalGets: [] as string[],
    analyses: [] as Array<{ rootId: string; opts: TemporalOpts | undefined }>,
    plans: [] as Array<{ rootId: string; opts: TemporalOpts | undefined }>,
  };
  const registryApi = {
    listArtifactManifests: async () => {
      calls.manifests += 1;
      if (options.listManifests) return await options.listManifests();
      return { manifests: [manifestFixture] };
    },
    listRetentionRoots: async () => {
      calls.roots += 1;
      if (options.listRoots) return await options.listRoots();
      return { retention_roots: [root1, root2] };
    },
    listGcJobs: async () => {
      calls.jobs += 1;
      if (options.listJobs) return await options.listJobs();
      return { gc_jobs: [gcJobFixture] };
    },
    getArtifactManifest: async (manifestId: string) => {
      calls.manifestGets.push(manifestId);
      if (options.getManifest) return await options.getManifest(manifestId);
      return manifestDetailsFixture;
    },
    getArtifactManifestDiff: async (
      manifestId: string,
      opts?: { baseManifestId?: string },
    ) => {
      calls.manifestDiffs.push({ manifestId, ...(opts ? { opts } : {}) });
      if (options.getManifestDiff) return await options.getManifestDiff(manifestId, opts);
      return manifestDiffFixture;
    },
    getGcJob: async (jobId: string) => {
      calls.gcJobGets.push(jobId);
      if (options.getGcJob) return await options.getGcJob(jobId);
      return gcJobDetailsFixture;
    },
    listGcJobExecutions: async (jobId: string) => {
      calls.gcJobExecutionGets.push(jobId);
      if (options.getGcJobExecutions) return await options.getGcJobExecutions(jobId);
      return gcJobExecutionsFixture;
    },
    getGcJobReclamationPreview: async (jobId: string) => {
      calls.gcJobReclamationPreviewGets.push(jobId);
      if (options.getGcJobReclamationPreview) {
        return await options.getGcJobReclamationPreview(jobId);
      }
      return gcJobReclamationPreviewFixture;
    },
    listGcJobReclamations: async (jobId: string) => {
      calls.gcJobReclamationsGets.push(jobId);
      if (options.getGcJobReclamations) return await options.getGcJobReclamations(jobId);
      return gcJobReclamationsFixture;
    },
    listGcJobReclamationApprovals: async (jobId: string) => {
      calls.gcJobReclamationApprovalGets.push(jobId);
      if (options.getGcJobReclamationApprovals) {
        return await options.getGcJobReclamationApprovals(jobId);
      }
      return gcJobReclamationApprovalsFixture;
    },
    analyzeRetentionRoot: async (rootId: string, opts?: TemporalOpts) => {
      calls.analyses.push({ rootId, opts });
      if (options.analyze) return await options.analyze(rootId, opts);
      return analysisFixture;
    },
    previewGcPlan: async (rootId: string, opts?: TemporalOpts) => {
      calls.plans.push({ rootId, opts });
      if (options.gcPlan) return await options.gcPlan(rootId, opts);
      return gcPlanFixture;
    },
  } as unknown as RegistryApiClient;
  const app = buildApp({
    env,
    registryApi,
    semanticTurkey: {
      listProjects: async () => ({ status: 'not_configured', projects: [] }),
    } satisfies SemanticTurkeyClient,
    sessionStore: new InMemoryOperatorSessionStore({ ttlMinutes: env.SESSION_TTL_MINUTES }),
  });
  return { app, calls };
}

describe('HttpRegistryApiClient retention and GC planning reads', () => {
  const apiOrigin = 'https://api.example.test';

  it('GETs manifests, retention roots, root analysis/gc-plan, and GC jobs with CF headers', async () => {
    const seen: Array<{ url: string; method: string; headers: Headers }> = [];
    const client = new HttpRegistryApiClient({
      apiOrigin,
      accessServiceHeaders: {
        'CF-Access-Client-Id': 'st-id.access',
        'CF-Access-Client-Secret': 'st-secret',
      },
      fetchFn: (async (input: URL | string, init?: RequestInit) => {
        const url = String(input);
        seen.push({
          url,
          method: init?.method ?? 'GET',
          headers: new Headers(init?.headers),
        });
        const pathname = new URL(url).pathname;
        let body: unknown = {};
        if (pathname === '/v1/time-aware/manifests') body = { manifests: [manifestFixture] };
        else if (pathname === '/v1/time-aware/manifests/m%2F1/diff') body = manifestDiffFixture;
        else if (pathname === '/v1/time-aware/manifests/m%2F1') body = manifestDetailsFixture;
        else if (pathname === '/v1/time-aware/gc-jobs/job%2F1') body = gcJobDetailsFixture;
        else if (pathname === '/v1/time-aware/gc-jobs/job%2F1/executions') {
          body = gcJobExecutionsFixture;
        } else if (pathname === '/v1/time-aware/gc-jobs/job%2F1/reclamation-preview') {
          body = gcJobReclamationPreviewFixture;
        } else if (pathname === '/v1/time-aware/gc-jobs/job%2F1/reclamations') {
          body = gcJobReclamationsFixture;
        } else if (pathname === '/v1/time-aware/gc-jobs/job%2F1/reclamation-approvals') {
          body = gcJobReclamationApprovalsFixture;
        } else if (pathname === '/v1/time-aware/retention-roots') {
          body = { retention_roots: [root1] };
        } else if (pathname.endsWith('/analysis')) body = analysisFixture;
        else if (pathname.endsWith('/gc-plan')) body = gcPlanFixture;
        else body = { gc_jobs: [gcJobFixture] };
        return new Response(JSON.stringify(body), { status: 200 });
      }) as unknown as typeof fetch,
    });

    await expect(client.listArtifactManifests()).resolves.toEqual({
      manifests: [manifestFixture],
    });
    await expect(client.getArtifactManifest('m/1')).resolves.toEqual(manifestDetailsFixture);
    await expect(
      client.getArtifactManifestDiff('m/1', { baseManifestId: 'm-0' }),
    ).resolves.toEqual(manifestDiffFixture);
    await expect(client.listRetentionRoots()).resolves.toEqual({
      retention_roots: [root1],
    });
    await expect(
      client.analyzeRetentionRoot('root/1', {
        validAt: '2026-03-03T00:00:00Z',
        transactionAsOf: '2026-03-10T00:00:00Z',
      }),
    ).resolves.toEqual(analysisFixture);
    await expect(client.previewGcPlan('root/1')).resolves.toEqual(gcPlanFixture);
    await expect(
      client.previewGcPlan('root-1', { validAt: '2026-03-03T00:00:00Z' }),
    ).resolves.toEqual(gcPlanFixture);
    await expect(client.listGcJobs()).resolves.toEqual({ gc_jobs: [gcJobFixture] });
    await expect(client.getGcJob('job/1')).resolves.toEqual(gcJobDetailsFixture);
    await expect(client.listGcJobExecutions('job/1')).resolves.toEqual(
      gcJobExecutionsFixture,
    );
    await expect(client.getGcJobReclamationPreview('job/1')).resolves.toEqual(
      gcJobReclamationPreviewFixture,
    );
    await expect(client.listGcJobReclamations('job/1')).resolves.toEqual(
      gcJobReclamationsFixture,
    );
    await expect(client.listGcJobReclamationApprovals('job/1')).resolves.toEqual(
      gcJobReclamationApprovalsFixture,
    );

    expect(seen.map((entry) => entry.url)).toEqual([
      `${apiOrigin}/v1/time-aware/manifests`,
      `${apiOrigin}/v1/time-aware/manifests/m%2F1`,
      `${apiOrigin}/v1/time-aware/manifests/m%2F1/diff?base_manifest_id=m-0`,
      `${apiOrigin}/v1/time-aware/retention-roots`,
      `${apiOrigin}/v1/time-aware/retention-roots/root%2F1/analysis?valid_at=2026-03-03T00%3A00%3A00Z&transaction_as_of=2026-03-10T00%3A00%3A00Z`,
      `${apiOrigin}/v1/time-aware/retention-roots/root%2F1/gc-plan`,
      `${apiOrigin}/v1/time-aware/retention-roots/root-1/gc-plan?valid_at=2026-03-03T00%3A00%3A00Z`,
      `${apiOrigin}/v1/time-aware/gc-jobs`,
      `${apiOrigin}/v1/time-aware/gc-jobs/job%2F1`,
      `${apiOrigin}/v1/time-aware/gc-jobs/job%2F1/executions`,
      `${apiOrigin}/v1/time-aware/gc-jobs/job%2F1/reclamation-preview`,
      `${apiOrigin}/v1/time-aware/gc-jobs/job%2F1/reclamations`,
      `${apiOrigin}/v1/time-aware/gc-jobs/job%2F1/reclamation-approvals`,
    ]);
    for (const entry of seen) {
      expect(entry.method).toBe('GET');
      expect(entry.headers.get('accept')).toBe('application/json');
      expect(entry.headers.get('authorization')).toBeNull();
      expect(entry.headers.get('cf-access-client-id')).toBe('st-id.access');
      expect(entry.headers.get('cf-access-client-secret')).toBe('st-secret');
    }
  });

  it('maps missing retention root errors to RegistryApiError', async () => {
    const client = new HttpRegistryApiClient({
      apiOrigin,
      fetchFn: (async () =>
        new Response(
          JSON.stringify({
            error: {
              code: 'RETENTION_ROOT_NOT_FOUND',
              message: 'Retention root not found.',
            },
          }),
          { status: 404, headers: { 'content-type': 'application/json' } },
        )) as unknown as typeof fetch,
    });

    const promise = client.analyzeRetentionRoot('missing');
    await expect(promise).rejects.toBeInstanceOf(RegistryApiError);
    await expect(promise).rejects.toMatchObject({
      status: 404,
      code: 'RETENTION_ROOT_NOT_FOUND',
      message: 'Retention root not found.',
    });
  });
});

describe('GET /retention', () => {
  it('lists manifests, retention roots, and GC jobs read-only with a GET-only form and no write controls', async () => {
    const { app, calls } = makeRetentionApp();

    const res = await app.request('/retention');
    expect(res.status).toBe(200);
    const html = await res.text();

    expect(calls).toEqual({
      manifests: 1,
      roots: 1,
      jobs: 1,
      manifestGets: [],
      manifestDiffs: [],
      gcJobGets: [],
      gcJobExecutionGets: [],
      gcJobReclamationPreviewGets: [],
      gcJobReclamationsGets: [],
      gcJobReclamationApprovalGets: [],
      analyses: [],
      plans: [],
    });
    expect(html).toContain(
      '<a class="nav-link" href="/retention" aria-current="page">Retention</a>',
    );
    expect(html).toContain('<form method="get" action="/retention">');
    expect(html).toContain('name="valid_at"');
    expect(html).toContain('name="transaction_as_of"');
    expect(html).toContain('name="root_id"');
    expect(html).toContain('type="text" maxlength="100"');
    expect(html).toContain('type="text" maxlength="500"');
    expect(html).toContain(
      'Nothing on this page creates, executes, or replans GC jobs, records reclamation approvals, reclaims blob bytes, deletes objects, or creates drafts',
    );
    expect(html).toContain('id="retention-manifests-table"');
    expect(html).toContain('id="retention-roots-table"');
    expect(html).toContain('id="retention-gc-jobs-table"');
    expect(html).toContain('urn:sg:artifact-manifest:m-1');
    expect(html).toContain('urn:sg:retention-root:root-1');
    expect(html).toContain('Release retention root');
    expect(html).toContain('urn:sg:gc-job:job-1');
    expect(html).toContain('planned');
    expect(html).toContain('grace_period_days');
    expect(html).toContain('/retention?root_id=root-1');
    expect(html).toContain('/retention?root_id=root-2');
    expect(html).not.toContain('<h2>Retention root analysis');
    expect(html).not.toContain('<h2>GC plan preview');

    const formTags = [...html.matchAll(/<form\b[^>]*>/g)].map((match) => match[0]);
    expect(formTags).toEqual(['<form method="get" action="/retention">']);
    expect(html).not.toContain('action="/v1/time-aware"');
    expect(html).not.toContain('method="post"');
    expect(html).not.toContain('>Create<');
    expect(html).not.toContain('>Execute<');
    expect(html).not.toContain('>Delete<');
    expect(html).not.toContain('>Draft<');

    const post = await app.request('/retention', { method: 'POST' });
    expect(post.status).toBe(404);
    expect(calls.manifests).toBe(1);
    expect(calls.roots).toBe(1);
    expect(calls.jobs).toBe(1);
  });

  it('forwards temporal filters and root selection and renders analysis plus GC plan preview', async () => {
    const { app, calls } = makeRetentionApp();

    const res = await app.request(
      '/retention?valid_at=2026-03-03T00%3A00%3A00Z&transaction_as_of=2026-03-10T00%3A00%3A00Z&root_id=root-1',
    );
    expect(res.status).toBe(200);
    const html = await res.text();

    const expectedOpts = {
      validAt: '2026-03-03T00:00:00Z',
      transactionAsOf: '2026-03-10T00:00:00Z',
    };
    expect(calls.analyses).toEqual([{ rootId: 'root-1', opts: expectedOpts }]);
    expect(calls.plans).toEqual([{ rootId: 'root-1', opts: expectedOpts }]);

    expect(html).toContain('Retention root analysis <code>root-1</code>');
    expect(html).toContain('GC plan preview <code>root-1</code>');
    expect(html).toContain(
      'Read-only plan preview: nothing is deleted or executed from this page.',
    );
    for (const tableId of [
      'retention-direct-commits',
      'retention-reachable-commits',
      'retention-reachable-manifests',
      'retention-direct-blobs',
      'retention-reachable-blobs',
      'retention-analysis-refs',
      'retention-analysis-tags',
      'retention-analysis-workspaces',
      'retention-gc-protected-commits',
      'retention-gc-protected-manifests',
      'retention-gc-protected-blobs',
      'retention-gc-candidate-manifests',
      'retention-gc-candidate-blobs',
      'retention-gc-blockers',
    ]) {
      expect(html).toContain(`id="${tableId}"`);
    }
    expect(html).toContain('urn:sg:commit:c-main');
    expect(html).toContain('urn:sg:commit:c-child');
    expect(html).toContain('urn:sg:artifact-manifest:m-1');
    expect(html).toContain('urn:sg:artifact-manifest:m-old');
    expect(html).toContain(`urn:sg:artifact-blob:sha256:${'a'.repeat(64)}`);
    expect(html).toContain(`urn:sg:artifact-blob:sha256:${'b'.repeat(64)}`);
    expect(html).toContain('urn:sg:ref:main');
    expect(html).toContain('urn:sg:tag:v1');
    expect(html).toContain('urn:sg:workspace:ws-1');
    expect(html).toContain('retention_root_protects_commit');
    expect(html).toContain('Reachable from retention root');
    expect(html).toContain('manifest_unreachable_from_retention_root');
    expect(html).toContain('ref_blocks_manifest');
    expect(html).toContain('<code>REF</code>');
    expect(html).toContain('value="2026-03-03T00:00:00Z"');
    expect(html).toContain('value="2026-03-10T00:00:00Z"');
    expect(html).toContain('value="root-1"');

    expect(
      html.match(
        /href="\/retention\?valid_at=2026-03-03T00%3A00%3A00Z&amp;transaction_as_of=2026-03-10T00%3A00%3A00Z"/g,
      ),
    ).toHaveLength(1);
    expect(html.match(/Clear root selection/g)).toHaveLength(1);
    expect(html).toContain(
      'href="/retention?valid_at=2026-03-03T00%3A00%3A00Z&amp;transaction_as_of=2026-03-10T00%3A00%3A00Z&amp;root_id=root-2"',
    );
  });

  it('renders exact manifest and GC job detail selections', async () => {
    const { app, calls } = makeRetentionApp();
    const res = await app.request(
      '/retention?manifest_id=manifest-1&base_manifest_id=m-1&gc_job_id=job-1',
    );
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(calls.manifestGets).toEqual(['manifest-1']);
    expect(calls.manifestDiffs).toEqual([
      { manifestId: 'manifest-1', opts: { baseManifestId: 'm-1' } },
    ]);
    expect(calls.gcJobGets).toEqual(['job-1']);
    expect(calls.gcJobExecutionGets).toEqual(['job-1']);
    expect(calls.gcJobReclamationPreviewGets).toEqual(['job-1']);
    expect(calls.gcJobReclamationsGets).toEqual(['job-1']);
    expect(calls.gcJobReclamationApprovalGets).toEqual(['job-1']);
    expect(calls.analyses).toEqual([]);
    expect(calls.plans).toEqual([]);
    expect(html).toContain('id="retention-manifest-detail-panel"');
    expect(html).toContain('Artifact manifest detail <code>manifest-1</code>');
    expect(html).toContain('id="retention-manifest-blobs"');
    expect(html).toContain('id="retention-manifest-commits"');
    expect(html).toContain('id="retention-manifest-diff-panel"');
    expect(html).toContain('Artifact manifest blob diff <code>manifest-1</code> against <code>m-1</code>');
    expect(html).toContain('id="time-aware-blob-diff-added"');
    expect(html).toContain('id="time-aware-blob-diff-removed"');
    expect(html).toContain(`urn:sg:artifact-blob:sha256:${'a'.repeat(64)}`);
    expect(html).toContain('urn:sg:commit:c-main');
    expect(html).toContain('Clear manifest selection');
    expect(html).toContain('id="retention-gc-job-detail-panel"');
    expect(html).toContain('GC job detail <code>job-1</code>');
    expect(html).toContain('id="retention-gc-job-retention-roots"');
    expect(html).toContain('urn:sg:retention-root:root-1');
    expect(html).toContain('id="retention-gc-job-executions-panel"');
    expect(html).toContain('id="retention-gc-job-executions"');
    expect(html).toContain('urn:sg:gc-job-execution:job-1:v2');
    expect(html).toContain('id="retention-gc-job-reclamation-preview-panel"');
    expect(html).toContain('GC reclamation preview <code>job-1</code>');
    expect(html).toContain('id="retention-gc-reclamation-summary"');
    expect(html).toContain('Approval required');
    expect(html).toContain('Approval mode');
    expect(html).toContain('quorum');
    expect(html).toContain('Approval quorum');
    expect(html).toContain('Qualifying approvers');
    expect(html).toContain('bob, carol');
    expect(html).toContain('Approval policy');
    expect(html).toContain('release-quorum');
    expect(html).toContain('Approval policy version');
    expect(html).toContain('Approval policy digest');
    expect(html).toContain('Approval signatures required');
    expect(html).toContain('Allowed approval signer keys');
    expect(html).toContain('kms://gc/bob');
    expect(html).toContain('kms://gc/carol');
    expect(html).toContain('Approval satisfied');
    expect(html).toContain('Signature key');
    expect(html).toContain('kms://gc/approver');
    expect(html).toContain('Signature payload SHA-256');
    expect(html).toContain('Signature verified');
    expect(html).toContain('id="retention-gc-reclamation-approval"');
    expect(html).toContain('approver');
    expect(html).toContain('rejected');
    expect(html).toContain('hold for review');
    expect(html).toContain('d'.repeat(64));
    expect(html).toContain('id="retention-gc-reclamation-candidates"');
    expect(html).toContain('id="retention-gc-reclamation-guard-blockers"');
    expect(html).toContain('Referenced by 1 graph record(s).');
    expect(html).toContain('id="retention-gc-job-reclamations-panel"');
    expect(html).toContain('GC job reclamations <code>job-1</code>');
    expect(html).toContain('id="retention-gc-job-reclamations"');
    expect(html).toContain('urn:sg:gc-job-reclamation:job-1:v1');
    expect(html).toContain('id="retention-gc-job-reclamation-approvals-panel"');
    expect(html).toContain('GC reclamation approvals <code>job-1</code>');
    expect(html).toContain('id="retention-gc-job-reclamation-approvals"');
    expect(html).toContain('urn:sg:gc-job-reclamation-approval:job-1:v1');
    expect(html).toContain('change ticket 42');
    expect(html).not.toContain('action="/v1/time-aware/gc-jobs');
    expect(html).toContain('Clear GC job selection');
    expect(html).toContain('value="manifest-1"');
    expect(html).toContain('value="m-1"');
    expect(html).toContain('value="job-1"');
    expect(html).toContain(
      'href="/retention?manifest_id=manifest-1&amp;base_manifest_id=m-1"',
    );
    expect(html).toContain(
      'href="/retention?manifest_id=manifest-1&amp;base_manifest_id=m-1&amp;gc_job_id=job-1"',
    );
  });

  it('trims inputs, accepts 100/500-char boundaries, and treats blanks as absent', async () => {
    const { app, calls } = makeRetentionApp();

    const padded = await app.request(
      `/retention?valid_at=${encodeURIComponent(' 2026-03-03T00:00:00Z ')}&transaction_as_of=${encodeURIComponent(
        ' 2026-03-10T00:00:00Z ',
      )}&root_id=${encodeURIComponent(' root-1 ')}`,
    );
    expect(padded.status).toBe(200);
    const paddedHtml = await padded.text();
    expect(paddedHtml).toContain('value="2026-03-03T00:00:00Z"');
    expect(paddedHtml).toContain('value="2026-03-10T00:00:00Z"');
    expect(paddedHtml).toContain('value="root-1"');
    expect(calls.analyses).toEqual([
      {
        rootId: 'root-1',
        opts: { validAt: '2026-03-03T00:00:00Z', transactionAsOf: '2026-03-10T00:00:00Z' },
      },
    ]);
    expect(calls.plans).toEqual([
      {
        rootId: 'root-1',
        opts: { validAt: '2026-03-03T00:00:00Z', transactionAsOf: '2026-03-10T00:00:00Z' },
      },
    ]);

    const longDate = `2026-03-03T00:00:00.${'0'.repeat(79)}Z`;
    expect(longDate).toHaveLength(100);
    const longRootId = 'r'.repeat(500);
    const boundary = await app.request(
      `/retention?valid_at=${longDate}&transaction_as_of=${longDate}&root_id=${longRootId}`,
    );
    expect(boundary.status).toBe(200);
    expect(calls.analyses.at(-1)).toEqual({
      rootId: longRootId,
      opts: { validAt: longDate, transactionAsOf: longDate },
    });
    expect(calls.plans.at(-1)).toEqual({
      rootId: longRootId,
      opts: { validAt: longDate, transactionAsOf: longDate },
    });

    const analysisCount = calls.analyses.length;
    const planCount = calls.plans.length;
    const blank = await app.request(
      '/retention?valid_at=%20&transaction_as_of=%20&root_id=%20',
    );
    expect(blank.status).toBe(200);
    expect(calls.analyses).toHaveLength(analysisCount);
    expect(calls.plans).toHaveLength(planCount);
    expect(calls.manifests).toBe(3);
    expect(calls.roots).toBe(3);
    expect(calls.jobs).toBe(3);
  });

  it('rejects invalid temporal values, overlong root ids, and joined hostile errors locally', async () => {
    const { app, calls } = makeRetentionApp();

    for (const param of ['valid_at', 'transaction_as_of'] as const) {
      for (const raw of ['not-a-date', '2026-13-99', 'abc']) {
        const res = await app.request(`/retention?${param}=${encodeURIComponent(raw)}`);
        expect(res.status).toBe(400);
        const html = await res.text();
        expect(html).toContain(`${param} must be an ISO-like datetime.`);
        expect(html).toContain(`value="${raw}"`);
      }
      const longDate = `2026-03-03T00:00:00.${'0'.repeat(80)}Z`;
      const res = await app.request(`/retention?${param}=${encodeURIComponent(longDate)}`);
      expect(res.status).toBe(400);
      const html = await res.text();
      expect(html).toContain(`${param} must be at most 100 characters.`);
    }

    const overlongRoot = await app.request(`/retention?root_id=${'r'.repeat(501)}`);
    expect(overlongRoot.status).toBe(400);
    const overlongHtml = await overlongRoot.text();
    expect(overlongHtml).toContain('Retention root id must be at most 500 characters.');
    expect(overlongHtml).not.toContain('id="retention-manifests-table"');

    const hostileRootId = `"><script>alert(2)</script>${'r'.repeat(500)}`;
    const joined = await app.request(
      `/retention?valid_at=${encodeURIComponent('<script>alert(1)</script>')}&root_id=${encodeURIComponent(
        hostileRootId,
      )}`,
    );
    expect(joined.status).toBe(400);
    const joinedHtml = await joined.text();
    expect(joinedHtml).toContain('valid_at must be an ISO-like datetime.');
    expect(joinedHtml).toContain('Retention root id must be at most 500 characters.');
    expect(joinedHtml).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(joinedHtml).toContain('&lt;script&gt;alert(2)&lt;/script&gt;');
    expect(joinedHtml).not.toContain('<script>alert(');

    expect(calls).toEqual({
      manifests: 0,
      roots: 0,
      jobs: 0,
      manifestGets: [],
      manifestDiffs: [],
      gcJobGets: [],
      gcJobExecutionGets: [],
      gcJobReclamationPreviewGets: [],
      gcJobReclamationsGets: [],
      gcJobReclamationApprovalGets: [],
      analyses: [],
      plans: [],
    });
  });

  it('validates manifest and GC job ids locally and renders detail 404s retaining lists', async () => {
    const { app, calls } = makeRetentionApp();
    const trimmed = await app.request(
      '/retention?manifest_id=%20manifest-1%20&gc_job_id=%20job-1%20',
    );
    expect(trimmed.status).toBe(200);
    const trimmedHtml = await trimmed.text();
    expect(trimmedHtml).toContain('value="manifest-1"');
    expect(trimmedHtml).toContain('value="job-1"');
    expect(calls.manifestGets).toEqual(['manifest-1']);
    expect(calls.gcJobGets).toEqual(['job-1']);
    expect(calls.gcJobExecutionGets).toEqual(['job-1']);
    expect(calls.gcJobReclamationPreviewGets).toEqual(['job-1']);
    expect(calls.gcJobReclamationsGets).toEqual(['job-1']);
    expect(calls.gcJobReclamationApprovalGets).toEqual(['job-1']);

    const longManifest = 'm'.repeat(500);
    const longJob = 'j'.repeat(500);
    const boundary = await app.request(
      `/retention?manifest_id=${longManifest}&gc_job_id=${longJob}`,
    );
    expect(boundary.status).toBe(200);
    expect(calls.manifestGets.at(-1)).toBe(longManifest);
    expect(calls.gcJobGets.at(-1)).toBe(longJob);
    expect(calls.gcJobExecutionGets.at(-1)).toBe(longJob);
    expect(calls.gcJobReclamationPreviewGets.at(-1)).toBe(longJob);
    expect(calls.gcJobReclamationsGets.at(-1)).toBe(longJob);
    expect(calls.gcJobReclamationApprovalGets.at(-1)).toBe(longJob);

    const callsBeforeInvalid = {
      manifestGets: calls.manifestGets.length,
      gcJobGets: calls.gcJobGets.length,
      gcJobExecutionGets: calls.gcJobExecutionGets.length,
      gcJobReclamationPreviewGets: calls.gcJobReclamationPreviewGets.length,
      gcJobReclamationsGets: calls.gcJobReclamationsGets.length,
      gcJobReclamationApprovalGets: calls.gcJobReclamationApprovalGets.length,
      manifests: calls.manifests,
      roots: calls.roots,
      jobs: calls.jobs,
    };
    const overlongManifest = await app.request(`/retention?manifest_id=${'m'.repeat(501)}`);
    expect(overlongManifest.status).toBe(400);
    expect(await overlongManifest.text()).toContain(
      'Manifest id must be at most 500 characters.',
    );
    const overlongJob = await app.request(`/retention?gc_job_id=${'j'.repeat(501)}`);
    expect(overlongJob.status).toBe(400);
    expect(await overlongJob.text()).toContain(
      'GC job id must be at most 500 characters.',
    );
    const hostileManifest = `"><script>alert(1)</script>${'m'.repeat(500)}`;
    const hostileJob = `"><script>alert(2)</script>${'j'.repeat(500)}`;
    const hostile = await app.request(
      `/retention?manifest_id=${encodeURIComponent(hostileManifest)}&gc_job_id=${encodeURIComponent(hostileJob)}`,
    );
    expect(hostile.status).toBe(400);
    const hostileHtml = await hostile.text();
    expect(hostileHtml).toContain('Manifest id must be at most 500 characters.');
    expect(hostileHtml).toContain('GC job id must be at most 500 characters.');
    expect(hostileHtml).not.toContain('<script>alert(');
    expect(calls.manifestGets).toHaveLength(callsBeforeInvalid.manifestGets);
    expect(calls.gcJobGets).toHaveLength(callsBeforeInvalid.gcJobGets);
    expect(calls.gcJobExecutionGets).toHaveLength(callsBeforeInvalid.gcJobExecutionGets);
    expect(calls.gcJobReclamationPreviewGets).toHaveLength(
      callsBeforeInvalid.gcJobReclamationPreviewGets,
    );
    expect(calls.gcJobReclamationsGets).toHaveLength(callsBeforeInvalid.gcJobReclamationsGets);
    expect(calls.gcJobReclamationApprovalGets).toHaveLength(
      callsBeforeInvalid.gcJobReclamationApprovalGets,
    );
    expect(calls.manifests).toBe(callsBeforeInvalid.manifests);
    expect(calls.roots).toBe(callsBeforeInvalid.roots);
    expect(calls.jobs).toBe(callsBeforeInvalid.jobs);

    const missing = makeRetentionApp({
      getManifest: async () => {
        throw new RegistryApiError(
          'Artifact manifest not found.',
          404,
          'ARTIFACT_MANIFEST_NOT_FOUND',
        );
      },
      getGcJob: async () => {
        throw new RegistryApiError('GC job not found.', 404, 'GC_JOB_NOT_FOUND');
      },
    });
    const missingRes = await missing.app.request('/retention?manifest_id=missing&gc_job_id=missing');
    expect(missingRes.status).toBe(404);
    const missingHtml = await missingRes.text();
    expect(missingHtml).toContain('Artifact manifest not found.');
    expect(missingHtml).toContain('GC job not found.');
    expect(missingHtml).toContain('id="retention-manifests-table"');
    expect(missingHtml).toContain('id="retention-gc-jobs-table"');
    expect(missingHtml).not.toContain('id="retention-manifest-detail-panel"');
    expect(missingHtml).not.toContain('id="retention-gc-job-detail-panel"');
    expect(missingHtml).not.toContain('id="retention-gc-job-executions-panel"');
    expect(missingHtml).not.toContain('id="retention-gc-job-reclamation-preview-panel"');
    expect(missingHtml).not.toContain('id="retention-gc-job-reclamations-panel"');
    expect(missingHtml).not.toContain('id="retention-gc-job-reclamation-approvals-panel"');
    expect(missingHtml).toContain('value="missing"');
  });

  it('renders empty list, analysis, and GC plan states', async () => {
    const { app } = makeRetentionApp({
      listManifests: async () => ({ manifests: [] }),
      listRoots: async () => ({ retention_roots: [] }),
      listJobs: async () => ({ gc_jobs: [] }),
      analyze: async () => emptyAnalysis,
      gcPlan: async () => emptyGcPlan,
    });

    const res = await app.request('/retention?root_id=root-1');
    expect(res.status).toBe(200);
    const html = await res.text();
    for (const message of [
      'No artifact manifests recorded.',
      'No retention roots recorded.',
      'No GC jobs recorded.',
      'No direct commits recorded.',
      'No reachable commits recorded.',
      'No reachable manifests recorded.',
      'No direct blobs recorded.',
      'No reachable blobs recorded.',
      'No refs recorded.',
      'No tags recorded.',
      'No workspaces recorded.',
      'No protected commits recorded.',
      'No protected manifests recorded.',
      'No protected blobs recorded.',
      'No candidate manifests recorded.',
      'No candidate blobs recorded.',
      'No GC blockers recorded.',
    ]) {
      expect(html).toContain(message);
    }
    for (const tableId of [
      'retention-manifests-table',
      'retention-roots-table',
      'retention-gc-jobs-table',
      'retention-direct-commits',
      'retention-reachable-commits',
      'retention-reachable-manifests',
      'retention-direct-blobs',
      'retention-reachable-blobs',
      'retention-analysis-refs',
      'retention-analysis-tags',
      'retention-analysis-workspaces',
      'retention-gc-protected-commits',
      'retention-gc-protected-manifests',
      'retention-gc-protected-blobs',
      'retention-gc-candidate-manifests',
      'retention-gc-candidate-blobs',
      'retention-gc-blockers',
    ]) {
      expect(html).not.toContain(`id="${tableId}"`);
    }
  });

  it('fails soft per list/root section, dedupes repeated missing-root errors, and applies 5xx precedence', async () => {
    const manifestFailure = makeRetentionApp({
      listManifests: async () => {
        throw new RegistryApiError(
          'Manifest store unavailable.',
          503,
          'MANIFEST_STORE_UNAVAILABLE',
        );
      },
    });
    const manifestRes = await manifestFailure.app.request('/retention');
    expect(manifestRes.status).toBe(503);
    const manifestHtml = await manifestRes.text();
    expect(manifestHtml).toContain('Manifest store unavailable.');
    expect(manifestHtml).not.toContain('id="retention-manifests-table"');
    expect(manifestHtml).toContain('id="retention-roots-table"');
    expect(manifestHtml).toContain('id="retention-gc-jobs-table"');

    const missingRoot = makeRetentionApp({
      analyze: async () => {
        throw new RegistryApiError(
          'Retention root not found.',
          404,
          'RETENTION_ROOT_NOT_FOUND',
        );
      },
      gcPlan: async () => {
        throw new RegistryApiError(
          'Retention root not found.',
          404,
          'RETENTION_ROOT_NOT_FOUND',
        );
      },
    });
    const missingRes = await missingRoot.app.request('/retention?root_id=missing-root');
    expect(missingRes.status).toBe(404);
    const missingHtml = await missingRes.text();
    expect(missingHtml.match(/Retention root not found\./g)).toHaveLength(1);
    expect(missingHtml).toContain('id="retention-manifests-table"');
    expect(missingHtml).toContain('id="retention-roots-table"');
    expect(missingHtml).toContain('id="retention-gc-jobs-table"');
    expect(missingHtml).not.toContain('<h2>Retention root analysis');
    expect(missingHtml).not.toContain('<h2>GC plan preview');
    expect(missingHtml).toContain('value="missing-root"');

    const planFailure = makeRetentionApp({
      gcPlan: async () => {
        throw new RegistryApiError(
          'GC plan preview unavailable.',
          503,
          'GC_PLAN_UNAVAILABLE',
        );
      },
    });
    const planRes = await planFailure.app.request('/retention?root_id=root-1');
    expect(planRes.status).toBe(503);
    const planHtml = await planRes.text();
    expect(planHtml).toContain('GC plan preview unavailable.');
    expect(planHtml).toContain('Retention root analysis <code>root-1</code>');
    expect(planHtml).toContain('id="retention-direct-commits"');
    expect(planHtml).toContain('Clear root selection');
    expect(planHtml).not.toContain('<h2>GC plan preview');
    expect(planHtml).not.toContain('id="retention-gc-protected-commits"');

    const analysisFailure = makeRetentionApp({
      analyze: async () => {
        throw new RegistryApiError(
          'Retention root not found.',
          404,
          'RETENTION_ROOT_NOT_FOUND',
        );
      },
    });
    const analysisRes = await analysisFailure.app.request('/retention?root_id=root-1');
    expect(analysisRes.status).toBe(404);
    const analysisHtml = await analysisRes.text();
    expect(analysisHtml).toContain('Retention root not found.');
    expect(analysisHtml).not.toContain('<h2>Retention root analysis');
    expect(analysisHtml).toContain('GC plan preview <code>root-1</code>');
    expect(analysisHtml).toContain('id="retention-gc-protected-commits"');
    expect(analysisHtml).toContain('Clear root selection');

    const executionsFailure = makeRetentionApp({
      getGcJobExecutions: async () => {
        throw new RegistryApiError(
          'GC execution history unavailable.',
          503,
          'GC_EXECUTIONS_UNAVAILABLE',
        );
      },
    });
    const executionsFailureRes = await executionsFailure.app.request(
      '/retention?gc_job_id=job-1',
    );
    expect(executionsFailureRes.status).toBe(503);
    const executionsFailureHtml = await executionsFailureRes.text();
    expect(executionsFailureHtml).toContain('GC execution history unavailable.');
    expect(executionsFailureHtml).toContain('id="retention-gc-jobs-table"');
    expect(executionsFailureHtml).toContain('id="retention-gc-job-detail-panel"');
    expect(executionsFailureHtml).not.toContain('id="retention-gc-job-executions-panel"');

    const previewFailure = makeRetentionApp({
      getGcJobReclamationPreview: async () => {
        throw new RegistryApiError(
          'GC reclamation preview unavailable.',
          503,
          'GC_RECLAMATION_PREVIEW_UNAVAILABLE',
        );
      },
    });
    const previewFailureRes = await previewFailure.app.request('/retention?gc_job_id=job-1');
    expect(previewFailureRes.status).toBe(503);
    const previewFailureHtml = await previewFailureRes.text();
    expect(previewFailureHtml).toContain('GC reclamation preview unavailable.');
    expect(previewFailureHtml).toContain('id="retention-gc-job-executions-panel"');
    expect(previewFailureHtml).toContain('id="retention-gc-job-reclamations-panel"');
    expect(previewFailureHtml).not.toContain('id="retention-gc-job-reclamation-preview-panel"');

    const reclamationsFailure = makeRetentionApp({
      getGcJobReclamations: async () => {
        throw new RegistryApiError(
          'GC reclamation history unavailable.',
          503,
          'GC_RECLAMATIONS_UNAVAILABLE',
        );
      },
    });
    const reclamationsFailureRes = await reclamationsFailure.app.request(
      '/retention?gc_job_id=job-1',
    );
    expect(reclamationsFailureRes.status).toBe(503);
    const reclamationsFailureHtml = await reclamationsFailureRes.text();
    expect(reclamationsFailureHtml).toContain('GC reclamation history unavailable.');
    expect(reclamationsFailureHtml).toContain('id="retention-gc-job-executions-panel"');
    expect(reclamationsFailureHtml).toContain(
      'id="retention-gc-job-reclamation-preview-panel"',
    );
    expect(reclamationsFailureHtml).not.toContain('id="retention-gc-job-reclamations-panel"');
    expect(reclamationsFailureHtml).toContain(
      'id="retention-gc-job-reclamation-approvals-panel"',
    );

    const approvalsFailure = makeRetentionApp({
      getGcJobReclamationApprovals: async () => {
        throw new RegistryApiError(
          'GC reclamation approvals unavailable.',
          503,
          'GC_RECLAMATION_APPROVALS_UNAVAILABLE',
        );
      },
    });
    const approvalsFailureRes = await approvalsFailure.app.request(
      '/retention?gc_job_id=job-1',
    );
    expect(approvalsFailureRes.status).toBe(503);
    const approvalsFailureHtml = await approvalsFailureRes.text();
    expect(approvalsFailureHtml).toContain('GC reclamation approvals unavailable.');
    expect(approvalsFailureHtml).toContain('id="retention-gc-job-executions-panel"');
    expect(approvalsFailureHtml).toContain(
      'id="retention-gc-job-reclamation-preview-panel"',
    );
    expect(approvalsFailureHtml).toContain('id="retention-gc-job-reclamations-panel"');
    expect(approvalsFailureHtml).not.toContain(
      'id="retention-gc-job-reclamation-approvals-panel"',
    );

    const precedence = makeRetentionApp({
      analyze: async () => {
        throw new RegistryApiError(
          'Retention root not found.',
          404,
          'RETENTION_ROOT_NOT_FOUND',
        );
      },
      gcPlan: async () => {
        throw new RegistryApiError(
          'GC plan preview unavailable.',
          503,
          'GC_PLAN_UNAVAILABLE',
        );
      },
    });
    const precedenceRes = await precedence.app.request('/retention?root_id=root-1');
    expect(precedenceRes.status).toBe(503);
    const precedenceHtml = await precedenceRes.text();
    expect(precedenceHtml).toContain(
      'Retention root not found. GC plan preview unavailable.',
    );
    expect(precedenceHtml).not.toContain('<h2>Retention root analysis');
    expect(precedenceHtml).not.toContain('<h2>GC plan preview');
  });

  it('escapes hostile manifests, retention roots, analysis, GC plan items/reasons/blockers, and jobs', async () => {
    const hostileManifest: TimeAwareSummary = {
      urn: '<script>alert(1)</script>',
      properties: { manifest_id: 'm-hostile', note: '<script>alert(2)</script>' },
    };
    const hostileRoot: TimeAwareSummary = {
      urn: '<script>alert(3)</script>',
      properties: {
        root_id: '<script>alert(16)</script>',
        description: '<script>alert(4)</script>',
      },
    };
    const hostileJob: TimeAwareSummary = {
      urn: '<script>alert(14)</script>',
      properties: { job_id: 'job-hostile', author: '<script>alert(15)</script>' },
    };
    const hostileAnalysis: TimeAwareRetentionRootAnalysis = {
      ...emptyAnalysis,
      retention_root: hostileRoot,
      direct_commits: [{ urn: '<script>alert(5)</script>', properties: {} }],
      refs: [{ urn: '<script>alert(6)</script>', properties: {} }],
      workspaces: [{ urn: '<script>alert(7)</script>', properties: {} }],
    };
    const hostileGcPlan: TimeAwareGcPlanPreview = {
      ...emptyGcPlan,
      retention_root: hostileRoot,
      protected_commits: [
        {
          object: { urn: '<script>alert(8)</script>', properties: {} },
          reasons: [
            {
              code: '<script>alert(9)</script>',
              detail: '<script>alert(10)</script>',
              related_urns: ['<script>alert(11)</script>'],
            },
          ],
        },
      ],
      blockers: [
        {
          blocker_kind: 'REF',
          blocker: { urn: '<script>alert(12)</script>', properties: {} },
          reasons: [
            {
              code: 'REF_BLOCK',
              detail: '<script>alert(13)</script>',
              related_urns: [],
            },
          ],
        },
      ],
    };
    const { app } = makeRetentionApp({
      listManifests: async () => ({ manifests: [hostileManifest] }),
      listRoots: async () => ({ retention_roots: [hostileRoot] }),
      listJobs: async () => ({ gc_jobs: [hostileJob] }),
      analyze: async () => hostileAnalysis,
      gcPlan: async () => hostileGcPlan,
    });

    const res = await app.request('/retention?root_id=hostile-root');
    expect(res.status).toBe(200);
    const html = await res.text();

    expect(html).not.toContain('<script>alert(');
    for (let marker = 1; marker <= 16; marker += 1) {
      expect(html).toContain(`&lt;script&gt;alert(${marker})&lt;/script&gt;`);
    }
    expect(html).toContain('data-copy="&lt;script&gt;alert(1)&lt;/script&gt;"');
    expect(html).toContain(
      `href="/retention?root_id=${encodeURIComponent('<script>alert(16)</script>')}"`,
    );
  });

  it('escapes hostile reclamation preview and history fields', async () => {
    const hostileJob: TimeAwareSummary = {
      urn: '<script>alert(17)</script>',
      properties: { job_id: 'job-hostile', author: 'ops' },
    };
    const hostilePreview: TimeAwareGcJobReclamationPreview = {
      gc_job: hostileJob,
      execution_version: 2,
      reclamation_version: 0,
      plan_digest: '<script>alert(18)</script>',
      reclaimable: false,
      approval_required: true,
      approval_mode: 'quorum' as const,
      approval_quorum: 2,
      approval_approvers: ['<script>alert(33)</script>'],
      approval_policy_id: '<script>alert(34)</script>',
      approval_policy_version: '<script>alert(35)</script>',
      approval_policy_sha256: '<script>alert(36)</script>',
      approval_require_signatures: true,
      approval_allowed_key_refs: ['<script>alert(37)</script>'],
      approval_satisfied: false,
      approval: {
        approval_version: 1,
        execution_version: 2,
        plan_digest: '<script>alert(28)</script>',
        author: '<script>alert(29)</script>',
        decision: 'rejected',
        note: '<script>alert(30)</script>',
        signature: {
          key_ref: '<script>alert(38)</script>',
          algorithm: 'ed25519',
          signature: 'base64:AAAA',
          payload_sha256: '<script>alert(39)</script>',
          verified: false,
        },
        recorded_at: '2026-03-10T00:00:00Z',
      },
      candidate_blobs: [
        {
          urn: '<script>alert(19)</script>',
          sha256: '<script>alert(20)</script>',
          size_bytes: 7,
        },
      ],
      candidate_count: 1,
      candidate_bytes: 7,
      blockers: [
        {
          blocker_kind: 'REF',
          blocker: { urn: '<script>alert(21)</script>', properties: {} },
          reasons: [
            { code: 'REF_BLOCK', detail: '<script>alert(22)</script>', related_urns: [] },
          ],
        },
      ],
      guard_blockers: [
        {
          sha256: '<script>alert(23)</script>',
          code: '<script>alert(24)</script>',
          detail: '<script>alert(25)</script>',
        },
      ],
      grace_period_days: 7,
      grace_period_elapsed: true,
    };
    const hostileReclamations: TimeAwareGcJobReclamations = {
      gc_job: hostileJob,
      reclamation_version: 1,
      reclamations: [
        {
          urn: '<script>alert(26)</script>',
          properties: { detail: '<script>alert(27)</script>' },
        },
      ],
    };
    const hostileApprovals: TimeAwareGcJobReclamationApprovals = {
      gc_job: hostileJob,
      approval_version: 1,
      approvals: [
        {
          urn: '<script>alert(31)</script>',
          properties: { author: '<script>alert(32)</script>', decision: 'approved' },
        },
      ],
    };
    const { app } = makeRetentionApp({
      getGcJob: async () => ({ gc_job: hostileJob, retention_roots: [] }),
      getGcJobExecutions: async () => ({
        gc_job: hostileJob,
        execution_version: 0,
        executions: [],
      }),
      getGcJobReclamationPreview: async () => hostilePreview,
      getGcJobReclamations: async () => hostileReclamations,
      getGcJobReclamationApprovals: async () => hostileApprovals,
    });
    const res = await app.request('/retention?gc_job_id=job-hostile');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain('<script>alert(');
    for (let marker = 17; marker <= 39; marker += 1) {
      expect(html).toContain(`&lt;script&gt;alert(${marker})&lt;/script&gt;`);
    }
  });

  it('tolerates lone surrogates in retention root links', async () => {
    const { app } = makeRetentionApp({
      listRoots: async () => ({
        retention_roots: [
          { ...root1, properties: { root_id: 'root/\uD800', root_kind: 'release' } },
        ],
      }),
    });

    const res = await app.request('/retention');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('/retention?root_id=root%2F%EF%BF%BD');
  });
});
