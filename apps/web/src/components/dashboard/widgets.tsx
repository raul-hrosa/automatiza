'use client';

import type {
  DashboardWidget,
  FunnelWidget,
  KpiWidget,
  ListWidget,
  TimeseriesWidget,
} from '@rhrosa/contracts';
import Link from 'next/link';
import { PANEL_BASE } from '@/components/panel/panel-shell';
import { usePanel } from '@/components/panel/panel-context';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { cn, focusRing } from '@/components/ui/cn';
import { IconChevronRight } from '@/components/ui/icons';
import {
  formatCurrency,
  formatDateTime,
  formatMinutes,
  formatNumber,
  formatPercent,
  formatRelative,
} from '@/lib/format';
import { TimeseriesChart } from './timeseries-chart';

function formatKpi(value: number, format: KpiWidget['format']): string {
  switch (format) {
    case 'percent':
      return formatPercent(value);
    case 'minutes':
      return formatMinutes(value);
    case 'currency_cents':
      return formatCurrency(value / 100);
    default:
      return formatNumber(value);
  }
}

export function KpiCard({ widget, highlight }: { widget: KpiWidget; highlight?: boolean }) {
  const empty = widget.value === null;
  return (
    <section
      className={cn(
        'flex h-full flex-col rounded-xl border p-4 shadow-xs',
        highlight ? 'border-amber-300 bg-amber-50' : 'border-stone-200 bg-white',
      )}
      aria-labelledby={`kpi-${widget.key}`}
    >
      <h3 id={`kpi-${widget.key}`} className="text-sm font-medium text-stone-600">
        {widget.title}
      </h3>
      <p
        className={cn(
          'mt-1 text-2xl font-semibold sm:text-3xl tracking-tight tabular-nums',
          empty ? 'text-stone-400' : 'text-stone-900',
        )}
      >
        {empty ? '—' : formatKpi(widget.value!, widget.format)}
      </p>
      {highlight && (
        <Link
          href={`${PANEL_BASE}/conversations`}
          className="mt-1 text-xs font-semibold text-amber-900 underline underline-offset-2"
        >
          Precisa de atenção: ver conversas
        </Link>
      )}
      {(widget.description || empty) && (
        <p className="mt-1 text-xs text-stone-500">
          {empty ? 'Sem dados suficientes no período.' : widget.description}
        </p>
      )}
      {widget.breakdown.length > 0 && (
        <ul className="mt-3 flex flex-col gap-1 border-t border-stone-100 pt-2 text-xs">
          {widget.breakdown.map((b) => (
            <li key={b.key} className="flex justify-between gap-2 text-stone-600">
              <span>{b.label}</span>
              <span className="font-semibold text-stone-800 tabular-nums">
                {formatKpi(b.value, widget.format)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Funil em barras horizontais; a etapa com maior perda leva ícone, texto e borda. */
export function FunnelCard({ widget }: { widget: FunnelWidget }) {
  const first = widget.steps[0]?.count ?? 0;
  const hasData = first > 0;
  return (
    <Card>
      <CardHeader titleAs="h3" title={widget.title} description={widget.description} />
      <CardBody>
        {!hasData ? (
          <p className="py-6 text-center text-sm text-stone-500">
            Ninguém começou a agendar no período.
          </p>
        ) : (
          <ol className="flex flex-col gap-2.5">
            {widget.steps.map((step, i) => {
              const ratio = first ? step.count / first : 0;
              const worst = step.key === widget.biggestLossStep;
              return (
                <li
                  key={step.key}
                  className={cn(
                    'rounded-lg px-2 py-1.5',
                    worst && 'bg-amber-50 ring-1 ring-amber-300 ring-inset',
                  )}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                    <span className="font-medium text-stone-800">
                      <span className="mr-1.5 text-stone-400 tabular-nums">{i + 1}.</span>
                      {step.label}
                    </span>
                    <span className="text-stone-600 tabular-nums">
                      <span className="font-semibold text-stone-900">
                        {formatNumber(step.count)}
                      </span>
                      {step.conversionFromPrevious !== null && (
                        <span className="ml-1.5 text-xs">
                          ({formatPercent(step.conversionFromPrevious)} da etapa anterior)
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="mt-1 h-2.5 rounded-full bg-stone-100" aria-hidden="true">
                    <div
                      className={cn('h-full rounded-full', worst ? 'bg-amber-500' : 'bg-brand-600')}
                      style={{ width: `${Math.max(ratio * 100, step.count ? 2 : 0)}%` }}
                    />
                  </div>
                  {worst && step.lossFromPrevious > 0 && (
                    <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-amber-900">
                      <span aria-hidden="true">▼</span>
                      Maior perda: {formatNumber(step.lossFromPrevious)}{' '}
                      {step.lossFromPrevious === 1 ? 'pessoa parou' : 'pessoas pararam'} antes desta
                      etapa
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        {widget.abandonment.length > 0 && (
          <div className="mt-4 border-t border-stone-100 pt-3">
            <h4 className="text-xs font-semibold tracking-wide text-stone-500 uppercase">
              Onde desistiram (expiradas ou canceladas)
            </h4>
            <ul className="mt-2 flex flex-wrap gap-2">
              {widget.abandonment.map((a) => (
                <li key={a.step}>
                  <Badge tone="neutral">
                    {a.label}: <strong className="tabular-nums">{formatNumber(a.count)}</strong>
                  </Badge>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

/** Traduz o `href` do widget (`/conversations/<id>`) para a rota do painel. */
const panelHref = (href: string) => `${PANEL_BASE}${href.startsWith('/') ? href : `/${href}`}`;

export function ListCard({ widget }: { widget: ListWidget }) {
  const { timezone } = usePanel();
  return (
    <Card>
      <CardHeader titleAs="h3" title={widget.title} description={widget.description} />
      {widget.items.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-stone-500">{widget.emptyText}</p>
      ) : (
        <ul className="divide-y divide-stone-100">
          {widget.items.map((item) => {
            const body = (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-stone-900">
                    {item.title}
                  </span>
                  {item.subtitle && (
                    <span className="block truncate text-xs text-stone-500">{item.subtitle}</span>
                  )}
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  {item.badge && (
                    <Badge
                      tone={item.badge.toLowerCase().includes('humano') ? 'warning' : 'neutral'}
                    >
                      {item.badge}
                    </Badge>
                  )}
                  {item.timestamp && (
                    <time
                      dateTime={item.timestamp}
                      title={formatDateTime(item.timestamp, timezone)}
                      className="text-xs text-stone-500"
                    >
                      {new Date(item.timestamp).getTime() > Date.now()
                        ? formatDateTime(item.timestamp, timezone)
                        : formatRelative(item.timestamp, timezone)}
                    </time>
                  )}
                </span>
              </>
            );
            return (
              <li key={item.id}>
                {item.href ? (
                  <Link
                    href={panelHref(item.href)}
                    className={cn(
                      'flex items-center gap-3 px-5 py-3 hover:bg-stone-50',
                      focusRing,
                      'focus-visible:-outline-offset-2',
                    )}
                  >
                    {body}
                    <IconChevronRight className="size-4 shrink-0 text-stone-400" />
                  </Link>
                ) : (
                  <div className="flex items-center gap-3 px-5 py-3">{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

export function TimeseriesCard({ widget }: { widget: TimeseriesWidget }) {
  return (
    <Card>
      <CardHeader titleAs="h3" title={widget.title} description={widget.description} />
      <CardBody>
        <TimeseriesChart widget={widget} />
      </CardBody>
    </Card>
  );
}

/** Desenha qualquer widget pelo tipo (spec 7.8): módulo novo não exige tela nova. */
export function Widget({ widget }: { widget: DashboardWidget }) {
  switch (widget.kind) {
    case 'kpi':
      return (
        <KpiCard
          widget={widget}
          highlight={widget.key === 'core.waiting_human' && (widget.value ?? 0) > 0}
        />
      );
    case 'funnel':
      return <FunnelCard widget={widget} />;
    case 'list':
      return <ListCard widget={widget} />;
    case 'timeseries':
      return <TimeseriesCard widget={widget} />;
    default:
      return null;
  }
}
