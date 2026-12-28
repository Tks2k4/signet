import type { Context } from 'hono';
import type { OpenAPIHono } from '@hono/zod-openapi';
import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';

import type { AuditPublisher } from '../../application/ports/audit-publisher.js';
import type { TimeAwareRegistryUseCase } from '../../application/usecases/time-aware-registry.js';
import { ApiError } from '../../domain/errors/api-error.js';
import {
  artifactManifestUrn,
  commitUrn,
  gcJobUrn,
  refUrn,
  retentionRootUrn,
  tagUrn,
  workspaceUrn,
} from '../../../../registry/domain/signet/db/graph/freeform/registry/urn.js';
import { TimeAwareRegistryError } from '../../../../registry/application/time-aware/errors/time-aware-registry-error.js';
import {
  TimeAwareArtifactManifestDetailsSchema,
  TimeAwareBaseCommitFilterSchema,
  TimeAwareCommitDetailsSchema,
  TimeAwareCommitFilterSchema,
  TimeAwareGcJobDetailsSchema,
  TimeAwareGcJobExecutionsSchema,
  TimeAwareGcJobReclamationApprovalsSchema,
  TimeAwareGcJobReclamationPreviewSchema,
  TimeAwareGcJobReclamationsSchema,
  TimeAwareGcPlanPreviewSchema,
  TimeAwareRefDetailsSchema,
  TimeAwareRetentionRootAnalysisSchema,
  TimeAwareTagDetailsSchema,
  TimeAwareTemporalQuerySchema,
  TimeAwareWorkspaceDetailsSchema,
} from '../../contracts/time-aware/common.js';
import {
  CreateDraftWorkspaceFromRefInputSchema,
  CreateDraftWorkspaceFromRefOutputSchema,
  ListWorkspacesOutputSchema,
  TransitionWorkspaceInputSchema,
  TransitionWorkspaceOutputSchema,
  WorkspaceHistoryOutputSchema,
} from '../../contracts/time-aware/workspaces.js';
import {
  CreateGcJobInputSchema,
  CreateGcJobOutputSchema,
  ExecuteGcJobInputSchema,
  ReclaimGcJobInputSchema,
  ReclaimGcJobOutputSchema,
  ReplanGcJobInputSchema,
  ReplanGcJobOutputSchema,
  SubmitGcJobReclamationApprovalInputSchema,
  SubmitGcJobReclamationApprovalOutputSchema,
} from '../../contracts/time-aware/gc-jobs.js';
import {
  MoveRefInputSchema,
  MoveRefOutputSchema,
  RefHistoryOutputSchema,
} from '../../contracts/time-aware/refs.js';
import { ErrorResponseSchema } from '../../contracts/error.js';
import type { AppEnv } from '../server.js';
import { auditApiWrite } from './audit.js';

const listCommitsRoute = createRoute({
  method: 'get',
  path: '/v1/time-aware/commits',
  request: { query: TimeAwareTemporalQuerySchema },
  responses: {
    200: { content: { 'application/json': { schema: z.any() } }, description: 'List commits' },
    400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid commit query parameters' },
  },
});

const getCommitRoute = createRoute({
  method: 'get',
  path: '/v1/time-aware/commits/{commitId}',
  request: {
    params: z.object({ commitId: z.string() }),
    query: TimeAwareTemporalQuerySchema,
  },
  responses: {
    200: { content: { 'application/json': { schema: TimeAwareCommitDetailsSchema } }, description: 'Get commit details' },
    400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid commit id' },
    404: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Commit not found' },
  },
});

const listRefsRoute = createRoute({
  method: 'get',
  path: '/v1/time-aware/refs',
  request: { query: TimeAwareCommitFilterSchema },
  responses: {
    200: { content: { 'application/json': { schema: z.any() } }, description: 'List refs' },
    400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid ref query parameters' },
  },
});

const getRefRoute = createRoute({
  method: 'get',
  path: '/v1/time-aware/refs/{refName}',
  request: {
    params: z.object({ refName: z.string() }),
    query: TimeAwareTemporalQuerySchema,
  },
  responses: {
    200: { content: { 'application/json': { schema: TimeAwareRefDetailsSchema } }, description: 'Get ref details' },
    400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid ref name' },
    404: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Ref not found' },
  },
});

const getRefHistoryRoute = createRoute({
  method: 'get',
  path: '/v1/time-aware/refs/{refName}/history',
  request: {
    params: z.object({ refName: z.string() }),
    query: TimeAwareTemporalQuerySchema,
  },
  responses: {
    200: { content: { 'application/json': { schema: RefHistoryOutputSchema } }, description: 'Get ref pointer history' },
    400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid ref history query parameters' },
    404: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Ref not found' },
  },
});

const moveRefRoute = createRoute({
  method: 'post',
  path: '/v1/time-aware/refs/{refName}/move',
  request: {
    params: z.object({ refName: z.string() }),
    body: { content: { 'application/json': { schema: MoveRefInputSchema } } },
  },
  responses: {
    200: { content: { 'application/json': { schema: MoveRefOutputSchema } }, description: 'Ref moved (or idempotent replay)' },
    400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid ref move payload or temporal metadata' },
    404: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Ref or target commit not found' },
    409: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Ref move version conflict' },
    500: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Internal error' },
  },
});

const listTagsRoute = createRoute({
  method: 'get',
  path: '/v1/time-aware/tags',
  request: { query: TimeAwareCommitFilterSchema },
  responses: {
    200: { content: { 'application/json': { schema: z.any() } }, description: 'List tags' },
    400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid tag query parameters' },
  },
});

const getTagRoute = createRoute({
  method: 'get',
  path: '/v1/time-aware/tags/{tagName}',
  request: {
    params: z.object({ tagName: z.string() }),
    query: TimeAwareTemporalQuerySchema,
  },
  responses: {
    200: { content: { 'application/json': { schema: TimeAwareTagDetailsSchema } }, description: 'Get tag details' },
    400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid tag name' },
    404: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Tag not found' },
  },
});

const listWorkspacesRoute = createRoute({
  method: 'get',
  path: '/v1/time-aware/workspaces',
  request: { query: TimeAwareBaseCommitFilterSchema },
  responses: {
    200: { content: { 'application/json': { schema: ListWorkspacesOutputSchema } }, description: 'List workspaces' },
    400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid workspace query parameters' },
  },
});

