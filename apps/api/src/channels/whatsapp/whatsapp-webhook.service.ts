import { Inject, Injectable, Logger } from '@nestjs/common';
import type { BasePrismaClient, DeliveryStatus } from '@rhrosa/database';
import { PRISMA } from '../../database/database.module.js';
import { InboundMessageService } from '../../messaging/inbound.service.js';
import { countDelivery, usagePeriod } from '../../usage/usage-meter.js';
import { parseWebhook, type InboundEvent, type StatusEvent } from './whatsapp.webhook.js';

/** Ordem dos status: um evento atrasado não faz o status voltar (READ não vira DELIVERED). */
const RANK: Record<DeliveryStatus, number> = {
  PENDING: 0,
  SENT: 1,
  FAILED: 1,
  DELIVERED: 2,
  READ: 3,
};

const isDelivered = (s: DeliveryStatus) => s === 'DELIVERED' || s === 'READ';

/** Pode trocar `from` por `to`? FAILED só substitui PENDING/SENT; nada substitui READ. */
export function canTransition(from: DeliveryStatus, to: DeliveryStatus): boolean {
  if (from === to) return false;
  if (to === 'FAILED') return from === 'PENDING' || from === 'SENT';
  return RANK[to] > RANK[from];
}

interface Account {
  id: string;
  tenantId: string;
  timezone: string;
}

/**
 * Processa o corpo do webhook já autenticado (spec 4.5): mensagens vão para o
 * InboundMessageService; status atualizam a mensagem e o UsageCounter.
 * Usa o client sem escopo (não há empresa no contexto), sempre filtrando pelo tenant do canal.
 */
@Injectable()
export class WhatsAppWebhookService {
  private readonly logger = new Logger(WhatsAppWebhookService.name);
  private readonly inFlight = new Set<Promise<unknown>>();
  /**
   * Espera antes de procurar de novo um status cujo wamid ainda não foi gravado:
   * a Meta pode avisar `sent` antes de o envio terminar de gravar o externalId.
   */
  statusRetryDelayMs = 1_500;

  constructor(
    @Inject(PRISMA) private readonly prisma: BasePrismaClient,
    private readonly inbound: InboundMessageService,
  ) {}

  /** Agenda o processamento sem bloquear quem chamou. Erros vão só para o log. */
  enqueue(payload: unknown): void {
    this.track(
      this.handle(payload).catch((err) =>
        this.logger.error({ err }, 'Falha ao processar webhook do WhatsApp'),
      ),
    );
  }

  /** Termina quando todo o trabalho em andamento (inclusive a resposta do bot) acabar. */
  async drain(): Promise<void> {
    while (this.inFlight.size > 0) await Promise.allSettled([...this.inFlight]);
  }

  async handle(payload: unknown): Promise<void> {
    const accounts = new Map<string, Account | null>();
    for (const event of parseWebhook(payload)) {
      let account = accounts.get(event.phoneNumberId);
      if (account === undefined) {
        account = await this.findAccount(event.phoneNumberId);
        accounts.set(event.phoneNumberId, account);
      }
      if (!account) {
        this.logger.warn(
          { phoneNumberId: event.phoneNumberId },
          'Webhook do WhatsApp para número sem canal ativo; ignorado',
        );
        continue;
      }
      try {
        if (event.kind === 'message') await this.onMessage(account, event);
        else await this.onStatus(account, event);
      } catch (err) {
        // Um evento com problema não impede os seguintes do mesmo lote.
        this.logger.error(
          { err, wamid: event.wamid, tenantId: account.tenantId },
          'Falha ao processar evento do WhatsApp',
        );
      }
    }
  }

  private async findAccount(phoneNumberId: string): Promise<Account | null> {
    const row = await this.prisma.channelAccount.findUnique({
      where: {
        channelType_externalId: { channelType: 'WHATSAPP_CLOUD', externalId: phoneNumberId },
      },
      select: { id: true, tenantId: true, active: true, tenant: { select: { timezone: true } } },
    });
    if (!row?.active) return null;
    return { id: row.id, tenantId: row.tenantId, timezone: row.tenant.timezone };
  }

  private async onMessage(account: Account, event: InboundEvent) {
    const result = await this.inbound.receive({
      channelAccountId: account.id,
      from: event.from,
      input: event.input,
      externalId: event.wamid,
    });
    this.track(result.processed);
  }

  private async onStatus(account: Account, event: StatusEvent, retried = false): Promise<void> {
    const message = await this.prisma.message.findFirst({
      where: { tenantId: account.tenantId, externalId: event.wamid, direction: 'OUTBOUND' },
      select: {
        id: true,
        deliveryStatus: true,
        conversation: { select: { channelAccountId: true } },
      },
    });
    if (!message) {
      if (retried) {
        this.logger.warn(
          { wamid: event.wamid, tenantId: account.tenantId },
          'Status do WhatsApp para mensagem desconhecida; ignorado',
        );
        return;
      }
      await new Promise((r) => setTimeout(r, this.statusRetryDelayMs));
      return this.onStatus(account, event, true);
    }
    if (event.status === 'FAILED') {
      this.logger.error(
        { wamid: event.wamid, tenantId: account.tenantId, errors: event.errors },
        'WhatsApp informou falha na entrega',
      );
    }

    const from = message.deliveryStatus;
    if (!canTransition(from, event.status)) return;
    // Primeira vez que a mensagem conta como entregue (READ implica entrega).
    const firstDelivery = !isDelivered(from) && isDelivered(event.status);

    await this.prisma
      .$transaction(async (tx) => {
        // Compare-and-set: se outro webhook mudou o status no meio, este não sobrescreve.
        const { count } = await tx.message.updateMany({
          where: { id: message.id, deliveryStatus: from },
          data: {
            deliveryStatus: event.status,
            ...(firstDelivery && { billableCategory: 'SERVICE' }),
          },
        });
        if (count === 0) {
          // Perdeu a corrida: reavalia com o status novo.
          throw new StaleStatusError();
        }
        if (firstDelivery) {
          await countDelivery(tx, {
            tenantId: account.tenantId,
            channelAccountId: message.conversation.channelAccountId,
            period: usagePeriod(event.at, account.timezone),
            // Sem templates (M3), tudo que sai é resposta dentro da janela de 24h.
            category: 'SERVICE',
          });
        }
      })
      .catch((err) => {
        if (err instanceof StaleStatusError) return this.onStatus(account, event, true);
        throw err;
      });
  }

  private track(task: Promise<unknown>) {
    // Quem cria a tarefa já registra os erros no log; aqui só acompanhamos o fim.
    const tracked: Promise<unknown> = task
      .catch(() => undefined)
      .finally(() => this.inFlight.delete(tracked));
    this.inFlight.add(tracked);
  }
}

class StaleStatusError extends Error {}
