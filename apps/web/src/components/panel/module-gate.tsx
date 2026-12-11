'use client';

import { MODULE_INFO, type ModuleKey } from '@rhrosa/contracts';
import type { ReactNode } from 'react';
import { EmptyState, LoadingState } from '@/components/ui/states';
import { usePanel } from './panel-context';

/** Mostra a tela só se o módulo estiver ligado na empresa ativa (spec 5.0). */
export function ModuleGate({ module, children }: { module: ModuleKey; children: ReactNode }) {
  const { modules, isModuleEnabled } = usePanel();
  if (modules === null) return <LoadingState />;
  if (!isModuleEnabled(module))
    return (
      <EmptyState
        className="py-24"
        title={`Módulo ${MODULE_INFO[module].label} desligado`}
        description="Esta empresa não usa este módulo. Fale com a equipe RHROSA para ativá-lo."
      />
    );
  return <>{children}</>;
}
