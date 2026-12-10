import type { InboundInput, ModuleKey, OutboundContent } from '@rhrosa/contracts';
import { fillTemplate } from '@rhrosa/contracts';
import { normalize } from './text.js';
import type {
  ContactInfo,
  EngineDeps,
  FlowAction,
  FlowContext,
  MenuOption,
  TenantInfo,
} from './types.js';

/** Tudo o que um estado recebe. `ctx` e `actions` são mutáveis durante o passo. */
export interface Turn {
  tenant: TenantInfo;
  contact: ContactInfo;
  deps: EngineDeps;
  now: Date;
  ctx: FlowContext;
  actions: FlowAction[];
  /** Texto com o vocabulário da empresa aplicado. */
  t(template: string): string;
}

/** Entrada já interpretada: opção reconhecida e/ou texto normalizado. */
export interface Resolved {
  optionId?: string;
  text?: string;
  raw?: string;
}

/** Para onde ir depois de tratar uma entrada. */
export interface Goto {
  to: string;
  /** Texto colocado antes do conteúdo do próximo estado, no mesmo balão. */
  prefix?: string;
  /** Respostas prontas: o próximo estado não é desenhado (estados finais). */
  replies?: OutboundContent[];
}

export type Rendered = { content: OutboundContent } | { redirect: Goto };

export interface StateDef {
  module?: ModuleKey;
  render(turn: Turn): Promise<Rendered>;
  /** null = entrada inválida neste estado. */
  handle(turn: Turn, input: Resolved): Promise<Goto | null>;
}

export const OPTION = {
  MENU: 'core.menu',
  HUMAN: 'core.human',
  CLOSE: 'core.close',
} as const;

/** Opções aceitas mesmo fora da última mensagem: são sempre seguras. */
export const GLOBAL_OPTIONS = new Set<string>(Object.values(OPTION));

export function makeTurn(base: Omit<Turn, 't' | 'actions' | 'ctx'> & { ctx: FlowContext }): Turn {
  const v = base.tenant.vocabulary;
  const values = {
    tenantName: base.tenant.name,
    customer: v.customer,
    service: v.service,
    services: v.services,
    appointment: v.appointment,
  };
  return {
    ...base,
    ctx: structuredClone(base.ctx),
    actions: [],
    t: (template) => fillTemplate(template, values),
  };
}

/**
 * Ordem da spec 5.4: ID de opção, número da última lista, depois texto.
 * Clique em opção que não está na última mensagem é tratado como texto do título.
 */
export function resolveInput(input: InboundInput, ctx: FlowContext): Resolved {
  const options = ctx.lastOptions ?? [];
  if (input.kind === 'option') {
    if (GLOBAL_OPTIONS.has(input.optionId) || options.some((o) => o.id === input.optionId)) {
      return { optionId: input.optionId };
    }
    return { text: normalize(input.title), raw: input.title };
  }
  const text = normalize(input.text);
  const number = /^\d{1,2}$/.test(text) ? Number(text) : NaN;
  if (number >= 1 && number <= options.length) {
    return { optionId: options[number - 1]!.id };
  }
  const byTitle = options.find((o) => normalize(o.title) === text);
  if (byTitle) return { optionId: byTitle.id };
  return { text, raw: input.text.trim() };
}

export function optionsOf(content: OutboundContent): MenuOption[] | undefined {
  if (content.type === 'buttons') return content.buttons.map(({ id, title }) => ({ id, title }));
  if (content.type === 'list') return content.items.map(({ id, title }) => ({ id, title }));
  return undefined;
}

/** Junta um aviso ao conteúdo no mesmo balão (spec 5.9). */
export function withPrefix(content: OutboundContent, prefix?: string): OutboundContent {
  if (!prefix) return content;
  const text = `${prefix}\n\n${content.text}`;
  return { ...content, text: text.length <= 1024 ? text : content.text };
}
