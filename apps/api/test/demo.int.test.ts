import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, createUser, db, dropTenants, login } from './support.js';
import { provisionTenant } from '@rhrosa/database';

let app: INestApplication;
const created: string[] = [];

beforeAll(async () => {
  app = await createApp();
});

afterAll(async () => {
  // A empresa de slug fixo é removida aqui; as demais pelo support.
  if (created.length) {
    // A auditoria sobrevive com tenant_id nulo (migration audit_tenant_set_null).
    await db.$executeRawUnsafe(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, created);
  }
  await dropTenants();
  await app?.close();
});

describe('POST /demo/reset', () => {
  it('restaura o histórico de uma empresa de demonstração', async () => {
    await db.tenant.deleteMany({
      where: { slug: 'demo-reset-teste', conversations: { none: {} } },
    });
    const tenant = await db.$transaction((tx) =>
      provisionTenant(tx, { name: 'Demo', slug: 'demo-reset-teste', businessType: 'CLINIC' }),
    );
    created.push(tenant.id);
    const admin = await createUser({ tenantIds: [tenant.id] });
    const session = await login(app, admin.email);
    const res = await request(app.getHttpServer())
      .post('/api/v1/demo/reset')
      .set('Cookie', session.cookie)
      .expect(200);
    expect(res.body).toMatchObject({ conversations: 25 });
    expect(await db.conversation.count({ where: { tenantId: tenant.id } })).toBe(25);
    const audit = await db.auditLog.findFirst({
      where: { tenantId: tenant.id, action: 'demo.reset' },
    });
    expect(audit).not.toBeNull();
  });

  it('responde 404 para empresa fora da lista de demonstração', async () => {
    const { createTenant } = await import('./support.js');
    const { tenant } = await createTenant();
    const admin = await createUser({ tenantIds: [tenant.id] });
    const session = await login(app, admin.email);
    await request(app.getHttpServer())
      .post('/api/v1/demo/reset')
      .set('Cookie', session.cookie)
      .expect(404);
  });
});
