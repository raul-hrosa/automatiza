'use client';

import type { TenantDetail } from '@rhrosa/contracts';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { platformApi, PlatformApiError } from './api';
import { AuditList } from './audit-list';
import {
  BUSINESS_LABEL,
  CHANNEL_LABEL,
  errorMessage,
  PLAN_LABEL,
  StatusBadge,
  useLoader,
} from './labels';
import { PageHeader } from './shell';
import { TENANT_TABS, type TenantTab } from './tenant-tab-keys';
import { ChannelsTab, MembersTab, ModulesTab, UsageTab } from './tenant-tabs';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Field,
  fmtDate,
  fmtNumber,
  Input,
  Loading,
  Modal,
  Notice,
  Stat,
  Tabs,
} from './ui';

/** Detalhe da empresa no console, em abas (spec 16.3). */
export function TenantDetailPage({ id, initialTab }: { id: string; initialTab: TenantTab }) {
  const router = useRouter();
  const [tab, setTab] = useState<TenantTab>(initialTab);
  const { data, setData, error, reload } = useLoader(() => platformApi.tenant(id), [id]);

  function changeTab(next: TenantTab) {
    setTab(next);
    router.replace(`/platform/empresas/${id}?aba=${next}`, { scroll: false });
  }

  if (error && !data) {
    const notFound = error instanceof PlatformApiError && error.status === 404;
    return (
      <>
        <PageHeader title="Empresa" back={{ href: '/platform/empresas', label: 'Empresas' }} />
        <ErrorState
          message={notFound ? 'Empresa não encontrada.' : errorMessage(error)}
          onRetry={notFound ? undefined : reload}
        />
      </>
    );
  }
  if (!data) return <Loading />;

  return (
    <>
      <PageHeader
        back={{ href: '/platform/empresas', label: 'Empresas' }}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {data.name} <StatusBadge status={data.status} />
          </span>
        }
        description={
          <span>
            {data.slug} · {BUSINESS_LABEL[data.businessType]} · {data.timezone} · criada em{' '}
            {fmtDate(data.createdAt)}
          </span>
        }
      />
      {data.status === 'SUSPENDED' && (
        <div className="mb-4">
          <Notice tone="warn">
            Empresa suspensa: login no painel e simulador estão bloqueados. Os dados estão
            preservados.
          </Notice>
        </div>
      )}
      {data.status === 'ARCHIVED' && (
        <div className="mb-4">
          <Notice tone="warn">Empresa arquivada: oculta da lista e sem acesso.</Notice>
        </div>
      )}
      <Tabs label="Seções da empresa" tabs={[...TENANT_TABS]} active={tab} onChange={changeTab} />
      <div id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`} className="pt-5">
        {tab === 'resumo' && <Summary tenant={data} />}
        {tab === 'modulos' && <ModulesTab tenantId={id} />}
        {tab === 'usuarios' && <MembersTab tenantId={id} />}
        {tab === 'canais' && <ChannelsTab tenant={data} onChanged={reload} />}
        {tab === 'uso' && <UsageTab tenantId={id} />}
        {tab === 'acoes' && <ActionsTab tenant={data} onChanged={setData} />}
        {tab === 'auditoria' && <AuditList tenantId={id} />}
      </div>
    </>
  );
}

function Summary({ tenant }: { tenant: TenantDetail }) {
  const m = tenant.metrics;
  const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)}%`);
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="mb-3 text-sm font-semibold text-slate-700">Últimos 30 dias</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Conversas" value={fmtNumber(m.conversations)} />
          <Stat label="Abertas agora" value={fmtNumber(m.openConversations)} />
          <Stat
            label="Aguardando atendente"
            value={fmtNumber(m.waitingHuman)}
            tone={m.waitingHuman > 0 ? 'warn' : 'default'}
          />
          <Stat label="Resolvidas pelo bot" value={pct(m.automationRate)} />
          <Stat label="Conversas com resultado" value={fmtNumber(m.conversationsWithOutcome)} />
          {m.botAppointments !== null && (
            <Stat label="Agendamentos pelo bot" value={fmtNumber(m.botAppointments)} />
          )}
          {m.upcomingAppointments !== null && (
            <Stat label="Próximos agendamentos" value={fmtNumber(m.upcomingAppointments)} />
          )}
          {m.medianMinutesToBook !== null && (
            <Stat label="Mediana até agendar" value={`${m.medianMinutesToBook} min`} />
          )}
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Cadastro">
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-slate-500">Usuários</dt>
              <dd>
                {tenant.counts.members}
                {tenant.counts.pendingInvites > 0 &&
                  ` (+${tenant.counts.pendingInvites} convite pendente)`}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Serviços</dt>
              <dd>{tenant.counts.services}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Perguntas frequentes</dt>
              <dd>{tenant.counts.faqEntries}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Contatos</dt>
              <dd>{fmtNumber(tenant.counts.contacts)}</dd>
            </div>
          </dl>
        </Card>
        <Card title="Plano e canais">
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-slate-500">Plano</dt>
              <dd>{tenant.plan ? PLAN_LABEL[tenant.plan.plan] : 'Sem plano'}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Franquia</dt>
              <dd>
                {tenant.plan ? `${fmtNumber(tenant.plan.includedMessages)} mensagens/mês` : '—'}
              </dd>
            </div>
            <div className="col-span-2">
              <dt className="text-slate-500">Canais</dt>
              <dd className="mt-1 flex flex-wrap gap-1">
                {tenant.channels.map((c) => (
                  <Badge key={c.id} tone={c.active ? 'indigo' : 'slate'}>
                    {CHANNEL_LABEL[c.channelType]}
                    {c.active ? '' : ' (desligado)'}
                  </Badge>
                ))}
              </dd>
            </div>
          </dl>
        </Card>
      </div>
    </div>
  );
}