const getWorkspaceRoute = createRoute({
  method: 'get',
  path: '/v1/time-aware/workspaces/{workspaceId}',
  request: {
    params: z.object({ workspaceId: z.string() }),
    query: TimeAwareTemporalQuerySchema,
  },
  responses: {
    200: { content: { 'application/json': { schema: TimeAwareWorkspaceDetailsSchema } }, description: 'Get workspace details' },
    400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid workspace id' },
    404: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Workspace not found' },
  },
});

const getWorkspaceHistoryRoute = createRoute({
  method: 'get',
  path: '/v1/time-aware/workspaces/{workspaceId}/history',
  request: {
    params: z.object({ workspaceId: z.string() }),
    query: TimeAwareTemporalQuerySchema,
  },
  responses: {
    200: { content: { 'application/json': { schema: WorkspaceHistoryOutputSchema } }, description: 'Get workspace lifecycle history' },
    400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid workspace history query parameters' },
    404: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Workspace not found' },
  },
});

const transitionWorkspaceRoute = createRoute({
  method: 'post',
  path: '/v1/time-aware/workspaces/{workspaceId}/transition',
  request: {
    params: z.object({ workspaceId: z.string() }),
    body: { content: { 'application/json': { schema: TransitionWorkspaceInputSchema } } },
  },
  responses: {
    200: { content: { 'application/json': { schema: TransitionWorkspaceOutputSchema } }, description: 'Workspace lifecycle transitioned (or idempotent replay)' },
    400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid workspace transition payload or temporal metadata' },
    404: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Workspace not found' },
    409: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Workspace lifecycle version or transition conflict' },
    500: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Internal error' },
  },
});

const listManifestsRoute = createRoute({
  method: 'get',
  path: '/v1/time-aware/manifests',
  responses: {
    200: { content: { 'application/json': { schema: z.any() } }, description: 'List artifact manifests' },
  },
});

const getManifestRoute = createRoute({
  method: 'get',
  path: '/v1/time-aware/manifests/{manifestId}',
  request: { params: z.object({ manifestId: z.string() }) },
  responses: {
    200: { content: { 'application/json': { schema: TimeAwareArtifactManifestDetailsSchema } }, description: 'Get artifact manifest details' },
    400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid manifest id' },
    404: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Artifact manifest not found' },
  },
});

const listRetentionRootsRoute = createRoute({
  method: 'get',
  path: '/v1/time-aware/retention-roots',
  responses: {
    200: { content: { 'application/json': { schema: z.any() } }, description: 'List retention roots' },
  },
});

const analyzeRetentionRootRoute = createRoute({
  method: 'get',
  path: '/v1/time-aware/retention-roots/{rootId}/analysis',
  request: {
    params: z.object({ rootId: z.string() }),
    query: TimeAwareTemporalQuerySchema,
  },
  responses: {
    200: { content: { 'application/json': { schema: TimeAwareRetentionRootAnalysisSchema } }, description: 'Analyze retention root' },
    400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid retention root id' },
    404: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Retention root not found' },
  },
});

const gcPlanRoute = createRoute({
  method: 'get',
  path: '/v1/time-aware/retention-roots/{rootId}/gc-plan',
  request: {
    params: z.object({ rootId: z.string() }),
    query: TimeAwareTemporalQuerySchema,
  },
  responses: {
    200: { content: { 'application/json': { schema: TimeAwareGcPlanPreviewSchema } }, description: 'Preview GC plan' },
    400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid GC plan query parameters' },
    404: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Retention root not found' },
  },
});

const listGcJobsRoute = createRoute({
  method: 'get',
  path: '/v1/time-aware/gc-jobs',
  responses: {
    200: { content: { 'application/json': { schema: z.any() } }, description: 'List GC jobs' },
  },
});

const getGcJobRoute = createRoute({
  method: 'get',
  path: '/v1/time-aware/gc-jobs/{jobId}',
  request: { params: z.object({ jobId: z.string() }) },
  responses: {
    200: { content: { 'application/json': { schema: TimeAwareGcJobDetailsSchema } }, description: 'Get GC job details' },
    400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid GC job id' },
    404: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'GC job not found' },
  },
});

const getGcJobExecutionsRoute = createRoute({
  method: 'get',
  path: '/v1/time-aware/gc-jobs/{jobId}/executions',
  request: { params: z.object({ jobId: z.string() }) },
  responses: {
    200: { content: { 'application/json': { schema: TimeAwareGcJobExecutionsSchema } }, description: 'Get GC job execution history' },
    400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid GC job id' },
    404: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'GC job not found' },
    409: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'GC job execution state is inconsistent' },
    500: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Internal error' },
  },
});

const getGcJobReclamationPreviewRoute = createRoute({
  method: 'get',
  path: '/v1/time-aware/gc-jobs/{jobId}/reclamation-preview',
  request: { params: z.object({ jobId: z.string() }) },
  responses: {
    200: { content: { 'application/json': { schema: TimeAwareGcJobReclamationPreviewSchema } }, description: 'Preview GC job physical reclamation' },
    400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid GC job id' },
    404: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'GC job not found' },
    409: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'GC job reclamation state is inconsistent' },
    500: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Internal error' },
  },
});

const getGcJobReclamationsRoute = createRoute({
  method: 'get',
  path: '/v1/time-aware/gc-jobs/{jobId}/reclamations',
  request: { params: z.object({ jobId: z.string() }) },
  responses: {
    200: { content: { 'application/json': { schema: TimeAwareGcJobReclamationsSchema } }, description: 'Get GC job reclamation history' },
    400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid GC job id' },
    404: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'GC job not found' },
    409: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'GC job reclamation state is inconsistent' },
    500: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Internal error' },
  },
});

const createGcJobRoute = createRoute({
  method: 'post',
  path: '/v1/time-aware/gc-jobs',
  request: { body: { content: { 'application/json': { schema: CreateGcJobInputSchema } } } },
  responses: {
    200: { content: { 'application/json': { schema: CreateGcJobOutputSchema } }, description: 'GC job already exists (idempotent)' },
    201: { content: { 'application/json': { schema: CreateGcJobOutputSchema } }, description: 'GC job created' },
    400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid GC job payload' },
    404: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Not found' },
    409: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Conflict' },
    500: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Internal error' },
  },
});

