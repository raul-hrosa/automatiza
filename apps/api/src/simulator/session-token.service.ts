import { Inject, Injectable } from '@nestjs/common';
import { jwtVerify, SignJWT } from 'jose';
import { ENV, type Env } from '../config/env.js';

/** O que o token de sessão do simulador carrega (spec 4.4). O frontend nunca envia tenant. */
export interface SimulatorSessionClaims {
  tenantId: string;
  contactId: string;
  channelAccountId: string;
  phone: string;
}

export const SIMULATOR_AUDIENCE = 'simulator';
const ALG = 'HS256';
const TTL = '24h';

/** Token de sessão do simulador: segredo e `aud` próprios, sem acesso às rotas do painel. */
@Injectable()
export class SimulatorTokenService {
  private readonly key: Uint8Array;

  constructor(@Inject(ENV) env: Env) {
    this.key = new TextEncoder().encode(env.SIMULATOR_JWT_SECRET);
  }

  sign(claims: SimulatorSessionClaims): Promise<string> {
    return new SignJWT({ ...claims })
      .setProtectedHeader({ alg: ALG })
      .setSubject(claims.contactId)
      .setAudience(SIMULATOR_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(TTL)
      .sign(this.key);
  }

  /** Devolve as claims ou `null` se o token for inválido, expirado ou de outra audiência. */
  async verify(token: string): Promise<SimulatorSessionClaims | null> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        algorithms: [ALG],
        audience: SIMULATOR_AUDIENCE,
      });
      const { tenantId, contactId, channelAccountId, phone } = payload;
      if (
        typeof tenantId !== 'string' ||
        typeof contactId !== 'string' ||
        typeof channelAccountId !== 'string' ||
        typeof phone !== 'string'
      ) {
        return null;
      }
      return { tenantId, contactId, channelAccountId, phone };
    } catch {
      return null;
    }
  }
}
