import type { Context, MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { OpenAPIHono } from '@hono/zod-openapi';
import { createRoute } from '@hono/zod-openapi';

import { RegistryCoreError } from '../../../../registry/application/errors/registry-core-error.js';
import {
  TUF_CLIENT_STATE_MAX_BYTES,
  type TufClientStateService,
} from '../../../../registry/application/services/tuf-client-state-service.js';
import type { AuditPublisher } from '../../application/ports/audit-publisher.js';
import type { Principal } from '../../domain/principal/principal.js';
import { ErrorResponseSchema } from '../../contracts/error.js';
import {
  DeleteTufClientStateOutputSchema,
  DeleteTufClientStateQuerySchema,
  PutTufClientStateInputSchema,
  PutTufClientStateOutputSchema,
  TufClientStateRecordSchema,
  TufClientStateRepositoryParamsSchema,
} from '../../contracts/tuf-client-state.js';
import type { AppEnv } from '../server.js';
import { auditApiWrite } from './audit.js';

// The canonical state limit is 1 MiB. The raw request body gets bounded
// headroom before JSON parsing so oversized bodies are rejected without
// buffering/parsing them in full; whitespace/escaping overhead in the request
// can exceed the canonical size.
const TUF_CLIENT_STATE_REQUEST_BODY_MAX_BYTES = TUF_CLIENT_STATE_MAX_BYTES * 2;

/**
 * Read the raw PUT body with a hard byte cap before Hono's JSON validator runs,
 * then expose the bounded bytes through the request cache. Oversized bodies
 * throw HTTPException(413), normalized/audited by server.onError as
 * TUF_CLIENT_STATE_TOO_LARGE.
 */
const captureTufClientStateBody: MiddlewareHandler<AppEnv> = async (c, next) => {
  const reader = c.req.raw.body?.getReader();
  if (!reader) {
    cacheRequestBody(c, new ArrayBuffer(0));
    await next();
    return;
  }
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > TUF_CLIENT_STATE_REQUEST_BODY_MAX_BYTES) {
        await reader.cancel();
        throw new HTTPException(413, { message: 'TUF client state request body exceeds the byte limit.' });
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  cacheRequestBody(c, bytes.buffer);
  await next();
};

function cacheRequestBody(c: Context<AppEnv>, body: ArrayBuffer): void {
  const cache = c.req.bodyCache as unknown as { arrayBuffer?: Promise<ArrayBuffer> };
  cache.arrayBuffer = Promise.resolve(body);
}

const authErrors = {
  400: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Invalid TUF client state request or payload' },
  401: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Authentication required' },
  403: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'tuf:write scope required' },
  404: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'TUF client state or repository not found' },
  409: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'TUF client state revision conflict' },
  413: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'TUF client state exceeds the byte limit' },
  500: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'Internal error' },
  503: { content: { 'application/json': { schema: ErrorResponseSchema } }, description: 'TUF is disabled or repository not bootstrapped' },
};

const getTufClientStateRoute = createRoute({
  method: 'get',
  path: '/v1/tuf-client-state/{repositoryId}',
  request: { params: TufClientStateRepositoryParamsSchema },
  responses: {
    200: {
      content: { 'application/json': { schema: TufClientStateRecordSchema } },
      description: 'Current authenticated TUF client state custody record for this principal',
    },
    ...authErrors,
  },
});

const putTufClientStateRoute = createRoute({
  middleware: captureTufClientStateBody,
  method: 'put',
  path: '/v1/tuf-client-state/{repositoryId}',
  request: {
    params: TufClientStateRepositoryParamsSchema,
    body: { content: { 'application/json': { schema: PutTufClientStateInputSchema } }, required: true },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: PutTufClientStateOutputSchema } },
      description: 'TUF client state replaced at the expected revision',
    },
    201: {
      content: { 'application/json': { schema: PutTufClientStateOutputSchema } },
      description: 'TUF client state created',
    },
    ...authErrors,
  },
});

const deleteTufClientStateRoute = createRoute({
  method: 'delete',
  path: '/v1/tuf-client-state/{repositoryId}',
  request: {
    params: TufClientStateRepositoryParamsSchema,
    query: DeleteTufClientStateQuerySchema,
  },
  responses: {
    200: {
      content: { 'application/json': { schema: DeleteTufClientStateOutputSchema } },
      description: 'TUF client state cleared (CAS snapshots remain immutable)',
    },
    ...authErrors,
  },
});

