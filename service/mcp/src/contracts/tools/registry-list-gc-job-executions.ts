import { z } from 'zod';

import {
  TimeAwareGcJobExecutionsSchema,
  TimeAwareIdSchema,
} from './time-aware-schemas.js';

export const RegistryListGcJobExecutionsInputSchema = z.object({
  job_id: TimeAwareIdSchema,
});

export const RegistryListGcJobExecutionsOutputSchema = TimeAwareGcJobExecutionsSchema;

export type RegistryListGcJobExecutionsInput = z.infer<
  typeof RegistryListGcJobExecutionsInputSchema
>;
export type RegistryListGcJobExecutionsOutput = z.infer<
  typeof RegistryListGcJobExecutionsOutputSchema
>;
