'use client';

import type { OutboundContent, SimulatorMessage } from '@rhrosa/contracts';

const timeFormat = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });

export const formatTime = (iso: string) => timeFormat.format(new Date(iso));

export interface OptionChoice {
  optionId: string;
  title: string;
}

function asContent(content: SimulatorMessage['content']): OutboundContent {
  return typeof content === 'string' ? { type: 'text', text: content } : content;
}

function Time({ iso, pending }: { iso: string; pending?: boolean }) {
  return (
    <span className="float-right mt-1.5 ml-3 flex translate-y-1 items-center gap-1 text-[11px] leading-none text-stone-500">
      <time dateTime={iso}>{formatTime(iso)}</time>
      {pending && (
        <svg
          viewBox="0 0 16 16"
          className="size-3"
          fill="none"
          stroke="currentColor"
          aria-label="Enviando"
        >
          <circle cx="8" cy="8" r="6" strokeWidth="1.5" />
          <path d="M8 5v3l2 1.5" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      )}
    </span>
  );
}

/** Mensagem de sistema: centralizada e discreta. */
export function SystemNote({ text }: { text: string }) {
  return (
    <li className="flex justify-center py-1">
      <p className="max-w-[85%] rounded-lg bg-white/80 px-3 py-1 text-center text-xs text-stone-600 shadow-sm">
        {text}
      </p>
    </li>
  );
}

/** Balão do contato (direita, verde). */
export function OutgoingBubble({
  text,
  createdAt,
  pending,
}: {
  text: string;
  createdAt: string;
  pending?: boolean;
}) {
  return (
    <li className="flex justify-end">
      <div className="max-w-[85%] rounded-xl rounded-tr-sm bg-bubble-out px-3 py-2 text-[15px] text-stone-900 shadow-sm">
        <span className="sr-only">Você: </span>
        <span className="break-words whitespace-pre-wrap">{text}</span>
        <Time iso={createdAt} pending={pending} />
      </div>
    </li>
  );
}

interface IncomingProps {
  message: SimulatorMessage;
  companyName: string;
  onOption: (choice: OptionChoice) => void;
  onOpenList: (content: Extract<OutboundContent, { type: 'list' }>) => void;
}

/** Balão da empresa (esquerda, branco): bot ou atendente, com botões e lista clicáveis. */
export function IncomingBubble({ message, companyName, onOption, onOpenList }: IncomingProps) {
  const content = asContent(message.content);
  const human = message.senderType === 'HUMAN';
  return (
    <li className="flex flex-col items-start gap-1">
      <div className="max-w-[85%] min-w-24 rounded-xl rounded-tl-sm bg-white px-3 py-2 text-[15px] text-stone-900 shadow-sm">
        <span className="sr-only">{human ? `Atendente de ${companyName}` : companyName}: </span>
        {human && (
          <span aria-hidden="true" className="mb-0.5 block text-xs font-semibold text-brand-700">
            Atendente
          </span>
        )}
        <span className="break-words whitespace-pre-wrap">{content.text}</span>
        <Time iso={message.createdAt} />
        {content.type === 'list' && (
          <button
            type="button"
            onClick={() => onOpenList(content)}
            className="mt-2 -mb-1 flex w-full items-center justify-center gap-2 border-t border-stone-200 pt-2 pb-1 font-medium text-brand-700 hover:text-brand-800 focus-visible:rounded focus-visible:outline-2 focus-visible:outline-brand-600"
          >
            <svg viewBox="0 0 20 20" className="size-4" fill="currentColor" aria-hidden="true">
              <path d="M3 5.5a1 1 0 1 1 0-2 1 1 0 0 1 0 2Zm4-1.75h10a.75.75 0 0 1 0 1.5H7a.75.75 0 0 1 0-1.5ZM3 11a1 1 0 1 1 0-2 1 1 0 0 1 0 2Zm4-1.75h10a.75.75 0 0 1 0 1.5H7a.75.75 0 0 1 0-1.5ZM3 16.5a1 1 0 1 1 0-2 1 1 0 0 1 0 2Zm4-1.75h10a.75.75 0 0 1 0 1.5H7a.75.75 0 0 1 0-1.5Z" />
            </svg>
            {content.buttonLabel}
          </button>
        )}
      </div>
      {content.type === 'buttons' && (
        <div className="flex w-[85%] max-w-72 flex-col gap-1" role="group" aria-label="Opções">
          {content.buttons.map((button) => (
            <button
              key={button.id}
              type="button"
              onClick={() => onOption({ optionId: button.id, title: button.title })}
              className="rounded-xl bg-white px-3 py-2 text-center text-[15px] font-medium text-brand-700 shadow-sm hover:bg-stone-50 focus-visible:outline-2 focus-visible:outline-brand-600"
            >
              {button.title}
            </button>
          ))}
        </div>
      )}
    </li>
  );
}
