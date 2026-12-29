import { z } from 'zod';

import {
  TimeAwareCommitUrnSchema,
  TimeAwareSummarySchema,
  wellFormedText,
} from './common.js';

export const CreateWorkspaceInputSchema = z
  .object({
    workspace_id: wellFormedText(200),
    base_commit_urn: TimeAwareCommitUrnSchema,
    owner: wellFormedText(200),
    expires_at: wellFormedText(100).optional(),
    promotion_path: wellFormedText(500).optional(),
    // Temporal content/window validation happens in the canonical core so
    // malformed values share the TIME_AWARE_TEMPORAL_INVALID error code.
    transaction_time: z.string().optional(),
    valid_from: z.string().optional(),
    valid_to: z.string().optional(),
  })
  .strict();

export const CreateWorkspaceOutputSchema = z.object({
  workspace: TimeAwareSummarySchema,
  created: z.boolean(),
});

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

export type CreateWorkspaceInput = z.infer<typeof CreateWorkspaceInputSchema>;
export type CreateWorkspaceOutput = z.infer<typeof CreateWorkspaceOutputSchema>;
export type CreateDraftWorkspaceFromRefInput = z.infer<typeof CreateDraftWorkspaceFromRefInputSchema>;

export const WorkspaceLifecycleStatusSchema = z.enum([
  'active',
  'promoted',
  'abandoned',
  'expired',
]);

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

export const ExpireDueWorkspacesInputSchema = z
  .object({
    author: wellFormedText(200),
    as_of: wellFormedText(100).optional(),
    limit: z.number().int().min(1).max(200).optional(),
  })
  .strict();

export const WorkspaceExpiryEntrySchema = z.object({
  workspace: TimeAwareSummarySchema,
  pointer_version: z.number().int().positive(),
  changed: z.boolean(),
  history_entry: TimeAwareSummarySchema,
});

export const WorkspaceExpirySkipSchema = z.object({
  workspace: TimeAwareSummarySchema,
  code: z.string(),
  message: z.string(),
});

export const ExpireDueWorkspacesOutputSchema = z.object({
  as_of: z.string(),
  limit: z.number().int().min(1).max(200),
  scanned_count: z.number().int().min(0),
  due_count: z.number().int().min(0),
  expired_count: z.number().int().min(0),
  skipped_count: z.number().int().min(0),
  has_more: z.boolean(),
  expired: z.array(WorkspaceExpiryEntrySchema),
  skipped: z.array(WorkspaceExpirySkipSchema),
});

export type TransitionWorkspaceInput = z.infer<typeof TransitionWorkspaceInputSchema>;
export type TransitionWorkspaceOutput = z.infer<typeof TransitionWorkspaceOutputSchema>;
export type WorkspaceHistoryOutput = z.infer<typeof WorkspaceHistoryOutputSchema>;
export type ExpireDueWorkspacesInput = z.infer<typeof ExpireDueWorkspacesInputSchema>;
export type ExpireDueWorkspacesOutput = z.infer<typeof ExpireDueWorkspacesOutputSchema>;
