import { Controller, Get, type INestApplication } from '@nestjs/common';
import { SignJWT } from 'jose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PlatformOnly } from '../src/auth/auth.decorators.js';
import {
  createApp,
  createTenant,
  createUser,
  db,
  dropTenants,
  login,
  sessionFrom,
  TEST_PASSWORD,
} from './support.js';

/** Sonda para o guard de plataforma (as rotas /platform/* ainda não existem). */
@Controller('platform-probe')
class PlatformProbeController {
  @Get()
  @PlatformOnly()
  probe() {
    return { ok: true };
  }
}

let app: INestApplication;
let http: ReturnType<typeof request>;
let tenantA: { id: string; name: string };
let tenantB: { id: string; name: string };

beforeAll(async () => {
  app = await createApp([PlatformProbeController]);
  http = request(app.getHttpServer());
  tenantA = (await createTenant()).tenant;
  tenantB = (await createTenant('SALON')).tenant;
});

afterAll(async () => {
  await dropTenants();
  await app?.close();
});

describe('login', () => {
  it('com um vínculo já entra na empresa e grava o cookie httpOnly', async () => {
    const user = await createUser({ tenantIds: [tenantA.id] });
    const res = await http
      .post('/api/v1/auth/login')
      .send({ email: user.email.toUpperCase(), password: TEST_PASSWORD })
      .expect(200);

    const { setCookie } = sessionFrom(res);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);
    expect(setCookie).toMatch(/Max-Age=43200/);
    expect(setCookie).not.toMatch(/Secure/i);
    expect(res.body).toMatchObject({
      user: { id: user.id, email: user.email, platformRole: null },
      activeTenant: { tenantId: tenantA.id, role: 'ADMIN', tenantStatus: 'ACTIVE' },
      memberships: [{ tenantId: tenantA.id }],
    });
    expect(res.body).not.toHaveProperty('token');

    const audit = await db.auditLog.findFirst({
      where: { actorUserId: user.id, action: 'auth.login' },
    });
    expect(audit).toMatchObject({ tenantId: tenantA.id });
    expect(
      (await db.user.findUniqueOrThrow({ where: { id: user.id } })).lastLoginAt,
    ).not.toBeNull();
  });

  it('senha errada e e-mail inexistente recebem a mesma mensagem genérica', async () => {
    const user = await createUser({ tenantIds: [tenantA.id] });
    const wrong = await http
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: 'errada' })
      .expect(401);
    const unknown = await http
      .post('/api/v1/auth/login')
      .send({ email: 'ninguem@teste.local', password: 'errada' })
      .expect(401);
    expect(wrong.body).toEqual(unknown.body);
    expect(wrong.body.error).toMatchObject({
      code: 'UNAUTHORIZED',
      message: 'E-mail ou senha inválidos',
    });
  });

  it('corpo inválido responde 400', async () => {
    await http.post('/api/v1/auth/login').send({ email: 'x' }).expect(400);
  });

  it('usuário sem vínculo e sem papel de plataforma é recusado', async () => {
    const user = await createUser();
    const res = await http
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: TEST_PASSWORD })
      .expect(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('empresa suspensa recusa o login com TENANT_SUSPENDED', async () => {
    const { tenant } = await createTenant();
    await db.tenant.update({ where: { id: tenant.id }, data: { status: 'SUSPENDED' } });
    const user = await createUser({ tenantIds: [tenant.id] });
    const res = await http
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: TEST_PASSWORD })
      .expect(403);
    expect(res.body.error.code).toBe('TENANT_SUSPENDED');
  });
});

