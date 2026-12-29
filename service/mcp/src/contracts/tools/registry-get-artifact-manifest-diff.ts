import { z } from 'zod';

import {
  TimeAwareArtifactManifestDiffSchema,
  TimeAwareIdSchema,
} from './time-aware-schemas.js';

export const RegistryGetArtifactManifestDiffInputSchema = z.object({
  manifest_id: TimeAwareIdSchema,
  base_manifest_id: TimeAwareIdSchema.optional(),
});

export const RegistryGetArtifactManifestDiffOutputSchema = TimeAwareArtifactManifestDiffSchema;

export type RegistryGetArtifactManifestDiffInput = z.infer<
  typeof RegistryGetArtifactManifestDiffInputSchema
>;
export type RegistryGetArtifactManifestDiffOutput = z.infer<
  typeof RegistryGetArtifactManifestDiffOutputSchema
>;
