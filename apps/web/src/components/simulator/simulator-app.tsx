'use client';

import type { SimulatorInfo, SimulatorSession } from '@rhrosa/contracts';
import { useCallback, useEffect, useState } from 'react';
import { ApiRequestError, simulatorApi } from '@/lib/simulator-api';
import { Chat } from './chat';
import { PhoneFrame } from './phone-frame';
import { loadSession, saveSession, type StoredSession } from './session-storage';
import { StartScreen } from './start-screen';

type State =
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; info: SimulatorInfo };

/** Simulador público de uma empresa (spec 8.2): tela inicial e chat. */
export function SimulatorApp({ slug, embedded }: { slug: string; embedded?: boolean }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [session, setSession] = useState<StoredSession | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    simulatorApi
      .info(slug)
      .then((info) => {
        if (cancelled) return;
        setSession(loadSession(slug));
        setState({ kind: 'ready', info });
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        if (e instanceof ApiRequestError && e.status === 404) setState({ kind: 'unavailable' });
        else
          setState({
            kind: 'error',
            message: e instanceof ApiRequestError ? e.message : 'Algo deu errado.',
          });
      });
    return () => {
      cancelled = true;
    };
  }, [slug, attempt]);

  const update = useCallback(
    (next: StoredSession | null) => {
      saveSession(slug, next);
      setSession(next);
    },
    [slug],
  );

  const onStarted = useCallback(
    (s: SimulatorSession) => {
      setNotice(null);
      update({ token: s.sessionToken, contact: s.contact });
    },
    [update],
  );

  const onExpired = useCallback(() => {
    update(null);
    setNotice('Sua sessão terminou. Inicie uma nova conversa.');
    // O simulador pode ter sido desligado: confere de novo.
    setAttempt((n) => n + 1);
  }, [update]);

  const onLeave = useCallback(() => update(null), [update]);

  return (
    <PhoneFrame embedded={embedded}>
      {state.kind === 'loading' && (
        <div className="flex flex-1 items-center justify-center text-stone-600" role="status">
          Carregando…
        </div>
      )}
      {state.kind === 'unavailable' && (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-8 text-center">
          <h1 className="text-lg font-semibold text-stone-900">Simulador indisponível</h1>
          <p className="text-sm text-stone-600">
            Confira o endereço ou fale com a empresa que enviou o link.
          </p>
        </div>
      )}
      {state.kind === 'error' && (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center">
          <h1 className="text-lg font-semibold text-stone-900">Não foi possível carregar</h1>
          <p className="text-sm text-stone-600" role="alert">
            {state.message}
          </p>
          <button
            type="button"
            onClick={() => {
              setState({ kind: 'loading' });
              setAttempt((n) => n + 1);
            }}
            className="rounded-full bg-brand-700 px-5 py-2 font-medium text-white hover:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
          >
            Tentar de novo
          </button>
        </div>
      )}
      {state.kind === 'ready' &&
        (session ? (
          <Chat
            key={session.token}
            info={state.info}
            session={session}
            onSessionChange={update}
            onExpired={onExpired}
            onLeave={onLeave}
          />
        ) : (
          <StartScreen slug={slug} info={state.info} notice={notice} onStarted={onStarted} />
        ))}
    </PhoneFrame>
  );
}
