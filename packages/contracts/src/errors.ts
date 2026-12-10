import { z } from 'zod';

/** Formato único de erro da API (spec 7). */
export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

export const ERROR_CODES = {
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  NOT_FOUND: 'NOT_FOUND',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  TENANT_SUSPENDED: 'TENANT_SUSPENDED',
  /** Rota de empresa chamada sem empresa ativa no token: escolha com /auth/switch-tenant. */
  TENANT_REQUIRED: 'TENANT_REQUIRED',
  SLOT_UNAVAILABLE: 'SLOT_UNAVAILABLE',
  WINDOW_CLOSED: 'WINDOW_CLOSED',
  CONFLICT: 'CONFLICT',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL: 'INTERNAL',
} as const;
export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];
