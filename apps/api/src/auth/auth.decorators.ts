import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthInfo } from './auth.types.js';

export const AUTH_MODE = 'rhrosa:auth-mode';

/**
 * Como o guard global trata a rota:
 * - `tenant` (padrão): token válido com empresa ativa; vínculo e status revalidados.
 * - `session`: token válido; a empresa é opcional (ex.: /auth/me, /auth/switch-tenant).
 * - `platform`: token válido de usuário com platform_role ADMIN; sem empresa (spec 7.9).
 * - `public`: sem token (health, docs, simulador, webhooks).
 */
export type AuthMode = 'tenant' | 'session' | 'platform' | 'public';

/** Rota aberta, sem token. Use no simulador, nos webhooks de canal e no health. */
export const Public = () => SetMetadata(AUTH_MODE, 'public' satisfies AuthMode);

/** Exige login, mas não empresa ativa. */
export const SessionOnly = () => SetMetadata(AUTH_MODE, 'session' satisfies AuthMode);

/** Rotas do console de operação: platform_role ADMIN, sem empresa (spec 7.1 e 7.9). */
export const PlatformOnly = () => SetMetadata(AUTH_MODE, 'platform' satisfies AuthMode);

/** Usuário autenticado da requisição (preenchido pelo guard). */
export const CurrentAuth = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthInfo => {
  const req = ctx.switchToHttp().getRequest<Request & { auth?: AuthInfo }>();
  if (!req.auth) throw new Error('CurrentAuth usado numa rota sem autenticação');
  return req.auth;
});
