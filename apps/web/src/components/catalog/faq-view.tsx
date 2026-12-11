'use client';

import {
  createFaqRequestSchema,
  updateFaqRequestSchema,
  WHATSAPP_LIMITS,
  type FaqEntryView,
} from '@rhrosa/contracts';
import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { PageContainer, PageHeader } from '@/components/panel/panel-shell';
import { Badge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/components/ui/cn';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { Field, Input, Switch, Textarea } from '@/components/ui/field';
import {
  IconArrowDown,
  IconArrowUp,
  IconEdit,
  IconHelp,
  IconPlus,
  IconTrash,
} from '@/components/ui/icons';
import { Alert, EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { useResource } from '@/hooks/use-resource';
import { ApiRequestError, errorMessage } from '@/lib/http';
import { panelApi } from '@/lib/panel-api';

const SOURCE_LABEL = {
  MANUAL: null,
  AUTO_SERVICES: 'Automática · serviços',
  AUTO_HOURS: 'Automática · horários',
} as const;

const isAuto = (f: FaqEntryView) => f.source !== 'MANUAL';

/** Campo de palavras-chave: Enter ou vírgula adiciona; botão remove. */
function KeywordsInput({
  value,
  onChange,
  error,
}: {
  value: string[];
  onChange: (v: string[]) => void;
  error?: string;
}) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const parts = draft
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (!parts.length) return;
    onChange([...new Set([...value, ...parts])].slice(0, 30));
    setDraft('');
  };
  return (
    <Field
      label="Palavras-chave"
      error={error}
      hint="Ajudam o bot a reconhecer a pergunta digitada. Enter ou vírgula adiciona."
    >
      {(p) => (
        <div className="flex flex-col gap-2">
          {value.length > 0 && (
            <ul className="flex flex-wrap gap-1.5" aria-label="Palavras-chave adicionadas">
              {value.map((k) => (
                <li
                  key={k}
                  className="inline-flex items-center gap-1 rounded-full bg-stone-100 py-0.5 pr-1 pl-2.5 text-xs font-medium text-stone-800"
                >
                  {k}
                  <button
                    type="button"
                    onClick={() => onChange(value.filter((x) => x !== k))}
                    aria-label={`Remover ${k}`}
                    className="rounded-full px-1.5 text-stone-500 hover:bg-stone-200 hover:text-stone-900 focus-visible:outline-2 focus-visible:outline-brand-600"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Input
            {...p}
            value={draft}
            maxLength={60}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={add}
            onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
              if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault();
                add();
              }
            }}
            placeholder="ex.: preço, valor, quanto custa"
          />
        </div>
      )}
    </Field>
  );
}

function FaqDialog({
  entry,
  onClose,
  onSaved,
}: {
  entry: FaqEntryView | null;
  onClose: () => void;
  onSaved: (f: FaqEntryView) => void;
}) {
  const toast = useToast();
  const auto = entry ? isAuto(entry) : false;
  const [title, setTitle] = useState(entry?.title ?? '');
  const [answer, setAnswer] = useState(entry?.answer ?? '');
  const [keywords, setKeywords] = useState<string[]>(entry?.keywords ?? []);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const body = auto ? { keywords } : { title, answer, keywords };
    const parsed = entry
      ? updateFaqRequestSchema.safeParse(body)
      : createFaqRequestSchema.safeParse(body);
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const i of parsed.error.issues) errs[String(i.path[0])] ??= i.message;
      setErrors(errs);
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const saved = entry
        ? await panelApi.faq.update(
            entry.id,
            auto ? { keywords } : { title: title.trim(), answer: answer.trim(), keywords },
          )
        : await panelApi.faq.create({ title: title.trim(), answer: answer.trim(), keywords });
      toast.success(entry ? 'Pergunta atualizada.' : 'Pergunta criada.');
      onSaved(saved);
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'VALIDATION_FAILED')
        setErrors(err.fieldErrors());
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      busy={saving}
      size="lg"
      title={entry ? 'Editar pergunta' : 'Nova pergunta'}
      description={
        auto
          ? 'Resposta automática: o texto é gerado a partir dos serviços ou do horário. Aqui você ajusta só as palavras-chave.'
          : 'O título aparece na lista de dúvidas que o bot envia.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" form="form-faq" loading={saving}>
            Salvar
          </Button>
        </>
      }
    >
      <form id="form-faq" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {formError && <Alert tone="danger">{formError}</Alert>}
        <Field
          label="Título"
          error={errors.title}
          hint={
            auto
              ? 'Gerado automaticamente.'
              : `${title.length}/${WHATSAPP_LIMITS.listItemTitleMaxLength} caracteres`
          }
        >
          {(p) => (
            <Input
              {...p}
              value={title}
              readOnly={auto}
              disabled={auto}
              maxLength={WHATSAPP_LIMITS.listItemTitleMaxLength}
              onChange={(e) => setTitle(e.target.value)}
            />
          )}
        </Field>
        <Field
          label="Resposta"
          error={errors.answer}
          hint={auto ? 'Texto que o bot envia hoje.' : undefined}
        >
          {(p) => (
            <Textarea
              {...p}
              rows={6}
              value={answer}
              readOnly={auto}
              disabled={auto}
              maxLength={WHATSAPP_LIMITS.bodyMaxLength}
              onChange={(e) => setAnswer(e.target.value)}
            />
          )}
        </Field>
        <KeywordsInput value={keywords} onChange={setKeywords} error={errors.keywords} />
      </form>
    </Dialog>
  );
}

