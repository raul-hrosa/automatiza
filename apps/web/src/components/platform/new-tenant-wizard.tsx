'use client';

import {
  BRAZIL_TIMEZONES,
  suggestSlug,
  WEEKDAYS,
  type BusinessHours,
  type BusinessTemplateView,
  type CreateTenantResponse,
  type TemplateServiceInput,
  type Vocabulary,
  type Weekday,
} from '@rhrosa/contracts';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { platformApi, PlatformApiError } from './api';
import { BUSINESS_LABEL, errorMessage, useLoader } from './labels';
import { PageHeader } from './shell';
import {
  Button,
  Card,
  CopyField,
  cx,
  ErrorState,
  Field,
  Input,
  Loading,
  Notice,
  Select,
} from './ui';

const STEPS = ['Dados', 'Modelo', 'Primeiro admin'] as const;
const DAY_LABEL: Record<Weekday, string> = {
  mon: 'Segunda',
  tue: 'Terça',
  wed: 'Quarta',
  thu: 'Quinta',
  fri: 'Sexta',
  sat: 'Sábado',
  sun: 'Domingo',
};
const VOCAB_LABEL: Record<keyof Vocabulary, string> = {
  customer: 'Cliente (ex.: paciente)',
  service: 'Serviço (singular)',
  services: 'Serviços (plural)',
  appointment: 'Agendamento (ex.: consulta)',
};
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RANGE_RE = /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/;

const hoursToText = (ranges: BusinessHours[Weekday]) =>
  ranges.map((r) => `${r.start}-${r.end}`).join(', ');

function textToHours(text: string): BusinessHours[Weekday] | null {
  const parts = text
    .split(',')
    .map((p) => p.replace(/\s+/g, ''))
    .filter(Boolean);
  if (!parts.every((p) => RANGE_RE.test(p))) return null;
  const ranges = parts.map((p) => {
    const [start, end] = p.split('-') as [string, string];
    return { start, end };
  });
  return ranges.every((r) => r.start < r.end) ? ranges : null;
}

