'use client';

import type { ListItem } from '@rhrosa/contracts';
import { useEffect, useRef } from 'react';

interface ListSheetProps {
  title: string;
  items: ListItem[];
  open: boolean;
  onClose: () => void;
  onSelect: (item: ListItem) => void;
}

/** Folha com os itens de uma lista. `<dialog>` modal: prende o foco e fecha com Esc. */
export function ListSheet({ title, items, open, onClose, onSelect }: ListSheetProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="list-sheet-title"
      onClose={onClose}
      onClick={(e) => {
        // Clique no fundo (fora do conteúdo) fecha.
        if (e.target === e.currentTarget) onClose();
      }}
      className="mx-auto mt-auto mb-0 max-h-[75dvh] w-full max-w-[410px] rounded-t-2xl bg-white p-0 text-stone-900 shadow-xl backdrop:bg-black/40 md:mb-6 md:rounded-2xl"
    >
      <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3">
        <h2 id="list-sheet-title" className="text-base font-semibold">
          {title}
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="rounded-full p-1.5 text-stone-600 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-brand-600"
          aria-label="Fechar lista"
        >
          <svg viewBox="0 0 20 20" className="size-5" fill="currentColor" aria-hidden="true">
            <path d="M5.28 4.22a.75.75 0 0 0-1.06 1.06L8.94 10l-4.72 4.72a.75.75 0 1 0 1.06 1.06L10 11.06l4.72 4.72a.75.75 0 1 0 1.06-1.06L11.06 10l4.72-4.72a.75.75 0 0 0-1.06-1.06L10 8.94 5.28 4.22Z" />
          </svg>
        </button>
      </div>
      <ul className="divide-y divide-stone-100 overflow-y-auto">
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => onSelect(item)}
              className="flex w-full flex-col items-start gap-0.5 px-4 py-3 text-left hover:bg-stone-50 focus-visible:bg-stone-100 focus-visible:outline-none"
            >
              <span className="font-medium">{item.title}</span>
              {item.description && (
                <span className="text-sm text-stone-600">{item.description}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </dialog>
  );
}
