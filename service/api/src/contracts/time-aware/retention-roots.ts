import { z } from 'zod';

import {
  TimeAwareArtifactBlobUrnSchema,
  TimeAwareCommitUrnSchema,
  TimeAwareSummarySchema,
  wellFormedText,
} from './common.js';

export const CreateRetentionRootInputSchema = z
  .object({
    root_id: wellFormedText(200),
    root_kind: wellFormedText(200),
    description: wellFormedText(1000).optional(),
    commit_urns: z.array(TimeAwareCommitUrnSchema).max(500).optional(),
    blob_urns: z.array(TimeAwareArtifactBlobUrnSchema).max(500).optional(),
  })
  .strict();

export const CreateRetentionRootOutputSchema = z.object({
  retention_root: TimeAwareSummarySchema,
  created: z.boolean(),
});

export type CreateRetentionRootInput = z.infer<
  typeof CreateRetentionRootInputSchema
>;
export type CreateRetentionRootOutput = z.infer<
  typeof CreateRetentionRootOutputSchema
>;
