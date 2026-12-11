import type { Metadata } from 'next';
import { PanelProvider } from '@/components/panel/panel-context';
import { PresentationView } from '@/components/panel/presentation-view';

export const metadata: Metadata = {
  title: 'Modo apresentação | RHROSA Automation',
  robots: { index: false, follow: false },
};

/** Simulador e Conversas lado a lado (spec 8.2). Exige login no painel. */
export default async function PresentationPage(props: PageProps<'/apresentacao/[tenantSlug]'>) {
  const { tenantSlug } = await props.params;
  return (
    <PanelProvider>
      <PresentationView slug={tenantSlug} />
    </PanelProvider>
  );
}
