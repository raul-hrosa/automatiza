import type { Metadata, Viewport } from 'next';
import { SimulatorApp } from '@/components/simulator/simulator-app';

export const metadata: Metadata = {
  title: 'Simulador de atendimento | RHROSA Automation',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: '#115e59',
};

/** Simulador público de uma empresa (spec 4.4 e 8.2). */
export default async function SimulatorPage(props: PageProps<'/simulator/[tenantSlug]'>) {
  const { tenantSlug } = await props.params;
  return <SimulatorApp slug={tenantSlug} />;
}
