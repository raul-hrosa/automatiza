import { Inject, Injectable } from '@nestjs/common';
import type { OutboundContent } from '@rhrosa/contracts';
import { ENV, type Env } from '../../config/env.js';
import { decryptSecret } from '../channel-secrets.js';
import {
  ChannelSendError,
  type ChannelAdapter,
  type OutboundTarget,
  type SendResult,
} from '../channel.types.js';
import { parseWhatsAppConfig, toWhatsAppMessage } from './whatsapp.payload.js';

export const GRAPH_API_URL = 'https://graph.facebook.com';
const TIMEOUT_MS = 10_000;

/**
 * Códigos da Meta que indicam falha temporária mesmo com HTTP 4xx
 * (limites de taxa e indisponibilidade). Os demais 4xx são definitivos.
 */
const RETRYABLE_META_CODES = new Set([4, 80007, 130429, 131000, 131016, 131056, 133004]);

interface GraphError {
  error?: { message?: string; code?: number; error_subcode?: number; fbtrace_id?: string };
}

interface GraphSendResponse {
  messages?: { id: string }[];
}

/** Envio pela WhatsApp Cloud API (spec 4.5): `POST /{phone_number_id}/messages`. */
@Injectable()
export class WhatsAppCloudChannel implements ChannelAdapter {
  readonly type = 'WHATSAPP_CLOUD' as const;

  constructor(@Inject(ENV) private readonly env: Env) {}

  async send(target: OutboundTarget, content: OutboundContent): Promise<SendResult> {
    const config = parseWhatsAppConfig(target.channelConfig);
    const phoneNumberId = config.phoneNumberId ?? target.channelExternalId;
    const token = this.accessToken(config.accessTokenEnc);
    const url = `${GRAPH_API_URL}/${this.env.WHATSAPP_API_VERSION}/${phoneNumberId}/messages`;
    // O contato é gravado como "+<wa_id>"; a Meta espera só os dígitos.
    const to = target.contactPhone.replace(/^\+/, '');

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(toWhatsAppMessage(to, content)),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      // Rede, DNS ou tempo esgotado: vale tentar de novo.
      const reason = error instanceof Error ? error.name : 'erro desconhecido';
      throw new ChannelSendError(`WhatsApp indisponível (${reason})`, true);
    }

    const body = (await response.json().catch(() => ({}))) as GraphError & GraphSendResponse;
    if (!response.ok) throw this.toError(response.status, body, token);

    const wamid = body.messages?.[0]?.id;
    if (!wamid) throw new ChannelSendError('WhatsApp não devolveu o id da mensagem', false);
    return { externalId: wamid };
  }

  /**
   * Token do número: o do ChannelAccount (criptografado). Fora de produção, sem token
   * gravado, usa WHATSAPP_ACCESS_TOKEN do ambiente (número de teste da Meta).
   */
  private accessToken(sealed: string | undefined): string {
    if (sealed) {
      const key = this.env.CHANNEL_SECRETS_KEY;
      if (!key) throw new ChannelSendError('CHANNEL_SECRETS_KEY não configurada', false);
      try {
        return decryptSecret(sealed, key);
      } catch {
        throw new ChannelSendError('Token do canal não pôde ser descriptografado', false);
      }
    }
    if (this.env.NODE_ENV !== 'production' && this.env.WHATSAPP_ACCESS_TOKEN) {
      return this.env.WHATSAPP_ACCESS_TOKEN;
    }
    throw new ChannelSendError('Canal WhatsApp sem token de acesso', false);
  }

  private toError(status: number, body: GraphError, token: string): ChannelSendError {
    const code = body.error?.code;
    const retryable =
      status === 429 || status >= 500 || (code !== undefined && RETRYABLE_META_CODES.has(code));
    // A mensagem da Meta não costuma trazer o token, mas não arriscamos: ele nunca vai ao log.
    const detail = (body.error?.message ?? 'sem detalhe').split(token).join('***').slice(0, 300);
    const trace = body.error?.fbtrace_id ? ` fbtrace_id=${body.error.fbtrace_id}` : '';
    return new ChannelSendError(
      `WhatsApp recusou o envio (HTTP ${status}, código ${code ?? '?'}): ${detail}${trace}`,
      retryable,
    );
  }
}
