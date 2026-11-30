import { z } from 'zod';

const id = z.coerce.number().int().positive();

export const companyParamSchema = z.object({ id });
export const versionParamsSchema = z.object({ id, versionId: id });
export const lessonParamsSchema = z.object({ id, lessonId: id });

export const saveRuleSchema = z.object({
  // No length cap — stored as LONGTEXT. May be empty (a brand without a rule).
  content: z.string(),
  baseVersion: z.number().int().min(0),
});

export const updateLessonSchema = z
  .object({
    lesson: z.string().trim().min(1, 'A lesson cannot be empty').max(2000).optional(),
    status: z.enum(['ACTIVE', 'DISABLED']).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });
