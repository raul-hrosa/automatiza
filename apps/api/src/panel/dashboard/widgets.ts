import type {
  DashboardWidget,
  KpiWidget,
  ListWidget,
  ModuleKey,
  TimeseriesWidget,
  Vocabulary,
} from '@rhrosa/contracts';
import { formatTime, localDate, formatDayShort, SCHEDULING } from '@rhrosa/engine';
import { toConversationListItem } from '../views.js';
import { daysOf, type DashboardMetrics, type DashboardScope, type FunnelStage } from './metrics.js';

/**
 * Widgets do dashboard (spec 7.8): o núcleo e um provedor por módulo. Um módulo novo
 * entra aqui com os seus widgets, sem tela nova no frontend (kpi, funnel, list, timeseries).
 */
export type WidgetProvider = (
  metrics: DashboardMetrics,
  scope: DashboardScope,
) => Promise<DashboardWidget[]>;

const OUTCOME_LABELS: Record<string, string> = {
  'appointment.created': 'Agendamentos',
  'faq.answered': 'Dúvidas respondidas',
  'faq.unanswered': 'Dúvidas sem resposta',
};

function kpi(
  w: Pick<KpiWidget, 'key' | 'module' | 'title' | 'value'> &
    Partial<Pick<KpiWidget, 'format' | 'description' | 'breakdown'>>,
): KpiWidget {
  return { kind: 'kpi', format: 'number', description: null, breakdown: [], ...w };
}

function series(
  scope: DashboardScope,
  key: string,
  label: string,
  values: Map<string, number>,
): TimeseriesWidget['series'][number] {
  return {
    key,
    label,
    points: daysOf(scope).map((date) => ({ date, value: values.get(date) ?? 0 })),
  };
}

// ───────────── Núcleo ─────────────

export const coreWidgets: WidgetProvider = async (m, s) => {
  const [created, open, waiting, rate, outcomes, perDay, recent] = await Promise.all([
    m.conversationsCreated(s),
    m.openConversations(),
    m.waitingHuman(),
    m.automationRate(s),
    m.outcomes(s),
    m.conversationsPerDay(s),
    m.recentConversations(10),
  ]);
  const recentList: ListWidget = {
    kind: 'list',
    key: 'core.recent_conversations',
    module: 'core',
    title: 'Últimas conversas',
    description: null,
    emptyText: 'Nenhuma conversa ainda',
    items: recent.map(toConversationListItem).map((c) => ({
      id: c.id,
      title: c.contact.name ?? c.contact.phone,
      subtitle: c.lastMessage?.content.slice(0, 120) ?? null,
      timestamp: c.lastMessageAt,
      badge: c.status === 'CLOSED' ? 'Encerrada' : c.mode === 'HUMAN' ? 'Aguardando humano' : 'Bot',
      href: `/conversations/${c.id}`,
    })),
  };
  return [
    kpi({ key: 'core.conversations', module: 'core', title: 'Conversas', value: created }),
    kpi({
      key: 'core.open',
      module: 'core',
      title: 'Conversas abertas',
      value: open,
      description: 'Agora',
    }),
    kpi({
      key: 'core.waiting_human',
      module: 'core',
      title: 'Aguardando humano',
      value: waiting,
      description: 'Agora',
    }),
    kpi({
      key: 'core.automation_rate',
      module: 'core',
      title: 'Taxa de automação',
      value: rate,
      format: 'percent',
      description: 'Conversas encerradas sem passar por um atendente',
    }),
    kpi({
      key: 'core.with_outcome',
      module: 'core',
      title: 'Conversas com resultado',
      value: outcomes.total,
      breakdown: [...outcomes.byType].map(([type, value]) => ({
        key: type,
        label: OUTCOME_LABELS[type] ?? type,
        value,
      })),
    }),
    {
      kind: 'timeseries',
      key: 'core.conversations_per_day',
      module: 'core',
      title: 'Conversas por dia',
      description: null,
      series: [series(s, 'conversations', 'Conversas', perDay)],
    },
    recentList,
  ];
};

// ───────────── Agendamento ─────────────

export function schedulingFunnel(v: Vocabulary): FunnelStage[] {
  return [
    { key: 'started', label: 'Começaram a agendar', steps: [SCHEDULING.SERVICE_SELECTION] },
    { key: 'service', label: `Escolheram ${v.service}`, steps: [SCHEDULING.DATE_SELECTION] },
    { key: 'day', label: 'Escolheram o dia', steps: [SCHEDULING.TIME_SELECTION] },
    {
      key: 'time',
      label: 'Escolheram o horário',
      steps: [SCHEDULING.CUSTOMER_NAME, SCHEDULING.CONFIRMATION],
    },
    { key: 'confirmation', label: 'Chegaram à confirmação', steps: [SCHEDULING.CONFIRMATION] },
    { key: 'completed', label: 'Confirmaram', steps: [SCHEDULING.COMPLETED] },
  ];
}