describe('sessão', () => {
  it('aceita o cookie e o Authorization: Bearer', async () => {
    const user = await createUser({ tenantIds: [tenantA.id] });
    const { cookie, token } = await login(app, user.email);

    const byCookie = await http.get('/api/v1/auth/me').set('Cookie', cookie).expect(200);
    expect(byCookie.body.activeTenant.tenantId).toBe(tenantA.id);
    await http.get('/api/v1/conversations').set('Authorization', `Bearer ${token}`).expect(200);
  });

  it('sem token: rotas do painel 401; health e docs continuam públicos', async () => {
    const res = await http.get('/api/v1/conversations').expect(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
    await http.get('/api/v1/auth/me').expect(401);
    await http.get('/api/v1/health').expect(200);
    await http.get('/api/docs-json').expect(200);
  });

  it('recusa token adulterado ou de outra audiência (ex.: simulador)', async () => {
    const user = await createUser({ tenantIds: [tenantA.id] });
    const { token } = await login(app, user.email);
    await http
      .get('/api/v1/conversations')
      .set('Authorization', `Bearer ${token.slice(0, -2)}xx`)
      .expect(401);

    const simulator = await new SignJWT({ tenantId: tenantA.id })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setAudience('simulator')
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode(process.env['SIMULATOR_JWT_SECRET']));
    await http.get('/api/v1/conversations').set('Authorization', `Bearer ${simulator}`).expect(401);
  });

  it('logout remove o cookie', async () => {
    const res = await http.post('/api/v1/auth/logout').expect(200);
    const setCookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []).join(';');
    expect(setCookie).toMatch(/rhrosa_session=;/);
    expect(setCookie).toMatch(/Expires=Thu, 01 Jan 1970/);
  });

  it('suspender a empresa ou remover o vínculo tem efeito imediato', async () => {
    const { tenant } = await createTenant();
    const user = await createUser({ tenantIds: [tenant.id] });
    const { cookie } = await login(app, user.email);
    await http.get('/api/v1/conversations').set('Cookie', cookie).expect(200);

    await db.tenant.update({ where: { id: tenant.id }, data: { status: 'SUSPENDED' } });
    const suspended = await http.get('/api/v1/conversations').set('Cookie', cookie).expect(403);
    expect(suspended.body.error.code).toBe('TENANT_SUSPENDED');

    await db.tenant.update({ where: { id: tenant.id }, data: { status: 'ACTIVE' } });
    await db.tenantMembership.delete({
      where: { userId_tenantId: { userId: user.id, tenantId: tenant.id } },
    });
    const removed = await http.get('/api/v1/conversations').set('Cookie', cookie).expect(403);
    expect(removed.body.error.code).toBe('FORBIDDEN');
    // /auth/me continua respondendo, agora sem empresa ativa.
    const me = await http.get('/api/v1/auth/me').set('Cookie', cookie).expect(200);
    expect(me.body).toMatchObject({ activeTenant: null, memberships: [] });
  });
});

describe('várias empresas', () => {
  it('login sem empresa ativa, escolha com switch-tenant e auditoria', async () => {
    const user = await createUser({ tenantIds: [tenantA.id, tenantB.id] });
    const first = await login(app, user.email);
    expect(first.body.activeTenant).toBeNull();
    expect(first.body.memberships).toHaveLength(2);

    const blocked = await http.get('/api/v1/services').set('Cookie', first.cookie).expect(403);
    expect(blocked.body.error.code).toBe('TENANT_REQUIRED');

    const switched = await http
      .post('/api/v1/auth/switch-tenant')
      .set('Cookie', first.cookie)
      .send({ tenantId: tenantB.id })
      .expect(200);
    expect(switched.body.activeTenant.tenantId).toBe(tenantB.id);
    const { cookie } = sessionFrom(switched);

    const services = await http.get('/api/v1/services').set('Cookie', cookie).expect(200);
    const tenantBServices = await db.service.count({ where: { tenantId: tenantB.id } });
    expect(services.body.items).toHaveLength(tenantBServices);
    expect(services.body.items.map((s: { name: string }) => s.name)).toContain('Corte');

    const audit = await db.auditLog.findFirst({
      where: { actorUserId: user.id, action: 'auth.tenant_switched' },
    });
    expect(audit).toMatchObject({ tenantId: tenantB.id });
  });

  it('não troca para empresa sem vínculo nem para empresa suspensa', async () => {
    const { tenant: suspended } = await createTenant();
    await db.tenant.update({ where: { id: suspended.id }, data: { status: 'SUSPENDED' } });
    const user = await createUser({ tenantIds: [tenantA.id, suspended.id] });
    const { cookie } = await login(app, user.email);

    const noLink = await http
      .post('/api/v1/auth/switch-tenant')
      .set('Cookie', cookie)
      .send({ tenantId: tenantB.id })
      .expect(403);
    expect(noLink.body.error.code).toBe('FORBIDDEN');

    const blocked = await http
      .post('/api/v1/auth/switch-tenant')
      .set('Cookie', cookie)
      .send({ tenantId: suspended.id })
      .expect(403);
    expect(blocked.body.error.code).toBe('TENANT_SUSPENDED');
  });
});

describe('plataforma', () => {
  it('operador sem vínculo entra sem empresa; rotas @PlatformOnly exigem platform_role', async () => {
    const operator = await createUser({ platformRole: 'ADMIN' });
    const op = await login(app, operator.email);
    expect(op.body).toMatchObject({ activeTenant: null, user: { platformRole: 'ADMIN' } });
    await http.get('/api/v1/platform-probe').set('Cookie', op.cookie).expect(200);
    const noTenant = await http.get('/api/v1/conversations').set('Cookie', op.cookie).expect(403);
    expect(noTenant.body.error.code).toBe('TENANT_REQUIRED');

    const admin = await createUser({ tenantIds: [tenantA.id] });
    const { cookie } = await login(app, admin.email);
    const denied = await http.get('/api/v1/platform-probe').set('Cookie', cookie).expect(403);
    expect(denied.body.error.code).toBe('FORBIDDEN');
  });
});
