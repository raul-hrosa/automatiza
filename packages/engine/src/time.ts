/**
 * Datas no fuso do tenant sem dependências externas (Intl do Node).
 * Datas locais são strings 'YYYY-MM-DD'; instantes são Date em UTC.
 */
import type { Weekday } from '@rhrosa/contracts';

const WEEKDAY_KEYS: Weekday[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const SHORT_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const LONG_PT = [
  'domingo',
  'segunda-feira',
  'terça-feira',
  'quarta-feira',
  'quinta-feira',
  'sexta-feira',
  'sábado',
];

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string) {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

export function localParts(instant: Date, timeZone: string): LocalParts {
  const p = Object.fromEntries(
    formatter(timeZone)
      .formatToParts(instant)
      .map((x) => [x.type, x.value]),
  );
  return {
    year: Number(p['year']),
    month: Number(p['month']),
    day: Number(p['day']),
    hour: Number(p['hour']),
    minute: Number(p['minute']),
  };
}

/** Diferença local − UTC, em minutos, naquele instante. */
function offsetMinutes(instant: Date, timeZone: string): number {
  const l = localParts(instant, timeZone);
  const asUtc = Date.UTC(l.year, l.month - 1, l.day, l.hour, l.minute);
  return Math.round((asUtc - Math.floor(instant.getTime() / 60_000) * 60_000) / 60_000);
}

/** 'YYYY-MM-DD' + 'HH:MM' no fuso → instante UTC. Duas passadas cobrem mudança de horário de verão. */
export function zonedTimeToUtc(date: string, time: string, timeZone: string): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [hh, mm] = time.split(':').map(Number) as [number, number];
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const first = offsetMinutes(new Date(guess), timeZone);
  let ts = guess - first * 60_000;
  const second = offsetMinutes(new Date(ts), timeZone);
  if (second !== first) ts = guess - second * 60_000;
  return new Date(ts);
}

const pad = (n: number) => String(n).padStart(2, '0');

export function localDate(instant: Date, timeZone: string): string {
  const l = localParts(instant, timeZone);
  return `${l.year}-${pad(l.month)}-${pad(l.day)}`;
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function weekdayIndex(date: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function weekdayOf(date: string): Weekday {
  return WEEKDAY_KEYS[weekdayIndex(date)]!;
}

/** 'Sex, 11/12' */
export function formatDayShort(date: string): string {
  const [, m, d] = date.split('-');
  return `${SHORT_PT[weekdayIndex(date)]}, ${d}/${m}`;
}

/** 'sexta-feira 11/12/2026' */
export function formatDayLong(date: string): string {
  const [y, m, d] = date.split('-');
  return `${LONG_PT[weekdayIndex(date)]} ${d}/${m}/${y}`;
}

/** 'HH:MM' no fuso */
export function formatTime(instant: Date, timeZone: string): string {
  const l = localParts(instant, timeZone);
  return `${pad(l.hour)}:${pad(l.minute)}`;
}
