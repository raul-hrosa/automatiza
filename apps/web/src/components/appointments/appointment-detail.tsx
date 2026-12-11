'use client';

import Link from 'next/link';
import { PageContainer, PageHeader, PANEL_BASE } from '@/components/panel/panel-shell';
import { usePanel } from '@/components/panel/panel-context';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody } from '@/components/ui/card';
import { IconChevronLeft } from '@/components/ui/icons';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { useResource } from '@/hooks/use-resource';
import { contactLabel, formatDateTime, formatLongDay, formatPhone, formatTime } from '@/lib/format';
import { APPOINTMENT_STATUS, SOURCE_LABEL } from '@/lib/labels';
import { panelApi } from '@/lib/panel-api';
import { AppointmentActions } from './appointment-actions';

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium text-stone-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-stone-900">{children}</dd>
    </div>
  );
}

export function AppointmentDetail({ id }: { id: string }) {
  const { timezone } = usePanel();
  const res = useResource(() => panelApi.appointments.detail(id), [id]);
  const back = (
    <Link
      href={`${PANEL_BASE}/appointments`}
      className="inline-flex items-center gap-1 text-sm font-medium text-stone-600 hover:text-stone-900"
    >
      <IconChevronLeft className="size-4" /> Agendamentos
    </Link>
  );
  if (res.status === 'loading') return <LoadingState />;
  if (!res.data)
    return (
      <PageContainer>
        {back}
        <ErrorState message={res.error ?? ''} onRetry={res.retry} />
      </PageContainer>
    );
  const a = res.data;
  const st = APPOINTMENT_STATUS[a.status];
  return (
    <PageContainer className="max-w-3xl">
      {back}
      <PageHeader
        title={`${a.service.name} · ${contactLabel(a.contact)}`}
        description={
          <span className="first-letter:uppercase">
            {formatLongDay(a.scheduledAt, timezone)}, das {formatTime(a.scheduledAt, timezone)} às{' '}
            {formatTime(a.endsAt, timezone)}
          </span>
        }
        actions={<Badge tone={st.tone}>{st.label}</Badge>}
      />
      <Card>
        <CardBody className="flex flex-col gap-5">
          <dl className="grid gap-4 sm:grid-cols-2">
            <Item label="Contato">
              <Link
                href={`${PANEL_BASE}/contacts/${a.contact.id}`}
                className="font-medium text-brand-700 underline-offset-2 hover:underline"
              >
                {contactLabel(a.contact)}
              </Link>{' '}
              · {formatPhone(a.contact.phone)}
            </Item>
            <Item label="Serviço">
              {a.service.name} ({a.service.durationMinutes} min)
            </Item>
            <Item label="Origem">{SOURCE_LABEL[a.source]}</Item>
            <Item label="Criado em">{formatDateTime(a.createdAt, timezone)}</Item>
            {a.cancelledAt && (
              <Item label="Cancelado em">{formatDateTime(a.cancelledAt, timezone)}</Item>
            )}
            {a.notes && <Item label="Observações">{a.notes}</Item>}
            {a.conversationId && (
              <Item label="Conversa">
                <Link
                  href={`${PANEL_BASE}/conversations/${a.conversationId}`}
                  className="font-medium text-brand-700 underline-offset-2 hover:underline"
                >
                  Abrir conversa
                </Link>
              </Item>
            )}
          </dl>
          {a.status !== 'CANCELLED' && (
            <div className="border-t border-stone-100 pt-4">
              <AppointmentActions
                appointment={a}
                timezone={timezone}
                variant="buttons"
                onChange={(u) => res.setData(() => u)}
              />
            </div>
          )}
        </CardBody>
      </Card>
    </PageContainer>
  );
}