/** Perguntas frequentes (spec 3.17): as automáticas não são apagáveis nem editáveis no texto. */
export function FaqView() {
  const toast = useToast();
  const res = useResource(() => panelApi.faq.list(), []);
  const [editing, setEditing] = useState<FaqEntryView | 'new' | null>(null);
  const [deleting, setDeleting] = useState<FaqEntryView | null>(null);
  const [busy, setBusy] = useState(false);

  const items = res.data ? [...res.data.items].sort((a, b) => a.sortOrder - b.sortOrder) : [];

  const upsert = (f: FaqEntryView) =>
    res.setData((d) => ({
      items: d.items.some((i) => i.id === f.id)
        ? d.items.map((i) => (i.id === f.id ? f : i))
        : [...d.items, f],
    }));

  async function toggle(f: FaqEntryView) {
    setBusy(true);
    try {
      upsert(await panelApi.faq.update(f.id, { active: !f.active }));
      toast.success(
        f.active ? 'Pergunta desativada: o bot não a oferece mais.' : 'Pergunta ativada.',
      );
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  /** Troca de posição com a vizinha e regrava a ordem (0, 10, 20…) do que mudou. */
  async function move(index: number, dir: -1 | 1) {
    const target = index + dir;
    if (target < 0 || target >= items.length) return;
    const order = [...items];
    [order[index], order[target]] = [order[target]!, order[index]!];
    const changes = order
      .map((f, i) => ({ f, sortOrder: i * 10 }))
      .filter(({ f, sortOrder }) => f.sortOrder !== sortOrder);
    setBusy(true);
    try {
      const saved = await Promise.all(
        changes.map(({ f, sortOrder }) => panelApi.faq.update(f.id, { sortOrder })),
      );
      saved.forEach(upsert);
    } catch (e) {
      toast.error(errorMessage(e));
      void res.reload();
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!deleting) return;
    try {
      await panelApi.faq.remove(deleting.id);
      res.setData((d) => ({ items: d.items.filter((i) => i.id !== deleting.id) }));
      toast.success('Pergunta removida.');
      setDeleting(null);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  return (
    <PageContainer className="max-w-4xl">
      <PageHeader
        title="Perguntas frequentes"
        description="Respostas que o bot dá quando o cliente escolhe “Tirar dúvidas”. A ordem aqui é a ordem da lista."
        actions={
          <Button icon={<IconPlus className="size-4" />} onClick={() => setEditing('new')}>
            Nova pergunta
          </Button>
        }
      />
      {res.status === 'loading' && <LoadingState />}
      {res.status === 'error' && !res.data && (
        <ErrorState message={res.error} onRetry={res.retry} />
      )}
      {res.data && items.length === 0 && (
        <Card>
          <EmptyState
            icon={<IconHelp />}
            title="Nenhuma pergunta cadastrada"
            description="Cadastre as dúvidas mais comuns dos seus clientes."
          />
        </Card>
      )}
      {items.length > 0 && (
        <ol className="flex flex-col gap-3">
          {items.map((f, i) => (
            <li key={f.id}>
              <Card className={cn('p-4', !f.active && 'bg-stone-50')}>
                <div className="flex flex-wrap items-start gap-3">
                  <div className="min-w-0 flex-1 basis-64">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2
                        className={cn(
                          'font-semibold',
                          f.active ? 'text-stone-900' : 'text-stone-500',
                        )}
                      >
                        {f.title}
                      </h2>
                      {SOURCE_LABEL[f.source] && (
                        <Badge tone="info">{SOURCE_LABEL[f.source]}</Badge>
                      )}
                      {!f.active && <Badge>Inativa</Badge>}
                    </div>
                    <p className="mt-1 line-clamp-3 text-sm whitespace-pre-line text-stone-600">
                      {f.answer}
                    </p>
                    {f.keywords.length > 0 && (
                      <p className="mt-2 text-xs text-stone-500">
                        <span className="font-medium">Palavras-chave:</span> {f.keywords.join(', ')}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <IconButton
                      label={`Subir “${f.title}”`}
                      disabled={busy || i === 0}
                      onClick={() => move(i, -1)}
                    >
                      <IconArrowUp className="size-4" />
                    </IconButton>
                    <IconButton
                      label={`Descer “${f.title}”`}
                      disabled={busy || i === items.length - 1}
                      onClick={() => move(i, 1)}
                    >
                      <IconArrowDown className="size-4" />
                    </IconButton>
                    <IconButton label={`Editar “${f.title}”`} onClick={() => setEditing(f)}>
                      <IconEdit className="size-4" />
                    </IconButton>
                    {!isAuto(f) && (
                      <IconButton
                        label={`Remover “${f.title}”`}
                        onClick={() => setDeleting(f)}
                        className="hover:bg-red-50 hover:text-red-700"
                      >
                        <IconTrash className="size-4" />
                      </IconButton>
                    )}
                    <span className="ml-2">
                      <Switch
                        checked={f.active}
                        disabled={busy}
                        onChange={() => toggle(f)}
                        label={`${f.active ? 'Desativar' : 'Ativar'} “${f.title}”`}
                      />
                    </span>
                  </div>
                </div>
              </Card>
            </li>
          ))}
        </ol>
      )}
      {editing && (
        <FaqDialog
          key={editing === 'new' ? 'new' : editing.id}
          entry={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(f) => {
            upsert(f);
            setEditing(null);
          }}
        />
      )}
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        title="Remover pergunta?"
        description={
          deleting
            ? `“${deleting.title}” deixa de aparecer para os clientes. Não dá para desfazer.`
            : undefined
        }
        confirmLabel="Remover"
        danger
      />
    </PageContainer>
  );
}
