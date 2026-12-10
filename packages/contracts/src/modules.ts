import { z } from 'zod';

/** Módulos disponíveis (spec 5.0). Pedidos, Orçamento e Pesquisa ficam para depois do MVP. */
export const MODULE_KEYS = ['scheduling', 'faq'] as const;
export const moduleKeySchema = z.enum(MODULE_KEYS);
export type ModuleKey = z.infer<typeof moduleKeySchema>;

/** Tipos de resultado de conversa registrados pelos módulos (spec 3.16). */
export const OUTCOME_TYPES = ['appointment.created', 'faq.answered', 'faq.unanswered'] as const;
export const outcomeTypeSchema = z.enum(OUTCOME_TYPES);
export type OutcomeType = z.infer<typeof outcomeTypeSchema>;

/** Tipos de widget que o frontend sabe desenhar (spec 7.8). */
export const WIDGET_KINDS = ['kpi', 'funnel', 'list', 'timeseries'] as const;
export type WidgetKind = (typeof WIDGET_KINDS)[number];
