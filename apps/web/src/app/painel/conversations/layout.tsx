import type { ReactNode } from 'react';
import { ConversationsPage } from '@/components/conversations/conversations-page';

export default function ConversationsLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <ConversationsPage />
      {children}
    </>
  );
}
