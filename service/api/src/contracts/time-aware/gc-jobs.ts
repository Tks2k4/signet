import { z } from 'zod';

import { TimeAwareSummarySchema } from './common.js';

function hasLoneSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

export const CreateGcJobInputSchema = z.object({
  job_id: z
    .string()
    .min(1)
    .max(200)
    .refine((value) => !hasLoneSurrogate(value), {
      message: 'job_id must be well-formed Unicode.',
    }),
  author: z.string().min(1).max(200),
  retention_root_ids: z.array(z.string().min(1).max(500)).min(1).max(100),
  grace_period_days: z.number().int().min(0).optional(),
});

export const ExecuteGcJobInputSchema = z.object({
  author: z.string().min(1).max(200),
});

export const CreateGcJobOutputSchema = z.object({
  gc_job: TimeAwareSummarySchema,
  created: z.boolean(),
});

export const ReplanGcJobInputSchema = z
  .object({
    author: z.string().min(1).max(200),
    expected_version: z.number().int().min(0).max(9_999),
  })
  .strict();

export const ReplanGcJobOutputSchema = z.object({
  gc_job: TimeAwareSummarySchema,
  execution_version: z.number().int().positive(),
  changed: z.boolean(),
  execution_entry: TimeAwareSummarySchema,
});

export type CreateGcJobInput = z.infer<typeof CreateGcJobInputSchema>;
export type ExecuteGcJobInput = z.infer<typeof ExecuteGcJobInputSchema>;
export type ReplanGcJobInput = z.infer<typeof ReplanGcJobInputSchema>;
export type ReplanGcJobOutput = z.infer<typeof ReplanGcJobOutputSchema>;
