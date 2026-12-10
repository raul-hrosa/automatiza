import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookingPort } from '../src/automation/ports.js';
import { loadTenant } from '../src/automation/tenant-loader.js';
import { AutomationRunner } from '../src/automation/runner.service.js';
import { TenantContext } from '../src/common/context/tenant-context.service.js';
import { TENANT_PRISMA } from '../src/database/database.module.js';
import { InboundMessageService } from '../src/messaging/inbound.service.js';
import type { TenantScopedClient } from '@rhrosa/database';
import {
  createApp,
  createTenant,
  db,
  dropTenants,
  lastBot,
  optionFrom,
  transcript,
} from './support.js';

let app: INestApplication;
let inbound: InboundMessageService;

beforeAll(async () => {
  app = await createApp();
  inbound = app.get(InboundMessageService);
});

afterAll(async () => {
  await dropTenants();
  await app?.close();
});

const text = (t: string) => ({ kind: 'text' as const, text: t });

async function send(
  channelAccountId: string,
  from: string,
  input: Parameters<InboundMessageService['receive']>[0]['input'],
  externalId?: string,
) {
  const r = await inbound.receive({ channelAccountId, from, input, externalId });
  await r.processed;
  return r;
}

describe('runner com banco', () => {
  it('agendamento completo pelo canal grava agendamento, resultado, eventos e contato', async () => {
    const { tenant, channel } = await createTenant();
    const phone = '+5511900000001';
    const first = await send(channel.id, phone, text('oi'));
    const c = first.conversationId;

    expect((await lastBot(c)).text).toBe('Olá! Seja bem-vindo à Clínica Teste. Como posso ajudar?');
    await send(channel.id, phone, await optionFrom(c, 'Agendar consulta'));
    await send(channel.id, phone, await optionFrom(c, 'Dermatologia'));
    await send(channel.id, phone, await optionFrom(c)); // primeiro dia
    await send(channel.id, phone, await optionFrom(c)); // primeiro horário
    expect((await lastBot(c)).text).toBe('Qual o nome do paciente?');
    await send(channel.id, phone, text('Maria Souza'));
    expect((await lastBot(c)).text).toMatch(/^Confirma o agendamento\?/);
    await send(channel.id, phone, await optionFrom(c, 'Confirmar'));
    expect((await lastBot(c)).text).toMatch(/^Agendamento confirmado! ✅/);

    const appointment = await db.appointment.findFirstOrThrow({ where: { tenantId: tenant.id } });
    expect(appointment).toMatchObject({ source: 'BOT', conversationId: c, status: 'CONFIRMED' });
    expect(appointment.endsAt.getTime() - appointment.scheduledAt.getTime()).toBe(40 * 60_000);

    const contact = await db.contact.findFirstOrThrow({ where: { tenantId: tenant.id } });
    expect(contact.name).toBe('Maria Souza');

    const outcome = await db.conversationOutcome.findFirstOrThrow({ where: { conversationId: c } });
    expect(outcome).toMatchObject({ type: 'appointment.created', refId: appointment.id });

    const steps = await db.automationEvent.findMany({
      where: { conversationId: c },
      orderBy: { createdAt: 'asc' },
      select: { toStep: true },
    });
    expect(steps.map((s) => s.toStep)).toEqual([
      'MAIN_MENU',
      'scheduling.SERVICE_SELECTION',
      'scheduling.DATE_SELECTION',
      'scheduling.TIME_SELECTION',
      'scheduling.CUSTOMER_NAME',
      'scheduling.CONFIRMATION',
      'scheduling.COMPLETED',
    ]);

    const all = await transcript(c);
    expect(all.filter((m) => m.from === 'BOT')).toHaveLength(7);
    expect(all.every((m) => m.status !== 'PENDING')).toBe(true);
  });

  it('ignora mensagem repetida com o mesmo external_id', async () => {
    const { channel } = await createTenant();
    const a = await send(channel.id, '+5511900000002', text('oi'), 'wamid.1');
    const b = await send(channel.id, '+5511900000002', text('oi'), 'wamid.1');
    expect(b.duplicate).toBe(true);
    const all = await transcript(a.conversationId);
    expect(all.filter((m) => m.from === 'CONTACT')).toHaveLength(1);
    expect(all.filter((m) => m.from === 'BOT')).toHaveLength(1);
  });

  it('transferência para humano silencia o bot; devolver envia o menu', async () => {
    const { tenant, channel } = await createTenant();
    const phone = '+5511900000003';
    const { conversationId: c } = await send(channel.id, phone, text('atendente'));
    const conv = await db.conversation.findUniqueOrThrow({ where: { id: c } });
    expect(conv.mode).toBe('HUMAN');
    const before = (await transcript(c)).length;
    await send(channel.id, phone, text('alô?'));
    expect((await transcript(c)).length).toBe(before + 1);

    const runner = app.get(AutomationRunner);
    await app.get(TenantContext).run(tenant.id, () => runner.handback(c));
    const all = await transcript(c);
    expect(all.at(-2)).toMatchObject({ from: 'SYSTEM', text: 'Conversa devolvida ao bot.' });
    expect(all.at(-1)!.text).toMatch(/^Voltei! Como posso ajudar\?/);
    expect((await db.conversation.findUniqueOrThrow({ where: { id: c } })).mode).toBe('BOT');
  });

  it('dúvida pelo atalho do menu usa a resposta automática de horário', async () => {
    const { channel } = await createTenant();
    const { conversationId: c } = await send(
      channel.id,
      '+5511900000004',
      text('que horas vocês abrem?'),
    );
    expect((await lastBot(c)).text).toMatch(/^Seg a sex: 08:00–12:00 e 13:00–18:00/);
    const outcome = await db.conversationOutcome.findFirstOrThrow({ where: { conversationId: c } });
    expect(outcome.type).toBe('faq.answered');
  });

  it('execução expirada recomeça com aviso', async () => {
    const { channel } = await createTenant();
    const phone = '+5511900000005';
    const { conversationId: c } = await send(channel.id, phone, text('agendar'));
    await db.automationExecution.updateMany({
      where: { conversationId: c },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await send(channel.id, phone, text('oi'));
    expect((await lastBot(c)).text).toMatch(/^Faz um tempo que não conversamos/);
    const statuses = await db.automationExecution.findMany({
      where: { conversationId: c },
      orderBy: { startedAt: 'asc' },
      select: { status: true },
    });
    expect(statuses.map((s) => s.status)).toEqual(['EXPIRED', 'ACTIVE']);
  });

  it('mídia em modo bot recebe o aviso configurável', async () => {
    const { channel } = await createTenant();
    const { conversationId: c } = await send(channel.id, '+5511900000006', {
      kind: 'media',
      mediaType: 'audio',
      mediaId: 'm1',
    });
    expect((await lastBot(c)).text).toMatch(/^Ainda não consigo ouvir áudios/);
  });

  it('"sair" encerra; nova mensagem abre outra conversa', async () => {
    const { channel } = await createTenant();
    const phone = '+5511900000007';
    const a = await send(channel.id, phone, text('sair'));
    expect(
      (await db.conversation.findUniqueOrThrow({ where: { id: a.conversationId } })).status,
    ).toBe('CLOSED');
    const b = await send(channel.id, phone, text('oi'));
    expect(b.conversationId).not.toBe(a.conversationId);
  });

  it('duas reservas simultâneas do mesmo horário: só uma passa (constraint + savepoint)', async () => {
    const { tenant, channel } = await createTenant();
    const ctx = app.get(TenantContext);
    const prisma = app.get<TenantScopedClient>(TENANT_PRISMA);
    const service = await db.service.findFirstOrThrow({
      where: { tenantId: tenant.id, name: 'Clínica geral' },
    });
    const contacts = await Promise.all(
      ['+5511900000008', '+5511900000009'].map((phone) =>
        db.contact.create({ data: { tenantId: tenant.id, phone } }),
      ),
    );
    const conversations = await Promise.all(
      contacts.map((ct) =>
        db.conversation.create({
          data: { tenantId: tenant.id, contactId: ct.id, channelAccountId: channel.id },
        }),
      ),
    );

    // Próximo dia útil às 09:00 local, dentro do horizonte.
    const now = new Date();
    const loaded = await ctx.run(tenant.id, () =>
      prisma.$transaction((tx) => loadTenant(tx, tenant.id)),
    );
    const { availableDays, slotsForDay } = await import('@rhrosa/engine');
    const day = availableDays(loaded.rules, 30, now, [])[1]!;
    const startsAt = slotsForDay(loaded.rules, day, 30, now, [])[0]!;
    const endsAt = new Date(startsAt.getTime() + 30 * 60_000);

    const results = await ctx.run(tenant.id, () =>
      Promise.all(
        conversations.map((conv, i) =>
          prisma.$transaction(async (tx) => {
            const port = bookingPort(tx, loaded.rules, {
              tenantId: tenant.id,
              contactId: contacts[i]!.id,
              conversationId: conv.id,
              now,
            });
            const r = await port.book({
              serviceId: service.id,
              startsAt,
              endsAt,
              customerName: 'X',
            });
            // Segura a transação um pouco para as duas se cruzarem.
            await new Promise((res) => setTimeout(res, 100));
            return r;
          }),
        ),
      ),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ reason: 'SLOT_TAKEN' });
    expect(await db.appointment.count({ where: { tenantId: tenant.id } })).toBe(1);
  });

  it('recusa horário forjado fora da grade', async () => {
    const { tenant } = await createTenant();
    const ctx = app.get(TenantContext);
    const prisma = app.get<TenantScopedClient>(TENANT_PRISMA);
    const result = await ctx.run(tenant.id, () =>
      prisma.$transaction(async (tx) => {
        const loaded = await loadTenant(tx, tenant.id);
        const port = bookingPort(tx, loaded.rules, {
          tenantId: tenant.id,
          contactId: '00000000-0000-0000-0000-000000000000',
          conversationId: '00000000-0000-0000-0000-000000000000',
          now: new Date(),
        });
        const startsAt = new Date(Date.now() + 3 * 24 * 3600_000);
        startsAt.setUTCHours(6, 7, 0, 0); // 03:07 local
        return port.book({
          serviceId: '00000000-0000-0000-0000-000000000000',
          startsAt,
          endsAt: new Date(startsAt.getTime() + 1800_000),
          customerName: 'X',
        });
      }),
    );
    expect(result).toEqual({ ok: false, reason: 'SLOT_INVALID' });
  });
});
