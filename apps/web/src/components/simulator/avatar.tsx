/** Iniciais do nome (até duas letras), para o avatar da empresa. */
export function initials(name: string): string {
  const words = name
    .split(/\s+/)
    .filter((w) => w.length > 2 || /^[A-ZÀ-Ý]/.test(w))
    .filter(Boolean);
  const picked = words.length >= 2 ? [words[0]!, words.at(-1)!] : words.slice(0, 1);
  return picked.map((w) => w[0]!.toUpperCase()).join('') || '?';
}

export function Avatar({ name, size = 'md' }: { name: string; size?: 'md' | 'lg' }) {
  const dims = size === 'lg' ? 'size-16 text-xl' : 'size-10 text-sm';
  return (
    <span
      aria-hidden="true"
      className={`${dims} flex shrink-0 items-center justify-center rounded-full bg-amber-100 font-semibold text-brand-700 ring-2 ring-white/70`}
    >
      {initials(name)}
    </span>
  );
}
