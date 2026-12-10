import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OutboundContent } from '@rhrosa/contracts';
import {
  handback as engineHandback,
  initialContext,
  INITIAL_STATE,
  isTerminal,
  step,
  type FlowContext,
  type StepResult,
} from '@rhrosa/engine';
import type { EventReason, TenantScopedClient } from '@rhrosa/database';
import type { ChannelInput } from '../channels/channel.types.js';
import { TenantContext } from '../common/context/tenant-context.service.js';
import { TENANT_PRISMA } from '../database/database.module.js';
import type { TenantTx } from '../database/types.js';
import { mergeReplies } from '../messaging/message-format.js';
import { OutboundMessageService } from '../messaging/outbound.service.js';
import { availabilityPort, bookingPort, catalogPort } from './ports.js';
import { loadTenant, type LoadedTenant } from './tenant-loader.js';

const FLOW_KEY = 'core_v1';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TX_OPTIONS = { timeout: 15_000, maxWait: 10_000 };

type Execution = { id: string; currentStep: string; context: unknown };

/**
 * Aplica o motor a uma conversa (spec 5.1): trava a conversa, carrega a execução,
 * chama o engine, aplica as ações e grava as respostas na mesma transação.
 * O envio pelo canal acontece depois do commit.
 */
@Injectable()
export class AutomationRunner {
  private readonly logger = new Logger(AutomationRunner.name);

  constructor(
    @Inject(TENANT_PRISMA) private readonly prisma: TenantScopedClient,
    private readonly outbound: OutboundMessageService,
    private readonly tenant: TenantContext,
  ) {}

  private tenantId(): string {
    const id = this.tenant.tenantId;
    if (!id) throw new Error('AutomationRunner sem tenant no contexto');
    return id;
  }

  private async lock(tx: TenantTx, conversationId: string) {
    await tx.$queryRaw`SELECT id FROM conversations
      WHERE id = ${conversationId}::uuid AND tenant_id = ${this.tenantId()}::uuid FOR UPDATE`;
    return tx.conversation.findUniqueOrThrow({
      where: { id: conversationId },
      include: { contact: true },
    });
  }

  /** Processa uma mensagem do contato. Não faz nada se a conversa estiver com humano ou encerrada. */
  async handle(conversationId: string, input: ChannelInput, now = new Date()): Promise<void> {
    let ids: string[];
    try {
      ids = await this.prisma.$transaction(
        (tx) => this.handleInTx(tx, conversationId, input, now),
        TX_OPTIONS,
      );
    } catch (error) {
      this.logger.error({ err: error, conversationId }, 'Falha no motor; transferindo para humano');
      ids = await this.fail(conversationId);
    }
    await this.outbound.dispatch(ids);
  }

  private async handleInTx(
    tx: TenantTx,
    conversationId: string,
    input: ChannelInput,
    now: Date,
  ): Promise<string[]> {
    const conversation = await this.lock(tx, conversationId);
    if (conversation.status !== 'OPEN' || conversation.mode !== 'BOT') return [];
    const loaded = await loadTenant(tx, this.tenantId());

    if (input.kind === 'media') {
      return [
        await this.reply(tx, conversationId, {
          type: 'text',
          text: loaded.info.messages.unsupportedMedia,
        }),
      ];
    }

    let execution: Execution | null = await tx.automationExecution.findFirst({
      where: { conversationId, status: 'ACTIVE' },
    });
    let expired = false;
    if (execution && (await this.isExpired(tx, execution.id, now))) {
      await tx.automationExecution.update({
        where: { id: execution.id },
        data: { status: 'EXPIRED' },
      });
      execution = null;
      expired = true;
    }
    execution ??= await this.startExecution(
      tx,
      conversationId,
      loaded,
      now,
      initialContext(expired ? 'expired' : undefined),
      expired ? 'EXPIRED' : 'INPUT',
    );

    const result = await step({
      state: execution.currentStep,
      context: execution.context as FlowContext,
      input,
      now,
      tenant: loaded.info,
      contact: { name: conversation.contact.name },
      deps: {
        catalog: catalogPort(tx),
        availability: availabilityPort(tx, loaded.rules),
        booking: bookingPort(tx, loaded.rules, {
          tenantId: this.tenantId(),
          contactId: conversation.contactId,
          conversationId,
          now,
        }),
      },
    });

    await this.apply(tx, {
      conversationId,
      contactId: conversation.contactId,
      execution,
      result,
      loaded,
      now,
    });
    return this.replyAll(tx, conversationId, result.replies);
  }