export function schedulingStepLabels(v: Vocabulary): Record<string, string> {
  return {
    [SCHEDULING.SERVICE_SELECTION]: `Escolhendo ${v.service}`,
    [SCHEDULING.DATE_SELECTION]: 'Escolhendo o dia',
    [SCHEDULING.TIME_SELECTION]: 'Escolhendo o horário',
    [SCHEDULING.CUSTOMER_NAME]: 'Informando o nome',
    [SCHEDULING.CONFIRMATION]: 'Confirmação',
    [SCHEDULING.COMPLETED]: 'Concluído',
  };
}

export const SCHEDULING_PREFIX = 'scheduling.';

export const schedulingWidgets: WidgetProvider = async (m, s) => {
  const v = s.vocabulary;
  const [bot, upcoming, median, funnel, perDay, next] = await Promise.all([
    m.botAppointments(s),
    m.upcomingCount(s.to),
    m.medianMinutesTo(s, SCHEDULING.COMPLETED),
    m.funnel(s, schedulingFunnel(v), schedulingStepLabels(v), SCHEDULING_PREFIX),
    m.appointmentsPerDay(s),
    m.upcomingAppointments(s.to, 10),
  ]);
  const bySource = (source: string) =>
    new Map(perDay.filter((r) => r.source === source).map((r) => [r.day, r.count]));
  return [
    kpi({
      key: 'scheduling.bot_appointments',
      module: 'scheduling',
      title: 'Agendamentos pelo bot',
      value: bot,
    }),
    kpi({
      key: 'scheduling.upcoming',
      module: 'scheduling',
      title: 'Agendamentos futuros',
      value: upcoming,
      description: 'Confirmados a partir de agora',
    }),
    kpi({
      key: 'scheduling.time_to_book',
      module: 'scheduling',
      title: 'Tempo até agendar',
      value: median,
      format: 'minutes',
      description: 'Mediana entre o início da conversa e a confirmação',
    }),
    {
      kind: 'funnel',
      key: 'scheduling.funnel',
      module: 'scheduling',
      title: 'Funil de agendamento',
      description: 'Conversas que iniciaram o agendamento no período, por etapa alcançada',
      ...funnel,
    },
    {
      kind: 'timeseries',
      key: 'scheduling.appointments_per_day',
      module: 'scheduling',
      title: 'Agendamentos criados por dia',
      description: null,
      series: [
        series(s, 'bot', 'Bot', bySource('BOT')),
        series(s, 'admin', 'Painel', bySource('ADMIN')),
      ],
    },
    {
      kind: 'list',
      key: 'scheduling.upcoming_appointments',
      module: 'scheduling',
      title: 'Próximos agendamentos',
      description: null,
      emptyText: 'Nenhum agendamento futuro',
      items: next.map((a) => ({
        id: a.id,
        title: a.contact.name ?? a.contact.phone,
        subtitle: `${a.service.name} · ${formatDayShort(localDate(a.scheduledAt, s.timezone))} ${formatTime(a.scheduledAt, s.timezone)}`,
        timestamp: a.scheduledAt.toISOString(),
        badge: a.source === 'BOT' ? 'Bot' : 'Painel',
        href: `/appointments/${a.id}`,
      })),
    },
  ];
};

// ───────────── Perguntas frequentes ─────────────

export const faqWidgets: WidgetProvider = async (m, s) => {
  const [answered, unanswered, top] = await Promise.all([
    m.outcomeCount(s, 'faq.answered'),
    m.outcomeCount(s, 'faq.unanswered'),
    m.topFaq(s, 5),
  ]);
  return [
    kpi({ key: 'faq.answered', module: 'faq', title: 'Dúvidas respondidas', value: answered }),
    kpi({
      key: 'faq.unanswered',
      module: 'faq',
      title: 'Dúvidas sem resposta',
      value: unanswered,
      description: 'O bot não encontrou resposta e ofereceu um atendente',
    }),
    {
      kind: 'list',
      key: 'faq.top_questions',
      module: 'faq',
      title: 'Perguntas mais feitas',
      description: null,
      emptyText: 'Nenhuma pergunta respondida no período',
      items: top.map((t) => ({
        id: t.id,
        title: t.title,
        subtitle: null,
        timestamp: null,
        badge: t.count === 1 ? '1 vez' : `${t.count} vezes`,
        href: '/faq',
      })),
    },
  ];
};

/** Widgets de cada módulo; a ordem final segue `TenantModule.sort_order`. */
export const MODULE_WIDGETS: Record<ModuleKey, WidgetProvider> = {
  scheduling: schedulingWidgets,
  faq: faqWidgets,
};
