import type { Session } from '@rhrosa/contracts';

/**
 * Para onde mandar o usuário depois do login (spec 7.1): empresa ativa → painel; vários
 * vínculos sem empresa ativa → escolha; só operador da plataforma → console.
 * `null`: a conta não tem acesso a nada.
 */
export function homeFor(session: Session): string | null {
  if (session.activeTenant) return '/painel';
  if (session.memberships.length > 0) return '/escolher-empresa';
  if (session.user.platformRole === 'ADMIN') return '/platform';
  return null;
}

/** Só aceita caminhos internos do painel como destino depois do login. */
export function safeNext(next: string | null | undefined): string | null {
  if (!next || !next.startsWith('/painel') || next.startsWith('//')) return null;
  return next;
}
