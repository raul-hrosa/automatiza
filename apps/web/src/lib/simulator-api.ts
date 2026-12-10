import type {
  ApiError,
  CreateSimulatorSession,
  InboundInput,
  SimulatorInfo,
  SimulatorMessages,
  SimulatorSendResult,
  SimulatorSession,
} from '@rhrosa/contracts';
import { API_URL } from './api';

/** Erro da API no formato padrão `{ error: { code, message } }`. */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

async function call<T>(path: string, init: RequestInit & { token?: string } = {}): Promise<T> {
  const { token, headers, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(`${API_URL}/simulator${path}`, {
      ...rest,
      cache: 'no-store',
      headers: {
        ...(rest.body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
    });
  } catch {
    throw new ApiRequestError(0, 'NETWORK', 'Sem conexão com o servidor. Tente de novo.');
  }
  if (res.status === 204) return undefined as T;
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const error = (body as ApiError | null)?.error;
    throw new ApiRequestError(
      res.status,
      error?.code ?? 'INTERNAL',
      error?.message ?? 'Algo deu errado. Tente de novo.',
    );
  }
  return body as T;
}

/** Cliente das rotas públicas do simulador (spec 7.2). */
export const simulatorApi = {
  info: (slug: string) => call<SimulatorInfo>(`/${encodeURIComponent(slug)}`),

  createSession: (slug: string, body: CreateSimulatorSession) =>
    call<SimulatorSession>(`/${encodeURIComponent(slug)}/sessions`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  send: (token: string, input: InboundInput) =>
    call<SimulatorSendResult>('/session/messages', {
      method: 'POST',
      token,
      body: JSON.stringify(input),
    }),

  messages: (token: string, after?: string) =>
    call<SimulatorMessages>(
      `/session/messages${after ? `?after=${encodeURIComponent(after)}` : ''}`,
      { token },
    ),

  restart: (token: string) => call<void>('/session/restart', { method: 'POST', token }),
};
