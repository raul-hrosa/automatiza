/** Fuso padrão das empresas (spec 3.1). O painel usa o fuso da empresa ativa quando conhece. */
export const DEFAULT_TIMEZONE = 'America/Sao_Paulo';

const cache = new Map<string, Intl.DateTimeFormat>();

function fmt(timeZone: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${timeZone}|${JSON.stringify(options)}`;
  let f = cache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat('pt-BR', { timeZone, ...options });
    cache.set(key, f);
  }
  return f;
}

/** 14:30 */
export const formatTime = (iso: string, tz = DEFAULT_TIMEZONE) =>
  fmt(tz, { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

/** 11/12/2026 14:30 */
export const formatDateTime = (iso: string, tz = DEFAULT_TIMEZONE) =>
  fmt(tz, { dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));

/** 11/12/2026 */
export const formatDate = (iso: string, tz = DEFAULT_TIMEZONE) =>
  fmt(tz, { dateStyle: 'short' }).format(new Date(iso));

/** qui., 11 de dez. */
export const formatShortDay = (iso: string, tz = DEFAULT_TIMEZONE) =>
  fmt(tz, { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(iso));

/** quinta-feira, 11 de dezembro de 2026 */
export const formatLongDay = (iso: string, tz = DEFAULT_TIMEZONE) =>
  fmt(tz, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(
    new Date(iso),
  );

/** Data local (YYYY-MM-DD) de um instante no fuso informado. */
export function localDateOf(date: Date | string, tz = DEFAULT_TIMEZONE): string {
  const parts = fmt(tz, { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(
    typeof date === 'string' ? new Date(date) : date,
  );
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Soma dias a uma data local (YYYY-MM-DD). */
export function addDays(localDate: string, days: number): string {
  const d = new Date(`${localDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Data local (YYYY-MM-DD) por extenso, sem depender de fuso: "quinta-feira, 11 de dezembro". */
export function formatLocalDate(localDate: string, options?: { year?: boolean; short?: boolean }) {
  const d = new Date(`${localDate}T12:00:00Z`);
  return fmt('UTC', {
    weekday: options?.short ? 'short' : 'long',
    day: 'numeric',
    month: options?.short ? 'short' : 'long',
    ...(options?.year ? { year: 'numeric' } : {}),
  }).format(d);
}

/** "há 5 min", "há 2 h", "ontem", ou a data. */
export function formatRelative(iso: string, tz = DEFAULT_TIMEZONE, now = Date.now()): string {
  const diff = Math.max(0, now - new Date(iso).getTime());
  const min = Math.floor(diff / 60_000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24 && localDateOf(new Date(now), tz) === localDateOf(iso, tz)) return formatTime(iso, tz);
  if (localDateOf(new Date(now - 86_400_000), tz) === localDateOf(iso, tz)) return 'ontem';
  return fmt(tz, { day: '2-digit', month: '2-digit' }).format(new Date(iso));
}

const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const integer = new Intl.NumberFormat('pt-BR');
const percent = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 0 });

/** R$ 250,00 */
export const formatCurrency = (reais: number) => currency.format(reais);
export const formatNumber = (n: number) => integer.format(n);
/** 0.42 → 42% */
export const formatPercent = (ratio: number) => percent.format(ratio);

/** 95 → "1 h 35 min" */
export function formatMinutes(minutes: number): string {
  const m = Math.round(minutes);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h < 24) return rest ? `${h} h ${rest} min` : `${h} h`;
  const d = Math.floor(h / 24);
  return `${d} d ${h % 24} h`;
}

/** +5511999990001 → +55 (11) 99999-0001 */
export function formatPhone(phone: string): string {
  const m = /^\+55(\d{2})(\d{4,5})(\d{4})$/.exec(phone);
  return m ? `+55 (${m[1]}) ${m[2]}-${m[3]}` : phone;
}

/** Nome do contato ou o telefone formatado. */
export const contactLabel = (c: { name: string | null; phone: string }) =>
  c.name?.trim() || formatPhone(c.phone);

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '?';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}
