import { Controller, HttpCode, HttpStatus, Inject, Module, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ERROR_CODES } from '@rhrosa/contracts';
import { resetDemoData, type BasePrismaClient } from '@rhrosa/database';
import type { Request } from 'express';
import { AuditService } from '../audit/audit.service.js';
import { CurrentAuth } from '../auth/auth.decorators.js';
import type { AuthInfo } from '../auth/auth.types.js';
import { AppError } from '../common/errors/app-error.js';
import { ENV, type Env } from '../config/env.js';
import { PRISMA } from '../database/database.module.js';

/**
 * Restaura o histórico de demonstração (spec 7.7 e 10). Só para as empresas listadas em
 * DEMO_TENANT_SLUGS: numa empresa real, o botão apagaria os dados do cliente.
 */
@ApiTags('demo')
@Controller('demo')
export class DemoController {
  constructor(
    @Inject(PRISMA) private readonly prisma: BasePrismaClient,
    @Inject(ENV) private readonly env: Env,
    private readonly audit: AuditService,
  ) {}

  @Post('reset')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Restaura os dados de demonstração da empresa ativa' })
  async reset(@CurrentAuth() auth: AuthInfo, @Req() req: Request) {
    const tenantId = auth.tenantId!;
    const tenant = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
    if (!this.env.DEMO_TENANT_SLUGS.includes(tenant.slug)) {
      throw new AppError(ERROR_CODES.NOT_FOUND, 'Recurso não encontrado', HttpStatus.NOT_FOUND);
    }
    if (auth.role !== 'ADMIN') {
      throw new AppError(ERROR_CODES.FORBIDDEN, 'Apenas administradores', HttpStatus.FORBIDDEN);
    }
    const result = await this.prisma.$transaction((tx) => resetDemoData(tx, tenantId), {
      timeout: 120_000,
    });
    await this.audit.record({
      action: 'demo.reset',
      actorUserId: auth.userId,
      tenantId,
      metadata: result,
      ip: req.ip ?? null,
    });
    return result;
  }
}

@Module({ controllers: [DemoController] })
export class DemoModule {}
