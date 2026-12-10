import { Global, Inject, Injectable, Module } from '@nestjs/common';
import type { BasePrismaClient } from '@rhrosa/database';
import { PRISMA } from '../database/database.module.js';

/** Ações registradas na auditoria. Formato `entidade.verbo` (spec 3.14). */
export type AuditAction =
  | 'auth.login'
  | 'auth.tenant_switched'
  | 'settings.updated'
  | 'appointment.cancelled'
  | 'faq.deleted'
  | 'demo.reset';

export interface AuditEntry {
  action: AuditAction;
  actorUserId: string;
  /** Empresa afetada; nulo em ações globais. */
  tenantId: string | null;
  metadata?: Record<string, unknown>;
  ip?: string | null;
}

/**
 * Grava a trilha de auditoria (tabela somente inserção). Usa o client sem escopo:
 * AuditLog é da plataforma e o tenant vai explícito.
 */
@Injectable()
export class AuditService {
  constructor(@Inject(PRISMA) private readonly prisma: BasePrismaClient) {}

  async record(entry: AuditEntry): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        action: entry.action,
        actorUserId: entry.actorUserId,
        tenantId: entry.tenantId,
        metadata: (entry.metadata ?? {}) as object,
        ip: entry.ip ?? null,
        // Sessões de suporte (spec 16.4) ainda não existem; quando existirem, vêm do token.
        viaSupportSession: false,
      },
    });
  }
}

@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditModule {}
