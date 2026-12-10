import type { BusinessHours, Weekday } from '@rhrosa/contracts';
import { WEEKDAYS } from '@rhrosa/contracts';
import { containsKeyword, fit, normalize } from '../text.js';
import { OPTION, type Goto, type StateDef, type Turn } from '../framework.js';
import type { FaqItem, ServiceInfo } from '../types.js';

export const FAQ = {
  TOPIC_LIST: 'faq.TOPIC_LIST',
  ANSWER: 'faq.ANSWER',
  FREE_TEXT: 'faq.FREE_TEXT',
  NO_MATCH: 'faq.NO_MATCH',
} as const;

const OPT = { FREE: 'faq.free', LIST: 'faq.list' };
const DAY_PT: Record<Weekday, string> = {
  mon: 'Seg',
  tue: 'Ter',
  wed: 'Qua',
  thu: 'Qui',
  fri: 'Sex',
  sat: 'Sáb',
  sun: 'Dom',
};

const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export function servicesAnswer(services: ServiceInfo[]): string {
  if (services.length === 0) return 'No momento não há opções disponíveis.';
  return services
    .map((s) => {
      const price = s.price ? ` — ${money.format(Number(s.price))}` : '';
      return `• ${s.name} (${s.durationMinutes} min)${price}`;
    })
    .join('\n');
}

/** "Seg a Sex: 08:00–12:00 e 13:00–18:00", agrupando dias seguidos iguais. */
export function hoursAnswer(hours: BusinessHours): string {
  const describe = (d: Weekday) =>
    hours[d].length ? hours[d].map((r) => `${r.start}–${r.end}`).join(' e ') : 'fechado';
  const lines: string[] = [];
  let i = 0;
  while (i < WEEKDAYS.length) {
    const first = WEEKDAYS[i]!;
    let j = i;
    while (j + 1 < WEEKDAYS.length && describe(WEEKDAYS[j + 1]!) === describe(first)) j++;
    const label =
      i === j ? DAY_PT[first] : `${DAY_PT[first]} a ${DAY_PT[WEEKDAYS[j]!].toLowerCase()}`;
    lines.push(`${label}: ${describe(first)}`);
    i = j + 1;
  }
  return lines.join('\n');
}

async function answerText(turn: Turn, item: FaqItem): Promise<string> {
  if (item.source === 'AUTO_SERVICES') {
    return servicesAnswer(await turn.deps.catalog.listServices());
  }
  if (item.source === 'AUTO_HOURS') return hoursAnswer(turn.tenant.businessHours);
  return item.answer;
}

/** Item com a palavra-chave mais longa encontrada no texto (mais específica vence). */
export function matchFaq(items: FaqItem[], normalizedText: string): FaqItem | undefined {
  let best: { item: FaqItem; score: number } | undefined;
  for (const item of items) {
    for (const keyword of [...item.keywords, item.title]) {
      if (containsKeyword(normalizedText, keyword)) {
        const score = normalize(keyword).length;
        if (!best || score > best.score) best = { item, score };
      }
    }
  }
  return best?.item;
}

export async function answer(turn: Turn, item: FaqItem): Promise<Goto> {
  turn.actions.push({
    type: 'OUTCOME',
    moduleKey: 'faq',
    outcomeType: 'faq.answered',
    refId: item.id,
  });
  return { to: FAQ.ANSWER, prefix: fit(await answerText(turn, item), 900) };
}

async function freeText(turn: Turn, text: string, raw: string): Promise<Goto> {
  const item = matchFaq(await turn.deps.catalog.listFaq(), text);
  if (item) return answer(turn, item);
  turn.actions.push({
    type: 'OUTCOME',
    moduleKey: 'faq',
    outcomeType: 'faq.unanswered',
    data: { question: fit(raw, 500) },
  });
  return { to: FAQ.NO_MATCH };
}

export const faqStates: Record<string, StateDef> = {
  [FAQ.TOPIC_LIST]: {
    module: 'faq',
    async render(turn) {
      const items = (await turn.deps.catalog.listFaq()).slice(0, 9);
      if (items.length === 0) return { redirect: { to: FAQ.FREE_TEXT } };
      return {
        content: {
          type: 'list',
          text: 'Sobre o que você quer saber?',
          buttonLabel: 'Ver dúvidas',
          items: [
            ...items.map((i) => ({ id: `faq:${i.id}`, title: fit(i.title, 24) })),
            { id: OPT.FREE, title: 'Outra pergunta' },
          ],
        },
      };
    },
    async handle(turn, input) {
      if (input.optionId === OPT.FREE) return { to: FAQ.FREE_TEXT };
      const items = await turn.deps.catalog.listFaq();
      if (input.optionId?.startsWith('faq:')) {
        const item = items.find((i) => `faq:${i.id}` === input.optionId);
        return item ? answer(turn, item) : null;
      }
      if (input.text) {
        const item = matchFaq(items, input.text);
        if (item) return answer(turn, item);
      }
      return null;
    },
  },

  [FAQ.ANSWER]: {
    module: 'faq',
    async render() {
      return {
        content: {
          type: 'buttons',
          text: 'Posso ajudar com mais alguma coisa?',
          buttons: [
            { id: OPT.LIST, title: 'Outras dúvidas' },
            { id: OPTION.MENU, title: 'Menu' },
          ],
        },
      };
    },
    async handle(turn, input) {
      if (input.optionId === OPT.LIST) return { to: FAQ.TOPIC_LIST };
      // Uma nova pergunta digitada aqui é respondida direto.
      if (input.text && input.raw) {
        const item = matchFaq(await turn.deps.catalog.listFaq(), input.text);
        if (item) return answer(turn, item);
      }
      return null;
    },
  },

  [FAQ.FREE_TEXT]: {
    module: 'faq',
    async render() {
      return { content: { type: 'text', text: 'Escreva sua dúvida em poucas palavras.' } };
    },
    async handle(turn, input) {
      if (!input.text || !input.raw) return null;
      return freeText(turn, input.text, input.raw);
    },
  },

  [FAQ.NO_MATCH]: {
    module: 'faq',
    async render() {
      return {
        content: {
          type: 'buttons',
          text: 'Não encontrei uma resposta para isso. Quer falar com um atendente?',
          buttons: [
            { id: OPTION.HUMAN, title: 'Falar com atendente' },
            { id: OPTION.MENU, title: 'Menu' },
          ],
        },
      };
    },
    async handle(turn, input) {
      if (!input.text || !input.raw) return null;
      return freeText(turn, input.text, input.raw);
    },
  },
};

export function menuEntry() {
  return { id: 'menu.faq', title: 'Tirar dúvidas' };
}

export function matchesMenuKeyword(text: string): boolean {
  return ['duvida', 'duvidas', 'pergunta', 'informacao', 'informacoes'].some((k) =>
    ` ${text} `.includes(` ${k} `),
  );
}

/** Atalho do menu (spec 5.8): texto que bate com a FAQ responde direto. */
export async function shortcut(turn: Turn, text: string): Promise<Goto | null> {
  const item = matchFaq(await turn.deps.catalog.listFaq(), text);
  return item ? answer(turn, item) : null;
}
