import { z } from 'zod';

import {
  TimeAwareGcJobReclamationApprovalsSchema,
  TimeAwareIdSchema,
} from './time-aware-schemas.js';

export const RegistryListGcJobReclamationApprovalsInputSchema = z.object({
  job_id: TimeAwareIdSchema,
});

export const RegistryListGcJobReclamationApprovalsOutputSchema =
  TimeAwareGcJobReclamationApprovalsSchema;

export type RegistryListGcJobReclamationApprovalsInput = z.infer<
  typeof RegistryListGcJobReclamationApprovalsInputSchema
>;
export type RegistryListGcJobReclamationApprovalsOutput = z.infer<
  typeof RegistryListGcJobReclamationApprovalsOutputSchema
>;
