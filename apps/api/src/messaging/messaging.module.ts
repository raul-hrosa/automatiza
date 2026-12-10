import { Global, Module } from '@nestjs/common';
import { AutomationRunner } from '../automation/runner.service.js';
import { ChannelRegistry } from '../channels/channel-registry.js';
import { CHANNEL_ADAPTERS, type ChannelAdapter } from '../channels/channel.types.js';
import { SimulatorChannel } from '../channels/simulator/simulator.channel.js';
import { WhatsAppCloudChannel } from '../channels/whatsapp/whatsapp.channel.js';
import { TenantContext } from '../common/context/tenant-context.service.js';
import { InboundMessageService } from './inbound.service.js';
import { OutboundMessageService } from './outbound.service.js';

/**
 * Núcleo de mensagens: canais, entrada, saída e runner do motor.
 * Para registrar um canal novo, adicione o adaptador a `providers` e a `CHANNEL_ADAPTERS`.
 */
@Global()
@Module({
  providers: [
    TenantContext,
    SimulatorChannel,
    WhatsAppCloudChannel,
    {
      provide: CHANNEL_ADAPTERS,
      inject: [SimulatorChannel, WhatsAppCloudChannel],
      useFactory: (...adapters: ChannelAdapter[]) => adapters,
    },
    ChannelRegistry,
    OutboundMessageService,
    AutomationRunner,
    InboundMessageService,
  ],
  exports: [
    TenantContext,
    ChannelRegistry,
    OutboundMessageService,
    AutomationRunner,
    InboundMessageService,
  ],
})
export class MessagingModule {}
