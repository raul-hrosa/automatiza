import type { INestApplication } from '@nestjs/common';
import { hash } from '@node-rs/argon2';
import type { SimulatorMessage, SimulatorMessages } from '@rhrosa/contracts';
import { SignJWT } from 'jose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SIMULATOR_LIMITS, SimulatorRateLimiter } from '../src/simulator/rate-limiter.js';
import { SimulatorService } from '../src/simulator/simulator.service.js';
import { createApp, createTenant, db, dropTenants } from './support.js';

let app: INestApplication;
let limiter: SimulatorRateLimiter;
let service: SimulatorService;

const BASE = '/api/v1/simulator';
const relaxed = { limit: 10_000, windowMs: 60_000 };

beforeAll(async () => {
  app = await createApp();
  limiter = app.get(SimulatorRateLimiter);
  service = app.get(SimulatorService);
});

beforeEach(() => {
  // Todos os testes saem do mesmo IP: limites folgados, exceto no teste de rate limit.
  limiter.reset();
  limiter.limits = {
    messagesPerIp: relaxed,
    sessionsPerIp: relaxed,
    messagesPerTenant: relaxed,
  };
  service.cursorLookbackMs = 0;
});

afterAll(async () => {
  // Dá tempo ao bot de terminar as respostas em andamento antes de apagar as empresas.
  await new Promise((r) => setTimeout(r, 500));
  await dropTenants();
  await app?.close();
});

const http = () => request(app.getHttpServer());

async function startSession(slug: string, body: Record<string, unknown> = { name: 'Ana' }) {
  const res = await http().post(`${BASE}/${slug}/sessions`).send(body).expect(201);
  return res.body as {
    sessionToken: string;
    conversationId: string | null;
    contact: { name: string; phone: string };
  };
}

function send(token: string, input: object) {
  return http()
    .post(`${BASE}/session/messages`)
    .set('Authorization', `Bearer ${token}`)
    .send(input);
}

async function fetchMessages(token: string, after?: string): Promise<SimulatorMessages> {
  const res = await http()
    .get(`${BASE}/session/messages`)
    .query(after ? { after } : {})
    .set('Authorization', `Bearer ${token}`)
    .expect(200);
  return res.body as SimulatorMessages;
}

