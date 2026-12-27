import { z } from 'zod';

import {
  TimeAwareArtifactManifestDetailsSchema,
  TimeAwareIdSchema,
} from './time-aware-schemas.js';

export const RegistryGetArtifactManifestInputSchema = z.object({
  manifest_id: TimeAwareIdSchema,
});

export const RegistryGetArtifactManifestOutputSchema = TimeAwareArtifactManifestDetailsSchema;

export type RegistryGetArtifactManifestInput = z.infer<
  typeof RegistryGetArtifactManifestInputSchema
>;
export type RegistryGetArtifactManifestOutput = z.infer<
  typeof RegistryGetArtifactManifestOutputSchema
>;
