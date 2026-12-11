import { Inject, Injectable } from '@nestjs/common';
import type {
  AttentionItem,
  AttentionKind,
  AuditPage,
  AuditQuery,
  PlatformOverview,
  TenantRef,
} from '@rhrosa/contracts';
import type { BasePrismaClient, Prisma } from '@rhrosa/database';
import { PRISMA } from '../database/database.module.js';
import { usagePeriod } from '../usage/usage-meter.js';
import { monthRange } from './platform-tenants.service.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Limites da tabela "Precisam de atenção" (spec 16.3). */
export const ATTENTION = {
  waitingHumanMinutes: 30,
  noActivityDays: 14,
  errorsWindowHours: 24,
} as const;

/** Fuso usado nos totais "do mês" da plataforma (a operação é no Brasil). */
const PLATFORM_TIMEZONE = 'America/Sao_Paulo';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Visão geral e auditoria do console (spec 16.3). Client sem escopo: lê todas as empresas. */
@Injectable()
export class PlatformOverviewService {
  constructor(@Inject(PRISMA) private readonly prisma: BasePrismaClient) {}

  async overview(now = new Date()): Promise<PlatformOverview> {
    const since30 = new Date(now.getTime() - 30 * DAY);
    const since24h = new Date(now.getTime() - ATTENTION.errorsWindowHours * HOUR);
    const waitingSince = new Date(now.getTime() - ATTENTION.waitingHumanMinutes * MINUTE);
    const idleSince = new Date(now.getTime() - ATTENTION.noActivityDays * DAY);
    const period = usagePeriod(now, PLATFORM_TIMEZONE);
    const [year, month] = period.split('-').map(Number) as [number, number];
    const monthFrom = monthRange(year, month, PLATFORM_TIMEZONE).from;

    const [
      byStatus,
      conversations30d,
      messages30d,
      appointments30d,
      conversationsThisMonth,
      messagesThisMonth,
      failedExecutions24h,
      failedMessages24h,
      waitingHuman,
    ] = await Promise.all([
      this.prisma.tenant.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.conversation.count({ where: { createdAt: { gte: since30 } } }),
      this.prisma.message.count({ where: { createdAt: { gte: since30 } } }),
      this.prisma.appointment.count({ where: { createdAt: { gte: since30 } } }),
      this.prisma.conversation.count({ where: { createdAt: { gte: monthFrom } } }),
      this.prisma.message.count({ where: { createdAt: { gte: monthFrom } } }),
      this.prisma.automationExecution.count({
        where: { status: 'FAILED', updatedAt: { gte: since24h } },
      }),
      this.prisma.message.count({
        where: { deliveryStatus: 'FAILED', createdAt: { gte: since24h } },
      }),
      this.prisma.conversation.count({ where: { status: 'OPEN', mode: 'HUMAN' } }),
    ]);
    const statusCount = (s: string) => byStatus.find((b) => b.status === s)?._count._all ?? 0;

    // ───── Precisam de atenção ─────
    const tenants = await this.prisma.tenant.findMany({
      where: { status: { not: 'ARCHIVED' } },
      include: { plan: { select: { includedMessages: true } } },
      orderBy: { name: 'asc' },
    });
    const [waiting, failedExec, failedMsg, recent, usage] = await Promise.all([
      this.prisma.conversation.groupBy({
        by: ['tenantId'],
        where: {
          status: 'OPEN',
          mode: 'HUMAN',
          OR: [
            { handedOffAt: { lt: waitingSince } },
            { handedOffAt: null, lastMessageAt: { lt: waitingSince } },
          ],
        },
        _count: { _all: true },
      }),
      this.prisma.automationExecution.groupBy({
        by: ['tenantId'],
        where: { status: 'FAILED', updatedAt: { gte: since24h } },
        _count: { _all: true },
      }),
      this.prisma.message.groupBy({
        by: ['tenantId'],
        where: { deliveryStatus: 'FAILED', createdAt: { gte: since24h } },
        _count: { _all: true },
      }),
      this.prisma.conversation.groupBy({
        by: ['tenantId'],
        where: { lastMessageAt: { gte: idleSince } },
        _count: { _all: true },
      }),
      this.prisma.usageCounter.groupBy({
        by: ['tenantId'],
        where: { period },
        _sum: { deliveredCount: true },
      }),
    ]);
    const map = (rows: { tenantId: string; _count: { _all: number } }[]) =>
      new Map(rows.map((r) => [r.tenantId, r._count._all]));
    const waitingBy = map(waiting);
    const execBy = map(failedExec);
    const msgBy = map(failedMsg);
    const recentBy = map(recent);
    const usageBy = new Map(usage.map((u) => [u.tenantId, u._sum.deliveredCount ?? 0]));

    const attention: AttentionItem[] = [];
    for (const t of tenants) {
      const reasons: { kind: AttentionKind; message: string }[] = [];
      const add = (kind: AttentionKind, message: string) => reasons.push({ kind, message });
      if (t.status === 'SUSPENDED') add('SUSPENDED', 'Empresa suspensa');
      const w = waitingBy.get(t.id) ?? 0;
      if (w > 0) {
        add(
          'WAITING_HUMAN',
          `${plural(w, 'conversa aguardando', 'conversas aguardando')} atendente há mais de ${ATTENTION.waitingHumanMinutes} min`,
        );
      }
      const e = execBy.get(t.id) ?? 0;
      if (e > 0) add('FAILED_EXECUTIONS', `${plural(e, 'execução', 'execuções')} com erro em 24h`);
      const m = msgBy.get(t.id) ?? 0;
      if (m > 0)
        add('FAILED_MESSAGES', `${plural(m, 'mensagem', 'mensagens')} com falha de envio em 24h`);
      const delivered = usageBy.get(t.id) ?? 0;
      if (t.plan && delivered > t.plan.includedMessages) {
        add(
          'OVER_QUOTA',
          `Consumo acima da franquia: ${delivered.toLocaleString('pt-BR')} de ${t.plan.includedMessages.toLocaleString('pt-BR')} mensagens`,
        );
      }
      if (t.status === 'ACTIVE' && t.createdAt < idleSince && !recentBy.has(t.id)) {
        add('NO_ACTIVITY', `Sem conversas há mais de ${ATTENTION.noActivityDays} dias`);
      }
      if (reasons.length > 0) attention.push({ tenant: ref(t), reasons });
    }

    // ───── Mensagens por conversa (spec 5.9) ─────
    const rows = await this.prisma.$queryRaw<
      { tenant_id: string; conversations: bigint; bot_messages: bigint }[]
    >`
      SELECT c.tenant_id,
             COUNT(DISTINCT c.id) AS conversations,
             COUNT(m.id) FILTER (WHERE m.sender_type = 'BOT') AS bot_messages
        FROM conversations c
        LEFT JOIN messages m ON m.conversation_id = c.id AND m.tenant_id = c.tenant_id
       WHERE c.created_at >= ${since30}
       GROUP BY c.tenant_id`;
    const perTenant = new Map(rows.map((r) => [r.tenant_id, r]));
    const messagesPerConversation = tenants
      .map((t) => {
        const r = perTenant.get(t.id);
        const conversations = Number(r?.conversations ?? 0);
        const botMessages = Number(r?.bot_messages ?? 0);
        return {
          tenant: ref(t),
          conversations,
          botMessages,
          perConversation:
            conversations > 0 ? Math.round((botMessages / conversations) * 10) / 10 : null,
        };
      })
      .sort((a, b) => (b.perConversation ?? -1) - (a.perConversation ?? -1));

    return {
      generatedAt: now.toISOString(),
      tenants: {
        active: statusCount('ACTIVE'),
        suspended: statusCount('SUSPENDED'),
        archived: statusCount('ARCHIVED'),
      },
      conversations30d,
      messages30d,
      appointments30d,
      conversationsThisMonth,
      messagesThisMonth,
      failedExecutions24h,
      failedMessages24h,
      waitingHuman,
      attention,
      messagesPerConversation,
    };
  }

