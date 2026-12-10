import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createPrismaClient } from '../src/client.js';
import { resetDemoData } from '../src/demo.js';
import { provisionTenant } from '../src/provision.js';

const prisma = createPrismaClient(process.env['TEST_DATABASE_URL']);

beforeEach(async () => {
  await prisma.$executeRawUnsafe('TRUNCATE tenants, users CASCADE');
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function clinic() {
  return prisma.$transaction((tx) =>
    provisionTenant(tx, { name: 'Clínica Demo', slug: 'demo', businessType: 'CLINIC' }),
  );
}

describe('resetDemoData', () => {
  it('gera histórico coerente e relativo à data atual', async () => {
    const tenant = await clinic();
    const now = new Date();
    const r = await prisma.$transaction((tx) => resetDemoData(tx, tenant.id, { now }), {
      timeout: 60_000,
    });
    expect(r.conversations).toBe(25);
    expect(r.contacts).toBe(15);

    const future = await prisma.appointment.count({
      where: { tenantId: tenant.id, scheduledAt: { gt: now }, status: 'CONFIRMED' },
    });
    const past = await prisma.appointment.count({
      where: { tenantId: tenant.id, endsAt: { lt: now }, status: { in: ['COMPLETED', 'NO_SHOW'] } },
    });
    expect(future).toBeGreaterThan(3);
    expect(past).toBeGreaterThan(3);
    // Nada "confirmado" no passado.
    expect(
      await prisma.appointment.count({
        where: { tenantId: tenant.id, endsAt: { lt: now }, status: 'CONFIRMED' },
      }),
    ).toBe(0);
    expect(
      await prisma.conversation.count({
        where: { tenantId: tenant.id, status: 'OPEN', mode: 'HUMAN' },
      }),
    ).toBeGreaterThan(0);
    // Todo agendamento pelo bot tem resultado registrado.
    const bot = await prisma.appointment.count({ where: { tenantId: tenant.id, source: 'BOT' } });
    const outcomes = await prisma.conversationOutcome.count({
      where: { tenantId: tenant.id, type: 'appointment.created' },
    });
    expect(outcomes).toBe(bot);
  });

  it('é repetível: o segundo reset substitui o primeiro', async () => {
    const tenant = await clinic();
    await prisma.$transaction((tx) => resetDemoData(tx, tenant.id), { timeout: 60_000 });
    await prisma.$transaction((tx) => resetDemoData(tx, tenant.id), { timeout: 60_000 });
    expect(await prisma.conversation.count({ where: { tenantId: tenant.id } })).toBe(25);
  });
});
