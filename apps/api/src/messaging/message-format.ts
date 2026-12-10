import { outboundToPlainText, type OutboundContent } from '@rhrosa/contracts';
import type { MessageType } from '@rhrosa/database';
import type { ChannelInput } from '../channels/channel.types.js';

export function outboundRow(content: OutboundContent): {
  messageType: MessageType;
  content: string;
  payload: OutboundContent;
} {
  const messageType: MessageType =
    content.type === 'buttons' ? 'BUTTONS' : content.type === 'list' ? 'LIST' : 'TEXT';
  return { messageType, content: outboundToPlainText(content), payload: content };
}

export function inboundRow(input: ChannelInput): {
  messageType: MessageType;
  content: string;
  payload: object | undefined;
} {
  switch (input.kind) {
    case 'text':
      return { messageType: 'TEXT', content: input.text, payload: undefined };
    case 'option':
      return { messageType: 'OPTION_REPLY', content: input.title, payload: input };
    case 'media':
      return {
        messageType: 'MEDIA',
        content: input.caption ?? `[${input.mediaType}]`,
        payload: input,
      };
  }
}

/**
 * Junta textos consecutivos ao próximo balão, se couber (spec 5.9, regra 3).
 * Ex.: [texto, botões] vira um único balão de botões com o texto no corpo.
 */
export function mergeReplies(replies: OutboundContent[]): OutboundContent[] {
  const out: OutboundContent[] = [];
  for (const reply of replies) {
    const prev = out.at(-1);
    if (prev?.type === 'text') {
      const text = `${prev.text}\n\n${reply.text}`;
      if (text.length <= 1024) {
        out[out.length - 1] = { ...reply, text };
        continue;
      }
    }
    out.push(reply);
  }
  return out;
}
