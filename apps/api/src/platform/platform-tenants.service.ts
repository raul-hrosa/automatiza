import { Inject, Injectable } from '@nestjs/common';
import { hash } from '@node-rs/argon2';
import {
  BUSINESS_TEMPLATES,
  DEFAULT_BOT_MESSAGES,
  DEFAULT_OVERAGE_PRICE_CENTS,
  ERROR_CODES,
  MODULE_INFO,
  MODULE_KEYS,
  PLAN_PRESETS,
  type ChannelAccountView,
  type CreateTenantInput,
  type CreateTenantResponse,
  type DemoResetResponse,
  type ModuleKey,
  type PlatformModuleList,
  type PlatformUsage,
  type SettingsView,
  type TemplateList,
  type TenantChannels,
  type TenantDetail,
  type TenantList,
  type TenantListQuery,
  type TenantPlanView,
  type UpdateModuleRequest,
  type UpdatePlanRequest,
  type UpdatePlatformSettingsRequest,
  type UpdateTenantRequest,
  type UsageQuery,
} from '@rhrosa/contracts';
import {
  Prisma,
  provisionTenant,
  resetDemoData,
  type BasePrismaClient,
  type ChannelAccount,
  type TenantPlan,
  type TenantScopedClient,
} from '@rhrosa/database';
import { AuditService, type AuditAction } from '../audit/audit.service.js';
import { parseWhatsAppConfig } from '../channels/whatsapp/whatsapp.payload.js';
import { TenantContext } from '../common/context/tenant-context.service.js';
import { AppError } from '../common/errors/app-error.js';
import { notFound } from '../common/validation/id.pipe.js';
import { PRISMA, TENANT_PRISMA } from '../database/database.module.js';
import { InvitesService } from '../invites/invites.service.js';
import { AutomationService } from '../panel/automation/automation.controller.js';
import { DashboardService } from '../panel/dashboard/dashboard.controller.js';
import { SettingsService } from '../panel/settings/settings.controller.js';
import { iso } from '../panel/views.js';

const DAY = 86_400_000;

/** Descrição dos módulos no console (o que ligar muda para a empresa). */
const MODULE_DESCRIPTIONS: Record<ModuleKey, string> = {
  scheduling:
    'Agendamento pelo bot, com serviços, horários livres e páginas de Agendamentos e Serviços.',
  faq: 'Perguntas frequentes no menu do bot, por lista e por palavra-chave.',
};

const STATUS_ACTION: Record<string, AuditAction> = {
  ACTIVE: 'tenant.reactivated',
  SUSPENDED: 'tenant.suspended',
  ARCHIVED: 'tenant.archived',
};

export interface Actor {
  userId: string;
  ip: string | null;
}

const slugTaken = () =>
  new AppError(ERROR_CODES.CONFLICT, 'Este endereço já está em uso por outra empresa', 409, [
    { path: 'slug', message: 'Este endereço já está em uso' },
  ]);

/**
 * Empresas no console (spec 7.9 e 16.3). Usa o client sem escopo, sempre com o tenant
 * explícito; as métricas do painel rodam no contexto da empresa (TenantContext.run).
 */
@Injectable()
export class PlatformTenantsService {
  private readonly dashboard: DashboardService;
  private readonly automation: AutomationService;
  private readonly settings: SettingsService;

  constructor(
    @Inject(PRISMA) private readonly prisma: BasePrismaClient,
    @Inject(TENANT_PRISMA) tenantPrisma: TenantScopedClient,
    private readonly tenantContext: TenantContext,
    private readonly audit: AuditService,
    private readonly invites: InvitesService,
  ) {
    this.dashboard = new DashboardService(tenantPrisma);
    this.automation = new AutomationService(tenantPrisma);
    this.settings = new SettingsService(tenantPrisma, audit);
  }

