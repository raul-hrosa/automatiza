import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  auditPageSchema,
  auditQuerySchema,
  createInviteRequestSchema,
  createTenantRequestSchema,
  createTenantResponseSchema,
  demoResetResponseSchema,
  inviteLinkSchema,
  moduleKeySchema,
  okSchema,
  platformModuleListSchema,
  platformOverviewSchema,
  platformSettingsSchema,
  platformUsageSchema,
  SUPPORT_SESSION_MINUTES,
  supportSessionRequestSchema,
  supportSessionResponseSchema,
  templateListSchema,
  tenantChannelsSchema,
  tenantDetailSchema,
  tenantListQuerySchema,
  tenantListSchema,
  tenantMembersSchema,
  tenantPlanSchema,
  updateChannelRequestSchema,
  updateModuleRequestSchema,
  updatePlanRequestSchema,
  updatePlatformSettingsRequestSchema,
  updateTenantRequestSchema,
  usageQuerySchema,
  type CreateTenantInput,
  type SupportSessionRequest,
  type SupportSessionResponse,
  type TenantListQuery,
  type UpdateChannelRequest,
  type UpdateModuleRequest,
  type UpdatePlanRequest,
  type UpdatePlatformSettingsRequest,
  type UpdateTenantRequest,
  type UsageQuery,
} from '@rhrosa/contracts';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { CurrentAuth, PlatformOnly } from '../auth/auth.decorators.js';
import { AuthService } from '../auth/auth.service.js';
import type { AuthInfo } from '../auth/auth.types.js';
import { setSessionCookie } from '../auth/session-cookie.js';
import { ApiPanelAuth, ApiZodBody, ApiZodOk, ApiZodQuery } from '../common/openapi.js';
import { IdPipe, notFound } from '../common/validation/id.pipe.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { ENV, type Env } from '../config/env.js';
import { PlatformMembersService } from './platform-members.service.js';
import { PlatformOverviewService } from './platform-overview.service.js';
import { PlatformTenantsService, type Actor } from './platform-tenants.service.js';

const actorOf = (auth: AuthInfo, req: Request): Actor => ({
  userId: auth.userId,
  ip: req.ip ?? null,
});

/** Chave de módulo na URL: desconhecida responde 404. */
const moduleKeyPipe = {
  transform(value: string) {
    const parsed = moduleKeySchema.safeParse(value);
    if (!parsed.success) throw notFound('Módulo');
    return parsed.data;
  },
};

/**
 * Console de operação da RHROSA (spec 7.9 e 16). Todas as rotas exigem platform_role
 * ADMIN e recebem o id da empresa na URL; toda escrita gera AuditLog.
 */
@ApiTags('platform')
@ApiPanelAuth()
@PlatformOnly()
@Controller('platform')
export class PlatformController {
  private readonly secureCookie: boolean;

  constructor(
    private readonly tenants: PlatformTenantsService,
    private readonly members: PlatformMembersService,
    private readonly overviewService: PlatformOverviewService,
    private readonly auth: AuthService,
    @Inject(ENV) env: Env,
  ) {
    this.secureCookie = env.NODE_ENV === 'production';
  }

  @Get('overview')
  @ApiOperation({
    summary: 'Visão geral da plataforma',
    description:
      'Totais (empresas por status, conversas, mensagens e agendamentos), empresas que ' +
      'precisam de atenção e mensagens do bot por conversa em cada empresa (spec 5.9).',
  })
  @ApiZodOk(platformOverviewSchema)
  overview() {
    return this.overviewService.overview();
  }

  @Get('templates')
  @ApiOperation({ summary: 'Modelos de ramo (spec 16.5)' })
  @ApiZodOk(templateListSchema)
  templates() {
    return this.tenants.templates();
  }

  @Get('tenants')
  @ApiOperation({
    summary: 'Empresas, com métricas de uso',
    description: 'Busca por nome ou slug. Sem `status`, as arquivadas ficam ocultas.',
  })
  @ApiZodQuery(tenantListQuerySchema)
  @ApiZodOk(tenantListSchema)
  list(@Query(new ZodValidationPipe(tenantListQuerySchema)) query: TenantListQuery) {
    return this.tenants.list(query);
  }

  @Post('tenants')
  @ApiOperation({
    summary: 'Cria a empresa a partir de um modelo de ramo',
    description:
      'Usa o modelo (serviços, horários, vocabulário, FAQ, módulos, canal do simulador), com ' +
      'os ajustes de `template`. Com `firstAdmin`, já devolve o link de convite. Slug em uso: 409.',
  })
  @ApiZodBody(createTenantRequestSchema)
  @ApiZodOk(createTenantResponseSchema)
  create(
    @Body(new ZodValidationPipe(createTenantRequestSchema)) body: CreateTenantInput,
    @CurrentAuth() auth: AuthInfo,
    @Req() req: Request,
  ) {
    return this.tenants.create(body, actorOf(auth, req));
  }

