import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { verify as verifyHash } from '@node-rs/argon2';
import {
  ERROR_CODES,
  outboundContentSchema,
  type CreateSimulatorSession,
  type InboundInput,
  type SimulatorInfo,
  type SimulatorMessage,
  type SimulatorMessages,
  type SimulatorSession,
} from '@rhrosa/contracts';
import type { BasePrismaClient, Message, TenantScopedClient } from '@rhrosa/database';
import { AutomationRunner } from '../automation/runner.service.js';
import { TenantContext } from '../common/context/tenant-context.service.js';
import { AppError } from '../common/errors/app-error.js';
import { PRISMA, TENANT_PRISMA } from '../database/database.module.js';
import { InboundMessageService } from '../messaging/inbound.service.js';
import { normalizePhone, randomPhone } from './phone.js';
import { SimulatorRateLimiter } from './rate-limiter.js';
import { SimulatorTokenService, type SimulatorSessionClaims } from './session-token.service.js';

export const RESTART_NOTE = 'Conversa reiniciada pelo visitante.';
const PAGE_SIZE = 200;

/** Resposta única para slug inexistente, empresa inativa ou simulador desligado (spec 7.2). */
const notFound = () =>
  new AppError(ERROR_CODES.NOT_FOUND, 'Simulador não encontrado', HttpStatus.NOT_FOUND);

@Injectable()
export class SimulatorService {
  /**
   * Além das mensagens depois do cursor, reenvia as criadas pouco antes dele. Cobre a
   * mensagem gravada numa transação que confirmou depois de outra com `seq` maior
   * (ex.: resposta do bot e nova mensagem do contato ao mesmo tempo). O cliente
   * deduplica por id. Os testes podem zerar.
   */
  cursorLookbackMs = 30_000;

  constructor(
    @Inject(PRISMA) private readonly base: BasePrismaClient,
    @Inject(TENANT_PRISMA) private readonly prisma: TenantScopedClient,
    private readonly tenant: TenantContext,
    private readonly inbound: InboundMessageService,
    private readonly runner: AutomationRunner,
    private readonly tokens: SimulatorTokenService,
    private readonly limiter: SimulatorRateLimiter,
  ) {}

  private async findTenant(slug: string) {
    const tenant = await this.base.tenant.findUnique({
      where: { slug },
      select: {
        id: true,
        name: true,
        businessType: true,
        status: true,
        settings: { select: { simulatorEnabled: true, simulatorAccessCodeHash: true } },
        channels: {
          where: { channelType: 'SIMULATOR', externalId: slug, active: true },
          select: { id: true },
        },
      },
    });
    const channel = tenant?.channels[0];
    if (!tenant || tenant.status !== 'ACTIVE' || !tenant.settings?.simulatorEnabled || !channel) {
      throw notFound();
    }
    return {
      id: tenant.id,
      name: tenant.name,
      businessType: tenant.businessType,
      accessCodeHash: tenant.settings.simulatorAccessCodeHash,
      channelAccountId: channel.id,
    };
  }

  async info(slug: string): Promise<SimulatorInfo> {
    const tenant = await this.findTenant(slug);
    return {
      name: tenant.name,
      businessType: tenant.businessType,
      requiresAccessCode: tenant.accessCodeHash !== null,
    };
  }

