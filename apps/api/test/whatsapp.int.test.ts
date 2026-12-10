import { createHmac, randomInt } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { OutboundContent } from '@rhrosa/contracts';
import type { TenantScopedClient } from '@rhrosa/database';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { encryptSecret } from '../src/channels/channel-secrets.js';
import { WhatsAppWebhookService } from '../src/channels/whatsapp/whatsapp-webhook.service.js';
import { toWhatsAppMessage } from '../src/channels/whatsapp/whatsapp.payload.js';
import { TenantContext } from '../src/common/context/tenant-context.service.js';
import { TENANT_PRISMA } from '../src/database/database.module.js';
import { OutboundMessageService } from '../src/messaging/outbound.service.js';
import { createApp, createTenant, db, dropTenants, lastBot, transcript } from './support.js';

/**
 * Canal WhatsApp de ponta a ponta, sem rede: o `fetch` global é simulado e o segredo do
 * app, o verify token e a chave de criptografia são valores de teste (vitest.config.ts).
 */

const URL = '/api/v1/channels/whatsapp/webhook';
const APP_SECRET = process.env['WHATSAPP_APP_SECRET']!;
const VERIFY_TOKEN = process.env['WHATSAPP_VERIFY_TOKEN']!;
const KEY = process.env['CHANNEL_SECRETS_KEY']!;

let app: INestApplication;
let webhook: WhatsAppWebhookService;
let wamidSeq = 0;

type FetchArgs = [string, RequestInit];
const fetchMock = vi.fn<(...args: FetchArgs) => Promise<Response>>();

const ok = () =>
  new Response(
    JSON.stringify({
      messaging_product: 'whatsapp',
      contacts: [{ input: 'x', wa_id: 'x' }],
      messages: [{ id: `wamid.out.${++wamidSeq}` }],
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );

const graphError = (status: number, code: number) =>
  new Response(JSON.stringify({ error: { message: 'erro simulado', code } }), { status });

beforeAll(async () => {
  vi.stubGlobal('fetch', fetchMock);
  app = await createApp();
  webhook = app.get(WhatsAppWebhookService);
  webhook.statusRetryDelayMs = 0;
});

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => ok());
});

afterAll(async () => {
  await dropTenants();
  await app?.close();
  vi.unstubAllGlobals();
});

/** Empresa de teste com um número de WhatsApp. `token` grava o token criptografado no config. */
async function whatsappTenant(opts: { token?: string } = { token: 'tenant-token' }) {
  const { tenant } = await createTenant();
  const phoneNumberId = `10${randomInt(1e12, 9e12)}`;
  const channel = await db.channelAccount.create({
    data: {
      tenantId: tenant.id,
      channelType: 'WHATSAPP_CLOUD',
      externalId: phoneNumberId,
      config: {
        phoneNumberId,
        wabaId: '1',
        ...(opts.token && { accessTokenEnc: encryptSecret(opts.token, KEY) }),
      },
    },
  });
  return { tenant, channel, phoneNumberId };
}

const sign = (raw: string, secret = APP_SECRET) =>
  `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`;

async function post(body: unknown, signature?: string) {
  const raw = JSON.stringify(body);
  const res = await request(app.getHttpServer())
    .post(URL)
    .set('Content-Type', 'application/json')
    .set('X-Hub-Signature-256', signature ?? sign(raw))
    .send(raw);
  await webhook.drain();
  return res;
}

const envelope = (phoneNumberId: string, value: object) => ({
  object: 'whatsapp_business_account',
  entry: [
    {
      id: 'waba',
      changes: [
        {
          field: 'messages',
          value: {
            messaging_product: 'whatsapp',
            metadata: { display_phone_number: '15550000000', phone_number_id: phoneNumberId },
            ...value,
          },
        },
      ],
    },
  ],
});

let inboundSeq = 0;
const ts = () => String(Math.floor(Date.now() / 1000));

function inbound(phoneNumberId: string, waId: string, message: object, id?: string) {
  return envelope(phoneNumberId, {
    contacts: [{ profile: { name: 'Maria' }, wa_id: waId }],
    messages: [{ from: waId, id: id ?? `wamid.in.${++inboundSeq}`, timestamp: ts(), ...message }],
  });
}

