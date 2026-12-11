'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ConversationsWorkspace } from '@/components/conversations/conversations-workspace';
import { SimulatorApp } from '@/components/simulator/simulator-app';
import { Badge } from '@/components/ui/badge';
import { EmptyState, LoadingState } from '@/components/ui/states';
import { errorMessage } from '@/lib/http';
import { BrandMark } from './brand';
import { usePanel } from './panel-context';

/**
 * Modo apresentação (spec 8.2): o simulador e a tela de Conversas lado a lado, para
 * mostrar numa demo o cliente conversando e o painel acompanhando ao vivo.
 */
export function PresentationView({ slug }: { slug: string }) {
  const { tenant, session, switchTenant, summary } = usePanel();
  const [selected, setSelected] = useState<string | null>(null);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const membership = session.memberships.find((m) => m.tenantSlug === slug);
  const mismatch = tenant.tenantSlug !== slug;

  // Entra na empresa do endereço, se o usuário tiver vínculo com ela.
  useEffect(() => {
    if (!mismatch || !membership) return;
    switchTenant(membership.tenantId, { stay: true }).catch((e: unknown) =>
      setSwitchError(errorMessage(e)),
    );
  }, [mismatch, membership, switchTenant]);

  if (mismatch) {
    if (membership && !switchError)
      return <LoadingState className="min-h-dvh" label="Abrindo a empresa…" />;
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <EmptyState
          title="Empresa não encontrada"
          description={switchError ?? `Sua conta não tem acesso à empresa “${slug}”.`}
          action={
            <Link href="/painel" className="font-medium text-brand-700 hover:underline">
              Voltar ao painel
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col bg-stone-200">
      <header className="flex h-14 shrink-0 items-center gap-3 bg-brand-900 px-4 text-white">
        <BrandMark inverted className="scale-90" />
        <span aria-hidden="true" className="h-6 w-px bg-white/20" />
        <h1 className="truncate font-semibold">Modo apresentação · {tenant.tenantName}</h1>
        {!!summary?.waitingHuman && (
          <Badge tone="warning" className="hidden sm:inline-flex">
            {summary.waitingHuman} aguardando humano
          </Badge>
        )}
        <Link
          href="/painel"
          className="ml-auto rounded-lg px-3 py-1.5 text-sm font-medium text-brand-100 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white"
        >
          Sair do modo apresentação
        </Link>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-4 p-4 lg:flex-row">
        <section
          aria-label="Simulador do cliente"
          className="flex shrink-0 flex-col items-center gap-2"
        >
          <p className="text-xs font-semibold tracking-wide text-stone-600 uppercase">
            Cliente (WhatsApp simulado)
          </p>
          <div className="h-[640px] w-[360px] max-w-full lg:h-full lg:max-h-[820px]">
            <SimulatorApp slug={slug} embedded />
          </div>
        </section>
        <section
          aria-label="Painel da empresa"
          className="flex min-h-[600px] min-w-0 flex-1 flex-col gap-2 lg:min-h-0"
        >
          <p className="text-center text-xs font-semibold tracking-wide text-stone-600 uppercase">
            Painel da empresa
          </p>
          <div className="min-h-0 flex-1 overflow-hidden rounded-2xl border border-stone-300 shadow-xl">
            <ConversationsWorkspace compact selectedId={selected} onSelect={setSelected} />
          </div>
        </section>
      </div>
    </div>
  );
}
