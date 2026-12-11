import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ERROR_CODES,
  loginRequestSchema,
  okSchema,
  sessionSchema,
  switchTenantRequestSchema,
  type LoginRequest,
  type Session,
  type SwitchTenantRequest,
} from '@rhrosa/contracts';
import type { Request, Response } from 'express';
import { AppError } from '../common/errors/app-error.js';
import { ApiPanelAuth, ApiZodBody, ApiZodOk } from '../common/openapi.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { ENV, type Env } from '../config/env.js';
import { CurrentAuth, Public, SessionOnly } from './auth.decorators.js';
import { AuthService } from './auth.service.js';
import type { AuthInfo } from './auth.types.js';
import { clearSessionCookie, setSessionCookie } from './session-cookie.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  private readonly secureCookie: boolean;

  constructor(
    private readonly auth: AuthService,
    @Inject(ENV) env: Env,
  ) {
    this.secureCookie = env.NODE_ENV === 'production';
  }

  @Post('login')
  @Public()
  @HttpCode(200)
  @ApiOperation({
    summary: 'Entra no painel',
    description:
      'Grava o JWT no cookie httpOnly `rhrosa_session` (12h). Com um único vínculo, já entra ' +
      'na empresa; com vários, `activeTenant` vem nulo e o frontend chama /auth/switch-tenant. ' +
      'E-mail ou senha errados: 401 com mensagem genérica. Empresa suspensa: 403 TENANT_SUSPENDED.',
  })
  @ApiZodBody(loginRequestSchema)
  @ApiZodOk(sessionSchema)
  async login(
    @Body(new ZodValidationPipe(loginRequestSchema)) body: LoginRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Session> {
    const { token, session } = await this.auth.login(body.email, body.password, req.ip ?? null);
    setSessionCookie(res, token, this.secureCookie);
    return session;
  }

  @Post('logout')
  @Public()
  @HttpCode(200)
  @ApiOperation({ summary: 'Sai do painel (remove o cookie)' })
  @ApiZodOk(okSchema)
  logout(@Res({ passthrough: true }) res: Response) {
    clearSessionCookie(res, this.secureCookie);
    return { ok: true as const };
  }

  @Get('me')
  @SessionOnly()
  @ApiPanelAuth()
  @ApiOperation({
    summary: 'Sessão atual',
    description: 'Usuário, empresa ativa, vínculos e platform_role. Não exige empresa ativa.',
  })
  @ApiZodOk(sessionSchema)
  me(@CurrentAuth() auth: AuthInfo): Promise<Session> {
    return this.auth.session(auth.userId, auth.tenantId, auth.expiresAt, auth.support);
  }

  @Post('switch-tenant')
  @SessionOnly()
  @HttpCode(200)
  @ApiPanelAuth()
  @ApiOperation({
    summary: 'Troca a empresa ativa',
    description: 'Emite um token novo (cookie) se o usuário tiver vínculo com a empresa.',
  })
  @ApiZodBody(switchTenantRequestSchema)
  @ApiZodOk(sessionSchema)
  async switchTenant(
    @Body(new ZodValidationPipe(switchTenantRequestSchema)) body: SwitchTenantRequest,
    @CurrentAuth() auth: AuthInfo,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Session> {
    const { token, session } = await this.auth.switchTenant(
      auth.userId,
      body.tenantId,
      auth.tenantId,
      req.ip ?? null,
    );
    setSessionCookie(res, token, this.secureCookie);
    return session;
  }

  @Post('support-session/end')
  @SessionOnly()
  @HttpCode(200)
  @ApiPanelAuth()
  @ApiOperation({
    summary: 'Encerra a sessão de suporte',
    description:
      'Só em sessões de suporte (spec 16.4): registra na auditoria e troca o cookie por uma ' +
      'sessão normal do operador, sem empresa (o frontend volta para /platform).',
  })
  @ApiZodOk(sessionSchema)
  async endSupport(
    @CurrentAuth() auth: AuthInfo,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Session> {
    if (!auth.support || !auth.tenantId) {
      throw new AppError(ERROR_CODES.FORBIDDEN, 'Esta sessão não é de suporte', 403);
    }
    const { token, session } = await this.auth.endSupport(
      auth.userId,
      auth.tenantId,
      req.ip ?? null,
    );
    setSessionCookie(res, token, this.secureCookie);
    return session;
  }
}
