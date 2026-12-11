'use client';

import Link from 'next/link';
import { platformApi } from './api';
import { errorMessage, StatusBadge, useLoader } from './labels';
import { PageHeader } from './shell';
import { Badge, Button, Card, EmptyState, ErrorState, fmtNumber, Loading, Stat } from './ui';

const REASON_TONE = {
  WAITING_HUMAN: 'amber',
  FAILED_EXECUTIONS: 'red',
  FAILED_MESSAGES: 'red',
  OVER_QUOTA: 'amber',
  NO_ACTIVITY: 'slate',
  SUSPENDED: 'amber',
} as const;

/** Referência do spec 5.9: um agendamento completo com até 7 balões do bot. */
const BALLOONS_TARGET = 7;

/** Visão geral da plataforma (spec 16.3). */
export function PlatformOverviewPage() {
  const { data, error, loading, reload } = useLoader(() => platformApi.overview(), []);

  return (
    <>
      <PageHeader
        title="Visão geral"
        description="Todas as empresas atendidas pela RHROSA."
        actions={
          <>
            <Button variant="secondary" onClick={reload} loading={loading && Boolean(data)}>
              Atualizar
            </Button>
            <Link
              href="/platform/empresas/nova"
              className="inline-flex items-center rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              Nova empresa
            </Link>
          </>
        }
      />
      {error && !data ? (
        <ErrorState message={errorMessage(error)} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat
              label="Empresas ativas"
              value={fmtNumber(data.tenants.active)}
              hint={`${data.tenants.suspended} suspensas · ${data.tenants.archived} arquivadas`}
            />
            <Stat
              label="Conversas (30 dias)"
              value={fmtNumber(data.conversations30d)}
              hint={`${fmtNumber(data.conversationsThisMonth)} neste mês`}
            />
            <Stat
              label="Mensagens (30 dias)"
              value={fmtNumber(data.messages30d)}
              hint={`${fmtNumber(data.messagesThisMonth)} neste mês`}
            />
            <Stat label="Agendamentos (30 dias)" value={fmtNumber(data.appointments30d)} />
            <Stat
              label="Aguardando atendente"
              value={fmtNumber(data.waitingHuman)}
              tone={data.waitingHuman > 0 ? 'warn' : 'default'}
            />
            <Stat
              label="Execuções com erro (24h)"
              value={fmtNumber(data.failedExecutions24h)}
              tone={data.failedExecutions24h > 0 ? 'danger' : 'default'}
            />
            <Stat
              label="Falhas de envio (24h)"
              value={fmtNumber(data.failedMessages24h)}
              tone={data.failedMessages24h > 0 ? 'danger' : 'default'}
            />
          </div>

          <Card
            title="Precisam de atenção"
            description="Erros recentes, conversa aguardando atendente há mais de 30 min, consumo acima da franquia ou sem conversas há 14 dias."
          >
            {data.attention.length === 0 ? (
              <EmptyState title="Tudo em ordem">
                Nenhuma empresa precisa de atenção agora.
              </EmptyState>
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.attention.map((item) => (
                  <li
                    key={item.tenant.id}
                    className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center"
                  >
                    <div className="flex min-w-0 items-center gap-2 sm:w-64">
                      <Link
                        href={`/platform/empresas/${item.tenant.id}`}
                        className="truncate font-medium text-indigo-700 hover:underline"
                      >
                        {item.tenant.name}
                      </Link>
                      {item.tenant.status !== 'ACTIVE' && (
                        <StatusBadge status={item.tenant.status} />
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {item.reasons
                        .filter((r) => r.kind !== 'SUSPENDED')
                        .map((r) => (
                          <Badge key={r.kind} tone={REASON_TONE[r.kind]}>
                            {r.message}
                          </Badge>
                        ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card
            title="Mensagens por conversa"
            description={`Balões do bot ÷ conversas iniciadas nos últimos 30 dias. Acima de ${BALLOONS_TARGET}, vale revisar o fluxo.`}
          >
            {data.messagesPerConversation.length === 0 ? (
              <EmptyState title="Nenhuma empresa ainda" />
            ) : (
              <div className="-mx-4 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-slate-500">
                      <th scope="col" className="px-2 py-2 sm:px-4 font-medium">
                        Empresa
                      </th>
                      <th scope="col" className="px-2 py-2 sm:px-4 text-right font-medium">
                        Conversas
                      </th>
                      <th scope="col" className="px-2 py-2 sm:px-4 text-right font-medium">
                        Balões do bot
                      </th>
                      <th scope="col" className="px-2 py-2 sm:px-4 text-right font-medium">
                        Por conversa
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.messagesPerConversation.map((row) => (
                      <tr key={row.tenant.id}>
                        <td className="px-2 py-2 sm:px-4">
                          <Link
                            href={`/platform/empresas/${row.tenant.id}`}
                            className="text-indigo-700 hover:underline"
                          >
                            {row.tenant.name}
                          </Link>
                        </td>
                        <td className="px-2 py-2 sm:px-4 text-right tabular-nums">
                          {fmtNumber(row.conversations)}
                        </td>
                        <td className="px-2 py-2 sm:px-4 text-right tabular-nums">
                          {fmtNumber(row.botMessages)}
                        </td>
                        <td className="px-2 py-2 sm:px-4 text-right tabular-nums">
                          {row.perConversation === null ? (
                            <span className="text-slate-400">—</span>
                          ) : (
                            <span
                              className={
                                row.perConversation > BALLOONS_TARGET
                                  ? 'font-semibold text-amber-700'
                                  : ''
                              }
                            >
                              {row.perConversation.toLocaleString('pt-BR')}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
