import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import {
  platformOverviewSchema,
  tenantDetailSchema,
  tenantListSchema,
  type CreateTenantResponse,
} from '@rhrosa/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createApp,
  createTenant,
  createUser,
  db,
  dropTenants,
  login,
  sessionFrom,
  TEST_PASSWORD,
  trackEmail,
  trackTenant,
} from './support.js';

let app: INestApplication;
let http: ReturnType<typeof request>;
let operator: { id: string; cookie: string };

const slug = () => `p-${randomUUID().slice(0, 8)}`;
const email = () => `c-${randomUUID().slice(0, 8)}@teste.local`;

const get = (path: string, cookie = operator.cookie) =>
  http.get(`/api/v1/platform${path}`).set('Cookie', cookie);
const post = (path: string, body?: object, cookie = operator.cookie) =>
  http.post(`/api/v1/platform${path}`).set('Cookie', cookie).send(body);
const patch = (path: string, body?: object) =>
  http.patch(`/api/v1/platform${path}`).set('Cookie', operator.cookie).send(body);

/** Cria pelo console e registra para remoção no fim (espera 201). */
async function createViaConsole(body: Record<string, unknown> = {}) {
  const res = await post('/tenants', {
    name: 'Clínica Console',
    slug: slug(),
    businessType: 'CLINIC',
    ...body,
  });
  if (res.body?.tenant?.id) trackTenant(res.body.tenant.id);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res;
}

beforeAll(async () => {
  app = await createApp();
  http = request(app.getHttpServer());
  const user = await createUser({ platformRole: 'ADMIN', name: 'Operador Teste' });
  operator = { id: user.id, cookie: (await login(app, user.email)).cookie };
});

afterAll(async () => {
  await dropTenants();
  await app?.close();
});