const executeGcJobRoute = createRoute({
  method: 'post',
  path: '/v1/time-aware/gc-jobs/{jobId}/execute',
  request: {
    params: z.object({ jobId: z.string() }),
    body: { content: { 'application/json': { schema: ExecuteGcJobInputSchema } } },
  },
  responses: {
    200: { content: { 'application/json': { schema: z.any() } }, description: 'GC job executed' },
    400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid GC job execute payload' },
    404: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Not found' },
    409: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Conflict' },
    500: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Internal error' },
  },
});

const replanGcJobRoute = createRoute({
  method: 'post',
  path: '/v1/time-aware/gc-jobs/{jobId}/replan',
  request: {
    params: z.object({ jobId: z.string() }),
    body: { content: { 'application/json': { schema: ReplanGcJobInputSchema } } },
  },
  responses: {
    200: { content: { 'application/json': { schema: ReplanGcJobOutputSchema } }, description: 'GC job replanned (or idempotent replay)' },
    400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid GC job replan payload' },
    404: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'GC job not found' },
    409: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'GC job replan version or state conflict' },
    500: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Internal error' },
  },
});

const getGcJobReclamationApprovalsRoute = createRoute({
  method: 'get',
  path: '/v1/time-aware/gc-jobs/{jobId}/reclamation-approvals',
  request: { params: z.object({ jobId: z.string() }) },
  responses: {
    200: { content: { 'application/json': { schema: TimeAwareGcJobReclamationApprovalsSchema } }, description: 'Get GC job reclamation approval history' },
    400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid GC job id' },
    404: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'GC job not found' },
    409: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'GC job reclamation approval state is inconsistent' },
    500: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Internal error' },
  },
});

const submitGcJobReclamationApprovalRoute = createRoute({
  method: 'post',
  path: '/v1/time-aware/gc-jobs/{jobId}/reclamation-approvals',
  request: {
    params: z.object({ jobId: z.string() }),
    body: { content: { 'application/json': { schema: SubmitGcJobReclamationApprovalInputSchema } } },
  },
  responses: {
    200: { content: { 'application/json': { schema: SubmitGcJobReclamationApprovalOutputSchema } }, description: 'GC reclamation approval decision recorded (or idempotent replay)' },
    400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid GC reclamation approval payload' },
    404: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'GC job not found' },
    409: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'GC reclamation approval blocked or conflicting' },
    500: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Internal error' },
  },
});

const reclaimGcJobRoute = createRoute({
  method: 'post',
  path: '/v1/time-aware/gc-jobs/{jobId}/reclaim',
  request: {
    params: z.object({ jobId: z.string() }),
    body: { content: { 'application/json': { schema: ReclaimGcJobInputSchema } } },
  },
  responses: {
    200: { content: { 'application/json': { schema: ReclaimGcJobOutputSchema } }, description: 'GC job reclaimed (or idempotent replay)' },
    400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid GC job reclaim payload' },
    404: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'GC job not found' },
    409: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'GC job reclamation blocked or conflicting' },
    500: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Internal error' },
  },
});

const createDraftWorkspaceRoute = createRoute({
  method: 'post',
  path: '/v1/time-aware/refs/{refName}/workspaces/{workspaceId}/draft',
  request: {
    params: z.object({ refName: z.string(), workspaceId: z.string() }),
    body: { content: { 'application/json': { schema: CreateDraftWorkspaceFromRefInputSchema } } },
  },
  responses: {
    200: { content: { 'application/json': { schema: CreateDraftWorkspaceFromRefOutputSchema } }, description: 'Workspace draft already exists (idempotent)' },
    201: { content: { 'application/json': { schema: CreateDraftWorkspaceFromRefOutputSchema } }, description: 'Workspace draft created' },
    400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid workspace draft payload' },
    404: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Not found' },
    409: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Conflict' },
    500: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Internal error' },
  },
});