export function registerTufClientStateRoutes(
  app: OpenAPIHono<AppEnv>,
  deps: { tufClientState: TufClientStateService; audit: AuditPublisher },
) {
  app.openapi(getTufClientStateRoute, async (c) => {
    c.header('Cache-Control', 'no-store');
    const principal = c.get('principal');
    if (!principal) return unauthenticated(c);
    const { repositoryId } = c.req.valid('param');
    try {
      const record = await deps.tufClientState.get({
        repository_id: repositoryId,
        owner: ownerFor(principal),
      });
      if (!record) {
        return c.json(
          { error: { code: 'TUF_CLIENT_STATE_NOT_FOUND', message: 'TUF client state not found.' } },
          404,
        );
      }
      return c.json(record, 200);
    } catch (err) {
      const mapped = mapClientStateError(err);
      return c.json(
        { error: { code: mapped.code, message: mapped.message } },
        mapped.status as 400 | 401 | 403 | 404 | 409 | 413 | 500 | 503,
      );
    }
  });

  app.openapi(putTufClientStateRoute, async (c) => {
    c.header('Cache-Control', 'no-store');
    const principal = c.get('principal');
    if (!principal) return unauthenticated(c);
    const { repositoryId } = c.req.valid('param');
    const raw = await c.req.json().catch(() => undefined);
    const parsed = PutTufClientStateInputSchema.safeParse(raw);
    const auditSummary = {
      repository_id: repositoryId,
      expected_revision: parsed.success ? parsed.data.expected_revision : undefined,
      state_present: parsed.success,
    };
    if (!parsed.success) {
      await audit(c, deps.audit, 'deny', 'validation_error', 'VALIDATION_ERROR', auditSummary, 'PUT');
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message: 'Invalid TUF client state payload.' } },
        400,
      );
    }
    try {
      const result = await deps.tufClientState.put({
        repository_id: repositoryId,
        owner: ownerFor(principal),
        state: parsed.data.state,
        ...(parsed.data.expected_revision !== undefined
          ? { expected_revision: parsed.data.expected_revision }
          : {}),
      });
      await audit(
        c,
        deps.audit,
        'allow',
        result.created ? 'created' : 'updated',
        undefined,
        {
          repository_id: repositoryId,
          expected_revision: parsed.data.expected_revision,
          revision: result.value.revision,
          state_sha256: result.value.state_sha256,
          length: result.value.length,
        },
        'PUT',
      );
      return c.json({ ...result.value, created: result.created }, result.created ? 201 : 200);
    } catch (err) {
      const mapped = mapClientStateError(err);
      await audit(
        c,
        deps.audit,
        'deny',
        mapped.code,
        mapped.code,
        auditSummary,
        'PUT',
      );
      return c.json(
        { error: { code: mapped.code, message: mapped.message } },
        mapped.status as 400 | 401 | 403 | 404 | 409 | 413 | 500 | 503,
      );
    }
  });

  app.openapi(deleteTufClientStateRoute, async (c) => {
    c.header('Cache-Control', 'no-store');
    const principal = c.get('principal');
    if (!principal) return unauthenticated(c);
    const { repositoryId } = c.req.valid('param');
    const parsed = DeleteTufClientStateQuerySchema.safeParse(c.req.query());
    if (!parsed.success) {
      await audit(
        c,
        deps.audit,
        'deny',
        'validation_error',
        'VALIDATION_ERROR',
        { repository_id: repositoryId },
        'DELETE',
      );
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message: 'expected_revision is required and must be a positive integer.' } },
        400,
      );
    }
    try {
      const cleared = await deps.tufClientState.clear({
        repository_id: repositoryId,
        owner: ownerFor(principal),
        expected_revision: parsed.data.expected_revision,
      });
      await audit(
        c,
        deps.audit,
        'allow',
        'cleared',
        undefined,
        {
          repository_id: repositoryId,
          expected_revision: parsed.data.expected_revision,
          revision: cleared.revision,
        },
        'DELETE',
      );
      return c.json(cleared, 200);
    } catch (err) {
      const mapped = mapClientStateError(err);
      await audit(
        c,
        deps.audit,
        'deny',
        mapped.code,
        mapped.code,
        { repository_id: repositoryId, expected_revision: parsed.data.expected_revision },
        'DELETE',
      );
      return c.json(
        { error: { code: mapped.code, message: mapped.message } },
        mapped.status as 400 | 401 | 403 | 404 | 409 | 413 | 500 | 503,
      );
    }
  });
}

function ownerFor(principal: Principal) {
  return { owner_type: principal.type, owner_id: principal.id };
}

function unauthenticated(c: Context<AppEnv>) {
  return c.json({ error: { code: 'AUTH_UNAUTHENTICATED', message: 'Authentication is required.' } }, 401);
}

async function audit(
  c: Context<AppEnv>,
  publisher: AuditPublisher,
  policy_effect: 'allow' | 'deny',
  policy_reason: string,
  error_code: string | undefined,
  raw_input: unknown,
  method: 'PUT' | 'DELETE',
) {
  const principal = c.get('principal');
  if (!principal) return;
  await auditApiWrite({
    audit: publisher,
    request_id: c.get('requestId'),
    client_name: c.req.header('X-Agent-Client') ?? 'unknown',
    principal,
    path: c.req.path,
    method,
    raw_input,
    policy_effect,
    policy_reason,
    ...(error_code ? { error_code } : {}),
  });
}

function mapClientStateError(err: unknown): {
  status: number;
  code: string;
  message: string;
} {
  if (err instanceof RegistryCoreError) {
    if (err.code === 'TUF_DISABLED' || err.code === 'TUF_REPOSITORY_NOT_BOOTSTRAPPED') {
      return { status: 503, code: err.code, message: err.message };
    }
    if (err.code === 'TUF_CLIENT_STATE_NOT_FOUND') {
      return { status: 404, code: err.code, message: err.message };
    }
    if (err.code === 'TUF_CLIENT_STATE_CONFLICT') {
      return { status: 409, code: err.code, message: err.message };
    }
    if (err.code === 'TUF_CLIENT_STATE_TOO_LARGE') {
      return { status: 413, code: err.code, message: err.message };
    }
    if (err.code === 'TUF_CLIENT_STATE_CORRUPT') {
      return { status: 500, code: err.code, message: err.message };
    }
    if (err.code === 'TUF_CLIENT_STATE_INVALID' || err.code === 'TUF_REPOSITORY_INVALID') {
      return { status: 400, code: err.code, message: err.message };
    }
    return { status: 500, code: err.code, message: err.message };
  }
  return { status: 500, code: 'INTERNAL_ERROR', message: 'Internal error.' };
}
