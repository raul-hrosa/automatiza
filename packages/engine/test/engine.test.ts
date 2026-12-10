import { describe, expect, it } from 'vitest';
import { step } from '../src/engine.js';
import { conversation, fakeDeps, NOW, option, pick, tenant, text, titles } from './fixtures.js';

describe('exemplo da spec 5.7: agendamento completo', () => {
  it('agenda Dermatologia na sexta às 10:30 em 7 balões', async () => {
    const { deps, busy } = fakeDeps();
    const c = conversation({ deps });
    const bubbles: string[] = [];
    const say = async (input: Parameters<typeof c.send>[0]) => {
      const r = await c.send(input);
      bubbles.push(...r.replies.map((x) => x.text));
      return r;
    };

    let r = await say(text('oi'));
    expect(r.replies[0]!.text).toBe('Olá! Seja bem-vindo à Clínica Saúde. Como posso ajudar?');
    expect(titles(r)).toEqual(['Agendar consulta', 'Tirar dúvidas', 'Falar com atendente']);
    expect(r.replies[0]!.type).toBe('buttons');

    r = await say(pick(r, 'Agendar consulta'));
    expect(r.replies[0]!.text).toBe('Qual especialidade você deseja?');
    expect(titles(r)).toEqual(['Clínica geral', 'Dermatologia', 'Cardiologia']);

    r = await say(text('2'));
    expect(r.state).toBe('scheduling.DATE_SELECTION');
    expect(titles(r).slice(0, 3)).toEqual(['Qui, 10/12', 'Sex, 11/12', 'Seg, 14/12']);

    r = await say(pick(r, 'Sex, 11/12'));
    expect(r.replies[0]!.text).toBe('Horários disponíveis em sex, 11/12:');
    expect(titles(r)).toContain('10:30');

    r = await say(pick(r, '10:30'));
    expect(r.replies[0]!.text).toBe('Qual o nome do paciente?');

    r = await say(text('Maria Souza'));
    expect(r.actions).toContainEqual({ type: 'SET_CONTACT_NAME', name: 'Maria Souza' });
    expect(r.replies[0]!.text).toBe(
      'Confirma o agendamento?\n*Dermatologia*, sexta-feira 11/12/2026 às 10:30, em nome de Maria Souza.',
    );

    r = await say(pick(r, 'Confirmar'));
    expect(r.state).toBe('scheduling.COMPLETED');
    expect(r.replies[0]!.text).toBe(
      'Agendamento confirmado! ✅ Te esperamos sex, 11/12, às 10:30.',
    );
    expect(r.actions).toContainEqual({
      type: 'OUTCOME',
      moduleKey: 'scheduling',
      outcomeType: 'appointment.created',
      refId: 'a1',
    });
    expect(busy[0]!.start.toISOString()).toBe('2026-12-11T13:30:00.000Z');
    expect(busy[0]!.end.toISOString()).toBe('2026-12-11T14:10:00.000Z');
    expect(bubbles).toHaveLength(7);
  });

  it('pula o nome quando o contato já tem nome', async () => {
    const c = conversation({ contact: { name: 'João' } });
    let r = await c.send(text('agendar'));
    r = await c.send(pick(r, 'Clínica geral'));
    r = await c.send(pick(r, 'Sex, 11/12'));
    r = await c.send(pick(r, '09:00'));
    expect(r.state).toBe('scheduling.CONFIRMATION');
    expect(r.replies[0]!.text).toContain('em nome de João');
  });

  it('horário ocupado na confirmação volta à lista de horários atualizada', async () => {
    const fake = fakeDeps();
    const c = conversation({ deps: fake.deps, contact: { name: 'Ana' } });
    let r = await c.send(text('marcar'));
    r = await c.send(pick(r, 'Clínica geral'));
    r = await c.send(pick(r, 'Sex, 11/12'));
    r = await c.send(pick(r, '09:00'));
    fake.simulateRace();
    r = await c.send(pick(r, 'Confirmar'));
    expect(r.state).toBe('scheduling.TIME_SELECTION');
    expect(r.replies[0]!.text).toMatch(/^Esse horário acabou de ser preenchido/);
    expect(titles(r)).not.toContain('09:00');
    expect(r.actions).toEqual([]);
  });

  it('"Trocar horário" volta para os dias; "Cancelar" volta ao menu', async () => {
    const c = conversation({ contact: { name: 'Ana' } });
    let r = await c.send(text('agendar'));
    r = await c.send(pick(r, 'Clínica geral'));
    r = await c.send(pick(r, 'Sex, 11/12'));
    r = await c.send(pick(r, '09:00'));
    r = await c.send(pick(r, 'Trocar horário'));
    expect(r.state).toBe('scheduling.DATE_SELECTION');
    r = await c.send(pick(r, 'Seg, 14/12'));
    await c.send(pick(r, '13:00'));
    r = await c.send(text('não'));
    expect(r.state).toBe('MAIN_MENU');
    expect(r.replies[0]!.text).toMatch(/^Tudo bem, a consulta não foi agendada/);
  });

  it('pagina horários com "Ver mais horários"', async () => {
    const c = conversation({ contact: { name: 'Ana' } });
    let r = await c.send(text('agendar'));
    r = await c.send(pick(r, 'Clínica geral'));
    r = await c.send(pick(r, 'Sex, 11/12'));
    expect(titles(r)).toHaveLength(10);
    expect(titles(r).at(-1)).toBe('Ver mais horários');
    r = await c.send(pick(r, 'Ver mais horários'));
    // Primeira página: 08:00–11:30 e 13:00 (9 horários); a segunda começa em 13:30.
    expect(titles(r)[0]).toBe('13:30');
  });

  it('depois de concluir, "Menu" reinicia a execução e "Encerrar" fecha', async () => {
    const c = conversation({ contact: { name: 'Ana' } });
    let r = await c.send(text('agendar'));
    r = await c.send(pick(r, 'Clínica geral'));
    r = await c.send(pick(r, 'Sex, 11/12'));
    r = await c.send(pick(r, '09:00'));
    r = await c.send(pick(r, 'Confirmar'));
    const done = r;
    r = await c.send(pick(done, 'Menu'));
    expect(r.actions).toEqual([{ type: 'RESTART' }]);
    expect(r.state).toBe('MAIN_MENU');
    expect(r.replies[0]!.text).toBe('Como posso ajudar?');

    const c2 = conversation({ contact: { name: 'Ana' } });
    let s = await c2.send(text('agendar'));
    s = await c2.send(pick(s, 'Clínica geral'));
    s = await c2.send(pick(s, 'Sex, 11/12'));
    s = await c2.send(pick(s, '09:30'));
    s = await c2.send(pick(s, 'Confirmar'));
    s = await c2.send(pick(s, 'Encerrar'));
    expect(s.state).toBe('CLOSED');
    expect(s.actions).toEqual([{ type: 'CLOSE' }]);
  });
});

