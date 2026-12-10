import { z } from 'zod';
import { moduleKeySchema, type ModuleKey } from '../modules.js';
import { isoDateTimeSchema, periodMonthSchema } from './common.js';
import { executionSummarySchema } from './conversations.js';

// ───────────── Execuções (depuração) ─────────────

export const listExecutionsQuerySchema = z.object({
  conversationId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListExecutionsQuery = z.infer<typeof listExecutionsQuerySchema>;

export const automationEventSchema = z.object({
  id: z.uuid(),
  fromStep: z.string().nullable(),
  toStep: z.string(),
  reason: z.enum([
    'INPUT',
    'GLOBAL_COMMAND',
    'INVALID_LIMIT',
    'CONFLICT',
    'EXPIRED',
    'HANDOFF',
    'HANDBACK',
  ]),
  createdAt: isoDateTimeSchema,
});

/** Execução com o contexto bruto do motor e as mudanças de etapa, em ordem. */
export const executionDetailSchema = executionSummarySchema.extend({
  conversationId: z.uuid(),
  context: z.unknown(),
  events: z.array(automationEventSchema),
});
export type ExecutionDetail = z.infer<typeof executionDetailSchema>;

export const executionListSchema = z.object({ items: z.array(executionDetailSchema) });
export type ExecutionList = z.infer<typeof executionListSchema>;

// ───────────── Módulos ─────────────

export interface ModuleInfo {
  label: string;
  /** Itens do menu do painel quando o módulo está ligado (spec 5.0, adminPages). */
  adminPages: { path: string; label: string }[];
}

/** Rótulos e páginas do painel de cada módulo. */
export const MODULE_INFO: Record<ModuleKey, ModuleInfo> = {
  scheduling: {
    label: 'Agendamento',
    adminPages: [
      { path: '/appointments', label: 'Agendamentos' },
      { path: '/services', label: 'Serviços' },
    ],
  },
  faq: {
    label: 'Perguntas frequentes',
    adminPages: [{ path: '/faq', label: 'Perguntas frequentes' }],
  },
};

export const moduleViewSchema = z.object({
  key: moduleKeySchema,
  label: z.string(),
  enabled: z.boolean(),
  sortOrder: z.number().int(),
  adminPages: z.array(z.object({ path: z.string(), label: z.string() })),
});
export type ModuleView = z.infer<typeof moduleViewSchema>;

/** Todos os módulos conhecidos, ligados primeiro, na ordem do menu. Só leitura. */
export const moduleListSchema = z.object({ items: z.array(moduleViewSchema) });
export type ModuleList = z.infer<typeof moduleListSchema>;

// ───────────── Consumo ─────────────

export const usageQuerySchema = z.object({
  /** Padrão: mês atual no fuso da empresa. */
  period: periodMonthSchema.optional(),
});
export type UsageQuery = z.infer<typeof usageQuerySchema>;

export const billableCategorySchema = z.enum(['SERVICE', 'UTILITY', 'MARKETING', 'AUTHENTICATION']);

/**
 * Consumo do mês (soma dos UsageCounter de todos os canais) e franquia do plano.
 * `overageMessages` = entregues acima da franquia.
 */
export const usageSchema = z.object({
  period: periodMonthSchema,
  byCategory: z.array(
    z.object({
      category: billableCategorySchema,
      delivered: z.number().int(),
      free: z.number().int(),
      estimatedCostCents: z.number().int(),
    }),
  ),
  totals: z.object({
    delivered: z.number().int(),
    free: z.number().int(),
    estimatedCostCents: z.number().int(),
  }),
  plan: z
    .object({
      plan: z.enum(['ESSENTIAL', 'PROFESSIONAL', 'CUSTOM']),
      includedMessages: z.number().int(),
      overagePriceCents: z.number().int(),
      monthlyPriceCents: z.number().int(),
    })
    .nullable(),
  overageMessages: z.number().int(),
  overageCents: z.number().int(),
  /** Percentual da franquia usado (0–100+), nulo sem plano. */
  usedPercent: z.number().nullable(),
});
export type UsageView = z.infer<typeof usageSchema>;
