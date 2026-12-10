import type { OutboundContent } from '@rhrosa/contracts';
import { fit } from './text.js';
import {
  makeTurn,
  OPTION,
  optionsOf,
  resolveInput,
  withPrefix,
  type Goto,
  type Resolved,
  type StateDef,
  type Turn,
} from './framework.js';
import * as faq from './modules/faq.js';
import * as scheduling from './modules/scheduling.js';
import {
  CORE_STATES,
  isTerminal,
  type FlowContext,
  type StepArgs,
  type StepResult,
} from './types.js';

const GOODBYE = 'Atendimento encerrado. Quando precisar, é só mandar uma mensagem. 👋';
const UNAVAILABLE = 'Essa opção não está mais disponível.';
const MAX_INVALID = 3;
const MAX_REDIRECTS = 5;

const COMMANDS = {
  menu: new Set(['menu', 'inicio', 'voltar', 'comecar', 'recomecar']),
  close: new Set(['sair', 'encerrar', 'tchau', 'finalizar']),
  human: new Set(['atendente', 'humano', 'falar com atendente', 'pessoa', 'atendimento humano']),
};

function menuOptions(turn: Turn) {
  const entries = turn.tenant.modules.map((m) =>
    m === 'scheduling' ? scheduling.menuEntry(turn) : faq.menuEntry(),
  );
  return [...entries, { id: OPTION.HUMAN, title: 'Falar com atendente' }];
}

const mainMenu: StateDef = {
  async render(turn) {
    const { ctx, tenant } = turn;
    let text: string;
    if (ctx.intro === 'handback') text = turn.t(tenant.messages.handback);
    else if (!ctx.greeted) {
      const welcome = turn.t(tenant.messages.welcome);
      text = ctx.intro === 'expired' ? `${turn.t(tenant.messages.expired)}\n\n${welcome}` : welcome;
    } else text = 'Como posso ajudar?';
    ctx.greeted = true;
    delete ctx.intro;

    const options = menuOptions(turn);
    const content: OutboundContent =
      options.length <= 3
        ? { type: 'buttons', text, buttons: options }
        : {
            type: 'list',
            text,
            buttonLabel: 'Ver opções',
            items: options.map((o) => ({ ...o, title: fit(o.title, 24) })),
          };
    return { content };
  },

  async handle(turn, input) {
    const enabled = new Set(turn.tenant.modules);
    if (enabled.has('scheduling')) {
      if (input.optionId === 'menu.scheduling')
        return { to: scheduling.SCHEDULING.SERVICE_SELECTION };
      if (input.text && scheduling.matchesMenuKeyword(input.text, turn)) {
        return { to: scheduling.SCHEDULING.SERVICE_SELECTION };
      }
    }
    if (enabled.has('faq')) {
      if (input.optionId === 'menu.faq') return { to: faq.FAQ.TOPIC_LIST };
      if (input.text) {
        const direct = await faq.shortcut(turn, input.text);
        if (direct) return direct;
        if (faq.matchesMenuKeyword(input.text)) return { to: faq.FAQ.TOPIC_LIST };
      }
    }
    // Primeira mensagem ("oi", "bom dia"): mostra o menu sem chamar de resposta inválida.
    if (!turn.ctx.greeted) return { to: CORE_STATES.MAIN_MENU };
    return null;
  },
};

const STATES: Record<string, StateDef> = {
  [CORE_STATES.MAIN_MENU]: mainMenu,
  ...scheduling.schedulingStates,
  ...faq.faqStates,
};

function globalCommand(turn: Turn, state: string, input: Resolved): Goto | null {
  const is = (id: string, words: Set<string>) =>
    input.optionId === id || (input.text !== undefined && words.has(input.text));
  if (is(OPTION.HUMAN, COMMANDS.human)) return { to: CORE_STATES.HUMAN_HANDOFF };
  if (is(OPTION.CLOSE, COMMANDS.close)) return { to: CORE_STATES.CLOSED };
  if (is(OPTION.MENU, COMMANDS.menu)) {
    if (state === scheduling.SCHEDULING.COMPLETED) turn.actions.push({ type: 'RESTART' });
    turn.ctx = { greeted: true };
    return { to: CORE_STATES.MAIN_MENU };
  }
  return null;
}

