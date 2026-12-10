import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  ERROR_CODES,
  type ConversationDetail,
  type ConversationPage,
  type ConversationState,
  type ConversationSummary,
  type ListConversationsQuery,
  type ListMessagesQuery,
  type MessageList,
  type SendMessageResponse,
} from '@rhrosa/contracts';
import type { TenantScopedClient } from '@rhrosa/database';
import { CORE_STATES } from '@rhrosa/engine';
import { AutomationRunner } from '../../automation/runner.service.js';
import type { AuthInfo } from '../../auth/auth.types.js';
import { AppError } from '../../common/errors/app-error.js';
import { notFound } from '../../common/validation/id.pipe.js';
import { TENANT_PRISMA } from '../../database/database.module.js';
import type { TenantTx } from '../../database/types.js';
import { OutboundMessageService } from '../../messaging/outbound.service.js';
import {
  contactAppointmentInclude,
  conversationInclude,
  conversationStateInclude,
  iso,
  isoOrNull,
  messageInclude,
  paginate,
  toContactAppointment,
  toConversationListItem,
  toConversationState,
  toMessage,
} from '../views.js';

/** Janela de atendimento do WhatsApp: texto livre só até 24h após a última mensagem do contato. */
const WHATSAPP_WINDOW_MS = 24 * 60 * 60_000;
const TX_OPTIONS = { timeout: 15_000, maxWait: 10_000 };

const conversationNotFound = () => notFound('Conversa');
const closedConflict = () =>
  new AppError(ERROR_CODES.CONFLICT, 'A conversa está encerrada', HttpStatus.CONFLICT);

type Actor = Pick<AuthInfo, 'userId' | 'name' | 'tenantId'>;

/** Conversas e mensagens do painel (spec 7.3). */
@Injectable()
export class ConversationsService {
  constructor(
    @Inject(TENANT_PRISMA) private readonly prisma: TenantScopedClient,
    private readonly outbound: OutboundMessageService,
    private readonly runner: AutomationRunner,
  ) {}

