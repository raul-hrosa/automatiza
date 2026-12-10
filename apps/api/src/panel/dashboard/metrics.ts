import type { DashboardPeriod, FunnelData, Vocabulary } from '@rhrosa/contracts';
import type { TenantScopedClient } from '@rhrosa/database';
import { addDays, localDate } from '@rhrosa/engine';
import { appointmentInclude, conversationInclude } from '../views.js';

/** Período e dados da empresa usados por todas as métricas de uma requisição. */
export interface DashboardScope {
  tenantId: string;
  timezone: string;
  vocabulary: Vocabulary;
  period: DashboardPeriod;
  from: Date;
  to: Date;
}

/** Etapa do funil: conta as execuções que chegaram a qualquer um dos `steps`. */
export interface FunnelStage {
  key: string;
  label: string;
  steps: string[];
}

const PERIOD_DAYS: Record<DashboardPeriod, number> = { '7d': 7, '30d': 30, '90d': 90 };

export function periodRange(period: DashboardPeriod, now = new Date()) {
  return { from: new Date(now.getTime() - PERIOD_DAYS[period] * 24 * 60 * 60_000), to: now };
}

/** Dias locais do período, do primeiro ao último (para séries sem buracos). */
export function daysOf(scope: DashboardScope): string[] {
  const last = localDate(scope.to, scope.timezone);
  const days: string[] = [];
  for (let d = localDate(scope.from, scope.timezone); d <= last; d = addDays(d, 1)) days.push(d);
  return days;
}

/**
 * Consultas do dashboard (spec 7.8). Usa o client com escopo de tenant; nas consultas
 * em SQL bruto o tenant_id vai explícito, porque o SQL bruto não passa pela extensão.
 */
export class DashboardMetrics {
  constructor(private readonly prisma: TenantScopedClient) {}

  conversationsCreated(s: DashboardScope) {
    return this.prisma.conversation.count({ where: { createdAt: { gte: s.from, lt: s.to } } });
  }

  openConversations() {
    return this.prisma.conversation.count({ where: { status: 'OPEN' } });
  }

  waitingHuman() {
    return this.prisma.conversation.count({ where: { status: 'OPEN', mode: 'HUMAN' } });
  }

  /** Encerradas no período sem passar por humano ÷ encerradas no período. */
  async automationRate(s: DashboardScope): Promise<number | null> {
    const where = { status: 'CLOSED' as const, closedAt: { gte: s.from, lt: s.to } };
    const [closed, automated] = await Promise.all([
      this.prisma.conversation.count({ where }),
      this.prisma.conversation.count({ where: { ...where, handedOffAt: null } }),
    ]);
    return closed === 0 ? null : automated / closed;
  }

  /** Conversas com pelo menos um resultado no período, no total e por tipo. */
  async outcomes(s: DashboardScope): Promise<{ total: number; byType: Map<string, number> }> {
    const [total, byType] = await Promise.all([
      this.prisma.$queryRaw<{ count: number }[]>`
        SELECT COUNT(DISTINCT conversation_id)::int AS count FROM conversation_outcomes
        WHERE tenant_id = ${s.tenantId}::uuid AND created_at >= ${s.from} AND created_at < ${s.to}`,
      this.prisma.$queryRaw<{ type: string; count: number }[]>`
        SELECT type, COUNT(DISTINCT conversation_id)::int AS count FROM conversation_outcomes
        WHERE tenant_id = ${s.tenantId}::uuid AND created_at >= ${s.from} AND created_at < ${s.to}
        GROUP BY type ORDER BY count DESC`,
    ]);
    return { total: total[0]?.count ?? 0, byType: new Map(byType.map((r) => [r.type, r.count])) };
  }

  async conversationsPerDay(s: DashboardScope): Promise<Map<string, number>> {
    const rows = await this.prisma.$queryRaw<{ day: string; count: number }[]>`
      SELECT to_char(created_at AT TIME ZONE ${s.timezone}, 'YYYY-MM-DD') AS day,
             COUNT(*)::int AS count
      FROM conversations
      WHERE tenant_id = ${s.tenantId}::uuid AND created_at >= ${s.from} AND created_at < ${s.to}
      GROUP BY 1`;
    return new Map(rows.map((r) => [r.day, r.count]));
  }

  recentConversations(limit = 10) {
    return this.prisma.conversation.findMany({
      include: conversationInclude,
      orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
      take: limit,
    });
  }

  // ───────────── Agendamento ─────────────

  botAppointments(s: DashboardScope) {
    return this.prisma.appointment.count({
      where: { source: 'BOT', createdAt: { gte: s.from, lt: s.to } },
    });
  }

  upcomingCount(now: Date) {
    return this.prisma.appointment.count({
      where: { status: 'CONFIRMED', scheduledAt: { gt: now } },
    });
  }

  upcomingAppointments(now: Date, limit = 10) {
    return this.prisma.appointment.findMany({
      where: { status: 'CONFIRMED', scheduledAt: { gt: now } },
      include: appointmentInclude,
      orderBy: { scheduledAt: 'asc' },
      take: limit,
    });
  }

