'use client';

import type { TimeseriesWidget } from '@rhrosa/contracts';
import { useId, useMemo, useRef, useState } from 'react';
import { formatLocalDate, formatNumber } from '@/lib/format';

/** Cores das séries, em ordem fixa (a 1ª é a cor da marca). */
const SERIES_COLORS = ['#0f766e', '#e8692a', '#257de0', '#6a4ce2'];

const W = 640;
const H = 200;
const PAD = { top: 12, right: 12, bottom: 26, left: 36 };

function niceMax(value: number): number {
  if (value <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(value));
  const n = value / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * pow;
}

const dayLabel = (date: string) => {
  const [, m, d] = date.split('-');
  return `${d}/${m}`;
};

/**
 * Linha por dia, em SVG próprio: eixos discretos, cruz e dica ao passar o mouse
 * (ou com as setas, quando o gráfico tem foco) e tabela com os mesmos dados.
 */
export function TimeseriesChart({ widget }: { widget: TimeseriesWidget }) {
  const { series } = widget;
  const dates = useMemo(() => series[0]?.points.map((p) => p.date) ?? [], [series]);
  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const titleId = useId();

  const max = niceMax(Math.max(0, ...series.flatMap((s) => s.points.map((p) => p.value))));
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const x = (i: number) =>
    PAD.left + (dates.length <= 1 ? innerW / 2 : (i / (dates.length - 1)) * innerW);
  const y = (v: number) => PAD.top + innerH - (v / max) * innerH;
  const ticks = [0, max / 2, max];
  const labelEvery = Math.max(1, Math.ceil(dates.length / 7));
  const total = (s: (typeof series)[number]) => s.points.reduce((acc, p) => acc + p.value, 0);

  if (dates.length === 0) {
    return <p className="py-8 text-center text-sm text-stone-500">Sem dados no período.</p>;
  }

  const onMove = (clientX: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const px = ((clientX - rect.left) / rect.width) * W;
    const ratio = (px - PAD.left) / innerW;
    setHover(Math.min(dates.length - 1, Math.max(0, Math.round(ratio * (dates.length - 1)))));
  };

  const hoverDate = hover !== null ? dates[hover] : undefined;

  return (
    <div>
      {series.length > 1 && (
        <ul
          className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600"
          aria-hidden="true"
        >
          {series.map((s, i) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span
                className="inline-block h-0.5 w-4 rounded"
                style={{ background: SERIES_COLORS[i % SERIES_COLORS.length] }}
              />
              {s.label} · {formatNumber(total(s))}
            </li>
          ))}
        </ul>
      )}
      <div className="relative">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full touch-none select-none"
          role="img"
          aria-labelledby={titleId}
          tabIndex={0}
          onPointerMove={(e) => onMove(e.clientX)}
          onPointerLeave={() => setHover(null)}
          onBlur={() => setHover(null)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
              e.preventDefault();
              const d = e.key === 'ArrowRight' ? 1 : -1;
              setHover((h) =>
                Math.min(dates.length - 1, Math.max(0, (h ?? (d > 0 ? -1 : dates.length)) + d)),
              );
            }
          }}
          style={{ outlineOffset: 4 }}
        >
          <title id={titleId}>
            {`${widget.title}: ${series.map((s) => `${s.label}, total ${formatNumber(total(s))}`).join('; ')}. Use as setas para ver cada dia.`}
          </title>
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={PAD.left}
                x2={W - PAD.right}
                y1={y(t)}
                y2={y(t)}
                stroke="#e7e5e4"
                strokeDasharray={t === 0 ? undefined : '3 4'}
              />
              <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#78716c">
                {formatNumber(t)}
              </text>
            </g>
          ))}
          {dates.map((d, i) =>
            i % labelEvery === 0 || i === dates.length - 1 ? (
              <text
                key={d}
                x={x(i)}
                y={H - 6}
                textAnchor={i === 0 ? 'start' : i === dates.length - 1 ? 'end' : 'middle'}
                fontSize="11"
                fill="#78716c"
              >
                {dayLabel(d)}
              </text>
            ) : null,
          )}
          {series.map((s, si) => {
            const color = SERIES_COLORS[si % SERIES_COLORS.length]!;
            const path = s.points
              .map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(p.value)}`)
              .join(' ');
            const area = `${path} L${x(s.points.length - 1)},${y(0)} L${x(0)},${y(0)} Z`;
            return (
              <g key={s.key}>
                {series.length === 1 && <path d={area} fill={color} opacity={0.08} />}
                <path d={path} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
              </g>
            );
          })}
          {hover !== null && (
            <g>
              <line
                x1={x(hover)}
                x2={x(hover)}
                y1={PAD.top}
                y2={y(0)}
                stroke="#a8a29e"
                strokeWidth={1}
              />
              {series.map((s, si) => {
                const v = s.points[hover]?.value ?? 0;
                return (
                  <circle
                    key={s.key}
                    cx={x(hover)}
                    cy={y(v)}
                    r={4.5}
                    fill={SERIES_COLORS[si % SERIES_COLORS.length]}
                    stroke="#fff"
                    strokeWidth={2}
                  />
                );
              })}
            </g>
          )}
        </svg>
        {hover !== null && hoverDate && (
          <div
            role="status"
            className="pointer-events-none absolute top-0 z-10 min-w-36 -translate-x-1/2 rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs shadow-lg"
            style={{ left: `${Math.min(85, Math.max(15, (x(hover) / W) * 100))}%` }}
          >
            <p className="font-semibold text-stone-900 first-letter:uppercase">
              {formatLocalDate(hoverDate, { short: true })}
            </p>
            {series.map((s, si) => (
              <p
                key={s.key}
                className="mt-0.5 flex items-center justify-between gap-3 text-stone-700"
              >
                <span className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="inline-block size-2 rounded-full"
                    style={{ background: SERIES_COLORS[si % SERIES_COLORS.length] }}
                  />
                  {s.label}
                </span>
                <span className="font-semibold tabular-nums">
                  {formatNumber(s.points[hover]?.value ?? 0)}
                </span>
              </p>
            ))}
          </div>
        )}
      </div>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-xs font-medium text-stone-500 hover:text-stone-800">
          Ver dados em tabela
        </summary>
        <div className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-stone-200">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">{widget.title}</caption>
            <thead className="sticky top-0 bg-stone-50 text-stone-500">
              <tr>
                <th scope="col" className="px-3 py-1.5 font-medium">
                  Dia
                </th>
                {series.map((s) => (
                  <th key={s.key} scope="col" className="px-3 py-1.5 text-right font-medium">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {dates.map((d, i) => (
                <tr key={d}>
                  <th scope="row" className="px-3 py-1 font-normal text-stone-700">
                    {dayLabel(d)}
                  </th>
                  {series.map((s) => (
                    <td key={s.key} className="px-3 py-1 text-right tabular-nums">
                      {formatNumber(s.points[i]?.value ?? 0)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
