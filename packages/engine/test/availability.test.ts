import { describe, expect, it } from 'vitest';
import { availableDays, horizonRange, slotsForDay } from '../src/availability.js';
import { formatTime, zonedTimeToUtc } from '../src/time.js';
import { NOW, RULES } from './fixtures.js';

const times = (dates: Date[]) => dates.map((d) => formatTime(d, RULES.timezone));

describe('zonedTimeToUtc', () => {
  it('converte horário de São Paulo (UTC−3) para UTC', () => {
    expect(zonedTimeToUtc('2026-12-11', '10:30', 'America/Sao_Paulo').toISOString()).toBe(
      '2026-12-11T13:30:00.000Z',
    );
  });

  it('respeita horário de verão em outros fusos', () => {
    expect(zonedTimeToUtc('2026-07-01', '09:00', 'America/New_York').toISOString()).toBe(
      '2026-07-01T13:00:00.000Z',
    );
    expect(zonedTimeToUtc('2026-12-01', '09:00', 'America/New_York').toISOString()).toBe(
      '2026-12-01T14:00:00.000Z',
    );
  });
});

describe('slotsForDay', () => {
  it('não cruza o almoço: consulta de 40 min termina até 12:00', () => {
    const slots = times(slotsForDay(RULES, '2026-12-11', 40, NOW, []));
    expect(slots).toContain('11:00');
    expect(slots).not.toContain('11:30');
    expect(slots).toContain('13:00');
    expect(slots.at(-1)).toBe('17:00');
  });

  it('respeita a antecedência mínima de 2 horas', () => {
    // Agora são 09:00: o primeiro horário de hoje é 11:00.
    expect(times(slotsForDay(RULES, '2026-12-10', 30, NOW, [])).at(0)).toBe('11:00');
  });

  it('descarta horários que se sobrepõem a agendamentos', () => {
    const busy = [
      {
        start: zonedTimeToUtc('2026-12-11', '10:00', RULES.timezone),
        end: zonedTimeToUtc('2026-12-11', '10:40', RULES.timezone),
      },
    ];
    const slots = times(slotsForDay(RULES, '2026-12-11', 40, NOW, busy));
    // 09:30–10:10 e 10:00–10:40 colidem; 10:30–11:10 também (começa antes de 10:40).
    expect(slots).not.toContain('09:30');
    expect(slots).not.toContain('10:00');
    expect(slots).not.toContain('10:30');
    expect(slots).toContain('09:00');
    expect(slots).toContain('11:00');
  });

  it('dia fechado não tem horários', () => {
    expect(slotsForDay(RULES, '2026-12-12', 30, NOW, [])).toEqual([]);
  });
});

describe('availableDays', () => {
  it('pula fim de semana e limita a 10 dias', () => {
    const days = availableDays(RULES, 40, NOW, []);
    expect(days.slice(0, 3)).toEqual(['2026-12-10', '2026-12-11', '2026-12-14']);
    expect(days).not.toContain('2026-12-12');
    expect(days).toHaveLength(10);
  });

  it('não oferece hoje quando o expediente já acabou', () => {
    const late = new Date('2026-12-10T20:30:00Z'); // 17:30 local
    expect(availableDays(RULES, 30, late, [])[0]).toBe('2026-12-11');
  });

  it('horizonRange cobre do início de hoje ao fim do horizonte', () => {
    const r = horizonRange(RULES, NOW);
    expect(r.from.toISOString()).toBe('2026-12-10T03:00:00.000Z');
    expect(r.to.toISOString()).toBe('2026-12-25T03:00:00.000Z');
  });
});
