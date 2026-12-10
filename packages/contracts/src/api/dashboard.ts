import { z } from 'zod';
import { moduleKeySchema } from '../modules.js';
import { isoDateTimeSchema, localDateSchema } from './common.js';
import { appointmentSchema } from './appointments.js';
import { conversationListItemSchema } from './conversations.js';

/** Período das métricas: últimos 7, 30 ou 90 dias até agora. */
export const DASHBOARD_PERIODS = ['7d', '30d', '90d'] as const;
export const dashboardQuerySchema = z.object({
  period: z.enum(DASHBOARD_PERIODS).default('30d'),
});
export type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number];
export type DashboardQuery = z.input<typeof dashboardQuerySchema>;

const periodFields = {
  period: z.enum(DASHBOARD_PERIODS),
  from: isoDateTimeSchema,
  to: isoDateTimeSchema,
};

// ───────────── Funil ─────────────

export const funnelStepSchema = z.object({
  key: z.string(),
  label: z.string(),
  /** Execuções iniciadas no período que chegaram a esta etapa. */
  count: z.number().int(),
  /** count ÷ count da etapa anterior (0–1); nulo na primeira ou se a anterior for 0. */
  conversionFromPrevious: z.number().nullable(),
  /** Quantas pararam entre a etapa anterior e esta (0 na primeira). */
  lossFromPrevious: z.number().int(),
});
export type FunnelStep = z.infer<typeof funnelStepSchema>;

export const funnelDataSchema = z.object({
  steps: z.array(funnelStepSchema),
  /** Etapa com a maior perda em relação à anterior (destacada no painel); nulo sem perdas. */
  biggestLossStep: z.string().nullable(),
  /** Execuções EXPIRED ou CANCELLED agrupadas pela última etapa alcançada (spec 7.8). */
  abandonment: z.array(z.object({ step: z.string(), label: z.string(), count: z.number().int() })),
});
export type FunnelData = z.infer<typeof funnelDataSchema>;

// ───────────── Widgets ─────────────

/**
 * Formato do valor de um KPI: `number` (contagem), `percent` (0–1), `minutes`
 * (duração em minutos) ou `currency_cents` (valor em centavos de real).
 */
export const kpiFormatSchema = z.enum(['number', 'percent', 'minutes', 'currency_cents']);

const widgetBase = {
  /** Identificador estável, ex.: `core.conversations`, `scheduling.funnel`. */
  key: z.string(),
  /** `core` para o núcleo; senão o módulo que fornece o widget. */
  module: z.union([z.literal('core'), moduleKeySchema]),
  title: z.string(),
  description: z.string().nullable(),
};

export const kpiWidgetSchema = z.object({
  ...widgetBase,
  kind: z.literal('kpi'),
  value: z.number().nullable(),
  format: kpiFormatSchema,
  /** Divisão opcional do valor (ex.: conversas com resultado por tipo). */
  breakdown: z.array(z.object({ key: z.string(), label: z.string(), value: z.number() })),
});

export const funnelWidgetSchema = z.object({
  ...widgetBase,
  kind: z.literal('funnel'),
  ...funnelDataSchema.shape,
});

export const listWidgetItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  subtitle: z.string().nullable(),
  /** Momento associado ao item (o frontend formata no fuso da empresa). */
  timestamp: isoDateTimeSchema.nullable(),
  /** Rótulo curto, ex.: "Bot", "Aguardando humano", "12 vezes". */
  badge: z.string().nullable(),
  /** Caminho do painel para abrir o item, ex.: `/conversations/<id>`. */
  href: z.string().nullable(),
});

export const listWidgetSchema = z.object({
  ...widgetBase,
  kind: z.literal('list'),
  items: z.array(listWidgetItemSchema),
  emptyText: z.string(),
});

export const timeseriesWidgetSchema = z.object({
  ...widgetBase,
  kind: z.literal('timeseries'),
  /** Um ponto por dia local do período (dias sem dados vêm com 0). */
  series: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      points: z.array(z.object({ date: localDateSchema, value: z.number() })),
    }),
  ),
});

/** O frontend só desenha estes quatro tipos (spec 7.8): módulo novo não exige tela nova. */
export const dashboardWidgetSchema = z.discriminatedUnion('kind', [
  kpiWidgetSchema,
  funnelWidgetSchema,
  listWidgetSchema,
  timeseriesWidgetSchema,
]);
export type DashboardWidget = z.infer<typeof dashboardWidgetSchema>;
export type KpiWidget = z.infer<typeof kpiWidgetSchema>;
export type FunnelWidget = z.infer<typeof funnelWidgetSchema>;
export type ListWidget = z.infer<typeof listWidgetSchema>;
export type TimeseriesWidget = z.infer<typeof timeseriesWidgetSchema>;

/** GET /dashboard/widgets: núcleo primeiro, depois os módulos ligados, na ordem do menu. */
export const dashboardWidgetsSchema = z.object({
  ...periodFields,
  timezone: z.string(),
  widgets: z.array(dashboardWidgetSchema),
});
export type DashboardWidgets = z.infer<typeof dashboardWidgetsSchema>;

// ───────────── Rotas fixas (spec 7.8) ─────────────

/** Indicadores da tabela de métricas da spec 7.8. Valores de agendamento nulos sem o módulo. */
export const dashboardOverviewSchema = z.object({
  ...periodFields,
  conversations: z.number().int(),
  openConversations: z.number().int(),
  waitingHuman: z.number().int(),
  /** Encerradas sem passar por humano ÷ encerradas (0–1); nulo sem encerradas. */
  automationRate: z.number().nullable(),
  conversationsWithOutcome: z.number().int(),
  botAppointments: z.number().int().nullable(),
  upcomingAppointments: z.number().int().nullable(),
  /** Mediana, em minutos, entre o início da execução e o agendamento concluído. */
  medianMinutesToBook: z.number().nullable(),
});
export type DashboardOverview = z.infer<typeof dashboardOverviewSchema>;

export const recentConversationsSchema = z.object({
  items: z.array(conversationListItemSchema),
});
export type RecentConversations = z.infer<typeof recentConversationsSchema>;

export const upcomingAppointmentsSchema = z.object({ items: z.array(appointmentSchema) });
export type UpcomingAppointments = z.infer<typeof upcomingAppointmentsSchema>;

export const dashboardFunnelSchema = z.object({
  ...periodFields,
  ...funnelDataSchema.shape,
  medianMinutesToBook: z.number().nullable(),
});
export type DashboardFunnel = z.infer<typeof dashboardFunnelSchema>;
