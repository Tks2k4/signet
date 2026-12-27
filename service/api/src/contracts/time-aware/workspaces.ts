import { z } from 'zod';

import { TimeAwareSummarySchema } from './common.js';

export const CreateDraftWorkspaceFromRefInputSchema = z.object({
  owner: z.string().min(1).max(200),
  expires_at: z.string().min(1).optional(),
  promotion_path: z.string().min(1).optional(),
  // Temporal content/window validation happens in the canonical core so
  // malformed values share the TIME_AWARE_TEMPORAL_INVALID error code.
  transaction_time: z.string().optional(),
  valid_from: z.string().optional(),
  valid_to: z.string().optional(),
});

export const ListWorkspacesOutputSchema = z.object({
  workspaces: z.array(TimeAwareSummarySchema),
});

export const CreateDraftWorkspaceFromRefOutputSchema = z.object({
  workspace: TimeAwareSummarySchema,
  created: z.boolean(),
});

export type CreateDraftWorkspaceFromRefInput = z.infer<typeof CreateDraftWorkspaceFromRefInputSchema>;
