'use client';

import type { ConversationDetail } from '@rhrosa/contracts';
import Link from 'next/link';
import { PANEL_BASE } from '@/components/panel/panel-shell';
import { Badge } from '@/components/ui/badge';
import { formatDateTime, formatPhone, formatShortDay, formatTime } from '@/lib/format';
import {
  APPOINTMENT_STATUS,
  CHANNEL_LABEL,
  EXECUTION_STATUS_LABEL,
  conversationBadge,
  stepLabel,
} from '@/lib/labels';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs font-medium text-stone-500">{label}</dt>
      <dd className="text-sm break-words text-stone-900">{children}</dd>
    </div>
  );
}

/** Coluna 3: contato, estado do fluxo e agendamentos (spec 8.1). */
export function ContactPanel({
  detail,
  timezone,
  showContactLink = true,
}: {
  detail: ConversationDetail;
  timezone: string;
  showContactLink?: boolean;
}) {
  const badge = conversationBadge(detail);
  const ex = detail.execution;
  return (
    <div className="flex flex-col gap-6 p-4">
      <section aria-labelledby="painel-contato">
        <h2
          id="painel-contato"
          className="text-xs font-semibold tracking-wide text-stone-500 uppercase"
        >
          Contato
        </h2>
        <dl className="mt-3 flex flex-col gap-3">
          <Row label="Nome">
            {detail.contact.name ?? <span className="text-stone-400">Não informado</span>}
          </Row>
          <Row label="Telefone">{formatPhone(detail.contact.phone)}</Row>
          <Row label="E-mail">
            {detail.contact.email ?? <span className="text-stone-400">Não informado</span>}
          </Row>
          <Row label="Canal">{CHANNEL_LABEL[detail.channelType]}</Row>
        </dl>
        {showContactLink && (
          <Link
            href={`${PANEL_BASE}/contacts/${detail.contact.id}`}
            className="mt-3 inline-block text-sm font-medium text-brand-700 underline-offset-2 hover:underline"
          >
            Ver ficha do contato
          </Link>
        )}
      </section>

      <section aria-labelledby="painel-fluxo">
        <h2
          id="painel-fluxo"
          className="text-xs font-semibold tracking-wide text-stone-500 uppercase"
        >
          Atendimento
        </h2>
        <dl className="mt-3 flex flex-col gap-3">
          <Row label="Situação">
            <Badge tone={badge.tone}>{badge.label}</Badge>
            {detail.assignedUser && detail.mode === 'HUMAN' && (
              <span className="ml-2 text-xs text-stone-600">com {detail.assignedUser.name}</span>
            )}
          </Row>
          {ex ? (
            <>
              <Row label="Etapa do fluxo">{stepLabel(ex.currentStep)}</Row>
              <Row label="Execução">
                {EXECUTION_STATUS_LABEL[ex.status]}
                {ex.status === 'ACTIVE' && (
                  <span className="block text-xs text-stone-500">
                    Expira às {formatTime(ex.expiresAt, timezone)} sem resposta
                  </span>
                )}
              </Row>
            </>
          ) : (
            <Row label="Etapa do fluxo">
              <span className="text-stone-400">Sem fluxo em andamento</span>
            </Row>
          )}
          <Row label="Início da conversa">{formatDateTime(detail.createdAt, timezone)}</Row>
        </dl>
      </section>

      <section aria-labelledby="painel-agendamentos">
        <h2
          id="painel-agendamentos"
          className="text-xs font-semibold tracking-wide text-stone-500 uppercase"
        >
          Agendamentos
        </h2>
        {detail.appointments.length === 0 ? (
          <p className="mt-2 text-sm text-stone-500">Nenhum agendamento.</p>
        ) : (
          <ul className="mt-2 flex flex-col gap-2">
            {detail.appointments.map((a) => {
              const st = APPOINTMENT_STATUS[a.status];
              return (
                <li key={a.id}>
                  <Link
                    href={`${PANEL_BASE}/appointments/${a.id}`}
                    className="block rounded-lg border border-stone-200 p-2.5 hover:bg-stone-50 focus-visible:outline-2 focus-visible:outline-brand-600"
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-stone-900">
                        {a.service.name}
                      </span>
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </span>
                    <span className="mt-0.5 block text-xs text-stone-600 first-letter:uppercase">
                      {formatShortDay(a.scheduledAt, timezone)} às{' '}
                      {formatTime(a.scheduledAt, timezone)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
