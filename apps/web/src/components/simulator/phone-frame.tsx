import type { ReactNode } from 'react';

/** Tela cheia no celular; no desktop, uma moldura de celular centralizada. */
export function PhoneFrame({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-stone-200 md:flex md:items-center md:justify-center md:p-6">
      <div className="relative flex h-dvh flex-col overflow-hidden bg-chat md:h-[min(880px,calc(100dvh-3rem))] md:w-[410px] md:rounded-[2.5rem] md:border-[10px] md:border-stone-900 md:shadow-2xl">
        {children}
      </div>
    </div>
  );
}
