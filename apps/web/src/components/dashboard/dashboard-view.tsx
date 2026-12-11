'use client';

import {
  DASHBOARD_PERIODS,
  MODULE_INFO,
  type DashboardPeriod,
  type DashboardWidget,
} from '@rhrosa/contracts';
import { useState } from 'react';
import { PageContainer, PageHeader } from '@/components/panel/panel-shell';
import { usePanel } from '@/components/panel/panel-context';
import { cn } from '@/components/ui/cn';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { SegmentedControl } from '@/components/ui/tabs';
import { useResource } from '@/hooks/use-resource';
import { formatDate } from '@/lib/format';
import { panelApi } from '@/lib/panel-api';
import { Widget } from './widgets';

const PERIOD_LABEL: Record<DashboardPeriod, string> = {
  '7d': '7 dias',
  '30d': '30 dias',
  '90d': '90 dias',
};

interface Group {
  module: DashboardWidget['module'];
  widgets: DashboardWidget[];
}

/** Agrupa widgets consecutivos do mesmo núcleo/módulo, mantendo a ordem da API. */
function groupWidgets(widgets: DashboardWidget[]): Group[] {
  const groups: Group[] = [];
  for (const w of widgets) {
    const last = groups[groups.length - 1];
    if (last && last.module === w.module) last.widgets.push(w);
    else groups.push({ module: w.module, widgets: [w] });
  }
  return groups;
}

const groupTitle = (module: Group['module']) =>
  module === 'core' ? 'Atendimento' : (MODULE_INFO[module]?.label ?? module);

export function DashboardView() {
  const { tenant, timezone } = usePanel();
  const [period, setPeriod] = useState<DashboardPeriod>('30d');
  const res = useResource(() => panelApi.dashboard.widgets(period), [period]);

  return (
    <PageContainer>
      <PageHeader
        title="Dashboard"
        description={
          res.data
            ? `${tenant.tenantName} · de ${formatDate(res.data.from, timezone)} a ${formatDate(res.data.to, timezone)}`
            : tenant.tenantName
        }
        actions={
          <SegmentedControl
            label="Período"
            items={DASHBOARD_PERIODS.map((p) => ({ key: p, label: PERIOD_LABEL[p] }))}
            value={period}
            onChange={setPeriod}
          />
        }
      />
      {res.status === 'loading' && <LoadingState />}
      {res.status === 'error' && !res.data && (
        <ErrorState message={res.error} onRetry={res.retry} />
      )}
      {res.data && res.data.widgets.length === 0 && (
        <EmptyState
          title="Nada para mostrar ainda"
          description="Os indicadores aparecem quando houver conversas."
        />
      )}
      {res.data &&
        groupWidgets(res.data.widgets).map((group, gi) => (
          <section
            key={`${group.module}-${gi}`}
            aria-labelledby={`grupo-${gi}`}
            className="flex flex-col gap-3"
          >
            <h2
              id={`grupo-${gi}`}
              className="text-sm font-semibold tracking-wide text-stone-500 uppercase"
            >
              {groupTitle(group.module)}
            </h2>
            <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
              {group.widgets.map((w) => (
                <div
                  key={w.key}
                  className={cn(
                    w.kind === 'kpi' ? 'col-span-1' : 'col-span-2',
                    w.kind === 'timeseries' && 'xl:col-span-2',
                  )}
                >
                  <Widget widget={w} />
                </div>
              ))}
            </div>
          </section>
        ))}
    </PageContainer>
  );
}
