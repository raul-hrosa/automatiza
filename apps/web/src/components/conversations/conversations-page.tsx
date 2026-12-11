'use client';

import { useParams, useRouter } from 'next/navigation';
import { PANEL_BASE } from '@/components/panel/panel-shell';
import { ConversationsWorkspace } from './conversations-workspace';

/**
 * Tela de Conversas do painel. Fica no layout da rota para a lista (filtro, rolagem)
 * não recarregar ao abrir outra conversa; a conversa aberta vem da URL.
 */
export function ConversationsPage() {
  const router = useRouter();
  const params = useParams<{ id?: string }>();
  const selectedId = typeof params.id === 'string' ? params.id : null;
  return (
    <ConversationsWorkspace
      selectedId={selectedId}
      onSelect={(id) =>
        router.push(id ? `${PANEL_BASE}/conversations/${id}` : `${PANEL_BASE}/conversations`)
      }
    />
  );
}
