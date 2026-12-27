import { z } from 'zod';

import {
  TimeAwareIdSchema,
  TimeAwareRefHistorySchema,
  TimeAwareTemporalQueryShape,
} from './time-aware-schemas.js';

export const RegistryListRefHistoryInputSchema = z.object({
  ref_name: TimeAwareIdSchema,
  ...TimeAwareTemporalQueryShape,
});

export const RegistryListRefHistoryOutputSchema = TimeAwareRefHistorySchema;

export type RegistryListRefHistoryInput = z.infer<typeof RegistryListRefHistoryInputSchema>;
export type RegistryListRefHistoryOutput = z.infer<typeof RegistryListRefHistoryOutputSchema>;
