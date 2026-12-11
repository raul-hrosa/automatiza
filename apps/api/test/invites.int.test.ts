import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createApp,
  createTenant,
  createUser,
  db,
  dropTenants,
  login,
  TEST_PASSWORD,
  trackEmail,
} from './support.js';

let app: INestApplication;
let http: ReturnType<typeof request>;
let operatorCookie: string;
let tenant: { id: string; name: string };

const email = () => `i-${randomUUID().slice(0, 8)}@teste.local`;

async function invite(address: string) {
  const res = await http
    .post(`/api/v1/platform/tenants/${tenant.id}/invites`)
    .set('Cookie', operatorCookie)
    .send({ email: address })
    .expect(201);
  return res.body as { id: string; token: string; url: string; email: string };
}

beforeAll(async () => {
  app = await createApp();
  http = request(app.getHttpServer());
  const operator = await createUser({ platformRole: 'ADMIN' });
  operatorCookie = (await login(app, operator.email)).cookie;
  tenant = (await createTenant()).tenant;
});

afterAll(async () => {
  await dropTenants();
  await app?.close();
});

describe('convite', () => {
  it('gera, consulta, aceita, entra e recusa o reuso', async () => {
    const address = email();
    trackEmail(address);
    const link = await invite(address);

    const info = await http.get(`/api/v1/auth/invites/${link.token}`).expect(200);
    expect(info.body).toMatchObject({
      purpose: 'INVITE',
      email: address,
      role: 'ADMIN',
      tenant: { name: tenant.name },
      accountExists: false,
    });

    await http
      .post(`/api/v1/auth/invites/${link.token}/accept`)
      .send({ password: 'senha-nova-123' })
      .expect(400);
    await http
      .post(`/api/v1/auth/invites/${link.token}/accept`)
      .send({ name: 'Nova Admin', password: 'senha-nova-123' })
      .expect(200);

    const session = await login(app, address, 'senha-nova-123');
    expect(session.body).toMatchObject({ activeTenant: { tenantId: tenant.id, role: 'ADMIN' } });

    const reuse = await http
      .post(`/api/v1/auth/invites/${link.token}/accept`)
      .send({ name: 'Outra', password: 'outra-senha-123' })
      .expect(410);
    expect(reuse.body.error.code).toBe('INVITE_USED');
    await http.get(`/api/v1/auth/invites/${link.token}`).expect(410);

    const user = await db.user.findUniqueOrThrow({ where: { email: address } });
    const accepted = await db.auditLog.findFirstOrThrow({
      where: { action: 'invite.accepted', actorUserId: user.id },
    });
    expect(accepted.tenantId).toBe(tenant.id);
    expect(
      await db.auditLog.count({ where: { tenantId: tenant.id, action: 'user.invited' } }),
    ).toBeGreaterThan(0);

    const members = await http
      .get(`/api/v1/platform/tenants/${tenant.id}/members`)
      .set('Cookie', operatorCookie)
      .expect(200);
    expect(members.body.members).toEqual([
      expect.objectContaining({ email: address, active: true }),
    ]);
    expect(members.body.invites[0]).toMatchObject({ id: link.id, status: 'USED' });

    // Já tem acesso: novo convite é recusado.
    await http
      .post(`/api/v1/platform/tenants/${tenant.id}/invites`)
      .set('Cookie', operatorCookie)
      .send({ email: address })
      .expect(409);
  });

  it('recusa link vencido, inválido e revogado', async () => {
    const address = email();
    trackEmail(address);
    const link = await invite(address);
    await db.invite.update({
      where: { id: link.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const expired = await http.get(`/api/v1/auth/invites/${link.token}`).expect(410);
    expect(expired.body.error.code).toBe('INVITE_EXPIRED');
    await http
      .post(`/api/v1/auth/invites/${link.token}/accept`)
      .send({ name: 'Fulano', password: 'senha-nova-123' })
      .expect(410);

    await http.get(`/api/v1/auth/invites/${'x'.repeat(43)}`).expect(404);

    const again = await invite(address);
    await http
      .delete(`/api/v1/platform/tenants/${tenant.id}/invites/${again.id}`)
      .set('Cookie', operatorCookie)
      .expect(200);
    await http.get(`/api/v1/auth/invites/${again.token}`).expect(410);
    expect(await db.user.findUnique({ where: { email: address } })).toBeNull();
  });

  it('quem já tem conta confirma com a senha atual', async () => {
    const other = (await createTenant('SALON')).tenant;
    const existing = await createUser({ tenantIds: [other.id] });
    const link = await invite(existing.email);
    const info = await http.get(`/api/v1/auth/invites/${link.token}`).expect(200);
    expect(info.body).toMatchObject({ accountExists: true, name: existing.name });
    await http
      .post(`/api/v1/auth/invites/${link.token}/accept`)
      .send({ password: 'senha-errada-1' })
      .expect(401);
    await http
      .post(`/api/v1/auth/invites/${link.token}/accept`)
      .send({ password: TEST_PASSWORD })
      .expect(200);
    const memberships = await db.tenantMembership.findMany({ where: { userId: existing.id } });
    expect(memberships.map((m) => m.tenantId).sort()).toEqual([other.id, tenant.id].sort());
  });

  it('redefine a senha pelo link de 1 hora e remove o vínculo', async () => {
    const user = await createUser({ tenantIds: [tenant.id] });
    const res = await http
      .post(`/api/v1/platform/tenants/${tenant.id}/members/${user.id}/password-reset`)
      .set('Cookie', operatorCookie)
      .expect(201);
    expect(res.body.purpose).toBe('PASSWORD_RESET');
    expect(new Date(res.body.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(3_600_000);
    await http
      .post(`/api/v1/auth/invites/${res.body.token}/accept`)
      .send({ password: 'trocada-123456' })
      .expect(200);
    const { cookie } = await login(app, user.email, 'trocada-123456');

    await http
      .delete(`/api/v1/platform/tenants/${tenant.id}/members/${user.id}`)
      .set('Cookie', operatorCookie)
      .expect(200);
    await http.get('/api/v1/settings').set('Cookie', cookie).expect(403);
    expect(
      await db.auditLog.count({ where: { tenantId: tenant.id, action: 'membership.removed' } }),
    ).toBe(1);
  });
});
