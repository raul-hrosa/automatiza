import {
  Body,
  Controller,
  Delete,
  Get,
  HttpStatus,
  Inject,
  Injectable,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  businessHoursSchema,
  createFaqRequestSchema,
  ERROR_CODES,
  faqEntrySchema,
  faqListSchema,
  okSchema,
  updateFaqRequestSchema,
  type FaqEntryView,
  type FaqList,
  type UpdateFaqRequest,
} from '@rhrosa/contracts';
import type { Prisma, TenantScopedClient } from '@rhrosa/database';
import { hoursAnswer, servicesAnswer } from '@rhrosa/engine';
import type { z } from 'zod';
import { AuditService } from '../../audit/audit.service.js';
import { catalogPort } from '../../automation/ports.js';
import { CurrentAuth } from '../../auth/auth.decorators.js';
import type { AuthInfo } from '../../auth/auth.types.js';
import { AppError } from '../../common/errors/app-error.js';
import { ApiPanelAuth, ApiZodBody, ApiZodOk } from '../../common/openapi.js';
import { IdPipe, notFound } from '../../common/validation/id.pipe.js';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import { TENANT_PRISMA } from '../../database/database.module.js';
import type { TenantTx } from '../../database/types.js';
import { iso } from '../views.js';

type FaqRow = Prisma.FaqEntryGetPayload<object>;
type CreateFaq = z.output<typeof createFaqRequestSchema>;

/** Campos que uma resposta automática aceita mudar (o texto é gerado). */
const AUTO_EDITABLE = new Set(['active', 'sortOrder', 'keywords']);

/** Perguntas frequentes (spec 5.8 e 7.7). */
@Injectable()
export class FaqService {
  constructor(
    @Inject(TENANT_PRISMA) private readonly prisma: TenantScopedClient,
    private readonly audit: AuditService,
  ) {}

  async list(tenantId: string): Promise<FaqList> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.faqEntry.findMany({
        orderBy: [{ sortOrder: 'asc' }, { title: 'asc' }],
      });
      const view = await this.viewer(tx, tenantId, rows);
      return { items: rows.map(view) };
    });
  }

  async create(tenantId: string, body: CreateFaq): Promise<FaqEntryView> {
    const sortOrder =
      body.sortOrder ??
      ((await this.prisma.faqEntry.aggregate({ _max: { sortOrder: true } }))._max.sortOrder ?? -1) +
        1;
    const row = await this.prisma.faqEntry.create({
      data: { ...body, tenantId, sortOrder, source: 'MANUAL' },
    });
    return this.one(tenantId, row.id);
  }

  async update(tenantId: string, id: string, body: UpdateFaqRequest): Promise<FaqEntryView> {
    const current = await this.prisma.faqEntry.findUnique({ where: { id } });
    if (!current) throw notFound('Pergunta');
    if (current.source !== 'MANUAL') {
      const blocked = Object.keys(body).filter((k) => !AUTO_EDITABLE.has(k));
      if (blocked.length > 0) {
        throw new AppError(
          ERROR_CODES.VALIDATION_FAILED,
          'Respostas automáticas só podem ser ativadas, desativadas, reordenadas ou ter as palavras-chave editadas',
          HttpStatus.BAD_REQUEST,
          blocked.map((path) => ({ path, message: 'Campo gerado automaticamente' })),
        );
      }
    }
    await this.prisma.faqEntry.update({ where: { id }, data: body });
    return this.one(tenantId, id);
  }

  async remove(auth: AuthInfo, id: string): Promise<{ ok: true }> {
    const current = await this.prisma.faqEntry.findUnique({ where: { id } });
    if (!current) throw notFound('Pergunta');
    if (current.source !== 'MANUAL') {
      throw new AppError(
        ERROR_CODES.CONFLICT,
        'Respostas automáticas não podem ser removidas; desative-a',
        HttpStatus.CONFLICT,
      );
    }
    await this.prisma.faqEntry.delete({ where: { id } });
    await this.audit.record({
      action: 'faq.deleted',
      actorUserId: auth.userId,
      tenantId: auth.tenantId,
      metadata: { faqId: id, title: current.title },
    });
    return { ok: true };
  }

  private async one(tenantId: string, id: string): Promise<FaqEntryView> {
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.faqEntry.findUniqueOrThrow({ where: { id } });
      return (await this.viewer(tx, tenantId, [row]))(row);
    });
  }

  /** Nas automáticas, mostra o texto que o bot envia hoje (o banco guarda só um marcador). */
  private async viewer(tx: TenantTx, tenantId: string, rows: FaqRow[]) {
    const sources = new Set(rows.map((r) => r.source));
    const servicesText = sources.has('AUTO_SERVICES')
      ? servicesAnswer(await catalogPort(tx).listServices())
      : '';
    const hoursText = sources.has('AUTO_HOURS')
      ? hoursAnswer(
          businessHoursSchema.parse(
            (await tx.tenantSettings.findUniqueOrThrow({ where: { tenantId } })).businessHours,
          ),
        )
      : '';
    return (r: FaqRow): FaqEntryView => ({
      id: r.id,
      title: r.title,
      answer:
        r.source === 'AUTO_SERVICES'
          ? servicesText
          : r.source === 'AUTO_HOURS'
            ? hoursText
            : r.answer,
      keywords: r.keywords,
      source: r.source,
      active: r.active,
      sortOrder: r.sortOrder,
      createdAt: iso(r.createdAt),
      updatedAt: iso(r.updatedAt),
    });
  }
}

@ApiTags('faq')
@ApiPanelAuth()
@Controller('faq')
export class FaqController {
  constructor(private readonly faq: FaqService) {}

  @Get()
  @ApiOperation({ summary: 'Perguntas frequentes, na ordem do bot' })
  @ApiZodOk(faqListSchema)
  list(@CurrentAuth() auth: AuthInfo) {
    return this.faq.list(auth.tenantId!);
  }

  @Post()
  @ApiOperation({ summary: 'Cria pergunta (título até 24 caracteres)' })
  @ApiZodBody(createFaqRequestSchema)
  @ApiZodOk(faqEntrySchema)
  create(
    @Body(new ZodValidationPipe(createFaqRequestSchema)) body: CreateFaq,
    @CurrentAuth() auth: AuthInfo,
  ) {
    return this.faq.create(auth.tenantId!, body);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Atualiza, ativa ou desativa',
    description: 'Nas automáticas (AUTO_*), só active, sortOrder e keywords.',
  })
  @ApiZodBody(updateFaqRequestSchema)
  @ApiZodOk(faqEntrySchema)
  update(
    @Param('id', IdPipe) id: string,
    @Body(new ZodValidationPipe(updateFaqRequestSchema)) body: UpdateFaqRequest,
    @CurrentAuth() auth: AuthInfo,
  ) {
    return this.faq.update(auth.tenantId!, id, body);
  }

  @Delete(':id')
  @ApiOperation({
    summary: 'Remove pergunta',
    description: 'Automáticas não podem ser removidas (409 CONFLICT): desative-as.',
  })
  @ApiZodOk(okSchema)
  remove(@Param('id', IdPipe) id: string, @CurrentAuth() auth: AuthInfo) {
    return this.faq.remove(auth, id);
  }
}
