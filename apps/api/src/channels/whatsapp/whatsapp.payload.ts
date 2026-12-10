import { WHATSAPP_LIMITS, type OutboundContent } from '@rhrosa/contracts';
import { z } from 'zod';

/** ChannelAccount.config de um número do WhatsApp (spec 3.4). */
export const whatsAppConfigSchema = z.object({
  wabaId: z.string().optional(),
  phoneNumberId: z.string().optional(),
  /** Número exibido, só para o painel. */
  displayPhone: z.string().optional(),
  /** Token de acesso criptografado (ver channel-secrets.ts). */
  accessTokenEnc: z.string().optional(),
});
export type WhatsAppConfig = z.infer<typeof whatsAppConfigSchema>;

export function parseWhatsAppConfig(config: unknown): WhatsAppConfig {
  const parsed = whatsAppConfigSchema.safeParse(config ?? {});
  return parsed.success ? parsed.data : {};
}

/**
 * Corta pelo número de caracteres (não de unidades UTF-16, para não partir emojis).
 * Os schemas do contrato já limitam os tamanhos; isto é só uma rede de proteção,
 * porque a Meta recusa a mensagem inteira se um campo passar do limite.
 */
export function clip(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join('')}…`;
}

/** Corpo do POST /{phone_number_id}/messages para um conteúdo do contrato (spec 4.5, envio). */
export function toWhatsAppMessage(to: string, content: OutboundContent) {
  const base = { messaging_product: 'whatsapp', recipient_type: 'individual', to } as const;
  const body = { text: clip(content.text, WHATSAPP_LIMITS.bodyMaxLength) };
  switch (content.type) {
    case 'text':
      return { ...base, type: 'text', text: { body: body.text, preview_url: false } };
    case 'buttons':
      return {
        ...base,
        type: 'interactive',
        interactive: {
          type: 'button',
          body,
          action: {
            buttons: content.buttons.slice(0, WHATSAPP_LIMITS.buttonsMax).map((b) => ({
              type: 'reply',
              reply: { id: b.id, title: clip(b.title, WHATSAPP_LIMITS.buttonTitleMaxLength) },
            })),
          },
        },
      };
    case 'list':
      return {
        ...base,
        type: 'interactive',
        interactive: {
          type: 'list',
          body,
          action: {
            button: clip(content.buttonLabel, WHATSAPP_LIMITS.listButtonLabelMaxLength),
            sections: [
              {
                rows: content.items.slice(0, WHATSAPP_LIMITS.listItemsMax).map((i) => ({
                  id: i.id,
                  title: clip(i.title, WHATSAPP_LIMITS.listItemTitleMaxLength),
                  ...(i.description && {
                    description: clip(i.description, WHATSAPP_LIMITS.listItemDescriptionMaxLength),
                  }),
                })),
              },
            ],
          },
        },
      };
  }
}
