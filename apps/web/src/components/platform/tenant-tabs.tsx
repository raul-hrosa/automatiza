'use client';

import type {
  InviteLink,
  MemberView,
  PlatformModule,
  TenantDetail,
  TenantPlanView,
  UpdatePlanRequest,
} from '@rhrosa/contracts';
import { useState, type FormEvent } from 'react';
import { platformApi, PlatformApiError } from './api';
import { CATEGORY_LABEL, CHANNEL_LABEL, errorMessage, PLAN_LABEL, useLoader } from './labels';
import {
  Badge,
  Button,
  Card,
  CopyField,
  EmptyState,
  ErrorState,
  Field,
  fmtDate,
  fmtDateTime,
  fmtMoney,
  fmtNumber,
  fmtRelative,
  Input,
  Loading,
  Modal,
  Notice,
  Select,
  Stat,
  Switch,
} from './ui';

// ───────────── Módulos ─────────────

export function ModulesTab({ tenantId }: { tenantId: string }) {
  const { data, setData, error, reload } = useLoader(
    () => platformApi.modules(tenantId),
    [tenantId],
  );
  const [saving, setSaving] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  async function toggle(module: PlatformModule, enabled: boolean) {
    setSaving(module.key);
    setFailure(null);
    try {
      setData(await platformApi.updateModule(tenantId, module.key, { enabled }));
    } catch (e) {
      setFailure(errorMessage(e));
    } finally {
      setSaving(null);
    }
  }

  if (error && !data) return <ErrorState message={errorMessage(error)} onRetry={reload} />;
  if (!data) return <Loading />;
  return (
    <Card
      title="Módulos"
      description="Mudam o menu do bot, as páginas do painel e os widgets do dashboard na hora."
    >
      {failure && (
        <div className="mb-3">
          <Notice tone="error">{failure}</Notice>
        </div>
      )}
      <ul className="divide-y divide-slate-100">
        {data.items.map((m) => (
          <li key={m.key} className="flex items-start justify-between gap-4 py-3">
            <div>
              <p className="flex flex-wrap items-center gap-2 font-medium text-slate-900">
                {m.label}
                <Badge tone={m.enabled ? 'green' : 'slate'}>
                  {m.enabled ? 'Ligado' : 'Desligado'}
                </Badge>
              </p>
              <p className="mt-0.5 text-sm text-slate-600">{m.description}</p>
              {m.updatedAt && (
                <p className="mt-0.5 text-xs text-slate-400">Alterado {fmtRelative(m.updatedAt)}</p>
              )}
            </div>
            <Switch
              label={`${m.enabled ? 'Desligar' : 'Ligar'} ${m.label}`}
              checked={m.enabled}
              disabled={saving !== null}
              onChange={(v) => toggle(m, v)}
            />
          </li>
        ))}
      </ul>
    </Card>
  );
}

// ───────────── Usuários ─────────────

const INVITE_STATUS = {
  PENDING: { label: 'Pendente', tone: 'amber' },
  USED: { label: 'Usado', tone: 'green' },
  EXPIRED: { label: 'Vencido', tone: 'slate' },
} as const;

