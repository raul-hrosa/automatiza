'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { cn, focusRing } from './cn';

export interface MenuItem {
  key: string;
  label: ReactNode;
  description?: ReactNode;
  onSelect: () => void;
  /** Item atual (marcado com ✓ e aria-checked). */
  current?: boolean;
  disabled?: boolean;
  danger?: boolean;
}

/**
 * Menu suspenso acessível: abre com Enter, Espaço ou seta para baixo; navega com as
 * setas, Home e End; fecha com Esc ou clique fora e devolve o foco ao botão.
 */
export function Menu({
  trigger,
  triggerLabel,
  items,
  header,
  align = 'end',
  triggerClassName,
}: {
  trigger: ReactNode;
  triggerLabel: string;
  items: MenuItem[];
  header?: ReactNode;
  align?: 'start' | 'end';
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const menuId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const hasCheck = items.some((i) => i.current !== undefined);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  useEffect(() => {
    if (open) itemRefs.current[active]?.focus();
  }, [open, active]);

  const enabled = items.map((it, i) => (it.disabled ? -1 : i)).filter((i) => i >= 0);
  const move = (dir: 1 | -1) => {
    const pos = enabled.indexOf(active);
    const next = enabled[(pos + dir + enabled.length) % enabled.length];
    if (next !== undefined) setActive(next);
  };

  const close = (focusButton = true) => {
    setOpen(false);
    if (focusButton) buttonRef.current?.focus();
  };

  const openMenu = () => {
    const current = items.findIndex((i) => i.current);
    setActive(current >= 0 ? current : (enabled[0] ?? 0));
    setOpen(true);
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={triggerLabel}
        onClick={() => (open ? close(false) : openMenu())}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            openMenu();
          }
        }}
        className={cn('rounded-lg', focusRing, triggerClassName)}
      >
        {trigger}
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={triggerLabel}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') move(1);
            else if (e.key === 'ArrowUp') move(-1);
            else if (e.key === 'Home') setActive(enabled[0] ?? 0);
            else if (e.key === 'End') setActive(enabled[enabled.length - 1] ?? 0);
            else if (e.key === 'Escape') close();
            else if (e.key === 'Tab') close(false);
            else return;
            if (e.key !== 'Tab') e.preventDefault();
          }}
          className={cn(
            'absolute top-full z-40 mt-2 w-64 overflow-hidden rounded-xl border border-stone-200 bg-white py-1 shadow-xl',
            align === 'end' ? 'right-0' : 'left-0',
          )}
          style={{ animation: 'panel-pop 120ms ease-out' }}
        >
          {header && <div className="border-b border-stone-100 px-3 py-2">{header}</div>}
          {items.map((item, i) => (
            <button
              key={item.key}
              ref={(el) => {
                itemRefs.current[i] = el;
              }}
              type="button"
              role={hasCheck ? 'menuitemradio' : 'menuitem'}
              aria-checked={hasCheck ? !!item.current : undefined}
              tabIndex={i === active ? 0 : -1}
              disabled={item.disabled}
              onMouseEnter={() => !item.disabled && setActive(i)}
              onClick={() => {
                close();
                item.onSelect();
              }}
              className={cn(
                'flex w-full items-start gap-2 px-3 py-2 text-left text-sm outline-none focus:bg-stone-100 disabled:opacity-50',
                item.danger ? 'text-red-700' : 'text-stone-800',
              )}
            >
              {hasCheck && (
                <span aria-hidden="true" className="w-4 shrink-0 text-brand-700">
                  {item.current ? '✓' : ''}
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{item.label}</span>
                {item.description && (
                  <span className="block truncate text-xs text-stone-500">{item.description}</span>
                )}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