/** Desenha o estado de destino, seguindo redirecionamentos, e monta o resultado. */
async function arrive(turn: Turn, goto: Goto): Promise<StepResult> {
  let { to, prefix } = goto;

  if (to === CORE_STATES.HUMAN_HANDOFF) {
    turn.actions.push({ type: 'HANDOFF' });
    return finish(turn, to, [{ type: 'text', text: turn.t(turn.tenant.messages.handoff) }]);
  }
  if (to === CORE_STATES.CLOSED) {
    turn.actions.push({ type: 'CLOSE' });
    return finish(turn, to, [{ type: 'text', text: GOODBYE }]);
  }
  if (goto.replies) return finish(turn, to, goto.replies);

  for (let i = 0; i < MAX_REDIRECTS; i++) {
    const def = STATES[to];
    if (!def || (def.module && !turn.tenant.modules.includes(def.module))) {
      to = CORE_STATES.MAIN_MENU;
      prefix = UNAVAILABLE;
      continue;
    }
    const rendered = await def.render(turn);
    if ('content' in rendered) {
      return finish(turn, to, [withPrefix(rendered.content, prefix)]);
    }
    to = rendered.redirect.to;
    prefix = [prefix, rendered.redirect.prefix].filter(Boolean).join('\n\n') || undefined;
  }
  throw new Error(`Redirecionamentos demais a partir de ${goto.to}`);
}

function finish(turn: Turn, state: string, replies: OutboundContent[]): StepResult {
  const last = replies.at(-1);
  const options = last ? optionsOf(last) : undefined;
  const context: FlowContext = { ...turn.ctx, invalidCount: 0 };
  if (options) context.lastOptions = options;
  else delete context.lastOptions;
  return { state, context, replies, actions: turn.actions };
}

async function invalid(turn: Turn, state: string): Promise<StepResult> {
  const count = (turn.ctx.invalidCount ?? 0) + 1;
  if (count >= MAX_INVALID) {
    const result = finish(turn, state, [
      {
        type: 'buttons',
        text: turn.t(turn.tenant.messages.invalidOfferHuman),
        buttons: [
          { id: OPTION.HUMAN, title: 'Falar com atendente' },
          { id: OPTION.MENU, title: 'Menu' },
        ],
      },
    ]);
    // Mantém as opções do estado (para "2" continuar valendo) e conta de novo a partir daqui.
    result.context.lastOptions = turn.ctx.lastOptions ?? result.context.lastOptions;
    result.context.invalidCount = 0;
    return result;
  }
  const result = await arrive(turn, { to: state, prefix: turn.t(turn.tenant.messages.invalid) });
  result.context.invalidCount = count;
  return result;
}

/**
 * Um passo do fluxo: estado + entrada → novo estado, respostas e ações.
 * Não acessa banco nem rede: tudo vem por `deps` (spec 5.1).
 */
export async function step(args: StepArgs): Promise<StepResult> {
  const turn = makeTurn({ ...args, ctx: args.context });
  const state = args.state;

  if (isTerminal(state)) {
    return { state, context: turn.ctx, replies: [], actions: [] };
  }

  // Estado desconhecido ou de módulo desligado: volta ao menu com aviso (spec 5.0).
  const def = STATES[state];
  if (!def || (def.module && !args.tenant.modules.includes(def.module))) {
    turn.ctx = { greeted: true };
    return arrive(turn, { to: CORE_STATES.MAIN_MENU, prefix: UNAVAILABLE });
  }

  const input = resolveInput(args.input, turn.ctx);
  const goto = globalCommand(turn, state, input) ?? (await def.handle(turn, input));
  if (!goto) return invalid(turn, state);
  return arrive(turn, goto);
}

/** Menu enviado quando o atendente devolve a conversa ao bot (spec 5.5). */
export async function handback(args: Omit<StepArgs, 'input' | 'state' | 'context'>) {
  const turn = makeTurn({ ...args, ctx: { intro: 'handback' } });
  return arrive(turn, { to: CORE_STATES.MAIN_MENU });
}

/** Contexto de uma execução nova. `expired`: a anterior expirou por inatividade. */
export function initialContext(reason?: 'expired'): FlowContext {
  return reason ? { intro: reason } : {};
}

export const INITIAL_STATE = CORE_STATES.MAIN_MENU;