/** Polling curto, como o navegador faz, até `done` aceitar as mensagens recebidas. */
async function pollUntil(
  token: string,
  done: (messages: SimulatorMessage[]) => boolean,
  after?: string,
  timeoutMs = 8_000,
): Promise<SimulatorMessages> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const res = await fetchMessages(token, after);
    if (done(res.messages)) return res;
    if (Date.now() > deadline) throw new Error(`Polling sem resposta: ${JSON.stringify(res)}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

const hasBotReply = (messages: SimulatorMessage[]) =>
  messages.some((m) => m.direction === 'OUTBOUND' && m.senderType === 'BOT');

describe('simulador: dados públicos', () => {
  it('mostra nome, ramo e se exige código', async () => {
    const { tenant } = await createTenant();
    const res = await http().get(`${BASE}/${tenant.slug}`).expect(200);
    expect(res.body).toEqual({
      name: 'Clínica Teste',
      businessType: 'CLINIC',
      requiresAccessCode: false,
    });
  });

  it('responde o mesmo 404 para slug inexistente, empresa suspensa e simulador desligado', async () => {
    const suspended = await createTenant();
    await db.tenant.update({ where: { id: suspended.tenant.id }, data: { status: 'SUSPENDED' } });
    const disabled = await createTenant();
    await db.tenantSettings.update({
      where: { tenantId: disabled.tenant.id },
      data: { simulatorEnabled: false },
    });

    const bodies = [];
    for (const slug of ['nao-existe-xyz', suspended.tenant.slug, disabled.tenant.slug]) {
      const info = await http().get(`${BASE}/${slug}`).expect(404);
      const session = await http()
        .post(`${BASE}/${slug}/sessions`)
        .send({ name: 'Ana' })
        .expect(404);
      bodies.push(info.body, session.body);
    }
    for (const body of bodies) {
      expect(body).toEqual({ error: { code: 'NOT_FOUND', message: 'Simulador não encontrado' } });
    }
  });
});

describe('simulador: sessão', () => {
  it('gera telefone fictício e grava o contato com o nome informado', async () => {
    const { tenant } = await createTenant();
    const session = await startSession(tenant.slug, { name: '  Ana Lima ', phone: '' });
    expect(session.contact).toEqual({
      name: 'Ana Lima',
      phone: expect.stringMatching(/^\+55119\d{8}$/),
    });
    expect(session.conversationId).toBeNull();
    const contact = await db.contact.findFirstOrThrow({ where: { tenantId: tenant.id } });
    expect(contact).toMatchObject({ name: 'Ana Lima', phone: session.contact.phone });
  });

  it('normaliza o telefone informado e atualiza o nome de um contato existente', async () => {
    const { tenant } = await createTenant();
    await startSession(tenant.slug, { name: 'Ana', phone: '(11) 98888-7777' });
    const again = await startSession(tenant.slug, {
      name: 'Ana Souza',
      phone: '+55 11 98888-7777',
    });
    expect(again.contact).toEqual({ name: 'Ana Souza', phone: '+5511988887777' });
    const contacts = await db.contact.findMany({ where: { tenantId: tenant.id } });
    expect(contacts).toHaveLength(1);
    expect(contacts[0]!.name).toBe('Ana Souza');
  });

  it('recusa telefone inválido e nome vazio', async () => {
    const { tenant } = await createTenant();
    const bad = await http()
      .post(`${BASE}/${tenant.slug}/sessions`)
      .send({ name: 'Ana', phone: '123' })
      .expect(400);
    expect(bad.body.error.code).toBe('VALIDATION_FAILED');
    await http().post(`${BASE}/${tenant.slug}/sessions`).send({ name: ' ' }).expect(400);
  });

  it('exige o código de acesso quando configurado', async () => {
    const { tenant } = await createTenant();
    await db.tenantSettings.update({
      where: { tenantId: tenant.id },
      data: { simulatorAccessCodeHash: await hash('demo-123') },
    });
    const info = await http().get(`${BASE}/${tenant.slug}`).expect(200);
    expect(info.body.requiresAccessCode).toBe(true);

    for (const accessCode of [undefined, '', 'errado']) {
      const res = await http()
        .post(`${BASE}/${tenant.slug}/sessions`)
        .send({ name: 'Ana', accessCode })
        .expect(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
    await startSession(tenant.slug, { name: 'Ana', accessCode: 'demo-123' });
  });
});

describe('simulador: conversa', () => {
  it('envia, recebe a resposta do bot por polling e avança com o cursor', async () => {
    const { tenant } = await createTenant();
    const { sessionToken: token } = await startSession(tenant.slug);

    const sent = await send(token, { kind: 'text', text: 'oi' }).expect(202);
    expect(sent.body).toEqual({ messageId: expect.any(String) });

    const first = await pollUntil(token, hasBotReply);
    expect(first.conversation).toMatchObject({ status: 'OPEN', mode: 'BOT' });
    expect(first.messages[0]).toMatchObject({
      id: sent.body.messageId,
      direction: 'INBOUND',
      senderType: 'CONTACT',
      content: 'oi',
    });
    const welcome = first.messages.find((m) => m.senderType === 'BOT')!;
    expect(welcome.content).toMatchObject({
      type: 'buttons',
      text: 'Olá! Seja bem-vindo à Clínica Teste. Como posso ajudar?',
    });

    // Sem novidades: o cursor na última mensagem devolve lista vazia.
    const cursor = first.messages.at(-1)!;
    expect((await fetchMessages(token, cursor.id)).messages).toEqual([]);

    const content = welcome.content as {
      type: 'buttons';
      buttons: { id: string; title: string }[];
    };
    const option = content.buttons.find((b) => b.title === 'Agendar consulta')!;
    await send(token, { kind: 'option', optionId: option.id, title: option.title }).expect(202);

    const next = await pollUntil(token, hasBotReply, cursor.id);
    expect(next.messages.every((m) => m.seq > cursor.seq)).toBe(true);
    expect(next.messages[0]).toMatchObject({ senderType: 'CONTACT', content: 'Agendar consulta' });
    expect(next.messages.find((m) => m.senderType === 'BOT')!.content).toMatchObject({
      type: 'list',
    });
  });

  it('com folga no cursor, reenvia as mensagens recentes (o cliente deduplica)', async () => {
    service.cursorLookbackMs = 30_000;
    const { tenant } = await createTenant();
    const { sessionToken: token } = await startSession(tenant.slug);
    await send(token, { kind: 'text', text: 'oi' }).expect(202);
    const first = await pollUntil(token, hasBotReply);
    const again = await fetchMessages(token, first.messages.at(-1)!.id);
    expect(again.messages.map((m) => m.id)).toEqual(first.messages.slice(0, -1).map((m) => m.id));
  });

  it('valida a mensagem enviada', async () => {
    const { tenant } = await createTenant();
    const { sessionToken: token } = await startSession(tenant.slug);
    const res = await send(token, { kind: 'text', text: '   ' }).expect(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    await http()
      .get(`${BASE}/session/messages`)
      .query({ after: 'nao-e-uuid' })
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
  });

  it('reiniciar encerra a conversa e a próxima mensagem abre outra', async () => {
    const { tenant } = await createTenant();
    const { sessionToken: token } = await startSession(tenant.slug);
    await send(token, { kind: 'text', text: 'oi' }).expect(202);
    const first = await pollUntil(token, hasBotReply);
    const firstId = first.conversation!.id;
    const cursor = first.messages.at(-1)!.id;

    await http()
      .post(`${BASE}/session/restart`)
      .set('Authorization', `Bearer ${token}`)
      .expect(204);
    const closed = await fetchMessages(token, cursor);
    expect(closed.conversation).toMatchObject({ id: firstId, status: 'CLOSED' });
    expect(closed.messages).toEqual([
      expect.objectContaining({
        senderType: 'SYSTEM',
        content: { type: 'text', text: 'Conversa reiniciada pelo visitante.' },
      }),
    ]);

    // Reiniciar sem conversa aberta não faz nada.
    await http()
      .post(`${BASE}/session/restart`)
      .set('Authorization', `Bearer ${token}`)
      .expect(204);

    await send(token, { kind: 'text', text: 'olá de novo' }).expect(202);
    const reopened = await pollUntil(token, hasBotReply, closed.messages[0]!.id);
    expect(reopened.conversation).toMatchObject({ status: 'OPEN', mode: 'BOT' });
    expect(reopened.conversation!.id).not.toBe(firstId);

    // Sessão nova do mesmo telefone encontra a conversa aberta.
    const contact = await db.contact.findFirstOrThrow({ where: { tenantId: tenant.id } });
    const resumed = await startSession(tenant.slug, { name: 'Ana', phone: contact.phone });
    expect(resumed.conversationId).toBe(reopened.conversation!.id);
  });
});

describe('simulador: token', () => {
  it('exige token válido, com audiência e segredo do simulador', async () => {
    const { tenant, channel } = await createTenant();
    const session = await startSession(tenant.slug);
    const contact = await db.contact.findFirstOrThrow({ where: { tenantId: tenant.id } });
    const claims = {
      tenantId: tenant.id,
      contactId: contact.id,
      channelAccountId: channel.id,
      phone: contact.phone,
    };
    const sign = (secret: string, aud: string) =>
      new SignJWT(claims)
        .setProtectedHeader({ alg: 'HS256' })
        .setAudience(aud)
        .setExpirationTime('1h')
        .sign(new TextEncoder().encode(secret));

    const tokens = [
      undefined,
      'nao-e-jwt',
      await sign(process.env['SIMULATOR_JWT_SECRET']!, 'admin'),
      await sign('x'.repeat(40), 'simulator'),
      `${session.sessionToken}x`,
    ];
    for (const token of tokens) {
      const req = http().get(`${BASE}/session/messages`);
      if (token) req.set('Authorization', `Bearer ${token}`);
      const res = await req.expect(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    }
  });

  it('token de uma empresa não enxerga a conversa de outra', async () => {
    const a = await createTenant();
    const b = await createTenant();
    const sa = await startSession(a.tenant.slug, { name: 'Ana', phone: '+5511977770000' });
    const sb = await startSession(b.tenant.slug, { name: 'Bia', phone: '+5511977770000' });
    await send(sb.sessionToken, { kind: 'text', text: 'segredo da B' }).expect(202);
    const fromB = await pollUntil(sb.sessionToken, hasBotReply);

    // O cursor de outra empresa é ignorado: A só vê a própria conversa (vazia).
    const leaked = await fetchMessages(sa.sessionToken, fromB.messages[0]!.id);
    expect(leaked).toEqual({ conversation: null, messages: [] });

    await send(sa.sessionToken, { kind: 'text', text: 'oi da A' }).expect(202);
    const fromA = await pollUntil(sa.sessionToken, hasBotReply, fromB.messages[0]!.id);
    expect(fromA.conversation!.id).not.toBe(fromB.conversation!.id);
    expect(fromA.messages.map((m) => m.content)).not.toContain('segredo da B');
    const stored = await db.message.findMany({ where: { tenantId: a.tenant.id } });
    expect(stored.map((m) => m.content)).not.toContain('segredo da B');
  });

  it('desligar o simulador invalida as sessões abertas', async () => {
    const { tenant } = await createTenant();
    const { sessionToken: token } = await startSession(tenant.slug);
    await fetchMessages(token);
    await db.tenantSettings.update({
      where: { tenantId: tenant.id },
      data: { simulatorEnabled: false },
    });
    await http()
      .get(`${BASE}/session/messages`)
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
  });
});

describe('simulador: rate limit', () => {
  it('limites padrão seguem a spec', () => {
    expect(DEFAULT_SIMULATOR_LIMITS).toEqual({
      messagesPerIp: { limit: 30, windowMs: 60_000 },
      sessionsPerIp: { limit: 10, windowMs: 3_600_000 },
      messagesPerTenant: { limit: 600, windowMs: 60_000 },
    });
  });

  it('limita sessões por IP', async () => {
    const { tenant } = await createTenant();
    limiter.limits.sessionsPerIp = { limit: 2, windowMs: 60_000 };
    await startSession(tenant.slug);
    await startSession(tenant.slug);
    const res = await http()
      .post(`${BASE}/${tenant.slug}/sessions`)
      .send({ name: 'Ana' })
      .expect(429);
    expect(res.body.error).toMatchObject({
      code: 'RATE_LIMITED',
      details: { retryAfterSeconds: 60 },
    });
  });

  it('limita mensagens por IP e por empresa', async () => {
    const { tenant } = await createTenant();
    const { sessionToken: token } = await startSession(tenant.slug);

    limiter.limits.messagesPerIp = { limit: 2, windowMs: 60_000 };
    await send(token, { kind: 'text', text: 'um' }).expect(202);
    await send(token, { kind: 'text', text: 'dois' }).expect(202);
    const res = await send(token, { kind: 'text', text: 'três' }).expect(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');

    limiter.reset();
    limiter.limits.messagesPerIp = relaxed;
    limiter.limits.messagesPerTenant = { limit: 1, windowMs: 60_000 };
    await send(token, { kind: 'text', text: 'quatro' }).expect(202);
    await send(token, { kind: 'text', text: 'cinco' }).expect(429);

    // Mensagens recusadas não são gravadas.
    const stored = await db.message.findMany({
      where: { tenantId: tenant.id, direction: 'INBOUND' },
      orderBy: { seq: 'asc' },
    });
    expect(stored.map((m) => m.content)).toEqual(['um', 'dois', 'quatro']);
  });
});
