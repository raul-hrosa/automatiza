import { Controller, Get, Inject, Injectable, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  BUSINESS_TEMPLATES,
  dashboardFunnelSchema,
  dashboardOverviewSchema,
  dashboardQuerySchema,
  dashboardWidgetsSchema,
  moduleKeySchema,
  recentConversationsSchema,
  upcomingAppointmentsSchema,
  vocabularySchema,
  type DashboardFunnel,
  type DashboardOverview,
  type DashboardPeriod,
  type DashboardWidgets,
  type ModuleKey,
  type RecentConversations,
  type UpcomingAppointments,
} from '@rhrosa/contracts';
import type { TenantScopedClient } from '@rhrosa/database';
import { SCHEDULING } from '@rhrosa/engine';
import type { z } from 'zod';
import { CurrentAuth } from '../../auth/auth.decorators.js';
import type { AuthInfo } from '../../auth/auth.types.js';
import { ApiPanelAuth, ApiZodOk, ApiZodQuery } from '../../common/openapi.js';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import { TENANT_PRISMA } from '../../database/database.module.js';
import { toAppointment, toConversationListItem } from '../views.js';
import { DashboardMetrics, periodRange, type DashboardScope } from './metrics.js';
import {
  coreWidgets,
  MODULE_WIDGETS,
  SCHEDULING_PREFIX,
  schedulingFunnel,
  schedulingStepLabels,
} from './widgets.js';

type Query = z.output<typeof dashboardQuerySchema>;

/** Dashboard da empresa (spec 7.8). */
@Injectable()
export class DashboardService {
  private readonly metrics: DashboardMetrics;

  constructor(@Inject(TENANT_PRISMA) private readonly prisma: TenantScopedClient) {
    this.metrics = new DashboardMetrics(prisma);
  }

  /** Núcleo primeiro, depois os widgets de cada módulo ligado, na ordem do menu. */
  async widgets(tenantId: string, period: DashboardPeriod): Promise<DashboardWidgets> {
    const scope = await this.scope(tenantId, period);
    const modules = await this.enabledModules();
    const groups = await Promise.all([
      coreWidgets(this.metrics, scope),
      ...modules.map((key) => MODULE_WIDGETS[key](this.metrics, scope)),
    ]);
    return { ...this.range(scope), timezone: scope.timezone, widgets: groups.flat() };
  }

  async overview(tenantId: string, period: DashboardPeriod): Promise<DashboardOverview> {
    const scope = await this.scope(tenantId, period);
    const scheduling = (await this.enabledModules()).includes('scheduling');
    const [conversations, open, waiting, rate, outcomes, bot, upcoming, median] = await Promise.all(
      [
        this.metrics.conversationsCreated(scope),
        this.metrics.openConversations(),
        this.metrics.waitingHuman(),
        this.metrics.automationRate(scope),
        this.metrics.outcomes(scope),
        scheduling ? this.metrics.botAppointments(scope) : null,
        scheduling ? this.metrics.upcomingCount(scope.to) : null,
        scheduling ? this.metrics.medianMinutesTo(scope, SCHEDULING.COMPLETED) : null,
      ],
    );
    return {
      ...this.range(scope),
      conversations,
      openConversations: open,
      waitingHuman: waiting,
      automationRate: rate,
      conversationsWithOutcome: outcomes.total,
      botAppointments: bot,
      upcomingAppointments: upcoming,
      medianMinutesToBook: median,
    };
  }

  async funnel(tenantId: string, period: DashboardPeriod): Promise<DashboardFunnel> {
    const scope = await this.scope(tenantId, period);
    const [funnel, median] = await Promise.all([
      this.metrics.funnel(
        scope,
        schedulingFunnel(scope.vocabulary),
        schedulingStepLabels(scope.vocabulary),
        SCHEDULING_PREFIX,
      ),
      this.metrics.medianMinutesTo(scope, SCHEDULING.COMPLETED),
    ]);
    return { ...this.range(scope), ...funnel, medianMinutesToBook: median };
  }

  async recentConversations(): Promise<RecentConversations> {
    return { items: (await this.metrics.recentConversations(10)).map(toConversationListItem) };
  }

  async upcomingAppointments(): Promise<UpcomingAppointments> {
    return { items: (await this.metrics.upcomingAppointments(new Date(), 10)).map(toAppointment) };
  }

  private range(scope: DashboardScope) {
    return { period: scope.period, from: scope.from.toISOString(), to: scope.to.toISOString() };
  }

  private async scope(tenantId: string, period: DashboardPeriod): Promise<DashboardScope> {
    const [tenant, settings] = await Promise.all([
      this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } }),
      this.prisma.tenantSettings.findUniqueOrThrow({ where: { tenantId } }),
    ]);
    const vocabulary = vocabularySchema.safeParse(settings.vocabulary);
    return {
      tenantId,
      timezone: tenant.timezone,
      vocabulary: vocabulary.success
        ? vocabulary.data
        : BUSINESS_TEMPLATES[tenant.businessType].vocabulary,
      period,
      ...periodRange(period),
    };
  }

  private async enabledModules(): Promise<ModuleKey[]> {
    const rows = await this.prisma.tenantModule.findMany({
      where: { enabled: true },
      orderBy: { sortOrder: 'asc' },
    });
    return rows.flatMap((r) => {
      const key = moduleKeySchema.safeParse(r.moduleKey);
      return key.success ? [key.data] : [];
    });
  }
}

@ApiTags('dashboard')
@ApiPanelAuth()
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('widgets')
  @ApiOperation({
    summary: 'Widgets do núcleo e dos módulos ligados',
    description: 'Lista ordenada de widgets kpi, funnel, list ou timeseries (spec 7.8).',
  })
  @ApiZodQuery(dashboardQuerySchema)
  @ApiZodOk(dashboardWidgetsSchema)
  widgets(
    @Query(new ZodValidationPipe(dashboardQuerySchema)) query: Query,
    @CurrentAuth() auth: AuthInfo,
  ) {
    return this.dashboard.widgets(auth.tenantId!, query.period);
  }

  @Get('overview')
  @ApiOperation({ summary: 'Indicadores (tabela de métricas da spec 7.8)' })
  @ApiZodQuery(dashboardQuerySchema)
  @ApiZodOk(dashboardOverviewSchema)
  overview(
    @Query(new ZodValidationPipe(dashboardQuerySchema)) query: Query,
    @CurrentAuth() auth: AuthInfo,
  ) {
    return this.dashboard.overview(auth.tenantId!, query.period);
  }

  @Get('funnel')
  @ApiOperation({
    summary: 'Funil de agendamento por etapa',
    description: 'Inclui a etapa de maior perda e o abandono pela última etapa alcançada.',
  })
  @ApiZodQuery(dashboardQuerySchema)
  @ApiZodOk(dashboardFunnelSchema)
  funnel(
    @Query(new ZodValidationPipe(dashboardQuerySchema)) query: Query,
    @CurrentAuth() auth: AuthInfo,
  ) {
    return this.dashboard.funnel(auth.tenantId!, query.period);
  }

  @Get('recent-conversations')
  @ApiOperation({ summary: 'Últimas 10 conversas' })
  @ApiZodOk(recentConversationsSchema)
  recentConversations() {
    return this.dashboard.recentConversations();
  }

  @Get('upcoming-appointments')
  @ApiOperation({ summary: 'Próximos 10 agendamentos confirmados' })
  @ApiZodOk(upcomingAppointmentsSchema)
  upcomingAppointments() {
    return this.dashboard.upcomingAppointments();
  }
}