export function MembersTab({ tenantId }: { tenantId: string }) {
  const { data, error, reload } = useLoader(() => platformApi.members(tenantId), [tenantId]);
  const [email, setEmail] = useState('');
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [link, setLink] = useState<{ title: string; link: InviteLink } | null>(null);
  const [removing, setRemoving] = useState<MemberView | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  async function invite(e: FormEvent) {
    e.preventDefault();
    setInviting(true);
    setInviteError(null);
    try {
      const created = await platformApi.invite(tenantId, { email: email.trim() });
      setLink({ title: `Convite para ${created.email}`, link: created });
      setEmail('');
      await reload();
    } catch (err) {
      setInviteError(
        err instanceof PlatformApiError
          ? (err.fieldError('email') ?? err.message)
          : errorMessage(err),
      );
    } finally {
      setInviting(false);
    }
  }

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setActionError(null);
    try {
      await action();
      await reload();
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (error && !data) return <ErrorState message={errorMessage(error)} onRetry={reload} />;
  if (!data) return <Loading />;
  return (
    <div className="flex flex-col gap-4">
      <Card
        title="Convidar"
        description="Gera um link de 7 dias para copiar e enviar. Não enviamos e-mail."
      >
        <form
          onSubmit={invite}
          className="flex flex-col gap-2 sm:flex-row sm:items-start"
          noValidate
        >
          <div className="flex-1">
            <Field label="E-mail" error={inviteError ?? undefined}>
              {(p) => (
                <Input
                  {...p}
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="pessoa@empresa.com.br"
                />
              )}
            </Field>
          </div>
          <Button type="submit" className="sm:mt-6" loading={inviting} disabled={!email.trim()}>
            Gerar convite
          </Button>
        </form>
      </Card>

      {actionError && <Notice tone="error">{actionError}</Notice>}

      <Card title="Usuários com acesso">
        {data.members.length === 0 ? (
          <EmptyState title="Ninguém com acesso ainda">Gere um convite acima.</EmptyState>
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.members.map((m) => (
              <li key={m.userId} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-slate-900">
                    {m.name} {!m.active && <Badge tone="amber">Ainda não definiu senha</Badge>}
                  </p>
                  <p className="truncate text-sm text-slate-600">{m.email}</p>
                  <p className="text-xs text-slate-400">
                    {m.role === 'ADMIN' ? 'Administrador' : 'Atendente'} · último acesso{' '}
                    {fmtRelative(m.lastLoginAt)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const created = await platformApi.passwordReset(tenantId, m.userId);
                        setLink({ title: `Redefinição de senha de ${m.name}`, link: created });
                      })
                    }
                  >
                    Link de nova senha
                  </Button>
                  <Button variant="ghost" size="sm" disabled={busy} onClick={() => setRemoving(m)}>
                    Remover
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Convites e links">
        {data.invites.length === 0 ? (
          <EmptyState title="Nenhum convite gerado" />
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.invites.map((i) => (
              <li key={i.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-900">
                    <span className="truncate">{i.email}</span>
                    <Badge tone={INVITE_STATUS[i.status].tone}>
                      {INVITE_STATUS[i.status].label}
                    </Badge>
                    {i.purpose === 'PASSWORD_RESET' && <Badge tone="indigo">Nova senha</Badge>}
                  </p>
                  <p className="text-xs text-slate-500">
                    Por {i.createdBy.name} em {fmtDateTime(i.createdAt)} ·{' '}
                    {i.status === 'USED'
                      ? `usado em ${fmtDateTime(i.usedAt)}`
                      : `vence em ${fmtDateTime(i.expiresAt)}`}
                  </p>
                </div>
                {i.status === 'PENDING' && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => run(() => platformApi.revokeInvite(tenantId, i.id))}
                  >
                    Revogar
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Modal
        open={link !== null}
        title={link?.title ?? ''}
        onClose={() => setLink(null)}
        footer={<Button onClick={() => setLink(null)}>Pronto</Button>}
      >
        {link && (
          <>
            <p>
              Copie o link e envie para a pessoa. Ele vale até {fmtDateTime(link.link.expiresAt)} e
              só pode ser usado uma vez. Por segurança, ele não aparece de novo.
            </p>
            <CopyField label="Link" value={link.link.url} />
          </>
        )}
      </Modal>

      <Modal
        open={removing !== null}
        title="Remover acesso"
        onClose={() => !busy && setRemoving(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setRemoving(null)} disabled={busy}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              loading={busy}
              onClick={() =>
                removing &&
                run(async () => {
                  await platformApi.removeMember(tenantId, removing.userId);
                  setRemoving(null);
                })
              }
            >
              Remover
            </Button>
          </>
        }
      >
        <p>
          {removing?.name} ({removing?.email}) perde o acesso a esta empresa na hora. A conta dele
          continua existindo.
        </p>
      </Modal>
    </div>
  );
}

// ───────────── Canais ─────────────

export function ChannelsTab({
  tenant,
  onChanged,
}: {
  tenant: TenantDetail;
  onChanged: () => void;
}) {
  const { data, setData, error, reload } = useLoader(
    () => platformApi.channels(tenant.id),
    [tenant.id],
  );
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  async function updateSimulator(
    body: { simulatorEnabled?: boolean; simulatorAccessCode?: string | null },
    success: string,
  ) {
    setBusy(true);
    setMessage(null);
    try {
      await platformApi.updateSettings(tenant.id, body);
      setData(await platformApi.channels(tenant.id));
      setMessage({ tone: 'success', text: success });
      setCode('');
      onChanged();
    } catch (e) {
      setMessage({
        tone: 'error',
        text:
          e instanceof PlatformApiError
            ? (e.fieldError('simulatorAccessCode') ?? e.message)
            : errorMessage(e),
      });
    } finally {
      setBusy(false);
    }
  }

  async function toggleChannel(channelId: string, active: boolean) {
    setBusy(true);
    setMessage(null);
    try {
      setData(await platformApi.updateChannel(tenant.id, channelId, active));
      onChanged();
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  if (error && !data) return <ErrorState message={errorMessage(error)} onRetry={reload} />;
  if (!data) return <Loading />;
  const simulatorUrl =
    typeof window === 'undefined'
      ? data.simulator.path
      : `${window.location.origin}${data.simulator.path}`;
  const whatsapp = data.accounts.filter((a) => a.channelType === 'WHATSAPP_CLOUD');

  return (
    <div className="flex flex-col gap-4">
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <Card
        title="Simulador"
        description="Conversa de demonstração pelo navegador, sem WhatsApp."
        actions={
          <Switch
            label={data.simulator.enabled ? 'Desligar simulador' : 'Ligar simulador'}
            checked={data.simulator.enabled}
            disabled={busy}
            onChange={(v) =>
              updateSimulator(
                { simulatorEnabled: v },
                v ? 'Simulador ligado.' : 'Simulador desligado.',
              )
            }
          />
        }
      >
        <div className="flex flex-col gap-4">
          <CopyField label="Link do simulador" value={simulatorUrl} />
          {tenant.status !== 'ACTIVE' && (
            <Notice tone="warn">
              Com a empresa suspensa ou arquivada, o simulador fica fora do ar.
            </Notice>
          )}
          <div>
            <p className="text-sm font-medium text-slate-800">Código de acesso</p>
            <p className="text-sm text-slate-600">
              {data.simulator.accessCodeRequired
                ? 'Exigido: o visitante informa o código antes de começar.'
                : 'Não exigido: qualquer pessoa com o link pode conversar.'}
            </p>
            <form
              className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-start"
              onSubmit={(e) => {
                e.preventDefault();
                void updateSimulator(
                  { simulatorAccessCode: code.trim() },
                  'Código de acesso definido.',
                );
              }}
            >
              <Input
                aria-label="Novo código de acesso"
                placeholder="Novo código (mínimo 4 caracteres)"
                value={code}
                maxLength={40}
                onChange={(e) => setCode(e.target.value)}
                className="sm:max-w-xs"
              />
              <Button type="submit" variant="secondary" disabled={busy || code.trim().length < 4}>
                {data.simulator.accessCodeRequired ? 'Trocar código' : 'Definir código'}
              </Button>
              {data.simulator.accessCodeRequired && (
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() =>
                    updateSimulator({ simulatorAccessCode: null }, 'Código de acesso removido.')
                  }
                >
                  Remover código
                </Button>
              )}
            </form>
          </div>
        </div>
      </Card>

      <Card
        title="WhatsApp"
        actions={
          <span title="A conexão pelo Embedded Signup da Meta ainda não está disponível.">
            <Button disabled aria-describedby="whatsapp-indisponivel">
              Conectar WhatsApp
            </Button>
          </span>
        }
      >
        <p id="whatsapp-indisponivel" className="text-sm text-slate-600">
          A conexão pelo Embedded Signup da Meta ainda não está disponível no console. Por enquanto,
          números de teste são ligados pela equipe técnica (script <code>whatsapp:link</code>).
        </p>
        {whatsapp.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">Nenhum número conectado.</p>
        ) : null}
      </Card>

      <Card
        title="Contas de canal"
        description="Como as mensagens recebidas encontram esta empresa."
      >
        <div className="-mx-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">
                  Canal
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Identificador
                </th>
                <th scope="col" className="hidden px-4 py-2 font-medium sm:table-cell">
                  Desde
                </th>
                <th scope="col" className="px-4 py-2 text-right font-medium">
                  Ativo
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.accounts.map((a) => (
                <tr key={a.id}>
                  <td className="px-4 py-2">{CHANNEL_LABEL[a.channelType]}</td>
                  <td className="px-4 py-2 font-mono text-xs break-all">
                    {a.externalId}
                    {a.displayPhone && <span className="ml-2 font-sans">({a.displayPhone})</span>}
                  </td>
                  <td className="hidden px-4 py-2 sm:table-cell">{fmtDate(a.createdAt)}</td>
                  <td className="px-4 py-2">
                    <div className="flex justify-end">
                      <Switch
                        label={`${a.active ? 'Desligar' : 'Ligar'} ${CHANNEL_LABEL[a.channelType]} ${a.externalId}`}
                        checked={a.active}
                        disabled={busy}
                        onChange={(v) => toggleChannel(a.id, v)}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

// ───────────── Uso e plano ─────────────

function currentPeriod() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function UsageTab({ tenantId }: { tenantId: string }) {
  const [period, setPeriod] = useState(currentPeriod);
  const { data, error, reload } = useLoader(
    () => platformApi.usage(tenantId, period),
    [tenantId, period],
  );
  const [editing, setEditing] = useState(false);

  if (error && !data) return <ErrorState message={errorMessage(error)} onRetry={reload} />;
  if (!data) return <Loading />;
  const plan = data.planDetails;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Mês">
          {(p) => (
            <Input
              {...p}
              type="month"
              value={period}
              max={currentPeriod()}
              onChange={(e) => e.target.value && setPeriod(e.target.value)}
              className="w-44"
            />
          )}
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Mensagens enviadas"
          value={fmtNumber(data.outbound.total)}
          hint={`${fmtNumber(data.outbound.bot)} do bot · ${fmtNumber(data.outbound.human)} de atendentes`}
        />
        <Stat
          label="Entregues no WhatsApp"
          value={fmtNumber(data.totals.delivered)}
          hint={
            data.usedPercent === null
              ? 'Sem plano'
              : `${data.usedPercent.toLocaleString('pt-BR')}% da franquia`
          }
          tone={data.overageMessages > 0 ? 'warn' : 'default'}
        />
        <Stat
          label="Excedente"
          value={fmtNumber(data.overageMessages)}
          hint={fmtMoney(data.overageCents)}
          tone={data.overageMessages > 0 ? 'warn' : 'default'}
        />
        <Stat
          label="Valor a faturar"
          value={fmtMoney(data.invoiceCents)}
          hint={`Custo estimado da Meta: ${fmtMoney(data.totals.estimatedCostCents)}`}
        />
      </div>
      <Card
        title="Consumo por categoria"
        description="Medido pelas confirmações de entrega do WhatsApp. É uma estimativa: a fatura oficial é a da Meta."
      >
        {data.byCategory.length === 0 ? (
          <EmptyState title="Sem consumo medido neste mês">
            O simulador não conta para a franquia; só mensagens entregues no WhatsApp.
          </EmptyState>
        ) : (
          <div className="-mx-4 overflow-x-auto">
            <table className="w-full min-w-[28rem] text-sm">
              <thead className="text-left text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Categoria
                  </th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">
                    Entregues
                  </th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">
                    Gratuitas (Meta)
                  </th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">
                    Custo estimado
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.byCategory.map((c) => (
                  <tr key={c.category}>
                    <td className="px-4 py-2">{CATEGORY_LABEL[c.category]}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{fmtNumber(c.delivered)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{fmtNumber(c.free)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">
                      {fmtMoney(c.estimatedCostCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Card
        title="Plano contratado"
        actions={
          <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
            Alterar plano
          </Button>
        }
      >
        {plan ? (
          <dl className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
            <div>
              <dt className="text-slate-500">Plano</dt>
              <dd className="font-medium">{PLAN_LABEL[plan.plan]}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Mensalidade</dt>
              <dd>{fmtMoney(plan.monthlyPriceCents)}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Implementação</dt>
              <dd>{fmtMoney(plan.setupFeeCents)}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Franquia</dt>
              <dd>{fmtNumber(plan.includedMessages)} mensagens/mês</dd>
            </div>
            <div>
              <dt className="text-slate-500">Excedente</dt>
              <dd>{fmtMoney(plan.overagePriceCents)} por mensagem</dd>
            </div>
            <div>
              <dt className="text-slate-500">Ciclo</dt>
              <dd>{plan.billingCycle === 'MONTHLY' ? 'Mensal' : 'Anual'}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Início</dt>
              <dd>{new Date(`${plan.startedAt}T12:00:00`).toLocaleDateString('pt-BR')}</dd>
            </div>
          </dl>
        ) : (
          <EmptyState title="Sem plano cadastrado" />
        )}
      </Card>
      {editing && (
        <PlanModal
          tenantId={tenantId}
          plan={plan}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            void reload();
          }}
        />
      )}
    </div>
  );
}

const toReais = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');
const toCents = (value: string) => {
  const n = Number(value.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
};

function PlanModal({
  tenantId,
  plan,
  onClose,
  onSaved,
}: {
  tenantId: string;
  plan: TenantPlanView | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const p = plan;
  const [kind, setKind] = useState(p?.plan ?? 'ESSENTIAL');
  const [monthly, setMonthly] = useState(toReais(p?.monthlyPriceCents ?? 24900));
  const [setup, setSetup] = useState(toReais(p?.setupFeeCents ?? 80000));
  const [included, setIncluded] = useState(String(p?.includedMessages ?? 1000));
  const [overage, setOverage] = useState(toReais(p?.overagePriceCents ?? 8));
  const [cycle, setCycle] = useState(p?.billingCycle ?? 'MONTHLY');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const body: UpdatePlanRequest = {
      plan: kind,
      billingCycle: cycle,
      monthlyPriceCents: toCents(monthly) ?? -1,
      setupFeeCents: toCents(setup) ?? -1,
      includedMessages: Number(included),
      overagePriceCents: toCents(overage) ?? -1,
    };
    if (
      [body.monthlyPriceCents, body.setupFeeCents, body.overagePriceCents].some((v) => v! < 0) ||
      !Number.isInteger(body.includedMessages) ||
      body.includedMessages! < 0
    ) {
      setError('Confira os valores: use números positivos, como 249,00.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await platformApi.updatePlan(tenantId, body);
      onSaved();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      title="Alterar plano"
      onClose={() => !busy && onClose()}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button loading={busy} onClick={save}>
            Salvar
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Plano">
          {(f) => (
            <Select
              {...f}
              value={kind}
              onChange={(e) => {
                const next = e.target.value as typeof kind;
                setKind(next);
                if (next === 'ESSENTIAL') {
                  setMonthly('249,00');
                  setSetup('800,00');
                  setIncluded('1000');
                } else if (next === 'PROFESSIONAL') {
                  setMonthly('449,00');
                  setSetup('1500,00');
                  setIncluded('3000');
                }
              }}
            >
              {Object.entries(PLAN_LABEL).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Ciclo">
          {(f) => (
            <Select {...f} value={cycle} onChange={(e) => setCycle(e.target.value as typeof cycle)}>
              <option value="MONTHLY">Mensal</option>
              <option value="ANNUAL">Anual</option>
            </Select>
          )}
        </Field>
        <Field label="Mensalidade (R$)">
          {(f) => (
            <Input
              {...f}
              inputMode="decimal"
              value={monthly}
              onChange={(e) => setMonthly(e.target.value)}
            />
          )}
        </Field>
        <Field label="Implementação (R$)">
          {(f) => (
            <Input
              {...f}
              inputMode="decimal"
              value={setup}
              onChange={(e) => setSetup(e.target.value)}
            />
          )}
        </Field>
        <Field label="Mensagens incluídas por mês">
          {(f) => (
            <Input
              {...f}
              inputMode="numeric"
              value={included}
              onChange={(e) => setIncluded(e.target.value)}
            />
          )}
        </Field>
        <Field label="Preço por mensagem excedente (R$)">
          {(f) => (
            <Input
              {...f}
              inputMode="decimal"
              value={overage}
              onChange={(e) => setOverage(e.target.value)}
            />
          )}
        </Field>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
    </Modal>
  );
}
