import { z } from 'zod';
import { WHATSAPP_LIMITS } from '../channel.js';
import { isoDateTimeSchema } from './common.js';

export const faqSourceSchema = z.enum(['MANUAL', 'AUTO_SERVICES', 'AUTO_HOURS']);

/**
 * Pergunta frequente (spec 3.17). Nas automáticas (AUTO_*), `answer` é o texto que o
 * bot envia hoje, gerado a partir dos serviços ativos ou do horário de funcionamento.
 */
export const faqEntrySchema = z.object({
  id: z.uuid(),
  title: z.string(),
  answer: z.string(),
  keywords: z.array(z.string()),
  source: faqSourceSchema,
  active: z.boolean(),
  sortOrder: z.number().int(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});
export type FaqEntryView = z.infer<typeof faqEntrySchema>;

export const faqListSchema = z.object({ items: z.array(faqEntrySchema) });
export type FaqList = z.infer<typeof faqListSchema>;

const faqFields = {
  title: z.string().trim().min(1, 'Informe o título').max(WHATSAPP_LIMITS.listItemTitleMaxLength),
  answer: z.string().trim().min(1, 'Informe a resposta').max(WHATSAPP_LIMITS.bodyMaxLength),
  keywords: z.array(z.string().trim().min(1).max(50)).max(30),
  active: z.boolean(),
  sortOrder: z.number().int().min(0).max(10_000),
};

export const createFaqRequestSchema = z.object({
  title: faqFields.title,
  answer: faqFields.answer,
  keywords: faqFields.keywords.default([]),
  active: faqFields.active.default(true),
  /** Omitido: vai para o fim da lista. */
  sortOrder: faqFields.sortOrder.optional(),
});
export type CreateFaqRequest = z.input<typeof createFaqRequestSchema>;

/**
 * Atualização parcial. Nas automáticas (AUTO_*) só `active`, `sortOrder` e `keywords`
 * podem mudar (a resposta é gerada); elas também não podem ser apagadas, só desativadas.
 */
export const updateFaqRequestSchema = z
  .object(faqFields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Informe ao menos um campo');
export type UpdateFaqRequest = z.infer<typeof updateFaqRequestSchema>;
