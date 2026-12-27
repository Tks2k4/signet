import { z } from 'zod';

import { TimeAwareSummarySchema } from './common.js';

export const MoveRefInputSchema = z.object({
  commit_urn: z.string().min(1).max(500),
  author: z.string().min(1).max(200),
  expected_version: z.number().int().positive().max(2_147_483_647),
  // Temporal content/window validation happens in the canonical core so
  // malformed values share the TIME_AWARE_TEMPORAL_INVALID error code.
  transaction_time: z.string().optional(),
  valid_from: z.string().optional(),
  valid_to: z.string().optional(),
});

export const MoveRefOutputSchema = z.object({
  ref: TimeAwareSummarySchema,
  pointer_version: z.number().int().positive(),
  moved: z.boolean(),
  history_entry: TimeAwareSummarySchema,
});

export const RefHistoryOutputSchema = z.object({
  ref: TimeAwareSummarySchema,
  pointer_version: z.number().int().positive(),
  history: z.array(TimeAwareSummarySchema),
});

export type MoveRefInput = z.infer<typeof MoveRefInputSchema>;
export type MoveRefOutput = z.infer<typeof MoveRefOutputSchema>;
export type RefHistoryOutput = z.infer<typeof RefHistoryOutputSchema>;
