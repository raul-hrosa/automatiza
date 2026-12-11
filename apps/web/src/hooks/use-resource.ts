'use client';

import { useCallback, useEffect, useRef, useState, type DependencyList } from 'react';
import { errorMessage } from '@/lib/http';

export type Resource<T> =
  | { status: 'loading'; data?: undefined; error?: undefined }
  | { status: 'error'; data?: T; error: string }
  | { status: 'ready'; data: T; error?: undefined };

/**
 * Carrega dados da API e recarrega quando `deps` mudam. `reload()` busca de novo sem
 * voltar ao estado de carregamento (mantém os dados na tela); `setData` aplica uma
 * atualização local depois de uma ação.
 */
export function useResource<T>(load: () => Promise<T>, deps: DependencyList) {
  const [state, setState] = useState<Resource<T>>({ status: 'loading' });
  const loadRef = useRef(load);
  const generation = useRef(0);

  useEffect(() => {
    loadRef.current = load;
  });

  const run = useCallback(async (keepData: boolean) => {
    const gen = ++generation.current;
    if (!keepData) setState({ status: 'loading' });
    try {
      const data = await loadRef.current();
      if (gen === generation.current) setState({ status: 'ready', data });
    } catch (e) {
      if (gen === generation.current)
        setState((prev) => ({ status: 'error', data: prev.data, error: errorMessage(e) }));
    }
  }, []);

  useEffect(() => {
    void run(false);
  }, deps);

  const reload = useCallback(() => run(true), [run]);
  const retry = useCallback(() => run(false), [run]);
  const setData = useCallback((update: (prev: T) => T) => {
    setState((prev) =>
      prev.data === undefined ? prev : { status: 'ready', data: update(prev.data) },
    );
  }, []);

  return { ...state, reload, retry, setData };
}

/** Executa `fn` a cada `ms` enquanto a aba estiver visível. */
export function useInterval(fn: () => void, ms: number | null) {
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });
  useEffect(() => {
    if (ms === null) return;
    const tick = () => {
      if (document.visibilityState === 'visible') fnRef.current();
    };
    const handle = setInterval(tick, ms);
    const onVisible = () => {
      if (document.visibilityState === 'visible') fnRef.current();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(handle);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [ms]);
}