  @Get('tenants/:id')
  @ApiOperation({ summary: 'Detalhes da empresa, métricas (30 dias) e canais' })
  @ApiZodOk(tenantDetailSchema)
  detail(@Param('id', IdPipe) id: string) {
    return this.tenants.detail(id);
  }

  @Patch('tenants/:id')
  @ApiOperation({
    summary: 'Nome, slug, fuso e status',
    description:
      'Status: ACTIVE (reativar), SUSPENDED (suspender: bloqueia login e simulador) ou ' +
      'ARCHIVED (arquivar). `reason` vai para a auditoria.',
  })
  @ApiZodBody(updateTenantRequestSchema)
  @ApiZodOk(tenantDetailSchema)
  update(
    @Param('id', IdPipe) id: string,
    @Body(new ZodValidationPipe(updateTenantRequestSchema)) body: UpdateTenantRequest,
    @CurrentAuth() auth: AuthInfo,
    @Req() req: Request,
  ) {
    return this.tenants.update(id, body, actorOf(auth, req));
  }

  @Get('tenants/:id/settings')
  @ApiOperation({ summary: 'Configurações da empresa' })
  @ApiZodOk(platformSettingsSchema)
  settings(@Param('id', IdPipe) id: string) {
    return this.tenants.getSettings(id);
  }

  @Patch('tenants/:id/settings')
  @ApiOperation({
    summary: 'Edita as configurações, incluindo vocabulário e simulador',
    description: '`simulatorAccessCode`: texto define o código (argon2); `null` remove.',
  })
  @ApiZodBody(updatePlatformSettingsRequestSchema)
  @ApiZodOk(platformSettingsSchema)
  updateSettings(
    @Param('id', IdPipe) id: string,
    @Body(new ZodValidationPipe(updatePlatformSettingsRequestSchema))
    body: UpdatePlatformSettingsRequest,
    @CurrentAuth() auth: AuthInfo,
    @Req() req: Request,
  ) {
    return this.tenants.updateSettings(id, body, actorOf(auth, req));
  }

  @Patch('tenants/:id/plan')
  @ApiOperation({ summary: 'Plano, preços e franquia (spec 3.19)' })
  @ApiZodBody(updatePlanRequestSchema)
  @ApiZodOk(tenantPlanSchema)
  updatePlan(
    @Param('id', IdPipe) id: string,
    @Body(new ZodValidationPipe(updatePlanRequestSchema)) body: UpdatePlanRequest,
    @CurrentAuth() auth: AuthInfo,
    @Req() req: Request,
  ) {
    return this.tenants.updatePlan(id, body, actorOf(auth, req));
  }

  @Get('tenants/:id/usage')
  @ApiOperation({
    summary: 'Consumo do mês, franquia, excedente e valor a faturar',
    description: 'Padrão: mês atual no fuso da empresa.',
  })
  @ApiZodQuery(usageQuerySchema)
  @ApiZodOk(platformUsageSchema)
  usage(
    @Param('id', IdPipe) id: string,
    @Query(new ZodValidationPipe(usageQuerySchema)) query: UsageQuery,
  ) {
    return this.tenants.usage(id, query);
  }

  @Get('tenants/:id/channels')
  @ApiOperation({ summary: 'Canais da empresa e estado do simulador' })
  @ApiZodOk(tenantChannelsSchema)
  channels(@Param('id', IdPipe) id: string) {
    return this.tenants.channels(id);
  }

  @Patch('tenants/:id/channels/:channelId')
  @ApiOperation({ summary: 'Liga ou desliga um canal' })
  @ApiZodBody(updateChannelRequestSchema)
  @ApiZodOk(tenantChannelsSchema)
  updateChannel(
    @Param('id', IdPipe) id: string,
    @Param('channelId', IdPipe) channelId: string,
    @Body(new ZodValidationPipe(updateChannelRequestSchema)) body: UpdateChannelRequest,
    @CurrentAuth() auth: AuthInfo,
    @Req() req: Request,
  ) {
    return this.tenants.updateChannel(id, channelId, body.active, actorOf(auth, req));
  }

  @Get('tenants/:id/modules')
  @ApiOperation({ summary: 'Módulos e configuração' })
  @ApiZodOk(platformModuleListSchema)
  modules(@Param('id', IdPipe) id: string) {
    return this.tenants.modules(id);
  }

  @Patch('tenants/:id/modules/:key')
  @ApiOperation({ summary: 'Liga, desliga, reordena ou configura um módulo' })
  @ApiZodBody(updateModuleRequestSchema)
  @ApiZodOk(platformModuleListSchema)
  updateModule(
    @Param('id', IdPipe) id: string,
    @Param('key', moduleKeyPipe) key: z.infer<typeof moduleKeySchema>,
    @Body(new ZodValidationPipe(updateModuleRequestSchema)) body: UpdateModuleRequest,
    @CurrentAuth() auth: AuthInfo,
    @Req() req: Request,
  ) {
    return this.tenants.updateModule(id, key, body, actorOf(auth, req));
  }