/** Assistente "Nova empresa" em três passos (spec 16.3). */
export function NewTenantWizard() {
  const templates = useLoader(() => platformApi.templates(), []);
  const [step, setStep] = useState(0);

  // Passo 1
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [timezone, setTimezone] = useState<string>('America/Sao_Paulo');
  const [businessType, setBusinessType] = useState<BusinessTemplateView['businessType']>('CLINIC');

  // Passo 2 (preenchido a partir do modelo)
  const [services, setServices] = useState<TemplateServiceInput[]>([]);
  const [hoursText, setHoursText] = useState<Record<Weekday, string>>(
    {} as Record<Weekday, string>,
  );
  const [vocabulary, setVocabulary] = useState<Vocabulary | null>(null);
  const [welcome, setWelcome] = useState('');
  const [templateFor, setTemplateFor] = useState<string | null>(null);

  // Passo 3
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<CreateTenantResponse | null>(null);

  const template = templates.data?.items.find((t) => t.businessType === businessType);

  // Ao trocar de ramo, o passo 2 recomeça do modelo escolhido.
  useEffect(() => {
    if (!template || templateFor === template.businessType) return;
    setTemplateFor(template.businessType);
    setServices(template.services.map((s) => ({ ...s })));
    setHoursText(
      Object.fromEntries(
        WEEKDAYS.map((d) => [d, hoursToText(template.businessHours[d])]),
      ) as Record<Weekday, string>,
    );
    setVocabulary({ ...template.vocabulary });
    setWelcome(template.messages.welcome);
  }, [template, templateFor]);

  useEffect(() => {
    if (!slugTouched) setSlug(suggestSlug(name));
  }, [name, slugTouched]);

  function validateStep(index: number) {
    const next: Record<string, string> = {};
    if (index === 0) {
      if (name.trim().length < 2) next['name'] = 'Informe o nome da empresa';
      if (slug.length < 3) next['slug'] = 'Use pelo menos 3 caracteres';
      else if (!SLUG_RE.test(slug))
        next['slug'] = 'Use só letras minúsculas, números e hífens (sem hífen no início ou no fim)';
    }
    if (index === 1) {
      services.forEach((s, i) => {
        if (!s.name.trim()) next[`service-${i}`] = 'Informe o nome';
        else if (s.name.length > 24) next[`service-${i}`] = 'Use no máximo 24 caracteres';
        if (!Number.isInteger(s.durationMinutes) || s.durationMinutes < 5)
          next[`duration-${i}`] = 'Mínimo de 5 min';
      });
      for (const d of WEEKDAYS) {
        if (textToHours(hoursText[d] ?? '') === null)
          next[`hours-${d}`] = 'Use 08:00-12:00, 13:00-18:00';
      }
      if (vocabulary) {
        for (const key of Object.keys(vocabulary) as (keyof Vocabulary)[]) {
          if (!vocabulary[key].trim()) next[`vocab-${key}`] = 'Obrigatório';
        }
      }
      if (!welcome.trim()) next['welcome'] = 'Informe a mensagem de boas-vindas';
    }
    if (index === 2 && adminEmail.trim() && !/^\S+@\S+\.\S+$/.test(adminEmail.trim())) {
      next['adminEmail'] = 'E-mail inválido';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  function goNext(e: FormEvent) {
    e.preventDefault();
    if (!validateStep(step)) return;
    if (step < STEPS.length - 1) {
      setStep(step + 1);
      return;
    }
    void submit();
  }

  async function submit() {
    setSubmitting(true);
    setSubmitError(null);
    try {
      const businessHours = Object.fromEntries(
        WEEKDAYS.map((d) => [d, textToHours(hoursText[d] ?? '') ?? []]),
      ) as BusinessHours;
      const res = await platformApi.createTenant({
        name: name.trim(),
        slug,
        businessType,
        timezone,
        template: {
          services: services.map((s) => ({
            name: s.name.trim(),
            durationMinutes: s.durationMinutes,
            ...(s.description?.trim() ? { description: s.description.trim() } : {}),
          })),
          businessHours,
          ...(vocabulary ? { vocabulary } : {}),
          messages: { welcome: welcome.trim() },
        },
        ...(adminEmail.trim()
          ? {
              firstAdmin: {
                email: adminEmail.trim(),
                ...(adminName.trim() ? { name: adminName.trim() } : {}),
              },
            }
          : {}),
      });
      setResult(res);
    } catch (e) {
      if (e instanceof PlatformApiError) {
        const slugError = e.fieldError('slug');
        if (slugError) {
          setErrors({ slug: e.code === 'CONFLICT' ? e.message : slugError });
          setStep(0);
          return;
        }
      }
      setSubmitError(errorMessage(e));
    } finally {
      setSubmitting(false);
    }
  }

  if (result) return <Done result={result} />;

  return (
    <>
      <PageHeader
        title="Nova empresa"
        back={{ href: '/platform/empresas', label: 'Empresas' }}
        description="O modelo do ramo traz serviços, horários, vocabulário, perguntas frequentes e módulos."
      />
      <ol className="mb-6 flex gap-2" aria-label="Etapas">
        {STEPS.map((label, i) => (
          <li
            key={label}
            aria-current={i === step ? 'step' : undefined}
            className={cx(
              'flex flex-1 items-center gap-2 rounded-md border px-3 py-2 text-sm',
              i === step
                ? 'border-indigo-300 bg-indigo-50 font-medium text-indigo-800'
                : i < step
                  ? 'border-slate-200 bg-white text-slate-600'
                  : 'border-slate-200 bg-white text-slate-400',
            )}
          >
            <span
              aria-hidden
              className={cx(
                'grid size-6 shrink-0 place-items-center rounded-full text-xs',
                i <= step ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-600',
              )}
            >
              {i < step ? '✓' : i + 1}
            </span>
            <span className="hidden sm:inline">{label}</span>
            <span className="sr-only sm:hidden">{label}</span>
          </li>
        ))}
      </ol>

      {templates.error && !templates.data ? (
        <ErrorState message={errorMessage(templates.error)} onRetry={templates.reload} />
      ) : !templates.data || !vocabulary ? (
        <Loading label="Carregando modelos…" />
      ) : (
        <form onSubmit={goNext} noValidate className="flex flex-col gap-6">
          {step === 0 && (
            <Card title="1. Dados da empresa">
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Nome" error={errors['name']}>
                  {(p) => (
                    <Input
                      {...p}
                      value={name}
                      autoFocus
                      maxLength={80}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Ex.: Clínica Bem Viver"
                    />
                  )}
                </Field>
                <Field
                  label="Endereço (slug)"
                  hint={`Link do simulador: /simulator/${slug || '…'}`}
                  error={errors['slug']}
                >
                  {(p) => (
                    <Input
                      {...p}
                      value={slug}
                      maxLength={40}
                      onChange={(e) => {
                        setSlugTouched(true);
                        setSlug(e.target.value.toLowerCase());
                      }}
                    />
                  )}
                </Field>
                <Field label="Fuso horário">
                  {(p) => (
                    <Select {...p} value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                      {BRAZIL_TIMEZONES.map((tz) => (
                        <option key={tz} value={tz}>
                          {tz.replace('America/', '').replace('_', ' ')}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              </div>
              <fieldset className="mt-5">
                <legend className="text-sm font-medium text-slate-800">Ramo</legend>
                <div className="mt-2 grid gap-3 sm:grid-cols-3">
                  {templates.data.items.map((t) => (
                    <label
                      key={t.businessType}
                      className={cx(
                        'flex cursor-pointer flex-col gap-1 rounded-lg border p-3 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-indigo-600',
                        businessType === t.businessType
                          ? 'border-indigo-500 bg-indigo-50'
                          : 'border-slate-200 bg-white hover:border-slate-300',
                      )}
                    >
                      <span className="flex items-center gap-2 font-medium">
                        <input
                          type="radio"
                          name="businessType"
                          value={t.businessType}
                          checked={businessType === t.businessType}
                          onChange={() => setBusinessType(t.businessType)}
                          className="accent-indigo-600"
                        />
                        {t.label}
                      </span>
                      <span className="text-slate-500">
                        {t.services.length > 0
                          ? t.services.map((s) => s.name).join(', ')
                          : 'Sem serviços iniciais'}
                      </span>
                      <span className="text-xs text-slate-500">
                        Módulos:{' '}
                        {t.modules
                          .map((m) => (m === 'scheduling' ? 'Agendamento' : 'Perguntas frequentes'))
                          .join(' e ')}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            </Card>
          )}

          {step === 1 && (
            <>
              <Card
                title={`2. Modelo: ${BUSINESS_LABEL[businessType]}`}
                description="Tudo aqui pode ser ajustado antes de criar. Depois, a empresa edita os próprios dados."
              >
                <h3 className="text-sm font-semibold text-slate-800">
                  {vocabulary.services.charAt(0).toUpperCase() + vocabulary.services.slice(1)}
                </h3>
                {services.length === 0 && (
                  <p className="mt-2 text-sm text-slate-500">Nenhum. Pode cadastrar depois.</p>
                )}
                <ul className="mt-2 flex flex-col gap-3">
                  {services.map((s, i) => (
                    <li key={i} className="grid grid-cols-[1fr_7rem_auto] items-start gap-2">
                      <Field label={`Nome ${i + 1}`} error={errors[`service-${i}`]}>
                        {(p) => (
                          <Input
                            {...p}
                            value={s.name}
                            maxLength={24}
                            onChange={(e) =>
                              setServices((list) =>
                                list.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)),
                              )
                            }
                          />
                        )}
                      </Field>
                      <Field label="Minutos" error={errors[`duration-${i}`]}>
                        {(p) => (
                          <Input
                            {...p}
                            type="number"
                            min={5}
                            max={600}
                            step={5}
                            value={s.durationMinutes}
                            onChange={(e) =>
                              setServices((list) =>
                                list.map((x, j) =>
                                  j === i ? { ...x, durationMinutes: Number(e.target.value) } : x,
                                ),
                              )
                            }
                          />
                        )}
                      </Field>
                      <Button
                        variant="ghost"
                        className="mt-6"
                        aria-label={`Remover ${s.name || `item ${i + 1}`}`}
                        onClick={() => setServices((list) => list.filter((_, j) => j !== i))}
                      >
                        Remover
                      </Button>
                    </li>
                  ))}
                </ul>
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-3"
                  onClick={() =>
                    setServices((list) => [...list, { name: '', durationMinutes: 30 }])
                  }
                >
                  Adicionar
                </Button>
              </Card>

              <Card
                title="Horário de funcionamento"
                description="Blocos separados por vírgula, ex.: 08:00-12:00, 13:00-18:00. Vazio = fechado."
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  {WEEKDAYS.map((d) => (
                    <Field key={d} label={DAY_LABEL[d]} error={errors[`hours-${d}`]}>
                      {(p) => (
                        <Input
                          {...p}
                          value={hoursText[d] ?? ''}
                          placeholder="Fechado"
                          onChange={(e) => setHoursText((h) => ({ ...h, [d]: e.target.value }))}
                        />
                      )}
                    </Field>
                  ))}
                </div>
              </Card>

              <Card title="Vocabulário e boas-vindas">
                <div className="grid gap-3 sm:grid-cols-2">
                  {(Object.keys(VOCAB_LABEL) as (keyof Vocabulary)[]).map((key) => (
                    <Field key={key} label={VOCAB_LABEL[key]} error={errors[`vocab-${key}`]}>
                      {(p) => (
                        <Input
                          {...p}
                          value={vocabulary[key]}
                          maxLength={30}
                          onChange={(e) =>
                            setVocabulary((v) => (v ? { ...v, [key]: e.target.value } : v))
                          }
                        />
                      )}
                    </Field>
                  ))}
                </div>
                <div className="mt-4">
                  <Field
                    label="Mensagem de boas-vindas"
                    hint="{tenantName} vira o nome da empresa."
                    error={errors['welcome']}
                  >
                    {(p) => (
                      <textarea
                        {...p}
                        rows={3}
                        maxLength={500}
                        value={welcome}
                        onChange={(e) => setWelcome(e.target.value)}
                        className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                      />
                    )}
                  </Field>
                </div>
                {template && template.faq.length > 0 && (
                  <p className="mt-4 text-sm text-slate-500">
                    Perguntas frequentes do modelo: {template.faq.map((f) => f.title).join(', ')}{' '}
                    (mais as automáticas de horário e serviços).
                  </p>
                )}
              </Card>
            </>
          )}

          {step === 2 && (
            <Card
              title="3. Primeiro admin"
              description="Ao concluir, o console mostra o link de convite para copiar e enviar. Não enviamos e-mail."
            >
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Nome">
                  {(p) => (
                    <Input
                      {...p}
                      value={adminName}
                      maxLength={80}
                      autoFocus
                      onChange={(e) => setAdminName(e.target.value)}
                    />
                  )}
                </Field>
                <Field
                  label="E-mail"
                  hint="Deixe em branco para convidar depois."
                  error={errors['adminEmail']}
                >
                  {(p) => (
                    <Input
                      {...p}
                      type="email"
                      autoComplete="off"
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                    />
                  )}
                </Field>
              </div>
              <dl className="mt-5 grid gap-2 rounded-md bg-slate-50 p-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-slate-500">Empresa</dt>
                  <dd className="font-medium">{name}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Endereço</dt>
                  <dd className="font-medium">{slug}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Ramo</dt>
                  <dd>{BUSINESS_LABEL[businessType]}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">{vocabulary.services}</dt>
                  <dd>{services.length}</dd>
                </div>
              </dl>
            </Card>
          )}

          {submitError && <Notice tone="error">{submitError}</Notice>}

          <div className="flex flex-wrap justify-between gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setErrors({});
                setStep((s) => Math.max(0, s - 1));
              }}
              disabled={step === 0 || submitting}
            >
              Voltar
            </Button>
            <Button type="submit" loading={submitting}>
              {step < STEPS.length - 1 ? 'Continuar' : 'Criar empresa'}
            </Button>
          </div>
        </form>
      )}
    </>
  );
}

function Done({ result }: { result: CreateTenantResponse }) {
  return (
    <>
      <PageHeader
        title="Empresa criada"
        back={{ href: '/platform/empresas', label: 'Empresas' }}
        description={`${result.tenant.name} está pronta para uso.`}
      />
      <div className="flex flex-col gap-4">
        {result.invite ? (
          <Card
            title="Link de convite do primeiro admin"
            description={`Para ${result.invite.email}. Vale até ${new Date(result.invite.expiresAt).toLocaleString('pt-BR')} e só pode ser usado uma vez.`}
          >
            <CopyField label="Link de convite" value={result.invite.url} />
            <p className="mt-2 text-xs text-slate-500">
              Este link não aparece de novo. Se perder, gere outro na aba Usuários.
            </p>
          </Card>
        ) : (
          <Notice tone="info">Nenhum admin convidado. Convide pela aba Usuários da empresa.</Notice>
        )}
        <Card title="Simulador" description="Para testar o atendimento da empresa.">
          <CopyField label="Link do simulador" value={result.simulatorUrl} />
        </Card>
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/platform/empresas/${result.tenant.id}`}
            className="inline-flex items-center rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            Abrir a empresa
          </Link>
          <Link
            href="/platform/empresas"
            className="inline-flex items-center rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
          >
            Voltar à lista
          </Link>
        </div>
      </div>
    </>
  );
}