describe('interpretação da entrada (5.4)', () => {
  it('aceita o nome do serviço sem acento nem maiúsculas', async () => {
    const c = conversation();
    await c.send(text('agendar'));
    const r = await c.send(text('CLINICA GERAL'));
    expect(r.state).toBe('scheduling.DATE_SELECTION');
  });

  it('recusa clique em opção de mensagem antiga', async () => {
    const c = conversation();
    const menu = await c.send(text('oi'));
    await c.send(pick(menu, 'Agendar consulta'));
    const r = await c.send(option('day:2026-12-11', 'Sex, 11/12'));
    expect(r.state).toBe('scheduling.SERVICE_SELECTION');
    expect(r.replies[0]!.text).toMatch(/^Não entendi/);
  });

  it('número fora da lista é resposta inválida', async () => {
    const c = conversation();
    await c.send(text('agendar'));
    const r = await c.send(text('7'));
    expect(r.replies[0]!.text).toMatch(/^Não entendi/);
  });
});

describe('regras transversais (5.5)', () => {
  it('na terceira resposta inválida seguida oferece atendente', async () => {
    const c = conversation();
    await c.send(text('oi'));
    let r = await c.send(text('blablabla'));
    expect(r.replies[0]!.text).toMatch(/^Não entendi/);
    expect(r.context.invalidCount).toBe(1);
    r = await c.send(text('xyz'));
    expect(r.context.invalidCount).toBe(2);
    r = await c.send(text('???'));
    expect(r.replies[0]!.text).toBe('Ainda não consegui entender. Quer falar com um atendente?');
    expect(titles(r)).toEqual(['Falar com atendente', 'Menu']);
    // As opções do menu continuam valendo por número.
    r = await c.send(text('1'));
    expect(r.state).toBe('scheduling.SERVICE_SELECTION');
  });

  it('comandos globais funcionam em qualquer estado', async () => {
    const c = conversation();
    await c.send(text('agendar'));
    let r = await c.send(text('Menu'));
    expect(r.state).toBe('MAIN_MENU');
    r = await c.send(text('atendente'));
    expect(r.state).toBe('HUMAN_HANDOFF');
    expect(r.actions).toEqual([{ type: 'HANDOFF' }]);
    expect(r.replies[0]!.text).toBe('Certo! Um atendente vai falar com você em breve.');
    r = await c.send(text('oi?'));
    expect(r.replies).toEqual([]);
  });

  it('"sair" encerra a conversa', async () => {
    const c = conversation();
    const r = await c.send(text('sair'));
    expect(r.state).toBe('CLOSED');
    expect(r.actions).toEqual([{ type: 'CLOSE' }]);
  });

  it('execução expirada recomeça com aviso no mesmo balão do menu', async () => {
    const c = conversation({ context: { intro: 'expired' } });
    const r = await c.send(text('oi'));
    expect(r.replies).toHaveLength(1);
    expect(r.replies[0]!.text).toBe(
      'Faz um tempo que não conversamos. Vamos recomeçar?\n\nOlá! Seja bem-vindo à Clínica Saúde. Como posso ajudar?',
    );
  });

  it('execução expirada com pedido direto vai direto ao pedido', async () => {
    const c = conversation({ context: { intro: 'expired' } });
    const r = await c.send(text('quero agendar'));
    expect(r.state).toBe('scheduling.SERVICE_SELECTION');
  });

  it('módulo desligado no meio da conversa volta ao menu com aviso', async () => {
    const { deps } = fakeDeps();
    const r = await step({
      state: 'scheduling.TIME_SELECTION',
      context: { scheduling: { serviceId: 's1', date: '2026-12-11' } },
      input: text('09:00'),
      now: NOW,
      tenant: tenant(['faq']),
      contact: {},
      deps,
    });
    expect(r.state).toBe('MAIN_MENU');
    expect(r.replies[0]!.text).toMatch(/^Essa opção não está mais disponível/);
    expect(titles(r)).toEqual(['Tirar dúvidas', 'Falar com atendente']);
  });

  it('sem serviços cadastrados, avisa e volta ao menu', async () => {
    const c = conversation({ deps: fakeDeps({ services: [] }).deps });
    await c.send(text('oi'));
    const r = await c.send(text('agendar'));
    expect(r.state).toBe('MAIN_MENU');
    expect(r.replies[0]!.text).toMatch(/^No momento não há especialidades/);
  });

  it('não altera o contexto recebido (função pura)', async () => {
    const context = { greeted: true };
    const { deps } = fakeDeps();
    await step({
      state: 'MAIN_MENU',
      context,
      input: text('agendar'),
      now: NOW,
      tenant: tenant(),
      contact: {},
      deps,
    });
    expect(context).toEqual({ greeted: true });
  });
});

