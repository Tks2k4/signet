import { z } from 'zod';

import {
  TimeAwareCommitDiffSchema,
  TimeAwareIdSchema,
  TimeAwareTemporalQueryShape,
} from './time-aware-schemas.js';

export const RegistryGetCommitDiffInputSchema = z.object({
  commit_id: TimeAwareIdSchema,
  base_commit_id: TimeAwareIdSchema.optional(),
  ...TimeAwareTemporalQueryShape,
});

export const RegistryGetCommitDiffOutputSchema = TimeAwareCommitDiffSchema;

export type RegistryGetCommitDiffInput = z.infer<typeof RegistryGetCommitDiffInputSchema>;
export type RegistryGetCommitDiffOutput = z.infer<typeof RegistryGetCommitDiffOutputSchema>;
