import { z } from 'zod';

import {
  TimeAwareGcJobReclamationsSchema,
  TimeAwareIdSchema,
} from './time-aware-schemas.js';

export const RegistryListGcJobReclamationsInputSchema = z.object({
  job_id: TimeAwareIdSchema,
});

export const RegistryListGcJobReclamationsOutputSchema = TimeAwareGcJobReclamationsSchema;

export type RegistryListGcJobReclamationsInput = z.infer<
  typeof RegistryListGcJobReclamationsInputSchema
>;
export type RegistryListGcJobReclamationsOutput = z.infer<
  typeof RegistryListGcJobReclamationsOutputSchema
>;
