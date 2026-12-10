import type { BillableCategory } from '@rhrosa/database';

/**
 * Medição de consumo do WhatsApp (spec 3.18 e 4.5, custos). É uma estimativa para o
 * painel e o console; a fatura oficial é a da Meta.
 *
 * Fórmula, por número (ChannelAccount), mês e categoria:
 *   delivered_count      = mensagens entregues no mês (inclui as gratuitas)
 *   free_count           = min(delivered_count, franquia gratuita da categoria)
 *   pagas                = delivered_count - free_count
 *   estimated_cost_cents = round(pagas × preço em décimos de centavo / 10)
 *
 * O custo é recalculado sobre o total acumulado (não somando 4 centavos por mensagem),
 * então o arredondamento não acumula erro: 1.000 mensagens pagas a R$ 0,035 dão R$ 35,00.
 */
export const USAGE_PRICING: Record<
  BillableCategory,
  { freePerMonth: number; priceDeciCents: number }
> = {
  // Respostas dentro da janela de 24h: 1.000 grátis por número por mês; depois ~R$ 0,035.
  SERVICE: { freePerMonth: 1000, priceDeciCents: 35 },
  // Templates (M3): sem franquia.
  UTILITY: { freePerMonth: 0, priceDeciCents: 35 },
  AUTHENTICATION: { freePerMonth: 0, priceDeciCents: 35 },
  MARKETING: { freePerMonth: 0, priceDeciCents: 320 },
};

/** Custo estimado em centavos para o total entregue no mês (fórmula acima). */
export function estimateCostCents(category: BillableCategory, deliveredCount: number): number {
  const { freePerMonth, priceDeciCents } = USAGE_PRICING[category];
  const paid = Math.max(0, deliveredCount - freePerMonth);
  return Math.round((paid * priceDeciCents) / 10);
}

/** Mês `YYYY-MM` de um instante, no fuso da empresa. */
export function usagePeriod(at: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get('year')}-${get('month')}`;
}

interface RawExecutor {
  $executeRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<number>;
}

/**
 * Soma uma mensagem entregue ao contador do mês, numa única instrução (sem corrida entre
 * webhooks simultâneos). Aplica a fórmula do topo do arquivo no próprio banco.
 */
export async function countDelivery(
  db: RawExecutor,
  args: { tenantId: string; channelAccountId: string; period: string; category: BillableCategory },
): Promise<void> {
  const { freePerMonth, priceDeciCents } = USAGE_PRICING[args.category];
  await db.$executeRaw`
    INSERT INTO usage_counters AS u
      (tenant_id, channel_account_id, period, category,
       delivered_count, free_count, estimated_cost_cents, updated_at)
    VALUES (${args.tenantId}::uuid, ${args.channelAccountId}::uuid, ${args.period},
       ${args.category}::"BillableCategory",
       1, LEAST(1, ${freePerMonth}::int), ${estimateCostCents(args.category, 1)}, now())
    ON CONFLICT (channel_account_id, period, category) DO UPDATE SET
      delivered_count = u.delivered_count + 1,
      free_count = LEAST(u.delivered_count + 1, ${freePerMonth}::int),
      estimated_cost_cents = ROUND(
        GREATEST(u.delivered_count + 1 - ${freePerMonth}::int, 0) * ${priceDeciCents}::numeric / 10
      )::int,
      updated_at = now()`;
}
