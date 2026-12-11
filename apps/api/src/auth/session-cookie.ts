import { SESSION_COOKIE } from '@rhrosa/contracts';
import type { Request, Response } from 'express';
import { SESSION_TTL_SECONDS } from './token.service.js';

/** Lê um cookie do cabeçalho, sem depender do cookie-parser. */
export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0, index).trim() !== name) continue;
    const value = part.slice(index + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/** Token da requisição: `Authorization: Bearer` (testes, ferramentas) ou o cookie do painel. */
export function readSessionToken(req: Request): string | undefined {
  const auth = req.headers.authorization;
  if (auth?.startsWith('Bearer ')) return auth.slice('Bearer '.length).trim() || undefined;
  return readCookie(req, SESSION_COOKIE);
}

/** Cookie httpOnly, SameSite=Lax e Secure em produção (spec 9, segurança). */
export function setSessionCookie(
  res: Response,
  token: string,
  secure: boolean,
  maxAgeSeconds = SESSION_TTL_SECONDS,
) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: maxAgeSeconds * 1000,
  });
}

export function clearSessionCookie(res: Response, secure: boolean) {
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, sameSite: 'lax', secure, path: '/' });
}
