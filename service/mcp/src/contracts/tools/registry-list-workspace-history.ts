import { z } from 'zod';

import {
  TimeAwareIdSchema,
  TimeAwareTemporalQueryShape,
  TimeAwareWorkspaceHistorySchema,
} from './time-aware-schemas.js';

export const RegistryListWorkspaceHistoryInputSchema = z.object({
  workspace_id: TimeAwareIdSchema,
  ...TimeAwareTemporalQueryShape,
});

export const RegistryListWorkspaceHistoryOutputSchema = TimeAwareWorkspaceHistorySchema;

export type RegistryListWorkspaceHistoryInput = z.infer<
  typeof RegistryListWorkspaceHistoryInputSchema
>;
export type RegistryListWorkspaceHistoryOutput = z.infer<
  typeof RegistryListWorkspaceHistoryOutputSchema
>;
