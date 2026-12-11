'use client';

import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { cn, focusRing } from './cn';

export interface TabItem<K extends string> {
  key: K;
  label: ReactNode;
  /** Contador opcional ao lado do rótulo. */
  count?: number | null;
}

/**
 * Abas (role="tablist") com setas, Home e End. Funciona como filtro: o conteúdo
 * fica fora, ligado por `aria-controls` quando `panelId` é informado.
 */
export function Tabs<K extends string>({
  items,
  value,
  onChange,
  label,
  panelId,
  className,
}: {
  items: TabItem<K>[];
  value: K;
  onChange: (key: K) => void;
  label: string;
  panelId?: string;
  className?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (e: KeyboardEvent, index: number) => {
    let next = index;
    if (e.key === 'ArrowRight') next = (index + 1) % items.length;
    else if (e.key === 'ArrowLeft') next = (index - 1 + items.length) % items.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = items.length - 1;
    else return;
    e.preventDefault();
    const item = items[next];
    if (!item) return;
    onChange(item.key);
    refs.current[next]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn('flex gap-1 overflow-x-auto rounded-lg bg-stone-100 p-1', className)}
    >
      {items.map((item, i) => {
        const selected = item.key === value;
        return (
          <button
            key={item.key}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={panelId}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(item.key)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              'inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium whitespace-nowrap transition-colors',
              focusRing,
              selected
                ? 'bg-white text-stone-900 shadow-sm'
                : 'text-stone-600 hover:text-stone-900',
            )}
          >
            {item.label}
            {item.count != null && item.count > 0 && (
              <span
                className={cn(
                  'min-w-5 rounded-full px-1.5 text-xs tabular-nums',
                  selected ? 'bg-amber-100 text-amber-900' : 'bg-stone-200 text-stone-700',
                )}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Grupo de opções exclusivas (filtro de período), com setas do teclado. */
export function SegmentedControl<K extends string>({
  items,
  value,
  onChange,
  label,
  className,
}: {
  items: { key: K; label: ReactNode }[];
  value: K;
  onChange: (key: K) => void;
  label: string;
  className?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn('inline-flex rounded-lg border border-stone-300 bg-white p-0.5', className)}
    >
      {items.map((item, i) => {
        const selected = item.key === value;
        return (
          <button
            key={item.key}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(item.key)}
            onKeyDown={(e) => {
              const delta = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
              if (!delta) return;
              e.preventDefault();
              const next = (i + delta + items.length) % items.length;
              const target = items[next];
              if (target) onChange(target.key);
              refs.current[next]?.focus();
            }}
            className={cn(
              'rounded-md px-3 py-1 text-sm font-medium transition-colors',
              focusRing,
              selected ? 'bg-brand-700 text-white' : 'text-stone-700 hover:bg-stone-100',
            )}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