export function registerTimeAwareRoutes(
  app: OpenAPIHono<AppEnv>,
  deps: {
    timeAware: TimeAwareRegistryUseCase;
    audit: AuditPublisher;
  },
) {
  app.openapi(listCommitsRoute, async (c) => {
    const parsed = TimeAwareTemporalQuerySchema.safeParse(c.req.query());
    if (!parsed.success) {
      return c.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid commit query parameters.' } }, 400);
    }

    return c.json(
      await deps.timeAware.listCommits(
        parsed.data.valid_at || parsed.data.transaction_as_of
          ? {
              ...(parsed.data.valid_at ? { valid_at: parsed.data.valid_at } : {}),
              ...(parsed.data.transaction_as_of ? { transaction_as_of: parsed.data.transaction_as_of } : {}),
            }
          : undefined,
      ),
      200,
    );
  });
  app.openapi(getCommitRoute, async (c) => {
    const commitId = c.req.param('commitId');
    const parsed = TimeAwareTemporalQuerySchema.safeParse(c.req.query());
    if (!commitId || !parsed.success) {
      return c.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid commit id.' } }, 400);
    }

    const got = await deps.timeAware.getCommitDetails({
      commit_urn: commitUrn(commitId),
      ...(parsed.data.valid_at ? { valid_at: parsed.data.valid_at } : {}),
      ...(parsed.data.transaction_as_of ? { transaction_as_of: parsed.data.transaction_as_of } : {}),
    });
    if (!got) {
      return c.json({ error: { code: 'COMMIT_NOT_FOUND', message: 'Commit not found.' } }, 404);
    }

    return c.json(got, 200);
  });

  app.openapi(listRefsRoute, async (c) => {
    const parsed = TimeAwareCommitFilterSchema.safeParse(c.req.query());
    if (!parsed.success) {
      return c.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid ref query parameters.' } }, 400);
    }

    return c.json(
      await deps.timeAware.listRefs(toCommitFilter(parsed.data)),
      200,
    );
  });
  app.openapi(getRefRoute, async (c) => {
    const refName = c.req.param('refName');
    const parsed = TimeAwareTemporalQuerySchema.safeParse(c.req.query());
    if (!refName || !parsed.success) {
      return c.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid ref query parameters.' } }, 400);
    }

    const got = await deps.timeAware.getRefDetails({
      ref_urn: refUrn(refName),
      ...(parsed.data.valid_at ? { valid_at: parsed.data.valid_at } : {}),
      ...(parsed.data.transaction_as_of
        ? { transaction_as_of: parsed.data.transaction_as_of }
        : {}),
    });
    if (!got) {
      return c.json({ error: { code: 'REF_NOT_FOUND', message: 'Ref not found.' } }, 404);
    }

    return c.json(got, 200);
  });

  app.openapi(getRefHistoryRoute, async (c) => {
    const refName = c.req.param('refName');
    const parsed = TimeAwareTemporalQuerySchema.safeParse(c.req.query());
    if (!refName || !parsed.success) {
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message: 'Invalid ref history query parameters.' } },
        400,
      );
    }
    const got = await deps.timeAware.getRefHistory({
      ref_urn: refUrn(refName),
      ...(parsed.data.valid_at ? { valid_at: parsed.data.valid_at } : {}),
      ...(parsed.data.transaction_as_of
        ? { transaction_as_of: parsed.data.transaction_as_of }
        : {}),
    });
    if (!got) {
      return c.json({ error: { code: 'REF_NOT_FOUND', message: 'Ref not found.' } }, 404);
    }
    return c.json(got, 200);
  });

  app.openapi(moveRefRoute, async (c) => {
    const raw = await parseJsonBody(c);
    const parsed = MoveRefInputSchema.safeParse(raw);
    const principal = c.get('principal');
    const refName = c.req.param('refName');
    if (!parsed.success || !refName) {
      if (principal) {
        await auditApiWrite({
          audit: deps.audit,
          request_id: c.get('requestId'),
          client_name: c.req.header('X-Agent-Client') ?? 'unknown',
          principal,
          path: c.req.path,
          method: 'POST',
          raw_input: raw,
          policy_effect: 'deny',
          policy_reason: 'validation_error',
          error_code: 'VALIDATION_ERROR',
        });
      }
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message: 'Invalid ref move payload.' } },
        400,
      );
    }
    try {
      const moved = await deps.timeAware.moveRef({
        ref_name: refName,
        ...parsed.data,
      });
      if (principal) {
        await auditApiWrite({
          audit: deps.audit,
          request_id: c.get('requestId'),
          client_name: c.req.header('X-Agent-Client') ?? 'unknown',
          principal,
          path: c.req.path,
          method: 'POST',
          raw_input: parsed.data,
          policy_effect: 'allow',
          policy_reason: moved.moved ? 'moved' : 'idempotent',
        });
      }
      return c.json(
        {
          ref: moved.value,
          pointer_version: moved.pointer_version,
          moved: moved.moved,
          history_entry: moved.history_entry,
        },
        200,
      );
    } catch (err) {
      const apiError = toTimeAwareApiError(err);
      if (principal) {
        await auditApiWrite({
          audit: deps.audit,
          request_id: c.get('requestId'),
          client_name: c.req.header('X-Agent-Client') ?? 'unknown',
          principal,
          path: c.req.path,
          method: 'POST',
          raw_input: parsed.data,
          policy_effect: 'deny',
          policy_reason: apiError.code,
          error_code: apiError.code,
        });
      }
      return c.json(
        { error: { code: apiError.code, message: apiError.message } },
        apiError.httpStatus as 400 | 404 | 409 | 500,
      );
    }
  });

  app.openapi(listTagsRoute, async (c) => {
    const parsed = TimeAwareCommitFilterSchema.safeParse(c.req.query());
    if (!parsed.success) {
      return c.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid tag query parameters.' } }, 400);
    }

    return c.json(
      await deps.timeAware.listTags(toCommitFilter(parsed.data)),
      200,
    );
  });
  app.openapi(getTagRoute, async (c) => {
    const tagName = c.req.param('tagName');
    const parsed = TimeAwareTemporalQuerySchema.safeParse(c.req.query());
    if (!tagName || !parsed.success) {
      return c.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid tag query parameters.' } }, 400);
    }

    const got = await deps.timeAware.getTagDetails({
      tag_urn: tagUrn(tagName),
      ...(parsed.data.valid_at ? { valid_at: parsed.data.valid_at } : {}),
      ...(parsed.data.transaction_as_of
        ? { transaction_as_of: parsed.data.transaction_as_of }
        : {}),
    });
    if (!got) {
      return c.json({ error: { code: 'TAG_NOT_FOUND', message: 'Tag not found.' } }, 404);
    }

    return c.json(got, 200);
  });

  app.openapi(listWorkspacesRoute, async (c) => {
    const parsed = TimeAwareBaseCommitFilterSchema.safeParse(c.req.query());
    if (!parsed.success) {
      return c.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid workspace query parameters.' } }, 400);
    }

    return c.json(
      await deps.timeAware.listWorkspaces(toBaseCommitFilter(parsed.data)),
      200,
    );
  });
  app.openapi(getWorkspaceRoute, async (c) => {
    const workspaceId = c.req.param('workspaceId');
    const parsed = TimeAwareTemporalQuerySchema.safeParse(c.req.query());
    if (!workspaceId || !parsed.success) {
      return c.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid workspace query parameters.' } }, 400);
    }

    const got = await deps.timeAware.getWorkspaceDetails({
      workspace_urn: workspaceUrn(workspaceId),
      ...(parsed.data.valid_at ? { valid_at: parsed.data.valid_at } : {}),
      ...(parsed.data.transaction_as_of
        ? { transaction_as_of: parsed.data.transaction_as_of }
        : {}),
    });
    if (!got) {
      return c.json({ error: { code: 'WORKSPACE_NOT_FOUND', message: 'Workspace not found.' } }, 404);
    }

    return c.json(got, 200);
  });
  app.openapi(getWorkspaceHistoryRoute, async (c) => {
    const workspaceId = c.req.param('workspaceId');
    const parsed = TimeAwareTemporalQuerySchema.safeParse(c.req.query());
    if (!workspaceId || !parsed.success) {
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message: 'Invalid workspace history query parameters.' } },
        400,
      );
    }

    const got = await deps.timeAware.getWorkspaceHistory({
      workspace_urn: workspaceUrn(workspaceId),
      ...(parsed.data.valid_at ? { valid_at: parsed.data.valid_at } : {}),
      ...(parsed.data.transaction_as_of
        ? { transaction_as_of: parsed.data.transaction_as_of }
        : {}),
    });
    if (!got) {
      return c.json({ error: { code: 'WORKSPACE_NOT_FOUND', message: 'Workspace not found.' } }, 404);
    }
    return c.json(got, 200);
  });
  app.openapi(transitionWorkspaceRoute, async (c) => {
    const raw = await parseJsonBody(c);
    const parsed = TransitionWorkspaceInputSchema.safeParse(raw);
    const principal = c.get('principal');
    const workspaceId = c.req.param('workspaceId');
    if (!parsed.success || !workspaceId) {
      if (principal) {
        await auditApiWrite({
          audit: deps.audit,
          request_id: c.get('requestId'),
          client_name: c.req.header('X-Agent-Client') ?? 'unknown',
          principal,
          path: c.req.path,
          method: 'POST',
          raw_input: raw,
          policy_effect: 'deny',
          policy_reason: 'validation_error',
          error_code: 'VALIDATION_ERROR',
        });
      }
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message: 'Invalid workspace transition payload.' } },
        400,
      );
    }
    try {
      const transitioned = await deps.timeAware.transitionWorkspace({
        workspace_id: workspaceId,
        ...parsed.data,
      });
      if (principal) {
        await auditApiWrite({
          audit: deps.audit,
          request_id: c.get('requestId'),
          client_name: c.req.header('X-Agent-Client') ?? 'unknown',
          principal,
          path: c.req.path,
          method: 'POST',
          raw_input: parsed.data,
          policy_effect: 'allow',
          policy_reason: transitioned.changed ? 'transitioned' : 'idempotent',
        });
      }
      return c.json(
        {
          workspace: transitioned.value,
          pointer_version: transitioned.pointer_version,
          changed: transitioned.changed,
          history_entry: transitioned.history_entry,
        },
        200,
      );
    } catch (err) {
      const apiError = toTimeAwareApiError(err);
      if (principal) {
        await auditApiWrite({
          audit: deps.audit,
          request_id: c.get('requestId'),
          client_name: c.req.header('X-Agent-Client') ?? 'unknown',
          principal,
          path: c.req.path,
          method: 'POST',
          raw_input: parsed.data,
          policy_effect: 'deny',
          policy_reason: apiError.code,
          error_code: apiError.code,
        });
      }
      return c.json(
        { error: { code: apiError.code, message: apiError.message } },
        apiError.httpStatus as 400 | 404 | 409 | 500,
      );
    }
  });

  app.openapi(listManifestsRoute, async (c) => c.json(await deps.timeAware.listArtifactManifests(), 200));
  app.openapi(getManifestRoute, async (c) => {
    const manifestId = c.req.param('manifestId');
    if (!manifestId) {
      return c.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid manifest id.' } }, 400);
    }
    const got = await deps.timeAware.getArtifactManifestDetails({
      manifest_urn: artifactManifestUrn(manifestId),
    });
    if (!got) {
      return c.json(
        { error: { code: 'ARTIFACT_MANIFEST_NOT_FOUND', message: 'Artifact manifest not found.' } },
        404,
      );
    }
    return c.json(got, 200);
  });
  app.openapi(listRetentionRootsRoute, async (c) => c.json(await deps.timeAware.listRetentionRoots(), 200));
  app.openapi(analyzeRetentionRootRoute, async (c) => {
    const rootId = c.req.param('rootId');
    const parsed = TimeAwareTemporalQuerySchema.safeParse(c.req.query());
    if (!rootId || !parsed.success) {
      return c.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid retention root id.' } }, 400);
    }

    const got = await deps.timeAware.analyzeRetentionRoot({
      retention_root_urn: retentionRootUrn(rootId),
      ...(parsed.data.valid_at ? { valid_at: parsed.data.valid_at } : {}),
      ...(parsed.data.transaction_as_of ? { transaction_as_of: parsed.data.transaction_as_of } : {}),
    });
    if (!got) {
      return c.json({ error: { code: 'RETENTION_ROOT_NOT_FOUND', message: 'Retention root not found.' } }, 404);
    }

    return c.json(got, 200);
  });
  app.openapi(gcPlanRoute, async (c) => {
    const rootId = c.req.param('rootId');
    const parsed = TimeAwareTemporalQuerySchema.safeParse(c.req.query());
    if (!rootId || !parsed.success) {
      return c.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid GC plan query parameters.' } }, 400);
    }

    const got = await deps.timeAware.previewGcPlan({
      retention_root_urn: retentionRootUrn(rootId),
      ...(parsed.data.valid_at ? { valid_at: parsed.data.valid_at } : {}),
      ...(parsed.data.transaction_as_of ? { transaction_as_of: parsed.data.transaction_as_of } : {}),
    });
    if (!got) {
      return c.json({ error: { code: 'RETENTION_ROOT_NOT_FOUND', message: 'Retention root not found.' } }, 404);
    }

    return c.json(got, 200);
  });
  app.openapi(listGcJobsRoute, async (c) => c.json(await deps.timeAware.listGcJobs(), 200));
  app.openapi(getGcJobRoute, async (c) => {
    const jobId = c.req.param('jobId');
    if (!jobId) {
      return c.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid GC job id.' } }, 400);
    }
    const got = await deps.timeAware.getGcJobDetails({ gc_job_urn: gcJobUrn(jobId) });
    if (!got) {
      return c.json({ error: { code: 'GC_JOB_NOT_FOUND', message: 'GC job not found.' } }, 404);
    }
    return c.json(got, 200);
  });

  app.openapi(getGcJobExecutionsRoute, async (c) => {
    const jobId = c.req.param('jobId');
    if (!jobId) {
      return c.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid GC job id.' } }, 400);
    }
    try {
      const got = await deps.timeAware.getGcJobExecutions({ gc_job_urn: gcJobUrn(jobId) });
      if (!got) {
        return c.json({ error: { code: 'GC_JOB_NOT_FOUND', message: 'GC job not found.' } }, 404);
      }
      return c.json(got, 200);
    } catch (err) {
      const apiError = toTimeAwareApiError(err);
      return c.json(
        { error: { code: apiError.code, message: apiError.message } },
        apiError.httpStatus as 409 | 500,
      );
    }
  });

  app.openapi(getGcJobReclamationPreviewRoute, async (c) => {
    const jobId = c.req.param('jobId');
    if (!jobId) {
      return c.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid GC job id.' } }, 400);
    }
    try {
      const got = await deps.timeAware.getGcJobReclamationPreview({ gc_job_urn: gcJobUrn(jobId) });
      if (!got) {
        return c.json({ error: { code: 'GC_JOB_NOT_FOUND', message: 'GC job not found.' } }, 404);
      }
      return c.json(got, 200);
    } catch (err) {
      const apiError = toTimeAwareApiError(err);
      return c.json(
        { error: { code: apiError.code, message: apiError.message } },
        apiError.httpStatus as 400 | 404 | 409 | 500,
      );
    }
  });

  app.openapi(getGcJobReclamationsRoute, async (c) => {
    const jobId = c.req.param('jobId');
    if (!jobId) {
      return c.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid GC job id.' } }, 400);
    }
    try {
      const got = await deps.timeAware.getGcJobReclamations({ gc_job_urn: gcJobUrn(jobId) });
      if (!got) {
        return c.json({ error: { code: 'GC_JOB_NOT_FOUND', message: 'GC job not found.' } }, 404);
      }
      return c.json(got, 200);
    } catch (err) {
      const apiError = toTimeAwareApiError(err);
      return c.json(
        { error: { code: apiError.code, message: apiError.message } },
        apiError.httpStatus as 400 | 404 | 409 | 500,
      );
    }
  });

  app.openapi(createGcJobRoute, async (c) => {
    const raw = await parseJsonBody(c);
    const parsed = CreateGcJobInputSchema.safeParse(raw);
    const principal = c.get('principal');

    if (!parsed.success) {
      if (principal) {
        await auditApiWrite({
          audit: deps.audit,
          request_id: c.get('requestId'),
          client_name: c.req.header('X-Agent-Client') ?? 'unknown',
          principal,
          path: c.req.path,
          method: 'POST',
          raw_input: raw,
          policy_effect: 'deny',
          policy_reason: 'validation_error',
          error_code: 'VALIDATION_ERROR',
        });
      }
      return c.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid GC job payload.' } }, 400);
    }

    try {
      const created = await deps.timeAware.createGcJob({
        job_id: parsed.data.job_id,
        author: parsed.data.author,
        retention_root_urns: parsed.data.retention_root_ids.map((rootId) => retentionRootUrn(rootId)),
        ...(typeof parsed.data.grace_period_days === 'number' ? { grace_period_days: parsed.data.grace_period_days } : {}),
        ...(typeof parsed.data.reclamation_approval_required === 'boolean'
          ? { reclamation_approval_required: parsed.data.reclamation_approval_required }
          : {}),
        ...(typeof parsed.data.reclamation_approval_quorum === 'number'
          ? { reclamation_approval_quorum: parsed.data.reclamation_approval_quorum }
          : {}),
        ...(typeof parsed.data.reclamation_approval_policy_id === 'string'
          ? { reclamation_approval_policy_id: parsed.data.reclamation_approval_policy_id }
          : {}),
      });

      if (principal) {
        await auditApiWrite({
          audit: deps.audit,
          request_id: c.get('requestId'),
          client_name: c.req.header('X-Agent-Client') ?? 'unknown',
          principal,
          path: c.req.path,
          method: 'POST',
          raw_input: parsed.data,
          policy_effect: 'allow',
          policy_reason: created.created ? 'created' : 'idempotent',
        });
      }

      return c.json({ gc_job: created.value, created: created.created }, created.created ? 201 : 200);
    } catch (err) {
      const apiError = toTimeAwareApiError(err);
      if (principal) {
        await auditApiWrite({
          audit: deps.audit,
          request_id: c.get('requestId'),
          client_name: c.req.header('X-Agent-Client') ?? 'unknown',
          principal,
          path: c.req.path,
          method: 'POST',
          raw_input: parsed.data,
          policy_effect: 'deny',
          policy_reason: apiError.code,
          error_code: apiError.code,
        });
      }
      return c.json({ error: { code: apiError.code, message: apiError.message } }, apiError.httpStatus as 400 | 404 | 409 | 500);
    }
  });

  app.openapi(executeGcJobRoute, async (c) => {
    const raw = await parseJsonBody(c);
    const parsed = ExecuteGcJobInputSchema.safeParse(raw);
    const principal = c.get('principal');
    const jobId = c.req.param('jobId');

    if (!parsed.success || !jobId) {
      if (principal) {
        await auditApiWrite({
          audit: deps.audit,
          request_id: c.get('requestId'),
          client_name: c.req.header('X-Agent-Client') ?? 'unknown',
          principal,
          path: c.req.path,
          method: 'POST',
          raw_input: raw,
          policy_effect: 'deny',
          policy_reason: 'validation_error',
          error_code: 'VALIDATION_ERROR',
        });
      }
      return c.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid GC job execute payload.' } }, 400);
    }

    try {
      const job = await deps.timeAware.executeGcJob({ job_id: jobId, author: parsed.data.author });

      if (principal) {
        await auditApiWrite({
          audit: deps.audit,
          request_id: c.get('requestId'),
          client_name: c.req.header('X-Agent-Client') ?? 'unknown',
          principal,
          path: c.req.path,
          method: 'POST',
          raw_input: parsed.data,
          policy_effect: 'allow',
          policy_reason: 'operation_completed',
        });
      }

      return c.json({ gc_job: job }, 200);
    } catch (err) {
      const apiError = toTimeAwareApiError(err);
      if (principal) {
        await auditApiWrite({
          audit: deps.audit,
          request_id: c.get('requestId'),
          client_name: c.req.header('X-Agent-Client') ?? 'unknown',
          principal,
          path: c.req.path,
          method: 'POST',
          raw_input: parsed.data,
          policy_effect: 'deny',
          policy_reason: apiError.code,
          error_code: apiError.code,
        });
      }
      return c.json({ error: { code: apiError.code, message: apiError.message } }, apiError.httpStatus as 400 | 404 | 409 | 500);
    }
  });

  app.openapi(replanGcJobRoute, async (c) => {
    const raw = await parseJsonBody(c);
    const parsed = ReplanGcJobInputSchema.safeParse(raw);
    const principal = c.get('principal');
    const jobId = c.req.param('jobId');
    if (!parsed.success || !jobId) {
      if (principal) {
        await auditApiWrite({
          audit: deps.audit,
          request_id: c.get('requestId'),
          client_name: c.req.header('X-Agent-Client') ?? 'unknown',
          principal,
          path: c.req.path,
          method: 'POST',
          raw_input: raw,
          policy_effect: 'deny',
          policy_reason: 'validation_error',
          error_code: 'VALIDATION_ERROR',
        });
      }
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message: 'Invalid GC job replan payload.' } },
        400,
      );
    }
    try {
      const replanned = await deps.timeAware.replanGcJob({
        job_id: jobId,
        author: parsed.data.author,
        expected_version: parsed.data.expected_version,
      });
      if (principal) {
        await auditApiWrite({
          audit: deps.audit,
          request_id: c.get('requestId'),
          client_name: c.req.header('X-Agent-Client') ?? 'unknown',
          principal,
          path: c.req.path,
          method: 'POST',
          raw_input: parsed.data,
          policy_effect: 'allow',
          policy_reason: replanned.changed ? 'replanned' : 'idempotent',
        });
      }
      return c.json(
        {
          gc_job: replanned.value,
          execution_version: replanned.execution_version,
          changed: replanned.changed,
          execution_entry: replanned.execution_entry,
        },
        200,
      );
    } catch (err) {
      const apiError = toTimeAwareApiError(err);
      if (principal) {
        await auditApiWrite({
          audit: deps.audit,
          request_id: c.get('requestId'),
          client_name: c.req.header('X-Agent-Client') ?? 'unknown',
          principal,
          path: c.req.path,
          method: 'POST',
          raw_input: parsed.data,
          policy_effect: 'deny',
          policy_reason: apiError.code,
          error_code: apiError.code,
        });
      }
      return c.json(
        { error: { code: apiError.code, message: apiError.message } },
        apiError.httpStatus as 400 | 404 | 409 | 500,
      );
    }
  });

  app.openapi(getGcJobReclamationApprovalsRoute, async (c) => {
    const jobId = c.req.param('jobId');
    if (!jobId) {
      return c.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid GC job id.' } }, 400);
    }
    try {
      const got = await deps.timeAware.getGcJobReclamationApprovals({
        gc_job_urn: gcJobUrn(jobId),
      });
      if (!got) {
        return c.json({ error: { code: 'GC_JOB_NOT_FOUND', message: 'GC job not found.' } }, 404);
      }
      return c.json(got, 200);
    } catch (err) {
      const apiError = toTimeAwareApiError(err);
      return c.json(
        { error: { code: apiError.code, message: apiError.message } },
        apiError.httpStatus as 400 | 404 | 409 | 500,
      );
    }
  });

  app.openapi(submitGcJobReclamationApprovalRoute, async (c) => {
    const raw = await parseJsonBody(c);
    const parsed = SubmitGcJobReclamationApprovalInputSchema.safeParse(raw);
    const principal = c.get('principal');
    const jobId = c.req.param('jobId');
    if (!parsed.success || !jobId) {
      if (principal) {
        await auditApiWrite({
          audit: deps.audit,
          request_id: c.get('requestId'),
          client_name: c.req.header('X-Agent-Client') ?? 'unknown',
          principal,
          path: c.req.path,
          method: 'POST',
          raw_input: raw,
          policy_effect: 'deny',
          policy_reason: 'validation_error',
          error_code: 'VALIDATION_ERROR',
        });
      }
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message: 'Invalid GC reclamation approval payload.' } },
        400,
      );
    }
    try {
      const decided = await deps.timeAware.submitGcJobReclamationApproval({
        job_id: jobId,
        author: parsed.data.author,
        decision: parsed.data.decision,
        expected_execution_version: parsed.data.expected_execution_version,
        expected_plan_digest: parsed.data.expected_plan_digest,
        ...(parsed.data.note !== undefined ? { note: parsed.data.note } : {}),
      });
      if (principal) {
        await auditApiWrite({
          audit: deps.audit,
          request_id: c.get('requestId'),
          client_name: c.req.header('X-Agent-Client') ?? 'unknown',
          principal,
          path: c.req.path,
          method: 'POST',
          raw_input: parsed.data,
          policy_effect: 'allow',
          policy_reason: decided.changed ? 'recorded' : 'idempotent',
        });
      }
      return c.json(
        {
          gc_job: decided.value,
          approval_version: decided.approval_version,
          changed: decided.changed,
          approval_entry: decided.approval_entry,
        },
        200,
      );
    } catch (err) {
      const apiError = toTimeAwareApiError(err);
      if (principal) {
        await auditApiWrite({
          audit: deps.audit,
          request_id: c.get('requestId'),
          client_name: c.req.header('X-Agent-Client') ?? 'unknown',
          principal,
          path: c.req.path,
          method: 'POST',
          raw_input: parsed.data,
          policy_effect: 'deny',
          policy_reason: apiError.code,
          error_code: apiError.code,
        });
      }
      return c.json(
        { error: { code: apiError.code, message: apiError.message } },
        apiError.httpStatus as 400 | 404 | 409 | 500,
      );
    }
  });

  app.openapi(reclaimGcJobRoute, async (c) => {
    const raw = await parseJsonBody(c);
    const parsed = ReclaimGcJobInputSchema.safeParse(raw);
    const principal = c.get('principal');
    const jobId = c.req.param('jobId');
    if (!parsed.success || !jobId) {
      if (principal) {
        await auditApiWrite({
          audit: deps.audit,
          request_id: c.get('requestId'),
          client_name: c.req.header('X-Agent-Client') ?? 'unknown',
          principal,
          path: c.req.path,
          method: 'POST',
          raw_input: raw,
          policy_effect: 'deny',
          policy_reason: 'validation_error',
          error_code: 'VALIDATION_ERROR',
        });
      }
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message: 'Invalid GC job reclaim payload.' } },
        400,
      );
    }
    try {
      const reclaimed = await deps.timeAware.reclaimGcJob({
        job_id: jobId,
        author: parsed.data.author,
        expected_execution_version: parsed.data.expected_execution_version,
        expected_plan_digest: parsed.data.expected_plan_digest,
        confirm_job_id: parsed.data.confirm_job_id,
      });
      if (principal) {
        await auditApiWrite({
          audit: deps.audit,
          request_id: c.get('requestId'),
          client_name: c.req.header('X-Agent-Client') ?? 'unknown',
          principal,
          path: c.req.path,
          method: 'POST',
          raw_input: parsed.data,
          policy_effect: 'allow',
          policy_reason: reclaimed.changed ? 'reclaimed' : 'idempotent',
        });
      }
      return c.json(
        {
          gc_job: reclaimed.value,
          reclamation_version: reclaimed.reclamation_version,
          changed: reclaimed.changed,
          reclamation_entry: reclaimed.reclamation_entry,
        },
        200,
      );
    } catch (err) {
      const apiError = toTimeAwareApiError(err);
      if (principal) {
        await auditApiWrite({
          audit: deps.audit,
          request_id: c.get('requestId'),
          client_name: c.req.header('X-Agent-Client') ?? 'unknown',
          principal,
          path: c.req.path,
          method: 'POST',
          raw_input: parsed.data,
          policy_effect: 'deny',
          policy_reason: apiError.code,
          error_code: apiError.code,
        });
      }
      return c.json(
        { error: { code: apiError.code, message: apiError.message } },
        apiError.httpStatus as 400 | 404 | 409 | 500,
      );
    }
  });

  app.openapi(createDraftWorkspaceRoute, async (c) => {
    const raw = await parseJsonBody(c);
    const parsed = CreateDraftWorkspaceFromRefInputSchema.safeParse(raw);
    const principal = c.get('principal');
    const pathParts = c.req.path.split('/');
    const refName = c.req.param('refName') ?? pathParts[4];
    const workspaceId = c.req.param('workspaceId') ?? pathParts[6];

    if (!parsed.success || !refName || !workspaceId) {
      if (principal) {
        await auditApiWrite({
          audit: deps.audit,
          request_id: c.get('requestId'),
          client_name: c.req.header('X-Agent-Client') ?? 'unknown',
          principal,
          path: c.req.path,
          method: 'POST',
          raw_input: raw,
          policy_effect: 'deny',
          policy_reason: 'validation_error',
          error_code: 'VALIDATION_ERROR',
        });
      }
      return c.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid workspace draft payload.' } }, 400);
    }

    try {
      const created = await deps.timeAware.createDraftWorkspaceFromRef({
        ref_name: refName,
        workspace_id: workspaceId,
        ...parsed.data,
      });

      if (principal) {
        await auditApiWrite({
          audit: deps.audit,
          request_id: c.get('requestId'),
          client_name: c.req.header('X-Agent-Client') ?? 'unknown',
          principal,
          path: c.req.path,
          method: 'POST',
          raw_input: parsed.data,
          policy_effect: 'allow',
          policy_reason: created.created ? 'created' : 'idempotent',
        });
      }

      return c.json({ workspace: created.value, created: created.created }, created.created ? 201 : 200);
    } catch (err) {
      const apiError = toTimeAwareApiError(err);
      if (principal) {
        await auditApiWrite({
          audit: deps.audit,
          request_id: c.get('requestId'),
          client_name: c.req.header('X-Agent-Client') ?? 'unknown',
          principal,
          path: c.req.path,
          method: 'POST',
          raw_input: parsed.data,
          policy_effect: 'deny',
          policy_reason: apiError.code,
          error_code: apiError.code,
        });
      }
      return c.json({ error: { code: apiError.code, message: apiError.message } }, apiError.httpStatus as 400 | 404 | 409 | 500);
    }
  });
}