  async list(query: ListConversationsQuery): Promise<ConversationPage> {
    const where = { status: query.status, mode: query.mode };
    const cursor = query.cursor && (await this.exists(query.cursor)) ? query.cursor : undefined;
    const rows = await this.prisma.conversation.findMany({
      where,
      include: conversationInclude,
      orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const { page, nextCursor } = paginate(rows, query.limit);
    return { items: page.map(toConversationListItem), nextCursor };
  }

  async summary(): Promise<ConversationSummary> {
    const [open, waitingHuman] = await Promise.all([
      this.prisma.conversation.count({ where: { status: 'OPEN' } }),
      this.prisma.conversation.count({ where: { status: 'OPEN', mode: 'HUMAN' } }),
    ]);
    return { open, waitingHuman };
  }

  async detail(id: string): Promise<ConversationDetail> {
    const c = await this.prisma.conversation.findUnique({
      where: { id },
      include: conversationInclude,
    });
    if (!c) throw conversationNotFound();
    const appointments = await this.prisma.appointment.findMany({
      where: { contactId: c.contactId },
      include: contactAppointmentInclude,
      orderBy: { scheduledAt: 'desc' },
      take: 10,
    });
    const windowEnds =
      c.channelAccount.channelType === 'WHATSAPP_CLOUD'
        ? c.lastInboundAt && new Date(c.lastInboundAt.getTime() + WHATSAPP_WINDOW_MS)
        : null;
    return {
      ...toConversationListItem(c),
      contact: {
        id: c.contact.id,
        name: c.contact.name,
        phone: c.contact.phone,
        email: c.contact.email,
      },
      lastInboundAt: isoOrNull(c.lastInboundAt),
      replyWindowEndsAt: windowEnds ? iso(windowEnds) : null,
      appointments: appointments.map(toContactAppointment),
    };
  }

  async messages(id: string, query: ListMessagesQuery): Promise<MessageList> {
    if (!(await this.exists(id))) throw conversationNotFound();
    if (query.after) {
      const cursor = await this.prisma.message.findFirst({
        where: { id: query.after, conversationId: id },
        select: { seq: true },
      });
      if (!cursor) {
        throw new AppError(ERROR_CODES.VALIDATION_FAILED, 'Cursor de mensagens inválido', 400);
      }
      const rows = await this.prisma.message.findMany({
        where: { conversationId: id, seq: { gt: cursor.seq } },
        include: messageInclude,
        orderBy: { seq: 'asc' },
        take: query.limit,
      });
      return { items: rows.map(toMessage) };
    }
    const rows = await this.prisma.message.findMany({
      where: { conversationId: id },
      include: messageInclude,
      orderBy: { seq: 'desc' },
      take: query.limit,
    });
    return { items: rows.reverse().map(toMessage) };
  }

  /** Atendente envia texto. Em BOT, assume a conversa antes (spec 7.3 e regra 4 da seção 9). */
  async send(id: string, text: string, actor: Actor): Promise<SendMessageResponse> {
    const messageId = await this.prisma.$transaction(async (tx) => {
      const c = await this.lock(tx, id, actor.tenantId!);
      if (c.status === 'CLOSED') throw closedConflict();
      if (
        c.channelAccount.channelType === 'WHATSAPP_CLOUD' &&
        (!c.lastInboundAt || Date.now() - c.lastInboundAt.getTime() > WHATSAPP_WINDOW_MS)
      ) {
        throw new AppError(
          ERROR_CODES.WINDOW_CLOSED,
          'Sem mensagem do contato há mais de 24h: só é possível enviar template',
          HttpStatus.CONFLICT,
        );
      }
      if (c.mode === 'BOT' || !c.assignedUserId) await this.takeOver(tx, c, actor);
      return this.outbound.record(
        tx,
        id,
        { type: 'text', text },
        {
          type: 'HUMAN',
          userId: actor.userId,
        },
      );
    }, TX_OPTIONS);
    await this.outbound.dispatch([messageId]);
    const message = await this.prisma.message.findUniqueOrThrow({
      where: { id: messageId },
      include: messageInclude,
    });
    return { message: toMessage(message), conversation: await this.state(id) };
  }

  /** HUMAN: o atendente assume. BOT: devolve ao bot, que reinicia pelo menu (spec 5.5). */
  async setMode(id: string, mode: 'BOT' | 'HUMAN', actor: Actor): Promise<ConversationState> {
    if (mode === 'HUMAN') {
      await this.prisma.$transaction(async (tx) => {
        const c = await this.lock(tx, id, actor.tenantId!);
        if (c.status === 'CLOSED') throw closedConflict();
        if (c.mode === 'HUMAN' && c.assignedUserId === actor.userId) return;
        await this.takeOver(tx, c, actor);
      }, TX_OPTIONS);
    } else {
      const c = await this.prisma.conversation.findUnique({ where: { id } });
      if (!c) throw conversationNotFound();
      if (c.status === 'CLOSED') throw closedConflict();
      await this.runner.handback(id, actor.userId);
    }
    return this.state(id);
  }

  async close(id: string, actor: Actor): Promise<ConversationState> {
    if (!(await this.exists(id))) throw conversationNotFound();
    await this.runner.close(id, {
      userId: actor.userId,
      note: `Conversa encerrada por ${actor.name}.`,
    });
    return this.state(id);
  }

  /**
   * Passa a conversa para o atendente: modo HUMAN, atribuição e mensagem SYSTEM.
   * A execução ativa vai para HUMAN_HANDOFF, como na transferência pelo bot, para o
   * funil registrar onde o fluxo parou.
   */
  private async takeOver(
    tx: TenantTx,
    c: { id: string; handedOffAt: Date | null },
    actor: Actor,
  ): Promise<void> {
    const now = new Date();
    const execution = await tx.automationExecution.findFirst({
      where: { conversationId: c.id, status: 'ACTIVE' },
    });
    if (execution) {
      await tx.automationEvent.create({
        data: {
          tenantId: actor.tenantId!,
          executionId: execution.id,
          conversationId: c.id,
          fromStep: execution.currentStep,
          toStep: CORE_STATES.HUMAN_HANDOFF,
          reason: 'HANDOFF',
        },
      });
      await tx.automationExecution.update({
        where: { id: execution.id },
        data: { currentStep: CORE_STATES.HUMAN_HANDOFF, status: 'COMPLETED' },
      });
    }
    await tx.conversation.update({
      where: { id: c.id },
      data: { mode: 'HUMAN', handedOffAt: c.handedOffAt ?? now, assignedUserId: actor.userId },
    });
    await this.outbound.record(
      tx,
      c.id,
      { type: 'text', text: `Atendimento assumido por ${actor.name}` },
      { type: 'SYSTEM', userId: actor.userId },
    );
  }

  /** Trava a conversa (uma ação por vez, como no runner) e a devolve. 404 se não for do tenant. */
  private async lock(tx: TenantTx, id: string, tenantId: string) {
    await tx.$queryRaw`SELECT id FROM conversations
      WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE`;
    const c = await tx.conversation.findUnique({
      where: { id },
      include: { channelAccount: { select: { channelType: true } } },
    });
    if (!c) throw conversationNotFound();
    return c;
  }

  private async state(id: string): Promise<ConversationState> {
    const c = await this.prisma.conversation.findUniqueOrThrow({
      where: { id },
      include: conversationStateInclude,
    });
    return toConversationState(c);
  }

  private async exists(id: string): Promise<boolean> {
    return (await this.prisma.conversation.count({ where: { id } })) > 0;
  }
}
