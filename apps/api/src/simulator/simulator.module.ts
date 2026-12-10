import { Module } from '@nestjs/common';
import { SimulatorRateLimiter } from './rate-limiter.js';
import { SimulatorTokenService } from './session-token.service.js';
import { SimulatorSessionGuard } from './simulator-session.guard.js';
import { SimulatorController } from './simulator.controller.js';
import { SimulatorService } from './simulator.service.js';

/** Simulador público de WhatsApp (spec 4.4 e 7.2). Usa o núcleo de mensagens (global). */
@Module({
  controllers: [SimulatorController],
  providers: [SimulatorService, SimulatorTokenService, SimulatorRateLimiter, SimulatorSessionGuard],
})
export class SimulatorModule {}
