import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ClsStore } from 'nestjs-cls';

/** O que cada requisição carrega no contexto (CLS). Preenchido pelos guards de autenticação. */
export interface RequestContext extends ClsStore {
  tenantId?: string;
  userId?: string;
  /** Requisição feita numa sessão de suporte (spec 16.4): marca a auditoria. */
  viaSupportSession?: boolean;
}

const SAFE_REQUEST_ID = /^[\w-]{1,64}$/;

/**
 * Usa o x-request-id do cliente se for seguro; senão gera um. Grava de volta no
 * cabeçalho, para que o log (pino) e o contexto (CLS) usem o mesmo valor,
 * qualquer que seja a ordem dos middlewares.
 */
export function resolveRequestId(req: IncomingMessage, res?: ServerResponse): string {
  const incoming = req.headers['x-request-id'];
  const id =
    typeof incoming === 'string' && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
  req.headers['x-request-id'] = id;
  if (res && !res.headersSent) res.setHeader('x-request-id', id);
  return id;
}
