import { randomInt } from 'node:crypto';

/**
 * Normaliza um telefone digitado para E.164 (`+` e dígitos). Sem código de país,
 * assume Brasil (+55). Devolve `null` se não parecer um telefone.
 */
export function normalizePhone(raw: string): string | null {
  const hasPlus = raw.trim().startsWith('+');
  let digits = raw.replace(/\D/g, '');
  if (!hasPlus && (digits.length === 10 || digits.length === 11)) digits = `55${digits}`;
  if (digits.length < 10 || digits.length > 15) return null;
  return `+${digits}`;
}

/** Celular fictício de São Paulo: +55 11 9XXXX-XXXX (spec 4.4). */
export function randomPhone(): string {
  return `+55119${String(randomInt(0, 100_000_000)).padStart(8, '0')}`;
}
