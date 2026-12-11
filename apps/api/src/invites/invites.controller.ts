import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  acceptInviteRequestSchema,
  acceptInviteResponseSchema,
  publicInviteSchema,
  type AcceptInviteRequest,
} from '@rhrosa/contracts';
import type { Request } from 'express';
import { Public } from '../auth/auth.decorators.js';
import { ApiZodBody, ApiZodOk } from '../common/openapi.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { InvitesService } from './invites.service.js';

/** Links públicos de convite e de redefinição de senha (spec 7.1). */
@ApiTags('auth')
@Controller('auth/invites')
export class InvitesController {
  constructor(private readonly invites: InvitesService) {}

  @Get(':token')
  @Public()
  @ApiOperation({
    summary: 'Dados públicos do convite',
    description:
      'Empresa, e-mail e propósito (convite ou redefinição). 404 para link inválido; ' +
      '410 INVITE_USED ou INVITE_EXPIRED quando já foi usado ou venceu.',
  })
  @ApiZodOk(publicInviteSchema)
  describe(@Param('token') token: string) {
    return this.invites.describe(token);
  }

  @Post(':token/accept')
  @Public()
  @HttpCode(200)
  @ApiOperation({
    summary: 'Aceita o convite',
    description:
      'Cria ou completa o usuário e o vínculo (convite) ou grava a senha nova (redefinição). ' +
      'Uso único. Quem já tem conta confirma com a senha atual. Depois, o usuário entra por /login.',
  })
  @ApiZodBody(acceptInviteRequestSchema)
  @ApiZodOk(acceptInviteResponseSchema)
  accept(
    @Param('token') token: string,
    @Body(new ZodValidationPipe(acceptInviteRequestSchema)) body: AcceptInviteRequest,
    @Req() req: Request,
  ) {
    return this.invites.accept(token, body, req.ip ?? null);
  }
}
