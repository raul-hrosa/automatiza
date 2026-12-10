import { formatDayLong, formatDayShort, formatTime } from '../time.js';
import { capitalize, fit, normalize } from '../text.js';
import type { Goto, StateDef, Turn } from '../framework.js';
import type { ServiceInfo } from '../types.js';

export const SCHEDULING = {
  SERVICE_SELECTION: 'scheduling.SERVICE_SELECTION',
  DATE_SELECTION: 'scheduling.DATE_SELECTION',
  TIME_SELECTION: 'scheduling.TIME_SELECTION',
  CUSTOMER_NAME: 'scheduling.CUSTOMER_NAME',
  CONFIRMATION: 'scheduling.CONFIRMATION',
  COMPLETED: 'scheduling.COMPLETED',
} as const;

const OPT = {
  MORE_TIMES: 'scheduling.more_times',
  CONFIRM: 'scheduling.confirm',
  CHANGE: 'scheduling.change',
  CANCEL: 'scheduling.cancel',
  DONE_MENU: 'scheduling.done_menu',
  DONE_CLOSE: 'scheduling.done_close',
};

const PAGE = 9;
const YES = new Set(['sim', 's', 'confirmo', 'confirmar', 'ok', 'pode', 'isso']);
const NO = new Set(['nao', 'n', 'cancelar', 'cancela']);
const NAME = /^[\p{L}][\p{L}\s.'-]{1,79}$/u;

function sched(turn: Turn) {
  return (turn.ctx.scheduling ??= {});
}

async function currentService(turn: Turn): Promise<ServiceInfo | undefined> {
  const id = turn.ctx.scheduling?.serviceId;
  if (!id) return undefined;
  return (await turn.deps.catalog.listServices()).find((s) => s.id === id);
}

function serviceGone(turn: Turn): Goto {
  turn.ctx.scheduling = {};
  return {
    to: SCHEDULING.SERVICE_SELECTION,
    prefix: turn.t('Essa {service} não está mais disponível.'),
  };
}

export function menuEntry(turn: Turn) {
  return { id: 'menu.scheduling', title: fit(capitalize(turn.t('agendar {appointment}')), 20) };
}

export function matchesMenuKeyword(text: string, turn: Turn): boolean {
  return ['agendar', 'marcar', 'agenda', normalize(turn.tenant.vocabulary.appointment)].some((k) =>
    ` ${text} `.includes(` ${k} `),
  );
}

export const schedulingStates: Record<string, StateDef> = {
  [SCHEDULING.SERVICE_SELECTION]: {
    module: 'scheduling',
    async render(turn) {
      const services = (await turn.deps.catalog.listServices()).slice(0, 10);
      if (services.length === 0) {
        return {
          redirect: {
            to: 'MAIN_MENU',
            prefix: turn.t('No momento não há {services} disponíveis para agendamento.'),
          },
        };
      }
      return {
        content: {
          type: 'list',
          text: turn.t('Qual {service} você deseja?'),
          buttonLabel: fit(turn.t('Ver {services}'), 20),
          items: services.map((s) => ({
            id: `svc:${s.id}`,
            title: fit(s.name, 24),
            description: fit(`${s.durationMinutes} min`, 72),
          })),
        },
      };
    },
    async handle(turn, input) {
      const services = await turn.deps.catalog.listServices();
      let service: ServiceInfo | undefined;
      if (input.optionId?.startsWith('svc:')) {
        service = services.find((s) => `svc:${s.id}` === input.optionId);
      } else if (input.text) {
        const text = input.text;
        service =
          services.find((s) => normalize(s.name) === text) ??
          services.find((s) => text.length >= 4 && normalize(s.name).includes(text));
      }
      if (!service) return null;
      turn.ctx.scheduling = { serviceId: service.id };
      return { to: SCHEDULING.DATE_SELECTION };
    },
  },

  [SCHEDULING.DATE_SELECTION]: {
    module: 'scheduling',
    async render(turn) {
      const service = await currentService(turn);
      if (!service) return { redirect: serviceGone(turn) };
      const days = await turn.deps.availability.listDays(service, turn.now);
      if (days.length === 0) {
        return {
          redirect: {
            to: SCHEDULING.SERVICE_SELECTION,
            prefix: turn.t(
              `Não há horários livres para ${service.name} nos próximos dias. Escolha outra {service}:`,
            ),
          },
        };
      }
      return {
        content: {
          type: 'list',
          text: `Dias com horários disponíveis para ${service.name}:`,
          buttonLabel: 'Ver dias',
          items: days.slice(0, 10).map((d) => ({ id: `day:${d}`, title: formatDayShort(d) })),
        },
      };
    },
    async handle(turn, input) {
      if (!input.optionId?.startsWith('day:')) return null;
      const s = sched(turn);
      s.date = input.optionId.slice(4);
      s.timePage = 0;
      delete s.startsAt;
      return { to: SCHEDULING.TIME_SELECTION };
    },
  },

  [SCHEDULING.TIME_SELECTION]: {
    module: 'scheduling',
    async render(turn) {
      const service = await currentService(turn);
      if (!service) return { redirect: serviceGone(turn) };
      const s = sched(turn);
      const date = s.date!;
      const times = await turn.deps.availability.listTimes(service, date, turn.now);
      if (times.length === 0) {
        return {
          redirect: {
            to: SCHEDULING.DATE_SELECTION,
            prefix: 'Os horários desse dia acabaram de ser preenchidos.',
          },
        };
      }
      let start = (s.timePage ?? 0) * PAGE;
      if (start >= times.length) start = s.timePage = 0;
      const remaining = times.length - start;
      const page = remaining > 10 ? times.slice(start, start + PAGE) : times.slice(start);
      const items = page.map((t) => ({
        id: `time:${t.toISOString()}`,
        title: formatTime(t, turn.tenant.timezone),
      }));
      if (remaining > 10) items.push({ id: OPT.MORE_TIMES, title: 'Ver mais horários' });
      return {
        content: {
          type: 'list',
          text: `Horários disponíveis em ${formatDayShort(date).toLowerCase()}:`,
          buttonLabel: 'Ver horários',
          items,
        },
      };
    },
    async handle(turn, input) {
      const s = sched(turn);
      if (input.optionId === OPT.MORE_TIMES) {
        s.timePage = (s.timePage ?? 0) + 1;
        return { to: SCHEDULING.TIME_SELECTION };
      }
      if (!input.optionId?.startsWith('time:')) return null;
      s.startsAt = input.optionId.slice(5);
      const known = turn.contact.name?.trim();
      if (known) {
        s.customerName = known;
        return { to: SCHEDULING.CONFIRMATION };
      }
      return { to: SCHEDULING.CUSTOMER_NAME };
    },
  },

  [SCHEDULING.CUSTOMER_NAME]: {
    module: 'scheduling',
    async render(turn) {
      return { content: { type: 'text', text: turn.t('Qual o nome do {customer}?') } };
    },
    async handle(turn, input) {
      const name = input.raw?.replace(/\s+/g, ' ').trim();
      if (input.optionId || !name || !NAME.test(name)) return null;
      sched(turn).customerName = name;
      turn.actions.push({ type: 'SET_CONTACT_NAME', name });
      return { to: SCHEDULING.CONFIRMATION };
    },
  },

  [SCHEDULING.CONFIRMATION]: {
    module: 'scheduling',
    async render(turn) {
      const service = await currentService(turn);
      if (!service) return { redirect: serviceGone(turn) };
      const s = sched(turn);
      const startsAt = new Date(s.startsAt!);
      return {
        content: {
          type: 'buttons',
          text:
            `Confirma o agendamento?\n*${service.name}*, ${formatDayLong(s.date!)} às ` +
            `${formatTime(startsAt, turn.tenant.timezone)}, em nome de ${s.customerName}.`,
          buttons: [
            { id: OPT.CONFIRM, title: 'Confirmar' },
            { id: OPT.CHANGE, title: 'Trocar horário' },
            { id: OPT.CANCEL, title: 'Cancelar' },
          ],
        },
      };
    },
    async handle(turn, input) {
      const s = sched(turn);
      const yes = input.optionId === OPT.CONFIRM || (input.text && YES.has(input.text));
      const no = input.optionId === OPT.CANCEL || (input.text && NO.has(input.text));
      if (input.optionId === OPT.CHANGE) {
        delete s.startsAt;
        return { to: SCHEDULING.DATE_SELECTION };
      }
      if (no) {
        turn.ctx.scheduling = {};
        return { to: 'MAIN_MENU', prefix: turn.t('Tudo bem, a {appointment} não foi agendada.') };
      }
      if (!yes) return null;

      const service = await currentService(turn);
      if (!service) return serviceGone(turn);
      const startsAt = new Date(s.startsAt!);
      const result = await turn.deps.booking.book({
        serviceId: service.id,
        startsAt,
        endsAt: new Date(startsAt.getTime() + service.durationMinutes * 60_000),
        customerName: s.customerName!,
      });
      if (!result.ok) {
        delete s.startsAt;
        s.timePage = 0;
        return {
          to: SCHEDULING.TIME_SELECTION,
          prefix: 'Esse horário acabou de ser preenchido. Escolha outro:',
        };
      }
      turn.actions.push({
        type: 'OUTCOME',
        moduleKey: 'scheduling',
        outcomeType: 'appointment.created',
        refId: result.appointmentId,
      });
      return { to: SCHEDULING.COMPLETED };
    },
  },

  [SCHEDULING.COMPLETED]: {
    module: 'scheduling',
    async render(turn) {
      const s = sched(turn);
      const when = `${formatDayShort(s.date!).toLowerCase()}, às ${formatTime(new Date(s.startsAt!), turn.tenant.timezone)}`;
      return {
        content: {
          type: 'buttons',
          text: `Agendamento confirmado! ✅ Te esperamos ${when}.`,
          buttons: [
            { id: OPT.DONE_MENU, title: 'Menu' },
            { id: OPT.DONE_CLOSE, title: 'Encerrar' },
          ],
        },
      };
    },
    async handle(turn, input) {
      if (input.optionId === OPT.DONE_MENU) {
        turn.actions.push({ type: 'RESTART' });
        turn.ctx = { greeted: true };
        return { to: 'MAIN_MENU' };
      }
      if (input.optionId === OPT.DONE_CLOSE) return { to: 'CLOSED' };
      return null;
    },
  },
};
