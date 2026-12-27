import { z } from 'zod';

import {
  TimeAwareGcJobDetailsSchema,
  TimeAwareIdSchema,
} from './time-aware-schemas.js';

export const RegistryGetGcJobInputSchema = z.object({
  job_id: TimeAwareIdSchema,
});

export const RegistryGetGcJobOutputSchema = TimeAwareGcJobDetailsSchema;

export type RegistryGetGcJobInput = z.infer<typeof RegistryGetGcJobInputSchema>;
export type RegistryGetGcJobOutput = z.infer<typeof RegistryGetGcJobOutputSchema>;
