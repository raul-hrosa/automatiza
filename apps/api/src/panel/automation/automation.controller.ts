import { Controller, Get, Inject, Injectable, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  executionListSchema,
  listExecutionsQuerySchema,
  MODULE_INFO,
  MODULE_KEYS,
  moduleListSchema,
  usageQuerySchema,
  usageSchema,
  type ExecutionList,
  type ListExecutionsQuery,
  type ModuleList,
  type UsageQuery,
  type UsageView,
} from '@rhrosa/contracts';
import type { TenantScopedClient } from '@rhrosa/database';
import { localDate } from '@rhrosa/engine';
import { CurrentAuth } from '../../auth/auth.decorators.js';
import type { AuthInfo } from '../../auth/auth.types.js';
import { ApiPanelAuth, ApiZodOk, ApiZodQuery } from '../../common/openapi.js';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import { TENANT_PRISMA } from '../../database/database.module.js';
import { iso, toExecutionSummary } from '../views.js';

/** Execuções (depuração), módulos e consumo (spec 7.7). */
@Injectable()
export class AutomationService {
  constructor(@Inject(TENANT_PRISMA) private readonly prisma: TenantScopedClient) {}

  async executions(query: ListExecutionsQuery): Promise<ExecutionList> {
    const rows = await this.prisma.automationExecution.findMany({
      where: query.conversationId ? { conversationId: query.conversationId } : {},
      include: { events: { orderBy: { createdAt: 'asc' } } },
      orderBy: { startedAt: 'desc' },
      take: query.limit,
    });
    return {
      items: rows.map((e) => ({
        ...toExecutionSummary(e),
        conversationId: e.conversationId,
        context: e.context,
        events: e.events.map((ev) => ({
          id: ev.id,
          fromStep: ev.fromStep,
          toStep: ev.toStep,
          reason: ev.reason,
          createdAt: iso(ev.createdAt),
        })),
      })),
    };
  }

  async modules(): Promise<ModuleList> {
    const rows = await this.prisma.tenantModule.findMany();
    const byKey = new Map(rows.map((r) => [r.moduleKey, r]));
    const items = MODULE_KEYS.map((key, index) => {
      const row = byKey.get(key);
      return {
        key,
        label: MODULE_INFO[key].label,
        enabled: row?.enabled ?? false,
        sortOrder: row?.sortOrder ?? 100 + index,
        adminPages: MODULE_INFO[key].adminPages,
      };
    });
    items.sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.sortOrder - b.sortOrder);
    return { items };
  }

  async usage(tenantId: string, query: UsageQuery): Promise<UsageView> {
    const tenant = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
    const period = query.period ?? localDate(new Date(), tenant.timezone).slice(0, 7);
    const [groups, plan] = await Promise.all([
      this.prisma.usageCounter.groupBy({
        by: ['category'],
        where: { period },
        _sum: { deliveredCount: true, freeCount: true, estimatedCostCents: true },
        orderBy: { category: 'asc' },
      }),
      this.prisma.tenantPlan.findUnique({ where: { tenantId } }),
    ]);
    const byCategory = groups.map((g) => ({
      category: g.category,
      delivered: g._sum.deliveredCount ?? 0,
      free: g._sum.freeCount ?? 0,
      estimatedCostCents: g._sum.estimatedCostCents ?? 0,
    }));
    const totals = byCategory.reduce(
      (t, c) => ({
        delivered: t.delivered + c.delivered,
        free: t.free + c.free,
        estimatedCostCents: t.estimatedCostCents + c.estimatedCostCents,
      }),
      { delivered: 0, free: 0, estimatedCostCents: 0 },
    );
    const overageMessages = plan ? Math.max(0, totals.delivered - plan.includedMessages) : 0;
    return {
      period,
      byCategory,
      totals,
      plan: plan
        ? {
            plan: plan.plan,
            includedMessages: plan.includedMessages,
            overagePriceCents: plan.overagePriceCents,
            monthlyPriceCents: plan.monthlyPriceCents,
          }
        : null,
      overageMessages,
      overageCents: plan ? overageMessages * plan.overagePriceCents : 0,
      usedPercent:
        plan && plan.includedMessages > 0
          ? Math.round((totals.delivered / plan.includedMessages) * 1000) / 10
          : null,
    };
  }
}

@ApiTags('automation')
@ApiPanelAuth()
@Controller()
export class AutomationController {
  constructor(private readonly automation: AutomationService) {}

  @Get('automation/executions')
  @ApiOperation({
    summary: 'Execuções do fluxo (depuração)',
    description: 'Mais recentes primeiro, com contexto e mudanças de etapa.',
  })
  @ApiZodQuery(listExecutionsQuerySchema)
  @ApiZodOk(executionListSchema)
  executions(@Query(new ZodValidationPipe(listExecutionsQuerySchema)) query: ListExecutionsQuery) {
    return this.automation.executions(query);
  }

  @Get('modules')
  @ApiTags('modules')
  @ApiOperation({
    summary: 'Módulos da empresa (só leitura)',
    description: 'Ligar e desligar é feito pela operação (console).',
  })
  @ApiZodOk(moduleListSchema)
  modules() {
    return this.automation.modules();
  }

  @Get('usage')
  @ApiTags('usage')
  @ApiOperation({ summary: 'Consumo de mensagens do mês e franquia do plano' })
  @ApiZodQuery(usageQuerySchema)
  @ApiZodOk(usageSchema)
  usage(
    @Query(new ZodValidationPipe(usageQuerySchema)) query: UsageQuery,
    @CurrentAuth() auth: AuthInfo,
  ) {
    return this.automation.usage(auth.tenantId!, query);
  }
}
