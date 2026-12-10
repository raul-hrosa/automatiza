import type {
  BotMessages,
  BusinessHours,
  InboundInput,
  ModuleKey,
  OutboundContent,
  OutcomeType,
  Vocabulary,
} from '@rhrosa/contracts';

/** O que o motor sabe da empresa. Montado pelo runner a partir de Tenant, TenantSettings e TenantModule. */
export interface TenantInfo {
  name: string;
  timezone: string;
  vocabulary: Vocabulary;
  messages: BotMessages;
  businessHours: BusinessHours;
  /** Módulos ligados, na ordem do menu. */
  modules: ModuleKey[];
}

export interface ContactInfo {
  name?: string | null;
}

export interface ServiceInfo {
  id: string;
  name: string;
  description?: string | null;
  durationMinutes: number;
  /** Valor em reais, como texto decimal ("250.00"), ou nulo. */
  price?: string | null;
}

export interface FaqItem {
  id: string;
  title: string;
  answer: string;
  keywords: string[];
  source: 'MANUAL' | 'AUTO_SERVICES' | 'AUTO_HOURS';
}

/** Leitura do catálogo da empresa: só itens ativos, já ordenados. */
export interface CatalogPort {
  listServices(): Promise<ServiceInfo[]>;
  listFaq(): Promise<FaqItem[]>;
}

export interface AvailabilityPort {
  /** Dias locais 'YYYY-MM-DD' com vaga para o serviço (até 10). */
  listDays(service: ServiceInfo, now: Date): Promise<string[]>;
  /** Horários de início livres no dia. */
  listTimes(service: ServiceInfo, date: string, now: Date): Promise<Date[]>;
}

export type BookingResult =
  { ok: true; appointmentId: string } | { ok: false; reason: 'SLOT_TAKEN' | 'SLOT_INVALID' };

/** Cria o agendamento revalidando o horário na mesma transação do runner (spec 5.6). */
export interface BookingPort {
  book(request: {
    serviceId: string;
    startsAt: Date;
    endsAt: Date;
    customerName: string;
  }): Promise<BookingResult>;
}

export interface EngineDeps {
  catalog: CatalogPort;
  availability: AvailabilityPort;
  booking: BookingPort;
}

export interface MenuOption {
  id: string;
  title: string;
}

/** Estado da conversa guardado em AutomationExecution.context. Só dados serializáveis em JSON. */
export interface FlowContext {
  /** Opções da última mensagem enviada: permitem responder "2" e barram cliques em mensagens antigas. */
  lastOptions?: MenuOption[];
  invalidCount?: number;
  greeted?: boolean;
  /** Motivo do início da execução, mostrado na primeira mensagem do menu. */
  intro?: 'expired' | 'handback';
  notice?: string;
  scheduling?: {
    serviceId?: string;
    date?: string;
    startsAt?: string;
    customerName?: string;
    timePage?: number;
  };
}

export type FlowAction =
  | { type: 'HANDOFF' }
  | { type: 'CLOSE' }
  /** Encerra a execução atual como concluída e começa outra (usado depois de COMPLETED). */
  | { type: 'RESTART' }
  | { type: 'SET_CONTACT_NAME'; name: string }
  | {
      type: 'OUTCOME';
      moduleKey: ModuleKey;
      outcomeType: OutcomeType;
      refId?: string;
      data?: Record<string, string>;
    };

export interface StepArgs {
  state: string;
  context: FlowContext;
  input: InboundInput;
  now: Date;
  tenant: TenantInfo;
  contact: ContactInfo;
  deps: EngineDeps;
}

export interface StepResult {
  state: string;
  context: FlowContext;
  replies: OutboundContent[];
  actions: FlowAction[];
}

export const CORE_STATES = {
  MAIN_MENU: 'MAIN_MENU',
  HUMAN_HANDOFF: 'HUMAN_HANDOFF',
  CLOSED: 'CLOSED',
} as const;

/** Estados em que o bot não responde mais nada. */
export function isTerminal(state: string): boolean {
  return state === CORE_STATES.HUMAN_HANDOFF || state === CORE_STATES.CLOSED;
}
