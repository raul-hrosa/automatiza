import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OutboundContent } from '@rhrosa/contracts';
import type { BasePrismaClient, SenderType } from '@rhrosa/database';
import { ChannelRegistry } from '../channels/channel-registry.js';
import { TenantContext } from '../common/context/tenant-context.service.js';
import { ChannelSendError, type OutboundTarget } from '../channels/channel.types.js';
import { PRISMA } from '../database/database.module.js';
import type { TenantTx } from '../database/types.js';
import { outboundRow } from './message-format.js';

export interface Sender {
  type: Exclude<SenderType, 'CONTACT'>;
  userId?: string;
}

const RETRY_DELAYS_MS = [500, 2_000, 5_000];

/**
 * Saída única para bot, atendente e sistema (spec 4.3): grava a mensagem como PENDING,
 * chama o canal e atualiza o status. Mensagens SYSTEM não vão ao canal (só aparecem no painel).
 */
@Injectable()
export class OutboundMessageService {
  private readonly logger = new Logger(OutboundMessageService.name);
  /** Esperas entre tentativas; os testes trocam por zero. */
  retryDelaysMs = RETRY_DELAYS_MS;

  constructor(
    @Inject(PRISMA) private readonly prisma: BasePrismaClient,
    private readonly channels: ChannelRegistry,
    private readonly tenant: TenantContext,
  ) {}

  /** Grava dentro de uma transação já aberta. Depois do commit, chame `dispatch`. */
  async record(
    tx: TenantTx,
    conversationId: string,
    content: OutboundContent,
    sender: Sender,
  ): Promise<string> {
    const row = outboundRow(content);
    const message = await tx.message.create({
      data: {
        tenantId: this.tenant.tenantId!,
        conversationId,
        direction: 'OUTBOUND',
        senderType: sender.type,
        senderUserId: sender.userId ?? null,
        messageType: row.messageType,
        content: row.content,
        payload: row.payload,
        deliveryStatus: sender.type === 'SYSTEM' ? 'SENT' : 'PENDING',
      },
      select: { id: true },
    });
    await tx.conversation.update({
      where: { id: conversationId },
      data: { lastMessageAt: new Date() },
    });
    return message.id;
  }

  /** Envia pelo canal as mensagens gravadas, na ordem. Uma falha não impede as seguintes. */
  async dispatch(messageIds: string[]): Promise<void> {
    for (const id of messageIds) await this.dispatchOne(id);
  }

  private async dispatchOne(messageId: string): Promise<void> {
    // Client sem escopo: pode rodar fora da requisição. O id vem de uma gravação nossa.
    const message = await this.prisma.message.findUniqueOrThrow({
      where: { id: messageId },
      include: { conversation: { include: { contact: true, channelAccount: true } } },
    });
    if (message.deliveryStatus !== 'PENDING') return;
    const { conversation } = message;
    const target: OutboundTarget = {
      tenantId: message.tenantId,
      conversationId: conversation.id,
      channelAccountId: conversation.channelAccountId,
      channelExternalId: conversation.channelAccount.externalId,
      channelConfig: conversation.channelAccount.config,
      contactPhone: conversation.contact.phone,
    };
    const adapter = this.channels.get(conversation.channelAccount.channelType);
    const content = message.payload as OutboundContent;

    for (let attempt = 0; ; attempt++) {
      try {
        const result = await adapter.send(target, content);
        await this.prisma.message.update({
          where: { id: messageId },
          data: { deliveryStatus: 'SENT', externalId: result.externalId ?? null },
        });
        return;
      } catch (error) {
        const retryable = error instanceof ChannelSendError && error.retryable;
        if (retryable && attempt < this.retryDelaysMs.length) {
          await new Promise((r) => setTimeout(r, this.retryDelaysMs[attempt]));
          continue;
        }
        this.logger.error(
          { err: error, messageId, tenantId: message.tenantId },
          'Falha ao enviar mensagem pelo canal',
        );
        await this.prisma.message.update({
          where: { id: messageId },
          data: { deliveryStatus: 'FAILED' },
        });
        return;
      }
    }
  }
}
