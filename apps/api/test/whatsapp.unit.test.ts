import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decryptSecret, encryptSecret } from '../src/channels/channel-secrets.js';
import { ChannelSendError, type OutboundTarget } from '../src/channels/channel.types.js';
import { canTransition } from '../src/channels/whatsapp/whatsapp-webhook.service.js';
import { WhatsAppCloudChannel } from '../src/channels/whatsapp/whatsapp.channel.js';
import { clip, toWhatsAppMessage } from '../src/channels/whatsapp/whatsapp.payload.js';
import {
  isValidSignature,
  parseWebhook,
  toChannelInput,
} from '../src/channels/whatsapp/whatsapp.webhook.js';
import { parseEnv, type Env } from '../src/config/env.js';
import { isWindowOpen } from '../src/messaging/outbound.service.js';
import { estimateCostCents, usagePeriod } from '../src/usage/usage-meter.js';

const KEY = Buffer.alloc(32, 1).toString('base64');

describe('toWhatsAppMessage', () => {
  it('texto', () => {
    expect(toWhatsAppMessage('5511999990000', { type: 'text', text: 'Oi' })).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '5511999990000',
      type: 'text',
      text: { body: 'Oi', preview_url: false },
    });
  });

  it('botões viram interactive button com reply', () => {
    const msg = toWhatsAppMessage('55', {
      type: 'buttons',
      text: 'Confirma?',
      buttons: [
        { id: 'yes', title: 'Confirmar' },
        { id: 'no', title: 'Cancelar' },
      ],
    });
    expect(msg).toMatchObject({
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: 'Confirma?' },
        action: {
          buttons: [
            { type: 'reply', reply: { id: 'yes', title: 'Confirmar' } },
            { type: 'reply', reply: { id: 'no', title: 'Cancelar' } },
          ],
        },
      },
    });
  });

  it('lista vira interactive list com uma seção', () => {
    const msg = toWhatsAppMessage('55', {
      type: 'list',
      text: 'Escolha',
      buttonLabel: 'Ver serviços',
      items: [
        { id: 's1', title: 'Dermatologia', description: '40 min' },
        { id: 's2', title: 'Geral' },
      ],
    });
    expect(msg).toMatchObject({
      type: 'interactive',
      interactive: {
        type: 'list',
        body: { text: 'Escolha' },
        action: {
          button: 'Ver serviços',
          sections: [
            {
              rows: [
                { id: 's1', title: 'Dermatologia', description: '40 min' },
                { id: 's2', title: 'Geral' },
              ],
            },
          ],
        },
      },
    });
  });

  it('corta campos acima do limite da Meta sem partir emoji', () => {
    const msg = toWhatsAppMessage('55', {
      type: 'list',
      text: 'x'.repeat(2000),
      buttonLabel: 'b'.repeat(30),
      items: [{ id: 'a', title: 't'.repeat(30), description: 'd'.repeat(100) }],
    }) as unknown as {
      interactive: {
        body: { text: string };
        action: { button: string; sections: { rows: { title: string; description: string }[] }[] };
      };
    };
    const action = msg.interactive.action;
    expect(Array.from(msg.interactive.body.text)).toHaveLength(1024);
    expect(action.button).toHaveLength(20);
    expect(action.sections[0]!.rows[0]!.title).toHaveLength(24);
    expect(action.sections[0]!.rows[0]!.description).toHaveLength(72);
    expect(clip('✅✅✅', 2)).toBe('✅…');
  });
});

