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

export const WorkspaceLifecycleStatusSchema = z.enum(['active', 'promoted', 'abandoned']);

export const TransitionWorkspaceInputSchema = z.object({
  status: WorkspaceLifecycleStatusSchema,
  author: z.string().min(1).max(200),
  expected_version: z.number().int().positive().max(2_147_483_647),
  promotion_path: z.string().min(1).max(500).optional(),
  // Temporal content/window validation happens in the canonical core so
  // malformed values share the TIME_AWARE_TEMPORAL_INVALID error code.
  transaction_time: z.string().optional(),
  valid_from: z.string().optional(),
  valid_to: z.string().optional(),
});

export const TransitionWorkspaceOutputSchema = z.object({
  workspace: TimeAwareSummarySchema,
  pointer_version: z.number().int().positive(),
  changed: z.boolean(),
  history_entry: TimeAwareSummarySchema,
});

export const WorkspaceHistoryOutputSchema = z.object({
  workspace: TimeAwareSummarySchema,
  pointer_version: z.number().int().positive(),
  history: z.array(TimeAwareSummarySchema),
});

export type TransitionWorkspaceInput = z.infer<typeof TransitionWorkspaceInputSchema>;
export type TransitionWorkspaceOutput = z.infer<typeof TransitionWorkspaceOutputSchema>;
export type WorkspaceHistoryOutput = z.infer<typeof WorkspaceHistoryOutputSchema>;
