import { z } from 'zod';

import {
  TimeAwareGcJobReclamationPreviewSchema,
  TimeAwareIdSchema,
} from './time-aware-schemas.js';

export const RegistryGetGcJobReclamationPreviewInputSchema = z.object({
  job_id: TimeAwareIdSchema,
});

export const RegistryGetGcJobReclamationPreviewOutputSchema =
  TimeAwareGcJobReclamationPreviewSchema;

export type RegistryGetGcJobReclamationPreviewInput = z.infer<
  typeof RegistryGetGcJobReclamationPreviewInputSchema
>;
export type RegistryGetGcJobReclamationPreviewOutput = z.infer<
  typeof RegistryGetGcJobReclamationPreviewOutputSchema
>;
