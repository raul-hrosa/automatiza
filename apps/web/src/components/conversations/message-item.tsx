'use client';

import type { MessageView, OutboundContent } from '@rhrosa/contracts';
import { cn } from '@/components/ui/cn';
import { IconBot, IconHeadset, IconList } from '@/components/ui/icons';
import { formatDateTime, formatTime } from '@/lib/format';

function outboundPayload(m: MessageView): OutboundContent | null {
  const p = m.payload as { type?: unknown } | null;
  if (!p || typeof p !== 'object') return null;
  if (p.type === 'buttons' || p.type === 'list' || p.type === 'text') return p as OutboundContent;
  return null;
}

function Meta({ m, tz, light }: { m: MessageView; tz: string; light?: boolean }) {
  const failed = m.deliveryStatus === 'FAILED';
  return (
    <span
      className={cn(
        'mt-1 flex items-center justify-end gap-1.5 text-[11px]',
        light ? 'text-white/75' : 'text-stone-500',
      )}
    >
      {failed && (
        <span className={cn('font-semibold', light ? 'text-red-100' : 'text-red-700')}>
          Falha no envio ·
        </span>
      )}
      <time dateTime={m.createdAt} title={formatDateTime(m.createdAt, tz)}>
        {formatTime(m.createdAt, tz)}
      </time>
    </span>
  );
}

/**
 * Uma mensagem no painel: contato à esquerda; bot e atendente à direita (cores e
 * rótulos diferentes); SYSTEM centralizada. Botões e listas do bot ficam legíveis.
 */
export function MessageItem({ message: m, timezone }: { message: MessageView; timezone: string }) {
  if (m.senderType === 'SYSTEM') {
    return (
      <li className="flex justify-center py-1">
        <p className="max-w-[85%] rounded-full bg-stone-200/70 px-3 py-1 text-center text-xs text-stone-700">
          {m.content}
          <span className="ml-1.5 text-stone-500">· {formatTime(m.createdAt, timezone)}</span>
        </p>
      </li>
    );
  }

  if (m.direction === 'INBOUND') {
    const option = m.messageType === 'OPTION_REPLY';
    return (
      <li className="flex justify-start">
        <div className="max-w-[85%] rounded-2xl rounded-tl-sm border border-stone-200 bg-white px-3.5 py-2 text-sm text-stone-900 shadow-xs sm:max-w-[75%]">
          <span className="sr-only">Contato: </span>
          {option && (
            <span className="mb-0.5 block text-[11px] font-medium tracking-wide text-stone-500 uppercase">
              Escolheu a opção
            </span>
          )}
          <span className={cn('break-words whitespace-pre-wrap', option && 'font-medium')}>
            {m.messageType === 'MEDIA' ? `📎 ${m.content || 'Mídia enviada'}` : m.content}
          </span>
          <Meta m={m} tz={timezone} />
        </div>
      </li>
    );
  }

  const human = m.senderType === 'HUMAN';
  const content = outboundPayload(m);
  const text = content?.text ?? m.content;
  return (
    <li className="flex flex-col items-end gap-1">
      <div
        className={cn(
          'max-w-[85%] rounded-2xl rounded-tr-sm px-3.5 py-2 text-sm shadow-xs sm:max-w-[75%]',
          human ? 'bg-brand-700 text-white' : 'border border-brand-100 bg-brand-50 text-stone-900',
        )}
      >
        <span
          className={cn(
            'mb-0.5 flex items-center gap-1 text-[11px] font-semibold',
            human ? 'text-brand-100' : 'text-brand-800',
          )}
        >
          {human ? <IconHeadset className="size-3.5" /> : <IconBot className="size-3.5" />}
          {human ? (m.senderUser?.name ?? 'Atendente') : 'Bot'}
        </span>
        <span className="break-words whitespace-pre-wrap">{text}</span>
        {content?.type === 'buttons' && (
          <div className="mt-2 border-t border-brand-200/70 pt-2">
            <p className="text-[11px] font-medium text-stone-500">Botões enviados</p>
            <ul className="mt-1 flex flex-wrap gap-1.5">
              {content.buttons.map((b) => (
                <li
                  key={b.id}
                  className="rounded-full border border-brand-300 bg-white px-2.5 py-0.5 text-xs font-medium text-brand-800"
                >
                  {b.title}
                </li>
              ))}
            </ul>
          </div>
        )}
        {content?.type === 'list' && (
          <div className="mt-2 border-t border-brand-200/70 pt-2">
            <p className="flex items-center gap-1 text-[11px] font-medium text-stone-500">
              <IconList className="size-3.5" /> Lista “{content.buttonLabel}”
            </p>
            <ol className="mt-1 flex flex-col gap-0.5 rounded-lg bg-white/80 px-2.5 py-1.5 text-xs">
              {content.items.map((it) => (
                <li key={it.id}>
                  <span className="font-medium text-stone-900">{it.title}</span>
                  {it.description && <span className="text-stone-500"> · {it.description}</span>}
                </li>
              ))}
            </ol>
          </div>
        )}
        <Meta m={m} tz={timezone} light={human} />
      </div>
    </li>
  );
}
