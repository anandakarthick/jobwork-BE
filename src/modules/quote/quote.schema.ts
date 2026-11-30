import { z } from 'zod';

const crmOpportunityNo = z
  .string({ required_error: 'Enter the CRM opportunity number' })
  .trim()
  .min(1, 'Enter the CRM opportunity number')
  .max(100);

export const createQuoteSchema = z.object({
  /** The CRM opportunity the quote belongs to, typed by the user. */
  crmOpportunityNo: crmOpportunityNo,
  categoryId: z.coerce.number().int().positive().optional(),
  brand: z.string().trim().min(1).max(80).optional(),
  priceListDocumentId: z.coerce.number().int().positive().optional(),
  title: z.string().trim().max(190).optional(),
  /** Per-quote discount applied to every line (editable later). */
  defaultDiscountPct: z.coerce.number().min(0).max(100).optional(),
  /** The user's first chat message, sent with the BOQ — also steers extraction. */
  message: z.string().trim().max(4000).optional().default(''),
});

/**
 * Change a chat's name, CRM opportunity number or brands. Everything is
 * optional; only the fields sent are changed.
 */
export const updateQuoteSchema = z
  .object({
    title: z.string().trim().min(1).max(190).optional(),
    crmOpportunityNo: crmOpportunityNo.optional(),
    /** Comma-separated brand names, as stored on the quote. */
    brand: z.string().trim().min(1).max(80).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });

export type UpdateQuoteInput = z.infer<typeof updateQuoteSchema>;

export const listQuotesSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  customerId: z.coerce.number().int().positive().optional(),
});

export const idParamSchema = z.object({ id: z.coerce.number().int().positive() });

export const chatMessageSchema = z.object({
  // Optional so a message can be attachments-only; the route requires content OR files.
  content: z.string().trim().max(4000).optional().default(''),
});

export type CreateQuoteInput = z.infer<typeof createQuoteSchema>;
export type ListQuotesQuery = z.infer<typeof listQuotesSchema>;


/** 👍 / 👎 on one reply; a 👎 says what was wrong, so the rule can learn from it. */
export const messageParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
  messageId: z.coerce.number().int().positive(),
});
export const messageFeedbackSchema = z
  .object({
    verdict: z.enum(['CORRECT', 'WRONG']),
    comment: z.string().trim().max(2000).optional().default(''),
  })
  .refine((v) => v.verdict === 'CORRECT' || v.comment.length > 0, {
    message: 'Say what was wrong and what is right, so it can be learned.',
    path: ['comment'],
  });
