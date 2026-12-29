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
  reclamation_approval_required: z.boolean().optional(),
  reclamation_approval_quorum: z.number().int().min(1).max(10).optional(),
  reclamation_approval_policy_id: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/, {
      message: 'reclamation_approval_policy_id has an invalid format.',
    })
    .optional(),
  reclamation_approval_policy_version: z
    .string()
    .min(1)
    .max(200)
    .refine((value) => !hasLoneSurrogate(value), {
      message: 'reclamation_approval_policy_version must be well-formed Unicode.',
    })
    .optional(),
  reclamation_approval_require_signatures: z.boolean().optional(),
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

export const ReclaimGcJobInputSchema = z
  .object({
    author: z
      .string()
      .min(1)
      .max(200)
      .refine((value) => !hasLoneSurrogate(value), {
        message: 'author must be well-formed Unicode.',
      }),
    expected_execution_version: z.number().int().min(0).max(10_000),
    expected_plan_digest: z.string().regex(/^[0-9a-f]{64}$/),
    confirm_job_id: z
      .string()
      .min(1)
      .max(200)
      .refine((value) => !hasLoneSurrogate(value), {
        message: 'confirm_job_id must be well-formed Unicode.',
      }),
  })
  .strict();

export const ReclaimGcJobOutputSchema = z.object({
  gc_job: TimeAwareSummarySchema,
  reclamation_version: z.number().int().positive(),
  changed: z.boolean(),
  reclamation_entry: TimeAwareSummarySchema,
});

const ApprovalKeyedSignatureInputSchema = z
  .object({
    key_ref: z
      .string()
      .min(1)
      .max(500)
      .refine((value) => !hasLoneSurrogate(value), {
        message: 'key_ref must be well-formed Unicode.',
      }),
    algorithm: z
      .string()
      .min(1)
      .max(100)
      .refine((value) => !hasLoneSurrogate(value), {
        message: 'algorithm must be well-formed Unicode.',
      }),
    signature: z
      .string()
      .min(1)
      .max(20_000)
      .refine((value) => !hasLoneSurrogate(value), {
        message: 'signature must be well-formed Unicode.',
      }),
  })
  .strict();

const ApprovalKeylessSignatureInputSchema = z
  .object({
    keyless_bundle: z.record(z.string(), z.unknown()),
  })
  .strict();

const ApprovalSignatureInputSchema = z.union([
  ApprovalKeyedSignatureInputSchema,
  ApprovalKeylessSignatureInputSchema,
]);

export const SubmitGcJobReclamationApprovalInputSchema = z
  .object({
    author: z
      .string()
      .min(1)
      .max(200)
      .refine((value) => !hasLoneSurrogate(value), {
        message: 'author must be well-formed Unicode.',
      }),
    decision: z.enum(['approved', 'rejected']),
    expected_execution_version: z.number().int().min(0).max(10_000),
    expected_plan_digest: z.string().regex(/^[0-9a-f]{64}$/),
    note: z
      .string()
      .min(1)
      .max(1000)
      .refine((value) => !hasLoneSurrogate(value), {
        message: 'note must be well-formed Unicode.',
      })
      .optional(),
    signature: ApprovalSignatureInputSchema.optional(),
  })
  .strict();

export const SubmitGcJobReclamationApprovalOutputSchema = z.object({
  gc_job: TimeAwareSummarySchema,
  approval_version: z.number().int().positive(),
  changed: z.boolean(),
  approval_entry: TimeAwareSummarySchema,
});

export type CreateGcJobInput = z.infer<typeof CreateGcJobInputSchema>;
export type ExecuteGcJobInput = z.infer<typeof ExecuteGcJobInputSchema>;
export type ReplanGcJobInput = z.infer<typeof ReplanGcJobInputSchema>;
export type ReplanGcJobOutput = z.infer<typeof ReplanGcJobOutputSchema>;
export type ReclaimGcJobInput = z.infer<typeof ReclaimGcJobInputSchema>;
export type ReclaimGcJobOutput = z.infer<typeof ReclaimGcJobOutputSchema>;
export type SubmitGcJobReclamationApprovalInput = z.infer<
  typeof SubmitGcJobReclamationApprovalInputSchema
>;
export type SubmitGcJobReclamationApprovalOutput = z.infer<
  typeof SubmitGcJobReclamationApprovalOutputSchema
>;
