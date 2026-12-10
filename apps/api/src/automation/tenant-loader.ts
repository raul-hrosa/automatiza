import {
  botMessagesSchema,
  businessHoursSchema,
  DEFAULT_BOT_MESSAGES,
  moduleKeySchema,
  vocabularySchema,
  BUSINESS_TEMPLATES,
  type ModuleKey,
} from '@rhrosa/contracts';
import type { AvailabilityRules, TenantInfo } from '@rhrosa/engine';
import type { TenantTx } from '../database/types.js';

export interface LoadedTenant {
  info: TenantInfo;
  rules: AvailabilityRules;
  inactivityTimeoutMinutes: number;
}

/** Monta o que o motor precisa a partir de Tenant, TenantSettings e TenantModule. */
export async function loadTenant(tx: TenantTx, tenantId: string): Promise<LoadedTenant> {
  const [tenant, settings, modules] = await Promise.all([
    tx.tenant.findUniqueOrThrow({ where: { id: tenantId } }),
    tx.tenantSettings.findUniqueOrThrow({ where: { tenantId } }),
    tx.tenantModule.findMany({ where: { enabled: true }, orderBy: { sortOrder: 'asc' } }),
  ]);
  const template = BUSINESS_TEMPLATES[tenant.businessType];
  const vocabulary = vocabularySchema.safeParse(settings.vocabulary);
  const businessHours = businessHoursSchema.parse(settings.businessHours);
  const messages = botMessagesSchema.safeParse({
    ...DEFAULT_BOT_MESSAGES,
    ...(settings.messages as object),
  });

  return {
    info: {
      name: tenant.name,
      timezone: tenant.timezone,
      vocabulary: vocabulary.success ? vocabulary.data : template.vocabulary,
      messages: messages.success ? messages.data : DEFAULT_BOT_MESSAGES,
      businessHours,
      modules: modules
        .map((m) => moduleKeySchema.safeParse(m.moduleKey))
        .filter((r) => r.success)
        .map((r) => r.data as ModuleKey),
    },
    rules: {
      businessHours,
      slotIntervalMinutes: settings.slotIntervalMinutes,
      minLeadMinutes: settings.minLeadMinutes,
      bookingHorizonDays: settings.bookingHorizonDays,
      timezone: tenant.timezone,
    },
    inactivityTimeoutMinutes: settings.inactivityTimeoutMinutes,
  };
}
