import { z } from 'zod';

import {
  TimeAwareIdSchema,
  TimeAwareTemporalQueryShape,
  TimeAwareWorkspaceDetailsSchema,
} from './time-aware-schemas.js';

export const RegistryGetWorkspaceInputSchema = z.object({
  workspace_id: TimeAwareIdSchema,
  ...TimeAwareTemporalQueryShape,
});

export const RegistryGetWorkspaceOutputSchema = TimeAwareWorkspaceDetailsSchema;

export type RegistryGetWorkspaceInput = z.infer<typeof RegistryGetWorkspaceInputSchema>;
export type RegistryGetWorkspaceOutput = z.infer<typeof RegistryGetWorkspaceOutputSchema>;
