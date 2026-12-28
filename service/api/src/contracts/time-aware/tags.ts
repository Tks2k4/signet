import { z } from 'zod';

import {
  TimeAwareCommitUrnSchema,
  TimeAwareSummarySchema,
  wellFormedText,
} from './common.js';

export const CreateTagInputSchema = z
  .object({
    tag_name: wellFormedText(500),
    commit_urn: TimeAwareCommitUrnSchema,
    author: wellFormedText(200),
    immutable_reason: wellFormedText(500).optional(),
    // Temporal content/window validation happens in the canonical core so
    // malformed values share the TIME_AWARE_TEMPORAL_INVALID error code.
    transaction_time: z.string().optional(),
    valid_from: z.string().optional(),
    valid_to: z.string().optional(),
  })
  .strict();

export const CreateTagOutputSchema = z.object({
  tag: TimeAwareSummarySchema,
  created: z.boolean(),
});

export type CreateTagInput = z.infer<typeof CreateTagInputSchema>;
export type CreateTagOutput = z.infer<typeof CreateTagOutputSchema>;
