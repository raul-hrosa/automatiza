'use client';

import type {
  InboundInput,
  ListItem,
  OutboundContent,
  SimulatorConversation,
  SimulatorInfo,
  SimulatorMessage,
  SimulatorMessages,
} from '@rhrosa/contracts';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiRequestError, simulatorApi } from '@/lib/simulator-api';
import { Avatar } from './avatar';
import { ListSheet } from './list-sheet';
import { IncomingBubble, OutgoingBubble, SystemNote, type OptionChoice } from './message-bubble';
import type { StoredSession } from './session-storage';

const POLL_MS = 1_500;
const QUICK_POLL_MS = 250;
const TYPING_MS = 5_000;

/** Mensagem enviada que ainda não voltou pelo polling. */
interface PendingMessage {
  key: number;
  text: string;
  createdAt: string;
  messageId?: string | null;
}

type ListContent = Extract<OutboundContent, { type: 'list' }>;

interface ChatProps {
  info: SimulatorInfo;
  session: StoredSession;
  onSessionChange: (session: StoredSession) => void;
  onExpired: () => void;
  onLeave: () => void;
}

const isCompanyReply = (m: SimulatorMessage) =>
  m.direction === 'OUTBOUND' && m.senderType !== 'SYSTEM';

const textOf = (m: SimulatorMessage) =>
  typeof m.content === 'string' ? m.content : m.content.text;