  @Get('tenants/:id/members')
  @ApiOperation({ summary: 'Usuários e convites (pendentes primeiro)' })
  @ApiZodOk(tenantMembersSchema)
  listMembers(@Param('id', IdPipe) id: string) {
    return this.members.list(id);
  }

  @Post('tenants/:id/invites')
  @ApiOperation({
    summary: 'Gera um link de convite (7 dias)',
    description: 'Sem e-mail: o console mostra o link para copiar (spec 15).',
  })
  @ApiZodBody(createInviteRequestSchema)
  @ApiZodOk(inviteLinkSchema)
  invite(
    @Param('id', IdPipe) id: string,
    @Body(new ZodValidationPipe(createInviteRequestSchema))
    body: z.output<typeof createInviteRequestSchema>,
    @CurrentAuth() auth: AuthInfo,
    @Req() req: Request,
  ) {
    return this.members.invite(id, body.email, body.role, actorOf(auth, req));
  }

  @Delete('tenants/:id/invites/:inviteId')
  @ApiOperation({ summary: 'Revoga um convite ou link de redefinição pendente' })
  @ApiZodOk(okSchema)
  async revokeInvite(
    @Param('id', IdPipe) id: string,
    @Param('inviteId', IdPipe) inviteId: string,
    @CurrentAuth() auth: AuthInfo,
    @Req() req: Request,
  ) {
    await this.members.revokeInvite(id, inviteId, actorOf(auth, req));
    return { ok: true as const };
  }

  @Delete('tenants/:id/members/:userId')
  @ApiOperation({ summary: 'Remove o vínculo (efeito imediato)' })
  @ApiZodOk(okSchema)
  async removeMember(
    @Param('id', IdPipe) id: string,
    @Param('userId', IdPipe) userId: string,
    @CurrentAuth() auth: AuthInfo,
    @Req() req: Request,
  ) {
    await this.members.remove(id, userId, actorOf(auth, req));
    return { ok: true as const };
  }

  @Post('tenants/:id/members/:userId/password-reset')
  @ApiOperation({
    summary: 'Gera link de redefinição de senha (1 hora)',
    description: 'Para um usuário com vínculo nesta empresa.',
  })
  @ApiZodOk(inviteLinkSchema)
  passwordReset(
    @Param('id', IdPipe) id: string,
    @Param('userId', IdPipe) userId: string,
    @CurrentAuth() auth: AuthInfo,
    @Req() req: Request,
  ) {
    return this.members.passwordReset(id, userId, actorOf(auth, req));
  }

  @Post('tenants/:id/demo-reset')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Restaura os dados de demonstração',
    description: 'Apaga contatos, conversas, mensagens e agendamentos e recria o histórico.',
  })
  @ApiZodOk(demoResetResponseSchema)
  demoReset(@Param('id', IdPipe) id: string, @CurrentAuth() auth: AuthInfo, @Req() req: Request) {
    return this.tenants.demoReset(id, actorOf(auth, req));
  }

  @Post('tenants/:id/support-session')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Abre o painel da empresa em modo suporte (spec 16.4)',
    description:
      `Motivo obrigatório. Troca o cookie por um token do painel da empresa válido por ` +
      `${SUPPORT_SESSION_MINUTES} minutos; toda ação nele sai na auditoria com ` +
      'via_support_session. Sair: POST /auth/support-session/end.',
  })
  @ApiZodBody(supportSessionRequestSchema)
  @ApiZodOk(supportSessionResponseSchema)
  async supportSession(
    @Param('id', IdPipe) id: string,
    @Body(new ZodValidationPipe(supportSessionRequestSchema)) body: SupportSessionRequest,
    @CurrentAuth() auth: AuthInfo,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SupportSessionResponse> {
    const { token, session } = await this.auth.startSupport(
      auth.userId,
      id,
      body.reason,
      req.ip ?? null,
    );
    setSessionCookie(res, token, this.secureCookie, SUPPORT_SESSION_MINUTES * 60);
    return { ok: true, tenantId: id, expiresAt: session.expiresAt, redirectTo: '/painel' };
  }

  @Get('audit')
  @ApiOperation({
    summary: 'Trilha de auditoria',
    description:
      'Filtros: empresa, autor (id, e-mail ou nome), ação (exata ou prefixo, ex.: `tenant.`) e ' +
      'período. Mais recentes primeiro; `nextCursor` nulo na última página.',
  })
  @ApiZodQuery(auditQuerySchema)
  @ApiZodOk(auditPageSchema)
  audit(
    @Query(new ZodValidationPipe(auditQuerySchema)) query: z.output<typeof auditQuerySchema>,
  ) {
    return this.overviewService.audit(query);
  }
}
