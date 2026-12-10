import { Controller, Get, HttpStatus, Inject } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ERROR_CODES } from '@rhrosa/contracts';
import type { BasePrismaClient } from '@rhrosa/database';
import { Public } from '../auth/auth.decorators.js';
import { AppError } from '../common/errors/app-error.js';
import { PRISMA } from '../database/database.module.js';

@ApiTags('health')
@Public()
@Controller('health')
export class HealthController {
  constructor(@Inject(PRISMA) private readonly prisma: BasePrismaClient) {}

  @Get()
  @ApiOkResponse({ description: 'API e banco respondendo' })
  async check() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      throw new AppError(
        ERROR_CODES.INTERNAL,
        'Banco indisponível',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    return { status: 'ok', database: 'ok' };
  }
}
