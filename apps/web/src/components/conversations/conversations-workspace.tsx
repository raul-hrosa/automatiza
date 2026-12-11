'use client';

import { useCallback, useState } from 'react';
import { cn } from '@/components/ui/cn';
import { IconChat } from '@/components/ui/icons';
import { EmptyState } from '@/components/ui/states';
import { ConversationList } from './conversation-list';
import { ConversationThread } from './conversation-thread';

/**
 * Conversas em três colunas (spec 8.1). Em telas estreitas mostra uma coisa por vez:
 * a lista ou a conversa aberta (com botão de voltar).
 */
export function ConversationsWorkspace({
  selectedId,
  onSelect,
  className,
  compact,
}: {
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  className?: string;
  /** Modo apresentação: lista mais estreita e sem a coluna do contato fixa. */
  compact?: boolean;
}) {
  const [refreshKey, setRefreshKey] = useState(0);
  const onChanged = useCallback(() => setRefreshKey((n) => n + 1), []);

  return (
    <div className={cn('flex h-full min-h-0 bg-white', className)}>
      <div
        className={cn(
          'min-h-0 w-full shrink-0 border-r border-stone-200 md:flex md:flex-col',
          compact ? 'md:w-72' : 'md:w-72 lg:w-80 2xl:w-96',
          selectedId ? 'hidden' : 'flex flex-col',
        )}
      >
        <ConversationList selectedId={selectedId} onSelect={onSelect} refreshKey={refreshKey} />
      </div>
      <div className={cn('min-h-0 min-w-0 flex-1', selectedId ? 'flex' : 'hidden md:flex')}>
        {selectedId ? (
          <ConversationThread
            key={selectedId}
            conversationId={selectedId}
            onBack={() => onSelect(null)}
            onChanged={onChanged}
          />
        ) : (
          <div className="flex flex-1 items-center justify-center bg-stone-50">
            <EmptyState
              icon={<IconChat />}
              title="Escolha uma conversa"
              description="Selecione uma conversa na lista para ver as mensagens e responder."
            />
          </div>
        )}
      </div>
    </div>
  );
}
