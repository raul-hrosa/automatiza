import { z } from 'zod';

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use o formato HH:MM');

export const timeRangeSchema = z
  .object({ start: hhmm, end: hhmm })
  .refine((r) => r.start < r.end, 'O início precisa ser antes do fim');
export type TimeRange = z.infer<typeof timeRangeSchema>;

const dayRangesSchema = z
  .array(timeRangeSchema)
  .max(6)
  .refine((ranges) => {
    const sorted = [...ranges].sort((a, b) => a.start.localeCompare(b.start));
    return sorted.every((r, i) => i === 0 || sorted[i - 1]!.end <= r.start);
  }, 'Os blocos do dia não podem se sobrepor');

/**
 * Horário de funcionamento por dia da semana (spec 3.2). Pausas, como o almoço,
 * são representadas como dois blocos no mesmo dia. Dia vazio = fechado.
 */
export const businessHoursSchema = z.object(
  Object.fromEntries(WEEKDAYS.map((d) => [d, dayRangesSchema])) as Record<
    Weekday,
    typeof dayRangesSchema
  >,
);
export type BusinessHours = z.infer<typeof businessHoursSchema>;

/** Termos do ramo usados nos textos do bot e do painel (spec 3.2). */
export const vocabularySchema = z.object({
  customer: z.string().min(1).max(30),
  service: z.string().min(1).max(30),
  services: z.string().min(1).max(30),
  appointment: z.string().min(1).max(30),
});
export type Vocabulary = z.infer<typeof vocabularySchema>;

/** Textos do bot editáveis pela empresa. Aceitam {placeholders} do vocabulário. */
export const botMessagesSchema = z.object({
  welcome: z.string().min(1).max(500),
  handoff: z.string().min(1).max(500),
  handback: z.string().min(1).max(500),
  invalid: z.string().min(1).max(500),
  invalidOfferHuman: z.string().min(1).max(500),
  expired: z.string().min(1).max(500),
  unsupportedMedia: z.string().min(1).max(500),
  error: z.string().min(1).max(500),
});
export type BotMessages = z.infer<typeof botMessagesSchema>;

export const DEFAULT_BOT_MESSAGES: BotMessages = {
  welcome: 'Olá! Seja bem-vindo à {tenantName}. Como posso ajudar?',
  handoff: 'Certo! Um atendente vai falar com você em breve.',
  handback: 'Voltei! Como posso ajudar?',
  invalid: 'Não entendi. Escolha uma das opções abaixo:',
  invalidOfferHuman: 'Ainda não consegui entender. Quer falar com um atendente?',
  expired: 'Faz um tempo que não conversamos. Vamos recomeçar?',
  unsupportedMedia:
    'Ainda não consigo ouvir áudios nem ver arquivos. Pode escrever ou escolher uma opção?',
  error: 'Tivemos um problema por aqui. Vou chamar um atendente para te ajudar.',
};

/** Troca {chave} pelos valores informados; chaves desconhecidas ficam como estão. */
export function fillTemplate(text: string, values: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
}
