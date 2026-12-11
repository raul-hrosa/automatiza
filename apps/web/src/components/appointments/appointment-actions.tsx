'use client';

import type { AppointmentView } from '@rhrosa/contracts';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Field, Textarea } from '@/components/ui/field';
import { Menu, type MenuItem } from '@/components/ui/menu';
import { useToast } from '@/components/ui/toast';
import { contactLabel, formatShortDay, formatTime } from '@/lib/format';
import { errorMessage } from '@/lib/http';
import { panelApi } from '@/lib/panel-api';

/** Ações de um agendamento: realizado, não compareceu, voltar a confirmado e cancelar. */
export function AppointmentActions({
  appointment: a,
  timezone,
  onChange,
  variant = 'menu',
}: {
  appointment: AppointmentView;
  timezone: string;
  onChange: (updated: AppointmentView) => void;
  variant?: 'menu' | 'buttons';
}) {
  const toast = useToast();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  async function setStatus(status: 'CONFIRMED' | 'COMPLETED' | 'NO_SHOW') {
    setBusy(true);
    try {
      const updated = await panelApi.appointments.update(a.id, { status });
      onChange(updated);
      toast.success(
        status === 'COMPLETED'
          ? 'Marcado como realizado.'
          : status === 'NO_SHOW'
            ? 'Marcado como não compareceu.'
            : 'Voltou para confirmado.',
      );
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    try {
      const updated = await panelApi.appointments.cancel(a.id, reason.trim() || undefined);
      onChange(updated);
      setCancelOpen(false);
      setReason('');
      toast.success('Agendamento cancelado.');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  if (a.status === 'CANCELLED') return null;

  const items: MenuItem[] = [
    ...(a.status !== 'COMPLETED'
      ? [
          {
            key: 'done',
            label: 'Marcar como realizado',
            onSelect: () => void setStatus('COMPLETED'),
          },
        ]
      : []),
    ...(a.status !== 'NO_SHOW'
      ? [{ key: 'noshow', label: 'Não compareceu', onSelect: () => void setStatus('NO_SHOW') }]
      : []),
    ...(a.status !== 'CONFIRMED'
      ? [
          {
            key: 'confirm',
            label: 'Voltar para confirmado',
            onSelect: () => void setStatus('CONFIRMED'),
          },
        ]
      : []),
    ...(a.status === 'CONFIRMED'
      ? [
          {
            key: 'cancel',
            label: 'Cancelar agendamento',
            danger: true,
            onSelect: () => setCancelOpen(true),
          },
        ]
      : []),
  ];

  const when = `${formatShortDay(a.scheduledAt, timezone)} às ${formatTime(a.scheduledAt, timezone)}`;

  return (
    <>
      {variant === 'menu' ? (
        <Menu
          triggerLabel={`Ações do agendamento de ${contactLabel(a.contact)}, ${when}`}
          triggerClassName="inline-flex h-8 items-center gap-1 border border-stone-300 bg-white px-2.5 text-sm font-medium text-stone-700 shadow-xs hover:bg-stone-50 disabled:opacity-50"
          trigger={<>{busy ? 'Salvando…' : 'Ações'}</>}
          items={items.map((i) => ({ ...i, disabled: busy }))}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          {items.map((i) => (
            <Button
              key={i.key}
              size="sm"
              variant={i.danger ? 'danger' : i.key === 'done' ? 'primary' : 'secondary'}
              disabled={busy}
              onClick={i.onSelect}
            >
              {i.label}
            </Button>
          ))}
        </div>
      )}
      <ConfirmDialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        onConfirm={cancel}
        title="Cancelar agendamento?"
        description={`${a.service.name} com ${contactLabel(a.contact)}, ${when}. O horário volta a ficar livre.`}
        confirmLabel="Cancelar agendamento"
        danger
      >
        <Field label="Motivo (opcional)">
          {(p) => (
            <Textarea
              {...p}
              value={reason}
              maxLength={500}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
      </ConfirmDialog>
    </>
  );
}