async function parseJsonBody(c: Context<AppEnv>) {
  try {
    return await c.req.json();
  } catch {
    const text = await c.req.text().catch(() => '');
    if (!text) return undefined;
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return undefined;
    }
  }
}

function toTimeAwareApiError(err: unknown): ApiError {
  if (err instanceof TimeAwareRegistryError) {
    switch (err.code) {
      case 'REF_NOT_FOUND':
        return new ApiError(err.code, 404, err.message);
      case 'REF_TARGET_NOT_FOUND':
        return new ApiError(err.code, 409, err.message);
      case 'TIME_AWARE_TEMPORAL_INVALID':
        return new ApiError(err.code, 400, err.message);
      case 'GC_RECLAMATION_CONFIRMATION_REQUIRED':
        return new ApiError(err.code, 400, err.message);
      case 'GC_RECLAMATION_BLOCKED':
        return new ApiError(err.code, 409, err.message);
      case 'GC_RECLAMATION_APPROVAL_REQUIRED':
        return new ApiError(err.code, 409, err.message);
      default:
        if (err.code.endsWith('_NOT_FOUND')) {
          return new ApiError(err.code, 404, err.message);
        }
        if (err.code.endsWith('_CONFLICT')) {
          return new ApiError(err.code, 409, err.message);
        }
        if (err.code.endsWith('_FAILED')) {
          return new ApiError(err.code, 500, err.message);
        }
        return new ApiError(err.code, 500, err.message);
    }
  }

  if (err instanceof ApiError) return err;
  return new ApiError('INTERNAL_ERROR', 500, 'Internal error.');
}

