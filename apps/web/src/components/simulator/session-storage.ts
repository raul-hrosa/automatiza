/** Sessão do simulador guardada no `sessionStorage`: recarregar a página mantém a conversa. */
export interface StoredSession {
  token: string;
  contact: { name: string; phone: string };
  /** Cursor do último "reiniciar": mensagens até ele não são mais mostradas. */
  since?: { id: string; seq: number };
}

const key = (slug: string) => `rhrosa:simulator:${slug}`;

export function loadSession(slug: string): StoredSession | null {
  try {
    const raw = sessionStorage.getItem(key(slug));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    return typeof parsed.token === 'string' && parsed.contact ? (parsed as StoredSession) : null;
  } catch {
    return null;
  }
}

export function saveSession(slug: string, session: StoredSession | null) {
  try {
    if (session) sessionStorage.setItem(key(slug), JSON.stringify(session));
    else sessionStorage.removeItem(key(slug));
  } catch {
    // Armazenamento indisponível (modo privado restrito): a sessão vale só nesta aba.
  }
}
