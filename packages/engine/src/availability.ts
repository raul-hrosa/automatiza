import type { BusinessHours } from '@rhrosa/contracts';
import { addDays, localDate, weekdayOf, zonedTimeToUtc } from './time.js';

/** Regras de agenda da empresa (TenantSettings + Tenant.timezone). */
export interface AvailabilityRules {
  businessHours: BusinessHours;
  slotIntervalMinutes: number;
  minLeadMinutes: number;
  bookingHorizonDays: number;
  timezone: string;
}

/** Agendamento não cancelado que ocupa a agenda. */
export interface BusyInterval {
  start: Date;
  end: Date;
}

const MINUTE = 60_000;

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  return h * 60 + m;
}

function fromMinutes(total: number): string {
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * Horários de início livres num dia local (spec 6, passos 1 a 5).
 * Uma consulta nunca atravessa o fim de um bloco (por exemplo, o almoço).
 */
export function slotsForDay(
  rules: AvailabilityRules,
  date: string,
  durationMinutes: number,
  now: Date,
  busy: BusyInterval[],
): Date[] {
  const blocks = rules.businessHours[weekdayOf(date)];
  const earliest = now.getTime() + rules.minLeadMinutes * MINUTE;
  const slots: Date[] = [];

  for (const block of blocks) {
    const end = toMinutes(block.end);
    for (
      let t = toMinutes(block.start);
      t + durationMinutes <= end;
      t += rules.slotIntervalMinutes
    ) {
      const start = zonedTimeToUtc(date, fromMinutes(t), rules.timezone);
      if (start.getTime() < earliest) continue;
      const finish = start.getTime() + durationMinutes * MINUTE;
      const overlaps = busy.some(
        (b) => start.getTime() < b.end.getTime() && b.start.getTime() < finish,
      );
      if (!overlaps) slots.push(start);
    }
  }
  return slots;
}

/** Dias locais com pelo menos um horário livre, de hoje até o horizonte (spec 6, passo 6). */
export function availableDays(
  rules: AvailabilityRules,
  durationMinutes: number,
  now: Date,
  busy: BusyInterval[],
  maxDays = 10,
): string[] {
  const today = localDate(now, rules.timezone);
  const days: string[] = [];
  for (let i = 0; i < rules.bookingHorizonDays && days.length < maxDays; i++) {
    const day = addDays(today, i);
    if (slotsForDay(rules, day, durationMinutes, now, busy).length > 0) days.push(day);
  }
  return days;
}

/** Intervalo UTC que cobre o horizonte de agendamento, para buscar os ocupados de uma vez. */
export function horizonRange(rules: AvailabilityRules, now: Date): { from: Date; to: Date } {
  const today = localDate(now, rules.timezone);
  return {
    from: zonedTimeToUtc(today, '00:00', rules.timezone),
    to: zonedTimeToUtc(addDays(today, rules.bookingHorizonDays + 1), '00:00', rules.timezone),
  };
}
