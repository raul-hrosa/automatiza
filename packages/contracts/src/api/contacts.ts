import { z } from 'zod';
import { cursorQuerySchema, isoDateTimeSchema, pageSchema } from './common.js';
import {
  contactAppointmentSchema,
  conversationModeSchema,
  conversationStatusSchema,
} from './conversations.js';

/** `search` procura no nome, telefone e e-mail. Ordem: mais recentes primeiro. */
export const listContactsQuerySchema = cursorQuerySchema.extend({
  search: z.string().trim().max(100).optional(),
});
export type ListContactsQuery = z.infer<typeof listContactsQuerySchema>;

export const contactSchema = z.object({
  id: z.uuid(),
  name: z.string().nullable(),
  phone: z.string(),
  email: z.string().nullable(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});
export type ContactView = z.infer<typeof contactSchema>;

export const contactListItemSchema = contactSchema.extend({
  conversationCount: z.number().int(),
  appointmentCount: z.number().int(),
});
export type ContactListItem = z.infer<typeof contactListItemSchema>;

export const contactPageSchema = pageSchema(contactListItemSchema);
export type ContactPage = z.infer<typeof contactPageSchema>;

export const contactConversationSchema = z.object({
  id: z.uuid(),
  status: conversationStatusSchema,
  mode: conversationModeSchema,
  lastMessageAt: isoDateTimeSchema,
  createdAt: isoDateTimeSchema,
});

/** Detalhe: conversas e agendamentos mais recentes primeiro (até 20 de cada). */
export const contactDetailSchema = contactSchema.extend({
  conversations: z.array(contactConversationSchema),
  appointments: z.array(contactAppointmentSchema),
});
export type ContactDetail = z.infer<typeof contactDetailSchema>;

/** Nome e e-mail; `null` apaga. O telefone vem do canal e não muda. */
export const updateContactRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(80).nullable(),
    email: z.string().trim().toLowerCase().pipe(z.email('E-mail inválido')).nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Informe ao menos um campo');
export type UpdateContactRequest = z.infer<typeof updateContactRequestSchema>;
