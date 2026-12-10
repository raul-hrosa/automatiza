import { Public } from '../auth/auth.decorators.js';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Ip,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  createSimulatorSessionSchema,
  inboundInputSchema,
  simulatorMessagesQuerySchema,
  type CreateSimulatorSession,
  type InboundInput,
  type SimulatorInfo,
  type SimulatorMessages,
  type SimulatorSendResult,
  type SimulatorSession as SessionResponse,
} from '@rhrosa/contracts';
import type { z } from 'zod';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import type { SimulatorSessionClaims } from './session-token.service.js';
import { SimulatorSession, SimulatorSessionGuard } from './simulator-session.guard.js';
import { SimulatorService } from './simulator.service.js';

/** Simulador público (spec 7.2). Sem login: o acesso é pelo token de sessão. */
@ApiTags('simulator')
// Público para o login do painel: o simulador e a Meta têm autenticação própria.
@Public()
@Controller('simulator')
export class SimulatorController {
  constructor(private readonly simulator: SimulatorService) {}

  @Post('session/messages')
  @HttpCode(HttpStatus.ACCEPTED)
  @UseGuards(SimulatorSessionGuard)
  @ApiBearerAuth()
  @ApiAcceptedResponse({ description: 'Mensagem recebida; a resposta do bot vem pelo polling' })
  send(
    @SimulatorSession() session: SimulatorSessionClaims,
    @Body(new ZodValidationPipe(inboundInputSchema)) input: InboundInput,
    @Ip() ip: string,
  ): Promise<SimulatorSendResult> {
    return this.simulator.send(session, input, ip);
  }

  @Get('session/messages')
  @UseGuards(SimulatorSessionGuard)
  @ApiBearerAuth()
  @ApiOkResponse({ description: 'Mensagens da conversa depois do cursor `after`' })
  messages(
    @SimulatorSession() session: SimulatorSessionClaims,
    @Query(new ZodValidationPipe(simulatorMessagesQuerySchema))
    query: z.infer<typeof simulatorMessagesQuerySchema>,
  ): Promise<SimulatorMessages> {
    return this.simulator.messages(session, query.after);
  }

  @Post('session/restart')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(SimulatorSessionGuard)
  @ApiBearerAuth()
  @ApiNoContentResponse({ description: 'Conversa encerrada; a próxima mensagem abre outra' })
  async restart(@SimulatorSession() session: SimulatorSessionClaims): Promise<void> {
    await this.simulator.restart(session);
  }

  @Get(':tenantSlug')
  @ApiOkResponse({ description: 'Dados públicos da empresa' })
  info(@Param('tenantSlug') slug: string): Promise<SimulatorInfo> {
    return this.simulator.info(slug);
  }

  @Post(':tenantSlug/sessions')
  @ApiOkResponse({ description: 'Token de sessão do simulador' })
  createSession(
    @Param('tenantSlug') slug: string,
    @Body(new ZodValidationPipe(createSimulatorSessionSchema)) body: CreateSimulatorSession,
    @Ip() ip: string,
  ): Promise<SessionResponse> {
    return this.simulator.createSession(slug, body, ip);
  }
}