  /** Agendamentos criados por dia local, separados por origem. */
  async appointmentsPerDay(
    s: DashboardScope,
  ): Promise<{ day: string; source: string; count: number }[]> {
    return this.prisma.$queryRaw`
      SELECT to_char(created_at AT TIME ZONE ${s.timezone}, 'YYYY-MM-DD') AS day,
             source::text AS source, COUNT(*)::int AS count
      FROM appointments
      WHERE tenant_id = ${s.tenantId}::uuid AND created_at >= ${s.from} AND created_at < ${s.to}
      GROUP BY 1, 2`;
  }

  /** Mediana, em minutos, entre o início da execução e a chegada a `step`. */
  async medianMinutesTo(s: DashboardScope, step: string): Promise<number | null> {
    const rows = await this.prisma.$queryRaw<{ median: number | null }[]>`
      SELECT percentile_cont(0.5) WITHIN GROUP (
               ORDER BY EXTRACT(EPOCH FROM (ev.created_at - ex.started_at)) / 60.0
             )::float8 AS median
      FROM automation_events ev
      JOIN automation_executions ex ON ex.id = ev.execution_id AND ex.tenant_id = ev.tenant_id
      WHERE ev.tenant_id = ${s.tenantId}::uuid AND ev.to_step = ${step}
        AND ex.started_at >= ${s.from} AND ex.started_at < ${s.to}`;
    const median = rows[0]?.median;
    return median === null || median === undefined ? null : Math.round(median * 10) / 10;
  }

  /**
   * Funil (spec 7.8): execuções iniciadas no período que chegaram a cada etapa, e o
   * abandono (EXPIRED/CANCELLED) pela última etapa alcançada, entre as etapas do prefixo.
   */
  async funnel(
    s: DashboardScope,
    stages: FunnelStage[],
    stepLabels: Record<string, string>,
    prefix: string,
  ): Promise<FunnelData> {
    const [reached, abandoned] = await Promise.all([
      this.prisma.$queryRaw<{ step: string; execution_id: string }[]>`
        SELECT DISTINCT ev.to_step AS step, ev.execution_id::text AS execution_id
        FROM automation_events ev
        JOIN automation_executions ex ON ex.id = ev.execution_id AND ex.tenant_id = ev.tenant_id
        WHERE ev.tenant_id = ${s.tenantId}::uuid AND ev.to_step LIKE ${`${prefix}%`}
          AND ex.started_at >= ${s.from} AND ex.started_at < ${s.to}`,
      this.prisma.automationExecution.groupBy({
        by: ['currentStep'],
        where: {
          startedAt: { gte: s.from, lt: s.to },
          status: { in: ['EXPIRED', 'CANCELLED'] },
          currentStep: { startsWith: prefix },
        },
        _count: { _all: true },
      }),
    ]);

    const byStep = new Map<string, Set<string>>();
    for (const r of reached) {
      if (!byStep.has(r.step)) byStep.set(r.step, new Set());
      byStep.get(r.step)!.add(r.execution_id);
    }

    let previous: number | null = null;
    let biggest: { key: string; loss: number } | null = null;
    const steps = stages.map((stage) => {
      const ids = new Set(stage.steps.flatMap((st) => [...(byStep.get(st) ?? [])]));
      const count = ids.size;
      const loss = previous === null ? 0 : Math.max(0, previous - count);
      const conversion = previous ? count / previous : null;
      if (loss > 0 && (!biggest || loss > biggest.loss)) biggest = { key: stage.key, loss };
      previous = count;
      return {
        key: stage.key,
        label: stage.label,
        count,
        conversionFromPrevious: conversion,
        lossFromPrevious: loss,
      };
    });

    return {
      steps,
      biggestLossStep: (biggest as { key: string } | null)?.key ?? null,
      abandonment: abandoned
        .map((a) => ({
          step: a.currentStep,
          label: stepLabels[a.currentStep] ?? a.currentStep,
          count: a._count._all,
        }))
        .sort((a, b) => b.count - a.count),
    };
  }

  // ───────────── Perguntas frequentes ─────────────

  outcomeCount(s: DashboardScope, type: string) {
    return this.prisma.conversationOutcome.count({
      where: { type, createdAt: { gte: s.from, lt: s.to } },
    });
  }

  /** Perguntas mais respondidas no período. */
  async topFaq(s: DashboardScope, limit = 5) {
    const groups = await this.prisma.conversationOutcome.groupBy({
      by: ['refId'],
      where: { type: 'faq.answered', refId: { not: null }, createdAt: { gte: s.from, lt: s.to } },
      _count: { _all: true },
      orderBy: { _count: { refId: 'desc' } },
      take: limit,
    });
    const ids = groups.map((g) => g.refId!);
    const entries = await this.prisma.faqEntry.findMany({ where: { id: { in: ids } } });
    const titles = new Map(entries.map((e) => [e.id, e.title]));
    return groups
      .filter((g) => titles.has(g.refId!))
      .map((g) => ({ id: g.refId!, title: titles.get(g.refId!)!, count: g._count._all }));
  }
}