  async createSession(
    slug: string,
    body: CreateSimulatorSession,
    ip: string,
  ): Promise<SimulatorSession> {
    this.limiter.consume(`sessions:ip:${ip}`, this.limiter.limits.sessionsPerIp);
    const tenant = await this.findTenant(slug);

    if (tenant.accessCodeHash) {
      const ok = await verifyHash(tenant.accessCodeHash, body.accessCode ?? '').catch(() => false);
      if (!ok) {
        throw new AppError(
          ERROR_CODES.FORBIDDEN,
          'Código de acesso incorreto',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    let phone: string | null = null;
    if (body.phone) {
      phone = normalizePhone(body.phone);
      if (!phone) {
        throw new AppError(
          ERROR_CODES.VALIDATION_FAILED,
          'Dados inválidos',
          HttpStatus.BAD_REQUEST,
          [{ path: 'phone', message: 'Telefone inválido' }],
        );
      }
    }
    const name = body.name.trim();

    const { contact, conversationId } = await this.tenant.run(tenant.id, async () => {
      // Sem telefone informado: gera um que ainda não exista nesta empresa.
      if (!phone) {
        for (let i = 0; i < 5 && !phone; i++) {
          const candidate = randomPhone();
          const taken = await this.prisma.contact.findFirst({ where: { phone: candidate } });
          if (!taken) phone = candidate;
        }
        phone ??= randomPhone();
      }
      const contact = await this.prisma.contact.upsert({
        where: { tenantId_phone: { tenantId: tenant.id, phone } },
        create: { tenantId: tenant.id, phone, name },
        update: { name },
      });
      const open = await this.prisma.conversation.findFirst({
        where: { contactId: contact.id, channelAccountId: tenant.channelAccountId, status: 'OPEN' },
        select: { id: true },
      });
      return { contact, conversationId: open?.id ?? null };
    });

    const sessionToken = await this.tokens.sign({
      tenantId: tenant.id,
      contactId: contact.id,
      channelAccountId: tenant.channelAccountId,
      phone: contact.phone,
    });
    return { sessionToken, conversationId, contact: { name, phone: contact.phone } };
  }

  async send(session: SimulatorSessionClaims, input: InboundInput, ip: string) {
    this.limiter.consume(`messages:ip:${ip}`, this.limiter.limits.messagesPerIp);
    this.limiter.consume(
      `messages:tenant:${session.tenantId}`,
      this.limiter.limits.messagesPerTenant,
    );
    // O bot responde em segundo plano; o navegador busca a resposta por polling.
    const result = await this.inbound.receive({
      channelAccountId: session.channelAccountId,
      from: session.phone,
      input,
    });
    return { messageId: result.messageId };
  }

  /** Conversas deste contato neste canal (o token não dá acesso a mais nada). */
  private own(session: SimulatorSessionClaims) {
    return { contactId: session.contactId, channelAccountId: session.channelAccountId };
  }

  /** Conversa aberta do contato, ou a última encerrada. */
  private async currentConversation(session: SimulatorSessionClaims) {
    const select = { id: true, status: true, mode: true } as const;
    return (
      (await this.prisma.conversation.findFirst({
        where: { ...this.own(session), status: 'OPEN' },
        select,
      })) ??
      (await this.prisma.conversation.findFirst({
        where: this.own(session),
        orderBy: { createdAt: 'desc' },
        select,
      }))
    );
  }

  async messages(session: SimulatorSessionClaims, after?: string): Promise<SimulatorMessages> {
    const conversation = await this.currentConversation(session);
    if (!conversation) return { conversation: null, messages: [] };

    const cursor = after
      ? await this.prisma.message.findFirst({
          where: { id: after, conversation: this.own(session) },
          select: { seq: true, createdAt: true },
        })
      : null;

    let rows: Message[];
    if (cursor) {
      // Depois do cursor, em qualquer conversa do contato: se uma conversa foi encerrada
      // e outra aberta entre duas consultas, o fim da anterior não se perde.
      const since = new Date(cursor.createdAt.getTime() - this.cursorLookbackMs);
      rows = await this.prisma.message.findMany({
        where: {
          conversation: this.own(session),
          // Mensagens SYSTEM são anotações do painel: não vão ao canal (spec 4.3), como no WhatsApp.
          senderType: { not: 'SYSTEM' },
          id: { not: after },
          OR: [
            { seq: { gt: cursor.seq } },
            ...(this.cursorLookbackMs > 0 ? [{ createdAt: { gte: since } }] : []),
          ],
        },
        orderBy: { seq: 'asc' },
        take: PAGE_SIZE,
      });
    } else {
      // Sem cursor (ou cursor desconhecido): as últimas mensagens da conversa atual.
      rows = await this.prisma.message.findMany({
        where: { conversationId: conversation.id, senderType: { not: 'SYSTEM' } },
        orderBy: { seq: 'desc' },
        take: PAGE_SIZE,
      });
      rows.reverse();
    }
    return { conversation, messages: rows.map(toSimulatorMessage) };
  }

  async restart(session: SimulatorSessionClaims): Promise<void> {
    const open = await this.prisma.conversation.findFirst({
      where: { ...this.own(session), status: 'OPEN' },
      select: { id: true },
    });
    if (open) await this.runner.close(open.id, { note: RESTART_NOTE });
  }
}

function toSimulatorMessage(m: Message): SimulatorMessage {
  const structured =
    m.direction === 'OUTBOUND' ? outboundContentSchema.safeParse(m.payload) : undefined;
  return {
    id: m.id,
    seq: Number(m.seq),
    direction: m.direction,
    senderType: m.senderType,
    content: structured?.success ? structured.data : m.content,
    createdAt: m.createdAt.toISOString(),
  };
}
