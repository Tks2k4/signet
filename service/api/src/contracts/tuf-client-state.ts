import { z } from 'zod';

const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);
const RepositoryIdSchema = z.string().regex(/^[a-z][a-z0-9-]{2,62}$/);

export const TufClientStateRepositoryParamsSchema = z.object({
  repositoryId: RepositoryIdSchema,
});

export const TufClientStateDocumentSchema = z.record(z.string(), z.unknown());

export const PutTufClientStateInputSchema = z.object({
  state: TufClientStateDocumentSchema,
  // Body values are JSON numbers: do not coerce booleans/strings into a
  // revision the caller did not actually send.
  expected_revision: z.number().int().positive().max(2_147_483_647).optional(),
});

export const TufClientStateRecordSchema = z.object({
  repository_id: RepositoryIdSchema,
  revision: z.number().int().positive(),
  state_sha256: Sha256Schema,
  length: z.number().int().nonnegative(),
  state: TufClientStateDocumentSchema,
  created_at: z.string(),
  updated_at: z.string(),
});

export const PutTufClientStateOutputSchema = TufClientStateRecordSchema.extend({
  created: z.boolean(),
});

export const DeleteTufClientStateQuerySchema = z.object({
  expected_revision: z.coerce.number().int().positive().max(2_147_483_647),
});

export const DeleteTufClientStateOutputSchema = z.object({
  repository_id: RepositoryIdSchema,
  cleared: z.literal(true),
  revision: z.number().int().positive(),
  cleared_at: z.string(),
});