describe('acesso', () => {
  it('nega as rotas da plataforma a quem não é operador', async () => {
    const { tenant } = await createTenant();
    const admin = await createUser({ tenantIds: [tenant.id] });
    const { cookie } = await login(app, admin.email);
    for (const path of ['/overview', '/tenants', `/tenants/${tenant.id}`, '/audit']) {
      const res = await get(path, cookie).expect(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
    await post('/tenants', { name: 'X', slug: slug(), businessType: 'OTHER' }, cookie).expect(403);
    await http.get('/api/v1/platform/overview').expect(401);
  });
});

describe('empresas', () => {
  it('cria a empresa a partir do modelo, com serviços, FAQ, canal do simulador e convite', async () => {
    const adminEmail = email();
    trackEmail(adminEmail);
    const res = await createViaConsole({
      timezone: 'America/Manaus',
      firstAdmin: { name: 'Dra. Paula', email: adminEmail.toUpperCase() },
    });
    const body = res.body as CreateTenantResponse;
    expect(tenantDetailSchema.safeParse(body.tenant).success).toBe(true);
    expect(body.tenant).toMatchObject({
      businessType: 'CLINIC',
      timezone: 'America/Manaus',
      status: 'ACTIVE',
      plan: { plan: 'ESSENTIAL', includedMessages: 1000 },
      simulator: { enabled: true, accessCodeRequired: false },
    });
    expect(body.tenant.counts.services).toBe(3);
    expect(body.tenant.counts.faqEntries).toBeGreaterThanOrEqual(3);
    expect(body.tenant.channels).toEqual([
      expect.objectContaining({
        channelType: 'SIMULATOR',
        externalId: body.tenant.slug,
        active: true,
      }),
    ]);
    expect(body.invite).toMatchObject({ email: adminEmail, role: 'ADMIN', purpose: 'INVITE' });
    expect(body.invite!.url).toMatch(new RegExp(`/convite/${body.invite!.token}$`));
    expect(body.simulatorUrl).toMatch(new RegExp(`/simulator/${body.tenant.slug}$`));

    const modules = await db.tenantModule.findMany({ where: { tenantId: body.tenant.id } });
    expect(modules.map((m) => m.moduleKey).sort()).toEqual(['faq', 'scheduling']);
    const invite = await db.invite.findUniqueOrThrow({ where: { id: body.invite!.id } });
    expect(invite.tokenHash).not.toBe(body.invite!.token);
    const pending = await db.user.findUniqueOrThrow({ where: { email: adminEmail } });
    expect(pending).toMatchObject({ name: 'Dra. Paula', passwordHash: null });

    const audit = await db.auditLog.findMany({
      where: { tenantId: body.tenant.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(audit.map((a) => a.action)).toEqual(['tenant.created', 'user.invited']);
    expect(audit[0]!.actorUserId).toBe(operator.id);
  });

  it('aplica os ajustes do modelo antes de criar', async () => {
    const res = await createViaConsole({
      businessType: 'SALON',
      template: {
        services: [{ name: 'Barba', durationMinutes: 20 }],
        vocabulary: {
          customer: 'cliente',
          service: 'serviço',
          services: 'serviços',
          appointment: 'horário',
        },
        messages: { welcome: 'Oi! Bem-vindo à {tenantName}.' },
      },
    });
    const id = res.body.tenant.id as string;
    const services = await db.service.findMany({ where: { tenantId: id } });
    expect(services.map((s) => s.name)).toEqual(['Barba']);
    const settings = await db.tenantSettings.findUniqueOrThrow({ where: { tenantId: id } });
    expect((settings.messages as { welcome: string }).welcome).toBe(
      'Oi! Bem-vindo à {tenantName}.',
    );
  });

  it('recusa slug duplicado, inválido ou reservado', async () => {
    const first = await createViaConsole();
    const dup = await post('/tenants', {
      name: 'Outra',
      slug: first.body.tenant.slug,
      businessType: 'OTHER',
    }).expect(409);
    expect(dup.body.error).toMatchObject({ code: 'CONFLICT' });
    const bad = await post('/tenants', {
      name: 'Outra',
      slug: 'Com Espaço',
      businessType: 'OTHER',
    });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details[0].path).toBe('slug');
    await post('/tenants', { name: 'Outra', slug: 'platform', businessType: 'OTHER' }).expect(400);
  });

  it('lista com busca, métricas e arquivadas ocultas', async () => {
    const created = await createViaConsole({ name: 'Ótica Busca Única' });
    const list = await get(`/tenants?search=${encodeURIComponent('busca única')}`).expect(200);
    expect(tenantListSchema.safeParse(list.body).success).toBe(true);
    expect(list.body.items).toEqual([
      expect.objectContaining({
        id: created.body.tenant.id,
        conversations30d: 0,
        activeChannels: ['SIMULATOR'],
      }),
    ]);
    await patch(`/tenants/${created.body.tenant.id}`, { status: 'ARCHIVED' }).expect(200);
    const hidden = await get(`/tenants?search=${created.body.tenant.slug}`).expect(200);
    expect(hidden.body.items).toHaveLength(0);
    const all = await get(`/tenants?search=${created.body.tenant.slug}&status=ALL`).expect(200);
    expect(all.body.items).toHaveLength(1);
  });

  it('troca o slug junto com o canal do simulador', async () => {
    const created = await createViaConsole();
    const newSlug = slug();
    await patch(`/tenants/${created.body.tenant.id}`, { slug: newSlug, name: 'Nome Novo' }).expect(
      200,
    );
    const channel = await db.channelAccount.findFirstOrThrow({
      where: { tenantId: created.body.tenant.id, channelType: 'SIMULATOR' },
    });
    expect(channel.externalId).toBe(newSlug);
    const log = await db.auditLog.findFirstOrThrow({
      where: { tenantId: created.body.tenant.id, action: 'tenant.updated' },
    });
    expect(log.metadata).toMatchObject({ changes: { slug: { to: newSlug } } });
  });

  it('responde 404 para empresa inexistente', async () => {
    await get(`/tenants/${randomUUID()}`).expect(404);
    await get('/tenants/nao-e-uuid').expect(404);
  });
});

describe('suspensão', () => {
  it('bloqueia login e simulador sem apagar dados, e a reativação devolve o acesso', async () => {
    const { tenant } = await createTenant();
    const admin = await createUser({ tenantIds: [tenant.id] });
    const { cookie } = await login(app, admin.email);
    await http.get(`/api/v1/simulator/${tenant.slug}`).expect(200);

    await patch(`/tenants/${tenant.id}`, { status: 'SUSPENDED', reason: 'Inadimplência' }).expect(
      200,
    );
    const denied = await http
      .post('/api/v1/auth/login')
      .send({ email: admin.email, password: TEST_PASSWORD })
      .expect(403);
    expect(denied.body.error.code).toBe('TENANT_SUSPENDED');
    const panel = await http.get('/api/v1/settings').set('Cookie', cookie).expect(403);
    expect(panel.body.error.code).toBe('TENANT_SUSPENDED');
    await http.get(`/api/v1/simulator/${tenant.slug}`).expect(404);
    expect(await db.service.count({ where: { tenantId: tenant.id } })).toBe(3);
    const log = await db.auditLog.findFirstOrThrow({
      where: { tenantId: tenant.id, action: 'tenant.suspended' },
    });
    expect(log.metadata).toMatchObject({ reason: 'Inadimplência', to: 'SUSPENDED' });

    const overview = await get('/overview').expect(200);
    expect(platformOverviewSchema.safeParse(overview.body).success).toBe(true);
    const flagged = overview.body.attention.find(
      (a: { tenant: { id: string } }) => a.tenant.id === tenant.id,
    );
    expect(flagged.reasons.map((r: { kind: string }) => r.kind)).toContain('SUSPENDED');

    await patch(`/tenants/${tenant.id}`, { status: 'ACTIVE' }).expect(200);
    await login(app, admin.email);
    await http.get(`/api/v1/simulator/${tenant.slug}`).expect(200);
    expect(
      await db.auditLog.count({ where: { tenantId: tenant.id, action: 'tenant.reactivated' } }),
    ).toBe(1);
  });
});

describe('módulos, canais, plano e uso', () => {
  it('liga e desliga módulos', async () => {
    const { tenant } = await createTenant('OTHER');
    const before = await get(`/tenants/${tenant.id}/modules`).expect(200);
    expect(before.body.items.find((m: { key: string }) => m.key === 'scheduling')).toMatchObject({
      enabled: false,
      configured: false,
    });
    await patch(`/tenants/${tenant.id}/modules/scheduling`, { enabled: true }).expect(200);
    const off = await patch(`/tenants/${tenant.id}/modules/faq`, { enabled: false }).expect(200);
    const byKey = Object.fromEntries(
      off.body.items.map((m: { key: string; enabled: boolean }) => [m.key, m.enabled]),
    );
    expect(byKey).toEqual({ scheduling: true, faq: false });
    const panel = await db.tenantModule.findMany({ where: { tenantId: tenant.id } });
    expect(panel.find((m) => m.moduleKey === 'faq')!.enabled).toBe(false);
    await patch(`/tenants/${tenant.id}/modules/orders`, { enabled: true }).expect(404);
    expect(
      await db.auditLog.count({ where: { tenantId: tenant.id, action: 'module.updated' } }),
    ).toBe(2);
  });

  it('configura o simulador: desligar e código de acesso', async () => {
    const { tenant } = await createTenant();
    await patch(`/tenants/${tenant.id}/settings`, { simulatorAccessCode: 'demo123' }).expect(200);
    const info = await http.get(`/api/v1/simulator/${tenant.slug}`).expect(200);
    expect(info.body.requiresAccessCode).toBe(true);
    const settings = await db.tenantSettings.findUniqueOrThrow({ where: { tenantId: tenant.id } });
    expect(settings.simulatorAccessCodeHash).toMatch(/^\$argon2/);

    const off = await patch(`/tenants/${tenant.id}/settings`, {
      simulatorEnabled: false,
      simulatorAccessCode: null,
    }).expect(200);
    expect(off.body).toMatchObject({ simulatorEnabled: false, simulatorAccessCodeRequired: false });
    await http.get(`/api/v1/simulator/${tenant.slug}`).expect(404);

    const channels = await get(`/tenants/${tenant.id}/channels`).expect(200);
    expect(channels.body).toMatchObject({
      simulator: { enabled: false, accessCodeRequired: false },
      whatsappSignupAvailable: false,
    });
  });

  it('altera o plano e calcula o valor a faturar', async () => {
    const { tenant, channel } = await createTenant();
    await patch(`/tenants/${tenant.id}/plan`, {
      plan: 'PROFESSIONAL',
      includedMessages: 10,
    }).expect(200);
    const period = new Date().toISOString().slice(0, 7);
    await db.usageCounter.create({
      data: {
        tenantId: tenant.id,
        channelAccountId: channel.id,
        period,
        category: 'SERVICE',
        deliveredCount: 15,
        freeCount: 15,
      },
    });
    const usage = await get(`/tenants/${tenant.id}/usage?period=${period}`).expect(200);
    expect(usage.body).toMatchObject({
      period,
      totals: { delivered: 15 },
      overageMessages: 5,
      overageCents: 40,
      planDetails: { plan: 'PROFESSIONAL', monthlyPriceCents: 24900 },
      invoiceCents: 24940,
    });
  });
});

describe('demonstração e auditoria', () => {
  it('restaura os dados de demonstração', async () => {
    const { tenant } = await createTenant();
    const res = await post(`/tenants/${tenant.id}/demo-reset`).expect(200);
    expect(res.body.counts.conversations).toBeGreaterThan(0);
    expect(await db.conversation.count({ where: { tenantId: tenant.id } })).toBe(
      res.body.counts.conversations,
    );
    const detail = await get(`/tenants/${tenant.id}`).expect(200);
    expect(detail.body.metrics.conversations).toBeGreaterThan(0);
    expect(await db.auditLog.count({ where: { tenantId: tenant.id, action: 'demo.reset' } })).toBe(
      1,
    );
  });

  it('filtra a auditoria por empresa, ação e autor, com paginação', async () => {
    const { tenant } = await createTenant();
    for (const enabled of [false, true, false]) {
      await patch(`/tenants/${tenant.id}/modules/faq`, { enabled }).expect(200);
    }
    const first = await get(`/audit?tenantId=${tenant.id}&action=module.&limit=2`).expect(200);
    expect(first.body.items).toHaveLength(2);
    expect(first.body.items[0]).toMatchObject({
      action: 'module.updated',
      actor: { id: operator.id },
      tenant: { id: tenant.id },
      viaSupportSession: false,
    });
    const second = await get(
      `/audit?tenantId=${tenant.id}&action=module.&limit=2&cursor=${first.body.nextCursor}`,
    ).expect(200);
    expect(second.body.items).toHaveLength(1);
    expect(second.body.nextCursor).toBeNull();
    const byActor = await get(`/audit?tenantId=${tenant.id}&actor=operador teste`).expect(200);
    expect(byActor.body.items).toHaveLength(3);
  });
});

describe('sessão de suporte', () => {
  it('abre o painel da empresa por 60 minutos, marca a auditoria e volta ao console', async () => {
    const { tenant } = await createTenant();
    await post(`/tenants/${tenant.id}/support-session`, { reason: '' }).expect(400);
    const res = await post(`/tenants/${tenant.id}/support-session`, {
      reason: 'Cliente pediu ajuda com horários',
    }).expect(200);
    const support = sessionFrom(res);
    expect(support.setCookie).toMatch(/Max-Age=3600/);

    const me = await http.get('/api/v1/auth/me').set('Cookie', support.cookie).expect(200);
    expect(me.body).toMatchObject({
      activeTenant: { tenantId: tenant.id, role: 'ADMIN' },
      supportSession: { tenantId: tenant.id, reason: 'Cliente pediu ajuda com horários' },
    });
    await http
      .patch('/api/v1/settings')
      .set('Cookie', support.cookie)
      .send({ name: 'Nome via suporte' })
      .expect(200);
    const logs = await db.auditLog.findMany({
      where: {
        tenantId: tenant.id,
        action: { in: ['support.session_started', 'settings.updated'] },
      },
    });
    expect(logs).toHaveLength(2);
    expect(logs.every((l) => l.viaSupportSession && l.actorUserId === operator.id)).toBe(true);

    const end = await http
      .post('/api/v1/auth/support-session/end')
      .set('Cookie', support.cookie)
      .expect(200);
    expect(end.body).toMatchObject({ activeTenant: null, supportSession: null });
    const back = sessionFrom(end);
    await http.get('/api/v1/platform/overview').set('Cookie', back.cookie).expect(200);
    await http.post('/api/v1/auth/support-session/end').set('Cookie', back.cookie).expect(403);
  });
});
