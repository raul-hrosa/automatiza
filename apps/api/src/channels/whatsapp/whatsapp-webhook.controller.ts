import { Public } from '../../auth/auth.decorators.js';
import {
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  Logger,
  Post,
  Query,
  Req,
  Res,
  type RawBodyRequest,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ENV, type Env } from '../../config/env.js';
import { WhatsAppWebhookService } from './whatsapp-webhook.service.js';
import { isValidSignature, safeEqual } from './whatsapp.webhook.js';

/**
 * Webhook único da WhatsApp Cloud API para todas as empresas (spec 4.5 e 7.10).
 * Público: a autenticação é a assinatura da Meta.
 */
@ApiExcludeController()
// Público para o login do painel: o simulador e a Meta têm autenticação própria.
@Public()
@Controller('channels/whatsapp/webhook')
export class WhatsAppWebhookController {
  private readonly logger = new Logger(WhatsAppWebhookController.name);

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly webhook: WhatsAppWebhookService,
  ) {}

  /** Verificação feita pela Meta ao cadastrar a URL do webhook. */
  @Get()
  verify(
    @Query('hub.mode') mode: string | undefined,
    @Query('hub.verify_token') token: string | undefined,
    @Query('hub.challenge') challenge: string | undefined,
    @Res() res: Response,
  ) {
    const ok =
      mode === 'subscribe' &&
      typeof challenge === 'string' &&
      safeEqual(token, this.env.WHATSAPP_VERIFY_TOKEN);
    if (!ok) throw new ForbiddenException('Verificação do webhook recusada');
    res.status(200).type('text/plain').send(challenge);
  }

  /** Mensagens e status. Responde 200 logo e processa em seguida (a Meta reenvia se demorar). */
  @Post()
  @HttpCode(200)
  receive(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-hub-signature-256') signature: string | undefined,
  ) {
    if (!isValidSignature(req.rawBody, signature, this.env.WHATSAPP_APP_SECRET)) {
      this.logger.warn('Webhook do WhatsApp com assinatura inválida; recusado');
      throw new ForbiddenException('Assinatura inválida');
    }
    this.webhook.enqueue(req.body);
    return { received: true };
  }
}
