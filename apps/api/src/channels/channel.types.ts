import type { InboundInput, OutboundContent } from '@rhrosa/contracts';
import type { ChannelType } from '@rhrosa/database';

/** Destino de um envio: o suficiente para qualquer canal falar com o contato. */
export interface OutboundTarget {
  tenantId: string;
  conversationId: string;
  channelAccountId: string;
  channelExternalId: string;
  channelConfig: unknown;
  contactPhone: string;
}

export interface SendResult {
  /** ID no provedor (wamid no WhatsApp). */
  externalId?: string;
}

/** Contrato de canal (spec 4.2). Cada canal registra um adaptador. */
export interface ChannelAdapter {
  readonly type: ChannelType;
  send(target: OutboundTarget, content: OutboundContent): Promise<SendResult>;
}

/** Erro de envio: `retryable` diz se vale tentar de novo (spec 4.5, falhas). */
export class ChannelSendError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'ChannelSendError';
  }
}

/** Mídia recebida (áudio, imagem, documento): o motor não interpreta, só o runner responde. */
export interface MediaInput {
  kind: 'media';
  mediaType: string;
  mediaId: string;
  caption?: string;
}

export type ChannelInput = InboundInput | MediaInput;

export const CHANNEL_ADAPTERS = Symbol('CHANNEL_ADAPTERS');
