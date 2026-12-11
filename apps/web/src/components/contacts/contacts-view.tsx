'use client';

import type { ContactListItem } from '@rhrosa/contracts';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { PageContainer, PageHeader, PANEL_BASE } from '@/components/panel/panel-shell';
import { usePanel } from '@/components/panel/panel-context';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/field';
import { IconSearch, IconUsers } from '@/components/ui/icons';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { useResource } from '@/hooks/use-resource';
import { contactLabel, formatDate, formatPhone } from '@/lib/format';
import { errorMessage } from '@/lib/http';
import { panelApi } from '@/lib/panel-api';

/** Contatos (spec 7.4): busca por nome, telefone ou e-mail. */
export function ContactsView() {
  const { timezone } = usePanel();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [extra, setExtra] = useState<ContactListItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const res = useResource(async () => {
    const page = await panelApi.contacts.list({ search: query || undefined, limit: 30 });
    setExtra([]);
    setCursor(page.nextCursor);
    return page;
  }, [query]);

  async function loadMore() {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const page = await panelApi.contacts.list({ search: query || undefined, cursor, limit: 30 });
      setExtra((e) => [...e, ...page.items]);
      setCursor(page.nextCursor);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setLoadingMore(false);
    }
  }

  const items = res.data ? [...res.data.items, ...extra] : [];

  return (
    <PageContainer>
      <PageHeader
        title="Contatos"
        description="Pessoas que conversaram com a empresa. Contatos nascem pelo canal."
      />
      <Card>
        <div className="border-b border-stone-100 p-4">
          <Field label="Buscar contatos" hideLabel className="max-w-md">
            {(p) => (
              <div className="relative">
                <IconSearch className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-stone-400" />
                <Input
                  {...p}
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar por nome, telefone ou e-mail"
                  className="pl-9"
                />
              </div>
            )}
          </Field>
        </div>
        {res.status === 'loading' && <LoadingState />}
        {res.status === 'error' && !res.data && (
          <ErrorState message={res.error} onRetry={res.retry} />
        )}
        {res.data && items.length === 0 && (
          <EmptyState
            icon={<IconUsers />}
            title={query ? 'Nenhum contato encontrado' : 'Nenhum contato ainda'}
            description={
              query
                ? `Nada encontrado para “${query}”.`
                : 'Os contatos aparecem quando alguém conversa com o bot.'
            }
          />
        )}
        {items.length > 0 && (
          <Table label="Contatos">
            <THead>
              <tr>
                <Th>Nome</Th>
                <Th>Telefone</Th>
                <Th className="hidden md:table-cell">E-mail</Th>
                <Th className="text-right">Conversas</Th>
                <Th className="hidden text-right sm:table-cell">Agendamentos</Th>
                <Th className="hidden lg:table-cell">Desde</Th>
              </tr>
            </THead>
            <TBody>
              {items.map((c) => (
                <Tr key={c.id}>
                  <Td>
                    <Link
                      href={`${PANEL_BASE}/contacts/${c.id}`}
                      className="font-medium text-stone-900 underline-offset-2 hover:text-brand-800 hover:underline focus-visible:outline-2 focus-visible:outline-brand-600"
                    >
                      {contactLabel(c)}
                    </Link>
                  </Td>
                  <Td className="whitespace-nowrap">{formatPhone(c.phone)}</Td>
                  <Td className="hidden text-stone-600 md:table-cell">{c.email ?? '—'}</Td>
                  <Td className="text-right tabular-nums">{c.conversationCount}</Td>
                  <Td className="hidden text-right tabular-nums sm:table-cell">
                    {c.appointmentCount}
                  </Td>
                  <Td className="hidden text-stone-600 lg:table-cell">
                    {formatDate(c.createdAt, timezone)}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
        {cursor && items.length > 0 && (
          <div className="border-t border-stone-100 p-3 text-center">
            <Button variant="secondary" size="sm" loading={loadingMore} onClick={loadMore}>
              Carregar mais
            </Button>
          </div>
        )}
      </Card>
    </PageContainer>
  );
}