  templates(): TemplateList {
    return {
      items: Object.values(BUSINESS_TEMPLATES).map((t) => ({
        businessType: t.businessType,
        label: t.label,
        vocabulary: t.vocabulary,
        businessHours: t.businessHours,
        modules: t.modules,
        services: t.services,
        faq: t.faq,
        messages: DEFAULT_BOT_MESSAGES,
      })),
    };
  }

  async list(query: TenantListQuery): Promise<TenantList> {
    const search = query.search?.trim();
    const where: Prisma.TenantWhereInput = {
      ...(query.status === 'ALL'
        ? {}
        : query.status
          ? { status: query.status }
          : { status: { not: 'ARCHIVED' } }),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { slug: { contains: search.toLowerCase() } },
            ],
          }
        : {}),
    };
    const tenants = await this.prisma.tenant.findMany({
      where,
      include: { plan: { select: { plan: true } } },
      orderBy: { name: 'asc' },
    });
    const ids = tenants.map((t) => t.id);
    const since = new Date(Date.now() - 30 * DAY);
    const inIds = { tenantId: { in: ids } };
    const [conversations, appointments, last, waiting, channels] = await Promise.all([
      this.prisma.conversation.groupBy({
        by: ['tenantId'],
        where: { ...inIds, createdAt: { gte: since } },
        _count: { _all: true },
      }),
      this.prisma.appointment.groupBy({
        by: ['tenantId'],
        where: { ...inIds, createdAt: { gte: since } },
        _count: { _all: true },
      }),
      this.prisma.conversation.groupBy({
        by: ['tenantId'],
        where: inIds,
        _max: { lastMessageAt: true },
      }),
      this.prisma.conversation.groupBy({
        by: ['tenantId'],
        where: { ...inIds, status: 'OPEN', mode: 'HUMAN' },
        _count: { _all: true },
      }),
      this.prisma.channelAccount.findMany({
        where: { ...inIds, active: true },
        select: { tenantId: true, channelType: true },
      }),
    ]);
    const count = (rows: { tenantId: string; _count: { _all: number } }[]) =>
      new Map(rows.map((r) => [r.tenantId, r._count._all]));
    const conv = count(conversations);
    const appt = count(appointments);
    const wait = count(waiting);
    const lastAt = new Map(last.map((r) => [r.tenantId, r._max.lastMessageAt]));
    return {
      items: tenants.map((t) => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        businessType: t.businessType,
        status: t.status,
        plan: t.plan?.plan ?? null,
        createdAt: iso(t.createdAt),
        conversations30d: conv.get(t.id) ?? 0,
        appointments30d: appt.get(t.id) ?? 0,
        waitingHuman: wait.get(t.id) ?? 0,
        lastActivityAt: lastAt.get(t.id)?.toISOString() ?? null,
        activeChannels: [
          ...new Set(channels.filter((c) => c.tenantId === t.id).map((c) => c.channelType)),
        ],
      })),
    };
  }

  async detail(id: string): Promise<TenantDetail> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id },
      include: { plan: true, settings: true, channels: { orderBy: { createdAt: 'asc' } } },
    });
    if (!tenant) throw notFound('Empresa');
    const [members, pendingInvites, services, faqEntries, contacts, metrics] = await Promise.all([
      this.prisma.tenantMembership.count({ where: { tenantId: id } }),
      this.prisma.invite.count({
        where: { tenantId: id, usedAt: null, expiresAt: { gt: new Date() } },
      }),
      this.prisma.service.count({ where: { tenantId: id } }),
      this.prisma.faqEntry.count({ where: { tenantId: id } }),
      this.prisma.contact.count({ where: { tenantId: id } }),
      this.tenantContext.run(id, () => this.dashboard.overview(id, '30d')),
    ]);
    return {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      businessType: tenant.businessType,
      timezone: tenant.timezone,
      status: tenant.status,
      createdAt: iso(tenant.createdAt),
      updatedAt: iso(tenant.updatedAt),
      plan: tenant.plan ? toPlan(tenant.plan) : null,
      channels: tenant.channels.map(toChannel),
      simulator: {
        enabled: tenant.settings?.simulatorEnabled ?? false,
        accessCodeRequired: Boolean(tenant.settings?.simulatorAccessCodeHash),
        path: simulatorPath(tenant.slug),
      },
      counts: { members, pendingInvites, services, faqEntries, contacts },
      metrics,
    };
  }

  async create(input: CreateTenantInput, actor: Actor): Promise<CreateTenantResponse> {
    await this.assertSlugFree(input.slug);
    const overrides = input.template ?? {};
    let tenantId: string;
    try {
      tenantId = await this.prisma.$transaction(async (tx) => {
        const tenant = await provisionTenant(tx, {
          name: input.name,
          slug: input.slug,
          businessType: input.businessType,
          timezone: input.timezone,
        });
        // Passo 2 do assistente: o operador pode ajustar o modelo antes de criar.
        if (overrides.services) {
          await tx.service.deleteMany({ where: { tenantId: tenant.id } });
          await tx.service.createMany({
            data: overrides.services.map((s, sortOrder) => ({
              tenantId: tenant.id,
              name: s.name,
              description: s.description || null,
              durationMinutes: s.durationMinutes,
              sortOrder,
            })),
          });
        }
        if (overrides.businessHours || overrides.vocabulary || overrides.messages) {
          await tx.tenantSettings.update({
            where: { tenantId: tenant.id },
            data: {
              ...(overrides.businessHours ? { businessHours: overrides.businessHours } : {}),
              ...(overrides.vocabulary ? { vocabulary: overrides.vocabulary } : {}),
              ...(overrides.messages
                ? { messages: { ...DEFAULT_BOT_MESSAGES, ...overrides.messages } }
                : {}),
            },
          });
        }
        return tenant.id;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw slugTaken();
      throw error;
    }

    await this.audit.record({
      action: 'tenant.created',
      actorUserId: actor.userId,
      tenantId,
      metadata: {
        name: input.name,
        slug: input.slug,
        businessType: input.businessType,
        timezone: input.timezone,
        templateOverrides: Object.keys(overrides),
      },
      ip: actor.ip,
    });

    let invite: CreateTenantResponse['invite'] = null;
    if (input.firstAdmin) {
      const { email, name } = input.firstAdmin;
      // Usuário sem senha até aceitar o convite (spec 3.3): guarda o nome informado.
      const existing = await this.prisma.user.findUnique({ where: { email } });
      if (!existing && name) {
        await this.prisma.user.create({ data: { email, name, passwordHash: null } });
      }
      invite = await this.invites.create({
        tenantId,
        email,
        role: 'ADMIN',
        purpose: 'INVITE',
        createdById: actor.userId,
      });
      await this.audit.record({
        action: 'user.invited',
        actorUserId: actor.userId,
        tenantId,
        metadata: { email, role: 'ADMIN', inviteId: invite.id, firstAdmin: true },
        ip: actor.ip,
      });
    }

    return {
      tenant: await this.detail(tenantId),
      invite,
      simulatorUrl: this.invites.webUrl(simulatorPath(input.slug)),
    };
  }

  async update(id: string, body: UpdateTenantRequest, actor: Actor): Promise<TenantDetail> {
    const current = await this.prisma.tenant.findUnique({ where: { id } });
    if (!current) throw notFound('Empresa');
    const { reason, ...fields } = body;
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    for (const [key, value] of Object.entries(fields)) {
      const before = current[key as keyof typeof fields];
      if (value !== undefined && value !== before) changes[key] = { from: before, to: value };
    }
    if (Object.keys(changes).length === 0) return this.detail(id);
    if (changes['slug']) await this.assertSlugFree(fields.slug!, id);

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.tenant.update({
          where: { id },
          data: Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v.to])),
        });
        if (changes['slug']) {
          // O canal do simulador usa o slug como external_id (spec 3.4).
          await tx.channelAccount.updateMany({
            where: { tenantId: id, channelType: 'SIMULATOR', externalId: current.slug },
            data: { externalId: fields.slug },
          });
        }
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw slugTaken();
      throw error;
    }

    const { status, ...rest } = changes;
    if (Object.keys(rest).length > 0) {
      await this.audit.record({
        action: 'tenant.updated',
        actorUserId: actor.userId,
        tenantId: id,
        metadata: { changes: rest },
        ip: actor.ip,
      });
    }
    if (status) {
      await this.audit.record({
        action: STATUS_ACTION[status.to as string]!,
        actorUserId: actor.userId,
        tenantId: id,
        metadata: { from: status.from, to: status.to, ...(reason ? { reason } : {}) },
        ip: actor.ip,
      });
    }
    return this.detail(id);
  }

  async getSettings(id: string): Promise<SettingsView> {
    await this.ensureExists(id);
    return this.tenantContext.run(id, () => this.settings.get(id));
  }

  async updateSettings(
    id: string,
    body: UpdatePlatformSettingsRequest,
    actor: Actor,
  ): Promise<SettingsView> {
    await this.ensureExists(id);
    const { name, messages, simulatorAccessCode, ...settings } = body;
    const accessCodeHash =
      simulatorAccessCode === undefined
        ? undefined
        : simulatorAccessCode === null
          ? null
          : await hash(simulatorAccessCode);
    await this.prisma.$transaction(async (tx) => {
      if (name !== undefined) await tx.tenant.update({ where: { id }, data: { name } });
      const current = await tx.tenantSettings.findUniqueOrThrow({ where: { tenantId: id } });
      await tx.tenantSettings.update({
        where: { tenantId: id },
        data: {
          ...settings,
          ...(messages
            ? {
                messages: { ...DEFAULT_BOT_MESSAGES, ...(current.messages as object), ...messages },
              }
            : {}),
          ...(accessCodeHash !== undefined ? { simulatorAccessCodeHash: accessCodeHash } : {}),
        },
      });
    });
    await this.audit.record({
      action: 'tenant.settings_updated',
      actorUserId: actor.userId,
      tenantId: id,
      metadata: {
        fields: Object.keys(body),
        ...(settings.simulatorEnabled !== undefined
          ? { simulatorEnabled: settings.simulatorEnabled }
          : {}),
        ...(simulatorAccessCode !== undefined
          ? { simulatorAccessCode: simulatorAccessCode === null ? 'removed' : 'set' }
          : {}),
      },
      ip: actor.ip,
    });
    return this.getSettings(id);
  }

  async updatePlan(id: string, body: UpdatePlanRequest, actor: Actor): Promise<TenantPlanView> {
    await this.ensureExists(id);
    const current = await this.prisma.tenantPlan.findUnique({ where: { tenantId: id } });
    const kind = body.plan ?? current?.plan ?? 'ESSENTIAL';
    const preset = kind === 'CUSTOM' ? PLAN_PRESETS.ESSENTIAL : PLAN_PRESETS[kind];
    const data = {
      plan: kind,
      monthlyPriceCents:
        body.monthlyPriceCents ?? current?.monthlyPriceCents ?? preset.monthlyPriceCents,
      setupFeeCents: body.setupFeeCents ?? current?.setupFeeCents ?? preset.setupFeeCents,
      includedMessages:
        body.includedMessages ?? current?.includedMessages ?? preset.includedMessages,
      overagePriceCents:
        body.overagePriceCents ?? current?.overagePriceCents ?? DEFAULT_OVERAGE_PRICE_CENTS,
      billingCycle: body.billingCycle ?? current?.billingCycle ?? 'MONTHLY',
      startedAt: body.startedAt
        ? new Date(`${body.startedAt}T00:00:00Z`)
        : (current?.startedAt ?? new Date()),
    };
    const plan = await this.prisma.tenantPlan.upsert({
      where: { tenantId: id },
      create: { tenantId: id, ...data },
      update: data,
    });
    await this.audit.record({
      action: 'tenant.plan_updated',
      actorUserId: actor.userId,
      tenantId: id,
      metadata: { from: current ? toPlan(current) : null, to: toPlan(plan) },
      ip: actor.ip,
    });
    return toPlan(plan);
  }

  async channels(id: string): Promise<TenantChannels> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id },
      include: { settings: true, channels: { orderBy: { createdAt: 'asc' } } },
    });
    if (!tenant) throw notFound('Empresa');
    return {
      simulator: {
        enabled: tenant.settings?.simulatorEnabled ?? false,
        accessCodeRequired: Boolean(tenant.settings?.simulatorAccessCodeHash),
        path: simulatorPath(tenant.slug),
      },
      accounts: tenant.channels.map(toChannel),
      whatsappSignupAvailable: false,
    };
  }

  async updateChannel(
    id: string,
    channelId: string,
    active: boolean,
    actor: Actor,
  ): Promise<TenantChannels> {
    const channel = await this.prisma.channelAccount.findFirst({
      where: { id: channelId, tenantId: id },
    });
    if (!channel) throw notFound('Canal');
    if (channel.active !== active) {
      await this.prisma.channelAccount.update({ where: { id: channelId }, data: { active } });
      await this.audit.record({
        action: 'channel.updated',
        actorUserId: actor.userId,
        tenantId: id,
        metadata: { channelId, channelType: channel.channelType, active },
        ip: actor.ip,
      });
    }
    return this.channels(id);
  }

  async modules(id: string): Promise<PlatformModuleList> {
    await this.ensureExists(id);
    const rows = await this.prisma.tenantModule.findMany({ where: { tenantId: id } });
    const byKey = new Map(rows.map((r) => [r.moduleKey, r]));
    const items = MODULE_KEYS.map((key, index) => {
      const row = byKey.get(key);
      return {
        key,
        label: MODULE_INFO[key].label,
        description: MODULE_DESCRIPTIONS[key],
        enabled: row?.enabled ?? false,
        sortOrder: row?.sortOrder ?? 100 + index,
        config: row?.config ?? {},
        configured: Boolean(row),
        updatedAt: row ? iso(row.updatedAt) : null,
      };
    });
    items.sort((a, b) => a.sortOrder - b.sortOrder);
    return { items };
  }

  async updateModule(
    id: string,
    key: ModuleKey,
    body: UpdateModuleRequest,
    actor: Actor,
  ): Promise<PlatformModuleList> {
    await this.ensureExists(id);
    const current = await this.prisma.tenantModule.findUnique({
      where: { tenantId_moduleKey: { tenantId: id, moduleKey: key } },
    });
    const data = {
      ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
      ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
      ...(body.config !== undefined ? { config: body.config as Prisma.InputJsonObject } : {}),
    };
    await this.prisma.tenantModule.upsert({
      where: { tenantId_moduleKey: { tenantId: id, moduleKey: key } },
      create: {
        tenantId: id,
        moduleKey: key,
        enabled: body.enabled ?? true,
        sortOrder: body.sortOrder ?? MODULE_KEYS.indexOf(key),
        config: (body.config ?? {}) as Prisma.InputJsonObject,
      },
      update: data,
    });
    await this.audit.record({
      action: 'module.updated',
      actorUserId: actor.userId,
      tenantId: id,
      metadata: {
        module: key,
        ...data,
        ...(current
          ? { previous: { enabled: current.enabled, sortOrder: current.sortOrder } }
          : {}),
      },
      ip: actor.ip,
    });
    return this.modules(id);
  }

  async usage(id: string, query: UsageQuery): Promise<PlatformUsage> {
    const tenant = await this.prisma.tenant.findUnique({ where: { id }, include: { plan: true } });
    if (!tenant) throw notFound('Empresa');
    const usage = await this.tenantContext.run(id, () => this.automation.usage(id, query));
    const [year, month] = usage.period.split('-').map(Number) as [number, number];
    const { from, to } = monthRange(year, month, tenant.timezone);
    const outbound = await this.prisma.message.groupBy({
      by: ['senderType'],
      where: {
        tenantId: id,
        direction: 'OUTBOUND',
        senderType: { in: ['BOT', 'HUMAN'] },
        createdAt: { gte: from, lt: to },
      },
      _count: { _all: true },
    });
    const bot = outbound.find((o) => o.senderType === 'BOT')?._count._all ?? 0;
    const human = outbound.find((o) => o.senderType === 'HUMAN')?._count._all ?? 0;
    return {
      ...usage,
      outbound: { bot, human, total: bot + human },
      planDetails: tenant.plan ? toPlan(tenant.plan) : null,
      invoiceCents: (tenant.plan?.monthlyPriceCents ?? 0) + usage.overageCents,
    };
  }

  async demoReset(id: string, actor: Actor): Promise<DemoResetResponse> {
    await this.ensureExists(id);
    const counts = await this.prisma.$transaction((tx) => resetDemoData(tx, id), {
      timeout: 120_000,
    });
    const numeric = Object.fromEntries(
      Object.entries(counts).filter((e): e is [string, number] => typeof e[1] === 'number'),
    );
    await this.audit.record({
      action: 'demo.reset',
      actorUserId: actor.userId,
      tenantId: id,
      metadata: numeric,
      ip: actor.ip,
    });
    return { ok: true, counts: numeric };
  }

  async ensureExists(id: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id }, select: { id: true } });
    if (!tenant) throw notFound('Empresa');
  }

  private async assertSlugFree(slug: string, exceptTenantId?: string) {
    const [tenant, channel] = await Promise.all([
      this.prisma.tenant.findUnique({ where: { slug }, select: { id: true } }),
      this.prisma.channelAccount.findUnique({
        where: { channelType_externalId: { channelType: 'SIMULATOR', externalId: slug } },
        select: { tenantId: true },
      }),
    ]);
    if (
      (tenant && tenant.id !== exceptTenantId) ||
      (channel && channel.tenantId !== exceptTenantId)
    ) {
      throw slugTaken();
    }
  }
}

