import { Injectable } from '@nestjs/common';
import type { ChannelAdapter, SendResult } from '../channel.types.js';

/**
 * No simulador, enviar é só gravar: o navegador busca as mensagens por polling (spec 4.4).
 * A gravação já foi feita pelo OutboundMessageService, então aqui não há nada a fazer.
 */
@Injectable()
export class SimulatorChannel implements ChannelAdapter {
  readonly type = 'SIMULATOR' as const;

  async send(): Promise<SendResult> {
    return {};
  }
}