type Pending = {
  kind: 'suspend' | 'reactivate' | 'archive' | 'demo' | 'support' | 'rename';
} | null;

function ActionsTab({
  tenant,
  onChanged,
}: {
  tenant: TenantDetail;
  onChanged: (t: TenantDetail) => void;
}) {
  const [pending, setPending] = useState<Pending>(null);
  const [reason, setReason] = useState('');
  const [newName, setNewName] = useState(tenant.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function open(kind: NonNullable<Pending>['kind']) {
    setPending({ kind });
    setReason('');
    setNewName(tenant.name);
    setError(null);
  }

  async function confirm() {
    if (!pending) return;
    setBusy(true);
    setError(null);
    try {
      switch (pending.kind) {
        case 'suspend':
        case 'reactivate':
        case 'archive': {
          const status =
            pending.kind === 'suspend'
              ? 'SUSPENDED'
              : pending.kind === 'archive'
                ? 'ARCHIVED'
                : 'ACTIVE';
          const updated = await platformApi.updateTenant(tenant.id, {
            status,
            ...(reason.trim() ? { reason: reason.trim() } : {}),
          });
          onChanged(updated);
          setNotice(
            status === 'ACTIVE'
              ? 'Empresa reativada.'
              : status === 'SUSPENDED'
                ? 'Empresa suspensa.'
                : 'Empresa arquivada.',
          );
          break;
        }
        case 'rename': {
          onChanged(await platformApi.updateTenant(tenant.id, { name: newName.trim() }));
          setNotice('Nome atualizado.');
          break;
        }
        case 'demo': {
          const res = await platformApi.demoReset(tenant.id);
          onChanged(await platformApi.tenant(tenant.id));
          setNotice(
            `Dados de demonstração restaurados: ${res.counts['conversations'] ?? 0} conversas e ${res.counts['appointments'] ?? 0} agendamentos.`,
          );
          break;
        }
        case 'support': {
          const res = await platformApi.supportSession(tenant.id, reason.trim());
          window.location.assign(res.redirectTo);
          return;
        }
      }
      setPending(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const titles: Record<NonNullable<Pending>['kind'], string> = {
    suspend: 'Suspender empresa',
    reactivate: 'Reativar empresa',
    archive: 'Arquivar empresa',
    demo: 'Restaurar dados de demonstração',
    support: 'Abrir painel em modo suporte',
    rename: 'Renomear empresa',
  };
  const needsReason = pending?.kind === 'support';
  const canConfirm =
    pending?.kind === 'rename'
      ? newName.trim().length >= 2
      : !needsReason || reason.trim().length >= 5;

  return (
    <div className="flex flex-col gap-4">
      {notice && <Notice tone="success">{notice}</Notice>}
      <div className="grid gap-4 md:grid-cols-2">
        <ActionCard
          title="Abrir painel em modo suporte"
          text="Entra no painel desta empresa por 60 minutos. O motivo é obrigatório e tudo fica na auditoria."
        >
          <Button onClick={() => open('support')} disabled={tenant.status !== 'ACTIVE'}>
            Abrir painel
          </Button>
        </ActionCard>
        <ActionCard
          title="Restaurar dados de demonstração"
          text="Apaga contatos, conversas, mensagens e agendamentos e recria o histórico de exemplo. Use só em empresas de demonstração."
        >
          <Button variant="secondary" onClick={() => open('demo')}>
            Restaurar
          </Button>
        </ActionCard>
        <ActionCard title="Renomear" text="Muda o nome exibido no painel e no simulador.">
          <Button variant="secondary" onClick={() => open('rename')}>
            Renomear
          </Button>
        </ActionCard>
        {tenant.status === 'ACTIVE' ? (
          <ActionCard
            title="Suspender"
            text="Bloqueia o login no painel e o simulador. Os dados ficam preservados."
          >
            <Button variant="danger" onClick={() => open('suspend')}>
              Suspender
            </Button>
          </ActionCard>
        ) : (
          <ActionCard title="Reativar" text="Devolve o acesso ao painel e ao simulador.">
            <Button onClick={() => open('reactivate')}>Reativar</Button>
          </ActionCard>
        )}
        {tenant.status !== 'ARCHIVED' && (
          <ActionCard
            title="Arquivar"
            text="Oculta a empresa da lista e desliga o acesso. Os dados ficam preservados (exclusão definitiva fora do MVP)."
          >
            <Button variant="danger" onClick={() => open('archive')}>
              Arquivar
            </Button>
          </ActionCard>
        )}
      </div>

      <Modal
        open={pending !== null}
        title={pending ? titles[pending.kind] : ''}
        onClose={() => !busy && setPending(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setPending(null)} disabled={busy}>
              Cancelar
            </Button>
            <Button
              variant={
                pending?.kind === 'suspend' ||
                pending?.kind === 'archive' ||
                pending?.kind === 'demo'
                  ? 'danger'
                  : 'primary'
              }
              loading={busy}
              disabled={!canConfirm}
              onClick={confirm}
            >
              Confirmar
            </Button>
          </>
        }
      >
        {pending?.kind === 'rename' ? (
          <Field label="Nome">
            {(p) => (
              <Input
                {...p}
                value={newName}
                maxLength={80}
                onChange={(e) => setNewName(e.target.value)}
              />
            )}
          </Field>
        ) : (
          <>
            <p>
              {pending?.kind === 'suspend' &&
                `${tenant.name} não vai conseguir entrar no painel e o simulador sai do ar.`}
              {pending?.kind === 'archive' && `${tenant.name} sai da lista e perde o acesso.`}
              {pending?.kind === 'reactivate' && `${tenant.name} volta a ter acesso normal.`}
              {pending?.kind === 'demo' &&
                `Todo o histórico de atendimento de ${tenant.name} será apagado e recriado. Não dá para desfazer.`}
              {pending?.kind === 'support' &&
                'O painel desta empresa abre nesta aba, com a faixa de aviso de suporte. Para voltar ao console, use Sair na faixa.'}
            </p>
            {pending?.kind !== 'demo' && (
              <Field
                label={needsReason ? 'Motivo (obrigatório)' : 'Motivo (opcional)'}
                hint="Fica registrado na auditoria."
              >
                {(p) => (
                  <Input
                    {...p}
                    value={reason}
                    maxLength={300}
                    onChange={(e) => setReason(e.target.value)}
                  />
                )}
              </Field>
            )}
          </>
        )}
        {error && <Notice tone="error">{error}</Notice>}
      </Modal>
    </div>
  );
}

function ActionCard({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <div>
        <h3 className="font-medium text-slate-900">{title}</h3>
        <p className="mt-1 text-sm text-slate-600">{text}</p>
      </div>
      <div>{children}</div>
    </div>
  );
}
