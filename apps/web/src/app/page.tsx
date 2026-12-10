import { getApiHealth } from '@/lib/api';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const api = await getApiHealth();
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-6 px-6 py-16">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">RHROSA Automation</h1>
        <p className="text-stone-600">
          Atendimento automatizado para pequenos negócios. Ambiente de desenvolvimento.
        </p>
      </header>
      <section className="rounded-lg border border-stone-200 bg-white p-4">
        <p className="text-sm text-stone-500">Status da API</p>
        <p className={api === 'ok' ? 'font-medium text-brand-700' : 'font-medium text-red-700'}>
          {api}
        </p>
      </section>
      <p className="text-sm text-stone-500">
        Simulador e painel entram nas fases 2 a 4 (docs/spec.md, seção 11).
      </p>
    </main>
  );
}
