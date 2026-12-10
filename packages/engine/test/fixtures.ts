import {
  BUSINESS_TEMPLATES,
  DEFAULT_BOT_MESSAGES,
  type InboundInput,
  type ModuleKey,
} from '@rhrosa/contracts';
import {
  availableDays,
  slotsForDay,
  type AvailabilityRules,
  type BusyInterval,
} from '../src/availability.js';
import { step } from '../src/engine.js';
import type {
  ContactInfo,
  EngineDeps,
  FaqItem,
  FlowContext,
  ServiceInfo,
  StepResult,
  TenantInfo,
} from '../src/types.js';

/** Quinta-feira, 10/12/2026, 09:00 em São Paulo (spec 5.7). */
export const NOW = new Date('2026-12-10T12:00:00Z');
const clinic = BUSINESS_TEMPLATES.CLINIC;

export const RULES: AvailabilityRules = {
  businessHours: clinic.businessHours,
  slotIntervalMinutes: 30,
  minLeadMinutes: 120,
  bookingHorizonDays: 14,
  timezone: 'America/Sao_Paulo',
};

export const SERVICES: ServiceInfo[] = [
  { id: 's1', name: 'Clínica geral', durationMinutes: 30, price: '150.00' },
  { id: 's2', name: 'Dermatologia', durationMinutes: 40, price: null },
  { id: 's3', name: 'Cardiologia', durationMinutes: 40 },
];

export const FAQS: FaqItem[] = [
  ...clinic.faq.map((f, i) => ({ id: `f${i + 1}`, source: 'MANUAL' as const, ...f })),
  {
    id: 'auto-hours',
    title: 'Horário de funcionamento',
    answer: '',
    keywords: ['horario', 'abre', 'fecha'],
    source: 'AUTO_HOURS',
  },
];

export function tenant(modules: ModuleKey[] = ['scheduling', 'faq']): TenantInfo {
  return {
    name: 'Clínica Saúde',
    timezone: RULES.timezone,
    vocabulary: clinic.vocabulary,
    messages: DEFAULT_BOT_MESSAGES,
    businessHours: clinic.businessHours,
    modules,
  };
}

/** Agenda em memória com as mesmas regras do banco (sem sobreposição). */
export function fakeDeps(opts: { services?: ServiceInfo[]; faq?: FaqItem[] } = {}) {
  const services = opts.services ?? SERVICES;
  const busy: (BusyInterval & { id: string })[] = [];
  let raceOnce = false;
  const deps: EngineDeps = {
    catalog: {
      listServices: async () => services,
      listFaq: async () => opts.faq ?? FAQS,
    },
    availability: {
      listDays: async (s, now) => availableDays(RULES, s.durationMinutes, now, busy),
      listTimes: async (s, date, now) => slotsForDay(RULES, date, s.durationMinutes, now, busy),
    },
    booking: {
      book: async ({ startsAt, endsAt }) => {
        if (raceOnce) {
          raceOnce = false;
          busy.push({ id: 'race', start: startsAt, end: endsAt });
        }
        const clash = busy.some((b) => startsAt < b.end && b.start < endsAt);
        if (clash) return { ok: false, reason: 'SLOT_TAKEN' };
        const id = `a${busy.length + 1}`;
        busy.push({ id, start: startsAt, end: endsAt });
        return { ok: true, appointmentId: id };
      },
    },
  };
  return {
    deps,
    busy,
    /** Outra pessoa confirma o mesmo horário logo antes da próxima reserva. */
    simulateRace: () => (raceOnce = true),
  };
}

export const text = (t: string): InboundInput => ({ kind: 'text', text: t });
export const option = (optionId: string, title = 'x'): InboundInput => ({
  kind: 'option',
  optionId,
  title,
});

/** Conversa: guarda estado e contexto entre os passos, como o runner faria. */
export function conversation(
  opts: {
    modules?: ModuleKey[];
    contact?: ContactInfo;
    deps?: EngineDeps;
    context?: FlowContext;
  } = {},
) {
  const deps = opts.deps ?? fakeDeps().deps;
  let state = 'MAIN_MENU';
  let context: FlowContext = opts.context ?? {};
  const contact: ContactInfo = { ...opts.contact };
  return {
    get state() {
      return state;
    },
    get context() {
      return context;
    },
    async send(input: InboundInput, now = NOW): Promise<StepResult> {
      const result = await step({
        state,
        context,
        input,
        now,
        tenant: tenant(opts.modules),
        contact,
        deps,
      });
      state = result.state;
      context = result.context;
      for (const a of result.actions) if (a.type === 'SET_CONTACT_NAME') contact.name = a.name;
      return result;
    },
  };
}

/** Item/botão da última resposta pelo título. */
export function pick(result: StepResult, title: string): InboundInput {
  const reply = result.replies.at(-1)!;
  const options =
    reply.type === 'buttons' ? reply.buttons : reply.type === 'list' ? reply.items : [];
  const found = options.find((o) => o.title === title);
  if (!found) {
    throw new Error(
      `Opção "${title}" não encontrada em: ${options.map((o) => o.title).join(', ')}`,
    );
  }
  return option(found.id, found.title);
}

export function titles(result: StepResult): string[] {
  const reply = result.replies.at(-1)!;
  if (reply.type === 'buttons') return reply.buttons.map((b) => b.title);
  if (reply.type === 'list') return reply.items.map((i) => i.title);
  return [];
}