describe('módulo Perguntas frequentes (5.8)', () => {
  it('atalho do menu: "qual o endereço?" responde direto', async () => {
    const c = conversation();
    const r = await c.send(text('Qual o endereço?'));
    expect(r.state).toBe('faq.ANSWER');
    expect(r.replies[0]!.text).toMatch(/^Estamos na Rua Exemplo/);
    expect(r.replies[0]!.text).toMatch(/Posso ajudar com mais alguma coisa\?$/);
    expect(r.actions).toEqual([
      { type: 'OUTCOME', moduleKey: 'faq', outcomeType: 'faq.answered', refId: 'f1' },
    ]);
  });

  it('lista de dúvidas e resposta automática de horário', async () => {
    const c = conversation();
    let r = await c.send(text('oi'));
    r = await c.send(pick(r, 'Tirar dúvidas'));
    expect(titles(r)).toEqual([
      'Endereço',
      'Formas de pagamento',
      'Convênios',
      'Horário de funcionamento',
      'Outra pergunta',
    ]);
    r = await c.send(pick(r, 'Horário de funcionamento'));
    expect(r.replies[0]!.text).toContain('Seg a sex: 08:00–12:00 e 13:00–18:00');
    expect(r.replies[0]!.text).toContain('Sáb a dom: fechado');
  });

  it('pergunta sem resposta grava faq.unanswered e oferece atendente', async () => {
    const c = conversation();
    let r = await c.send(text('dúvida'));
    r = await c.send(pick(r, 'Outra pergunta'));
    expect(r.state).toBe('faq.FREE_TEXT');
    r = await c.send(text('Vocês fazem exame de vista?'));
    expect(r.state).toBe('faq.NO_MATCH');
    expect(r.actions).toEqual([
      {
        type: 'OUTCOME',
        moduleKey: 'faq',
        outcomeType: 'faq.unanswered',
        data: { question: 'Vocês fazem exame de vista?' },
      },
    ]);
    r = await c.send(pick(r, 'Falar com atendente'));
    expect(r.state).toBe('HUMAN_HANDOFF');
  });

  it('palavra-chave mais específica vence', async () => {
    const c = conversation();
    const r = await c.send(text('aceita cartão do plano de saúde?'));
    expect(r.actions[0]).toMatchObject({ refId: 'f3' });
  });
});

describe('vocabulário por ramo', () => {
  it('menu com mais de 3 opções vira lista', async () => {
    const t = tenant();
    const r = await step({
      state: 'MAIN_MENU',
      context: {},
      input: text('oi'),
      now: NOW,
      tenant: { ...t, modules: ['scheduling', 'faq', 'faq' as never] },
      contact: {},
      deps: fakeDeps().deps,
    });
    expect(r.replies[0]!.type).toBe('list');
  });
});
