import { Inject, Injectable, Logger } from '@nestjs/common';
import type { BasePrismaClient, TenantScopedClient } from '@rhrosa/database';
import { Prisma } from '@rhrosa/database';
import { AutomationRunner } from '../automation/runner.service.js';
import type { ChannelInput } from '../channels/channel.types.js';
import { TenantContext } from '../common/context/tenant-context.service.js';
import { PRISMA, TENANT_PRISMA } from '../database/database.module.js';
import { inboundRow } from './message-format.js';

export interface InboundMessage {
  channelAccountId: string;
  /** Telefone do contato, como o canal entrega (E.164 sem formatação). */
  from: string;
  input: ChannelInput;
  /** ID no provedor (wamid). Torna o recebimento idempotente. */
  externalId?: string;
}

export interface ReceiveResult {
  tenantId: string;
  conversationId: string;
  messageId: string | null;
  duplicate: boolean;
  /** Termina quando o bot respondeu. Os canais não esperam; os testes sim. */
  processed: Promise<void>;
}

const isUniqueViolation = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

/** Porta de entrada de todos os canais (spec 4.3). */
@Injectable()
export class InboundMessageService {
  private readonly logger = new Logger(InboundMessageService.name);
  /** Fila por conversa: mensagens rápidas do mesmo contato são processadas em ordem. */
  private readonly queues = new Map<string, Promise<void>>();

  constructor(
    @Inject(PRISMA) private readonly base: BasePrismaClient,
    @Inject(TENANT_PRISMA) private readonly prisma: TenantScopedClient,
    private readonly tenant: TenantContext,
    private readonly runner: AutomationRunner,
  ) {}

  async receive(message: InboundMessage): Promise<ReceiveResult> {
    const account = await this.base.channelAccount.findUniqueOrThrow({
      where: { id: message.channelAccountId },
      select: { tenantId: true, active: true },
    });
    if (!account.active) throw new Error('Canal inativo');
    const tenantId = account.tenantId;

    const saved = await this.tenant.run(tenantId, () => this.save(message));
    const processed =
      saved.mode === 'BOT' && saved.messageId
        ? this.enqueue(saved.conversationId, () =>
            this.tenant.run(tenantId, () =>
              this.runner.handle(saved.conversationId, message.input),
            ),
          )
        : Promise.resolve();
    return { tenantId, ...saved, duplicate: saved.messageId === null, processed };
  }

  private async save(message: InboundMessage) {
    const contact = await this.prisma.contact.upsert({
      where: { tenantId_phone: { tenantId: this.tenant.tenantId!, phone: message.from } },
      create: { tenantId: this.tenant.tenantId!, phone: message.from },
      update: {},
    });
    const conversation = await this.openConversation(contact.id, message.channelAccountId);
    const row = inboundRow(message.input);
    const now = new Date();
    let messageId: string | null = null;
    try {
      const created = await this.prisma.message.create({
        data: {
          tenantId: this.tenant.tenantId!,
          conversationId: conversation.id,
          direction: 'INBOUND',
          senderType: 'CONTACT',
          messageType: row.messageType,
          content: row.content,
          payload: row.payload,
          externalId: message.externalId ?? null,
          deliveryStatus: 'DELIVERED',
        },
        select: { id: true },
      });
      messageId = created.id;
      await this.prisma.conversation.update({
        where: { id: conversation.id },
        data: { lastMessageAt: now, lastInboundAt: now },
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // Mesmo external_id já recebido (reentrega do webhook): ignora.
    }
    return { conversationId: conversation.id, mode: conversation.mode, messageId };
  }

  /** Conversa aberta do contato neste canal; cria se não houver (spec 5.5, conversa encerrada). */
  private async openConversation(contactId: string, channelAccountId: string) {
    const where = { contactId, channelAccountId, status: 'OPEN' as const };
    const existing = await this.prisma.conversation.findFirst({ where });
    if (existing) return existing;
    try {
      return await this.prisma.conversation.create({
        data: { tenantId: this.tenant.tenantId!, contactId, channelAccountId },
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      return this.prisma.conversation.findFirstOrThrow({ where });
    }
  }

  private enqueue(conversationId: string, task: () => Promise<void>): Promise<void> {
    const previous = this.queues.get(conversationId) ?? Promise.resolve();
    const next = previous
      .then(task)
      .catch((err) => this.logger.error({ err, conversationId }, 'Falha ao processar mensagem'))
      .finally(() => {
        if (this.queues.get(conversationId) === next) this.queues.delete(conversationId);
      });
    this.queues.set(conversationId, next);
    return next;
  }
}
