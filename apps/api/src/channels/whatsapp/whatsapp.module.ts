import { Module } from '@nestjs/common';
import { WhatsAppWebhookController } from './whatsapp-webhook.controller.js';
import { WhatsAppWebhookService } from './whatsapp-webhook.service.js';

/**
 * Webhook do WhatsApp. O adaptador de envio (WhatsAppCloudChannel) fica no
 * MessagingModule, junto dos outros canais.
 *
 * TODO(M2, Embedded Signup): POST /channels/whatsapp/connect (spec 7.10) recebe o código
 * do Embedded Signup, troca por token na Graph API, inscreve o app na WABA
 * (POST /{waba_id}/subscribed_apps), registra o número e grava o ChannelAccount com o
 * token criptografado. Depende da configuração do app na Meta (Tech Provider, config_id
 * do Embedded Signup) e da autenticação do painel.
 */
@Module({
  controllers: [WhatsAppWebhookController],
  providers: [WhatsAppWebhookService],
  exports: [WhatsAppWebhookService],
})
export class WhatsAppModule {}
