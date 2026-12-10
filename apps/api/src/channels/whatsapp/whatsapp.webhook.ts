import { createHmac, timingSafeEqual } from 'node:crypto';
import type { DeliveryStatus } from '@rhrosa/database';
import type { ChannelInput } from '../channel.types.js';

/**
 * Leitura do webhook da WhatsApp Cloud API (spec 4.5). Funções puras: o serviço decide o
 * que fazer com cada evento. Campos desconhecidos são ignorados; a Meta acrescenta coisas.
 */

/** Confere `X-Hub-Signature-256` (HMAC-SHA256 do corpo bruto com o app secret). */
export function isValidSignature(
  rawBody: Buffer | undefined,
  header: string | undefined,
  appSecret: string | undefined,
): boolean {
  if (!rawBody || !header || !appSecret || !header.startsWith('sha256=')) return false;
  const received = Buffer.from(header.slice('sha256='.length), 'hex');
  const expected = createHmac('sha256', appSecret).update(rawBody).digest();
  return received.length === expected.length && timingSafeEqual(received, expected);
}

/** Comparação de textos em tempo constante (verify token). */
export function safeEqual(a: string | undefined, b: string | undefined): boolean {
  if (a === undefined || b === undefined) return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export interface InboundEvent {
  kind: 'message';
  phoneNumberId: string;
  /** "+<wa_id>" */
  from: string;
  wamid: string;
  input: ChannelInput;
}

export interface StatusEvent {
  kind: 'status';
  phoneNumberId: string;
  wamid: string;
  status: Exclude<DeliveryStatus, 'PENDING'>;
  /** Momento do evento informado pela Meta. */
  at: Date;
  errors?: { code?: number; title?: string }[];
}

export type WebhookEvent = InboundEvent | StatusEvent;

interface WaMessage {
  id?: string;
  from?: string;
  type?: string;
  text?: { body?: string };
  interactive?: {
    type?: string;
    button_reply?: { id?: string; title?: string };
    list_reply?: { id?: string; title?: string };
  };
  button?: { text?: string; payload?: string };
  [media: string]: unknown;
}

interface WaStatus {
  id?: string;
  status?: string;
  timestamp?: string;
  errors?: { code?: number; title?: string }[];
}

interface WaPayload {
  object?: string;
  entry?: {
    changes?: {
      field?: string;
      value?: {
        metadata?: { phone_number_id?: string };
        messages?: WaMessage[];
        statuses?: WaStatus[];
      };
    }[];
  }[];
}

const MEDIA_TYPES = new Set(['audio', 'image', 'document', 'video', 'sticker']);
/** Sem mídia para baixar, mas o bot também não entende: recebem o aviso de mídia. */
const OTHER_UNSUPPORTED = new Set(['location', 'contacts', 'unsupported']);

const STATUS: Record<string, StatusEvent['status']> = {
  sent: 'SENT',
  delivered: 'DELIVERED',
  read: 'READ',
  failed: 'FAILED',
};

/** Converte uma mensagem recebida no formato dos canais. `null` = ignorar (ex.: reação). */
export function toChannelInput(message: WaMessage): ChannelInput | null {
  const type = message.type ?? '';
  if (type === 'text') {
    const text = message.text?.body?.trim();
    return text ? { kind: 'text', text } : null;
  }
  if (type === 'interactive') {
    const reply = message.interactive?.button_reply ?? message.interactive?.list_reply;
    if (!reply?.id) return null;
    return { kind: 'option', optionId: reply.id, title: reply.title ?? reply.id };
  }
  if (type === 'button') {
    // Botão de resposta rápida de template: chega como texto.
    const text = (message.button?.text ?? message.button?.payload)?.trim();
    return text ? { kind: 'text', text } : null;
  }
  if (MEDIA_TYPES.has(type)) {
    const media = message[type] as { id?: string; caption?: string } | undefined;
    return {
      kind: 'media',
      mediaType: type,
      mediaId: media?.id ?? message.id ?? '',
      ...(media?.caption && { caption: media.caption }),
    };
  }
  if (OTHER_UNSUPPORTED.has(type)) {
    return { kind: 'media', mediaType: type, mediaId: message.id ?? '' };
  }
  return null;
}

/** Eventos do corpo do webhook, na ordem em que vieram. */
export function parseWebhook(payload: unknown): WebhookEvent[] {
  const body = payload as WaPayload | null;
  if (body?.object !== 'whatsapp_business_account') return [];
  const events: WebhookEvent[] = [];
  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== 'messages') continue;
      const value = change.value;
      const phoneNumberId = value?.metadata?.phone_number_id;
      if (!phoneNumberId) continue;
      for (const message of value?.messages ?? []) {
        const input = toChannelInput(message);
        if (!input || !message.id || !message.from) continue;
        events.push({
          kind: 'message',
          phoneNumberId,
          from: `+${message.from}`,
          wamid: message.id,
          input,
        });
      }
      for (const status of value?.statuses ?? []) {
        const mapped = status.status ? STATUS[status.status] : undefined;
        if (!mapped || !status.id) continue;
        const seconds = Number(status.timestamp);
        events.push({
          kind: 'status',
          phoneNumberId,
          wamid: status.id,
          status: mapped,
          at: Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000) : new Date(),
          ...(status.errors && { errors: status.errors }),
        });
      }
    }
  }
  return events;
}