export function Chat({ info, session, onSessionChange, onExpired, onLeave }: ChatProps) {
  const [messages, setMessages] = useState<SimulatorMessage[]>([]);
  const [conversation, setConversation] = useState<SimulatorConversation | null>(null);
  const [pending, setPending] = useState<PendingMessage[]>([]);
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [list, setList] = useState<ListContent | null>(null);
  const [restarting, setRestarting] = useState(false);

  /** Cursor do polling: última mensagem recebida (maior seq). */
  const cursor = useRef<{ id: string; seq: number } | undefined>(session.since);
  /** Mensagens até aqui foram "apagadas" por um reinício. */
  const floorSeq = useRef(session.since?.seq ?? -1);
  const pollNow = useRef<() => void>(() => {});
  const typingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pendingKey = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const stopTyping = useCallback(() => {
    clearTimeout(typingTimer.current);
    setTyping(false);
  }, []);

  const startTyping = useCallback(() => {
    clearTimeout(typingTimer.current);
    setTyping(true);
    typingTimer.current = setTimeout(() => setTyping(false), TYPING_MS);
  }, []);

  const apply = useCallback(
    (res: SimulatorMessages) => {
      setConversation(res.conversation);
      const fresh = res.messages.filter((m) => m.seq > floorSeq.current);
      if (fresh.length === 0) return;
      for (const m of fresh) {
        if (!cursor.current || m.seq > cursor.current.seq)
          cursor.current = { id: m.id, seq: m.seq };
      }
      setMessages((prev) => {
        const known = new Set(prev.map((m) => m.id));
        const added = fresh.filter((m) => !known.has(m.id));
        if (added.length === 0) return prev;
        if (added.some(isCompanyReply)) stopTyping();
        return [...prev, ...added].sort((a, b) => a.seq - b.seq);
      });
      const ids = new Set(fresh.map((m) => m.id));
      setPending((prev) => prev.filter((p) => !p.messageId || !ids.has(p.messageId)));
    },
    [stopTyping],
  );

  // Polling a cada 1,5 s com cursor (spec 4.4). `pollNow` antecipa a próxima consulta.
  useEffect(() => {
    let stopped = false;
    let inFlight = false;
    let again = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const schedule = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(run, ms);
    };
    const run = async () => {
      inFlight = true;
      try {
        const res = await simulatorApi.messages(session.token, cursor.current?.id);
        if (stopped) return;
        setOffline(false);
        apply(res);
      } catch (e) {
        if (stopped) return;
        if (e instanceof ApiRequestError && (e.status === 401 || e.status === 404)) {
          onExpired();
          return;
        }
        setOffline(true);
      } finally {
        inFlight = false;
      }
      if (!stopped) schedule(again ? QUICK_POLL_MS : POLL_MS);
      again = false;
    };
    pollNow.current = () => {
      if (inFlight) again = true;
      else schedule(QUICK_POLL_MS);
    };
    schedule(0);
    return () => {
      stopped = true;
      clearTimeout(timer);
      pollNow.current = () => {};
    };
  }, [session.token, apply, onExpired]);

  useEffect(() => () => clearTimeout(typingTimer.current), []);

  // Rola para a última mensagem quando algo novo aparece.
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, pending.length, typing]);

  const send = useCallback(
    async (input: InboundInput, display: string) => {
      setError(null);
      const key = ++pendingKey.current;
      setPending((prev) => [...prev, { key, text: display, createdAt: new Date().toISOString() }]);
      try {
        const { messageId } = await simulatorApi.send(session.token, input);
        setPending((prev) => prev.map((p) => (p.key === key ? { ...p, messageId } : p)));
        startTyping();
        pollNow.current();
      } catch (e) {
        setPending((prev) => prev.filter((p) => p.key !== key));
        if (e instanceof ApiRequestError && e.status === 401) return onExpired();
        setError(
          e instanceof ApiRequestError && e.code === 'RATE_LIMITED'
            ? 'Muitas mensagens em pouco tempo. Aguarde um instante.'
            : e instanceof ApiRequestError
              ? e.message
              : 'Não foi possível enviar a mensagem.',
        );
      }
    },
    [session.token, startTyping, onExpired],
  );

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    void send({ kind: 'text', text }, text);
    inputRef.current?.focus();
  };

  const onOption = (choice: OptionChoice) =>
    void send({ kind: 'option', optionId: choice.optionId, title: choice.title }, choice.title);

  const onListSelect = (item: ListItem) => {
    setList(null);
    onOption({ optionId: item.id, title: item.title });
  };

  const restart = async () => {
    setRestarting(true);
    setError(null);
    try {
      await simulatorApi.restart(session.token);
      // Esconde a conversa anterior; o aviso de reinício chega pelo polling.
      const since = cursor.current;
      floorSeq.current = since?.seq ?? floorSeq.current;
      setMessages([]);
      setPending([]);
      stopTyping();
      onSessionChange({ ...session, since });
      pollNow.current();
    } catch (e) {
      if (e instanceof ApiRequestError && e.status === 401) return onExpired();
      setError('Não foi possível reiniciar a conversa.');
    } finally {
      setRestarting(false);
    }
  };

  const closed = conversation?.status === 'CLOSED';
  const status = typing
    ? 'digitando…'
    : conversation?.status === 'OPEN' && conversation.mode === 'HUMAN'
      ? 'Atendente na conversa'
      : 'Atendimento automático';
  const visiblePending = pending.filter(
    (p) => !p.messageId || !messages.some((m) => m.id === p.messageId),
  );

  return (
    <>
      <header className="flex items-center gap-3 bg-brand-700 px-3 py-2.5 text-white shadow">
        <Avatar name={info.name} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base leading-tight font-semibold">{info.name}</h1>
          <p className="truncate text-xs text-teal-50" aria-live="polite">
            {status}
          </p>
        </div>
        <button
          type="button"
          onClick={restart}
          disabled={restarting}
          className="rounded-full p-2 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white disabled:opacity-50"
          aria-label="Reiniciar conversa"
          title="Reiniciar conversa"
        >
          <svg viewBox="0 0 20 20" className="size-5" fill="currentColor" aria-hidden="true">
            <path
              fillRule="evenodd"
              d="M15.312 11.424a5.5 5.5 0 0 1-9.201 2.466l-.312-.311h2.433a.75.75 0 0 0 0-1.5H3.989a.75.75 0 0 0-.75.75v4.242a.75.75 0 0 0 1.5 0v-2.43l.31.31a7 7 0 0 0 11.712-3.138.75.75 0 0 0-1.449-.39Zm1.23-3.723a.75.75 0 0 0 .219-.53V2.929a.75.75 0 0 0-1.5 0V5.36l-.31-.31A7 7 0 0 0 3.239 8.188a.75.75 0 1 0 1.448.389A5.5 5.5 0 0 1 13.89 6.11l.311.31h-2.432a.75.75 0 0 0 0 1.5h4.243a.75.75 0 0 0 .53-.219Z"
              clipRule="evenodd"
            />
          </svg>
        </button>
        <button
          type="button"
          onClick={onLeave}
          className="rounded-full p-2 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white"
          aria-label="Sair e trocar de contato"
          title="Sair e trocar de contato"
        >
          <svg viewBox="0 0 20 20" className="size-5" fill="currentColor" aria-hidden="true">
            <path
              fillRule="evenodd"
              d="M3 4.25A2.25 2.25 0 0 1 5.25 2h5.5A2.25 2.25 0 0 1 13 4.25v2a.75.75 0 0 1-1.5 0v-2a.75.75 0 0 0-.75-.75h-5.5a.75.75 0 0 0-.75.75v11.5c0 .414.336.75.75.75h5.5a.75.75 0 0 0 .75-.75v-2a.75.75 0 0 1 1.5 0v2A2.25 2.25 0 0 1 10.75 18h-5.5A2.25 2.25 0 0 1 3 15.75V4.25Z"
              clipRule="evenodd"
            />
            <path
              fillRule="evenodd"
              d="M19 10a.75.75 0 0 0-.75-.75H8.704l1.048-.943a.75.75 0 1 0-1.004-1.114l-2.5 2.25a.75.75 0 0 0 0 1.114l2.5 2.25a.75.75 0 1 0 1.004-1.114l-1.048-.943h9.546A.75.75 0 0 0 19 10Z"
              clipRule="evenodd"
            />
          </svg>
        </button>
      </header>

      <div
        className="flex-1 overflow-y-auto px-3 py-3"
        style={{
          backgroundImage: 'radial-gradient(rgb(120 100 70 / 0.08) 1px, transparent 1px)',
          backgroundSize: '18px 18px',
        }}
      >
        <p className="mx-auto mb-3 max-w-[90%] rounded-lg bg-amber-50 px-3 py-1.5 text-center text-xs text-amber-900 shadow-sm">
          Ambiente de demonstração, não informe dados reais.
        </p>
        <ol role="log" aria-label="Mensagens" aria-live="polite" className="flex flex-col gap-1.5">
          {messages.map((m) =>
            m.senderType === 'SYSTEM' ? (
              <SystemNote key={m.id} text={textOf(m)} />
            ) : m.direction === 'INBOUND' ? (
              <OutgoingBubble key={m.id} text={textOf(m)} createdAt={m.createdAt} />
            ) : (
              <IncomingBubble
                key={m.id}
                message={m}
                companyName={info.name}
                onOption={onOption}
                onOpenList={setList}
              />
            ),
          )}
          {visiblePending.map((p) => (
            <OutgoingBubble key={`p${p.key}`} text={p.text} createdAt={p.createdAt} pending />
          ))}
          {typing && (
            <li className="flex justify-start">
              <span className="flex gap-1 rounded-xl rounded-tl-sm bg-white px-3 py-3 shadow-sm">
                <span className="sr-only">{info.name} está digitando…</span>
                {[0, 150, 300].map((delay) => (
                  <span
                    key={delay}
                    aria-hidden="true"
                    className="size-2 animate-typing rounded-full bg-stone-500"
                    style={{ animationDelay: `${delay}ms` }}
                  />
                ))}
              </span>
            </li>
          )}
        </ol>
        <div ref={endRef} />
      </div>

      {(closed || offline || error) && (
        <div className="space-y-1 bg-chat px-3 pb-1 text-center text-xs">
          {closed && (
            <p className="rounded-lg bg-white/90 px-3 py-1.5 text-stone-700 shadow-sm">
              Esta conversa foi encerrada. Envie uma mensagem para começar outra.
            </p>
          )}
          {offline && (
            <p className="rounded-lg bg-amber-100 px-3 py-1.5 text-amber-900" role="status">
              Sem conexão com o servidor. Tentando de novo…
            </p>
          )}
          {error && (
            <p className="rounded-lg bg-red-100 px-3 py-1.5 text-red-800" role="alert">
              {error}
            </p>
          )}
        </div>
      )}

      <form onSubmit={onSubmit} className="flex items-center gap-2 bg-chat px-2 pt-1 pb-3">
        <label htmlFor="simulator-message" className="sr-only">
          Mensagem
        </label>
        <input
          ref={inputRef}
          id="simulator-message"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Mensagem"
          autoComplete="off"
          maxLength={4096}
          className="min-w-0 flex-1 rounded-full bg-white px-4 py-2.5 text-[15px] text-stone-900 shadow-sm placeholder:text-stone-500 focus:outline-2 focus:outline-brand-600"
        />
        <button
          type="submit"
          disabled={!draft.trim()}
          aria-label="Enviar"
          className="flex size-11 shrink-0 items-center justify-center rounded-full bg-brand-700 text-white shadow-sm hover:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 disabled:bg-stone-400"
        >
          <svg viewBox="0 0 20 20" className="size-5" fill="currentColor" aria-hidden="true">
            <path d="M3.105 2.288a.75.75 0 0 0-.826.95l1.414 4.926A1.5 1.5 0 0 0 5.135 9.25h6.115a.75.75 0 0 1 0 1.5H5.135a1.5 1.5 0 0 0-1.442 1.086l-1.414 4.926a.75.75 0 0 0 .826.95 28.897 28.897 0 0 0 15.293-7.155.75.75 0 0 0 0-1.114A28.897 28.897 0 0 0 3.105 2.288Z" />
          </svg>
        </button>
      </form>

      <ListSheet
        title={list?.buttonLabel ?? ''}
        items={list?.items ?? []}
        open={list !== null}
        onClose={() => setList(null)}
        onSelect={onListSelect}
      />
    </>
  );
}
