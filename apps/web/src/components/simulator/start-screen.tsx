'use client';

import type { SimulatorInfo, SimulatorSession } from '@rhrosa/contracts';
import { useState, type FormEvent } from 'react';
import { ApiRequestError, simulatorApi } from '@/lib/simulator-api';
import { Avatar } from './avatar';

interface StartScreenProps {
  slug: string;
  info: SimulatorInfo;
  notice?: string | null;
  onStarted: (session: SimulatorSession) => void;
}

const field =
  'w-full rounded-lg border border-stone-300 bg-white px-3 py-2.5 text-stone-900 placeholder:text-stone-400 focus:border-brand-600 focus:outline-2 focus:outline-brand-600/30';

/** Tela inicial: nome, telefone opcional e, se a empresa exigir, o código de acesso. */
export function StartScreen({ slug, info, notice, onStarted }: StartScreenProps) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const session = await simulatorApi.createSession(slug, {
        name,
        phone: phone.trim() || undefined,
        accessCode: info.requiresAccessCode ? accessCode : undefined,
      });
      onStarted(session);
    } catch (err) {
      if (!(err instanceof ApiRequestError)) setError('Não foi possível iniciar a conversa.');
      else if (err.code === 'FORBIDDEN') setError('Código de acesso incorreto.');
      else if (err.code === 'RATE_LIMITED')
        setError('Muitas tentativas. Aguarde alguns minutos e tente de novo.');
      else if (err.code === 'VALIDATION_FAILED')
        setError('Confira os dados: informe seu nome e um telefone válido (ou deixe em branco).');
      else setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-1 flex-col overflow-y-auto">
      <div className="flex flex-col items-center gap-3 bg-brand-700 px-6 pt-10 pb-8 text-center text-white">
        <Avatar name={info.name} size="lg" />
        <div>
          <h1 className="text-xl font-semibold">{info.name}</h1>
          <p className="mt-1 text-sm text-teal-50">
            Simule uma conversa com o atendimento automático
          </p>
        </div>
      </div>

      <form onSubmit={onSubmit} className="flex flex-1 flex-col gap-4 px-5 py-6" noValidate>
        {notice && (
          <p className="rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-900" role="status">
            {notice}
          </p>
        )}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="sim-name" className="text-sm font-medium text-stone-800">
            Seu nome
          </label>
          <input
            id="sim-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={80}
            autoComplete="name"
            autoFocus
            className={field}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="sim-phone" className="text-sm font-medium text-stone-800">
            Telefone <span className="font-normal text-stone-600">(opcional)</span>
          </label>
          <input
            id="sim-phone"
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            maxLength={30}
            placeholder="(11) 99999-0000"
            aria-describedby="sim-phone-hint"
            className={field}
          />
          <p id="sim-phone-hint" className="text-xs text-stone-600">
            Em branco, geramos um número fictício para você.
          </p>
        </div>
        {info.requiresAccessCode && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="sim-code" className="text-sm font-medium text-stone-800">
              Código de acesso
            </label>
            <input
              id="sim-code"
              type="password"
              value={accessCode}
              onChange={(e) => setAccessCode(e.target.value)}
              required
              maxLength={100}
              autoComplete="off"
              className={field}
            />
          </div>
        )}
        {error && (
          <p className="rounded-lg bg-red-100 px-3 py-2 text-sm text-red-800" role="alert">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy || !name.trim() || (info.requiresAccessCode && !accessCode)}
          className="mt-2 rounded-full bg-brand-700 px-4 py-3 font-semibold text-white shadow-sm hover:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 disabled:bg-stone-400"
        >
          {busy ? 'Iniciando…' : 'Iniciar conversa'}
        </button>
        <p className="mt-auto pt-4 text-center text-xs text-stone-600">
          Ambiente de demonstração, não informe dados reais.
        </p>
      </form>
    </div>
  );
}
