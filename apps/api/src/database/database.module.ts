import { Global, Inject, Injectable, Module, type OnModuleDestroy } from '@nestjs/common';
import {
  createPrismaClient,
  withTenantScope,
  type BasePrismaClient,
  type TenantScopedClient,
} from '@rhrosa/database';
import { ClsService } from 'nestjs-cls';
import type { RequestContext } from '../common/context/request-context.js';
import { ENV, type Env } from '../config/env.js';

/** Client sem escopo de tenant: só para plataforma, webhooks de canal e health check. */
export const PRISMA = Symbol('PRISMA');
/** Client com o tenant do contexto aplicado em toda consulta. O padrão dos módulos de empresa. */
export const TENANT_PRISMA = Symbol('TENANT_PRISMA');

@Injectable()
class PrismaLifecycle implements OnModuleDestroy {
  constructor(@Inject(PRISMA) private readonly prisma: BasePrismaClient) {}
  async onModuleDestroy() {
    await this.prisma.$disconnect();
  }
}

@Global()
@Module({
  providers: [
    {
      provide: PRISMA,
      inject: [ENV],
      useFactory: (env: Env) => createPrismaClient(env.DATABASE_URL),
    },
    {
      provide: TENANT_PRISMA,
      inject: [PRISMA, ClsService],
      useFactory: (prisma: BasePrismaClient, cls: ClsService<RequestContext>): TenantScopedClient =>
        withTenantScope(prisma, () => cls.get('tenantId')),
    },
    PrismaLifecycle,
  ],
  exports: [PRISMA, TENANT_PRISMA],
})
export class DatabaseModule {}
