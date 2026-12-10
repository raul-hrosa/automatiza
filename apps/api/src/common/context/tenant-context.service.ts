import { Injectable } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import type { RequestContext } from './request-context.js';

/**
 * Tenant do contexto atual. Em requisições autenticadas, quem preenche é o guard.
 * Em canais (webhook, simulador) e tarefas em segundo plano, use `run`.
 */
@Injectable()
export class TenantContext {
  constructor(private readonly cls: ClsService<RequestContext>) {}

  get tenantId(): string | undefined {
    return this.cls.isActive() ? this.cls.get('tenantId') : undefined;
  }

  /** Executa `fn` num contexto novo com o tenant definido (não vaza para quem chamou). */
  run<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
    return this.cls.run({ ifNested: 'override' }, () => {
      this.cls.set('tenantId', tenantId);
      return fn();
    });
  }
}