describe('webhook: leitura', () => {
  it('converte texto, botão, lista, template e mídia', () => {
    expect(toChannelInput({ type: 'text', text: { body: ' oi ' } })).toEqual({
      kind: 'text',
      text: 'oi',
    });
    expect(
      toChannelInput({
        type: 'interactive',
        interactive: { type: 'button_reply', button_reply: { id: 'b1', title: 'Sim' } },
      }),
    ).toEqual({ kind: 'option', optionId: 'b1', title: 'Sim' });
    expect(
      toChannelInput({
        type: 'interactive',
        interactive: { type: 'list_reply', list_reply: { id: 'l1', title: 'Item' } },
      }),
    ).toEqual({ kind: 'option', optionId: 'l1', title: 'Item' });
    expect(toChannelInput({ type: 'button', button: { text: 'Menu', payload: 'MENU' } })).toEqual({
      kind: 'text',
      text: 'Menu',
    });
    expect(
      toChannelInput({ id: 'w', type: 'image', image: { id: 'img1', caption: 'olha' } }),
    ).toEqual({ kind: 'media', mediaType: 'image', mediaId: 'img1', caption: 'olha' });
    expect(toChannelInput({ type: 'reaction', reaction: { emoji: '👍' } })).toBeNull();
  });

  it('extrai mensagens e status do envelope', () => {
    const events = parseWebhook({
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              field: 'messages',
              value: {
                metadata: { phone_number_id: 'P1' },
                messages: [{ from: '5511', id: 'wamid.a', type: 'text', text: { body: 'oi' } }],
                statuses: [{ id: 'wamid.b', status: 'delivered', timestamp: '1700000000' }],
              },
            },
          ],
        },
      ],
    });
    expect(events).toEqual([
      {
        kind: 'message',
        phoneNumberId: 'P1',
        from: '+5511',
        wamid: 'wamid.a',
        input: { kind: 'text', text: 'oi' },
      },
      {
        kind: 'status',
        phoneNumberId: 'P1',
        wamid: 'wamid.b',
        status: 'DELIVERED',
        at: new Date(1_700_000_000_000),
      },
    ]);
    expect(parseWebhook({ object: 'page' })).toEqual([]);
  });

  it('assinatura: só aceita HMAC-SHA256 do corpo exato com o segredo certo', () => {
    const raw = Buffer.from('{"a":1}');
    const good = `sha256=${createHmac('sha256', 's3cr3t').update(raw).digest('hex')}`;
    expect(isValidSignature(raw, good, 's3cr3t')).toBe(true);
    expect(isValidSignature(raw, good, 'outro')).toBe(false);
    expect(isValidSignature(Buffer.from('{"a":2}'), good, 's3cr3t')).toBe(false);
    expect(isValidSignature(raw, 'sha256=abc', 's3cr3t')).toBe(false);
    expect(isValidSignature(raw, good, undefined)).toBe(false);
    expect(isValidSignature(undefined, good, 's3cr3t')).toBe(false);
  });

  it('status não regride', () => {
    expect(canTransition('SENT', 'DELIVERED')).toBe(true);
    expect(canTransition('DELIVERED', 'READ')).toBe(true);
    expect(canTransition('READ', 'DELIVERED')).toBe(false);
    expect(canTransition('DELIVERED', 'DELIVERED')).toBe(false);
    expect(canTransition('SENT', 'FAILED')).toBe(true);
    expect(canTransition('DELIVERED', 'FAILED')).toBe(false);
    expect(canTransition('FAILED', 'DELIVERED')).toBe(true);
  });
});

describe('segredos de canal', () => {
  it('criptografa e descriptografa; recusa chave errada e valor adulterado', () => {
    const sealed = encryptSecret('token-123', KEY);
    expect(sealed).not.toContain('token-123');
    expect(sealed.startsWith('v1.')).toBe(true);
    expect(decryptSecret(sealed, KEY)).toBe('token-123');
    expect(encryptSecret('token-123', KEY)).not.toBe(sealed); // IV aleatório
    expect(() => decryptSecret(sealed, Buffer.alloc(32, 2).toString('base64'))).toThrow();
    const parts = sealed.split('.');
    parts[3] = Buffer.from('outro').toString('base64url');
    expect(() => decryptSecret(parts.join('.'), KEY)).toThrow();
  });
});

describe('consumo', () => {
  it('franquia de 1.000 e R$ 0,035 arredondado sobre o total', () => {
    expect(estimateCostCents('SERVICE', 1000)).toBe(0);
    expect(estimateCostCents('SERVICE', 1001)).toBe(4);
    expect(estimateCostCents('SERVICE', 1002)).toBe(7);
    expect(estimateCostCents('SERVICE', 2000)).toBe(3500);
    expect(estimateCostCents('MARKETING', 10)).toBe(320);
  });

  it('período no fuso da empresa', () => {
    const at = new Date(Date.UTC(2027, 0, 1, 1, 30));
    expect(usagePeriod(at, 'America/Sao_Paulo')).toBe('2026-12');
    expect(usagePeriod(at, 'UTC')).toBe('2027-01');
  });

  it('janela de 24h', () => {
    const now = new Date('2026-12-10T12:00:00Z');
    expect(isWindowOpen(new Date('2026-12-09T12:00:00Z'), now)).toBe(true);
    expect(isWindowOpen(new Date('2026-12-09T11:59:59Z'), now)).toBe(false);
    expect(isWindowOpen(null, now)).toBe(false);
  });
});

