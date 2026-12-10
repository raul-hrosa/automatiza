import { Inject, Injectable } from '@nestjs/common';
import type { ChannelType } from '@rhrosa/database';
import { CHANNEL_ADAPTERS, type ChannelAdapter } from './channel.types.js';

@Injectable()
export class ChannelRegistry {
  private readonly byType: Map<ChannelType, ChannelAdapter>;

  constructor(@Inject(CHANNEL_ADAPTERS) adapters: ChannelAdapter[]) {
    this.byType = new Map(adapters.map((a) => [a.type, a]));
  }

  get(type: ChannelType): ChannelAdapter {
    const adapter = this.byType.get(type);
    if (!adapter) throw new Error(`Canal sem adaptador: ${type}`);
    return adapter;
  }
}