  private async isExpired(tx: TenantTx, executionId: string, now: Date) {
    const e = await tx.automationExecution.findUniqueOrThrow({
      where: { id: executionId },
      select: { expiresAt: true },
    });
    return e.expiresAt <= now;
  }

  private async startExecution(
    tx: TenantTx,
    conversationId: string,
    loaded: LoadedTenant,
    now: Date,
    context: FlowContext,
    reason: EventReason,
  ): Promise<Execution> {
    const flow = await tx.automationFlow.findFirstOrThrow({
      where: { key: FLOW_KEY, active: true },
    });
    const execution = await tx.automationExecution.create({
      data: {
        tenantId: this.tenantId(),
        flowId: flow.id,
        conversationId,
        currentStep: INITIAL_STATE,
        context: context as object,
        expiresAt: new Date(now.getTime() + loaded.inactivityTimeoutMinutes * 60_000),
      },
    });
    await tx.automationEvent.create({
      data: {
        tenantId: this.tenantId(),
        executionId: execution.id,
        conversationId,
        fromStep: null,
        toStep: INITIAL_STATE,
        reason,
      },
    });
    return execution;
  }

  private async apply(
    tx: TenantTx,
    a: {
      conversationId: string;
      contactId: string;
      execution: Execution;
      result: StepResult;
      loaded: LoadedTenant;
      now: Date;
    },
  ) {
    const { conversationId, result, now } = a;
    let execution = a.execution;
    let reason: EventReason = 'INPUT';

    for (const action of result.actions) {
      switch (action.type) {
        case 'SET_CONTACT_NAME':
          await tx.contact.update({ where: { id: a.contactId }, data: { name: action.name } });
          break;
        case 'OUTCOME':
          await tx.conversationOutcome.create({
            data: {
              tenantId: this.tenantId(),
              conversationId,
              executionId: execution.id,
              moduleKey: action.moduleKey,
              type: action.outcomeType,
              refId: action.refId && UUID.test(action.refId) ? action.refId : null,
            },
          });
          break;
        case 'HANDOFF':
          reason = 'HANDOFF';
          await tx.conversation.update({
            where: { id: conversationId },
            data: { mode: 'HUMAN', handedOffAt: now },
          });
          break;
        case 'CLOSE':
          await tx.conversation.update({
            where: { id: conversationId },
            data: { status: 'CLOSED', closedAt: now },
          });
          break;
        case 'RESTART': {
          await tx.automationExecution.update({
            where: { id: execution.id },
            data: { status: 'COMPLETED' },
          });
          reason = 'GLOBAL_COMMAND';
          execution = await this.startExecution(tx, conversationId, a.loaded, now, {}, 'INPUT');
          break;
        }
      }
    }

    if (result.state !== execution.currentStep) {
      await tx.automationEvent.create({
        data: {
          tenantId: this.tenantId(),
          executionId: execution.id,
          conversationId,
          fromStep: execution.currentStep,
          toStep: result.state,
          reason,
        },
      });
    }
    await tx.automationExecution.update({
      where: { id: execution.id },
      data: {
        currentStep: result.state,
        context: result.context as object,
        status: isTerminal(result.state) ? 'COMPLETED' : 'ACTIVE',
        expiresAt: new Date(now.getTime() + a.loaded.inactivityTimeoutMinutes * 60_000),
      },
    });
  }