describe('WhatsAppCloudChannel', () => {
  const env = {
    NODE_ENV: 'test',
    WHATSAPP_API_VERSION: 'v23.0',
    WHATSAPP_ACCESS_TOKEN: 'env-token',
    CHANNEL_SECRETS_KEY: KEY,
  } as Env;
  const target = (config: object = {}): OutboundTarget => ({
    tenantId: 't',
    conversationId: 'c',
    channelAccountId: 'a',
    channelExternalId: 'PNID',
    channelConfig: config,
    contactPhone: '+5511999990000',
  });
  const reply = (status: number, body: object) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status }));

  afterEach(() => vi.unstubAllGlobals());

  it('envia com o token criptografado do canal e devolve o wamid', async () => {
    const fetch = reply(200, { messages: [{ id: 'wamid.X' }] });
    vi.stubGlobal('fetch', fetch);
    const channel = new WhatsAppCloudChannel(env);
    const result = await channel.send(
      target({ phoneNumberId: 'PNID', accessTokenEnc: encryptSecret('canal-token', KEY) }),
      { type: 'text', text: 'Oi' },
    );
    expect(result).toEqual({ externalId: 'wamid.X' });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://graph.facebook.com/v23.0/PNID/messages');
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer canal-token');
    expect(JSON.parse(init.body as string)).toMatchObject({ to: '5511999990000', type: 'text' });
  });

  it.each([
    [429, 4, true],
    [500, 1, true],
    [503, 2, true],
    [400, 130429, true],
    [400, 131030, false],
    [401, 190, false],
  ])('HTTP %i (código %i) → retryable=%s', async (status, code, retryable) => {
    vi.stubGlobal('fetch', reply(status, { error: { message: 'falhou env-token', code } }));
    const error = await new WhatsAppCloudChannel(env)
      .send(target(), { type: 'text', text: 'Oi' })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ChannelSendError);
    expect((error as ChannelSendError).retryable).toBe(retryable);
    expect((error as Error).message).not.toContain('env-token');
  });

  it('falha de rede ou tempo esgotado é retryable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new DOMException('timeout', 'TimeoutError');
      }),
    );
    await expect(
      new WhatsAppCloudChannel(env).send(target(), { type: 'text', text: 'Oi' }),
    ).rejects.toMatchObject({ retryable: true });
  });

  it('em produção não usa o token do ambiente', async () => {
    vi.stubGlobal('fetch', reply(200, { messages: [{ id: 'w' }] }));
    await expect(
      new WhatsAppCloudChannel({ ...env, NODE_ENV: 'production' }).send(target(), {
        type: 'text',
        text: 'Oi',
      }),
    ).rejects.toMatchObject({ retryable: false });
  });
});

describe('env do WhatsApp', () => {
  const base = {
    DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
    JWT_SECRET: 'x'.repeat(32),
    SIMULATOR_JWT_SECRET: 'y'.repeat(32),
  };

  it('variáveis vazias contam como ausentes', () => {
    const env = parseEnv({
      ...base,
      WHATSAPP_APP_SECRET: '',
      CHANNEL_SECRETS_KEY: '',
      WHATSAPP_API_VERSION: '',
    });
    expect(env.WHATSAPP_APP_SECRET).toBeUndefined();
    expect(env.CHANNEL_SECRETS_KEY).toBeUndefined();
    expect(env.WHATSAPP_API_VERSION).toBe('v23.0');
  });

  it('recusa CHANNEL_SECRETS_KEY que não tem 32 bytes', () => {
    expect(() => parseEnv({ ...base, CHANNEL_SECRETS_KEY: 'curta' })).toThrow(
      /CHANNEL_SECRETS_KEY/,
    );
  });
});