const textMsg = (body: string) => ({ type: 'text', text: { body } });

function statusUpdate(phoneNumberId: string, wamid: string, status: string, timestamp = ts()) {
  return envelope(phoneNumberId, {
    statuses: [{ id: wamid, status, timestamp, recipient_id: '5511999990000' }],
  });
}

/** Chamadas ao fetch simulado: URL, cabeçalhos e corpo JSON. */
function sent() {
  return fetchMock.mock.calls.map(([url, init]) => ({
    url,
    auth: (init.headers as Record<string, string>)['Authorization'],
    body: JSON.parse(init.body as string) as Record<string, unknown> & {
      type: string;
      to: string;
      interactive?: { type: string; action: Record<string, unknown> };
    },
  }));
}

async function conversationOf(channelAccountId: string) {
  return db.conversation.findFirstOrThrow({ where: { channelAccountId } });
}

describe('GET webhook (verificação da Meta)', () => {
  it('devolve o hub.challenge em texto puro com o verify token certo', async () => {
    const res = await request(app.getHttpServer())
      .get(URL)
      .query({
        'hub.mode': 'subscribe',
        'hub.verify_token': VERIFY_TOKEN,
        'hub.challenge': '1158201444',
      })
      .expect(200);
    expect(res.text).toBe('1158201444');
    expect(res.headers['content-type']).toMatch(/^text\/plain/);
  });

  it('recusa verify token errado ou modo diferente de subscribe', async () => {
    await request(app.getHttpServer())
      .get(URL)
      .query({ 'hub.mode': 'subscribe', 'hub.verify_token': 'errado', 'hub.challenge': '1' })
      .expect(403);
    await request(app.getHttpServer())
      .get(URL)
      .query({ 'hub.mode': 'unsubscribe', 'hub.verify_token': VERIFY_TOKEN, 'hub.challenge': '1' })
      .expect(403);
  });
});

