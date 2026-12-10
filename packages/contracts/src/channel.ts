import { z } from 'zod';

/**
 * Limites de mensagens interativas do WhatsApp (docs/spec.md, 4.2 e 4.5).
 * O simulador respeita os mesmos limites, então um fluxo que funciona nele
 * funciona no WhatsApp.
 */
export const WHATSAPP_LIMITS = {
  bodyMaxLength: 1024,
  buttonsMax: 3,
  buttonTitleMaxLength: 20,
  listItemsMax: 10,
  listItemTitleMaxLength: 24,
  listItemDescriptionMaxLength: 72,
  listButtonLabelMaxLength: 20,
  optionIdMaxLength: 200,
} as const;

const optionId = z.string().min(1).max(WHATSAPP_LIMITS.optionIdMaxLength);
const body = z.string().min(1).max(WHATSAPP_LIMITS.bodyMaxLength);

/** O que chega de um canal: texto digitado ou escolha de botão/item de lista. */
export const inboundInputSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('text'),
    text: z.string().trim().min(1).max(4096),
  }),
  z.object({
    kind: z.literal('option'),
    optionId,
    title: z.string().min(1).max(WHATSAPP_LIMITS.listItemTitleMaxLength),
  }),
]);
export type InboundInput = z.infer<typeof inboundInputSchema>;

export const replyButtonSchema = z.object({
  id: optionId,
  title: z.string().min(1).max(WHATSAPP_LIMITS.buttonTitleMaxLength),
});
export type ReplyButton = z.infer<typeof replyButtonSchema>;

export const listItemSchema = z.object({
  id: optionId,
  title: z.string().min(1).max(WHATSAPP_LIMITS.listItemTitleMaxLength),
  description: z.string().min(1).max(WHATSAPP_LIMITS.listItemDescriptionMaxLength).optional(),
});
export type ListItem = z.infer<typeof listItemSchema>;

function uniqueIds(items: { id: string }[]): boolean {
  return new Set(items.map((i) => i.id)).size === items.length;
}

/** O que o sistema envia por um canal. Cada canal desenha à sua maneira. */
export const outboundContentSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('text'),
    text: body,
  }),
  z.object({
    type: z.literal('buttons'),
    text: body,
    buttons: z
      .array(replyButtonSchema)
      .min(1)
      .max(WHATSAPP_LIMITS.buttonsMax)
      .refine(uniqueIds, 'IDs de botão repetidos'),
  }),
  z.object({
    type: z.literal('list'),
    text: body,
    buttonLabel: z.string().min(1).max(WHATSAPP_LIMITS.listButtonLabelMaxLength),
    items: z
      .array(listItemSchema)
      .min(1)
      .max(WHATSAPP_LIMITS.listItemsMax)
      .refine(uniqueIds, 'IDs de item repetidos'),
  }),
]);
export type OutboundContent = z.infer<typeof outboundContentSchema>;

/** Texto legível de um conteúdo enviado, usado em Message.content (busca e histórico). */
export function outboundToPlainText(content: OutboundContent): string {
  switch (content.type) {
    case 'text':
      return content.text;
    case 'buttons':
      return `${content.text}\n${content.buttons.map((b) => `[${b.title}]`).join(' ')}`;
    case 'list':
      return `${content.text}\n${content.items.map((i, n) => `${n + 1}. ${i.title}`).join('\n')}`;
  }
}
