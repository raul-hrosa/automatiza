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

/** A palavra-chave aparece no texto como palavra inteira (ou sequência de palavras). */
export function containsKeyword(normalizedText: string, keyword: string): boolean {
  const k = normalize(keyword);
  if (!k) return false;
  return ` ${normalizedText} `.includes(` ${k} `);
}

export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Corta no limite com reticências. Garante os limites do WhatsApp em textos montados. */
export function fit(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}
