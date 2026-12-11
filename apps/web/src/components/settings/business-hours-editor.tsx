'use client';

import { WEEKDAYS, type BusinessHours, type Weekday } from '@rhrosa/contracts';
import { Button, IconButton } from '@/components/ui/button';
import { cn } from '@/components/ui/cn';
import { Input } from '@/components/ui/field';
import { IconPlus, IconTrash } from '@/components/ui/icons';

export const WEEKDAY_LABEL: Record<Weekday, string> = {
  mon: 'Segunda',
  tue: 'Terça',
  wed: 'Quarta',
  thu: 'Quinta',
  fri: 'Sexta',
  sat: 'Sábado',
  sun: 'Domingo',
};

/** Horários por dia da semana com vários blocos (ex.: manhã e tarde, com almoço no meio). */
export function BusinessHoursEditor({
  value,
  onChange,
  errors,
}: {
  value: BusinessHours;
  onChange: (v: BusinessHours) => void;
  errors: Partial<Record<Weekday, string>>;
}) {
  const setDay = (day: Weekday, ranges: BusinessHours[Weekday]) =>
    onChange({ ...value, [day]: ranges });

  return (
    <div className="flex flex-col divide-y divide-stone-100">
      {WEEKDAYS.map((day) => {
        const ranges = value[day];
        const error = errors[day];
        return (
          <fieldset
            key={day}
            className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:gap-4"
          >
            <legend className="sr-only">{WEEKDAY_LABEL[day]}</legend>
            <div
              aria-hidden="true"
              className="w-24 shrink-0 pt-2 text-sm font-medium text-stone-800"
            >
              {WEEKDAY_LABEL[day]}
            </div>
            <div className="flex flex-1 flex-col gap-2">
              {ranges.length === 0 && <p className="pt-2 text-sm text-stone-500">Fechado</p>}
              {ranges.map((r, i) => (
                <div key={i} className="flex items-center gap-1.5 sm:gap-2">
                  <label className="sr-only" htmlFor={`${day}-${i}-start`}>
                    {WEEKDAY_LABEL[day]}, bloco {i + 1}: início
                  </label>
                  <Input
                    id={`${day}-${i}-start`}
                    type="time"
                    value={r.start}
                    aria-invalid={error ? true : undefined}
                    onChange={(e) =>
                      setDay(
                        day,
                        ranges.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)),
                      )
                    }
                    className="w-28!"
                  />
                  <span className="text-sm text-stone-500" aria-hidden="true">
                    até
                  </span>
                  <label className="sr-only" htmlFor={`${day}-${i}-end`}>
                    {WEEKDAY_LABEL[day]}, bloco {i + 1}: fim
                  </label>
                  <Input
                    id={`${day}-${i}-end`}
                    type="time"
                    value={r.end}
                    aria-invalid={error ? true : undefined}
                    onChange={(e) =>
                      setDay(
                        day,
                        ranges.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)),
                      )
                    }
                    className="w-28!"
                  />
                  <IconButton
                    label={`Remover bloco ${i + 1} de ${WEEKDAY_LABEL[day]}`}
                    onClick={() =>
                      setDay(
                        day,
                        ranges.filter((_, j) => j !== i),
                      )
                    }
                  >
                    <IconTrash className="size-4" />
                  </IconButton>
                </div>
              ))}
              {error && <p className="text-xs font-medium text-red-700">{error}</p>}
            </div>
            <div className={cn('flex gap-2 sm:pt-0.5')}>
              <Button
                size="sm"
                variant="ghost"
                icon={<IconPlus className="size-4" />}
                disabled={ranges.length >= 6}
                aria-label={`Adicionar horário em ${WEEKDAY_LABEL[day]}`}
                onClick={() => {
                  const last = ranges[ranges.length - 1];
                  setDay(day, [
                    ...ranges,
                    last
                      ? { start: last.end < '18:00' ? last.end : '18:00', end: '19:00' }
                      : { start: '08:00', end: '18:00' },
                  ]);
                }}
              >
                {ranges.length ? 'Bloco' : 'Abrir'}
              </Button>
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}
