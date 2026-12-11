'use client';

import type { AppointmentStatus, AppointmentView } from '@rhrosa/contracts';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { PageContainer, PageHeader, PANEL_BASE } from '@/components/panel/panel-shell';
import { usePanel } from '@/components/panel/panel-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/components/ui/cn';
import { Field, Input, Select } from '@/components/ui/field';
import { IconCalendar, IconPlus } from '@/components/ui/icons';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { useResource } from '@/hooks/use-resource';
import {
  addDays,
  contactLabel,
  formatLocalDate,
  formatPhone,
  formatTime,
  localDateOf,
} from '@/lib/format';
import { APPOINTMENT_STATUS, SOURCE_LABEL } from '@/lib/labels';
import { panelApi } from '@/lib/panel-api';
import { AppointmentActions } from './appointment-actions';
import { NewAppointmentDialog } from './new-appointment-dialog';

type StatusFilter = 'all' | AppointmentStatus;

const PRESETS = [
  { key: 'today', label: 'Hoje', from: 0, to: 0 },
  { key: 'week', label: 'Próximos 7 dias', from: 0, to: 6 },
  { key: 'month', label: 'Próximos 30 dias', from: 0, to: 29 },
  { key: 'past', label: 'Últimos 30 dias', from: -30, to: -1 },
] as const;

/** Agendamentos por dia, com filtros de período e status (spec 8.1). */
export function AppointmentsView() {
  const { timezone } = usePanel();
  const today = localDateOf(new Date(), timezone);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(addDays(today, 6));
  const [status, setStatus] = useState<StatusFilter>('all');
  const [creating, setCreating] = useState(false);

  const res = useResource(
    () =>
      panelApi.appointments.list({
        from,
        to: to < from ? from : to,
        status: status === 'all' ? undefined : [status],
        limit: 500,
      }),
    [from, to, status],
  );

  const days = useMemo(() => {
    const map = new Map<string, AppointmentView[]>();
    for (const a of res.data?.items ?? []) {
      const d = localDateOf(a.scheduledAt, timezone);
      map.set(d, [...(map.get(d) ?? []), a]);
    }
    return [...map.entries()];
  }, [res.data, timezone]);

  const replace = (updated: AppointmentView) =>
    res.setData((d) => ({ items: d.items.map((a) => (a.id === updated.id ? updated : a)) }));

  const activePreset = PRESETS.find(
    (p) => addDays(today, p.from) === from && addDays(today, p.to) === to,
  )?.key;

  return (
    <PageContainer>
      <PageHeader
        title="Agendamentos"
        description="Consulte a agenda por dia, marque presença ou cancele."
        actions={
          <Button icon={<IconPlus className="size-4" />} onClick={() => setCreating(true)}>
            Novo agendamento
          </Button>
        }
      />

      <Card className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Períodos rápidos">
          {PRESETS.map((p) => (
            <Button
              key={p.key}
              size="sm"
              variant={activePreset === p.key ? 'subtle' : 'ghost'}
              aria-pressed={activePreset === p.key}
              className={cn(activePreset === p.key && 'ring-1 ring-brand-300')}
              onClick={() => {
                setFrom(addDays(today, p.from));
                setTo(addDays(today, p.to));
              }}
            >
              {p.label}
            </Button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(3,minmax(0,12rem))]">
          <Field label="De">
            {(p) => (
              <Input
                {...p}
                type="date"
                value={from}
                onChange={(e) => e.target.value && setFrom(e.target.value)}
              />
            )}
          </Field>
          <Field label="Até">
            {(p) => (
              <Input
                {...p}
                type="date"
                value={to}
                min={from}
                onChange={(e) => e.target.value && setTo(e.target.value)}
              />
            )}
          </Field>
          <Field label="Status" className="col-span-2 sm:col-span-1">
            {(p) => (
              <Select
                {...p}
                value={status}
                onChange={(e) => setStatus(e.target.value as StatusFilter)}
              >
                <option value="all">Todos</option>
                {(Object.keys(APPOINTMENT_STATUS) as AppointmentStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {APPOINTMENT_STATUS[s].label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
      </Card>

      {res.status === 'loading' && <LoadingState />}
      {res.status === 'error' && !res.data && (
        <ErrorState message={res.error} onRetry={res.retry} />
      )}
      {res.data && days.length === 0 && (
        <Card>
          <EmptyState
            icon={<IconCalendar />}
            title="Nenhum agendamento no período"
            description="Mude o período ou o status, ou crie um agendamento manualmente."
            action={
              <Button variant="secondary" size="sm" onClick={() => setCreating(true)}>
                Novo agendamento
              </Button>
            }
          />
        </Card>
      )}
      {days.map(([day, items]) => (
        <Card key={day} aria-labelledby={`dia-${day}`}>
          <header className="flex items-baseline justify-between gap-2 border-b border-stone-100 px-5 py-3">
            <h2 id={`dia-${day}`} className="font-semibold text-stone-900 first-letter:uppercase">
              {formatLocalDate(day, { year: day.slice(0, 4) !== today.slice(0, 4) })}
              {day === today && (
                <span className="ml-2 text-sm font-medium text-brand-700">Hoje</span>
              )}
            </h2>
            <span className="text-sm text-stone-500">
              {items.length} {items.length === 1 ? 'agendamento' : 'agendamentos'}
            </span>
          </header>
          <ul className="divide-y divide-stone-100">
            {items.map((a) => {
              const st = APPOINTMENT_STATUS[a.status];
              const cancelled = a.status === 'CANCELLED';
              return (
                <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
                  <div className="w-24 shrink-0 tabular-nums">
                    <p
                      className={cn(
                        'font-semibold',
                        cancelled ? 'text-stone-400 line-through' : 'text-stone-900',
                      )}
                    >
                      {formatTime(a.scheduledAt, timezone)}
                    </p>
                    <p className="text-xs text-stone-500">até {formatTime(a.endsAt, timezone)}</p>
                  </div>
                  <div className="min-w-0 flex-1 basis-48">
                    <Link
                      href={`${PANEL_BASE}/appointments/${a.id}`}
                      className="block truncate font-medium text-stone-900 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-brand-600"
                    >
                      {contactLabel(a.contact)}
                    </Link>
                    <p className="truncate text-sm text-stone-600">
                      {a.service.name} · {formatPhone(a.contact.phone)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone="neutral" className="hidden sm:inline-flex">
                      {SOURCE_LABEL[a.source]}
                    </Badge>
                    <Badge tone={st.tone}>{st.label}</Badge>
                    <div className="w-20 text-right">
                      <AppointmentActions appointment={a} timezone={timezone} onChange={replace} />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      ))}

      <NewAppointmentDialog
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(a) => {
          setCreating(false);
          const day = localDateOf(a.scheduledAt, timezone);
          if (day < from || day > to) {
            setFrom(day < from ? day : from);
            setTo(day > to ? day : to);
          } else void res.reload();
        }}
      />
    </PageContainer>
  );
}
