import { z } from 'zod';

import {
  TimeAwareSummarySchema,
  hasLoneSurrogate,
  wellFormedText,
} from './common.js';

const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function isValidBase64(value: string): boolean {
  return value.length % 4 === 0 && BASE64_PATTERN.test(value);
}

export const ArtifactBlobInputSchema = z
  .object({
    content: z.string().max(1_000_000),
    encoding: z.enum(['utf8', 'base64']),
    media_type: wellFormedText(200).optional(),
    original_path: wellFormedText(1000).optional(),
  })
  .strict()
  .superRefine((blob, ctx) => {
    if (hasLoneSurrogate(blob.content)) {
      ctx.addIssue({
        code: 'custom',
        path: ['content'],
        message: 'content must be well-formed Unicode.',
      });
    }
    if (blob.encoding === 'base64' && !isValidBase64(blob.content)) {
      ctx.addIssue({
        code: 'custom',
        path: ['content'],
        message: 'content must be valid base64.',
      });
    }
  });

export const CreateArtifactManifestInputSchema = z
  .object({
    manifest_id: wellFormedText(200),
    author: wellFormedText(200),
    artifact_blobs: z.array(ArtifactBlobInputSchema).min(1).max(100),
  })
  .strict();

export const CreateArtifactManifestOutputSchema = z.object({
  manifest: TimeAwareSummarySchema,
  created: z.boolean(),
});

export type ArtifactBlobInput = z.infer<typeof ArtifactBlobInputSchema>;
export type CreateArtifactManifestInput = z.infer<
  typeof CreateArtifactManifestInputSchema
>;
export type CreateArtifactManifestOutput = z.infer<
  typeof CreateArtifactManifestOutputSchema
>;