  private reply(tx: TenantTx, conversationId: string, content: OutboundContent) {
    return this.outbound.record(tx, conversationId, content, { type: 'BOT' });
  }

  private async replyAll(tx: TenantTx, conversationId: string, replies: OutboundContent[]) {
    const ids: string[] = [];
    for (const r of mergeReplies(replies)) ids.push(await this.reply(tx, conversationId, r));
    return ids;
  }

  /** Erro inesperado (spec 5.5): execução FAILED, aviso ao contato e conversa para humano. */
  private async fail(conversationId: string): Promise<string[]> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const conversation = await this.lock(tx, conversationId);
        const loaded = await loadTenant(tx, this.tenantId());
        await tx.automationExecution.updateMany({
          where: { conversationId, status: 'ACTIVE' },
          data: { status: 'FAILED' },
        });
        if (conversation.status !== 'OPEN') return [];
        await tx.conversation.update({
          where: { id: conversationId },
          data: { mode: 'HUMAN', handedOffAt: new Date() },
        });
        return [
          await this.reply(tx, conversationId, { type: 'text', text: loaded.info.messages.error }),
        ];
      }, TX_OPTIONS);
    } catch (error) {
      this.logger.error({ err: error, conversationId }, 'Falha ao registrar erro do motor');
      return [];
    }
  }

  /**
   * Atendente devolve a conversa ao bot (spec 5.5): cancela a execução anterior,
   * começa outra no menu e envia "Voltei! Como posso ajudar?".
   */
  async handback(conversationId: string, userId?: string, now = new Date()): Promise<void> {
    const ids = await this.prisma.$transaction(async (tx) => {
      const conversation = await this.lock(tx, conversationId);
      if (conversation.status !== 'OPEN' || conversation.mode === 'BOT') return [];
      const loaded = await loadTenant(tx, this.tenantId());
      await tx.automationExecution.updateMany({
        where: { conversationId, status: 'ACTIVE' },
        data: { status: 'CANCELLED' },
      });
      await tx.conversation.update({
        where: { id: conversationId },
        data: { mode: 'BOT', assignedUserId: null },
      });
      const system = await this.outbound.record(
        tx,
        conversationId,
        { type: 'text', text: 'Conversa devolvida ao bot.' },
        { type: 'SYSTEM', userId },
      );
      const execution = await this.startExecution(tx, conversationId, loaded, now, {}, 'HANDBACK');
      const result = await engineHandback({
        now,
        tenant: loaded.info,
        contact: { name: conversation.contact.name },
        deps: {
          catalog: catalogPort(tx),
          availability: availabilityPort(tx, loaded.rules),
          booking: bookingPort(tx, loaded.rules, {
            tenantId: this.tenantId(),
            contactId: conversation.contactId,
            conversationId,
            now,
          }),
        },
      });
      await tx.automationExecution.update({
        where: { id: execution.id },
        data: { currentStep: result.state, context: result.context as object },
      });
      return [system, ...(await this.replyAll(tx, conversationId, result.replies))];
    }, TX_OPTIONS);
    await this.outbound.dispatch(ids);
  }

  /** Encerra a conversa e cancela a execução (painel, "reiniciar" do simulador). */
  async close(conversationId: string, by: { userId?: string; note?: string } = {}): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const conversation = await this.lock(tx, conversationId);
      if (conversation.status === 'CLOSED') return;
      await tx.automationExecution.updateMany({
        where: { conversationId, status: 'ACTIVE' },
        data: { status: 'CANCELLED' },
      });
      await tx.conversation.update({
        where: { id: conversationId },
        data: { status: 'CLOSED', closedAt: new Date() },
      });
      await this.outbound.record(
        tx,
        conversationId,
        { type: 'text', text: by.note ?? 'Conversa encerrada.' },
        { type: 'SYSTEM', userId: by.userId },
      );
    }, TX_OPTIONS);
  }
}
