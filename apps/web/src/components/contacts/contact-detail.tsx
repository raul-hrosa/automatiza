'use client';

import {
  updateContactRequestSchema,
  type ContactDetail as ContactDetailView,
} from '@rhrosa/contracts';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { PageContainer, PageHeader, PANEL_BASE } from '@/components/panel/panel-shell';
import { usePanel } from '@/components/panel/panel-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/field';
import { IconChevronLeft, IconChevronRight } from '@/components/ui/icons';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { useResource } from '@/hooks/use-resource';
import {
  contactLabel,
  formatDate,
  formatDateTime,
  formatPhone,
  formatShortDay,
  formatTime,
} from '@/lib/format';
import { ApiRequestError, errorMessage } from '@/lib/http';
import { APPOINTMENT_STATUS, conversationBadge } from '@/lib/labels';
import { panelApi } from '@/lib/panel-api';

function EditForm({
  contact,
  onSaved,
}: {
  contact: ContactDetailView;
  onSaved: (c: ContactDetailView) => void;
}) {
  const toast = useToast();
  const [name, setName] = useState(contact.name ?? '');
  const [email, setEmail] = useState(contact.email ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const dirty = name.trim() !== (contact.name ?? '') || email.trim() !== (contact.email ?? '');

  async function submit(e: FormEvent) {
    e.preventDefault();
    const body = { name: name.trim() || null, email: email.trim() || null };
    const parsed = updateContactRequestSchema.safeParse(body);
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const i of parsed.error.issues) {
        const k = String(i.path[0]);
        errs[k] ??= k === 'name' ? 'O nome precisa ter de 2 a 80 letras' : i.message;
      }
      setErrors(errs);
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const saved = await panelApi.contacts.update(contact.id, parsed.data);
      onSaved({ ...contact, ...saved });
      toast.success('Contato atualizado.');
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'VALIDATION_FAILED')
        setErrors(err.fieldErrors());
      else toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Field label="Nome" error={errors.name}>
        {(p) => (
          <Input {...p} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        )}
      </Field>
      <Field label="E-mail" error={errors.email}>
        {(p) => (
          <Input {...p} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        )}
      </Field>
      <Field label="Telefone" hint="Vem do canal e não pode ser alterado.">
        {(p) => <Input {...p} value={formatPhone(contact.phone)} disabled readOnly />}
      </Field>
      <div>
        <Button type="submit" loading={saving} disabled={!dirty}>
          Salvar alterações
        </Button>
      </div>
    </form>
  );
}

export function ContactDetail({ id }: { id: string }) {
  const { timezone } = usePanel();
  const res = useResource(() => panelApi.contacts.detail(id), [id]);
  const back = (
    <Link
      href={`${PANEL_BASE}/contacts`}
      className="inline-flex items-center gap-1 text-sm font-medium text-stone-600 hover:text-stone-900"
    >
      <IconChevronLeft className="size-4" /> Contatos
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
  const c = res.data;
  return (
    <PageContainer>
      {back}
      <PageHeader
        title={contactLabel(c)}
        description={`${formatPhone(c.phone)} · contato desde ${formatDate(c.createdAt, timezone)}`}
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_1fr]">
        <Card className="self-start">
          <CardHeader title="Dados do contato" />
          <CardBody>
            <EditForm contact={c} onSaved={(u) => res.setData(() => u)} />
          </CardBody>
        </Card>
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader title="Conversas" description="Mais recentes primeiro." />
            {c.conversations.length === 0 ? (
              <p className="px-5 py-6 text-sm text-stone-500">Nenhuma conversa.</p>
            ) : (
              <ul className="divide-y divide-stone-100">
                {c.conversations.map((conv) => {
                  const b = conversationBadge(conv);
                  return (
                    <li key={conv.id}>
                      <Link
                        href={`${PANEL_BASE}/conversations/${conv.id}`}
                        className="flex items-center gap-3 px-5 py-3 hover:bg-stone-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600"
                      >
                        <span className="flex-1 text-sm">
                          <span className="font-medium text-stone-900">
                            Iniciada em {formatDateTime(conv.createdAt, timezone)}
                          </span>
                          <span className="block text-xs text-stone-500">
                            Última mensagem {formatDateTime(conv.lastMessageAt, timezone)}
                          </span>
                        </span>
                        <Badge tone={b.tone}>{b.label}</Badge>
                        <IconChevronRight className="size-4 text-stone-400" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
          <Card>
            <CardHeader title="Agendamentos" />
            {c.appointments.length === 0 ? (
              <p className="px-5 py-6 text-sm text-stone-500">Nenhum agendamento.</p>
            ) : (
              <ul className="divide-y divide-stone-100">
                {c.appointments.map((a) => {
                  const st = APPOINTMENT_STATUS[a.status];
                  return (
                    <li key={a.id}>
                      <Link
                        href={`${PANEL_BASE}/appointments/${a.id}`}
                        className="flex items-center gap-3 px-5 py-3 hover:bg-stone-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600"
                      >
                        <span className="flex-1 text-sm">
                          <span className="font-medium text-stone-900">{a.service.name}</span>
                          <span className="block text-xs text-stone-500 first-letter:uppercase">
                            {formatShortDay(a.scheduledAt, timezone)} às{' '}
                            {formatTime(a.scheduledAt, timezone)}
                          </span>
                        </span>
                        <Badge tone={st.tone}>{st.label}</Badge>
                        <IconChevronRight className="size-4 text-stone-400" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </PageContainer>
  );
}