  /** Trilha de auditoria, mais recentes primeiro, paginada por cursor. */
  async audit(query: AuditQuery & { limit: number }): Promise<AuditPage> {
    const actor = query.actor?.trim();
    const isUuid = actor ? /^[0-9a-f-]{36}$/i.test(actor) : false;
    const where: Prisma.AuditLogWhereInput = {
      ...(query.tenantId ? { tenantId: query.tenantId } : {}),
      ...(query.action ? { action: { startsWith: query.action } } : {}),
      ...(actor
        ? isUuid
          ? { actorUserId: actor }
          : {
              actor: {
                OR: [
                  { email: { contains: actor, mode: 'insensitive' } },
                  { name: { contains: actor, mode: 'insensitive' } },
                ],
              },
            }
        : {}),
      ...(query.from || query.to
        ? {
            createdAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
    };
    const rows = await this.prisma.auditLog.findMany({
      where,
      include: {
        actor: { select: { id: true, name: true, email: true } },
        tenant: { select: { id: true, name: true, slug: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, query.limit);
    return {
      items: page.map((r) => ({
        id: r.id,
        action: r.action,
        actor: r.actor,
        tenant: r.tenant,
        metadata: r.metadata,
        viaSupportSession: r.viaSupportSession,
        ip: r.ip,
        createdAt: r.createdAt.toISOString(),
      })),
      nextCursor: rows.length > query.limit ? page.at(-1)!.id : null,
    };
  }
}

function ref(t: {
  id: string;
  name: string;
  slug: string;
  status: TenantRef['status'];
}): TenantRef {
  return { id: t.id, name: t.name, slug: t.slug, status: t.status };
}
