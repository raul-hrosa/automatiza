/**
 * Caminho da demo comercial (spec 11, Fase 4, e critérios M1 da seção 13), só pela API:
 * o visitante agenda pelo simulador e o agendamento aparece no painel; depois pede
 * atendente, o admin responde e a resposta chega ao simulador; o admin devolve ao bot.
 */
import type { INestApplication } from '@nestjs/common';
import type { OutboundContent } from '@rhrosa/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, createTenant, createUser, dropTenants, login } from './support.js';

let app: INestApplication;
const http = () => request(app.getHttpServer());

beforeAll(async () => {
  app = await createApp();
});
afterAll(async () => {
  await dropTenants();
  await app?.close();
});

interface SimMessage {
  id: string;
  direction: 'INBOUND' | 'OUTBOUND';
  senderType: string;
  content: OutboundContent | string;
}

function visitor(token: string) {
  let cursor: string | undefined;
  const seen: SimMessage[] = [];
  return {
    seen,
    async say(input: object) {
      await http()
        .post('/api/v1/simulator/session/messages')
        .set('Authorization', `Bearer ${token}`)
        .send(input)
        .expect(202);
    },
    /** Espera até chegar uma mensagem de saída nova que satisfaça `match`. */
    async waitFor(match: (m: SimMessage) => boolean, timeoutMs = 8_000): Promise<SimMessage> {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const res = await http()
          .get('/api/v1/simulator/session/messages')
          .query(cursor ? { after: cursor } : {})
          .set('Authorization', `Bearer ${token}`)
          .expect(200);
        for (const m of res.body.messages as SimMessage[]) {
          if (seen.some((s) => s.id === m.id)) continue;
          seen.push(m);
          cursor = m.id;
          if (m.direction === 'OUTBOUND' && match(m)) return m;
        }
        if (Date.now() > deadline) throw new Error('Tempo esgotado esperando mensagem');
        await new Promise((r) => setTimeout(r, 50));
      }
    },
  };
}

const textOf = (m: SimMessage) => (typeof m.content === 'string' ? m.content : m.content.text);
function option(m: SimMessage, title?: string) {
  const c = m.content as OutboundContent;
  const options = c.type === 'buttons' ? c.buttons : c.type === 'list' ? c.items : [];
  const o = title ? options.find((x) => x.title === title) : options[0];
  if (!o) throw new Error(`Opção ${title} ausente`);
  return { kind: 'option', optionId: o.id, title: o.title };
}

describe('demo comercial ponta a ponta', () => {
  it('agendar pelo simulador, ver no painel, atender como humano e devolver ao bot', async () => {
    const { tenant } = await createTenant();
    const admin = await createUser({ tenantIds: [tenant.id], name: 'Recepção' });
    const panel = await login(app, admin.email);
    const auth = (r: request.Test) => r.set('Cookie', panel.cookie);

    // 1. Visitante agenda pelo simulador.
    const session = await http()
      .post(`/api/v1/simulator/${tenant.slug}/sessions`)
      .send({ name: 'Maria Souza' })
      .expect(201);
    const v = visitor(session.body.sessionToken);
    await v.say({ kind: 'text', text: 'oi' });
    let m = await v.waitFor((x) => textOf(x).startsWith('Olá!'));
    await v.say(option(m, 'Agendar consulta'));
    m = await v.waitFor((x) => textOf(x).startsWith('Qual especialidade'));
    await v.say(option(m, 'Cardiologia'));
    m = await v.waitFor((x) => textOf(x).startsWith('Dias com horários'));
    await v.say(option(m));
    m = await v.waitFor((x) => textOf(x).startsWith('Horários disponíveis'));
    await v.say(option(m));
    // O nome veio da sessão do simulador: vai direto à confirmação.
    m = await v.waitFor((x) => textOf(x).startsWith('Confirma o agendamento?'));
    expect(textOf(m)).toContain('em nome de Maria Souza');
    await v.say(option(m, 'Confirmar'));
    m = await v.waitFor((x) => textOf(x).startsWith('Agendamento confirmado!'));

    // 2. O agendamento aparece no painel.
    const from = new Date(Date.now() - 86_400_000).toISOString();
    const to = new Date(Date.now() + 30 * 86_400_000).toISOString();
    const list = await auth(http().get('/api/v1/appointments').query({ from, to })).expect(200);
    const items = (list.body.items ?? list.body) as { source: string; service: { name: string } }[];
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ source: 'BOT', service: { name: 'Cardiologia' } });

    // 3. Pede atendente; o painel mostra aguardando humano.
    await v.say(option(m, 'Menu'));
    m = await v.waitFor((x) => textOf(x) === 'Como posso ajudar?');
    await v.say(option(m, 'Falar com atendente'));
    await v.waitFor((x) => textOf(x).startsWith('Certo! Um atendente'));
    const summary = await auth(http().get('/api/v1/conversations/summary')).expect(200);
    expect(summary.body.waitingHuman).toBe(1);
    const convs = await auth(http().get('/api/v1/conversations').query({ mode: 'HUMAN' })).expect(
      200,
    );
    const conversationId = ((convs.body.items ?? convs.body) as { id: string }[])[0]!.id;

    // 4. O admin responde e a resposta chega ao simulador.
    await auth(
      http()
        .post(`/api/v1/conversations/${conversationId}/messages`)
        .send({ text: 'Olá Maria, aqui é a recepção!' }),
    ).expect((r) => expect([200, 201]).toContain(r.status));
    await v.waitFor((x) => textOf(x) === 'Olá Maria, aqui é a recepção!');
    // O bot fica quieto enquanto o humano atende.
    await v.say({ kind: 'text', text: 'obrigada!' });

    // 5. Devolve ao bot: o visitante recebe "Voltei!" com o menu.
    await auth(
      http().patch(`/api/v1/conversations/${conversationId}/mode`).send({ mode: 'BOT' }),
    ).expect(200);
    await v.waitFor((x) => textOf(x).startsWith('Voltei!'));
    const botAfterThanks = v.seen.filter(
      (x) =>
        x.direction === 'OUTBOUND' && x.senderType === 'BOT' && textOf(x).startsWith('Não entendi'),
    );
    expect(botAfterThanks).toHaveLength(0);

    // 6. O dashboard já conta o agendamento, a conversa com resultado e o funil completo.
    const res = await auth(http().get('/api/v1/dashboard/widgets')).expect(200);
    const widgets = res.body.widgets as { key: string; kind: string; value?: number }[];
    const byKey = (k: string) => widgets.find((w) => w.key === k);
    expect(byKey('scheduling.bot_appointments')?.value).toBe(1);
    expect(byKey('core.with_outcome')?.value).toBe(1);
    expect(byKey('scheduling.funnel')?.kind).toBe('funnel');
  });
});
