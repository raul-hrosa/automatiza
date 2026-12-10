import { Body, Controller, Get, Inject, Injectable, Param, Patch, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  contactDetailSchema,
  contactPageSchema,
  contactSchema,
  listContactsQuerySchema,
  updateContactRequestSchema,
  type ContactDetail,
  type ContactPage,
  type ContactView,
  type ListContactsQuery,
  type UpdateContactRequest,
} from '@rhrosa/contracts';
import type { Prisma, TenantScopedClient } from '@rhrosa/database';
import { ApiPanelAuth, ApiZodBody, ApiZodOk, ApiZodQuery } from '../../common/openapi.js';
import { IdPipe, notFound } from '../../common/validation/id.pipe.js';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import { TENANT_PRISMA } from '../../database/database.module.js';
import { contactAppointmentInclude, iso, paginate, toContactAppointment } from '../views.js';

type ContactRow = Prisma.ContactGetPayload<object>;

function toContact(c: ContactRow): ContactView {
  return {
    id: c.id,
    name: c.name,
    phone: c.phone,
    email: c.email,
    createdAt: iso(c.createdAt),
    updatedAt: iso(c.updatedAt),
  };
}

/** Contatos (spec 7.4). Nascem pelo canal; o painel só edita nome e e-mail. */
@Injectable()
export class ContactsService {
  constructor(@Inject(TENANT_PRISMA) private readonly prisma: TenantScopedClient) {}

  async list(query: ListContactsQuery): Promise<ContactPage> {
    const search = query.search?.trim();
    const where: Prisma.ContactWhereInput = search
      ? {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { phone: { contains: search.replace(/[^\d+]/g, '') || search } },
            { email: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {};
    const cursor =
      query.cursor && (await this.prisma.contact.count({ where: { id: query.cursor } }))
        ? query.cursor
        : undefined;
    const rows = await this.prisma.contact.findMany({
      where,
      include: { _count: { select: { conversations: true, appointments: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const { page, nextCursor } = paginate(rows, query.limit);
    return {
      items: page.map((c) => ({
        ...toContact(c),
        conversationCount: c._count.conversations,
        appointmentCount: c._count.appointments,
      })),
      nextCursor,
    };
  }

  async detail(id: string): Promise<ContactDetail> {
    const c = await this.prisma.contact.findUnique({
      where: { id },
      include: {
        conversations: { orderBy: { lastMessageAt: 'desc' }, take: 20 },
        appointments: {
          include: contactAppointmentInclude,
          orderBy: { scheduledAt: 'desc' },
          take: 20,
        },
      },
    });
    if (!c) throw notFound('Contato');
    return {
      ...toContact(c),
      conversations: c.conversations.map((v) => ({
        id: v.id,
        status: v.status,
        mode: v.mode,
        lastMessageAt: iso(v.lastMessageAt),
        createdAt: iso(v.createdAt),
      })),
      appointments: c.appointments.map(toContactAppointment),
    };
  }

  async update(id: string, body: UpdateContactRequest): Promise<ContactView> {
    if (!(await this.prisma.contact.count({ where: { id } }))) throw notFound('Contato');
    return toContact(await this.prisma.contact.update({ where: { id }, data: body }));
  }
}

@ApiTags('contacts')
@ApiPanelAuth()
@Controller('contacts')
export class ContactsController {
  constructor(private readonly contacts: ContactsService) {}

  @Get()
  @ApiOperation({
    summary: 'Lista de contatos',
    description: 'Busca por nome, telefone ou e-mail.',
  })
  @ApiZodQuery(listContactsQuerySchema)
  @ApiZodOk(contactPageSchema)
  list(@Query(new ZodValidationPipe(listContactsQuerySchema)) query: ListContactsQuery) {
    return this.contacts.list(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalhe do contato, com conversas e agendamentos' })
  @ApiZodOk(contactDetailSchema)
  detail(@Param('id', IdPipe) id: string) {
    return this.contacts.detail(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Atualiza nome e e-mail' })
  @ApiZodBody(updateContactRequestSchema)
  @ApiZodOk(contactSchema)
  update(
    @Param('id', IdPipe) id: string,
    @Body(new ZodValidationPipe(updateContactRequestSchema)) body: UpdateContactRequest,
  ) {
    return this.contacts.update(id, body);
  }
}
