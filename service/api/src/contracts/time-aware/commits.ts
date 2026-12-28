import { z } from 'zod';

import {
  TimeAwareCommitUrnSchema,
  TimeAwareManifestUrnSchema,
  TimeAwareSummarySchema,
  wellFormedText,
} from './common.js';

export const CreateCommitInputSchema = z
  .object({
    commit_id: wellFormedText(200),
    author: wellFormedText(200),
    message: wellFormedText(10_000),
    parent_commit_urns: z.array(TimeAwareCommitUrnSchema).max(100).optional(),
    manifest_urns: z.array(TimeAwareManifestUrnSchema).max(100).optional(),
    ontology_version: wellFormedText(200).optional(),
    validation_rules_version: wellFormedText(200).optional(),
    // Temporal content/window validation happens in the canonical core so
    // malformed values share the TIME_AWARE_TEMPORAL_INVALID error code.
    transaction_time: z.string().optional(),
    valid_from: z.string().optional(),
    valid_to: z.string().optional(),
  })
  .strict();

export const CreateCommitOutputSchema = z.object({
  commit: TimeAwareSummarySchema,
  created: z.boolean(),
});

export type CreateCommitInput = z.infer<typeof CreateCommitInputSchema>;
export type CreateCommitOutput = z.infer<typeof CreateCommitOutputSchema>;
