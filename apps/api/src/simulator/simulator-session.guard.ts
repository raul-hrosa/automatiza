import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import { ERROR_CODES } from '@rhrosa/contracts';
import type { BasePrismaClient } from '@rhrosa/database';
import type { Request } from 'express';
import { ClsService } from 'nestjs-cls';
import type { RequestContext } from '../common/context/request-context.js';
import { AppError } from '../common/errors/app-error.js';
import { PRISMA } from '../database/database.module.js';
import { SimulatorTokenService, type SimulatorSessionClaims } from './session-token.service.js';

type SimulatorRequest = Request & { simulatorSession?: SimulatorSessionClaims };

const unauthorized = () =>
  new AppError(
    ERROR_CODES.UNAUTHORIZED,
    'Sessão do simulador inválida ou expirada',
    HttpStatus.UNAUTHORIZED,
  );

/**
 * Valida o token de sessão do simulador (aud `simulator`) e põe o tenant dele no
 * contexto. Revalida a cada requisição que a empresa segue ativa, com o simulador
 * ligado, e que o contato existe: desligar o simulador tem efeito imediato.
 */
@Injectable()
export class SimulatorSessionGuard implements CanActivate {
  constructor(
    private readonly tokens: SimulatorTokenService,
    @Inject(PRISMA) private readonly prisma: BasePrismaClient,
    private readonly cls: ClsService<RequestContext>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<SimulatorRequest>();
    const [scheme, token] = (req.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw unauthorized();
    const claims = await this.tokens.verify(token);
    if (!claims) throw unauthorized();

    const [channel, contact] = await Promise.all([
      this.prisma.channelAccount.findFirst({
        where: {
          id: claims.channelAccountId,
          tenantId: claims.tenantId,
          channelType: 'SIMULATOR',
          active: true,
          tenant: { status: 'ACTIVE', settings: { is: { simulatorEnabled: true } } },
        },
        select: { id: true },
      }),
      this.prisma.contact.findFirst({
        where: { id: claims.contactId, tenantId: claims.tenantId, phone: claims.phone },
        select: { id: true },
      }),
    ]);
    if (!channel || !contact) throw unauthorized();

    this.cls.set('tenantId', claims.tenantId);
    req.simulatorSession = claims;
    return true;
  }
}

/** Claims da sessão validada pelo `SimulatorSessionGuard`. */
export const SimulatorSession = createParamDecorator(
  (_: unknown, context: ExecutionContext): SimulatorSessionClaims => {
    const session = context.switchToHttp().getRequest<SimulatorRequest>().simulatorSession;
    if (!session) throw unauthorized();
    return session;
  },
);
