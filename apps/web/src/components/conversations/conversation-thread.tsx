'use client';

import {
  sendMessageRequestSchema,
  type ConversationDetail,
  type MessageView,
} from '@rhrosa/contracts';
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { usePanel } from '@/components/panel/panel-context';
import { Badge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { cn } from '@/components/ui/cn';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { IconChevronLeft, IconInfo, IconSend } from '@/components/ui/icons';
import { Alert, ErrorState, LoadingState } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { useInterval } from '@/hooks/use-resource';
import { contactLabel, formatLongDay, formatPhone, localDateOf } from '@/lib/format';
import { ApiRequestError, errorMessage } from '@/lib/http';
import { CHANNEL_LABEL, conversationBadge } from '@/lib/labels';
import { panelApi } from '@/lib/panel-api';
import { ContactPanel } from './contact-panel';
import { MessageItem } from './message-item';

const POLL_MS = 3_000;
const WINDOW_CLOSED_TEXT = 'Sem mensagem do contato há mais de 24h: só é possível enviar template';

function mergeMessages(prev: MessageView[], next: MessageView[]): MessageView[] {
  if (next.length === 0) return prev;
  const seen = new Set(prev.map((m) => m.id));
  const merged = [...prev, ...next.filter((m) => !seen.has(m.id))];
  merged.sort((a, b) =>
    BigInt(a.seq) < BigInt(b.seq) ? -1 : BigInt(a.seq) > BigInt(b.seq) ? 1 : 0,
  );
  return merged;
}

/**
 * Colunas 2 e 3 das Conversas: mensagens com polling pelo cursor (3 s), envio,
 * Assumir / Devolver ao bot / Encerrar e o painel do contato.
 */
export function ConversationThread({
  conversationId,
  onBack,
  onChanged,
  showContactLink = true,
}: {
  conversationId: string;
  /** Telas estreitas: volta para a lista. */
  onBack?: () => void;
  /** Avisa a lista e o selo depois de uma ação. */
  onChanged?: () => void;
  showContactLink?: boolean;
}) {
  const { timezone, refreshSummary } = usePanel();
  const toast = useToast();
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [messages, setMessages] = useState<MessageView[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sendError, setSendError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [busy, setBusy] = useState<'HUMAN' | 'BOT' | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [windowClosed, setWindowClosed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const lastId = useRef<string | undefined>(undefined);
  const polling = useRef(false);

  const refreshDetail = useCallback(async () => {
    try {
      setDetail(await panelApi.conversations.detail(conversationId));
    } catch {
      // O polling tenta de novo.
    }
  }, [conversationId]);

  useEffect(() => {
    let cancelled = false;
    setDetail(null);
    setMessages(null);
    setLoadError(null);
    setDraft('');
    setSendError(null);
    setWindowClosed(false);
    lastId.current = undefined;
    nearBottom.current = true;
    Promise.all([
      panelApi.conversations.detail(conversationId),
      panelApi.conversations.messages(conversationId),
    ])
      .then(([d, m]) => {
        if (cancelled) return;
        setDetail(d);
        setMessages(m.items);
        lastId.current = m.items[m.items.length - 1]?.id;
      })
      .catch((e: unknown) => {
        if (!cancelled) setLoadError(errorMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, [conversationId, attempt]);

  const poll = useCallback(async () => {
    if (polling.current || messages === null) return;
    polling.current = true;
    try {
      const res = await panelApi.conversations.messages(conversationId, lastId.current);
      if (res.items.length > 0) {
        lastId.current = res.items[res.items.length - 1]?.id ?? lastId.current;
        setMessages((prev) => mergeMessages(prev ?? [], res.items));
        // Mensagem nova pode mudar o modo, a etapa ou os agendamentos.
        void refreshDetail();
        if (res.items.some((m) => m.senderType === 'SYSTEM' || m.direction === 'INBOUND')) {
          onChanged?.();
        }
      }
    } catch {
      // Falha passageira: tenta no próximo ciclo.
    } finally {
      polling.current = false;
    }
  }, [conversationId, messages, refreshDetail, onChanged]);

  useInterval(() => void poll(), messages === null ? null : POLL_MS);

  // Rola até o fim quando chega mensagem e o usuário já estava no fim.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && nearBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const afterAction = useCallback(() => {
    refreshSummary();
    onChanged?.();
    void refreshDetail();
    void poll();
  }, [refreshSummary, onChanged, refreshDetail, poll]);

  async function setMode(mode: 'HUMAN' | 'BOT') {
    setBusy(mode);
    try {
      const state = await panelApi.conversations.setMode(conversationId, mode);
      setDetail((d) => (d ? { ...d, ...state } : d));
      toast.success(
        mode === 'HUMAN' ? 'Você assumiu o atendimento.' : 'Conversa devolvida ao bot.',
      );
      afterAction();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function close() {
    try {
      const state = await panelApi.conversations.close(conversationId);
      setDetail((d) => (d ? { ...d, ...state } : d));
      setConfirmClose(false);
      toast.success('Conversa encerrada.');
      afterAction();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  async function send(e?: FormEvent) {
    e?.preventDefault();
    const parsed = sendMessageRequestSchema.safeParse({ text: draft });
    if (!parsed.success) {
      setSendError(parsed.error.issues[0]?.message ?? 'Escreva a mensagem');
      return;
    }
    setSending(true);
    setSendError(null);
    try {
      const res = await panelApi.conversations.send(conversationId, parsed.data.text);
      const tookOver = detail?.mode === 'BOT';
      setDraft('');
      nearBottom.current = true;
      setDetail((d) => (d ? { ...d, ...res.conversation } : d));
      setMessages((prev) => mergeMessages(prev ?? [], [res.message]));
      if (tookOver) toast.info('Você assumiu o atendimento.');
      afterAction();
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'WINDOW_CLOSED') {
        setWindowClosed(true);
      } else {
        setSendError(errorMessage(err));
      }
    } finally {
      setSending(false);
    }
  }

  if (loadError) {
    return (
      <div className="flex flex-1 flex-col">
        {onBack && <BackBar onBack={onBack} />}
        <ErrorState
          message={loadError}
          onRetry={() => {
            setLoadError(null);
            setAttempt((n) => n + 1);
          }}
        />
      </div>
    );
  }
  if (!detail || !messages) return <LoadingState className="flex-1" label="Abrindo a conversa…" />;

  const badge = conversationBadge(detail);
  const open = detail.status === 'OPEN';
  const windowExpired =
    windowClosed ||
    (!!detail.replyWindowEndsAt && new Date(detail.replyWindowEndsAt).getTime() < Date.now());
  const name = contactLabel(detail.contact);

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <section aria-label={`Conversa com ${name}`} className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-stone-200 bg-white px-3 py-2.5 sm:px-4">
          {onBack && (
            <IconButton label="Voltar para a lista" onClick={onBack} className="-ml-1 md:hidden">
              <IconChevronLeft />
            </IconButton>
          )}
          <div className="min-w-44 flex-1">
            <h2 className="truncate font-semibold text-stone-900">{name}</h2>
            <p className="flex flex-wrap items-center gap-x-2 text-xs text-stone-500">
              <span>{formatPhone(detail.contact.phone)}</span>
              <span aria-hidden="true">·</span>
              <span>{CHANNEL_LABEL[detail.channelType]}</span>
              <Badge tone={badge.tone} className="ml-1">
                {badge.label}
              </Badge>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {open && detail.mode === 'BOT' && (
              <Button
                size="sm"
                loading={busy === 'HUMAN'}
                disabled={!!busy}
                onClick={() => setMode('HUMAN')}
              >
                Assumir
              </Button>
            )}
            {open && detail.mode === 'HUMAN' && (
              <Button
                size="sm"
                variant="subtle"
                loading={busy === 'BOT'}
                disabled={!!busy}
                onClick={() => setMode('BOT')}
              >
                Devolver ao bot
              </Button>
            )}
            {open && (
              <Button
                size="sm"
                variant="secondary"
                disabled={!!busy}
                onClick={() => setConfirmClose(true)}
              >
                Encerrar
              </Button>
            )}
            <IconButton
              label="Detalhes do contato"
              onClick={() => setShowDetails(true)}
              className="xl:hidden"
            >
              <IconInfo />
            </IconButton>
          </div>
        </header>

        <div
          ref={scrollRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          }}
          className="min-h-0 flex-1 overflow-y-auto bg-stone-100/60 px-3 py-4 sm:px-6"
        >
          {messages.length === 0 ? (
            <p className="py-10 text-center text-sm text-stone-500">Nenhuma mensagem ainda.</p>
          ) : (
            <ol
              aria-label="Mensagens"
              aria-live="polite"
              className="mx-auto flex max-w-3xl flex-col gap-2"
            >
              {messages.map((m, i) => {
                const day = localDateOf(m.createdAt, timezone);
                const prev = messages[i - 1];
                const newDay = !prev || localDateOf(prev.createdAt, timezone) !== day;
                return (
                  <Fragment key={m.id}>
                    {newDay && (
                      <li
                        className="sticky top-0 z-[1] flex justify-center py-2"
                        aria-hidden="false"
                      >
                        <span className="rounded-full bg-white px-3 py-0.5 text-xs font-medium text-stone-600 shadow-xs ring-1 first-letter:uppercase ring-stone-200">
                          {formatLongDay(m.createdAt, timezone)}
                        </span>
                      </li>
                    )}
                    <MessageItem message={m} timezone={timezone} />
                  </Fragment>
                );
              })}
            </ol>
          )}
        </div>

        <form onSubmit={send} className="border-t border-stone-200 bg-white px-3 py-3 sm:px-4">
          {!open ? (
            <Alert tone="info">
              Conversa encerrada. Uma nova conversa começa quando o contato escrever de novo.
            </Alert>
          ) : windowExpired ? (
            <Alert tone="warning">{WINDOW_CLOSED_TEXT}</Alert>
          ) : (
            <>
              {detail.mode === 'BOT' && (
                <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-amber-900">
                  <span aria-hidden="true">⚠</span>
                  <span id="aviso-assumir">Enviar vai assumir o atendimento</span>
                </p>
              )}
              {sendError && (
                <p role="alert" className="mb-2 text-xs font-medium text-red-700">
                  {sendError}
                </p>
              )}
              <div className="flex items-end gap-2">
                <label htmlFor="resposta" className="sr-only">
                  Mensagem para {name}
                </label>
                <textarea
                  id="resposta"
                  rows={1}
                  value={draft}
                  maxLength={1024}
                  aria-describedby={detail.mode === 'BOT' ? 'aviso-assumir' : undefined}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    if (sendError) setSendError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                  placeholder="Escreva uma mensagem (Enter envia, Shift+Enter quebra linha)"
                  className={cn(
                    'max-h-40 min-h-10 flex-1 resize-none rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm field-sizing-content',
                    'placeholder:text-stone-400 focus:border-brand-600 focus:outline-2 focus:outline-brand-600/30',
                  )}
                />
                <Button
                  type="submit"
                  loading={sending}
                  icon={<IconSend className="size-4" />}
                  aria-label="Enviar"
                >
                  <span className="hidden sm:inline">Enviar</span>
                </Button>
              </div>
            </>
          )}
        </form>
      </section>

      <aside
        aria-label="Detalhes do contato"
        className="hidden w-72 shrink-0 overflow-y-auto border-l 2xl:w-80 border-stone-200 bg-white xl:block"
      >
        <ContactPanel detail={detail} timezone={timezone} showContactLink={showContactLink} />
      </aside>

      <Dialog open={showDetails} onClose={() => setShowDetails(false)} title={name} size="sm">
        <div className="-m-4">
          <ContactPanel detail={detail} timezone={timezone} showContactLink={showContactLink} />
        </div>
      </Dialog>

      <ConfirmDialog
        open={confirmClose}
        onClose={() => setConfirmClose(false)}
        onConfirm={close}
        title="Encerrar a conversa?"
        description="O fluxo em andamento é cancelado. Se o contato escrever de novo, uma nova conversa começa."
        confirmLabel="Encerrar conversa"
        danger
      />
    </div>
  );
}

function BackBar({ onBack }: { onBack: () => void }) {
  return (
    <div className="border-b border-stone-200 bg-white px-2 py-2 md:hidden">
      <Button
        variant="ghost"
        size="sm"
        icon={<IconChevronLeft className="size-4" />}
        onClick={onBack}
      >
        Conversas
      </Button>
    </div>
  );
}