function toCommitFilter(input: {
  commit_urn?: string | undefined;
  valid_at?: string | undefined;
  transaction_as_of?: string | undefined;
}): { commit_urn?: string; valid_at?: string; transaction_as_of?: string } | undefined {
  if (!input.commit_urn && !input.valid_at && !input.transaction_as_of) {
    return undefined;
  }

  const out: { commit_urn?: string; valid_at?: string; transaction_as_of?: string } = {};
  if (input.commit_urn) out.commit_urn = input.commit_urn;
  if (input.valid_at) out.valid_at = input.valid_at;
  if (input.transaction_as_of) out.transaction_as_of = input.transaction_as_of;
  return out;
}

function toBaseCommitFilter(input: {
  base_commit_urn?: string | undefined;
  valid_at?: string | undefined;
  transaction_as_of?: string | undefined;
}): { base_commit_urn?: string; valid_at?: string; transaction_as_of?: string } | undefined {
  if (!input.base_commit_urn && !input.valid_at && !input.transaction_as_of) {
    return undefined;
  }

  const out: { base_commit_urn?: string; valid_at?: string; transaction_as_of?: string } = {};
  if (input.base_commit_urn) out.base_commit_urn = input.base_commit_urn;
  if (input.valid_at) out.valid_at = input.valid_at;
  if (input.transaction_as_of) out.transaction_as_of = input.transaction_as_of;
  return out;
}