export const simulatorPath = (slug: string) => `/simulator/${slug}`;

function toPlan(p: TenantPlan): TenantPlanView {
  return {
    plan: p.plan,
    monthlyPriceCents: p.monthlyPriceCents,
    setupFeeCents: p.setupFeeCents,
    includedMessages: p.includedMessages,
    overagePriceCents: p.overagePriceCents,
    billingCycle: p.billingCycle,
    startedAt: p.startedAt.toISOString().slice(0, 10),
  };
}

function toChannel(c: ChannelAccount): ChannelAccountView {
  return {
    id: c.id,
    channelType: c.channelType,
    externalId: c.externalId,
    active: c.active,
    displayPhone:
      c.channelType === 'WHATSAPP_CLOUD'
        ? (parseWhatsAppConfig(c.config).displayPhone ?? null)
        : null,
    createdAt: iso(c.createdAt),
  };
}

function isUniqueViolation(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/** Início do dia 1 do mês no fuso informado, em UTC. */
export function monthStart(year: number, month: number, timeZone: string): Date {
  const guess = Date.UTC(year, month - 1, 1);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(guess));
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  const asLocal = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
  return new Date(guess - (asLocal - guess));
}

export function monthRange(year: number, month: number, timeZone: string) {
  const next = month === 12 ? { y: year + 1, m: 1 } : { y: year, m: month + 1 };
  return { from: monthStart(year, month, timeZone), to: monthStart(next.y, next.m, timeZone) };
}
