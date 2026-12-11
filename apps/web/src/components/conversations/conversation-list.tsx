'use client';

import type { ConversationListItem } from '@rhrosa/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePanel } from '@/components/panel/panel-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/components/ui/cn';
import { IconChat } from '@/components/ui/icons';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { Tabs } from '@/components/ui/tabs';
import { useInterval } from '@/hooks/use-resource';
import { contactLabel, formatDateTime, formatRelative } from '@/lib/format';
import { errorMessage } from '@/lib/http';
import { conversationBadge } from '@/lib/labels';
import { panelApi } from '@/lib/panel-api';

export type ConversationFilter = 'all' | 'bot' | 'human' | 'closed';

const FILTER_QUERY = {
  all: {},
  bot: { status: 'OPEN', mode: 'BOT' },
  human: { status: 'OPEN', mode: 'HUMAN' },
  closed: { status: 'CLOSED' },
} as const;

const EMPTY_TEXT: Record<ConversationFilter, string> = {
  all: 'Nenhuma conversa ainda. Elas aparecem aqui quando um cliente escreve.',
  bot: 'Nenhuma conversa com o bot agora.',
  human: 'Ninguém aguardando atendimento. Tudo em dia!',
  closed: 'Nenhuma conversa encerrada.',
};

const LIST_POLL_MS = 5_000;

const senderPrefix = (s: NonNullable<ConversationListItem['lastMessage']>['senderType']) =>
  s === 'BOT' ? 'Bot: ' : s === 'HUMAN' ? 'Atendente: ' : '';

/** Coluna 1: lista com filtros e destaque para quem aguarda humano (spec 8.1). */
export function ConversationList({
  selectedId,
  onSelect,
  refreshKey,
}: {
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Muda depois de uma ação na conversa, para a lista refletir o novo estado. */
  refreshKey: number;
}) {
  const { summary, timezone } = usePanel();
  const [filter, setFilter] = useState<ConversationFilter>('all');
  const [items, setItems] = useState<ConversationListItem[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const gen = useRef(0);

  const loadFirst = useCallback(
    async (reset: boolean) => {
      const g = ++gen.current;
      if (reset) {
        setItems(null);
        setError(null);
      }
      try {
        const page = await panelApi.conversations.list({ ...FILTER_QUERY[filter], limit: 30 });
        if (g !== gen.current) return;
        setError(null);
        setItems((prev) => {
          if (reset || !prev) return page.items;
          // Mantém as páginas extras já carregadas, sem repetir.
          const ids = new Set(page.items.map((i) => i.id));
          return [...page.items, ...prev.slice(page.items.length).filter((i) => !ids.has(i.id))];
        });
        if (reset) setCursor(page.nextCursor);
      } catch (e) {
        if (g === gen.current && reset) setError(errorMessage(e));
      }
    },
    [filter],
  );

  useEffect(() => {
    void loadFirst(true);
  }, [loadFirst]);

  useEffect(() => {
    if (refreshKey) void loadFirst(false);
  }, [refreshKey, loadFirst]);

  useInterval(() => void loadFirst(false), LIST_POLL_MS);

  async function loadMore() {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const page = await panelApi.conversations.list({
        ...FILTER_QUERY[filter],
        cursor,
        limit: 30,
      });
      setItems((prev) => {
        const ids = new Set((prev ?? []).map((i) => i.id));
        return [...(prev ?? []), ...page.items.filter((i) => !ids.has(i.id))];
      });
      setCursor(page.nextCursor);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-b border-stone-200 p-3">
        <h1 className="mb-2 px-1 text-lg font-semibold text-stone-900">Conversas</h1>
        <Tabs
          label="Filtrar conversas"
          panelId="lista-conversas"
          value={filter}
          onChange={setFilter}
          items={[
            { key: 'all', label: 'Todas' },
            { key: 'bot', label: 'Bot' },
            { key: 'human', label: 'Aguardando', count: summary?.waitingHuman },
            { key: 'closed', label: 'Encerradas' },
          ]}
        />
      </div>
      <div id="lista-conversas" role="tabpanel" className="min-h-0 flex-1 overflow-y-auto">
        {items === null && !error && <LoadingState />}
        {error && items === null && (
          <ErrorState message={error} onRetry={() => void loadFirst(true)} />
        )}
        {items && items.length === 0 && (
          <EmptyState icon={<IconChat />} title="Nada por aqui" description={EMPTY_TEXT[filter]} />
        )}
        {items && items.length > 0 && (
          <ul className="divide-y divide-stone-100">
            {items.map((c) => {
              const badge = conversationBadge(c);
              const waiting = c.status === 'OPEN' && c.mode === 'HUMAN';
              const selected = c.id === selectedId;
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(c.id)}
                    aria-current={selected ? 'true' : undefined}
                    className={cn(
                      'relative flex w-full flex-col gap-1 px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600',
                      selected
                        ? 'bg-brand-50'
                        : waiting
                          ? 'bg-amber-50/70 hover:bg-amber-50'
                          : 'hover:bg-stone-50',
                    )}
                  >
                    {(selected || waiting) && (
                      <span
                        aria-hidden="true"
                        className={cn(
                          'absolute inset-y-0 left-0 w-1',
                          selected ? 'bg-brand-600' : 'bg-amber-400',
                        )}
                      />
                    )}
                    <span className="flex items-center justify-between gap-2">
                      <span
                        className={cn(
                          'truncate text-sm text-stone-900',
                          waiting ? 'font-semibold' : 'font-medium',
                        )}
                      >
                        {contactLabel(c.contact)}
                      </span>
                      <time
                        dateTime={c.lastMessageAt}
                        title={formatDateTime(c.lastMessageAt, timezone)}
                        className="shrink-0 text-xs text-stone-500"
                      >
                        {formatRelative(c.lastMessageAt, timezone)}
                      </time>
                    </span>
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs text-stone-600">
                        {c.lastMessage
                          ? `${senderPrefix(c.lastMessage.senderType)}${c.lastMessage.content}`
                          : 'Sem mensagens'}
                      </span>
                      <Badge tone={badge.tone} className="shrink-0">
                        {badge.label}
                      </Badge>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {items && cursor && (
          <div className="p-3">
            <Button
              variant="secondary"
              size="sm"
              className="w-full"
              loading={loadingMore}
              onClick={loadMore}
            >
              Carregar mais
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