describe('POST webhook: assinatura', () => {
  it('recusa assinatura inválida ou ausente sem processar nada', async () => {
    const { channel, phoneNumberId } = await whatsappTenant();
    const body = inbound(phoneNumberId, '5511988880001', textMsg('oi'));
    const raw = JSON.stringify(body);

    const wrongSecret = await post(body, sign(raw, 'outro-segredo'));
    expect(wrongSecret.status).toBe(403);
    // Assinatura de outro corpo (corpo adulterado).
    const tampered = await post(body, sign(raw.replace('oi', 'ola')));
    expect(tampered.status).toBe(403);
    const missing = await request(app.getHttpServer())
      .post(URL)
      .set('Content-Type', 'application/json')
      .send(raw);
    expect(missing.status).toBe(403);

    expect(await db.conversation.count({ where: { channelAccountId: channel.id } })).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('aceita assinatura válida e responde 200', async () => {
    const { phoneNumberId } = await whatsappTenant();
    const res = await post(inbound(phoneNumberId, '5511988880002', textMsg('oi')));
    expect(res.status).toBe(200);
  });
});

describe('POST webhook: mensagens', () => {
  it('texto gera a resposta do bot e o POST interativo correto na Graph API', async () => {
    const { channel, phoneNumberId } = await whatsappTenant();
    await post(inbound(phoneNumberId, '5511988880003', textMsg('oi')));

    const conversation = await conversationOf(channel.id);
    const contact = await db.contact.findUniqueOrThrow({ where: { id: conversation.contactId } });
    expect(contact.phone).toBe('+5511988880003');

    const bot = await lastBot(conversation.id);
    expect(bot.text).toBe('Olá! Seja bem-vindo à Clínica Teste. Como posso ajudar?');
    expect(bot.status).toBe('SENT');

    const calls = sent();
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call!.url).toBe(`https://graph.facebook.com/v23.0/${phoneNumberId}/messages`);
    expect(call!.auth).toBe('Bearer tenant-token');
    expect(call!.body.type).toBe('interactive');
    const stored = await db.message.findFirstOrThrow({
      where: { conversationId: conversation.id, senderType: 'BOT' },
    });
    expect(call!.body).toEqual(
      toWhatsAppMessage('5511988880003', stored.payload as OutboundContent),
    );
    expect(stored.externalId).toBe(`wamid.out.${wamidSeq}`);
  });

  it('clique de botão e item de lista viram opção e avançam o fluxo', async () => {
    const { channel, phoneNumberId } = await whatsappTenant();
    const waId = '5511988880004';
    await post(inbound(phoneNumberId, waId, textMsg('oi')));
    const c = (await conversationOf(channel.id)).id;
    const options = (await lastBot(c)).payload?.buttons ?? (await lastBot(c)).payload?.items ?? [];
    const schedule = options.find((o) => o.title === 'Agendar consulta')!;
    const replyType = (await lastBot(c)).payload?.buttons ? 'button_reply' : 'list_reply';

    await post(
      inbound(phoneNumberId, waId, {
        type: 'interactive',
        interactive: { type: replyType, [replyType]: { id: schedule.id, title: schedule.title } },
      }),
    );
    const all = await transcript(c);
    const reply = await db.message.findFirstOrThrow({
      where: { conversationId: c, senderType: 'CONTACT', messageType: 'OPTION_REPLY' },
    });
    expect(reply.content).toBe('Agendar consulta');
    expect(all.filter((m) => m.from === 'BOT')).toHaveLength(2);
    // O próximo passo (escolha do serviço) chega como lista ou botões.
    expect(sent().at(-1)!.body.type).toBe('interactive');
  });

  it('botão de template chega como texto', async () => {
    const { channel, phoneNumberId } = await whatsappTenant();
    await post(
      inbound(phoneNumberId, '5511988880005', {
        type: 'button',
        button: { text: 'atendente', payload: 'HUMAN' },
      }),
    );
    const conversation = await conversationOf(channel.id);
    expect(conversation.mode).toBe('HUMAN');
  });

  it('mídia grava a referência e recebe o aviso de mídia em texto', async () => {
    const { channel, phoneNumberId } = await whatsappTenant();
    await post(
      inbound(phoneNumberId, '5511988880006', {
        type: 'audio',
        audio: { id: 'media-123', mime_type: 'audio/ogg; codecs=opus', voice: true },
      }),
    );
    const c = (await conversationOf(channel.id)).id;
    const media = await db.message.findFirstOrThrow({
      where: { conversationId: c, messageType: 'MEDIA' },
    });
    expect(media.payload).toMatchObject({
      kind: 'media',
      mediaType: 'audio',
      mediaId: 'media-123',
    });
    expect((await lastBot(c)).text).toMatch(/^Ainda não consigo ouvir áudios/);
    expect(sent()[0]!.body).toMatchObject({ type: 'text', text: { preview_url: false } });
  });

  it('reentrega do mesmo wamid é ignorada (idempotência)', async () => {
    const { channel, phoneNumberId } = await whatsappTenant();
    const body = inbound(phoneNumberId, '5511988880007', textMsg('oi'), 'wamid.repetido');
    await post(body);
    await post(body);
    const c = (await conversationOf(channel.id)).id;
    const all = await transcript(c);
    expect(all.filter((m) => m.from === 'CONTACT')).toHaveLength(1);
    expect(all.filter((m) => m.from === 'BOT')).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('ignora phone_number_id sem canal ativo', async () => {
    const res = await post(inbound('999000999000999', '5511988880008', textMsg('oi')));
    expect(res.status).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sem token no config usa o WHATSAPP_ACCESS_TOKEN do ambiente (desenvolvimento)', async () => {
    const { phoneNumberId } = await whatsappTenant({});
    await post(inbound(phoneNumberId, '5511988880009', textMsg('oi')));
    expect(sent()[0]!.auth).toBe('Bearer test-env-token');
  });
});

describe('envio: falhas', () => {
  it('erro temporário (500, 429) tenta de novo e termina SENT', async () => {
    fetchMock
      .mockImplementationOnce(async () => graphError(500, 1))
      .mockImplementationOnce(async () => graphError(429, 130429));
    const { channel, phoneNumberId } = await whatsappTenant();
    await post(inbound(phoneNumberId, '5511988880010', textMsg('oi')));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const bot = await lastBot((await conversationOf(channel.id)).id);
    expect(bot.status).toBe('SENT');
  });

  it('erro definitivo (400) não tenta de novo e marca FAILED', async () => {
    fetchMock.mockImplementation(async () => graphError(400, 131030));
    const { channel, phoneNumberId } = await whatsappTenant();
    await post(inbound(phoneNumberId, '5511988880011', textMsg('oi')));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const bot = await lastBot((await conversationOf(channel.id)).id);
    expect(bot.status).toBe('FAILED');
  });

  it('erros temporários seguidos esgotam as tentativas e marcam FAILED', async () => {
    fetchMock.mockImplementation(async () => {
      throw new TypeError('fetch failed');
    });
    const { channel, phoneNumberId } = await whatsappTenant();
    await post(inbound(phoneNumberId, '5511988880012', textMsg('oi')));
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect((await lastBot((await conversationOf(channel.id)).id)).status).toBe('FAILED');
  });
});

describe('POST webhook: status e consumo', () => {
  /** Conversa com uma resposta do bot já enviada; devolve o wamid dela. */
  async function withSentReply(waId: string) {
    const ctx = await whatsappTenant();
    await post(inbound(ctx.phoneNumberId, waId, textMsg('oi')));
    const conversation = await conversationOf(ctx.channel.id);
    const message = await db.message.findFirstOrThrow({
      where: { conversationId: conversation.id, senderType: 'BOT' },
    });
    return { ...ctx, message, wamid: message.externalId! };
  }

  const usage = (channelAccountId: string) =>
    db.usageCounter.findMany({ where: { channelAccountId } });
  const statusOf = async (id: string) =>
    (await db.message.findUniqueOrThrow({ where: { id } })).deliveryStatus;

  it('delivered conta uma vez; read não regride; delivered atrasado não volta', async () => {
    const { channel, phoneNumberId, message, wamid } = await withSentReply('5511988880020');
    // 15/12/2026 12:00 em São Paulo.
    const at = String(Date.UTC(2026, 11, 15, 15) / 1000);

    await post(statusUpdate(phoneNumberId, wamid, 'sent', at));
    expect(await statusOf(message.id)).toBe('SENT');

    await post(statusUpdate(phoneNumberId, wamid, 'delivered', at));
    expect(await statusOf(message.id)).toBe('DELIVERED');
    expect(
      (await db.message.findUniqueOrThrow({ where: { id: message.id } })).billableCategory,
    ).toBe('SERVICE');
    await post(statusUpdate(phoneNumberId, wamid, 'delivered', at)); // reentrega
    await post(statusUpdate(phoneNumberId, wamid, 'read', at));
    expect(await statusOf(message.id)).toBe('READ');
    await post(statusUpdate(phoneNumberId, wamid, 'delivered', at)); // atrasado
    expect(await statusOf(message.id)).toBe('READ');

    expect(await usage(channel.id)).toEqual([
      expect.objectContaining({
        period: '2026-12',
        category: 'SERVICE',
        deliveredCount: 1,
        freeCount: 1,
        estimatedCostCents: 0,
      }),
    ]);
  });

  it('read sem delivered antes também conta como entrega', async () => {
    const { channel, phoneNumberId, message, wamid } = await withSentReply('5511988880021');
    await post(statusUpdate(phoneNumberId, wamid, 'read'));
    expect(await statusOf(message.id)).toBe('READ');
    expect((await usage(channel.id))[0]).toMatchObject({ deliveredCount: 1 });
  });

  it('failed marca FAILED e não conta', async () => {
    const { channel, phoneNumberId, message, wamid } = await withSentReply('5511988880022');
    await post(
      envelope(phoneNumberId, {
        statuses: [
          {
            id: wamid,
            status: 'failed',
            timestamp: ts(),
            recipient_id: '5511988880022',
            errors: [{ code: 131047, title: 'Re-engagement message' }],
          },
        ],
      }),
    );
    expect(await statusOf(message.id)).toBe('FAILED');
    expect(await usage(channel.id)).toEqual([]);
  });

  it('o mês usa o fuso da empresa (23h do dia 31 em São Paulo ainda é o mesmo mês)', async () => {
    const { channel, phoneNumberId, wamid } = await withSentReply('5511988880023');
    // 01/01/2027 01:30 UTC = 31/12/2026 22:30 em São Paulo.
    const at = String(Date.UTC(2027, 0, 1, 1, 30) / 1000);
    await post(statusUpdate(phoneNumberId, wamid, 'delivered', at));
    expect((await usage(channel.id))[0]!.period).toBe('2026-12');
  });

  it('acima de 1.000 no mês, estima R$ 0,035 por mensagem sobre o total acumulado', async () => {
    const { tenant, channel, phoneNumberId, wamid } = await withSentReply('5511988880024');
    const at = String(Date.UTC(2026, 11, 15, 15) / 1000);
    await db.usageCounter.create({
      data: {
        tenantId: tenant.id,
        channelAccountId: channel.id,
        period: '2026-12',
        category: 'SERVICE',
        deliveredCount: 1000,
        freeCount: 1000,
      },
    });
    await post(statusUpdate(phoneNumberId, wamid, 'delivered', at));
    expect((await usage(channel.id))[0]).toMatchObject({
      deliveredCount: 1001,
      freeCount: 1000,
      estimatedCostCents: 4, // round(1 × 3,5)
    });
  });

  it('status de mensagem desconhecida é ignorado', async () => {
    const { phoneNumberId } = await whatsappTenant();
    const res = await post(statusUpdate(phoneNumberId, 'wamid.nao-existe', 'delivered'));
    expect(res.status).toBe(200);
  });
});

describe('janela de 24h (spec 4.5)', () => {
  async function recordHuman(tenantId: string, conversationId: string) {
    const prisma = app.get<TenantScopedClient>(TENANT_PRISMA);
    const outbound = app.get(OutboundMessageService);
    return app
      .get(TenantContext)
      .run(tenantId, () =>
        prisma.$transaction((tx) =>
          outbound.record(tx, conversationId, { type: 'text', text: 'Olá!' }, { type: 'HUMAN' }),
        ),
      );
  }

  async function conversation(channelAccountId: string, tenantId: string, hoursAgo: number | null) {
    const contact = await db.contact.create({
      data: { tenantId, phone: `+55119${randomInt(1e7, 9e7)}` },
    });
    return db.conversation.create({
      data: {
        tenantId,
        contactId: contact.id,
        channelAccountId,
        mode: 'HUMAN',
        lastInboundAt: hoursAgo === null ? null : new Date(Date.now() - hoursAgo * 3600_000),
      },
    });
  }

  it('WhatsApp: recusa mensagem do atendente com mais de 24h, sem gravar', async () => {
    const { tenant, channel } = await whatsappTenant();
    const old = await conversation(channel.id, tenant.id, 25);
    await expect(recordHuman(tenant.id, old.id)).rejects.toMatchObject({
      code: 'WINDOW_CLOSED',
      status: 409,
    });
    const never = await conversation(channel.id, tenant.id, null);
    await expect(recordHuman(tenant.id, never.id)).rejects.toMatchObject({ code: 'WINDOW_CLOSED' });
    expect(await db.message.count({ where: { conversationId: old.id } })).toBe(0);
  });

  it('WhatsApp dentro da janela e simulador fora dela: grava normalmente', async () => {
    const { tenant, channel } = await whatsappTenant();
    const recent = await conversation(channel.id, tenant.id, 23);
    await expect(recordHuman(tenant.id, recent.id)).resolves.toEqual(expect.any(String));

    const simulator = await db.channelAccount.findFirstOrThrow({
      where: { tenantId: tenant.id, channelType: 'SIMULATOR' },
    });
    const old = await conversation(simulator.id, tenant.id, 48);
    await expect(recordHuman(tenant.id, old.id)).resolves.toEqual(expect.any(String));
  });
});
