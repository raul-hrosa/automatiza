import { Body, Controller, Get, Inject, Injectable, Param, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  createServiceRequestSchema,
  serviceListSchema,
  serviceSchema,
  updateServiceRequestSchema,
  type ServiceList,
  type ServiceView,
} from '@rhrosa/contracts';
import type { TenantScopedClient } from '@rhrosa/database';
import type { z } from 'zod';
import { CurrentAuth } from '../../auth/auth.decorators.js';
import type { AuthInfo } from '../../auth/auth.types.js';
import { ApiPanelAuth, ApiZodBody, ApiZodOk } from '../../common/openapi.js';
import { IdPipe, notFound } from '../../common/validation/id.pipe.js';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import { TENANT_PRISMA } from '../../database/database.module.js';
import { toService } from '../views.js';

type CreateService = z.output<typeof createServiceRequestSchema>;
type UpdateService = z.output<typeof updateServiceRequestSchema>;

/** Serviços do módulo Agendamento (spec 7.5). */
@Injectable()
export class ServicesService {
  constructor(@Inject(TENANT_PRISMA) private readonly prisma: TenantScopedClient) {}

  async list(): Promise<ServiceList> {
    const rows = await this.prisma.service.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    return { items: rows.map(toService) };
  }

  async create(tenantId: string, body: CreateService): Promise<ServiceView> {
    const sortOrder =
      body.sortOrder ??
      ((await this.prisma.service.aggregate({ _max: { sortOrder: true } }))._max.sortOrder ?? -1) +
        1;
    const row = await this.prisma.service.create({ data: { ...body, tenantId, sortOrder } });
    return toService(row);
  }

  async update(id: string, body: UpdateService): Promise<ServiceView> {
    if (!(await this.prisma.service.count({ where: { id } }))) throw notFound('Serviço');
    return toService(await this.prisma.service.update({ where: { id }, data: body }));
  }
}

@ApiTags('services')
@ApiPanelAuth()
@Controller('services')
export class ServicesController {
  constructor(private readonly services: ServicesService) {}

  @Get()
  @ApiOperation({ summary: 'Lista de serviços (ativos e inativos), na ordem do bot' })
  @ApiZodOk(serviceListSchema)
  list() {
    return this.services.list();
  }

  @Post()
  @ApiOperation({
    summary: 'Cria serviço',
    description: 'Nome até 24 caracteres, descrição até 72, duração de 5 a 480 minutos.',
  })
  @ApiZodBody(createServiceRequestSchema)
  @ApiZodOk(serviceSchema)
  create(
    @Body(new ZodValidationPipe(createServiceRequestSchema)) body: CreateService,
    @CurrentAuth() auth: AuthInfo,
  ) {
    return this.services.create(auth.tenantId!, body);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Atualiza serviço (inclui ativar e desativar)' })
  @ApiZodBody(updateServiceRequestSchema)
  @ApiZodOk(serviceSchema)
  update(
    @Param('id', IdPipe) id: string,
    @Body(new ZodValidationPipe(updateServiceRequestSchema)) body: UpdateService,
  ) {
    return this.services.update(id, body);
  }
}
