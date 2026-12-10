/** Minúsculas, sem acentos e sem pontuação nas pontas. Usado em toda comparação de texto livre. */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * A palavra-chave aparece no começo de uma palavra do texto. Aceita variações no fim
 * ("abre" casa com "abrem", "horario" com "horarios") sem casar no meio ("pix" ≠ "apix").
 */
export function containsKeyword(normalizedText: string, keyword: string): boolean {
  const k = normalize(keyword);
  if (k.length < 3) return false;
  return ` ${normalizedText}`.includes(` ${k}`);
}

export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Corta no limite com reticências. Garante os limites do WhatsApp em textos montados. */
export function fit(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}
